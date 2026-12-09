import { DEFAULT_POSTURES, createDefaultCustomization } from './characterCatalog';
import {
  AccessoryType,
  AntennaStyle,
  BackgroundThemeConfig,
  BodyType,
  CharacterArchetype,
  CharacterCustomization,
  ChestDesign,
  EyeShape,
  HairStyle,
  ImageTo3DState,
  OutfitBottom,
  OutfitTop,
  RobotArmStyle,
  RobotBodyShape,
  RobotHeadShape,
  RobotLegStyle,
  RobotMouthStyle,
  SurfaceFinish,
} from './types';

export interface AnalyzedCharacterPayload {
  name?: string;
  archetype?: string;
  bodyType?: string;
  heightScale?: number;
  headScale?: number;
  skinColor?: string;
  eyeColor?: string;
  eyeShape?: string;
  hairColor?: string;
  hairHighlightColor?: string;
  hairStyle?: string;
  outfitTop?: string;
  outfitBottom?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  footwearColor?: string;
  accessory?: string;
  surfaceFinish?: string;
  headShape?: string;
  bodyShape?: string;
  mouthStyle?: string;
  antennaStyle?: string;
  chestDesign?: string;
  armStyle?: string;
  legStyle?: string;
  metallicDetail?: number;
  eyeGlowIntensity?: number;
  detectedSummary?: string;
  uncertainDetails?: string[];
  backgroundPrimaryHex?: string;
  backgroundSecondaryHex?: string;
  backgroundAccentHex?: string;
  atmosphereLabel?: string;
  recommendedVoiceGender?: 'female' | 'male';
  recommendedTone?: 'warm' | 'friendly' | 'witty' | 'calm' | 'energetic';
}

const SAFE_HEX = /^#[0-9a-f]{6}$/i;

function pickHex(raw: string | undefined, fallback: string): string {
  return raw && SAFE_HEX.test(raw.trim()) ? raw.trim() : fallback;
}

function clamp(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

const ARCHETYPES: CharacterArchetype[] = [
  'robot_companion',
  'stylized_human',
  'anime',
  'chibi',
  'futuristic',
  'fantasy',
  'creature',
];
const BODY_TYPES: BodyType[] = ['balanced', 'petite', 'athletic', 'chibi'];
const EYE_SHAPES: EyeShape[] = ['almond', 'round', 'large_anime', 'visor'];
const HAIR_STYLES: HairStyle[] = [
  'short',
  'bob',
  'long',
  'twintails',
  'ponytail',
  'spiky',
  'crown',
  'ears_animal',
  'none',
];
const OUTFIT_TOPS: OutfitTop[] = ['tunic', 'hoodie', 'jacket', 'bodysuit', 'robe', 'armor'];
const OUTFIT_BOTTOMS: OutfitBottom[] = ['pants', 'skirt', 'shorts', 'robe_hem'];
const ACCESSORIES: AccessoryType[] = [
  'none',
  'glasses',
  'headphones',
  'halo',
  'visor',
  'horns',
  'cape',
  'wings',
  'scarf',
];
const FINISHES: SurfaceFinish[] = ['matte', 'ceramic', 'metallic', 'satin'];
const HEAD_SHAPES: RobotHeadShape[] = ['rounded_dome', 'monitor_tv', 'capsule_pod', 'aero_visor'];
const BODY_SHAPES: RobotBodyShape[] = ['compact_egg', 'chibi_capsule', 'armored_mini', 'pill_bot'];
const MOUTH_STYLES: RobotMouthStyle[] = ['smile_arc', 'led_bar', 'dot_cute', 'waveform', 'none'];
const ANTENNA_STYLES: AntennaStyle[] = ['single_beacon', 'dual_ears', 'halo_fin', 'rabbit_ears', 'none'];
const CHEST_DESIGNS: ChestDesign[] = ['reactor_ring', 'hex_core', 'heart_led', 'badge_strip', 'minimal'];
const ARM_STYLES: RobotArmStyle[] = ['chibi_mittens', 'articulated_hands', 'paddle_fins'];
const LEG_STYLES: RobotLegStyle[] = ['compact_boots', 'hover_thruster', 'stubby_paws'];

function pickEnum<T extends string>(raw: string | undefined, valid: T[], fallback: T): T {
  const norm = raw?.trim().toLowerCase() as T | undefined;
  return norm && valid.includes(norm) ? norm : fallback;
}

export function buildCharacterFromVisionAnalysis(
  analysis: AnalyzedCharacterPayload,
  angles: {
    hasFront: boolean;
    hasSide: boolean;
    hasBack: boolean;
    frontImageDataUrl?: string;
    sideImageDataUrl?: string;
    backImageDataUrl?: string;
  },
): {
  customization: CharacterCustomization;
  imageTo3D: ImageTo3DState;
  suggestedBackground: BackgroundThemeConfig;
} {
  const base = createDefaultCustomization();
  const pickedArchetype = pickEnum(analysis.archetype, ARCHETYPES, 'robot_companion');
  const pickedEyeShape = pickEnum(
    analysis.eyeShape,
    EYE_SHAPES,
    pickedArchetype === 'robot_companion' ? 'visor' : 'almond',
  );
  const isRobot = pickedArchetype === 'robot_companion' || pickedEyeShape === 'visor';

  const customization: CharacterCustomization = {
    ...base,
    name: analysis.name?.trim().slice(0, 28) || 'Companion',
    archetype: isRobot ? 'robot_companion' : pickedArchetype,
    bodyType: pickEnum(analysis.bodyType, BODY_TYPES, isRobot ? 'chibi' : 'balanced'),
    heightScale: clamp(analysis.heightScale, 0.82, 1.25, 1.0),
    headScale: clamp(analysis.headScale, 0.85, 1.28, isRobot ? 1.06 : 1.05),
    skinColor: pickHex(analysis.skinColor, base.skinColor),
    eyeColor: pickHex(analysis.eyeColor, base.eyeColor),
    eyeShape: pickedEyeShape,
    hairColor: pickHex(analysis.hairColor, base.hairColor),
    hairHighlightColor: pickHex(analysis.hairHighlightColor, pickHex(analysis.hairColor, base.hairHighlightColor)),
    hairStyle: isRobot ? 'none' : pickEnum(analysis.hairStyle, HAIR_STYLES, 'bob'),
    outfitTop: pickEnum(analysis.outfitTop, OUTFIT_TOPS, isRobot ? 'armor' : 'hoodie'),
    outfitBottom: pickEnum(analysis.outfitBottom, OUTFIT_BOTTOMS, 'pants'),
    primaryColor: pickHex(analysis.primaryColor, base.primaryColor),
    secondaryColor: pickHex(analysis.secondaryColor, base.secondaryColor),
    accentColor: pickHex(analysis.accentColor, base.accentColor),
    footwearColor: pickHex(analysis.footwearColor, base.footwearColor),
    accessory: pickEnum(analysis.accessory, ACCESSORIES, 'none'),
    surfaceFinish: pickEnum(analysis.surfaceFinish, FINISHES, isRobot ? 'ceramic' : 'matte'),
    headShape: pickEnum(analysis.headShape, HEAD_SHAPES, base.headShape || 'rounded_dome'),
    bodyShape: pickEnum(analysis.bodyShape, BODY_SHAPES, base.bodyShape || 'compact_egg'),
    mouthStyle: pickEnum(analysis.mouthStyle, MOUTH_STYLES, base.mouthStyle || 'smile_arc'),
    antennaStyle: pickEnum(analysis.antennaStyle, ANTENNA_STYLES, base.antennaStyle || 'single_beacon'),
    chestDesign: pickEnum(analysis.chestDesign, CHEST_DESIGNS, base.chestDesign || 'reactor_ring'),
    armStyle: pickEnum(analysis.armStyle, ARM_STYLES, base.armStyle || 'chibi_mittens'),
    legStyle: pickEnum(analysis.legStyle, LEG_STYLES, base.legStyle || 'compact_boots'),
    metallicDetail: clamp(analysis.metallicDetail, 0, 1, 0.65),
    eyeGlowIntensity: clamp(analysis.eyeGlowIntensity, 0.4, 2.0, 1.25),
    expression: 'smile',
    animationStyle: 'natural',
  };

  const angleCount = [angles.hasFront, angles.hasSide, angles.hasBack].filter(Boolean).length;
  const confidenceLabel: ImageTo3DState['confidenceLabel'] =
    angleCount >= 2 ? 'High (Multi-Angle)' : angles.hasFront ? 'Moderate (Single Front)' : 'Low (Single Angle)';

  const uncertainDetails: string[] = Array.isArray(analysis.uncertainDetails)
    ? analysis.uncertainDetails.filter((item) => typeof item === 'string' && item.trim().length > 0).slice(0, 5)
    : [];

  if (!angles.hasSide) {
    uncertainDetails.push('Side profile depth and limb proportions were inferred symmetrically.');
  }
  if (!angles.hasBack) {
    uncertainDetails.push('Rear hair silhouette, back outfit seams, and footwear heel details were reconstructed from front cues.');
  }

  const imageTo3D: ImageTo3DState = {
    sourceType: 'image_to_3d',
    providerUsed: 'gemini_parametric',
    frontImageDataUrl: angles.frontImageDataUrl,
    sideImageDataUrl: angles.sideImageDataUrl,
    backImageDataUrl: angles.backImageDataUrl,
    detectedSummary:
      analysis.detectedSummary?.trim() ||
      `Reconstructed ${customization.name} as a ${customization.archetype.replace('_', ' ')} (${customization.headShape}, ${customization.bodyShape}).`,
    confidenceLabel,
    uncertainDetails,
    rigging: {
      rigged: true,
      boneCount: 16,
      supportedPostures: DEFAULT_POSTURES,
      blendShapes: ['blink', 'smile', 'surprised', 'thinking', 'sad', 'wink', 'lip_sync'],
      workflowNote:
        'Mapped to 16-joint articulated 3D skeleton supporting Sitting, Standing, Leaning, Resting, Floating, and lip-sync.',
    },
    lastGeneratedAt: new Date().toISOString(),
  };

  const suggestedBackground: BackgroundThemeConfig = {
    enabled: true,
    mode: 'character_matched',
    primaryHex: '#0b0f17',
    secondaryHex: pickHex(analysis.backgroundSecondaryHex, customization.secondaryColor),
    accentLightHex: pickHex(analysis.backgroundAccentHex, customization.accentColor),
    atmosphereLabel: analysis.atmosphereLabel?.trim() || `${customization.name} Studio Palette`,
  };

  return {
    customization,
    imageTo3D,
    suggestedBackground,
  };
}
