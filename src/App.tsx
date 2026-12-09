import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { AssistantWorkspace } from './components/AssistantWorkspace';
import { CharacterStudioPanel } from './components/CharacterStudioPanel';
import { BrowsingStage, ConversationBar } from './components/ConversationBar';
import { FloatingCompanionShell } from './components/FloatingCompanionShell';
import { SettingsDrawer } from './components/SettingsDrawer';
import { ShortcutsPage } from './components/ShortcutsPage';
import { TopBar } from './components/TopBar';
import {
  createDefaultCustomization,
  createInitialAppState,
  DEFAULT_POSTURES,
  deriveBackgroundFromCharacter,
} from './core/characterCatalog';
import { buildCompanionSystemPrompt, parseAIReaction } from './core/emotionParser';
import { matchesKeyboardShortcut, parseOfflineCommand } from './core/offlineCommandEngine';
import { loadLocalState, mergeWithDefaults, saveLocalState, setPermissionGranted } from './core/stateStore';
import {
  ActivityLogEntry,
  AnimationState,
  AssistantMode,
  CameraAnglePreset,
  CharacterCategory,
  CharacterCustomization,
  ChatMessage,
  DesktopAccessPermissions,
  DesktopAgentStatus,
  ElectronDisplayInfo,
  FloatingConfig,
  GroundingSource,
  ImageTo3DSettings,
  NexaAppState,
  PendingConfirmation,
  PermissionKey,
  PostureMode,
  SavedCharacterEntry,
  StartupConfig,
  StudioView,
} from './core/types';
import { playCompanionCue } from './services/soundService';
import { isSpeechRecognitionSupported, NexaVoiceEngine } from './services/voiceService';
import {
  arrayBufferToBase64,
  LoadedGLBAsset,
  loadAndValidateGLBFromUrl,
} from './three/GLBImporter';
import { NexaStage, NexaStageControllerHandle } from './three/NexaStage';

interface NexaDesktopBridge {
  onActivateMode?: (cb: (m: AssistantMode) => void) => () => void;
  onAgentStatus?: (cb: (s: DesktopAgentStatus) => void) => () => void;
  updateShortcuts?: (offline: string, online: string) => Promise<unknown>;
  getDisplays?: () => Promise<{ ok?: boolean; displays?: ElectronDisplayInfo[] }>;
  applyFloatingConfig?: (config: FloatingConfig) => Promise<unknown>;
  applyStartupConfig?: (config: StartupConfig) => Promise<unknown>;
  getAgentStatus?: () => Promise<DesktopAgentStatus>;
  testAgentConnection?: () => Promise<DesktopAgentStatus>;
  restartAgent?: () => Promise<DesktopAgentStatus>;
  stopAutomation?: () => Promise<{ ok?: boolean }>;
  resumeAutomation?: () => Promise<{ ok?: boolean }>;
}

function getDesktopBridge(): NexaDesktopBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { nexaDesktop?: NexaDesktopBridge }).nexaDesktop;
}

const CAMERA_ANGLES: Array<{ id: CameraAnglePreset; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'three_quarter', label: '3/4' },
  { id: 'side', label: 'Side' },
  { id: 'back', label: 'Back' },
  { id: 'top', label: 'Top' },
];

const QUICK_REACTIONS: Array<{ anim: AnimationState; label: string; exp: CharacterCustomization['expression'] }> = [
  { anim: 'waving', label: 'Wave', exp: 'happy' },
  { anim: 'nodding', label: 'Nod', exp: 'smile' },
  { anim: 'clapping', label: 'Clap', exp: 'excited' },
  { anim: 'dancing', label: 'Dance', exp: 'happy' },
  { anim: 'happy_jump', label: 'Jump', exp: 'excited' },
];

export default function App() {
  const [state, setState] = useState<NexaAppState>(() => loadLocalState());
  const [activeView, setActiveView] = useState<StudioView>('home');
  const [cameraPreset, setCameraPreset] = useState<CameraAnglePreset>('front');
  const [cameraResetSeq, setCameraResetSeq] = useState(0);
  const [animationState, setAnimationState] = useState<AnimationState>('idle');
  const [speechAmplitude, setSpeechAmplitude] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isChatBusy, setIsChatBusy] = useState(false);
  const [browsingStage, setBrowsingStage] = useState<BrowsingStage>('idle');
  const [chatError, setChatError] = useState<string | null>(null);
  const [speechBubble, setSpeechBubble] = useState<string | null>(null);
  const [bubbleSources, setBubbleSources] = useState<GroundingSource[]>([]);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [customGLB, setCustomGLB] = useState<LoadedGLBAsset | null>(null);
  const [activeGLBClip, setActiveGLBClip] = useState<string | undefined>(undefined);
  const [displays, setDisplays] = useState<ElectronDisplayInfo[]>([]);
  const [agentStatus, setAgentStatus] = useState<DesktopAgentStatus>({
    status: 'disconnected',
    hostPlatform: 'web',
    windowsAgentConnected: false,
    automationStopped: false,
  });

  const voiceEngineRef = useRef<NexaVoiceEngine | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const stageControllerRef = useRef<NexaStageControllerHandle | null>(null);
  const stageTimersRef = useRef<number[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const lastScheduledMinuteRef = useRef<string>('');

  const animResetRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const tapStreakRef = useRef({ count: 0, lastAt: 0 });
  const serverHydratedRef = useRef(false);
  const activateModeRef = useRef<(m: AssistantMode) => void>(() => {});
  const sendMessageRef = useRef<(text: string) => void>(() => {});

  useEffect(() => {
    document.title = `${state.branding.appName || 'NEXA'} — ${state.customization.name}`;
  }, [state.branding.appName, state.customization.name]);

  useEffect(() => {
    voiceEngineRef.current = new NexaVoiceEngine();
    let cancelled = false;
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const forceFloating = params?.get('floating') === '1';
    const forceMinimized = params?.get('minimized') === '1';

    const restorePersistedGLBIfNeeded = (nextState: NexaAppState) => {
      const activeEntry = nextState.savedCharacters.find((c) => c.id === nextState.activeCharacterId);
      const modelId =
        nextState.imageTo3D.sourceType === 'custom_glb'
          ? nextState.imageTo3D.glbModelId || activeEntry?.glbModelId
          : activeEntry?.sourceType === 'custom_glb'
            ? activeEntry.glbModelId
            : undefined;
      if (!modelId) return;
      const fileName =
        nextState.imageTo3D.glbFileName || activeEntry?.glbFileName || `${nextState.customization.name}.glb`;
      loadAndValidateGLBFromUrl(`/api/models/${encodeURIComponent(modelId)}`, fileName, modelId)
        .then((asset) => {
          if (!cancelled) {
            setCustomGLB(asset);
            setActiveGLBClip(asset.animations[0]?.name);
          }
        })
        .catch(() => {
          // Graceful fallback to parametric rig if persisted GLB file was removed
        });
    };

    const bridge = getDesktopBridge();
    bridge?.getDisplays?.().then((res) => {
      if (!cancelled && Array.isArray(res?.displays)) {
        setDisplays(res.displays);
      }
    }).catch(() => {});

    fetch('/api/offline/bridge-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Partial<DesktopAgentStatus> | null) => {
        if (!cancelled && data) {
          setAgentStatus((prev) => ({
            ...prev,
            hostPlatform: data.hostPlatform || prev.hostPlatform,
            windowsAgentConnected: Boolean(data.windowsAgentConnected),
            automationStopped: Boolean(data.automationStopped),
            latencyMs: data.latencyMs,
            nativeModules: data.nativeModules,
            lastError: data.lastError,
            status: data.windowsAgentConnected ? 'connected' : 'disconnected',
          }));
        }
      })
      .catch(() => {});

    const applyInitialWindowBehavior = (nextState: NexaAppState) => {
      if (forceMinimized) {
        nextState.floating.enabled = false;
      } else if (forceFloating) {
        nextState.floating.enabled = true;
      } else if (nextState.startup.launchMode === 'floating') {
        nextState.floating.enabled = true;
      }
      bridge?.applyFloatingConfig?.(nextState.floating);
      bridge?.applyStartupConfig?.(nextState.startup);
      if (nextState.startup.activationModes.appLaunch && !forceMinimized) {
        setAnimationState('waking_up');
        if (animResetRef.current) window.clearTimeout(animResetRef.current);
        animResetRef.current = window.setTimeout(() => {
          setAnimationState((curr) => (curr === 'waking_up' ? 'idle' : curr));
        }, 2200);
        setSpeechBubble(nextState.personality.greetingMessage);
        if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
        bubbleTimerRef.current = window.setTimeout(() => setSpeechBubble(null), 4200);
      }
    };

    fetch('/api/state')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { state?: Partial<NexaAppState> | null } | null) => {
        if (!cancelled && data?.state) {
          const merged = mergeWithDefaults(data.state);
          applyInitialWindowBehavior(merged);
          setState(merged);
          restorePersistedGLBIfNeeded(merged);
        } else if (!cancelled) {
          const copy = mergeWithDefaults(stateRef.current);
          applyInitialWindowBehavior(copy);
          setState(copy);
          restorePersistedGLBIfNeeded(copy);
        }
        serverHydratedRef.current = true;
      })
      .catch(() => {
        if (!cancelled) {
          const copy = mergeWithDefaults(stateRef.current);
          applyInitialWindowBehavior(copy);
          setState(copy);
          restorePersistedGLBIfNeeded(copy);
        }
        serverHydratedRef.current = true;
      });

    const unsubDesktop = bridge?.onActivateMode?.((m) => activateModeRef.current(m));
    const unsubAgent = bridge?.onAgentStatus?.((s) => {
      if (!cancelled && s) setAgentStatus(s);
    });

    return () => {
      cancelled = true;
      unsubDesktop?.();
      unsubAgent?.();
      abortCtrlRef.current?.abort();
      stageTimersRef.current.forEach((id) => window.clearTimeout(id));
      voiceEngineRef.current?.stopListening();
      voiceEngineRef.current?.stopVADMonitoring();
      voiceEngineRef.current?.stopSpeaking();
    };
  }, []);

  useEffect(() => {
    saveLocalState(state);
    if (!serverHydratedRef.current) return;
    const t = window.setTimeout(() => {
      fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state }),
      }).catch(() => {});
    }, 650);
    return () => clearTimeout(t);
  }, [state]);

  const clearStageTimers = useCallback(() => {
    stageTimersRef.current.forEach((id) => window.clearTimeout(id));
    stageTimersRef.current = [];
  }, []);

  const showBubble = useCallback((text: string, ms = 5500, sources: GroundingSource[] = []) => {
    setSpeechBubble(text);
    setBubbleSources(sources);
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = window.setTimeout(() => {
      setSpeechBubble(null);
      setBubbleSources([]);
    }, ms);
  }, []);

  const scheduleAnimationReturn = useCallback((nextAnim: AnimationState, durationMs = 2800) => {
    setAnimationState(nextAnim);
    if (animResetRef.current) window.clearTimeout(animResetRef.current);
    animResetRef.current = window.setTimeout(() => setAnimationState('idle'), durationMs);
  }, []);

  const appendActivityLog = useCallback((entry: Omit<ActivityLogEntry, 'id' | 'timestamp'>) => {
    const fullEntry: ActivityLogEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    setState((prev) => ({
      ...prev,
      activityLog: [fullEntry, ...prev.activityLog].slice(0, 60),
    }));
  }, []);

  const speakText = useCallback((text: string, forceLocalOffline?: boolean) => {
    const snapshot = stateRef.current;
    const cfg = snapshot.voice;
    if (!cfg.enabled || !voiceEngineRef.current) return;
    const useOfflineTts = forceLocalOffline ?? snapshot.assistantMode === 'offline';
    voiceEngineRef.current.speak(
      text,
      cfg,
      {
        onStart: () => {
          setIsSpeaking(true);
          setAnimationState('talking');
        },
        onAmplitude: (amp) => setSpeechAmplitude(amp),
        onEnd: () => {
          setIsSpeaking(false);
          setSpeechAmplitude(0);
          setAnimationState('idle');
        },
      },
      useOfflineTts,
    );
  sendMessageRef.current = handleSendMessage;

  // Scheduled companion activation timer
  useEffect(() => {
    const id = window.setInterval(() => {
      const { startup, customization } = stateRef.current;
      if (!startup.activationModes.scheduled || !startup.scheduleTime) return;
      const now = new Date();
      const dayCodes = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const day = dayCodes[now.getDay()];
      if (!startup.scheduleDays.includes(day)) return;
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;
      if (hhmm !== startup.scheduleTime) return;
      const key = `${now.toDateString()}-${hhmm}`;
      if (lastScheduledMinuteRef.current === key) return;
      lastScheduledMinuteRef.current = key;

      setState((prev) => ({
        ...prev,
        floating: { ...prev.floating, hidden: false },
      }));
      scheduleAnimationReturn('waking_up', 2600);
      showBubble(`Scheduled wake-up: ${customization.name} is ready to help!`, 5000);
    }, 20000);
    return () => window.clearInterval(id);
  }, [scheduleAnimationReturn, showBubble]);

  // VAD microphone auto-interrupt when user speaks while companion is talking
  useEffect(() => {
    const engine = voiceEngineRef.current;
    if (!engine) return;
    if (!state.voice.vadEnabled || !state.voice.enabled) {
      engine.stopVADMonitoring();
      return;
    }
    void engine.startVADMonitoring({
      threshold: 0.048,
      onSpeechStart: () => {
        if (isSpeakingRef.current) {
          engine.stopSpeaking();
          setIsSpeaking(false);
          setSpeechAmplitude(0);
          setAnimationState('listening');
        }
      },
      onSpeechEnd: () => {
        if (!isSpeakingRef.current) {
          setAnimationState('idle');
        }
      },
      onError: () => {
        // Silently degrade if browser/container has no mic hardware
      },
    });
    return () => {
      engine.stopVADMonitoring();
    };
  }, [state.voice.vadEnabled, state.voice.enabled]);

  // Auto wake-word mode when enabled in Startup Activation Modes
  useEffect(() => {
    const engine = voiceEngineRef.current;
    if (!engine) return;
    if (!state.startup.activationModes.wakeWord || !isSpeechRecognitionSupported()) {
      return;
    }
    const started = engine.startListening(
      { ...stateRef.current.voice, micMode: 'wake-word' },
      {
        onInterim: (chunk) => setInterimTranscript(chunk),
        onFinal: (finalText) => {
          setInterimTranscript('');
          sendMessageRef.current(finalText);
        },
        onWakeWordDetected: () => {
          scheduleAnimationReturn('waking_up', 1600);
        },
        onError: () => {
          setIsListening(false);
        },
        onEnd: () => {
          setIsListening(false);
        },
      },
    );
    if (started) setIsListening(true);
    return () => {
      engine.stopListening();
    };
  }, [state.startup.activationModes.wakeWord, scheduleAnimationReturn]);
  }, []);

  const handleStopRequest = useCallback(() => {
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    clearStageTimers();
    voiceEngineRef.current?.stopSpeaking();
    setIsSpeaking(false);
    setSpeechAmplitude(0);
    setIsChatBusy(false);
    setBrowsingStage('idle');
    setAnimationState('idle');
    showBubble('Stopped current action.', 2400);
  }, [clearStageTimers, showBubble]);

  const handleSelectMode = useCallback(
    (mode: AssistantMode) => {
      setChatError(null);
      setPendingConfirmation(null);
      setState((prev) => ({
        ...prev,
        assistantMode: mode,
        customization: {
          ...prev.customization,
          expression: mode === 'offline' ? 'smile' : 'happy',
        },
      }));
      playCompanionCue('mode', stateRef.current.behavior.soundEffectsEnabled, stateRef.current.voice.volume);
      if (activeView !== 'assistant') {
        setActiveView('home');
      }
      scheduleAnimationReturn(mode === 'offline' ? 'listening' : 'waving', 1800);
      showBubble(
        mode === 'offline'
          ? 'Offline Desktop Companion active (local commands, no cloud AI).'
          : 'Online AI Assistant active (conversational AI + web search).',
        3600,
      );
      window.setTimeout(() => chatInputRef.current?.focus(), 60);
    },
    [activeView, scheduleAnimationReturn, showBubble],
  );
  activateModeRef.current = handleSelectMode;

  // Global in-app keyboard shortcuts for Shortcut A (Offline) & Shortcut B (Online)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const inShortcutRecorder = activeView === 'shortcuts' && target?.tagName !== 'INPUT';
      if (inShortcutRecorder) return;

      const { shortcuts } = stateRef.current;
      if (
        shortcuts.offlineAssistant.enabled &&
        matchesKeyboardShortcut(ev, shortcuts.offlineAssistant.combo)
      ) {
        ev.preventDefault();
        handleSelectMode('offline');
        return;
      }
      if (
        shortcuts.onlineAssistant.enabled &&
        matchesKeyboardShortcut(ev, shortcuts.onlineAssistant.combo)
      ) {
        ev.preventDefault();
        handleSelectMode('online');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, handleSelectMode]);

  const executeOfflineAction = useCallback(
    async (action: string, label: string, args: Record<string, string>) => {
      const snapshot = stateRef.current;
      const res = await fetch('/api/offline/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          args,
          permissions: snapshot.desktopAccess,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        requiresWindowsAgent?: boolean;
        stopped?: boolean;
        permissionDenied?: boolean;
      };

      const succeeded = res.ok && Boolean(data.ok);
      if (data.stopped || (action === 'stop_automation' && succeeded)) {
        setAgentStatus((prev) => ({ ...prev, automationStopped: true }));
      } else if (action === 'resume_automation' && succeeded) {
        setAgentStatus((prev) => ({ ...prev, automationStopped: false }));
      }

      const replyText =
        data.reply ||
        (succeeded ? `Executed ${label}.` : `Unable to complete ${label}.`);

      const status: ActivityLogEntry['status'] = data.requiresWindowsAgent
        ? 'requires_windows_agent'
        : succeeded
          ? 'executed'
          : 'error';

      const emotion = succeeded ? 'happy' : data.requiresWindowsAgent ? 'confused' : 'sad';
      const anim = succeeded ? 'thumbs_up' : data.requiresWindowsAgent ? 'thinking' : 'confused';

      const replyMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: replyText,
        timestamp: new Date().toISOString(),
        mode: 'offline',
        emotion,
        animation: anim,
      };

      setState((prev) => ({
        ...prev,
        customization: { ...prev.customization, expression: emotion },
        chatHistory: [...prev.chatHistory, replyMsg].slice(-50),
      }));

      appendActivityLog({
        mode: 'offline',
        action: label,
        detail: replyText,
        status,
      });

      playCompanionCue(succeeded ? 'confirm' : 'error', snapshot.behavior.soundEffectsEnabled, snapshot.voice.volume);
      showBubble(replyText, 7000);
      if (snapshot.voice.enabled) {
        speakText(replyText, true);
      } else {
        scheduleAnimationReturn(anim, 2600);
      }
    },
    [appendActivityLog, scheduleAnimationReturn, showBubble, speakText],
  );

  const handleConfirmAction = useCallback(async () => {
    if (!pendingConfirmation) return;
    const item = pendingConfirmation;
    setPendingConfirmation(null);
    setIsChatBusy(true);
    setAnimationState('thinking');
    try {
      await executeOfflineAction(item.action, item.label, item.args);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Offline action failed.';
      setChatError(msg);
      scheduleAnimationReturn('sad', 2000);
    } finally {
      setIsChatBusy(false);
    }
  }, [executeOfflineAction, pendingConfirmation, scheduleAnimationReturn]);

  const handleCancelAction = useCallback(() => {
    if (!pendingConfirmation) return;
    const item = pendingConfirmation;
    setPendingConfirmation(null);
    const cancelText = `Cancelled "${item.label}". No system action was performed.`;
    appendActivityLog({
      mode: 'offline',
      action: item.label,
      detail: cancelText,
      status: 'cancelled',
    });
    showBubble(cancelText, 4000);
    scheduleAnimationReturn('smiling', 1800);
  }, [appendActivityLog, pendingConfirmation, scheduleAnimationReturn, showBubble]);

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      const snapshot = stateRef.current;

      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: new Date().toISOString(),
        mode: snapshot.assistantMode,
      };

      setState((prev) => ({
        ...prev,
        chatHistory: [...prev.chatHistory, userMsg].slice(-50),
      }));
      setChatError(null);
      setIsChatBusy(true);
      setAnimationState('thinking');

      try {
        if (snapshot.assistantMode === 'offline') {
          const parsed = parseOfflineCommand(text);
          if (!parsed.matched) {
            const replyMsg: ChatMessage = {
              id: `assistant-${Date.now()}`,
              role: 'assistant',
              content: parsed.summary,
              timestamp: new Date().toISOString(),
              mode: 'offline',
              emotion: 'confused',
              animation: 'confused',
            };
            setState((prev) => ({
              ...prev,
              customization: { ...prev.customization, expression: 'confused' },
              chatHistory: [...prev.chatHistory, replyMsg].slice(-50),
            }));
            appendActivityLog({
              mode: 'offline',
              action: 'Unrecognized Command',
              detail: text,
              status: 'error',
            });
            showBubble(parsed.summary, 6500);
            if (snapshot.voice.enabled) {
              speakText(parsed.summary, true);
            } else {
              scheduleAnimationReturn('confused', 2400);
            }
            return;
          }

          if (parsed.requiresConfirmation) {
            setPendingConfirmation({
              id: `conf-${Date.now()}`,
              action: parsed.action,
              label: parsed.label,
              warning: parsed.destructiveWarning || `Confirm execution of ${parsed.label}.`,
              args: parsed.args,
            });
            showBubble(`Please confirm: ${parsed.label}`, 6000);
            scheduleAnimationReturn('surprised', 1800);
            return;
          }

          await executeOfflineAction(parsed.action, parsed.label, parsed.args);
          return;
        }

        // Online AI Mode (Cloud AI + optional live Web Search / URL summarization)
        clearStageTimers();
        if (snapshot.onlineSearchEnabled) {
          setBrowsingStage('searching');
          stageTimersRef.current.push(
            window.setTimeout(() => setBrowsingStage('reading'), 750),
            window.setTimeout(() => setBrowsingStage('analyzing'), 1600),
          );
        } else {
          setBrowsingStage('analyzing');
        }

        const ctrl = new AbortController();
        abortCtrlRef.current = ctrl;

        const systemInstruction = buildCompanionSystemPrompt(
          snapshot.customization,
          snapshot.personality,
          snapshot.voice,
          snapshot.branding.appName,
        );
        const historyPayload = snapshot.ai.includeMemory
          ? snapshot.chatHistory.slice(-snapshot.ai.maxHistoryTurns).map((m) => ({
              role: m.role,
              content: m.content,
            }))
          : [];

        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            systemInstruction,
            primaryProvider: snapshot.ai.primaryProvider,
            geminiModel: snapshot.ai.geminiModel,
            groqModel: snapshot.ai.groqModel,
            searchProvider: snapshot.ai.searchProvider,
            autoFallback: snapshot.ai.autoFallback,
            enableWebSearch: snapshot.onlineSearchEnabled,
          }),
        });

        setBrowsingStage('preparing');
        const data = (await res.json()) as {
          text?: string;
          provider?: 'gemini' | 'groq';
          model?: string;
          groundingSources?: GroundingSource[];
          browsingUsed?: boolean;
          error?: string;
        };

        if (!res.ok || !data.text) {
          throw new Error(data.error || 'Companion response unavailable.');
        }

        const parsed = parseAIReaction(data.text);
        const sources = Array.isArray(data.groundingSources) ? data.groundingSources : [];
        const replyMsg: ChatMessage = {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: parsed.cleanText,
          timestamp: new Date().toISOString(),
          mode: 'online',
          provider: data.provider,
          model: data.model,
          emotion: parsed.emotion,
          animation: parsed.animation,
          groundingSources: sources,
          browsingUsed: Boolean(data.browsingUsed || sources.length > 0),
        };

        setState((prev) => ({
          ...prev,
          customization: { ...prev.customization, expression: parsed.emotion },
          chatHistory: [...prev.chatHistory, replyMsg].slice(-50),
        }));

        appendActivityLog({
          mode: 'online',
          action: data.model || data.provider || 'Online AI',
          detail: text.slice(0, 90),
          status: 'answered',
        });

        playCompanionCue('happy', snapshot.behavior.soundEffectsEnabled, snapshot.voice.volume);
        showBubble(parsed.cleanText, 7500, sources);
        if (snapshot.voice.enabled) {
          speakText(parsed.cleanText, false);
        } else {
          scheduleAnimationReturn(parsed.animation, 2800);
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          appendActivityLog({
            mode: snapshot.assistantMode,
            action: 'Request Stopped',
            detail: 'Cancelled by user.',
            status: 'cancelled',
          });
          return;
        }
        const msg = err instanceof Error ? err.message : 'Unable to reach assistant service.';
        setChatError(msg);
        setState((prev) => ({
          ...prev,
          customization: { ...prev.customization, expression: 'sad' },
        }));
        appendActivityLog({
          mode: snapshot.assistantMode,
          action: 'Assistant Request Failed',
          detail: msg,
          status: 'error',
        });
        playCompanionCue('error', snapshot.behavior.soundEffectsEnabled, snapshot.voice.volume);
        scheduleAnimationReturn('sad', 2200);
      } finally {
        clearStageTimers();
        abortCtrlRef.current = null;
        setBrowsingStage('idle');
        setIsChatBusy(false);
      }
    },
    [appendActivityLog, clearStageTimers, executeOfflineAction, scheduleAnimationReturn, showBubble, speakText],
  );

  const handleToggleMic = useCallback(() => {
    const engine = voiceEngineRef.current;
    if (!engine) return;
    if (isListening) {
      engine.stopListening();
      setIsListening(false);
      setInterimTranscript('');
      setAnimationState('idle');
      return;
    }

    setChatError(null);
    setState((prev) => setPermissionGranted(prev, 'microphone', true));
    const started = engine.startListening(stateRef.current.voice, {
      onInterim: (chunk) => {
        setInterimTranscript(chunk);
        setAnimationState('listening');
      },
      onFinal: (finalText) => {
        setInterimTranscript('');
        handleSendMessage(finalText);
      },
      onWakeWordDetected: () => scheduleAnimationReturn('surprised', 1100),
      onError: (err) => {
        setChatError(err);
        setIsListening(false);
        setAnimationState('idle');
      },
      onEnd: () => {
        setIsListening(false);
        setInterimTranscript('');
      },
    });
    if (started) {
      setIsListening(true);
      setAnimationState('listening');
    }
  }, [handleSendMessage, isListening, scheduleAnimationReturn]);

  const handleCharacterTap = useCallback(
    (part: string) => {
      const now = Date.now();
      if (now - tapStreakRef.current.lastAt < 1800) {
        tapStreakRef.current.count += 1;
      } else {
        tapStreakRef.current.count = 1;
      }
      tapStreakRef.current.lastAt = now;
      playCompanionCue('tap', stateRef.current.behavior.soundEffectsEnabled, stateRef.current.voice.volume);

      if (tapStreakRef.current.count >= 3) {
        setState((prev) => ({
          ...prev,
          customization: { ...prev.customization, expression: 'wink' },
        }));
        scheduleAnimationReturn('happy_jump', 2400);
        showBubble(`Hehe — ${stateRef.current.customization.name} likes the company!`, 2800);
      } else if (part === 'hand' || part === 'arm') {
        setState((prev) => ({
          ...prev,
          customization: { ...prev.customization, expression: 'happy' },
        }));
        scheduleAnimationReturn('waving', 2400);
      } else {
        setState((prev) => ({
          ...prev,
          customization: { ...prev.customization, expression: 'smile' },
        }));
        scheduleAnimationReturn('smiling', 2200);
      }
    },
    [scheduleAnimationReturn, showBubble],
  );

  const handleUpdatePosture = useCallback(
    (nextPosture: PostureMode) => {
      setState((prev) => ({ ...prev, posture: nextPosture }));
      if (nextPosture === 'sitting' || nextPosture === 'resting') {
        scheduleAnimationReturn('sitting_down', 1200);
      } else if (nextPosture === 'standing' || nextPosture === 'leaning') {
        scheduleAnimationReturn('standing_up', 1200);
      }
    },
    [scheduleAnimationReturn],
  );

  // Character Studio CRUD
  const handleSelectSavedCharacter = useCallback(
    async (entry: SavedCharacterEntry) => {
      if (entry.sourceType === 'custom_glb' && entry.glbModelId) {
        try {
          const asset = await loadAndValidateGLBFromUrl(
            `/api/models/${encodeURIComponent(entry.glbModelId)}`,
            entry.glbFileName || `${entry.name}.glb`,
            entry.glbModelId,
          );
          setCustomGLB(asset);
          setActiveGLBClip(asset.animations[0]?.name);
          setState((prev) => ({
            ...prev,
            activeCharacterId: entry.id,
            posture: entry.posture || prev.posture,
            customization: { ...entry.customization },
            background: deriveBackgroundFromCharacter(entry.customization),
            imageTo3D: {
              sourceType: 'custom_glb',
              glbModelId: entry.glbModelId,
              glbFileName: entry.glbFileName || asset.report.fileName,
              detectedSummary: entry.summary,
              confidenceLabel: 'High (Multi-Angle)',
              uncertainDetails: asset.report.warnings,
              rigging: entry.riggingSummary || {
                rigged: asset.report.boneCount > 0,
                boneCount: asset.report.boneCount,
                supportedPostures:
                  asset.report.humanoidBonesMapped.length >= 3 ? ['sitting', 'standing', 'floating'] : ['floating'],
                blendShapes: [],
                workflowNote:
                  asset.report.boneCount > 0
                    ? `Detected ${asset.report.boneCount} bones (${asset.report.animationClips.length} embedded clips).`
                    : 'Static unrigged mesh: root breathing & floating motion enabled.',
              },
            },
          }));
          scheduleAnimationReturn('waving', 2200);
          showBubble(`Loaded ${entry.name}.`, 3000);
          return;
        } catch {
          setChatError(`Model loading failed: could not restore GLB file for "${entry.name}".`);
        }
      }

      setCustomGLB(null);
      setActiveGLBClip(undefined);
      setState((prev) => ({
        ...prev,
        activeCharacterId: entry.id,
        posture: entry.posture || prev.posture,
        customization: { ...entry.customization },
        background: deriveBackgroundFromCharacter(entry.customization),
        imageTo3D: {
          sourceType: entry.sourceType || 'default_companion',
          glbModelId: entry.glbModelId,
          glbFileName: entry.glbFileName,
          detectedSummary: `${entry.name}: ${entry.summary}`,
          confidenceLabel: 'High (Multi-Angle)',
          uncertainDetails: [],
          rigging: entry.riggingSummary || {
            rigged: true,
            boneCount: 16,
            supportedPostures: DEFAULT_POSTURES,
            blendShapes: ['blink', 'smile', 'surprised', 'thinking', 'sad', 'wink', 'shy', 'lip_sync'],
            workflowNote: 'Full articulated 16-joint compact skeleton active.',
          },
        },
      }));
      scheduleAnimationReturn('waving', 2400);
      showBubble(`Loaded ${entry.name}.`, 3000);
    },
    [scheduleAnimationReturn, showBubble],
  );

  const handleSaveCurrentCharacter = useCallback(
    async (
      nameOverride?: string,
      category?: CharacterCategory,
      options?: { overrideGLB?: LoadedGLBAsset | null },
    ) => {
      const snapshot = stateRef.current;
      const activeAsset = options?.overrideGLB !== undefined ? options.overrideGLB : customGLB;
      const thumbnailDataUrl = stageControllerRef.current?.captureThumbnail() || undefined;
      let persistedModelId = activeAsset?.modelId || snapshot.imageTo3D.glbModelId;
      let persistedFileName = activeAsset?.report.fileName || snapshot.imageTo3D.glbFileName;

      // Ensure active 3D model has a persisted .glb on disk when custom GLB or Image-to-3D is saved
      if (!persistedModelId && (activeAsset?.sourceBuffer || snapshot.imageTo3D.sourceType === 'image_to_3d')) {
        try {
          const glbBuffer =
            activeAsset?.sourceBuffer || (await stageControllerRef.current?.exportGLB());
          if (glbBuffer && glbBuffer.byteLength > 12) {
            const fileName =
              persistedFileName ||
              `${(nameOverride || snapshot.customization.name || 'companion').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.glb`;
            const res = await fetch('/api/models', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fileName,
                base64: arrayBufferToBase64(glbBuffer),
              }),
            });
            if (res.ok) {
              const data = (await res.json()) as { modelId?: string };
              if (data.modelId) {
                persistedModelId = data.modelId;
                persistedFileName = fileName;
                if (activeAsset) activeAsset.modelId = data.modelId;
              }
            }
          }
        } catch {
          // Proceed with metadata & parametric save even if binary export fails
        }
      }

      setState((prev) => {
        const nextName = (nameOverride || prev.customization.name || 'Custom Bot').trim();
        const idx = prev.savedCharacters.findIndex((c) => c.id === prev.activeCharacterId);
        const updatedCust = { ...prev.customization, name: nextName };
        const now = new Date().toISOString();
        const nextSourceType = activeAsset ? 'custom_glb' : prev.imageTo3D.sourceType;
        const summaryText =
          prev.imageTo3D.sourceType === 'image_to_3d' || activeAsset
            ? prev.imageTo3D.detectedSummary
            : idx >= 0
              ? prev.savedCharacters[idx].summary
              : 'Custom sculpted 3D companion.';

        if (idx >= 0) {
          const nextList = [...prev.savedCharacters];
          nextList[idx] = {
            ...nextList[idx],
            name: nextName,
            category: category || nextList[idx].category,
            summary: summaryText,
            posture: prev.posture,
            customization: updatedCust,
            sourceType: nextSourceType,
            glbModelId: persistedModelId,
            glbFileName: persistedFileName,
            thumbnailDataUrl: thumbnailDataUrl || nextList[idx].thumbnailDataUrl,
            riggingSummary: prev.imageTo3D.rigging,
            updatedAt: now,
          };
          return {
            ...prev,
            customization: updatedCust,
            imageTo3D: {
              ...prev.imageTo3D,
              glbModelId: persistedModelId,
              glbFileName: persistedFileName,
            },
            savedCharacters: nextList,
          };
        }

        const newId = `char-${Date.now()}`;
        const newEntry: SavedCharacterEntry = {
          id: newId,
          name: nextName,
          category: category || (updatedCust.archetype === 'robot_companion' ? 'Robots' : 'Companions'),
          summary: summaryText,
          posture: prev.posture,
          customization: updatedCust,
          sourceType: nextSourceType,
          glbModelId: persistedModelId,
          glbFileName: persistedFileName,
          thumbnailDataUrl,
          riggingSummary: prev.imageTo3D.rigging,
          updatedAt: now,
        };
        return {
          ...prev,
          activeCharacterId: newId,
          customization: updatedCust,
          imageTo3D: {
            ...prev.imageTo3D,
            glbModelId: persistedModelId,
            glbFileName: persistedFileName,
          },
          savedCharacters: [newEntry, ...prev.savedCharacters],
        };
      });
    },
    [customGLB],
  );

  const handleCreateNewCharacter = useCallback(() => {
    setCustomGLB(null);
    setActiveGLBClip(undefined);
    const id = `char-${Date.now()}`;
    const base = {
      ...createDefaultCustomization(),
      name: `NEXA-${Math.floor(10 + Math.random() * 89)}`,
    };
    const entry: SavedCharacterEntry = {
      id,
      name: base.name,
      category: 'Robots',
      summary: 'New custom 3D chibi robot companion.',
      posture: 'standing',
      customization: base,
      updatedAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      activeCharacterId: id,
      posture: 'standing',
      customization: base,
      savedCharacters: [entry, ...prev.savedCharacters],
    }));
  }, []);

  const handleDuplicateCharacter = useCallback(() => {
    setState((prev) => {
      const id = `char-${Date.now()}`;
      const copyName = `${prev.customization.name} Copy`;
      const copyCust = { ...prev.customization, name: copyName };
      const existing = prev.savedCharacters.find((c) => c.id === prev.activeCharacterId);
      const entry: SavedCharacterEntry = {
        id,
        name: copyName,
        category: existing?.category || 'Robots',
        summary: existing?.summary || 'Duplicated companion profile.',
        posture: prev.posture,
        customization: copyCust,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        activeCharacterId: id,
        customization: copyCust,
        savedCharacters: [entry, ...prev.savedCharacters],
      };
    });
  }, []);

  const handleDeleteCharacter = useCallback((id: string) => {
    setState((prev) => {
      const remaining = prev.savedCharacters.filter((c) => c.id !== id);
      if (remaining.length === 0) return prev;
      const nextActive = prev.activeCharacterId === id ? remaining[0] : null;
      return {
        ...prev,
        savedCharacters: remaining,
        ...(nextActive
          ? {
              activeCharacterId: nextActive.id,
              posture: nextActive.posture,
              customization: { ...nextActive.customization },
            }
          : {}),
      };
    });
  }, []);

  const handleTogglePermission = async (key: PermissionKey) => {
    const entry = stateRef.current.permissions[key];
    if (!entry || !entry.browserSupported) return;
    const nextGrant = !entry.granted;
    if (key === 'notifications' && nextGrant && 'Notification' in window) {
      const perm = await Notification.requestPermission();
      if (perm === 'denied') {
        setState((prev) => setPermissionGranted(prev, key, false));
        return;
      }
    }
    setState((prev) => setPermissionGranted(prev, key, nextGrant));
  };

  const handleTestAgentConnection = useCallback(async (): Promise<DesktopAgentStatus> => {
    const bridge = getDesktopBridge();
    if (bridge?.testAgentConnection) {
      const next = await bridge.testAgentConnection();
      setAgentStatus(next);
      return next;
    }
    const res = await fetch('/api/offline/test-connection', { method: 'POST' });
    const data = (await res.json()) as Partial<DesktopAgentStatus> & { ok?: boolean };
    const next: DesktopAgentStatus = {
      status: data.windowsAgentConnected ? 'connected' : 'disconnected',
      hostPlatform: data.hostPlatform || 'web',
      windowsAgentConnected: Boolean(data.windowsAgentConnected),
      automationStopped: Boolean(data.automationStopped),
      latencyMs: data.latencyMs,
      nativeModules: data.nativeModules,
      lastError: data.lastError,
    };
    setAgentStatus(next);
    return next;
  }, []);

  const handleRestartAgent = useCallback(async (): Promise<DesktopAgentStatus> => {
    const bridge = getDesktopBridge();
    if (bridge?.restartAgent) {
      const next = await bridge.restartAgent();
      setAgentStatus(next);
      return next;
    }
    return handleTestAgentConnection();
  }, [handleTestAgentConnection]);

  const handleEmergencyStop = useCallback(async () => {
    handleStopRequest();
    const bridge = getDesktopBridge();
    try {
      await Promise.all([
        fetch('/api/offline/stop', { method: 'POST' }),
        bridge?.stopAutomation?.(),
      ]);
    } catch {
      // keep safe stopped state locally even if bridge unreachable
    }
    setAgentStatus((prev) => ({ ...prev, automationStopped: true }));
    appendActivityLog({
      mode: 'offline',
      action: 'Emergency Stop Automation',
      detail: 'All offline OS/window/input automation halted until resumed.',
      status: 'confirmed',
    });
    showBubble('Emergency Stop active — automation halted.', 4200);
  }, [appendActivityLog, handleStopRequest, showBubble]);

  const handleResumeAutomation = useCallback(async () => {
    const bridge = getDesktopBridge();
    try {
      await Promise.all([
        fetch('/api/offline/resume', { method: 'POST' }),
        bridge?.resumeAutomation?.(),
      ]);
    } catch {
      // ignore unreachable bridge
    }
    setAgentStatus((prev) => ({ ...prev, automationStopped: false }));
    appendActivityLog({
      mode: 'offline',
      action: 'Resume Automation',
      detail: 'Desktop automation execution re-enabled.',
      status: 'executed',
    });
    showBubble('Automation resumed.', 3200);
  }, [appendActivityLog, showBubble]);

  const updateFloatingState = useCallback((patch: Partial<FloatingConfig>) => {
    setState((prev) => {
      const nextFloating = { ...prev.floating, ...patch };
      getDesktopBridge()?.applyFloatingConfig?.(nextFloating);
      return { ...prev, floating: nextFloating };
    });
  }, []);

  const updateStartupState = useCallback((patch: Partial<StartupConfig>) => {
    setState((prev) => {
      const nextStartup: StartupConfig = {
        ...prev.startup,
        ...patch,
        activationModes: patch.activationModes
          ? { ...prev.startup.activationModes, ...patch.activationModes }
          : prev.startup.activationModes,
      };
      getDesktopBridge()?.applyStartupConfig?.(nextStartup);
      return { ...prev, startup: nextStartup };
    });
  }, []);

  if (state.floating.enabled) {
    return (
      <FloatingCompanionShell
        appName={state.branding.appName}
        accentColor={state.branding.accentColor}
        assistantMode={state.assistantMode}
        customization={state.customization}
        posture={state.posture}
        animationState={animationState}
        speechAmplitude={speechAmplitude}
        performance={state.performance}
        lighting={state.lighting}
        behavior={state.behavior}
        floating={state.floating}
        customGLB={customGLB}
        latestBubble={speechBubble}
        isListening={isListening}
        isBusy={isChatBusy}
        onSelectMode={handleSelectMode}
        onUpdateFloating={updateFloatingState}
        onUpdatePosture={handleUpdatePosture}
        onTriggerWave={() => scheduleAnimationReturn('waving', 2500)}
        onCharacterTap={handleCharacterTap}
        onCharacterDoubleTap={() => updateFloatingState({ enabled: false })}
        onToggleMic={handleToggleMic}
        onExitFloatingMode={() => updateFloatingState({ enabled: false })}
        onDragChange={(dragging) => setAnimationState(dragging ? 'dragging' : 'idle')}
        onSendMessage={handleSendMessage}
      />
    );
  }

  const showBgRefImg =
    state.background.enabled &&
    state.background.mode === 'reference_image' &&
    Boolean(state.background.referenceImageDataUrl);

  const stageVisible = activeView === 'home' || activeView === 'studio';

  return (
    <div
      className="relative w-full h-full flex flex-col text-[#f4f6fa] overflow-hidden"
      style={{
        backgroundColor: state.background.enabled ? state.background.primaryHex : '#0b0f17',
      }}
    >
      <TopBar
        appName={state.branding.appName}
        accentColor={state.branding.accentColor}
        activeView={activeView}
        assistantMode={state.assistantMode}
        shortcuts={state.shortcuts}
        onSelectMode={handleSelectMode}
        onSelectView={setActiveView}
        onEnterFloatingMode={() =>
          setState((prev) => ({
            ...prev,
            floating: { ...prev.floating, enabled: true, hidden: false },
          }))
        }
      />

      <main
        className={`relative flex-1 min-h-0 transition-all duration-200 ${
          activeView === 'studio' ? 'sm:pr-[480px]' : ''
        }`}
      >
        {stageVisible && showBgRefImg && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <img
              src={state.background.referenceImageDataUrl}
              alt="Companion studio background"
              className="w-full h-full object-cover opacity-30 blur-md scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f17]/85 via-[#0b0f17]/45 to-[#0b0f17]/65" />
          </div>
        )}

        {stageVisible && (
          <NexaStage
            customization={state.customization}
            posture={state.posture}
            animationState={animationState}
            speechAmplitude={speechAmplitude}
            performance={state.performance}
            background={state.background}
            lighting={state.lighting}
            behavior={state.behavior}
            transparentStage={false}
            cameraPreset={cameraPreset}
            cameraResetSeq={cameraResetSeq}
            customGLB={customGLB}
            activeGLBClip={activeGLBClip}
            stageControllerRef={stageControllerRef}
            onCharacterTap={handleCharacterTap}
            onCharacterDoubleTap={() => scheduleAnimationReturn('waving', 2400)}
          />
        )}

        {/* Quiet Identity Label & Speech Bubble */}
        {stageVisible && (
          <div className="pointer-events-none absolute top-4 left-5 z-10 max-w-xs sm:max-w-sm">
            <div className="font-display text-lg font-semibold tracking-tight text-[#f4f6fa]">
              {state.customization.name}
            </div>
            <div className="text-xs text-slate-400 capitalize mt-0.5">
              <span>{state.assistantMode} mode</span>
              <span aria-hidden="true"> · </span>
              <span>{state.posture}</span>
              <span aria-hidden="true"> · </span>
              <span>{state.customization.expression}</span>
            </div>

            {speechBubble && (
              <div className="pointer-events-auto mt-3 rounded-2xl border border-white/10 bg-[#121826] px-4 py-2.5 text-sm text-[#f4f6fa] shadow-xl leading-relaxed space-y-2">
                <p>{speechBubble}</p>
                {bubbleSources.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1.5 border-t border-white/[0.08]">
                    {bubbleSources.map((src, i) => (
                      <a
                        key={`${src.url}-${i}`}
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
                      >
                        {src.title || 'Source'}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 360° Camera Presets & Quick Cute Reactions (Stage Top-Right) */}
        {stageVisible && (
          <div
            className={`absolute top-4 z-10 flex flex-col items-end gap-2 transition-all duration-200 ${
              activeView === 'studio' ? 'right-4 sm:right-[496px]' : 'right-4'
            }`}
          >
            <div
              role="group"
              aria-label="3D Camera Angles"
              className="inline-flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#121826] p-1 shadow-lg"
            >
              {CAMERA_ANGLES.map((ang) => (
                <button
                  key={ang.id}
                  type="button"
                  onClick={() => setCameraPreset(ang.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    cameraPreset === ang.id
                      ? 'bg-sky-500/25 text-sky-200'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {ang.label}
                </button>
              ))}
              <button
                type="button"
                aria-label="Reset 3D camera"
                title="Reset Camera"
                onClick={() => {
                  setCameraPreset('front');
                  setCameraResetSeq((n) => n + 1);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {activeView === 'home' && (
              <div
                role="group"
                aria-label="Quick companion reactions"
                className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#121826] p-1 shadow-lg"
              >
                {QUICK_REACTIONS.map((rx) => (
                  <button
                    key={rx.anim}
                    type="button"
                    onClick={() => {
                      playCompanionCue('happy', state.behavior.soundEffectsEnabled, state.voice.volume);
                      setState((prev) => ({
                        ...prev,
                        customization: { ...prev.customization, expression: rx.exp },
                      }));
                      scheduleAnimationReturn(rx.anim, 2600);
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] text-slate-300 hover:text-sky-200 hover:bg-white/[0.06] cursor-pointer"
                  >
                    {rx.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeView === 'studio' && (
          <CharacterStudioPanel
            activeCharacterId={state.activeCharacterId}
            savedCharacters={state.savedCharacters}
            customization={state.customization}
            posture={state.posture}
            lighting={state.lighting}
            imageTo3D={state.imageTo3D}
            background={state.background}
            accentColor={state.branding.accentColor}
            customGLB={customGLB}
            onUpdateCustomization={(patch) =>
              setState((prev) => ({
                ...prev,
                customization: { ...prev.customization, ...patch },
              }))
            }
            onUpdatePosture={handleUpdatePosture}
            onUpdateLighting={(patch) =>
              setState((prev) => ({
                ...prev,
                lighting: { ...prev.lighting, ...patch },
              }))
            }
            onTriggerAnimation={(anim) => scheduleAnimationReturn(anim, 2800)}
            onSelectSavedCharacter={handleSelectSavedCharacter}
            onSaveCurrentCharacter={handleSaveCurrentCharacter}
            onCreateNewCharacter={handleCreateNewCharacter}
            onDuplicateCharacter={handleDuplicateCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onImportCharacterJSON={(entry) => {
              setState((prev) => ({
                ...prev,
                activeCharacterId: entry.id,
                posture: entry.posture,
                customization: entry.customization,
                savedCharacters: [entry, ...prev.savedCharacters],
              }));
            }}
            onApplyVisionResult={({
              customization,
              imageTo3D,
              background,
              recommendedGender,
              recommendedTone,
            }) => {
              const newCharId = `char-${Date.now()}`;
              setState((prev) => ({
                ...prev,
                activeCharacterId: newCharId,
                customization,
                imageTo3D,
                background,
                personality: {
                  ...prev.personality,
                  tone: recommendedTone || prev.personality.tone,
                },
                voice: {
                  ...prev.voice,
                  voiceGender: recommendedGender || prev.voice.voiceGender,
                  geminiVoiceName:
                    recommendedGender === 'male' ? 'Puck' : recommendedGender === 'female' ? 'Kore' : prev.voice.geminiVoiceName,
                },
              }));
              scheduleAnimationReturn('greeting', 2600);
              showBubble(`Hi! I am ${customization.name}. Rotate me in 360° or save me to your library!`, 4800);
            }}
            onUpdateBackground={(bg) => setState((prev) => ({ ...prev, background: bg }))}
            imageTo3DSettings={state.imageTo3DSettings}
            onUpdateImageTo3DSettings={(patch: Partial<ImageTo3DSettings>) =>
              setState((prev) => ({
                ...prev,
                imageTo3DSettings: { ...prev.imageTo3DSettings, ...patch },
              }))
            }
            onImportGLB={(asset) => {
              setCustomGLB(asset);
              setActiveGLBClip(asset.animations[0]?.name);
              const nextCharId = `char-${Date.now()}`;
              const cleanName = asset.report.fileName.replace(/\.(glb|gltf)$/i, '') || 'Imported 3D';
              setState((prev) => ({
                ...prev,
                activeCharacterId: nextCharId,
                customization: {
                  ...prev.customization,
                  name: cleanName,
                },
                imageTo3D: {
                  ...prev.imageTo3D,
                  sourceType: 'custom_glb',
                  glbModelId: asset.modelId,
                  glbFileName: asset.report.fileName,
                  detectedSummary: `Loaded ${asset.report.fileName} (${asset.report.meshCount} meshes, ${asset.report.materialCount} materials).`,
                  confidenceLabel: 'High (Multi-Angle)',
                  uncertainDetails: asset.report.warnings,
                  rigging: {
                    rigged: asset.report.boneCount > 0,
                    boneCount: asset.report.boneCount,
                    supportedPostures:
                      asset.report.humanoidBonesMapped.length >= 3 ? ['sitting', 'standing', 'floating'] : ['floating'],
                    blendShapes: [],
                    workflowNote:
                      asset.report.boneCount > 0
                        ? `Detected ${asset.report.boneCount} bones (${asset.report.animationClips.length} embedded clips).`
                        : 'Unrigged static mesh (0 bones): 360° viewer & hover active. Rig externally for limb animation.',
                  },
                },
              }));
            }}
            onClearGLB={() => {
              setCustomGLB(null);
              setActiveGLBClip(undefined);
            }}
            onExportActiveGLB={async () => {
              if (!stageControllerRef.current) {
                throw new Error('3D stage is not active right now. Open Home/Studio stage first.');
              }
              return stageControllerRef.current.exportGLB();
            }}
            onExportActiveGLTF={async () => {
              if (!stageControllerRef.current) {
                throw new Error('3D stage is not active right now. Open Home/Studio stage first.');
              }
              return stageControllerRef.current.exportGLTF();
            }}
            onClose={() => setActiveView('home')}
          />
        )}

        {activeView === 'assistant' && (
          <AssistantWorkspace
            companionName={state.customization.name}
            accentColor={state.branding.accentColor}
            assistantMode={state.assistantMode}
            onlineSearchEnabled={state.onlineSearchEnabled}
            voice={state.voice}
            messages={state.chatHistory}
            activityLog={state.activityLog}
            pendingConfirmation={pendingConfirmation}
            isBusy={isChatBusy}
            isSpeaking={isSpeaking}
            browsingStage={browsingStage}
            errorText={chatError}
            isListening={isListening}
            interimTranscript={interimTranscript}
            onSelectMode={handleSelectMode}
            onToggleOnlineSearch={(enabled) =>
              setState((prev) => ({ ...prev, onlineSearchEnabled: enabled }))
            }
            onChangeVoiceLanguage={(language) =>
              setState((prev) => ({ ...prev, voice: { ...prev.voice, language } }))
            }
            onToggleVoiceEnabled={() =>
              setState((prev) => ({ ...prev, voice: { ...prev.voice, enabled: !prev.voice.enabled } }))
            }
            onToggleMic={handleToggleMic}
            onSendMessage={handleSendMessage}
            onStopRequest={handleStopRequest}
            onSpeakMessage={(msg) => speakText(msg)}
            onConfirmAction={handleConfirmAction}
            onCancelAction={handleCancelAction}
            onClearActivityLog={() => setState((prev) => ({ ...prev, activityLog: [] }))}
            onBackHome={() => setActiveView('home')}
          />
        )}

        {activeView === 'shortcuts' && (
          <ShortcutsPage
            accentColor={state.branding.accentColor}
            shortcuts={state.shortcuts}
            onChangeShortcuts={(next) => {
              setState((prev) => ({ ...prev, shortcuts: next }));
              const desktopBridge = (
                window as unknown as {
                  nexaDesktop?: {
                    updateShortcuts?: (offline: string, online: string) => Promise<unknown>;
                  };
                }
              ).nexaDesktop;
              desktopBridge?.updateShortcuts?.(
                next.offlineAssistant.enabled ? next.offlineAssistant.combo : '',
                next.onlineAssistant.enabled ? next.onlineAssistant.combo : '',
              );
            }}
            onBackHome={() => setActiveView('home')}
          />
        )}

        {activeView === 'settings' && (
          <SettingsDrawer
            branding={state.branding}
            posture={state.posture}
            behavior={state.behavior}
            voice={state.voice}
            ai={state.ai}
            onlineSearchEnabled={state.onlineSearchEnabled}
            floating={state.floating}
            startup={state.startup}
            desktopAccess={state.desktopAccess}
            imageTo3DSettings={state.imageTo3DSettings}
            agentStatus={agentStatus}
            displays={displays}
            background={state.background}
            personality={state.personality}
            performance={state.performance}
            permissions={state.permissions}
            activityLog={state.activityLog}
            onChangeBranding={(patch) =>
              setState((prev) => ({ ...prev, branding: { ...prev.branding, ...patch } }))
            }
            onChangePosture={handleUpdatePosture}
            onChangeBehavior={(patch) =>
              setState((prev) => ({ ...prev, behavior: { ...prev.behavior, ...patch } }))
            }
            onChangeVoice={(patch) =>
              setState((prev) => ({ ...prev, voice: { ...prev.voice, ...patch } }))
            }
            onChangeAI={(patch) =>
              setState((prev) => ({ ...prev, ai: { ...prev.ai, ...patch } }))
            }
            onChangeOnlineSearch={(enabled) =>
              setState((prev) => ({ ...prev, onlineSearchEnabled: enabled }))
            }
            onChangeFloating={updateFloatingState}
            onResetFloatingPosition={() =>
              updateFloatingState({
                cornerAnchor: 'bottom-right',
                position: { x: -1, y: -1 },
                offsetX: 0,
                offsetY: 0,
                lockedPosition: false,
              })
            }
            onChangeStartup={updateStartupState}
            onChangeDesktopAccess={(patch: Partial<DesktopAccessPermissions>) =>
              setState((prev) => ({
                ...prev,
                desktopAccess: { ...prev.desktopAccess, ...patch },
              }))
            }
            onChangeImageTo3DSettings={(patch: Partial<ImageTo3DSettings>) =>
              setState((prev) => ({
                ...prev,
                imageTo3DSettings: { ...prev.imageTo3DSettings, ...patch },
              }))
            }
            onTestAgentConnection={handleTestAgentConnection}
            onRestartAgent={handleRestartAgent}
            onEmergencyStop={handleEmergencyStop}
            onResumeAutomation={handleResumeAutomation}
            onChangeBackground={(patch) =>
              setState((prev) => ({ ...prev, background: { ...prev.background, ...patch } }))
            }
            onChangePersonality={(patch) =>
              setState((prev) => ({ ...prev, personality: { ...prev.personality, ...patch } }))
            }
            onChangePerformance={(patch) =>
              setState((prev) => ({ ...prev, performance: { ...prev.performance, ...patch } }))
            }
            onTogglePermission={handleTogglePermission}
            onClearActivityLog={() =>
              setState((prev) => ({ ...prev, activityLog: [] }))
            }
            onPreviewVoice={() => speakText(state.personality.greetingMessage)}
            onOpenStudio={() => setActiveView('studio')}
            onOpenShortcuts={() => setActiveView('shortcuts')}
            onResetAll={() => {
              setCustomGLB(null);
              setActiveGLBClip(undefined);
              const fresh = createInitialAppState();
              setState(fresh);
              scheduleAnimationReturn('greeting', 2400);
            }}
            onClose={() => setActiveView('home')}
          />
        )}
      </main>

      {activeView === 'home' && (
        <ConversationBar
          companionName={state.customization.name}
          accentColor={state.branding.accentColor}
          assistantMode={state.assistantMode}
          onlineSearchEnabled={state.onlineSearchEnabled}
          messages={state.chatHistory}
          pendingConfirmation={pendingConfirmation}
          isBusy={isChatBusy}
          isSpeaking={isSpeaking}
          browsingStage={browsingStage}
          errorText={chatError}
          isListening={isListening}
          interimTranscript={interimTranscript}
          voiceEnabled={state.voice.enabled}
          inputRef={chatInputRef}
          onToggleMic={handleToggleMic}
          onToggleVoiceOutput={() =>
            setState((prev) => ({ ...prev, voice: { ...prev.voice, enabled: !prev.voice.enabled } }))
          }
          onSendMessage={handleSendMessage}
          onStopRequest={handleStopRequest}
          onSpeakMessage={(msg) => speakText(msg)}
          onConfirmAction={handleConfirmAction}
          onCancelAction={handleCancelAction}
        />
      )}
    </div>
  );
}
