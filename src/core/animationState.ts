import { AnimationState } from './types';

export const ANIMATION_PRIORITY: Record<AnimationState, number> = {
  dragging: 100,
  error: 90,
  talking: 80,
  listening: 75,
  waving: 65,
  greeting: 65,
  clapping: 65,
  thumbs_up: 65,
  jumping: 65,
  happy_jump: 65,
  celebrating: 65,
  nodding: 65,
  shaking_head: 65,
  waking_up: 65,
  surprised: 60,
  pointing: 60,
  stretching: 60,
  dancing: 60,
  shy: 60,
  sitting_down: 55,
  standing_up: 55,
  walking: 45,
  running: 45,
  turning: 45,
  working: 40,
  thinking: 40,
  confused: 40,
  happy: 38,
  sad: 38,
  sleeping: 25,
  resting: 25,
  floating: 15,
  looking_around: 12,
  smiling: 12,
  playful: 12,
  waiting: 10,
  breathing: 10,
  idle: 5,
};

export function resolveEffectiveAnimation(
  requested: AnimationState,
  flags: {
    isDragging?: boolean;
    isSpeaking?: boolean;
    isListening?: boolean;
  } = {},
): AnimationState {
  if (flags.isDragging) return 'dragging';
  const basePriority = ANIMATION_PRIORITY[requested] ?? 10;
  if (flags.isSpeaking && ANIMATION_PRIORITY.talking > basePriority) {
    return 'talking';
  }
  if (flags.isListening && ANIMATION_PRIORITY.listening > basePriority) {
    return 'listening';
  }
  return requested;
}

export interface ClapKinematics {
  clapContact: number; // 0 = open ready, 1 = hands touching in front of chest
  shoulderProtractZ: number;
  lShoulderX: number;
  lShoulderZ: number;
  lElbowX: number;
  lWristZ: number;
  rShoulderX: number;
  rShoulderZ: number;
  rElbowX: number;
  rWristZ: number;
  hipsBounceY: number;
}

/**
 * Computes symmetric forward-reaching clap kinematics tuned to the chibi robot shoulder/elbow/wrist offsets
 * so palms converge accurately in front of the chest reactor without clipping into the torso.
 */
export function evaluateClapKinematics(t: number): ClapKinematics {
  // Smooth pulse oscillating cleanly between 0 (open) and 1 (closed palm contact)
  const rawWave = 0.5 - 0.5 * Math.cos(t * 9.5);
  const clapContact = Math.pow(rawWave, 0.72);

  const shoulderProtractZ = 0.025 + clapContact * 0.03;
  const shoulderForwardX = -1.42;
  const shoulderInwardZ = 0.36 + clapContact * 0.64; // L positive -> inward (+X), R negative -> inward (-X)
  const elbowBendX = -0.45 - clapContact * 0.14;
  const wristTiltZ = 0.26 + clapContact * 0.14;

  return {
    clapContact,
    shoulderProtractZ,
    lShoulderX: shoulderForwardX,
    lShoulderZ: shoulderInwardZ,
    lElbowX: elbowBendX,
    lWristZ: -wristTiltZ,
    rShoulderX: shoulderForwardX,
    rShoulderZ: -shoulderInwardZ,
    rElbowX: elbowBendX,
    rWristZ: wristTiltZ,
    hipsBounceY: clapContact * 0.024,
  };
}

export interface JumpKinematics {
  hipsOffsetY: number;
  spinePitchX: number;
  kneeBendX: number;
  hipFlexX: number;
  ankleExtendX: number;
  armLiftZ: number;
  armSwingX: number;
}

/**
 * 4-phase jump arc (0..1):
 * - 0.00..0.18: Anticipation crouch
 * - 0.18..0.52: Launch & climb to apex
 * - 0.52..0.82: Airborne descent
 * - 0.82..1.00: Landing compression & settle
 */
export function evaluateJumpKinematics(phaseInput: number): JumpKinematics {
  const phase = Math.max(0, Math.min(1, phaseInput));

  if (phase < 0.18) {
    const p = Math.sin((phase / 0.18) * (Math.PI / 2));
    return {
      hipsOffsetY: -0.042 * p,
      spinePitchX: 0.16 * p,
      kneeBendX: 0.55 * p,
      hipFlexX: -0.35 * p,
      ankleExtendX: -0.18 * p,
      armLiftZ: 0.15 * p,
      armSwingX: 0.32 * p,
    };
  }

  if (phase < 0.82) {
    const airT = (phase - 0.18) / 0.64; // 0 -> 1 parabolic flight
    const arc = Math.sin(airT * Math.PI);
    return {
      hipsOffsetY: 0.155 * arc,
      spinePitchX: -0.08 * arc,
      kneeBendX: 0.36 * (1 - Math.abs(airT - 0.5) * 1.4),
      hipFlexX: -0.22 * arc,
      ankleExtendX: 0.35 * arc,
      armLiftZ: 0.82 * arc + 0.25,
      armSwingX: -0.58 * arc,
    };
  }

  const landT = (phase - 0.82) / 0.18;
  const squash = Math.sin(landT * Math.PI);
  return {
    hipsOffsetY: -0.036 * squash,
    spinePitchX: 0.14 * squash,
    kneeBendX: 0.48 * squash,
    hipFlexX: -0.3 * squash,
    ankleExtendX: -0.14 * squash,
    armLiftZ: 0.25 * (1 - landT),
    armSwingX: 0.18 * squash,
  };
}

export interface WaveKinematics {
  rShoulderX: number;
  rShoulderZ: number;
  rElbowX: number;
  rWristZ: number;
  headZ: number;
}

export function evaluateWaveKinematics(t: number): WaveKinematics {
  const waveOsc = Math.sin(t * 7.8);
  return {
    rShoulderX: -0.36,
    rShoulderZ: 1.38 + waveOsc * 0.18,
    rElbowX: -0.98 + waveOsc * 0.22,
    rWristZ: waveOsc * 0.42,
    headZ: -0.08,
  };
}

export function evaluateHeadShake(t: number): { headY: number; headZ: number } {
  return {
    headY: Math.sin(t * 8.6) * 0.34,
    headZ: Math.sin(t * 4.3) * 0.05,
  };
}

/**
 * Exact Three.js hierarchical forward kinematics verification for chibi robot
 * shoulder(Rx(sx) * Rz(sz)) -> elbow(Rx(ex)) -> wrist/palm center.
 */
export function simulateClapHandPositions(clap: ClapKinematics): {
  leftHand: { x: number; y: number; z: number };
  rightHand: { x: number; y: number; z: number };
  horizontalGap: number;
} {
  const rotZ = (v: [number, number, number], a: number): [number, number, number] => [
    v[0] * Math.cos(a) - v[1] * Math.sin(a),
    v[0] * Math.sin(a) + v[1] * Math.cos(a),
    v[2],
  ];
  const rotX = (v: [number, number, number], a: number): [number, number, number] => [
    v[0],
    v[1] * Math.cos(a) - v[2] * Math.sin(a),
    v[1] * Math.sin(a) + v[2] * Math.cos(a),
  ];

  const computeSide = (side: -1 | 1, sx: number, sz: number, ex: number) => {
    const baseX = side * 0.162;
    const baseY = 0.15;
    const baseZ = clap.shoulderProtractZ;

    // Upper arm vector (0, -0.09, 0) rotated by Rx(sx) * Rz(sz)
    const upper = rotX(rotZ([0, -0.09, 0], sz), sx);

    // Forearm + palm (0, -0.102, 0) rotated in elbow local frame by Rx(ex), then parent Rx(sx) * Rz(sz)
    const lowerLocal = rotX([0, -0.102, 0], ex);
    const lowerWorld = rotX(rotZ(lowerLocal, sz), sx);

    return {
      x: baseX + upper[0] + lowerWorld[0],
      y: baseY + upper[1] + lowerWorld[1],
      z: baseZ + upper[2] + lowerWorld[2],
    };
  };

  const leftHand = computeSide(-1, clap.lShoulderX, clap.lShoulderZ, clap.lElbowX);
  const rightHand = computeSide(1, clap.rShoulderX, clap.rShoulderZ, clap.rElbowX);
  const horizontalGap = Math.hypot(
    leftHand.x - rightHand.x,
    leftHand.z - rightHand.z,
  );
  return { leftHand, rightHand, horizontalGap };
}
