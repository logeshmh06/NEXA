import React, { useEffect, useState } from 'react';
import {
  Activity,
  Monitor,
  OctagonAlert,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Volume2,
  X,
} from 'lucide-react';
import { DEFAULT_POSTURES } from '../core/characterCatalog';
import {
  AIProviderConfig,
  ActivityLogEntry,
  BackgroundThemeConfig,
  BehaviorSettings,
  BrandingConfig,
  CloseBehavior,
  DesktopAccessPermissionKey,
  DesktopAccessPermissions,
  DesktopAgentStatus,
  ElectronDisplayInfo,
  FloatingConfig,
  ImageTo3DProviderId,
  ImageTo3DSettings,
  LaunchMode,
  PerformanceConfig,
  PermissionEntry,
  PermissionKey,
  PersonalityConfig,
  PersonalityProfile,
  PostureMode,
  SearchProviderId,
  StartupActivationModes,
  StartupConfig,
  VoiceConfig,
} from '../core/types';
import { isSpeechRecognitionSupported } from '../services/voiceService';

type SettingsTab = 'desktop' | 'positioning' | 'voice_ai' | 'companion';

const WEEKDAYS: Array<{ id: string; label: string }> = [
  { id: 'Mon', label: 'Mon' },
  { id: 'Tue', label: 'Tue' },
  { id: 'Wed', label: 'Wed' },
  { id: 'Thu', label: 'Thu' },
  { id: 'Fri', label: 'Fri' },
  { id: 'Sat', label: 'Sat' },
  { id: 'Sun', label: 'Sun' },
];

const DESKTOP_PERMISSION_META: Array<{
  key: DesktopAccessPermissionKey;
  label: string;
  description: string;
}> = [
  {
    key: 'appsControl',
    label: 'Apps & Explorer Launch / Close',
    description: 'Open or close allowlisted Windows apps, URLs, and File Explorer.',
  },
  {
    key: 'fileReadSearch',
    label: 'File Search & Metadata Inspection',
    description: 'Search documents/folders and inspect file timestamps & sizes.',
  },
  {
    key: 'fileModify',
    label: 'File Create, Rename, Copy & Move',
    description: 'Create workspace files/folders, rename, duplicate, or move items.',
  },
  {
    key: 'fileDelete',
    label: 'File Deletion (Confirmation Gated)',
    description: 'Delete files when explicitly confirmed by you in the prompt bar.',
  },
  {
    key: 'mediaVolume',
    label: 'System Volume & Media Playback',
    description: 'Adjust Windows audio levels, mute/unmute, and control playback.',
  },
  {
    key: 'systemInfoLock',
    label: 'System Diagnostics & Lock PC',
    description: 'Read CPU/RAM telemetry and lock the workstation on confirmation.',
  },
  {
    key: 'screenshots',
    label: 'Desktop Screenshots (Confirmation Gated)',
    description: 'Capture desktop screenshots locally on explicit request.',
  },
  {
    key: 'windowAutomation',
    label: 'Window Focus, Resize & Minimize/Maximize',
    description: 'Inspect the active window and arrange desktop windows.',
  },
  {
    key: 'inputAutomation',
    label: 'Allowlisted Keystrokes & Input Shortcuts',
    description: 'Send safe keyboard shortcuts and UI automation commands.',
  },
];

interface SettingsDrawerProps {
  branding: BrandingConfig;
  posture: PostureMode;
  behavior: BehaviorSettings;
  voice: VoiceConfig;
  ai: AIProviderConfig;
  onlineSearchEnabled: boolean;
  floating: FloatingConfig;
  startup: StartupConfig;
  desktopAccess: DesktopAccessPermissions;
  imageTo3DSettings: ImageTo3DSettings;
  agentStatus: DesktopAgentStatus;
  displays: ElectronDisplayInfo[];
  background: BackgroundThemeConfig;
  personality: PersonalityConfig;
  performance: PerformanceConfig;
  permissions: Record<PermissionKey, PermissionEntry>;
  activityLog: ActivityLogEntry[];
  onChangeBranding: (patch: Partial<BrandingConfig>) => void;
  onChangePosture: (p: PostureMode) => void;
  onChangeBehavior: (patch: Partial<BehaviorSettings>) => void;
  onChangeVoice: (patch: Partial<VoiceConfig>) => void;
  onChangeAI: (patch: Partial<AIProviderConfig>) => void;
  onChangeOnlineSearch: (enabled: boolean) => void;
  onChangeFloating: (patch: Partial<FloatingConfig>) => void;
  onResetFloatingPosition: () => void;
  onChangeStartup: (patch: Partial<StartupConfig>) => void;
  onChangeDesktopAccess: (patch: Partial<DesktopAccessPermissions>) => void;
  onChangeImageTo3DSettings: (patch: Partial<ImageTo3DSettings>) => void;
  onTestAgentConnection: () => Promise<DesktopAgentStatus>;
  onRestartAgent: () => Promise<DesktopAgentStatus>;
  onEmergencyStop: () => Promise<void> | void;
  onResumeAutomation: () => Promise<void> | void;
  onChangeBackground: (patch: Partial<BackgroundThemeConfig>) => void;
  onChangePersonality: (patch: Partial<PersonalityConfig>) => void;
  onChangePerformance: (patch: Partial<PerformanceConfig>) => void;
  onTogglePermission: (key: PermissionKey) => void;
  onClearActivityLog: () => void;
  onPreviewVoice: () => void;
  onOpenStudio: () => void;
  onOpenShortcuts: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  branding,
  posture,
  behavior,
  voice,
  ai,
  onlineSearchEnabled,
  floating,
  startup,
  desktopAccess,
  imageTo3DSettings,
  agentStatus,
  displays,
  background,
  personality,
  performance,
  permissions,
  activityLog,
  onChangeBranding,
  onChangePosture,
  onChangeBehavior,
  onChangeVoice,
  onChangeAI,
  onChangeOnlineSearch,
  onChangeFloating,
  onResetFloatingPosition,
  onChangeStartup,
  onChangeDesktopAccess,
  onChangeImageTo3DSettings,
  onTestAgentConnection,
  onRestartAgent,
  onEmergencyStop,
  onResumeAutomation,
  onChangeBackground,
  onChangePersonality,
  onChangePerformance,
  onTogglePermission,
  onClearActivityLog,
  onPreviewVoice,
  onOpenStudio,
  onOpenShortcuts,
  onResetAll,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('desktop');
  const [aiTestMsg, setAiTestMsg] = useState<string | null>(null);
  const [testingAI, setTestingAI] = useState(false);
  const [testingAgent, setTestingAgent] = useState(false);

  const [providerStatus, setProviderStatus] = useState<{
    geminiGrounding?: boolean;
    tavilyConfigured?: boolean;
    exaConfigured?: boolean;
  }>({});

  useEffect(() => {
    fetch('/api/ai/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((prov: { search?: { geminiGrounding?: boolean; tavilyConfigured?: boolean; exaConfigured?: boolean } } | null) => {
        if (prov?.search) setProviderStatus(prov.search);
      })
      .catch(() => {});
  }, []);

  const handleTestAgent = async () => {
    setTestingAgent(true);
    try {
      await onTestAgentConnection();
    } finally {
      setTestingAgent(false);
    }
  };

  const handleRestartAgent = async () => {
    setTestingAgent(true);
    try {
      await onRestartAgent();
    } finally {
      setTestingAgent(false);
    }
  };

  const handleTestAI = async () => {
    setTestingAI(true);
    setAiTestMsg(null);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: ai.primaryProvider,
          model: ai.primaryProvider === 'gemini' ? ai.geminiModel : ai.groqModel,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        model?: string;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAiTestMsg(data.error || 'Connection check failed.');
      } else {
        setAiTestMsg(`Connected to ${data.model} (${data.latencyMs}ms).`);
      }
    } catch (err) {
      setAiTestMsg(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setTestingAI(false);
    }
  };

  const toggleActivationMode = (key: keyof StartupActivationModes, checked: boolean) => {
    onChangeStartup({
      activationModes: {
        ...startup.activationModes,
        [key]: checked,
      },
    });
  };

  const toggleScheduleDay = (dayId: string) => {
    const exists = startup.scheduleDays.includes(dayId);
    const next = exists
      ? startup.scheduleDays.filter((d) => d !== dayId)
      : [...startup.scheduleDays, dayId];
    onChangeStartup({ scheduleDays: next });
  };

  const monitorOptions: ElectronDisplayInfo[] =
    displays.length > 0
      ? displays
      : [
          {
            id: 'primary',
            label: 'Primary Screen (Web Viewport)',
            bounds: { x: 0, y: 0, width: 1440, height: 900 },
            primary: true,
          },
        ];

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'desktop', label: 'Desktop Access', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    { id: 'positioning', label: 'Positioning & Startup', icon: <Monitor className="w-3.5 h-3.5" /> },
    { id: 'voice_ai', label: 'Voice, AI & 3D', icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'companion', label: 'Companion & Log', icon: <Activity className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="h-full w-full overflow-y-auto nexa-scroll bg-[#0b0f17] px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#f4f6fa]">Settings Console</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Windows Desktop Agent, companion positioning, startup modes, voice DSP, AI providers, and 3D finishing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </div>

        {/* Horizontal Tab Bar */}
        <div
          role="tablist"
          aria-label="Settings Categories"
          className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-[#121826] p-1.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: DESKTOP ACCESS & SUPERVISED WINDOWS AGENT */}
        {activeTab === 'desktop' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#f4f6fa]">Supervised Windows Python Agent</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Local loopback bridge on 127.0.0.1:8765 with session Bearer token authentication.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestAgent}
                    disabled={testingAgent}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#0b0f17] text-xs text-sky-300 hover:text-sky-200 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${testingAgent ? 'animate-spin' : ''}`} />
                    <span>{testingAgent ? 'Testing...' : 'Test Connection'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRestartAgent}
                    disabled={testingAgent}
                    className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#0b0f17] text-xs text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    Restart Agent
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#0b0f17] p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Connection Status</span>
                  <span
                    className={`font-medium ${
                      agentStatus.windowsAgentConnected ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {agentStatus.windowsAgentConnected
                      ? `Connected (${agentStatus.latencyMs ?? 1}ms)`
                      : `Disconnected (${agentStatus.hostPlatform || 'web'} host)`}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Native Modules (pywin32 / UIA)</span>
                  <span className="text-slate-200">
                    {agentStatus.nativeModules
                      ? `pywin32: ${agentStatus.nativeModules.pywin32 ? 'Ready' : 'No'} · UIA: ${
                          agentStatus.nativeModules.uiAutomation ? 'Ready' : 'No'
                        }`
                      : 'Detected when Windows agent connects'}
                  </span>
                </div>
                {agentStatus.lastError && (
                  <div className="pt-2 border-t border-white/[0.06] text-[11px] text-amber-200/90 leading-relaxed">
                    {agentStatus.lastError}
                  </div>
                )}
              </div>

              {/* Emergency Stop Automation */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0b0f17] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#f4f6fa]">Emergency Stop Automation</span>
                  <span
                    className={`text-[11px] font-medium ${
                      agentStatus.automationStopped ? 'text-rose-300' : 'text-emerald-300'
                    }`}
                  >
                    {agentStatus.automationStopped ? 'HALTED' : 'ARMED'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Immediately halts all active OS commands, window arrangement, and allowlisted input automation until resumed.
                </p>
                {agentStatus.automationStopped ? (
                  <button
                    type="button"
                    onClick={onResumeAutomation}
                    className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume Automation</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onEmergencyStop}
                    className="w-full py-2.5 px-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <OctagonAlert className="w-4 h-4" />
                    <span>Emergency Stop Automation</span>
                  </button>
                )}
              </div>

              {/* Browser Permissions */}
              <div className="space-y-2 pt-1">
                <h3 className="text-xs font-semibold text-slate-300">Browser & Host Capabilities</h3>
                {(Object.keys(permissions) as PermissionKey[]).map((key) => {
                  const entry = permissions[key];
                  return (
                    <div
                      key={key}
                      className="flex items-start justify-between gap-3 py-1.5 border-b border-white/[0.06] last:border-b-0"
                    >
                      <div>
                        <div className="text-xs text-slate-200">{entry.label}</div>
                        <div className="text-[11px] text-slate-500">
                          {entry.nativeOnlyNote || entry.description}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!entry.browserSupported}
                        onClick={() => onTogglePermission(key)}
                        className={`px-2.5 py-1 rounded text-[11px] shrink-0 cursor-pointer disabled:opacity-40 ${
                          entry.granted
                            ? 'bg-sky-500/25 text-sky-100'
                            : 'bg-white/[0.05] text-slate-400 hover:text-white'
                        }`}
                      >
                        {entry.browserSupported ? (entry.granted ? 'Granted' : 'Allow') : 'Desktop Only'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 9 Granular Desktop Access Toggles */}
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-[#f4f6fa]">Granular Desktop Access Permissions</h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Every offline desktop command checks both this permission switch and the agent&apos;s strict command allowlist.
                </p>
              </div>
              <div className="space-y-2">
                {DESKTOP_PERMISSION_META.map((item) => {
                  const enabled = desktopAccess[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0b0f17] px-3.5 py-2.5 cursor-pointer hover:border-white/15"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-slate-200">{item.label}</div>
                        <div className="text-[11px] text-slate-500">{item.description}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => onChangeDesktopAccess({ [item.key]: e.target.checked })}
                        className="mt-1 shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: POSITIONING & STARTUP */}
        {activeTab === 'positioning' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Window Positioning */}
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#f4f6fa]">Companion Screen Positioning</h2>
                <button
                  type="button"
                  onClick={onResetFloatingPosition}
                  className="inline-flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Position</span>
                </button>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-slate-400">Active Companion Posture</span>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_POSTURES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onChangePosture(p)}
                      className={`px-2.5 py-1 rounded-lg text-xs capitalize cursor-pointer ${
                        posture === p
                          ? 'bg-sky-500/25 border border-sky-400/50 text-white'
                          : 'bg-[#0b0f17] border border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Target Monitor</span>
                  <select
                    value={floating.preferredMonitorId}
                    onChange={(e) => onChangeFloating({ preferredMonitorId: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    {monitorOptions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label} ({d.bounds.width}x{d.bounds.height})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Corner Anchor</span>
                  <select
                    value={floating.cornerAnchor}
                    onChange={(e) =>
                      onChangeFloating({
                        cornerAnchor: e.target.value as FloatingConfig['cornerAnchor'],
                        position: { x: -1, y: -1 },
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="bottom-right">Bottom-Right</option>
                    <option value="bottom-left">Bottom-Left</option>
                    <option value="custom">Custom Coordinates</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Horizontal Offset (X)</span>
                    <span className="tabular-nums">{floating.offsetX}px</span>
                  </div>
                  <input
                    type="range"
                    min={-400}
                    max={400}
                    step={10}
                    value={floating.offsetX}
                    onChange={(e) => onChangeFloating({ offsetX: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Vertical Offset (Y)</span>
                    <span className="tabular-nums">{floating.offsetY}px</span>
                  </div>
                  <input
                    type="range"
                    min={-400}
                    max={400}
                    step={10}
                    value={floating.offsetY}
                    onChange={(e) => onChangeFloating({ offsetY: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Floating Companion Window Size</span>
                  <span className="tabular-nums">{floating.sizePx}px</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={480}
                  step={10}
                  value={floating.sizePx}
                  onChange={(e) => onChangeFloating({ sizePx: Number(e.target.value) })}
                  className="w-full"
                />
              </label>

              <div className="space-y-2 pt-1">
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Always on Top of Desktop Windows</span>
                  <input
                    type="checkbox"
                    checked={floating.alwaysOnTop}
                    onChange={(e) => onChangeFloating({ alwaysOnTop: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Click-Through Overlay Mode</span>
                  <input
                    type="checkbox"
                    checked={floating.clickThrough}
                    onChange={(e) => onChangeFloating({ clickThrough: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Lock Position (Prevent Drag & Resize)</span>
                  <input
                    type="checkbox"
                    checked={floating.lockedPosition}
                    onChange={(e) => onChangeFloating({ lockedPosition: e.target.checked })}
                  />
                </label>
              </div>
            </section>

            {/* Startup & 6 Activation Modes */}
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#f4f6fa]">Startup & Activation Modes</h2>
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Configure Shortcuts
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Launch Mode</span>
                  <select
                    value={startup.launchMode}
                    onChange={(e) => onChangeStartup({ launchMode: e.target.value as LaunchMode })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="full">Full Studio App</option>
                    <option value="floating">Floating Desktop Companion</option>
                    <option value="minimized">Minimized to System Tray</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Window Close Behavior</span>
                  <select
                    value={startup.closeBehavior}
                    onChange={(e) => onChangeStartup({ closeBehavior: e.target.value as CloseBehavior })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="background">Keep Running in Background</option>
                    <option value="exit">Exit Completely</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                <h3 className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Independent Activation Triggers
                </h3>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>1. Windows Startup Launch (Opt-in, Electron Desktop)</span>
                  <input
                    type="checkbox"
                    checked={startup.activationModes.windowsStartup}
                    onChange={(e) => toggleActivationMode('windowsStartup', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>2. Greet Automatically on App Launch</span>
                  <input
                    type="checkbox"
                    checked={startup.activationModes.appLaunch}
                    onChange={(e) => toggleActivationMode('appLaunch', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>3. Manual Activation (Click / Tray Icon)</span>
                  <input
                    type="checkbox"
                    checked={startup.activationModes.manual}
                    onChange={(e) => toggleActivationMode('manual', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>4. Voice Wake-Word Activation</span>
                  <input
                    type="checkbox"
                    checked={startup.activationModes.wakeWord}
                    onChange={(e) => toggleActivationMode('wakeWord', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>5. Global Keyboard Shortcuts</span>
                  <input
                    type="checkbox"
                    checked={startup.activationModes.shortcut}
                    onChange={(e) => toggleActivationMode('shortcut', e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>6. Scheduled Daily Activation</span>
                  <input
                    type="checkbox"
                    checked={startup.activationModes.scheduled}
                    onChange={(e) => toggleActivationMode('scheduled', e.target.checked)}
                  />
                </label>
              </div>

              {startup.activationModes.scheduled && (
                <div className="rounded-xl border border-white/[0.08] bg-[#0b0f17] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400">Daily Check-In Time</span>
                    <input
                      type="time"
                      value={startup.scheduleTime}
                      onChange={(e) => onChangeStartup({ scheduleTime: e.target.value })}
                      className="px-2 py-1 rounded-lg bg-[#121826] border border-white/10 text-xs text-[#f4f6fa]"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((day) => {
                      const active = startup.scheduleDays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() => toggleScheduleDay(day.id)}
                          className={`px-2 py-1 rounded text-[11px] cursor-pointer ${
                            active
                              ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                              : 'bg-[#121826] text-slate-400 border border-white/10'
                          }`}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: VOICE, AI & 3D */}
        {activeTab === 'voice_ai' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Voice Assistant & DSP */}
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#f4f6fa]">Voice DSP, Language & VAD</h2>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={voice.enabled}
                    onChange={(e) => onChangeVoice({ enabled: e.target.checked })}
                  />
                  <span>Voice Output On</span>
                </label>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Robotic Companion Voice (Web Audio DSP)</span>
                  <input
                    type="checkbox"
                    checked={voice.roboticTone}
                    onChange={(e) => onChangeVoice({ roboticTone: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>VAD Auto-Interrupt (Stop Speaking When I Talk)</span>
                  <input
                    type="checkbox"
                    checked={voice.vadEnabled}
                    onChange={(e) => onChangeVoice({ vadEnabled: e.target.checked })}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Language</span>
                  <select
                    value={voice.language}
                    onChange={(e) =>
                      onChangeVoice({ language: e.target.value as VoiceConfig['language'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="en-ta-mixed">Tamil + English Mixed (Tanglish)</option>
                    <option value="en-US">English</option>
                    <option value="ta-IN">Tamil (தமிழ்)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">TTS Engine</span>
                  <select
                    value={voice.ttsEngine}
                    onChange={(e) =>
                      onChangeVoice({ ttsEngine: e.target.value as VoiceConfig['ttsEngine'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="gemini">Gemini Cloud Audio (Online)</option>
                    <option value="browser">Browser Speech Synthesis (Local)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">TTS Voice Persona</span>
                  <select
                    value={voice.geminiVoiceName}
                    onChange={(e) =>
                      onChangeVoice({
                        geminiVoiceName: e.target.value as VoiceConfig['geminiVoiceName'],
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="Kore">Kore (Warm Female)</option>
                    <option value="Zephyr">Zephyr (Bright Female)</option>
                    <option value="Puck">Puck (Upbeat Male)</option>
                    <option value="Charon">Charon (Calm Male)</option>
                    <option value="Fenrir">Fenrir (Deep Male)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Microphone Mode</span>
                  <select
                    value={voice.micMode}
                    onChange={(e) =>
                      onChangeVoice({ micMode: e.target.value as VoiceConfig['micMode'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="push-to-talk">Push to Talk</option>
                    <option value="continuous">Continuous Listening</option>
                    <option value="wake-word">Wake Word ({voice.wakeWord})</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Wake Word Phrase</span>
                <input
                  type="text"
                  value={voice.wakeWord}
                  onChange={(e) => onChangeVoice({ wakeWord: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Speed</span>
                    <span className="tabular-nums">{voice.speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={voice.speed}
                    onChange={(e) => onChangeVoice({ speed: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Pitch</span>
                    <span className="tabular-nums">{voice.pitch.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={voice.pitch}
                    onChange={(e) => onChangeVoice({ pitch: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Volume</span>
                    <span className="tabular-nums">{Math.round(voice.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={voice.volume}
                    onChange={(e) => onChangeVoice({ volume: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                <span>
                  Speech recognition:{' '}
                  {isSpeechRecognitionSupported() ? 'Browser Ready' : 'Unavailable'}
                </span>
                <button
                  type="button"
                  onClick={onPreviewVoice}
                  className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Test Voice</span>
                </button>
              </div>
            </section>

            <div className="space-y-5">
              {/* Online AI & Search Backend */}
              <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#f4f6fa]">Online AI & Web Search</h2>
                  <button
                    type="button"
                    onClick={handleTestAI}
                    disabled={testingAI}
                    className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    {testingAI ? 'Testing...' : 'Test Connection'}
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlineSearchEnabled}
                    onChange={(e) => onChangeOnlineSearch(e.target.checked)}
                  />
                  <span>Enable Live Internet Browsing in Online Mode</span>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Primary AI Provider</span>
                    <select
                      value={ai.primaryProvider}
                      onChange={(e) => onChangeAI({ primaryProvider: e.target.value as 'gemini' | 'groq' })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                    >
                      <option value="gemini">Gemini</option>
                      <option value="groq">Groq</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Search Engine Backend</span>
                    <select
                      value={ai.searchProvider}
                      onChange={(e) => onChangeAI({ searchProvider: e.target.value as SearchProviderId })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                    >
                      <option value="gemini_grounding">
                        Gemini Search + URL Context {providerStatus.geminiGrounding === false ? '(Unconfigured)' : ''}
                      </option>
                      <option value="tavily">
                        Tavily Search {providerStatus.tavilyConfigured ? '(Ready)' : '(Server Env Needed)'}
                      </option>
                      <option value="exa">
                        Exa Neural Search {providerStatus.exaConfigured ? '(Ready)' : '(Server Env Needed)'}
                      </option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Gemini Model</span>
                    <select
                      value={ai.geminiModel}
                      onChange={(e) =>
                        onChangeAI({ geminiModel: e.target.value as AIProviderConfig['geminiModel'] })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                    >
                      <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                      <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Groq Model</span>
                    <select
                      value={ai.groqModel}
                      onChange={(e) =>
                        onChangeAI({ groqModel: e.target.value as AIProviderConfig['groqModel'] })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                    >
                      <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile</option>
                      <option value="mixtral-8x7b-32768">mixtral-8x7b-32768</option>
                    </select>
                  </label>
                </div>

                {aiTestMsg && <div className="text-xs text-sky-200">{aiTestMsg}</div>}
              </section>

              {/* Image-to-3D & Mesh Finishing Defaults */}
              <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#f4f6fa]">Image-to-3D & Mesh Finishing</h2>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Open 3D Studio
                  </button>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Preferred Generation Engine</span>
                  <select
                    value={imageTo3DSettings.preferredProvider}
                    onChange={(e) =>
                      onChangeImageTo3DSettings({
                        preferredProvider: e.target.value as ImageTo3DProviderId,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="gemini_parametric">Gemini Vision Sculpt (Parametric 3D)</option>
                    <option value="meshy">Meshy Image-to-3D (GLB)</option>
                    <option value="tripo">Tripo3D Image-to-3D (GLB)</option>
                  </select>
                </label>

                <div className="space-y-1.5 text-xs text-slate-300">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Preserve Original Generated Model by Default</span>
                    <input
                      type="checkbox"
                      checked={imageTo3DSettings.preserveOriginalDefault}
                      onChange={(e) =>
                        onChangeImageTo3DSettings({ preserveOriginalDefault: e.target.checked })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Enable Finishing Cleanup Pass</span>
                    <input
                      type="checkbox"
                      checked={imageTo3DSettings.enableFinishing}
                      onChange={(e) =>
                        onChangeImageTo3DSettings({ enableFinishing: e.target.checked })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Fix Normals & Tangents</span>
                    <input
                      type="checkbox"
                      checked={imageTo3DSettings.fixNormals}
                      onChange={(e) =>
                        onChangeImageTo3DSettings({ fixNormals: e.target.checked })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Center & Ground at Y=0</span>
                    <input
                      type="checkbox"
                      checked={imageTo3DSettings.centerAndGround}
                      onChange={(e) =>
                        onChangeImageTo3DSettings({ centerAndGround: e.target.checked })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Remove Degenerate Triangles & Fragments</span>
                    <input
                      type="checkbox"
                      checked={imageTo3DSettings.cleanupBrokenFragments}
                      onChange={(e) =>
                        onChangeImageTo3DSettings({ cleanupBrokenFragments: e.target.checked })
                      }
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Mesh Detail Retention</span>
                    <span className="tabular-nums">{Math.round(imageTo3DSettings.simplifyRatio * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={imageTo3DSettings.simplifyRatio}
                    onChange={(e) =>
                      onChangeImageTo3DSettings({ simplifyRatio: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
              </section>
            </div>
          </div>
        )}

        {/* TAB 4: COMPANION BEHAVIOR, BRANDING & ACTIVITY LOG */}
        {activeTab === 'companion' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Companion Behavior & Performance */}
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#f4f6fa]">Behavior, Branding & Performance</h2>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Personality Profile</span>
                  <select
                    value={behavior.personalityProfile}
                    onChange={(e) =>
                      onChangeBehavior({ personalityProfile: e.target.value as PersonalityProfile })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="playful">Playful</option>
                    <option value="calm">Calm</option>
                    <option value="energetic">Energetic</option>
                    <option value="professional">Professional</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Reaction Frequency</span>
                  <select
                    value={behavior.reactionFrequency}
                    onChange={(e) =>
                      onChangeBehavior({
                        reactionFrequency: e.target.value as BehaviorSettings['reactionFrequency'],
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Autonomous Idle Animations</span>
                  <input
                    type="checkbox"
                    checked={behavior.idleAnimationsEnabled}
                    onChange={(e) => onChangeBehavior({ idleAnimationsEnabled: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Random Micro-Reactions</span>
                  <input
                    type="checkbox"
                    checked={behavior.randomReactionsEnabled}
                    onChange={(e) => onChangeBehavior({ randomReactionsEnabled: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Subtle Reaction Sound Cues</span>
                  <input
                    type="checkbox"
                    checked={behavior.soundEffectsEnabled}
                    onChange={(e) => onChangeBehavior({ soundEffectsEnabled: e.target.checked })}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Animation Speed</span>
                    <span className="tabular-nums">{behavior.animationSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.05}
                    value={behavior.animationSpeed}
                    onChange={(e) => onChangeBehavior({ animationSpeed: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Movement Speed</span>
                    <span className="tabular-nums">{behavior.movementSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.05}
                    value={behavior.movementSpeed}
                    onChange={(e) => onChangeBehavior({ movementSpeed: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Render Quality</span>
                  <select
                    value={performance.quality}
                    onChange={(e) =>
                      onChangePerformance({ quality: e.target.value as PerformanceConfig['quality'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="high">High (Smooth)</option>
                    <option value="balanced">Balanced</option>
                    <option value="eco">Eco Battery</option>
                  </select>
                </label>

                <label className="flex items-center justify-between text-xs text-slate-300 pt-4 cursor-pointer">
                  <span>Reduce Motion</span>
                  <input
                    type="checkbox"
                    checked={performance.reduceMotion}
                    onChange={(e) => onChangePerformance({ reduceMotion: e.target.checked })}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Configurable App Name</span>
                  <input
                    type="text"
                    value={branding.appName}
                    onChange={(e) => onChangeBranding({ appName: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Conversation Tone</span>
                  <select
                    value={personality.tone}
                    onChange={(e) =>
                      onChangePersonality({ tone: e.target.value as PersonalityConfig['tone'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="warm">Warm</option>
                    <option value="friendly">Friendly</option>
                    <option value="calm">Calm</option>
                    <option value="witty">Witty</option>
                    <option value="energetic">Energetic</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Speaking Style Prompt</span>
                <input
                  type="text"
                  value={personality.speakingStyle}
                  onChange={(e) => onChangePersonality({ speakingStyle: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={background.enabled}
                  onChange={(e) => onChangeBackground({ enabled: e.target.checked })}
                />
                <span>Show Studio Background ({background.atmosphereLabel})</span>
              </label>
            </section>

            {/* Activity Audit Log */}
            <section className="rounded-2xl border border-white/10 bg-[#121826] p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#f4f6fa]">Activity & Audit Log</h2>
                  <button
                    type="button"
                    onClick={onClearActivityLog}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Clear Activity Log ({activityLog.length})
                  </button>
                </div>

                {activityLog.length === 0 ? (
                  <div className="rounded-xl border border-white/[0.06] bg-[#0b0f17] p-4 text-xs text-slate-400">
                    No companion actions recorded yet.
                  </div>
                ) : (
                  <div className="max-h-96 overflow-y-auto nexa-scroll space-y-2 pr-1">
                    {activityLog.slice(0, 30).map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-white/[0.07] bg-[#0b0f17] p-3 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-200">{item.action}</span>
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            {item.mode} · {item.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{item.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/[0.07]">
                <span className="text-[11px] text-slate-500">
                  Preferences & saved models persist locally.
                </span>
                <button
                  type="button"
                  onClick={onResetAll}
                  className="text-xs text-rose-300 hover:text-rose-200 cursor-pointer"
                >
                  Reset All Data
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
