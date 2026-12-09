import {
  AnimationState,
  CharacterCustomization,
  ExpressionState,
  PersonalityConfig,
  VoiceConfig,
} from './types';

export interface ParsedAIReaction {
  cleanText: string;
  emotion: ExpressionState;
  animation: AnimationState;
}

const VALID_EXPRESSIONS: ExpressionState[] = [
  'neutral',
  'smile',
  'happy',
  'excited',
  'thinking',
  'surprised',
  'confused',
  'sad',
  'sleepy',
  'wink',
  'shy',
  'proud',
];

const VALID_ANIMATIONS: AnimationState[] = [
  'idle',
  'breathing',
  'looking_around',
  'listening',
  'thinking',
  'talking',
  'waving',
  'greeting',
  'smiling',
  'nodding',
  'clapping',
  'thumbs_up',
  'shy',
  'dancing',
  'happy_jump',
  'celebrating',
  'playful',
  'surprised',
  'pointing',
  'stretching',
  'happy',
  'sad',
  'confused',
  'walking',
  'running',
  'jumping',
  'sitting_down',
  'standing_up',
  'floating',
  'sleeping',
  'resting',
  'waiting',
  'working',
  'error',
];

export function parseAIReaction(rawText: string): ParsedAIReaction {
  const tagRegex = /\[MOOD:([a-z_]+)(?:\|ANIM:([a-z_]+))?\]/i;
  const match = rawText.match(tagRegex);

  let emotion: ExpressionState = 'smile';
  let animation: AnimationState = 'talking';

  if (match) {
    const rawEmotion = match[1]?.toLowerCase() as ExpressionState;
    const rawAnim = match[2]?.toLowerCase() as AnimationState | undefined;
    if (VALID_EXPRESSIONS.includes(rawEmotion)) {
      emotion = rawEmotion;
    }
    if (rawAnim && VALID_ANIMATIONS.includes(rawAnim)) {
      animation = rawAnim;
    }
  } else {
    const lower = rawText.toLowerCase();
    if (/\b(haha|lol|funny|laugh|joke|vanakkam|super|awesome|yay|congrat)\b/.test(lower)) {
      emotion = 'happy';
      animation = 'happy_jump';
    } else if (/\b(sorry|unfortunately|sad|error|failed|cannot)\b/.test(lower)) {
      emotion = 'sad';
      animation = 'sad';
    } else if (/\b(wow|whoa|amazing|incredible|surprise)\b/.test(lower)) {
      emotion = 'surprised';
      animation = 'surprised';
    } else if (/\b(hmm|unsure|clarify|confus|depends)\b/.test(lower)) {
      emotion = 'confused';
      animation = 'confused';
    } else if (/\b(hello|hi|hey|vanakkam|welcome|greetings)\b/.test(lower)) {
      emotion = 'happy';
      animation = 'waving';
    } else if (/\b(great job|done|ready|confirmed|cheers)\b/.test(lower)) {
      emotion = 'proud';
      animation = 'thumbs_up';
    }
  }

  const cleanText = rawText.replace(tagRegex, '').trim();
  return {
    cleanText: cleanText || rawText.trim(),
    emotion,
    animation,
  };
}

export function buildCompanionSystemPrompt(
  customization: CharacterCustomization,
  personality: PersonalityConfig,
  voice: VoiceConfig,
  appName = 'NEXA',
): string {
  const languageDirective =
    voice.language === 'ta-IN'
      ? 'Respond primarily in natural conversational Tamil (using Tamil script or clean Tanglish when technical terms appear).'
      : voice.language === 'en-ta-mixed'
        ? 'You fluently understand and respond in natural Tamil-English (Tanglish) mixed conversation when the user writes or speaks Tamil/Tanglish, or natural English otherwise.'
        : 'Respond in natural English (and smoothly understand Tamil or Tamil-English mixed phrases if the user uses them).';

  return [
    `You are ${customization.name}, a compact miniature 3D desktop companion running inside ${appName}.`,
    `Tone: ${personality.tone}. Humor level: ${personality.humorLevel}/100. Expressiveness: ${personality.emotionalExpressiveness}/100.`,
    `Speaking style: ${personality.speakingStyle}`,
    languageDirective,
    personality.customInstructions ? `User notes: ${personality.customInstructions}` : '',
    `Keep replies conversational, grounded, and concise for voice dialogue unless asked for detail. When web search or URL context is used, synthesize facts clearly and honestly.`,
    `At the very end of your reply, append a compact mood tag [MOOD:<emotion>|ANIM:<animation>] using emotion from (${VALID_EXPRESSIONS.join(', ')}) and animation from (talking, waving, nodding, clapping, thumbs_up, smiling, happy_jump, celebrating, dancing, shy, happy, sad, surprised, confused, playful).`,
  ]
    .filter(Boolean)
    .join('\n');
}
