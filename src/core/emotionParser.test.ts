import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCustomization, createDefaultPersonality } from './characterCatalog';
import { buildCompanionSystemPrompt, parseAIReaction } from './emotionParser';
import { buildCharacterFromVisionAnalysis } from './imageTo3D';
import { VoiceConfig } from './types';

test('parseAIReaction extracts explicit MOOD and ANIM tag and strips it', () => {
  const res = parseAIReaction('Vanakkam! Glad to see you today. [MOOD:happy|ANIM:waving]');
  assert.equal(res.cleanText, 'Vanakkam! Glad to see you today.');
  assert.equal(res.emotion, 'happy');
  assert.equal(res.animation, 'waving');
});

test('parseAIReaction infers reaction when no explicit tag exists', () => {
  const res = parseAIReaction('Haha that joke is super funny!');
  assert.equal(res.emotion, 'happy');
  assert.equal(res.animation, 'happy_jump');
});

test('buildCompanionSystemPrompt respects configurable app name and Tamil-English directive', () => {
  const custom = createDefaultCustomization();
  const personality = createDefaultPersonality();
  const voice: VoiceConfig = {
    enabled: true,
    ttsEngine: 'gemini',
    voiceGender: 'female',
    geminiVoiceName: 'Kore',
    voiceStyle: 'Warm',
    language: 'en-ta-mixed',
    speed: 1,
    pitch: 1,
    volume: 0.8,
    micMode: 'push-to-talk',
    wakeWord: 'Hey Aria',
    roboticTone: false,
    vadEnabled: false,
  };
  const prompt = buildCompanionSystemPrompt(custom, personality, voice, 'AURA');
  assert.match(prompt, /running inside AURA/);
  assert.match(prompt, /Tamil-English \(Tanglish\)/);
});

test('buildCharacterFromVisionAnalysis communicates uncertain occluded sides on single front photo', () => {
  const result = buildCharacterFromVisionAnalysis(
    {
      name: 'Kira',
      archetype: 'anime',
      hairStyle: 'twintails',
      hairColor: '#1e1b4b',
      outfitTop: 'jacket',
      outfitBottom: 'skirt',
      primaryColor: '#f8fafc',
      secondaryColor: '#334155',
      accentColor: '#e11d48',
      uncertainDetails: ['Boots obscured below knee crop.'],
    },
    { hasFront: true, hasSide: false, hasBack: false },
  );

  assert.equal(result.customization.name, 'Kira');
  assert.equal(result.customization.hairStyle, 'twintails');
  assert.equal(result.imageTo3D.confidenceLabel, 'Moderate (Single Front)');
  assert.equal(result.imageTo3D.rigging.rigged, true);
  assert.ok(result.imageTo3D.uncertainDetails.some((d) => /Side profile/i.test(d)));
  assert.ok(result.imageTo3D.uncertainDetails.some((d) => /Rear hair/i.test(d)));
});
