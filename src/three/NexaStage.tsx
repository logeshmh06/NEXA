import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AnimationState,
  BackgroundThemeConfig,
  BehaviorSettings,
  CameraAnglePreset,
  CharacterCustomization,
  PerformanceConfig,
  PostureMode,
  StudioLightingConfig,
} from '../core/types';
import { CharacterAnimationController } from './AnimationController';
import {
  applyCustomizationToRig,
  buildCharacterRig,
  CharacterRig,
  getRigBuildSignature,
} from './CharacterBuilder';
import { exportObjectToGLBBuffer, exportObjectToGLTFJson, LoadedGLBAsset } from './GLBImporter';
import { createProceduralTextures, ProceduralTexturePack } from './textures';

export interface NexaStageControllerHandle {
  exportGLB: () => Promise<ArrayBuffer>;
  exportGLTF: () => Promise<string>;
  captureThumbnail: () => string | null;
}

export interface NexaStageProps {
  customization: CharacterCustomization;
  posture: PostureMode;
  animationState: AnimationState;
  speechAmplitude: number;
  performance: PerformanceConfig;
  background?: BackgroundThemeConfig;
  lighting?: StudioLightingConfig;
  behavior?: BehaviorSettings;
  transparentStage?: boolean;
  cameraPreset?: CameraAnglePreset;
  cameraResetSeq?: number;
  customGLB?: LoadedGLBAsset | null;
  activeGLBClip?: string;
  stageControllerRef?: React.MutableRefObject<NexaStageControllerHandle | null>;
  onCharacterTap?: (part: string) => void;
  onCharacterDoubleTap?: () => void;
  onContextMenuAt?: (x: number, y: number) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software|angle.*google/i.test(renderer);
  } catch {
    return true;
  }
}

export const NexaStage: React.FC<NexaStageProps> = ({
  customization,
  posture,
  animationState,
  speechAmplitude,
  performance,
  background,
  lighting,
  behavior,
  transparentStage = false,
  cameraPreset = 'front',
  cameraResetSeq = 0,
  customGLB = null,
  activeGLBClip,
  stageControllerRef,
  onCharacterTap,
  onCharacterDoubleTap,
  onContextMenuAt,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const customizationRef = useRef(customization);
  const postureRef = useRef(posture);
  const animStateRef = useRef(animationState);
  const speechAmpRef = useRef(speechAmplitude);
  const perfRef = useRef(performance);
  const bgRef = useRef(background);
  const lightingRef = useRef(lighting);
  const behaviorRef = useRef(behavior);
  const transparentRef = useRef(transparentStage);

  const callbacksRef = useRef({
    onCharacterTap,
    onCharacterDoubleTap,
    onContextMenuAt,
  });

  customizationRef.current = customization;
  postureRef.current = posture;
  animStateRef.current = animationState;
  speechAmpRef.current = speechAmplitude;
  perfRef.current = performance;
  bgRef.current = background;
  lightingRef.current = lighting;
  behaviorRef.current = behavior;
  transparentRef.current = transparentStage;
  callbacksRef.current = {
    onCharacterTap,
    onCharacterDoubleTap,
    onContextMenuAt,
  };

  const getCameraVectors = (
    preset: CameraAnglePreset,
    posMode: PostureMode,
    rigKind: 'robot' | 'humanoid' | 'glb',
  ) => {
    const isSeated = posMode === 'sitting' || posMode === 'resting';
    const targetY =
      rigKind === 'glb'
        ? 0.62
        : rigKind === 'robot'
          ? isSeated
            ? 0.38
            : 0.48
          : isSeated
            ? 0.56
            : 0.78;
    const dist = rigKind === 'glb' ? 2.52 : rigKind === 'robot' ? 1.88 : 2.95;

    if (preset === 'side') {
      return {
        pos: new THREE.Vector3(dist, targetY + 0.16, 0.05),
        target: new THREE.Vector3(0, targetY, 0),
      };
    }
    if (preset === 'back') {
      return {
        pos: new THREE.Vector3(0.05, targetY + 0.18, -dist),
        target: new THREE.Vector3(0, targetY, 0),
      };
    }
    if (preset === 'top') {
      return {
        pos: new THREE.Vector3(0.15, targetY + dist * 0.92, dist * 0.42),
        target: new THREE.Vector3(0, targetY, 0),
      };
    }
    if (preset === 'three_quarter') {
      return {
        pos: new THREE.Vector3(dist * 0.62, targetY + 0.25, dist * 0.84),
        target: new THREE.Vector3(0, targetY, 0),
      };
    }
    if (preset === 'portrait') {
      return {
        pos: new THREE.Vector3(0.14, targetY + 0.18, dist * 0.65),
        target: new THREE.Vector3(0, targetY + 0.08, 0),
      };
    }
    if (preset === 'corner_sit') {
      return {
        pos: new THREE.Vector3(-dist * 0.24, targetY + 0.18, dist * 0.95),
        target: new THREE.Vector3(0, targetY - 0.02, 0),
      };
    }
    return {
      pos: new THREE.Vector3(0.18, targetY + 0.16, dist),
      target: new THREE.Vector3(0, targetY, 0),
    };
  };

  const engineRef = useRef<{
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    stageFloor: THREE.Mesh;
    contactShadow: THREE.Mesh;
    hemiLight: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rig: CharacterRig | null;
    glbAsset: LoadedGLBAsset | null;
    animCtrl: CharacterAnimationController;
    textures: ProceduralTexturePack;
    isSoftwareGl: boolean;
    desiredCamPos: THREE.Vector3 | null;
    desiredTarget: THREE.Vector3 | null;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(container.clientWidth, 160);
    const height = Math.max(container.clientHeight, 160);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.dataset.testid = 'nexa-3d-canvas';

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const applyBackground = (bg?: BackgroundThemeConfig, isTransparent?: boolean) => {
      if (isTransparent) {
        scene.background = null;
        scene.fog = null;
        renderer.setClearColor(0x000000, 0);
        return;
      }
      if (bg?.enabled && bg.mode === 'reference_image' && bg.referenceImageDataUrl) {
        scene.background = null;
        scene.fog = null;
        renderer.setClearColor(0x000000, 0);
        return;
      }
      const bgColor = bg?.enabled ? bg.primaryHex : '#0b0f17';
      scene.background = new THREE.Color(bgColor);
      scene.fog = new THREE.FogExp2(bgColor, 0.048);
      renderer.setClearColor(new THREE.Color(bgColor), 1);
    };
    applyBackground(bgRef.current, transparentRef.current);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    const initialRig = buildCharacterRig(customizationRef.current, textures);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 45);
    const initialCam = getCameraVectors(
      cameraPreset,
      postureRef.current,
      initialRig.isRobot ? 'robot' : 'humanoid',
    );
    camera.position.copy(initialCam.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 0.95;
    controls.maxDistance = 4.8;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.target.copy(initialCam.target);
    controls.update();

    const onControlStart = () => {
      if (engineRef.current) {
        engineRef.current.desiredCamPos = null;
        engineRef.current.desiredTarget = null;
      }
    };
    controls.addEventListener('start', onControlStart);

    // 3-Point Futuristic Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf3f7ff, 0x161d2e, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    keyLight.position.set(2.4, 3.6, 3.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rimLight.position.set(-2.4, 2.2, -2.8);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xc7d2fe, 0.72);
    fillLight.position.set(-2.0, 1.3, 2.2);
    scene.add(fillLight);

    const contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.45, 36),
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.008;
    scene.add(contactShadow);

    const stageFloor = new THREE.Mesh(
      new THREE.CircleGeometry(1.9, 48),
      new THREE.MeshBasicMaterial({
        map: textures.stageFloorMap,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      }),
    );
    stageFloor.rotation.x = -Math.PI / 2;
    stageFloor.position.y = 0.003;
    stageFloor.visible = !transparentRef.current;
    scene.add(stageFloor);

    const animCtrl = new CharacterAnimationController();
    animCtrl.setPosture(postureRef.current);
    animCtrl.setState(animStateRef.current);
    animCtrl.setExpression(customizationRef.current.expression);
    if (behaviorRef.current) animCtrl.setBehavior(behaviorRef.current);
    animCtrl.requestPoseSnap();
    animCtrl.update(0.016, initialRig, null);
    scene.add(initialRig.root);

    engineRef.current = {
      scene,
      renderer,
      camera,
      controls,
      stageFloor,
      contactShadow,
      hemiLight,
      keyLight,
      rimLight,
      fillLight,
      rig: initialRig,
      glbAsset: null,
      animCtrl,
      textures,
      isSoftwareGl,
      desiredCamPos: null,
      desiredTarget: null,
    };

    if (stageControllerRef) {
      stageControllerRef.current = {
        exportGLB: async () => {
          const eng = engineRef.current;
          const activeRoot = eng?.glbAsset?.scene || eng?.rig?.root;
          if (!activeRoot) {
            throw new Error('No active 3D character available to export.');
          }
          return exportObjectToGLBBuffer(activeRoot);
        },
        exportGLTF: async () => {
          const eng = engineRef.current;
          const activeRoot = eng?.glbAsset?.scene || eng?.rig?.root;
          if (!activeRoot) {
            throw new Error('No active 3D character available to export.');
          }
          return exportObjectToGLTFJson(activeRoot);
        },
        captureThumbnail: () => {
          const eng = engineRef.current;
          if (!eng) return null;
          eng.renderer.render(eng.scene, eng.camera);
          const srcCanvas = eng.renderer.domElement;
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = 200;
          thumbCanvas.height = 200;
          const ctx = thumbCanvas.getContext('2d');
          if (!ctx) return null;
          const side = Math.min(srcCanvas.width, srcCanvas.height);
          const sx = Math.max(0, Math.floor((srcCanvas.width - side) / 2));
          const sy = Math.max(0, Math.floor((srcCanvas.height - side) / 2));
          ctx.drawImage(srcCanvas, sx, sy, side, side, 0, 0, 200, 200);
          return thumbCanvas.toDataURL('image/jpeg', 0.8);
        },
      };
    }

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const updateNdc = (ev: PointerEvent | MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      updateNdc(ev);
      animCtrl.setPointerLook(ndc.x, ndc.y, true);
    };

    const onPointerLeave = () => {
      animCtrl.setPointerLook(0, 0, false);
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const eng = engineRef.current;
      if (!eng) return;
      const targetRoot = eng.glbAsset?.scene || eng.rig?.root;
      if (!targetRoot) return;
      updateNdc(ev);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(targetRoot, true);
      if (hits.length > 0) {
        const part = String(hits[0].object.userData?.interactPart || 'body');
        animCtrl.triggerReactPulse(0.85);
        callbacksRef.current.onCharacterTap?.(part);
      }
    };

    const onDblClick = () => {
      animCtrl.triggerReactPulse(1.0);
      callbacksRef.current.onCharacterDoubleTap?.();
    };

    const onContextMenu = (ev: MouseEvent) => {
      if (callbacksRef.current.onContextMenuAt) {
        ev.preventDefault();
        callbacksRef.current.onContextMenuAt(ev.clientX, ev.clientY);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDblClick);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const onContextLost = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 120);
      const h = Math.max(Math.floor(entry.contentRect.height), 120);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let lastTime = window.performance.now();

    function afterDraw(cb: () => void) {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (gl && typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
          return;
        }
      } catch {
        // Fallback timeout
      }
      frameId = window.setTimeout(cb, 80);
    }

    function tick() {
      if (disposed) return;
      const now = window.performance.now();
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const eng = engineRef.current;
      if (eng) {
        if (eng.desiredCamPos && eng.desiredTarget) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, eng.desiredCamPos.x, 8, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, eng.desiredCamPos.y, 8, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, eng.desiredCamPos.z, 8, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, eng.desiredTarget.x, 8, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, eng.desiredTarget.y, 8, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, eng.desiredTarget.z, 8, dt);
          if (camera.position.distanceTo(eng.desiredCamPos) < 0.015) {
            eng.desiredCamPos = null;
            eng.desiredTarget = null;
          }
        }

        controls.update();

        eng.animCtrl.setState(animStateRef.current);
        eng.animCtrl.setPosture(postureRef.current);
        eng.animCtrl.setExpression(customizationRef.current.expression);
        eng.animCtrl.setAnimationStyle(customizationRef.current.animationStyle);
        if (behaviorRef.current) eng.animCtrl.setBehavior(behaviorRef.current);
        eng.animCtrl.setSpeechAmplitude(speechAmpRef.current);

        eng.animCtrl.update(
          perfRef.current.reduceMotion ? 0 : dt,
          eng.rig,
          eng.glbAsset,
        );

        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDblClick);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      engineRef.current?.rig?.dispose();
      engineRef.current?.animCtrl.disposeMixer();
      stageFloor.geometry.dispose();
      (stageFloor.material as THREE.Material).dispose();
      contactShadow.geometry.dispose();
      (contactShadow.material as THREE.Material).dispose();
      textures.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      if (stageControllerRef) {
        stageControllerRef.current = null;
      }
      engineRef.current = null;
    };
  }, []);

  // Real-time customization & GLB sync without WebGL tear-down
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    if (customGLB) {
      if (eng.rig) {
        eng.scene.remove(eng.rig.root);
        eng.rig.dispose();
        eng.rig = null;
      }
      if (eng.glbAsset?.scene !== customGLB.scene) {
        if (eng.glbAsset?.scene) eng.scene.remove(eng.glbAsset.scene);
        eng.glbAsset = customGLB;
        eng.scene.add(customGLB.scene);
        eng.animCtrl.bindGLBAnimations(customGLB.scene, customGLB.animations);
        const nextCam = getCameraVectors(cameraPreset, posture, 'glb');
        if (eng.isSoftwareGl) {
          eng.camera.position.copy(nextCam.pos);
          eng.controls.target.copy(nextCam.target);
          eng.controls.update();
        } else {
          eng.desiredCamPos = nextCam.pos;
          eng.desiredTarget = nextCam.target;
        }
      }
      customGLB.scene.scale.setScalar(customization.heightScale);
      eng.renderer.render(eng.scene, eng.camera);
      return;
    }

    if (eng.glbAsset) {
      eng.scene.remove(eng.glbAsset.scene);
      eng.animCtrl.disposeMixer();
      eng.glbAsset = null;
    }

    const nextSignature = getRigBuildSignature(customization);
    if (!eng.rig || eng.rig.buildSignature !== nextSignature) {
      const wasRobot = eng.rig?.isRobot;
      if (eng.rig) {
        eng.scene.remove(eng.rig.root);
        eng.rig.dispose();
      }
      eng.rig = buildCharacterRig(customization, eng.textures);
      eng.animCtrl.setState(animStateRef.current);
      eng.animCtrl.setPosture(posture);
      eng.animCtrl.setExpression(customization.expression);
      eng.animCtrl.requestPoseSnap();
      eng.animCtrl.update(0.016, eng.rig, null);
      eng.scene.add(eng.rig.root);
      if (wasRobot !== eng.rig.isRobot) {
        const nextCam = getCameraVectors(
          cameraPreset,
          posture,
          eng.rig.isRobot ? 'robot' : 'humanoid',
        );
        if (eng.isSoftwareGl) {
          eng.camera.position.copy(nextCam.pos);
          eng.controls.target.copy(nextCam.target);
          eng.controls.update();
          eng.desiredCamPos = null;
          eng.desiredTarget = null;
        } else {
          eng.desiredCamPos = nextCam.pos;
          eng.desiredTarget = nextCam.target;
        }
      }
    } else {
      applyCustomizationToRig(eng.rig, customization);
      eng.animCtrl.setState(animStateRef.current);
      eng.animCtrl.setPosture(posture);
      eng.animCtrl.setExpression(customization.expression);
      eng.animCtrl.update(0.016, eng.rig, null);
    }
    eng.renderer.render(eng.scene, eng.camera);
  }, [customization, customGLB, cameraPreset, posture]);

  useEffect(() => {
    const eng = engineRef.current;
    if (eng && activeGLBClip) {
      eng.animCtrl.playGLBClip(activeGLBClip);
      eng.renderer.render(eng.scene, eng.camera);
    }
  }, [activeGLBClip]);

  // Lighting presets + Background sync (floating remains transparent)
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    const mul = lighting?.intensity ?? 1.0;
    const preset = lighting?.preset || 'studio';

    if (preset === 'soft_daylight') {
      eng.keyLight.color.set('#fffbf2');
      eng.keyLight.intensity = 2.2 * mul;
      eng.fillLight.color.set('#dbeafe');
      eng.fillLight.intensity = 0.9 * mul;
      eng.rimLight.color.set('#93c5fd');
      eng.rimLight.intensity = 0.9 * mul;
      eng.hemiLight.intensity = 1.05 * mul;
    } else if (preset === 'cyber_cyan') {
      eng.keyLight.color.set('#e0f2fe');
      eng.keyLight.intensity = 1.9 * mul;
      eng.fillLight.color.set('#38bdf8');
      eng.fillLight.intensity = 0.85 * mul;
      eng.rimLight.color.set('#06b6d4');
      eng.rimLight.intensity = 1.65 * mul;
      eng.hemiLight.intensity = 0.85 * mul;
    } else if (preset === 'warm_desk') {
      eng.keyLight.color.set('#fde68a');
      eng.keyLight.intensity = 2.05 * mul;
      eng.fillLight.color.set('#fed7aa');
      eng.fillLight.intensity = 0.7 * mul;
      eng.rimLight.color.set('#fb923c');
      eng.rimLight.intensity = 1.15 * mul;
      eng.hemiLight.intensity = 0.9 * mul;
    } else {
      eng.keyLight.color.set('#ffffff');
      eng.keyLight.intensity = 2.0 * mul;
      eng.fillLight.color.set('#c7d2fe');
      eng.fillLight.intensity = 0.72 * mul;
      eng.rimLight.color.set(background?.accentLightHex || '#38bdf8');
      eng.rimLight.intensity = 1.25 * mul;
      eng.hemiLight.intensity = 0.95 * mul;
    }

    if (transparentStage) {
      eng.scene.background = null;
      eng.scene.fog = null;
      eng.renderer.setClearColor(0x000000, 0);
      eng.stageFloor.visible = false;
      (eng.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.25;
      eng.renderer.render(eng.scene, eng.camera);
      return;
    }

    const useRefImg = Boolean(
      background?.enabled && background.mode === 'reference_image' && background.referenceImageDataUrl,
    );
    if (useRefImg) {
      eng.scene.background = null;
      eng.scene.fog = null;
      eng.renderer.setClearColor(0x000000, 0);
      eng.stageFloor.visible = false;
    } else {
      const hex = background?.enabled ? background.primaryHex : '#0b0f17';
      eng.scene.background = new THREE.Color(hex);
      eng.scene.fog = new THREE.FogExp2(hex, 0.048);
      eng.renderer.setClearColor(new THREE.Color(hex), 1);
      eng.stageFloor.visible = true;
    }

    eng.hemiLight.groundColor.set(background?.enabled ? background.secondaryHex || '#161d2e' : '#161d2e');
    (eng.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.48;
    eng.renderer.render(eng.scene, eng.camera);
  }, [background, lighting, transparentStage]);

  // Camera framing & posture sync across 360 angles
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const rigKind: 'robot' | 'humanoid' | 'glb' = eng.glbAsset
      ? 'glb'
      : eng.rig?.isRobot
        ? 'robot'
        : 'humanoid';
    const next = getCameraVectors(cameraPreset, posture, rigKind);
    eng.animCtrl.setPosture(posture);
    if (eng.isSoftwareGl) {
      eng.animCtrl.requestPoseSnap();
      eng.animCtrl.update(0.016, eng.rig, eng.glbAsset);
      eng.camera.position.copy(next.pos);
      eng.controls.target.copy(next.target);
      eng.controls.update();
      eng.desiredCamPos = null;
      eng.desiredTarget = null;
      eng.renderer.render(eng.scene, eng.camera);
    } else {
      eng.desiredCamPos = next.pos;
      eng.desiredTarget = next.target;
    }
  }, [cameraPreset, posture, cameraResetSeq]);

  return (
    <div
      ref={mountRef}
      data-testid="nexa-stage-container"
      data-active-mode={customGLB ? 'glb' : 'parametric'}
      data-active-character={customization.name}
      data-animation-state={animationState}
      className="w-full h-full relative select-none touch-none"
      aria-label={`Interactive 3D character ${customization.name}`}
    />
  );
};
