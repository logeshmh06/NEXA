import * as THREE from 'three';
import {
  evaluateClapKinematics,
  evaluateHeadShake,
  evaluateJumpKinematics,
  evaluateWaveKinematics,
  resolveEffectiveAnimation,
} from '../core/animationState';
import {
  AnimationState,
  AnimationStyle,
  BehaviorSettings,
  ExpressionState,
  PostureMode,
} from '../core/types';
import { CharacterRig } from './CharacterBuilder';
import { LoadedGLBAsset } from './GLBImporter';

export class CharacterAnimationController {
  private elapsed = 0;
  private state: AnimationState = 'idle';
  private posture: PostureMode = 'standing';
  private expression: ExpressionState = 'smile';
  private style: AnimationStyle = 'natural';
  private behavior: BehaviorSettings = {
    idleAnimationsEnabled: true,
    randomReactionsEnabled: true,
    reactionFrequency: 'medium',
    animationSpeed: 1.0,
    movementSpeed: 1.0,
    soundEffectsEnabled: true,
    personalityProfile: 'playful',
  };

  private pointerX = 0;
  private pointerY = 0;
  private pointerActive = false;
  private speechAmp = 0;

  // Natural non-repetitive timers
  private blinkTimer = 0;
  private nextBlinkAt = 3.2;
  private doubleBlinkQueued = false;
  private blinkAmount = 0;

  private glanceTimer = 0;
  private nextGlanceAt = 5.0;
  private glanceTargetX = 0;
  private glanceTargetY = 0;
  private glanceHoldUntil = 0;

  // Autonomous subtle cute idle reaction timer
  private idleReactTimer = 0;
  private nextIdleReactAt = 9.0;
  private idleReactKind: 'none' | 'nod' | 'tilt' | 'stretch' | 'wave_mini' = 'none';
  private idleReactUntil = 0;

  private jumpPulse = 0;
  private jumpPhase = 0;
  private wakePhase = 0;
  private currentAmp = 0;
  private snapNextFrame = true;

  // GLB animation mixer
  private mixer: THREE.AnimationMixer | null = null;
  private activeAction: THREE.AnimationAction | null = null;
  private clipActions = new Map<string, THREE.AnimationAction>();

  public requestPoseSnap() {
    this.snapNextFrame = true;
  }

  public setState(state: AnimationState) {
    if (this.state !== state) {
      this.state = state;
      this.idleReactKind = 'none';
      if (
        state === 'happy_jump' ||
        state === 'happy' ||
        state === 'surprised' ||
        state === 'jumping' ||
        state === 'celebrating'
      ) {
        this.jumpPulse = 1.0;
        this.jumpPhase = 0;
      }
      if (state === 'waking_up') {
        this.wakePhase = 0;
      }
    }
  }

  public setPosture(posture: PostureMode) {
    this.posture = posture;
  }

  public setExpression(expression: ExpressionState) {
    this.expression = expression;
  }

  public setAnimationStyle(style: AnimationStyle) {
    this.style = style;
  }

  public setBehavior(behavior: BehaviorSettings) {
    this.behavior = behavior;
  }

  public setPointerLook(nx: number, ny: number, active: boolean) {
    this.pointerX = THREE.MathUtils.clamp(nx, -1, 1);
    this.pointerY = THREE.MathUtils.clamp(ny, -1, 1);
    this.pointerActive = active;
  }

  public setSpeechAmplitude(amp: number) {
    this.speechAmp = THREE.MathUtils.clamp(amp, 0, 1);
  }

  public triggerReactPulse(strength = 1.0) {
    this.jumpPulse = Math.max(this.jumpPulse, strength);
  }

  public bindGLBAnimations(root: THREE.Group, clips: THREE.AnimationClip[]) {
    this.disposeMixer();
    if (clips.length === 0) return;
    this.mixer = new THREE.AnimationMixer(root);
    clips.forEach((clip, idx) => {
      const name = clip.name || `Clip ${idx + 1}`;
      const action = this.mixer!.clipAction(clip);
      this.clipActions.set(name, action);
    });
    const first = this.clipActions.values().next().value;
    if (first) {
      first.play();
      this.activeAction = first;
    }
  }

  public playGLBClip(clipName: string) {
    const next = this.clipActions.get(clipName);
    if (!next || next === this.activeAction) return;
    if (this.activeAction) {
      this.activeAction.crossFadeTo(next, 0.35, true);
    }
    next.reset().fadeIn(0.35).play();
    this.activeAction = next;
  }

  public disposeMixer() {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.clipActions.clear();
    this.activeAction = null;
  }

  public update(
    dtRaw: number,
    rig: CharacterRig | null,
    glbAsset: LoadedGLBAsset | null,
  ) {
    const dt = Math.min(Math.max(dtRaw, 0), 0.14);
    const animSpeed = THREE.MathUtils.clamp(this.behavior.animationSpeed || 1, 0.4, 1.8);
    this.elapsed += dt * animSpeed;
    const t = this.elapsed;

    // 1. Imported GLB Mixer / Fallback
    if (glbAsset) {
      if (this.mixer) {
        this.mixer.update(dt * animSpeed);
      } else {
        const { head, spine, hips } = glbAsset.mappedBones;
        const postureY = this.posture === 'floating' ? 0.1 + Math.sin(t * 1.9) * 0.04 : 0;
        glbAsset.scene.position.y = THREE.MathUtils.damp(glbAsset.scene.position.y, postureY, 5, dt);
        if (spine) {
          spine.rotation.x = THREE.MathUtils.damp(spine.rotation.x, Math.sin(t * 1.6) * 0.03, 5, dt);
        }
        if (head && this.pointerActive) {
          head.rotation.y = THREE.MathUtils.damp(head.rotation.y, this.pointerX * 0.25, 6, dt);
          head.rotation.x = THREE.MathUtils.damp(head.rotation.x, -this.pointerY * 0.16, 6, dt);
        }
        if (!head && !hips) {
          glbAsset.scene.rotation.y = THREE.MathUtils.damp(
            glbAsset.scene.rotation.y,
            this.pointerActive ? this.pointerX * 0.28 : Math.sin(t * 0.6) * 0.08,
            4,
            dt,
          );
        }
      }
      return;
    }

    if (!rig) return;

    // 2. Blink & Look-around scheduling
    this.blinkTimer += dt;
    if (this.blinkTimer >= this.nextBlinkAt) {
      this.blinkTimer = 0;
      if (this.doubleBlinkQueued) {
        this.doubleBlinkQueued = false;
        this.nextBlinkAt = 2.7 + Math.random() * 3.4;
      } else {
        this.doubleBlinkQueued = Math.random() < 0.28;
        this.nextBlinkAt = this.doubleBlinkQueued ? 0.2 : 2.6 + Math.random() * 3.5;
      }
      this.blinkAmount = 1;
    }
    this.blinkAmount = THREE.MathUtils.damp(this.blinkAmount, 0, 18, dt);

    const idleOn = this.behavior.idleAnimationsEnabled;
    this.glanceTimer += dt;
    if (idleOn && !this.pointerActive && this.glanceTimer >= this.nextGlanceAt) {
      this.glanceTimer = 0;
      this.nextGlanceAt = 4.0 + Math.random() * 4.5;
      this.glanceHoldUntil = t + 1.3 + Math.random() * 1.4;
      this.glanceTargetX = (Math.random() - 0.5) * 0.42;
      this.glanceTargetY = (Math.random() - 0.35) * 0.2;
    }

    // Autonomous cute micro-reactions when idle
    if (idleOn && this.behavior.randomReactionsEnabled && (this.state === 'idle' || this.state === 'breathing')) {
      this.idleReactTimer += dt;
      const freqSec =
        this.behavior.reactionFrequency === 'high'
          ? 6.5
          : this.behavior.reactionFrequency === 'low'
            ? 18.0
            : 11.5;
      if (this.idleReactTimer >= this.nextIdleReactAt) {
        this.idleReactTimer = 0;
        this.nextIdleReactAt = freqSec + Math.random() * 5.0;
        const kinds: Array<'nod' | 'tilt' | 'stretch' | 'wave_mini'> = ['nod', 'tilt', 'stretch', 'wave_mini'];
        this.idleReactKind = kinds[Math.floor(Math.random() * kinds.length)];
        this.idleReactUntil = t + 1.8;
      }
      if (t >= this.idleReactUntil) {
        this.idleReactKind = 'none';
      }
    } else {
      this.idleReactKind = 'none';
    }

    this.jumpPulse = THREE.MathUtils.damp(this.jumpPulse, 0, 4.2, dt);
    this.currentAmp = THREE.MathUtils.damp(this.currentAmp, this.speechAmp, 16, dt);

    const effectiveState = resolveEffectiveAnimation(this.state, {
      isDragging: this.state === 'dragging',
      isSpeaking: this.currentAmp > 0.06,
      isListening: this.state === 'listening',
    });

    const isJumpAnim =
      effectiveState === 'jumping' ||
      effectiveState === 'happy_jump' ||
      effectiveState === 'celebrating' ||
      effectiveState === 'happy';
    if (isJumpAnim) {
      this.jumpPhase = (this.jumpPhase + dt * 1.15) % 1;
    } else if (this.jumpPulse > 0.03) {
      this.jumpPhase = Math.min(1, this.jumpPhase + dt * 1.4);
    }

    if (effectiveState === 'waking_up') {
      this.wakePhase = Math.min(1, this.wakePhase + dt * 0.9);
    }

    const personalityMult =
      this.behavior.personalityProfile === 'energetic'
        ? 1.24
        : this.behavior.personalityProfile === 'calm'
          ? 0.74
          : this.behavior.personalityProfile === 'professional'
            ? 0.85
            : 1.08; // playful

    const styleSpeed =
      (this.style === 'calm' ? 0.72 : this.style === 'lively' ? 1.18 : this.style === 'bouncy' ? 1.28 : 1.0) *
      personalityMult;

    const breath = idleOn
      ? Math.sin(t * 1.65 * styleSpeed) * 0.018 + Math.sin(t * 0.7) * 0.008
      : 0;

    // 3. Base Skeletal Posture Targets (Adapts accurately to Compact Chibi Robot vs Human Rig)
    const isRobot = rig.isRobot;
    const baseHipsY = rig.hipsBaseY;

    let hipsY = baseHipsY;
    let hipsX = 0;
    let hipsRotY = 0;
    let spineX = 0.015 + breath * 0.5;
    let spineZ = idleOn ? Math.sin(t * 0.55) * 0.022 : 0;
    let headX = 0;
    let headY = 0;
    let headZ = 0;

    // Arms (natural cute chibi outward rest vs human)
    let lShoulderX = 0.04;
    let lShoulderZ = isRobot ? -0.22 : -0.16;
    let lElbowX = isRobot ? -0.12 : -0.18;
    let lWristZ = 0;
    let rShoulderX = 0.04;
    let rShoulderZ = isRobot ? 0.22 : 0.16;
    let rElbowX = isRobot ? -0.12 : -0.18;
    let rWristZ = 0;

    // Legs
    let lHipX = -0.02;
    let lHipZ = -0.03;
    let lKneeX = 0.04;
    let lAnkleX = 0;
    let rHipX = 0.03;
    let rHipZ = 0.03;
    let rKneeX = 0.02;
    let rAnkleX = 0;

    if (this.posture === 'sitting') {
      if (isRobot) {
        hipsY = 0.092;
        hipsRotY = -0.22;
        spineX = 0.06 + breath * 0.5;
        lHipX = -1.18;
        rHipX = -1.12;
        lHipZ = -0.18;
        rHipZ = 0.18;
        lKneeX = 0.22 + (idleOn ? Math.sin(t * 1.3) * 0.05 : 0);
        rKneeX = 0.22 + (idleOn ? Math.cos(t * 1.1) * 0.05 : 0);
        lShoulderX = -0.32;
        rShoulderX = -0.32;
        lShoulderZ = -0.18;
        rShoulderZ = 0.18;
        lElbowX = -0.35;
        rElbowX = -0.35;
      } else {
        hipsY = 0.36;
        hipsRotY = -0.34;
        spineX = 0.06 + breath * 0.55;
        lHipX = -1.34;
        rHipX = -1.24;
        lHipZ = -0.14;
        rHipZ = 0.14;
        lKneeX = 1.34 + Math.sin(t * 1.1) * 0.035;
        rKneeX = 1.24 + Math.cos(t * 0.9) * 0.035;
        lShoulderX = -0.36;
        rShoulderX = -0.36;
        lShoulderZ = -0.14;
        rShoulderZ = 0.14;
        lElbowX = -0.68;
        rElbowX = -0.68;
      }
    } else if (this.posture === 'leaning') {
      hipsY = baseHipsY - (isRobot ? 0.01 : 0.02);
      spineX = 0.05 + breath * 0.5;
      spineZ = 0.12 + (idleOn ? Math.sin(t * 0.6) * 0.02 : 0);
      headZ = -0.09;
      lHipX = -0.06;
      rHipX = 0.12;
      lKneeX = 0.1;
      rKneeX = 0.02;
      lShoulderX = -0.22;
      lElbowX = -0.5;
      rShoulderZ = 0.28;
    } else if (this.posture === 'resting') {
      hipsY = isRobot ? 0.082 : 0.34;
      hipsRotY = -0.2;
      spineX = 0.16 + breath * 0.4;
      headX = 0.12;
      headZ = 0.1;
      lHipX = isRobot ? -1.22 : -1.4;
      rHipX = isRobot ? -1.16 : -1.3;
      lHipZ = -0.16;
      rHipZ = 0.16;
      lKneeX = isRobot ? 0.25 : 1.42;
      rKneeX = isRobot ? 0.25 : 1.32;
      lShoulderX = -0.38;
      rShoulderX = -0.36;
      lElbowX = -0.55;
      rElbowX = -0.52;
    } else if (this.posture === 'floating') {
      hipsY = baseHipsY + (isRobot ? 0.1 : 0.12) + Math.sin(t * 1.8 * styleSpeed) * 0.045;
      spineX = -0.04 + Math.sin(t * 1.2) * 0.035;
      lHipX = 0.16 + Math.sin(t * 1.4) * 0.07;
      rHipX = 0.24 + Math.cos(t * 1.4) * 0.07;
      lKneeX = 0.2;
      rKneeX = 0.36;
      lShoulderZ = -0.36 - Math.sin(t * 1.7) * 0.06;
      rShoulderZ = 0.36 + Math.sin(t * 1.7) * 0.06;
      lElbowX = -0.24;
      rElbowX = -0.24;
    }

    // Apply micro idle reaction if active
    if (this.idleReactKind === 'nod') {
      headX += Math.sin(t * 6.5) * 0.11;
    } else if (this.idleReactKind === 'tilt') {
      headZ += 0.14;
    } else if (this.idleReactKind === 'stretch') {
      lShoulderZ = -0.7;
      rShoulderZ = 0.7;
      lShoulderX = -0.6;
      rShoulderX = -0.6;
      spineX -= 0.06;
    } else if (this.idleReactKind === 'wave_mini') {
      rShoulderZ = 1.05 + Math.sin(t * 7.5) * 0.18;
      rElbowX = -0.7;
    }

    // 4. Overlay Interactive / Voice / Reaction / Studio Test States (Priority Blended)
    const s = effectiveState;
    let shoulderPosZ = 0;

    if (s === 'waving' || s === 'greeting') {
      const wave = evaluateWaveKinematics(t);
      rShoulderZ = wave.rShoulderZ;
      rShoulderX = wave.rShoulderX;
      rElbowX = wave.rElbowX;
      rWristZ = wave.rWristZ;
      spineZ = -0.07;
      headZ = wave.headZ;
    } else if (s === 'nodding') {
      headX = Math.sin(t * 7.2) * 0.18;
      spineX += Math.sin(t * 7.2) * 0.05;
    } else if (s === 'shaking_head') {
      const shake = evaluateHeadShake(t);
      headY = shake.headY;
      headZ = shake.headZ;
    } else if (s === 'clapping') {
      const clap = evaluateClapKinematics(t);
      shoulderPosZ = clap.shoulderProtractZ;
      lShoulderX = clap.lShoulderX;
      rShoulderX = clap.rShoulderX;
      lShoulderZ = clap.lShoulderZ;
      rShoulderZ = clap.rShoulderZ;
      lElbowX = clap.lElbowX;
      rElbowX = clap.rElbowX;
      lWristZ = clap.lWristZ;
      rWristZ = clap.rWristZ;
      hipsY += clap.hipsBounceY;
      headX = Math.sin(t * 10.5) * 0.04;
    } else if (s === 'thumbs_up') {
      rShoulderX = -0.78;
      rShoulderZ = 0.24;
      rElbowX = -0.92;
      rWristZ = -0.25;
      headZ = -0.08;
      hipsRotY = -0.15;
    } else if (s === 'shy') {
      headX = 0.14;
      headZ = 0.14;
      headY = -0.12;
      lShoulderX = -0.55;
      rShoulderX = -0.55;
      lShoulderZ = 0.16;
      rShoulderZ = -0.16;
      lElbowX = -1.05;
      rElbowX = -1.05;
      spineZ = Math.sin(t * 3.0) * 0.04;
    } else if (s === 'dancing') {
      const beat = Math.sin(t * 6.4);
      const bounce = Math.abs(Math.cos(t * 6.4));
      hipsY += bounce * (isRobot ? 0.055 : 0.09);
      hipsX = beat * 0.05;
      hipsRotY = beat * 0.22;
      spineZ = beat * 0.1;
      headZ = -beat * 0.12;
      lShoulderZ = -0.65 - beat * 0.45;
      rShoulderZ = 0.65 - beat * 0.45;
      lElbowX = -0.75 + beat * 0.3;
      rElbowX = -0.75 - beat * 0.3;
      lWristZ = beat * 0.35;
      rWristZ = -beat * 0.35;
    } else if (s === 'pointing') {
      rShoulderX = -1.25;
      rShoulderZ = 0.18;
      rElbowX = -0.15;
      headY = 0.14;
      spineX += 0.05;
    } else if (s === 'stretching' || s === 'waking_up') {
      const wake = s === 'waking_up' ? Math.sin(this.wakePhase * Math.PI) : 1;
      lShoulderX = -1.1 * wake;
      rShoulderX = -1.1 * wake;
      lShoulderZ = -0.45 * wake - 0.15;
      rShoulderZ = 0.45 * wake + 0.15;
      lElbowX = -0.25;
      rElbowX = -0.25;
      spineX = -0.09 * wake;
      headX = -0.12 * wake;
    } else if (s === 'thinking' || s === 'working') {
      rShoulderX = -0.95;
      rShoulderZ = -0.16;
      rElbowX = -1.42;
      rWristZ = 0.25;
      headZ = 0.14;
      headX = -0.08;
      headY = -0.12;
      spineZ = 0.05;
    } else if (s === 'listening' || s === 'waiting') {
      spineX += 0.08;
      headZ = 0.1;
      headX = -0.04 + Math.sin(t * 3.0) * 0.04;
    } else if (s === 'talking' || this.currentAmp > 0.05) {
      const talkCadence = Math.sin(t * 4.6);
      headX += talkCadence * 0.05;
      headY += Math.cos(t * 2.6) * 0.08;
      lShoulderX -= 0.22 + Math.max(0, talkCadence) * 0.16;
      lElbowX -= 0.38;
      lWristZ = talkCadence * 0.22;
      rShoulderX -= 0.18 + Math.max(0, -talkCadence) * 0.18;
      rElbowX -= 0.36;
      rWristZ = -talkCadence * 0.22;
    } else if (
      s === 'happy_jump' ||
      s === 'happy' ||
      s === 'celebrating' ||
      s === 'jumping' ||
      s === 'playful' ||
      this.jumpPulse > 0.03
    ) {
      const jk = evaluateJumpKinematics(this.jumpPhase);
      const jumpScale = isRobot ? 0.85 : 1.15;
      hipsY += jk.hipsOffsetY * jumpScale;
      spineX += jk.spinePitchX;
      lHipX = jk.hipFlexX;
      rHipX = jk.hipFlexX;
      lKneeX = jk.kneeBendX;
      rKneeX = jk.kneeBendX;
      lAnkleX = jk.ankleExtendX;
      rAnkleX = jk.ankleExtendX;
      lShoulderZ = -0.28 - jk.armLiftZ;
      rShoulderZ = 0.28 + jk.armLiftZ;
      lShoulderX = jk.armSwingX;
      rShoulderX = jk.armSwingX;
      lElbowX = -0.45;
      rElbowX = -0.45;
      headZ = Math.sin(t * 5.4) * 0.08;
    } else if (s === 'surprised') {
      hipsY += isRobot ? 0.04 : 0.06;
      spineX -= 0.08;
      lShoulderZ = -0.48;
      rShoulderZ = 0.48;
      lElbowX = -0.78;
      rElbowX = -0.78;
    } else if (s === 'walking' || s === 'running' || s === 'turning') {
      const freq = s === 'running' ? 8.2 : 5.4;
      const amp = s === 'running' ? 0.62 : 0.42;
      const stride = Math.sin(t * freq);
      hipsY = baseHipsY + Math.abs(Math.cos(t * freq)) * (isRobot ? 0.025 : 0.045);
      spineX = s === 'running' ? 0.12 : 0.04;
      if (s === 'turning') {
        hipsRotY = Math.sin(t * 2.2) * 0.65;
      }
      lHipX = stride * amp;
      rHipX = -stride * amp;
      lKneeX = Math.max(0.05, -stride * amp * 1.1);
      rKneeX = Math.max(0.05, stride * amp * 1.1);
      lAnkleX = -stride * 0.25;
      rAnkleX = stride * 0.25;
      lShoulderX = -stride * amp * 0.9;
      rShoulderX = stride * amp * 0.9;
      lElbowX = s === 'running' ? -0.75 : -0.25;
      rElbowX = s === 'running' ? -0.75 : -0.25;
    } else if (s === 'sad' || s === 'sleeping' || s === 'error') {
      spineX += 0.14;
      headX += 0.2;
      lShoulderZ = -0.08;
      rShoulderZ = 0.08;
    } else if (s === 'confused') {
      headZ = 0.18;
      headY = Math.sin(t * 2.4) * 0.15;
      rShoulderX = -0.45;
      rElbowX = -0.8;
    } else if (s === 'dragging') {
      hipsY += Math.sin(t * 6.5) * 0.025;
      lHipX = 0.22;
      rHipX = 0.3;
      lKneeX = 0.35;
      rKneeX = 0.5;
      lShoulderZ = -0.55;
      rShoulderZ = 0.55;
    }

    // 5. Cursor Gaze + Autonomous Look Around
    const gazeY = this.pointerActive
      ? this.pointerX * 0.34
      : idleOn && t < this.glanceHoldUntil
        ? this.glanceTargetX
        : idleOn
          ? Math.sin(t * 0.45) * 0.06
          : 0;
    const gazeX = this.pointerActive
      ? -this.pointerY * 0.22
      : idleOn && t < this.glanceHoldUntil
        ? this.glanceTargetY
        : idleOn
          ? Math.cos(t * 0.38) * 0.03
          : 0;

    headY += gazeY;
    headX += gazeX;

    // 6. Smooth Exponential Bone Damping
    const isSnap = this.snapNextFrame;
    this.snapNextFrame = false;
    const dampSpeed = isSnap ? 5000 : 14.5 * Math.max(0.75, animSpeed);

    rig.hips.position.y = THREE.MathUtils.damp(rig.hips.position.y, hipsY, dampSpeed, dt);
    rig.hips.position.x = THREE.MathUtils.damp(rig.hips.position.x, hipsX, dampSpeed, dt);
    rig.hips.rotation.y = THREE.MathUtils.damp(rig.hips.rotation.y, hipsRotY, dampSpeed, dt);

    rig.spine.rotation.x = THREE.MathUtils.damp(rig.spine.rotation.x, spineX, dampSpeed, dt);
    rig.spine.rotation.z = THREE.MathUtils.damp(rig.spine.rotation.z, spineZ, dampSpeed, dt);
    rig.chest.scale.setScalar(1 + breath * 0.55);

    rig.neck.rotation.y = THREE.MathUtils.damp(rig.neck.rotation.y, headY * 0.4, dampSpeed, dt);
    rig.neck.rotation.x = THREE.MathUtils.damp(rig.neck.rotation.x, headX * 0.35, dampSpeed, dt);
    rig.head.rotation.y = THREE.MathUtils.damp(rig.head.rotation.y, headY * 0.6, dampSpeed, dt);
    rig.head.rotation.x = THREE.MathUtils.damp(rig.head.rotation.x, headX * 0.65, dampSpeed, dt);
    rig.head.rotation.z = THREE.MathUtils.damp(rig.head.rotation.z, headZ, dampSpeed, dt);

    rig.leftShoulder.position.z = THREE.MathUtils.damp(rig.leftShoulder.position.z, shoulderPosZ, dampSpeed, dt);
    rig.leftShoulder.rotation.x = THREE.MathUtils.damp(rig.leftShoulder.rotation.x, lShoulderX, dampSpeed, dt);
    rig.leftShoulder.rotation.z = THREE.MathUtils.damp(rig.leftShoulder.rotation.z, lShoulderZ, dampSpeed, dt);
    rig.leftElbow.rotation.x = THREE.MathUtils.damp(rig.leftElbow.rotation.x, lElbowX, dampSpeed, dt);
    rig.leftWrist.rotation.z = THREE.MathUtils.damp(rig.leftWrist.rotation.z, lWristZ, dampSpeed, dt);

    rig.rightShoulder.position.z = THREE.MathUtils.damp(rig.rightShoulder.position.z, shoulderPosZ, dampSpeed, dt);
    rig.rightShoulder.rotation.x = THREE.MathUtils.damp(rig.rightShoulder.rotation.x, rShoulderX, dampSpeed, dt);
    rig.rightShoulder.rotation.z = THREE.MathUtils.damp(rig.rightShoulder.rotation.z, rShoulderZ, dampSpeed, dt);
    rig.rightElbow.rotation.x = THREE.MathUtils.damp(rig.rightElbow.rotation.x, rElbowX, dampSpeed, dt);
    rig.rightWrist.rotation.z = THREE.MathUtils.damp(rig.rightWrist.rotation.z, rWristZ, dampSpeed, dt);

    rig.leftHip.rotation.x = THREE.MathUtils.damp(rig.leftHip.rotation.x, lHipX, dampSpeed, dt);
    rig.leftHip.rotation.z = THREE.MathUtils.damp(rig.leftHip.rotation.z, lHipZ, dampSpeed, dt);
    rig.leftKnee.rotation.x = THREE.MathUtils.damp(rig.leftKnee.rotation.x, lKneeX, dampSpeed, dt);
    rig.leftAnkle.rotation.x = THREE.MathUtils.damp(rig.leftAnkle.rotation.x, lAnkleX, dampSpeed, dt);

    rig.rightHip.rotation.x = THREE.MathUtils.damp(rig.rightHip.rotation.x, rHipX, dampSpeed, dt);
    rig.rightHip.rotation.z = THREE.MathUtils.damp(rig.rightHip.rotation.z, rHipZ, dampSpeed, dt);
    rig.rightKnee.rotation.x = THREE.MathUtils.damp(rig.rightKnee.rotation.x, rKneeX, dampSpeed, dt);
    rig.rightAnkle.rotation.x = THREE.MathUtils.damp(rig.rightAnkle.rotation.x, rAnkleX, dampSpeed, dt);

    // Secondary spring sway (antenna / hair)
    rig.hairSprings.forEach((part, idx) => {
      part.rotation.z = THREE.MathUtils.damp(
        part.rotation.z,
        Math.sin(t * 2.2 + idx) * 0.055 - spineZ * 0.65,
        7,
        dt,
      );
      part.rotation.x = THREE.MathUtils.damp(part.rotation.x, -headX * 0.4 + Math.cos(t * 1.7) * 0.03, 7, dt);
    });

    // 7. Facial Expressions, OLED Eyes & Lip Sync
    const isSleepy = this.expression === 'sleepy' || s === 'sleeping' || this.posture === 'resting';
    const isWink = this.expression === 'wink';

    if (rig.isRobot) {
      const targetScaleY = isSleepy
        ? 0.24
        : this.expression === 'happy' ||
            this.expression === 'shy' ||
            s === 'happy_jump' ||
            s === 'celebrating'
          ? 0.62
          : s === 'listening' || this.expression === 'surprised'
            ? 1.18
            : s === 'error'
              ? 0.4
              : 1.0;

      const lEyeScale = Math.max(0.08, targetScaleY * (1 - this.blinkAmount * 0.92));
      const rEyeScale = isWink ? 0.12 : Math.max(0.08, targetScaleY * (1 - this.blinkAmount * 0.92));
      rig.leftEye.iris.scale.y = THREE.MathUtils.damp(rig.leftEye.iris.scale.y, lEyeScale, 24, dt);
      rig.rightEye.iris.scale.y = THREE.MathUtils.damp(rig.rightEye.iris.scale.y, rEyeScale, 24, dt);
      if (rig.leftEye.glow) rig.leftEye.glow.scale.y = rig.leftEye.iris.scale.y * 1.25;
      if (rig.rightEye.glow) rig.rightEye.glow.scale.y = rig.rightEye.iris.scale.y * 1.25;

      const baseGlow = rig.baseEyeGlowIntensity || 1.25;
      const ledIntensity =
        s === 'thinking'
          ? baseGlow * (0.65 + Math.sin(t * 7) * 0.3)
          : s === 'listening'
            ? baseGlow * 1.28
            : s === 'error'
              ? baseGlow * 0.6
              : baseGlow;
      rig.materials.eyeIris.emissiveIntensity = ledIntensity;

      const eyeOffsetX = THREE.MathUtils.clamp(gazeY * 0.04, -0.022, 0.022);
      const eyeOffsetY = THREE.MathUtils.clamp(-gazeX * 0.028 + (s === 'thinking' ? 0.012 : 0), -0.016, 0.02);
      rig.leftEye.iris.position.x = THREE.MathUtils.damp(rig.leftEye.iris.position.x, eyeOffsetX, 14, dt);
      rig.leftEye.iris.position.y = THREE.MathUtils.damp(rig.leftEye.iris.position.y, eyeOffsetY, 14, dt);
      rig.rightEye.iris.position.x = THREE.MathUtils.damp(rig.rightEye.iris.position.x, eyeOffsetX, 14, dt);
      rig.rightEye.iris.position.y = THREE.MathUtils.damp(rig.rightEye.iris.position.y, eyeOffsetY, 14, dt);
      if (rig.leftEye.glow) {
        rig.leftEye.glow.position.x = rig.leftEye.iris.position.x;
        rig.leftEye.glow.position.y = rig.leftEye.iris.position.y;
      }
      if (rig.rightEye.glow) {
        rig.rightEye.glow.position.x = rig.rightEye.iris.position.x;
        rig.rightEye.glow.position.y = rig.rightEye.iris.position.y;
      }
    } else {
      const baseLid = isSleepy ? 0.58 : this.expression === 'happy' || s === 'smiling' ? 0.16 : 0.06;

      const lLidTarget = Math.min(1.0, baseLid + this.blinkAmount * 0.94);
      const rLidTarget = isWink ? 0.96 : Math.min(1.0, baseLid + this.blinkAmount * 0.94);

      rig.leftEye.eyelid.scale.y = THREE.MathUtils.damp(rig.leftEye.eyelid.scale.y, lLidTarget, 22, dt);
      rig.rightEye.eyelid.scale.y = THREE.MathUtils.damp(rig.rightEye.eyelid.scale.y, rLidTarget, 22, dt);

      const irisOffsetX = THREE.MathUtils.clamp(gazeY * 0.014, -0.01, 0.01);
      const irisOffsetY = THREE.MathUtils.clamp(-gazeX * 0.01, -0.008, 0.008);
      rig.leftEye.iris.position.x = irisOffsetX;
      rig.leftEye.iris.position.y = irisOffsetY;
      rig.rightEye.iris.position.x = irisOffsetX;
      rig.rightEye.iris.position.y = irisOffsetY;

      let browTilt = 0;
      let browLift = 0.052;
      if (this.expression === 'sad') {
        browTilt = -0.22;
        browLift = 0.046;
      } else if (this.expression === 'surprised' || this.expression === 'excited') {
        browLift = 0.064;
      } else if (this.expression === 'thinking' || this.expression === 'confused') {
        browTilt = 0.16;
      }
      rig.leftEye.brow.rotation.z = Math.PI / 2 + browTilt;
      rig.rightEye.brow.rotation.z = Math.PI / 2 - browTilt;
      rig.leftEye.brow.position.y = THREE.MathUtils.damp(rig.leftEye.brow.position.y, browLift, 10, dt);
      rig.rightEye.brow.position.y = THREE.MathUtils.damp(rig.rightEye.brow.position.y, browLift, 10, dt);

      const targetBlush =
        this.expression === 'happy' || this.expression === 'smile' || this.expression === 'shy' || s === 'smiling'
          ? 0.36
          : 0.16;
      rig.materials.blush.opacity = THREE.MathUtils.damp(rig.materials.blush.opacity, targetBlush, 8, dt);
    }

    // Lip-Sync + Mouth Shape
    const mouthOpen =
      this.currentAmp > 0.04
        ? 0.65 + this.currentAmp * 1.85
        : this.expression === 'surprised'
          ? 1.45
          : this.expression === 'happy' || this.expression === 'smile' || this.expression === 'excited' || s === 'smiling'
            ? 1.05
            : 0.85;
    const mouthWidth =
      this.expression === 'happy' || this.expression === 'smile' || this.expression === 'excited' || s === 'smiling'
        ? 1.15
        : this.expression === 'surprised'
          ? 0.72
          : 0.98;

    rig.mouthMesh.scale.y = THREE.MathUtils.damp(rig.mouthMesh.scale.y, mouthOpen, 22, dt);
    rig.mouthMesh.scale.x = THREE.MathUtils.damp(rig.mouthMesh.scale.x, mouthWidth, 14, dt);
  }
}
