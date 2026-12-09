import { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen, Tray, nativeImage } from 'electron';
import { ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface SavedBounds {
  floatingX: number;
  floatingY: number;
}

interface FloatingSyncPayload {
  enabled?: boolean;
  hidden?: boolean;
  alwaysOnTop?: boolean;
  clickThrough?: boolean;
  cornerAnchor?: 'bottom-right' | 'bottom-left' | 'custom';
  sizePx?: number;
  position?: { x: number; y: number };
  preferredMonitorId?: string;
  offsetX?: number;
  offsetY?: number;
  lockedPosition?: boolean;
}

interface StartupSyncPayload {
  launchMode?: 'minimized' | 'floating' | 'full';
  closeBehavior?: 'background' | 'exit';
  activationModes?: {
    windowsStartup?: boolean;
  };
}

interface AgentStatusState {
  status: 'connected' | 'starting' | 'disconnected' | 'error';
  hostPlatform: string;
  windowsAgentConnected: boolean;
  automationStopped: boolean;
  latencyMs?: number;
  nativeModules?: { pywin32?: boolean; uiAutomation?: boolean };
  capabilities?: string[];
  lastError?: string;
}

const APP_URL = process.env.NEXA_APP_URL || 'http://127.0.0.1:3000';
const WINDOWS_AGENT_URL = process.env.NEXA_WINDOWS_AGENT_URL || 'http://127.0.0.1:8765';
const BOUNDS_FILE = path.join(app.getPath('userData'), 'nexa-window.json');
const SESSION_TOKEN_FILE = path.join(os.tmpdir(), 'nexa-agent-session.token');

const AGENT_TOKEN =
  (process.env.NEXA_AGENT_TOKEN && process.env.NEXA_AGENT_TOKEN.trim()) ||
  crypto.randomBytes(24).toString('hex');

let mainWindow: BrowserWindow | null = null;
let floatingWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let currentCloseBehavior: 'background' | 'exit' = 'background';
let currentFloatingLocked = false;

let agentProcess: ChildProcess | null = null;
let agentRestartAttempts = 0;
let agentHealthTimer: ReturnType<typeof setInterval> | null = null;
let agentRestartTimer: ReturnType<typeof setTimeout> | null = null;

let currentShortcuts = {
  offline: 'Alt+Shift+O',
  online: 'Alt+Shift+A',
};

let latestAgentStatus: AgentStatusState = {
  status: 'disconnected',
  hostPlatform: process.platform,
  windowsAgentConnected: false,
  automationStopped: false,
};

function persistSessionToken() {
  try {
    fs.writeFileSync(SESSION_TOKEN_FILE, AGENT_TOKEN, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Ignore session token file errors
  }
}

function cleanupSessionToken() {
  try {
    if (fs.existsSync(SESSION_TOKEN_FILE)) {
      fs.unlinkSync(SESSION_TOKEN_FILE);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function agentHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${AGENT_TOKEN}`,
  };
}

function resolvePythonAgentDir(): string {
  const packagedPath = path.join(
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath || '',
    'python-agent',
  );
  if (app.isPackaged && fs.existsSync(path.join(packagedPath, 'windows_agent.py'))) {
    return packagedPath;
  }
  const devPath = path.resolve(__dirname, '..', 'python-agent');
  if (fs.existsSync(path.join(devPath, 'windows_agent.py'))) {
    return devPath;
  }
  return path.resolve(process.cwd(), 'python-agent');
}

function resolvePythonExecutable(agentDir: string): { command: string; prefixArgs: string[] } {
  if (process.platform === 'win32') {
    const venvPython = path.join(agentDir, '.venv', 'Scripts', 'python.exe');
    if (fs.existsSync(venvPython)) {
      return { command: venvPython, prefixArgs: [] };
    }
    return { command: 'python', prefixArgs: [] };
  }
  const posixVenv = path.join(agentDir, '.venv', 'bin', 'python');
  if (fs.existsSync(posixVenv)) {
    return { command: posixVenv, prefixArgs: [] };
  }
  return { command: 'python3', prefixArgs: [] };
}

function publishAgentStatus(next: AgentStatusState) {
  latestAgentStatus = next;
  mainWindow?.webContents.send('nexa:agent-status', next);
  floatingWindow?.webContents.send('nexa:agent-status', next);
}

async function probeAgentHealth(): Promise<AgentStatusState> {
  const started = Date.now();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1400);
    const res = await fetch(`${WINDOWS_AGENT_URL}/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    const latencyMs = Date.now() - started;

    if (!res.ok) {
      const next: AgentStatusState = {
        status: 'error',
        hostPlatform: process.platform,
        windowsAgentConnected: false,
        automationStopped: latestAgentStatus.automationStopped,
        latencyMs,
        lastError: `Agent health check returned HTTP ${res.status}`,
      };
      publishAgentStatus(next);
      return next;
    }

    const data = (await res.json()) as {
      platform?: string;
      automationStopped?: boolean;
      nativeModules?: { pywin32?: boolean; uiAutomation?: boolean };
      capabilities?: string[];
    };

    const next: AgentStatusState = {
      status: 'connected',
      hostPlatform: data.platform || process.platform,
      windowsAgentConnected: true,
      automationStopped: Boolean(data.automationStopped),
      latencyMs,
      nativeModules: data.nativeModules,
      capabilities: data.capabilities,
      lastError: undefined,
    };
    publishAgentStatus(next);
    return next;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach Windows Python agent';
    const next: AgentStatusState = {
      status: agentProcess ? 'starting' : 'disconnected',
      hostPlatform: process.platform,
      windowsAgentConnected: false,
      automationStopped: latestAgentStatus.automationStopped,
      lastError:
        process.platform === 'win32'
          ? msg
          : `Host is ${process.platform}; native Windows agent runs on Windows 10/11 (${msg}).`,
    };
    publishAgentStatus(next);
    return next;
  }
}

function stopPythonAgent() {
  if (agentRestartTimer) {
    clearTimeout(agentRestartTimer);
    agentRestartTimer = null;
  }
  if (!agentProcess) return;
  const pid = agentProcess.pid;
  try {
    if (process.platform === 'win32' && pid) {
      spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
    } else {
      agentProcess.kill('SIGTERM');
    }
  } catch {
    // Ignore kill failure
  }
  agentProcess = null;
}

function startPythonAgent() {
  if (process.platform !== 'win32' && process.env.NEXA_FORCE_START_AGENT !== '1') {
    void probeAgentHealth();
    return;
  }
  if (agentProcess) return;

  const agentDir = resolvePythonAgentDir();
  const scriptPath = path.join(agentDir, 'windows_agent.py');
  if (!fs.existsSync(scriptPath)) {
    publishAgentStatus({
      status: 'error',
      hostPlatform: process.platform,
      windowsAgentConnected: false,
      automationStopped: false,
      lastError: `Missing Python agent script at ${scriptPath}`,
    });
    return;
  }

  const py = resolvePythonExecutable(agentDir);
  publishAgentStatus({
    ...latestAgentStatus,
    status: 'starting',
    lastError: undefined,
  });

  const child = spawn(
    py.command,
    [...py.prefixArgs, '-m', 'uvicorn', 'windows_agent:app', '--host', '127.0.0.1', '--port', '8765'],
    {
      cwd: agentDir,
      windowsHide: true,
      env: {
        ...process.env,
        NEXA_AGENT_TOKEN: AGENT_TOKEN,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  agentProcess = child;

  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8').trim();
    if (text && (text.includes('Traceback') || text.includes('Error') || text.includes('ModuleNotFoundError'))) {
      publishAgentStatus({
        ...latestAgentStatus,
        lastError: text.slice(-260),
      });
    }
  });

  child.on('exit', (code: number | null) => {
    agentProcess = null;
    if (isQuitting) return;

    if (agentRestartAttempts < 5) {
      const delayMs = Math.min(16000, 1000 * Math.pow(2, agentRestartAttempts));
      agentRestartAttempts += 1;
      publishAgentStatus({
        status: 'starting',
        hostPlatform: process.platform,
        windowsAgentConnected: false,
        automationStopped: latestAgentStatus.automationStopped,
        lastError: `Agent exited (code ${code ?? 'unknown'}). Reconnecting in ${Math.round(delayMs / 1000)}s...`,
      });
      agentRestartTimer = setTimeout(() => {
        agentRestartTimer = null;
        startPythonAgent();
      }, delayMs);
    } else {
      publishAgentStatus({
        status: 'error',
        hostPlatform: process.platform,
        windowsAgentConnected: false,
        automationStopped: latestAgentStatus.automationStopped,
        lastError: `Python agent stopped repeatedly (last exit code ${code ?? 'unknown'}). Check python-agent dependencies.`,
      });
    }
  });

  setTimeout(() => {
    void probeAgentHealth().then((status) => {
      if (status.windowsAgentConnected) {
        agentRestartAttempts = 0;
      }
    });
  }, 1200);
}

function getDisplaysInfo() {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, idx) => ({
    id: String(d.id),
    label: d.label || `Display ${idx + 1}${d.id === primaryId ? ' (Primary)' : ''} (${d.bounds.width}x${d.bounds.height})`,
    bounds: d.bounds,
    primary: d.id === primaryId,
  }));
}

function loadBounds(): SavedBounds {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const fallback = {
    floatingX: Math.max(24, workArea.width - 336),
    floatingY: Math.max(24, workArea.height - 336),
  };
  try {
    const raw = fs.readFileSync(BOUNDS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SavedBounds>;
    if (typeof parsed.floatingX === 'number' && typeof parsed.floatingY === 'number') {
      return { floatingX: parsed.floatingX, floatingY: parsed.floatingY };
    }
  } catch {
    // Use default bottom-right anchor
  }
  return fallback;
}

function saveBounds(bounds: SavedBounds) {
  try {
    fs.writeFileSync(BOUNDS_FILE, JSON.stringify(bounds), 'utf8');
  } catch {
    // Ignore disk write errors
  }
}

function broadcastMode(mode: 'offline' | 'online') {
  const target = floatingWindow?.isVisible() ? floatingWindow : mainWindow;
  if (target) {
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
  }
  mainWindow?.webContents.send('nexa:activate-mode', mode);
  floatingWindow?.webContents.send('nexa:activate-mode', mode);
}

function registerDualShortcuts(offlineCombo: string, onlineCombo: string) {
  globalShortcut.unregisterAll();
  const safeOffline = offlineCombo.replace(/\bWin\b/gi, 'Super');
  const safeOnline = onlineCombo.replace(/\bWin\b/gi, 'Super');

  if (safeOffline) {
    globalShortcut.register(safeOffline, () => broadcastMode('offline'));
  }
  if (safeOnline && safeOnline.toUpperCase() !== safeOffline.toUpperCase()) {
    globalShortcut.register(safeOnline, () => broadcastMode('online'));
  }
  currentShortcuts = { offline: offlineCombo, online: onlineCombo };
}

function createMainWindow(startMinimized = false) {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: '#0b0f17',
    title: 'NEXA Studio',
    show: !startMinimized,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(startMinimized ? `${APP_URL}?minimized=1` : APP_URL);

  mainWindow.on('close', (e: { preventDefault: () => void }) => {
    if (!isQuitting && currentCloseBehavior === 'background') {
      e.preventDefault();
      mainWindow?.hide();
    }
  });
}

function createFloatingWindow(showImmediately = false) {
  const bounds = loadBounds();
  floatingWindow = new BrowserWindow({
    width: 320,
    height: 320,
    x: bounds.floatingX,
    y: bounds.floatingY,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    show: showImmediately,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  floatingWindow.setAlwaysOnTop(true, 'floating');
  floatingWindow.loadURL(`${APP_URL}?floating=1`);

  floatingWindow.on('moved', () => {
    if (!floatingWindow || currentFloatingLocked) return;
    const [x, y] = floatingWindow.getPosition();
    saveBounds({ floatingX: x, floatingY: y });
  });
}

function applyFloatingConfig(payload: FloatingSyncPayload) {
  if (!floatingWindow) return;

  const size = Math.max(180, Math.min(520, Math.round(payload.sizePx || 280)));
  floatingWindow.setSize(size, size);

  const displays = screen.getAllDisplays();
  const targetDisplay =
    displays.find((d) => String(d.id) === payload.preferredMonitorId) || screen.getPrimaryDisplay();
  const wa = targetDisplay.workArea;
  const offsetX = Math.round(payload.offsetX || 0);
  const offsetY = Math.round(payload.offsetY || 0);

  let nextX = wa.x + wa.width - size - 24 + offsetX;
  let nextY = wa.y + wa.height - size - 24 + offsetY;

  if (payload.cornerAnchor === 'bottom-left') {
    nextX = wa.x + 24 + offsetX;
    nextY = wa.y + wa.height - size - 24 + offsetY;
  } else if (payload.cornerAnchor === 'custom' && payload.position) {
    nextX = wa.x + Math.round(payload.position.x) + offsetX;
    nextY = wa.y + Math.round(payload.position.y) + offsetY;
  }

  const clampedX = Math.max(wa.x, Math.min(wa.x + wa.width - size, nextX));
  const clampedY = Math.max(wa.y, Math.min(wa.y + wa.height - size, nextY));

  floatingWindow.setPosition(clampedX, clampedY);
  saveBounds({ floatingX: clampedX, floatingY: clampedY });

  currentFloatingLocked = Boolean(payload.lockedPosition);
  floatingWindow.setMovable(!currentFloatingLocked);
  floatingWindow.setResizable(false);
  floatingWindow.setAlwaysOnTop(payload.alwaysOnTop !== false, 'floating');
  floatingWindow.setIgnoreMouseEvents(Boolean(payload.clickThrough), { forward: true });

  if (payload.enabled && !payload.hidden) {
    floatingWindow.show();
  } else if (payload.hidden || payload.enabled === false) {
    floatingWindow.hide();
  }
}

function createTray() {
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('NEXA 3D Desktop Companion');
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open Main Studio',
      click: () => {
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    {
      label: 'Toggle Floating Companion',
      click: () => {
        if (!floatingWindow) return;
        if (floatingWindow.isVisible()) {
          floatingWindow.hide();
        } else {
          floatingWindow.show();
        }
      },
    },
    { type: 'separator' },
    {
      label: `Offline Mode (${currentShortcuts.offline})`,
      click: () => broadcastMode('offline'),
    },
    {
      label: `Online Mode (${currentShortcuts.online})`,
      click: () => broadcastMode('online'),
    },
    { type: 'separator' },
    {
      label: 'Emergency Stop Automation',
      click: async () => {
        try {
          await fetch(`${WINDOWS_AGENT_URL}/stop`, { method: 'POST', headers: agentHeaders() });
        } catch {
          // Ignore when offline
        }
        await probeAgentHealth();
      },
    },
    {
      label: 'Quit NEXA',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

app.whenReady().then(() => {
  persistSessionToken();
  const launchMinimized = process.argv.includes('--minimized');
  const launchFloating = process.argv.includes('--floating');

  createMainWindow(launchMinimized);
  createFloatingWindow(launchFloating);
  createTray();
  registerDualShortcuts(currentShortcuts.offline, currentShortcuts.online);
  startPythonAgent();

  agentHealthTimer = setInterval(() => {
    void probeAgentHealth();
  }, 5000);

  ipcMain.handle(
    'nexa:update-shortcuts',
    (_ev, payload: { offline: string; online: string }) => {
      registerDualShortcuts(payload.offline, payload.online);
      return { ok: true };
    },
  );

  ipcMain.handle('nexa:set-floating-visible', (_ev, visible: boolean) => {
    if (!floatingWindow) return;
    if (visible) floatingWindow.show();
    else floatingWindow.hide();
  });

  ipcMain.handle('nexa:set-click-through', (_ev, enabled: boolean) => {
    floatingWindow?.setIgnoreMouseEvents(enabled, { forward: true });
  });

  ipcMain.handle('nexa:set-startup-enabled', (_ev, enabled: boolean) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    return { ok: true };
  });

  ipcMain.handle('nexa:move-floating-window', (_ev, x: number, y: number) => {
    if (!floatingWindow || currentFloatingLocked) return;
    floatingWindow.setPosition(Math.round(x), Math.round(y));
    saveBounds({ floatingX: Math.round(x), floatingY: Math.round(y) });
  });

  ipcMain.handle('nexa:get-displays', () => getDisplaysInfo());

  ipcMain.handle('nexa:apply-floating-config', (_ev, payload: FloatingSyncPayload) => {
    applyFloatingConfig(payload);
    return { ok: true };
  });

  ipcMain.handle('nexa:apply-startup-config', (_ev, payload: StartupSyncPayload) => {
    if (payload.closeBehavior) {
      currentCloseBehavior = payload.closeBehavior;
    }
    const openAtLogin = Boolean(payload.activationModes?.windowsStartup);
    const launchArgs: string[] = [];
    if (payload.launchMode === 'minimized') launchArgs.push('--minimized');
    if (payload.launchMode === 'floating') launchArgs.push('--floating');
    app.setLoginItemSettings({
      openAtLogin,
      args: launchArgs,
    });
    return { ok: true };
  });

  ipcMain.handle('nexa:get-agent-status', () => latestAgentStatus);

  ipcMain.handle('nexa:test-agent-connection', () => probeAgentHealth());

  ipcMain.handle('nexa:restart-agent', async () => {
    stopPythonAgent();
    agentRestartAttempts = 0;
    startPythonAgent();
    await new Promise((r) => setTimeout(r, 900));
    return probeAgentHealth();
  });

  ipcMain.handle('nexa:stop-automation', async () => {
    try {
      await fetch(`${WINDOWS_AGENT_URL}/stop`, { method: 'POST', headers: agentHeaders() });
    } catch {
      // Ignore if unreachable
    }
    return probeAgentHealth();
  });

  ipcMain.handle('nexa:resume-automation', async () => {
    try {
      await fetch(`${WINDOWS_AGENT_URL}/resume`, { method: 'POST', headers: agentHeaders() });
    } catch {
      // Ignore if unreachable
    }
    return probeAgentHealth();
  });

  ipcMain.handle('nexa:quit-app', () => {
    isQuitting = true;
    app.quit();
    return { ok: true };
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (agentHealthTimer) clearInterval(agentHealthTimer);
  stopPythonAgent();
  cleanupSessionToken();
});

app.on('before-quit', () => {
  isQuitting = true;
});
