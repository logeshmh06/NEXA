import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMATION_PRIORITY,
  evaluateClapKinematics,
  evaluateHeadShake,
  evaluateJumpKinematics,
  evaluateWaveKinematics,
  resolveEffectiveAnimation,
  simulateClapHandPositions,
} from './animationState';

test('resolveEffectiveAnimation respects strict interaction priority order', () => {
  // Dragging overrides speech and animations
  assert.equal(
    resolveEffectiveAnimation('waving', { isSpeaking: true, isDragging: true }),
    'dragging',
  );
  // Active speech overrides lower-priority idle/smiling fallbacks
  assert.equal(
    resolveEffectiveAnimation('idle', { isSpeaking: true, isDragging: false }),
    'talking',
  );
  assert.equal(
    resolveEffectiveAnimation('smiling', { isSpeaking: true, isDragging: false }),
    'talking',
  );
  // Celebrations outrank breathing/listening
  assert.ok(ANIMATION_PRIORITY.happy_jump > ANIMATION_PRIORITY.breathing);
});

test('evaluateClapKinematics and simulateClapHandPositions prove centered chest-front palm contact', () => {
  // At t = pi / 9.5, cos(9.5*t) = -1 so clapContact reaches 1.0 (palms together)
  const peak = evaluateClapKinematics(Math.PI / 9.5);
  assert.ok(peak.clapContact > 0.99, `expected peak clapContact > 0.99, got ${peak.clapContact}`);

  const hands = simulateClapHandPositions(peak);
  assert.ok(
    hands.horizontalGap < 0.05,
    `expected horizontal hand gap < 0.05 at clap contact, got ${hands.horizontalGap}`,
  );
  assert.ok(
    hands.leftHand.z > 0.14 && hands.rightHand.z > 0.14,
    'clapping hands must sit clearly in front of chest reactor',
  );
  assert.ok(
    Math.abs(hands.leftHand.x + hands.rightHand.x) < 0.001,
    'left and right clapping hands must stay symmetric around X=0 midline',
  );
});

test('evaluateJumpKinematics moves sequentially through crouch, rise, apex, and settle phases', () => {
  const crouch = evaluateJumpKinematics(0.12);
  const apex = evaluateJumpKinematics(0.5);
  const settle = evaluateJumpKinematics(0.95);

  assert.ok(crouch.hipsOffsetY < 0, 'crouch should lower hips before takeoff');
  assert.ok(apex.hipsOffsetY > 0.1, 'apex should lift companion smoothly');
  assert.ok(crouch.kneeBendX > apex.kneeBendX, 'knees bend more during takeoff crouch than at apex');
  assert.ok(Math.abs(settle.hipsOffsetY) < 0.035, 'landing settle approaches rest height');
});

test('evaluateWaveKinematics and evaluateHeadShake stay within safe joint limits', () => {
  const wave = evaluateWaveKinematics(0.5);
  assert.ok(wave.rShoulderZ > 1.0, 'wave raises right arm outward/up cleanly');
  assert.ok(Math.abs(wave.rWristZ) <= 0.45);

  const shake = evaluateHeadShake(0.2);
  assert.ok(Math.abs(shake.headY) <= 0.35);
  assert.ok(Math.abs(shake.headZ) <= 0.06);
});
