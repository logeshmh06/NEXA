import { createInitialAppState } from './characterCatalog';
import { NexaAppState, PermissionKey } from './types';

export const STORAGE_KEY = 'nexa_companion_state_v5';
const LEGACY_V4_KEY = 'nexa_companion_state_v4';
const LEGACY_V3_KEY = 'nexa_companion_state_v3';

export function mergeWithDefaults(partial: Partial<NexaAppState> | null | undefined): NexaAppState {
  const base = createInitialAppState();
  if (
    !partial ||
    typeof partial !== 'object' ||
    (partial.schemaVersion !== 3 && partial.schemaVersion !== 4 && partial.schemaVersion !== 5)
  ) {
    return base;
  }

  return {
    schemaVersion: 5,
    assistantMode: partial.assistantMode === 'offline' ? 'offline' : 'online',
    onlineSearchEnabled:
      typeof partial.onlineSearchEnabled === 'boolean'
        ? partial.onlineSearchEnabled
        : base.onlineSearchEnabled,
    shortcuts: {
      offlineAssistant: {
        ...base.shortcuts.offlineAssistant,
        ...(partial.shortcuts?.offlineAssistant || {}),
      },
      onlineAssistant: {
        ...base.shortcuts.onlineAssistant,
        ...(partial.shortcuts?.onlineAssistant || {}),
      },
    },
    branding: { ...base.branding, ...(partial.branding || {}) },
    activeCharacterId:
      typeof partial.activeCharacterId === 'string' && partial.activeCharacterId.trim()
        ? partial.activeCharacterId
        : base.activeCharacterId,
    savedCharacters:
      Array.isArray(partial.savedCharacters) && partial.savedCharacters.length > 0
        ? partial.savedCharacters.map((c) => ({
            ...c,
            customization: { ...base.customization, ...(c.customization || {}) },
            sourceType: c.sourceType,
            glbModelId: typeof c.glbModelId === 'string' ? c.glbModelId : undefined,
            glbFileName: typeof c.glbFileName === 'string' ? c.glbFileName : undefined,
            thumbnailDataUrl: typeof c.thumbnailDataUrl === 'string' ? c.thumbnailDataUrl : undefined,
            riggingSummary: c.riggingSummary,
          }))
        : base.savedCharacters,
    customization: { ...base.customization, ...(partial.customization || {}) },
    posture: partial.posture || base.posture,
    lighting: { ...base.lighting, ...(partial.lighting || {}) },
    behavior: { ...base.behavior, ...(partial.behavior || {}) },
    imageTo3D: {
      ...base.imageTo3D,
      ...(partial.imageTo3D || {}),
      rigging: {
        ...base.imageTo3D.rigging,
        ...(partial.imageTo3D?.rigging || {}),
      },
    },
    imageTo3DSettings: {
      ...base.imageTo3DSettings,
      ...(partial.imageTo3DSettings || {}),
    },
    background: { ...base.background, ...(partial.background || {}) },
    personality: { ...base.personality, ...(partial.personality || {}) },
    voice: { ...base.voice, ...(partial.voice || {}) },
    ai: { ...base.ai, ...(partial.ai || {}) },
    floating: {
      ...base.floating,
      ...(partial.floating || {}),
      position: {
        ...base.floating.position,
        ...(partial.floating?.position || {}),
      },
    },
    startup: {
      ...base.startup,
      ...(partial.startup || {}),
      activationModes: {
        ...base.startup.activationModes,
        ...(partial.startup?.activationModes || {}),
      },
      scheduleDays: Array.isArray(partial.startup?.scheduleDays)
        ? partial.startup.scheduleDays
        : base.startup.scheduleDays,
    },
    desktopAccess: {
      ...base.desktopAccess,
      ...(partial.desktopAccess || {}),
    },
    performance: { ...base.performance, ...(partial.performance || {}) },
    permissions: {
      ...base.permissions,
      ...(partial.permissions || {}),
    },
    chatHistory:
      Array.isArray(partial.chatHistory) && partial.chatHistory.length > 0
        ? partial.chatHistory.slice(-40)
        : base.chatHistory,
    activityLog:
      Array.isArray(partial.activityLog) && partial.activityLog.length > 0
        ? partial.activityLog.slice(-60)
        : base.activityLog,
  };
}

export function loadLocalState(): NexaAppState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createInitialAppState();
    }
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_V4_KEY) ||
      window.localStorage.getItem(LEGACY_V3_KEY);
    if (!raw) return createInitialAppState();
    return mergeWithDefaults(JSON.parse(raw) as Partial<NexaAppState>);
  } catch {
    return createInitialAppState();
  }
}

export function saveLocalState(state: NexaAppState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore local storage quota exceeded
  }
}

export function setPermissionGranted(
  state: NexaAppState,
  key: PermissionKey,
  granted: boolean,
): NexaAppState {
  const entry = state.permissions[key];
  if (!entry) return state;

  return {
    ...state,
    permissions: {
      ...state.permissions,
      [key]: {
        ...entry,
        granted,
        updatedAt: new Date().toISOString(),
      },
    },
  };
}
