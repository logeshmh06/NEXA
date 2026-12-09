export type CharacterArchetype =
  | 'robot_companion'
  | 'stylized_human'
  | 'anime'
  | 'chibi'
  | 'futuristic'
  | 'fantasy'
  | 'creature';

export type CharacterSourceType = 'default_companion' | 'image_to_3d' | 'custom_glb';

export type PostureMode = 'sitting' | 'standing' | 'leaning' | 'resting' | 'floating';

export type AnimationState =
  | 'idle'
  | 'breathing'
  | 'looking_around'
  | 'listening'
  | 'thinking'
  | 'talking'
  | 'waving'
  | 'greeting'
  | 'smiling'
  | 'nodding'
  | 'clapping'
  | 'thumbs_up'
  | 'shy'
  | 'dancing'
  | 'happy_jump'
  | 'celebrating'
  | 'playful'
  | 'surprised'
  | 'pointing'
  | 'stretching'
  | 'happy'
  | 'sad'
  | 'confused'
  | 'walking'
  | 'running'
  | 'turning'
  | 'jumping'
  | 'sitting_down'
  | 'standing_up'
  | 'floating'
  | 'sleeping'
  | 'waking_up'
  | 'shaking_head'
  | 'resting'
  | 'waiting'
  | 'working'
  | 'error'
  | 'dragging';

export type ExpressionState =
  | 'neutral'
  | 'smile'
  | 'happy'
  | 'excited'
  | 'thinking'
  | 'surprised'
  | 'confused'
  | 'sad'
  | 'sleepy'
  | 'wink'
  | 'shy'
  | 'proud';

export type BodyType = 'balanced' | 'petite' | 'athletic' | 'chibi';
export type EyeShape = 'almond' | 'round' | 'large_anime' | 'visor';
export type RobotHeadShape = 'rounded_dome' | 'monitor_tv' | 'capsule_pod' | 'aero_visor';
export type RobotBodyShape = 'compact_egg' | 'chibi_capsule' | 'armored_mini' | 'pill_bot';
export type RobotMouthStyle = 'smile_arc' | 'led_bar' | 'dot_cute' | 'waveform' | 'none';
export type AntennaStyle = 'single_beacon' | 'dual_ears' | 'halo_fin' | 'rabbit_ears' | 'none';
export type ChestDesign = 'reactor_ring' | 'hex_core' | 'heart_led' | 'badge_strip' | 'minimal';
export type RobotArmStyle = 'chibi_mittens' | 'articulated_hands' | 'paddle_fins';
export type RobotLegStyle = 'compact_boots' | 'hover_thruster' | 'stubby_paws';

export type LightingPreset = 'studio' | 'soft_daylight' | 'cyber_cyan' | 'warm_desk';
export type CameraAnglePreset =
  | 'front'
  | 'three_quarter'
  | 'side'
  | 'back'
  | 'top'
  | 'portrait'
  | 'corner_sit';

export type HairStyle =
  | 'short'
  | 'bob'
  | 'long'
  | 'twintails'
  | 'ponytail'
  | 'spiky'
  | 'crown'
  | 'ears_animal'
  | 'none';
export type OutfitTop = 'tunic' | 'hoodie' | 'jacket' | 'bodysuit' | 'robe' | 'armor';
export type OutfitBottom = 'pants' | 'skirt' | 'shorts' | 'robe_hem';
export type AccessoryType =
  | 'none'
  | 'glasses'
  | 'headphones'
  | 'halo'
  | 'visor'
  | 'horns'
  | 'cape'
  | 'wings'
  | 'scarf';
export type SurfaceFinish = 'matte' | 'ceramic' | 'metallic' | 'satin';
export type AnimationStyle = 'natural' | 'lively' | 'calm' | 'bouncy';

export interface BrandingConfig {
  appName: string;
  tagline: string;
  accentColor: string;
}

export interface CharacterCustomization {
  name: string;
  archetype: CharacterArchetype;
  bodyType: BodyType;
  heightScale: number;
  headScale: number;
  skinColor: string;
  eyeColor: string;
  eyeShape: EyeShape;
  hairColor: string;
  hairHighlightColor: string;
  hairStyle: HairStyle;
  outfitTop: OutfitTop;
  outfitBottom: OutfitBottom;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  footwearColor: string;
  accessory: AccessoryType;
  surfaceFinish: SurfaceFinish;
  expression: ExpressionState;
  animationStyle: AnimationStyle;
  // Extended 3D Chibi Robot & Surface Controls
  headShape?: RobotHeadShape;
  bodyShape?: RobotBodyShape;
  mouthStyle?: RobotMouthStyle;
  antennaStyle?: AntennaStyle;
  chestDesign?: ChestDesign;
  armStyle?: RobotArmStyle;
  legStyle?: RobotLegStyle;
  metallicDetail?: number;
  eyeGlowIntensity?: number;
}

export type CharacterCategory =
  | 'Robots'
  | 'Mascots'
  | 'Companions'
  | 'Pets & Creatures'
  | 'Heroic Concepts';

export type ImageTo3DProviderId = 'gemini_parametric' | 'meshy' | 'tripo';

export interface SavedCharacterEntry {
  id: string;
  name: string;
  category: CharacterCategory;
  summary: string;
  posture: PostureMode;
  customization: CharacterCustomization;
  sourceType?: CharacterSourceType;
  glbModelId?: string;
  glbFileName?: string;
  thumbnailDataUrl?: string;
  riggingSummary?: RiggingSummary;
  updatedAt: string;
}

export interface RiggingSummary {
  rigged: boolean;
  boneCount: number;
  supportedPostures: PostureMode[];
  blendShapes: string[];
  workflowNote: string;
}

export interface ImageTo3DState {
  sourceType: CharacterSourceType;
  providerUsed?: ImageTo3DProviderId;
  glbModelId?: string;
  glbFileName?: string;
  frontImageDataUrl?: string;
  sideImageDataUrl?: string;
  backImageDataUrl?: string;
  detectedSummary: string;
  confidenceLabel: 'Low (Single Angle)' | 'Moderate (Single Front)' | 'High (Multi-Angle)';
  uncertainDetails: string[];
  rigging: RiggingSummary;
  lastGeneratedAt?: string;
}

export interface BackgroundThemeConfig {
  enabled: boolean;
  mode: 'studio_neutral' | 'character_matched' | 'reference_image';
  primaryHex: string;
  secondaryHex: string;
  accentLightHex: string;
  atmosphereLabel: string;
  referenceImageDataUrl?: string;
}

export interface StudioLightingConfig {
  preset: LightingPreset;
  intensity: number;
}

export type PersonalityProfile = 'calm' | 'playful' | 'energetic' | 'professional';

export interface BehaviorSettings {
  idleAnimationsEnabled: boolean;
  randomReactionsEnabled: boolean;
  reactionFrequency: 'low' | 'medium' | 'high';
  animationSpeed: number;
  movementSpeed: number;
  soundEffectsEnabled: boolean;
  personalityProfile: PersonalityProfile;
}

export interface PersonalityConfig {
  tone: 'warm' | 'friendly' | 'witty' | 'calm' | 'energetic';
  humorLevel: number;
  emotionalExpressiveness: number;
  speakingStyle: string;
  greetingMessage: string;
  customInstructions: string;
}

export interface ImageTo3DSettings {
  preferredProvider: ImageTo3DProviderId;
  preserveOriginalDefault: boolean;
  enableFinishing: boolean;
  fixNormals: boolean;
  centerAndGround: boolean;
  cleanupBrokenFragments: boolean;
  simplifyRatio: number;
}

export interface VoiceConfig {
  enabled: boolean;
  ttsEngine: 'gemini' | 'browser';
  voiceGender: 'female' | 'male';
  geminiVoiceName: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
  voiceStyle: string;
  language: 'en-US' | 'ta-IN' | 'en-ta-mixed';
  speed: number;
  pitch: number;
  volume: number;
  micMode: 'push-to-talk' | 'continuous' | 'wake-word';
  wakeWord: string;
  roboticTone: boolean;
  vadEnabled: boolean;
}

export type AIProviderId = 'gemini' | 'groq';
export type SearchProviderId = 'gemini_grounding' | 'tavily' | 'exa';

export interface AIProviderConfig {
  primaryProvider: AIProviderId;
  geminiModel: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  groqModel: 'llama-3.3-70b-versatile' | 'mixtral-8x7b-32768';
  searchProvider: SearchProviderId;
  autoFallback: boolean;
  includeMemory: boolean;
  maxHistoryTurns: number;
}

export interface FloatingConfig {
  enabled: boolean;
  cornerAnchor: 'bottom-right' | 'bottom-left' | 'custom';
  alwaysOnTop: boolean;
  clickThrough: boolean;
  hidden: boolean;
  backgroundOperation: boolean;
  startWithSystem: boolean;
  sizePx: number;
  position: { x: number; y: number };
  preferredMonitorId: string;
  offsetX: number;
  offsetY: number;
  lockedPosition: boolean;
}

export type LaunchMode = 'minimized' | 'floating' | 'full';
export type CloseBehavior = 'background' | 'exit';

export interface StartupActivationModes {
  windowsStartup: boolean;
  appLaunch: boolean;
  manual: boolean;
  wakeWord: boolean;
  shortcut: boolean;
  scheduled: boolean;
}

export interface StartupConfig {
  launchMode: LaunchMode;
  closeBehavior: CloseBehavior;
  activationModes: StartupActivationModes;
  scheduleTime: string;
  scheduleDays: string[];
}

export type DesktopAccessPermissionKey =
  | 'appsControl'
  | 'fileReadSearch'
  | 'fileModify'
  | 'fileDelete'
  | 'mediaVolume'
  | 'systemInfoLock'
  | 'screenshots'
  | 'windowAutomation'
  | 'inputAutomation';

export type DesktopAccessPermissions = Record<DesktopAccessPermissionKey, boolean>;

export interface ElectronDisplayInfo {
  id: string;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  primary: boolean;
}

export interface DesktopAgentStatus {
  status: 'connected' | 'starting' | 'disconnected' | 'error';
  hostPlatform: string;
  windowsAgentConnected: boolean;
  automationStopped: boolean;
  latencyMs?: number;
  nativeModules?: { pywin32?: boolean; uiAutomation?: boolean };
  capabilities?: string[];
  lastError?: string;
}

export interface PerformanceConfig {
  quality: 'high' | 'balanced' | 'eco';
  fpsLimitIdle: number;
  reduceMotion: boolean;
}

export type PermissionKey =
  | 'microphone'
  | 'notifications'
  | 'backgroundOperation'
  | 'systemStartup';

export interface PermissionEntry {
  key: PermissionKey;
  label: string;
  description: string;
  granted: boolean;
  browserSupported: boolean;
  nativeOnlyNote?: string;
  updatedAt: string;
}

export interface GroundingSource {
  title: string;
  url: string;
  snippet?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  mode?: AssistantMode;
  provider?: AIProviderId;
  model?: string;
  emotion?: ExpressionState;
  animation?: AnimationState;
  groundingSources?: GroundingSource[];
  browsingUsed?: boolean;
}

export interface GLBValidationReport {
  fileName: string;
  fileSizeBytes: number;
  valid: boolean;
  meshCount: number;
  materialCount: number;
  textureCount: number;
  boneCount: number;
  humanoidBonesMapped: string[];
  morphTargetCount: number;
  animationClips: string[];
  warnings: string[];
  triangleCount?: number;
  vertexCount?: number;
  degenerateTrianglesRemoved?: number;
  boundsSize?: { x: number; y: number; z: number };
  finishingApplied?: boolean;
  error?: string;
}

export type StudioView = 'home' | 'studio' | 'assistant' | 'shortcuts' | 'settings';

export type AssistantMode = 'offline' | 'online';

export interface ShortcutSlotConfig {
  enabled: boolean;
  combo: string;
}

export interface ShortcutsConfig {
  offlineAssistant: ShortcutSlotConfig;
  onlineAssistant: ShortcutSlotConfig;
}

export interface CharacterPreset {
  id: string;
  label: string;
  category: CharacterCategory;
  summary: string;
  posture?: PostureMode;
  customization: CharacterCustomization;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  mode: AssistantMode;
  action: string;
  detail: string;
  status: 'executed' | 'confirmed' | 'cancelled' | 'requires_windows_agent' | 'error' | 'answered';
}

export interface PendingConfirmation {
  id: string;
  action: string;
  label: string;
  warning: string;
  args: Record<string, string>;
}

export interface NexaAppState {
  schemaVersion?: number;
  assistantMode: AssistantMode;
  onlineSearchEnabled: boolean;
  shortcuts: ShortcutsConfig;
  branding: BrandingConfig;
  activeCharacterId: string;
  savedCharacters: SavedCharacterEntry[];
  customization: CharacterCustomization;
  posture: PostureMode;
  lighting: StudioLightingConfig;
  behavior: BehaviorSettings;
  imageTo3D: ImageTo3DState;
  imageTo3DSettings: ImageTo3DSettings;
  background: BackgroundThemeConfig;
  personality: PersonalityConfig;
  voice: VoiceConfig;
  ai: AIProviderConfig;
  floating: FloatingConfig;
  startup: StartupConfig;
  desktopAccess: DesktopAccessPermissions;
  performance: PerformanceConfig;
  permissions: Record<PermissionKey, PermissionEntry>;
  chatHistory: ChatMessage[];
  activityLog: ActivityLogEntry[];
}
