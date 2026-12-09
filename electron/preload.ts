import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('nexaDesktop', {
  onActivateMode: (cb: (mode: 'offline' | 'online') => void) => {
    const listener = (_ev: unknown, mode: 'offline' | 'online') => cb(mode);
    ipcRenderer.on('nexa:activate-mode', listener);
    return () => ipcRenderer.removeListener('nexa:activate-mode', listener);
  },
  onAgentStatus: (cb: (status: unknown) => void) => {
    const listener = (_ev: unknown, status: unknown) => cb(status);
    ipcRenderer.on('nexa:agent-status', listener);
    return () => ipcRenderer.removeListener('nexa:agent-status', listener);
  },
  updateShortcuts: (offline: string, online: string) =>
    ipcRenderer.invoke('nexa:update-shortcuts', { offline, online }),
  setFloatingVisible: (visible: boolean) =>
    ipcRenderer.invoke('nexa:set-floating-visible', visible),
  setClickThrough: (enabled: boolean) =>
    ipcRenderer.invoke('nexa:set-click-through', enabled),
  setStartupEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('nexa:set-startup-enabled', enabled),
  moveFloatingWindow: (x: number, y: number) =>
    ipcRenderer.invoke('nexa:move-floating-window', x, y),
  getDisplays: () => ipcRenderer.invoke('nexa:get-displays'),
  applyFloatingConfig: (config: unknown) =>
    ipcRenderer.invoke('nexa:apply-floating-config', config),
  applyStartupConfig: (config: unknown) =>
    ipcRenderer.invoke('nexa:apply-startup-config', config),
  getAgentStatus: () => ipcRenderer.invoke('nexa:get-agent-status'),
  testAgentConnection: () => ipcRenderer.invoke('nexa:test-agent-connection'),
  restartAgent: () => ipcRenderer.invoke('nexa:restart-agent'),
  stopAutomation: () => ipcRenderer.invoke('nexa:stop-automation'),
  resumeAutomation: () => ipcRenderer.invoke('nexa:resume-automation'),
  quitApp: () => ipcRenderer.invoke('nexa:quit-app'),
});
