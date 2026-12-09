import * as THREE from 'three';
import {
  AccessoryType,
  AntennaStyle,
  CharacterCustomization,
  ChestDesign,
  HairStyle,
  OutfitBottom,
  OutfitTop,
  RobotArmStyle,
  RobotBodyShape,
  RobotHeadShape,
  RobotLegStyle,
  RobotMouthStyle,
} from '../core/types';
import { ProceduralTexturePack } from './textures';

export interface CharacterRig {
  isRobot: boolean;
  hipsBaseY: number;
  buildSignature: string;
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftEye: {
    group: THREE.Group;
    iris: THREE.Mesh;
    eyelid: THREE.Mesh;
    brow: THREE.Mesh;
    glow?: THREE.Mesh;
  };
  rightEye: {
    group: THREE.Group;
    iris: THREE.Mesh;
    eyelid: THREE.Mesh;
    brow: THREE.Mesh;
    glow?: THREE.Mesh;
  };
  mouth: THREE.Group;
  mouthMesh: THREE.Mesh;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftWrist: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightWrist: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  hairGroup: THREE.Group;
  hairSprings: THREE.Object3D[];
  accessoryGroup: THREE.Group;
  outfitGroup: THREE.Group;
  bottomGroup: THREE.Group;
  baseEyeGlowIntensity: number;
  materials: {
    skin: THREE.MeshStandardMaterial;
    hair: THREE.MeshStandardMaterial;
    hairHighlight: THREE.MeshStandardMaterial;
    eyeIris: THREE.MeshStandardMaterial;
    primary: THREE.MeshPhysicalMaterial;
    secondary: THREE.MeshStandardMaterial;
    accent: THREE.MeshStandardMaterial;
    footwear: THREE.MeshStandardMaterial;
    blush: THREE.MeshBasicMaterial;
    darkMetal?: THREE.MeshPhysicalMaterial;
    eyeGlow?: THREE.MeshBasicMaterial;
  };
  dispose: () => void;
}

export function getRigBuildSignature(config: CharacterCustomization): string {
  const isRobot = config.archetype === 'robot_companion' || config.eyeShape === 'visor';
  if (!isRobot) {
    return `human:${config.archetype}:${config.eyeShape}:${config.outfitBottom}`;
  }
  return [
    'robot',
    config.headShape || 'rounded_dome',
    config.bodyShape || 'compact_egg',
    config.mouthStyle || 'smile_arc',
    config.antennaStyle || 'single_beacon',
    config.chestDesign || 'reactor_ring',
    config.armStyle || 'chibi_mittens',
    config.legStyle || 'compact_boots',
    config.eyeShape,
    config.accessory,
  ].join(':');
}

/**
 * Generates a smooth, genuinely 3D curved superellipsoid mesh (pillowy rounded monitor/dome)
 * avoiding flat extruded blocks so front, side, top, and rear silhouettes feel sculptural.
 */
function createSuperellipsoidGeometry(
  rx: number,
  ry: number,
  rz: number,
  n1 = 0.6,
  n2 = 0.6,
  uSegs = 34,
  vSegs = 26,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const sgnPow = (val: number, exp: number) => {
    if (Math.abs(val) < 1e-6) return 0;
    return Math.sign(val) * Math.pow(Math.abs(val), exp);
  };

  for (let j = 0; j <= vSegs; j++) {
    const v = -Math.PI / 2 + (j / vSegs) * Math.PI;
    const cosV = Math.cos(v);
    const sinV = Math.sin(v);
    for (let i = 0; i <= uSegs; i++) {
      const u = -Math.PI + (i / uSegs) * Math.PI * 2;
      const cosU = Math.cos(u);
      const sinU = Math.sin(u);

      const x = rx * sgnPow(cosV, n1) * sgnPow(sinU, n2);
      const y = ry * sgnPow(sinV, n1);
      const z = rz * sgnPow(cosV, n1) * sgnPow(cosU, n2);

      positions.push(x, y, z);
      uvs.push(i / uSegs, j / vSegs);
    }
  }

  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * (uSegs + 1) + i;
      const b = a + uSegs + 1;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, c, b);
      indices.push(c, d, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createExtrudedRoundedShape(
  w: number,
  h: number,
  depth: number,
  r = 0.02,
): THREE.ExtrudeGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008,
  });
  geo.center();
  return geo;
}

function createCurvedTube(pts: Array<[number, number, number]>, radius: number, segments = 12) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  return new THREE.TubeGeometry(curve, 18, radius, segments, false);
}

function clearGroup(group: THREE.Group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
  }
}

function buildHairIntoGroup(
  hairGroup: THREE.Group,
  hairSprings: THREE.Object3D[],
  style: HairStyle,
  hairMat: THREE.Material,
  highlightMat: THREE.Material,
  accentMat: THREE.Material,
) {
  clearGroup(hairGroup);
  hairSprings.length = 0;

  if (style === 'none') return;

  if (style === 'ears_animal') {
    [-1, 1].forEach((side) => {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.14, 0.18, 0.01);
      earPivot.rotation.z = -side * 0.28;
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.17, 14), hairMat);
      outer.position.y = 0.075;
      outer.scale.set(1, 1, 0.58);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 12), accentMat);
      inner.position.set(0, 0.07, 0.018);
      inner.scale.set(1, 1, 0.42);
      earPivot.add(outer, inner);
      earPivot.userData.interactPart = 'head';
      hairGroup.add(earPivot);
      hairSprings.push(earPivot);
    });
    return;
  }

  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat,
  );
  cap.position.set(0, 0.048, -0.032);
  cap.rotation.x = -0.4;
  cap.scale.set(1.02, 1.0, 1.02);
  cap.castShadow = true;
  cap.userData.interactPart = 'head';
  hairGroup.add(cap);

  [-1, 1].forEach((side) => {
    const sweep = new THREE.Mesh(
      createCurvedTube(
        [
          [side * 0.015, 0.195, 0.145],
          [side * 0.105, 0.155, 0.165],
          [side * 0.185, 0.05, 0.095],
          [side * 0.195, -0.09, 0.02],
        ],
        0.04,
        10,
      ),
      hairMat,
    );
    sweep.userData.interactPart = 'head';
    hairGroup.add(sweep);
  });

  if (style === 'short') {
    const back = new THREE.Mesh(
      new THREE.SphereGeometry(0.215, 22, 18, 0, Math.PI * 2, Math.PI * 0.25, Math.PI * 0.45),
      hairMat,
    );
    back.position.set(0, 0.01, -0.04);
    back.rotation.x = 0.2;
    hairGroup.add(back);
  } else if (style === 'bob' || style === 'long') {
    const depthY = style === 'long' ? -0.44 : -0.18;
    [-1, 1].forEach((side) => {
      const lock = new THREE.Mesh(
        createCurvedTube(
          [
            [side * 0.18, 0.07, 0.01],
            [side * 0.205, -0.08, -0.02],
            [side * 0.185, depthY, -0.05],
          ],
          0.044,
        ),
        hairMat,
      );
      lock.castShadow = true;
      hairGroup.add(lock);
      hairSprings.push(lock);
    });
    const backCurtain = new THREE.Mesh(
      createCurvedTube(
        [
          [0, 0.11, -0.18],
          [0, -0.1, -0.22],
          [0, depthY - 0.05, -0.2],
        ],
        0.135,
        12,
      ),
      hairMat,
    );
    backCurtain.scale.set(1.25, 1, 0.5);
    hairGroup.add(backCurtain);
    hairSprings.push(backCurtain);
  } else if (style === 'twintails') {
    [-1, 1].forEach((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.205, 0.095, -0.045);
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.01, 8, 16), accentMat);
      tie.rotation.y = Math.PI / 2;
      const tail = new THREE.Mesh(
        createCurvedTube(
          [
            [0, 0, 0],
            [side * 0.08, -0.15, -0.03],
            [side * 0.12, -0.34, -0.06],
            [side * 0.07, -0.49, -0.03],
          ],
          0.042,
        ),
        hairMat,
      );
      tail.castShadow = true;
      pivot.add(tie, tail);
      hairGroup.add(pivot);
      hairSprings.push(pivot);
    });
  } else if (style === 'ponytail') {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.09, -0.21);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.012, 8, 16), accentMat);
    const tail = new THREE.Mesh(
      createCurvedTube(
        [
          [0, 0, 0],
          [0, -0.14, -0.08],
          [0, -0.34, -0.1],
          [0, -0.5, -0.06],
        ],
        0.052,
      ),
      hairMat,
    );
    pivot.add(tie, tail);
    hairGroup.add(pivot);
    hairSprings.push(pivot);
  } else if (style === 'spiky') {
    const spikes = [
      [-0.14, 0.21, 0.04, 0.36],
      [0, 0.24, 0.03, 0],
      [0.14, 0.21, 0.04, -0.36],
      [-0.17, 0.16, -0.08, 0.54],
      [0.17, 0.16, -0.08, -0.54],
    ];
    spikes.forEach(([x, y, z, rz]) => {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 10), hairMat);
      sp.position.set(x, y, z);
      sp.rotation.z = rz;
      sp.rotation.x = -0.32;
      hairGroup.add(sp);
    });
  } else if (style === 'crown') {
    const crest = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.014, 10, 28), accentMat);
    crest.rotation.x = Math.PI / 2 - 0.18;
    crest.position.set(0, 0.15, 0.01);
    const lock = new THREE.Mesh(
      createCurvedTube(
        [
          [0, 0.1, -0.18],
          [0, -0.18, -0.21],
          [0, -0.45, -0.19],
        ],
        0.125,
      ),
      highlightMat,
    );
    lock.scale.set(1.2, 1, 0.48);
    hairGroup.add(crest, lock);
    hairSprings.push(lock);
  }
}

function buildOutfitTopIntoGroup(
  outfitGroup: THREE.Group,
  top: OutfitTop,
  primaryMat: THREE.Material,
  secondaryMat: THREE.Material,
  accentMat: THREE.Material,
) {
  clearGroup(outfitGroup);

  const topPts =
    top === 'hoodie'
      ? [
          new THREE.Vector2(0.145, -0.15),
          new THREE.Vector2(0.155, -0.02),
          new THREE.Vector2(0.165, 0.12),
          new THREE.Vector2(0.135, 0.24),
          new THREE.Vector2(0.082, 0.27),
        ]
      : top === 'robe'
        ? [
            new THREE.Vector2(0.16, -0.16),
            new THREE.Vector2(0.14, -0.02),
            new THREE.Vector2(0.155, 0.12),
            new THREE.Vector2(0.13, 0.24),
            new THREE.Vector2(0.075, 0.27),
          ]
        : [
            new THREE.Vector2(0.132, -0.14),
            new THREE.Vector2(0.118, -0.02),
            new THREE.Vector2(0.152, 0.13),
            new THREE.Vector2(0.126, 0.235),
            new THREE.Vector2(0.068, 0.265),
          ];

  const torsoShell = new THREE.Mesh(new THREE.LatheGeometry(topPts, 28), primaryMat);
  torsoShell.scale.set(1.06, 1.0, 0.78);
  torsoShell.position.y = 0.11;
  torsoShell.castShadow = true;
  torsoShell.receiveShadow = true;
  torsoShell.userData.interactPart = 'torso';
  outfitGroup.add(torsoShell);

  if (top === 'hoodie') {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.032, 12, 24), primaryMat);
    collar.rotation.x = Math.PI / 2 - 0.18;
    collar.position.set(0, 0.36, -0.02);
    const pocket = new THREE.Mesh(createExtrudedRoundedShape(0.14, 0.08, 0.018, 0.02), secondaryMat);
    pocket.position.set(0, 0.03, 0.125);
    outfitGroup.add(collar, pocket);
  } else if (top === 'jacket') {
    [-1, 1].forEach((side) => {
      const lapel = new THREE.Mesh(createExtrudedRoundedShape(0.045, 0.22, 0.016, 0.01), secondaryMat);
      lapel.position.set(side * 0.055, 0.22, 0.115);
      lapel.rotation.z = side * 0.16;
      outfitGroup.add(lapel);
    });
  } else if (top === 'armor') {
    const chestPlate = new THREE.Mesh(createExtrudedRoundedShape(0.19, 0.17, 0.04, 0.025), secondaryMat);
    chestPlate.position.set(0, 0.23, 0.105);
    const emblem = new THREE.Mesh(createExtrudedRoundedShape(0.055, 0.055, 0.02, 0.01), accentMat);
    emblem.position.set(0, 0.24, 0.128);
    emblem.rotation.z = Math.PI / 4;
    outfitGroup.add(chestPlate, emblem);
  } else if (top === 'tunic' || top === 'robe') {
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.016, 10, 26), accentMat);
    trim.rotation.x = Math.PI / 2;
    trim.scale.set(1.06, 0.78, 1);
    trim.position.set(0, -0.02, 0);
    outfitGroup.add(trim);
  }
}

function buildBottomIntoGroup(
  bottomGroup: THREE.Group,
  bottom: OutfitBottom,
  primaryMat: THREE.Material,
  secondaryMat: THREE.Material,
) {
  clearGroup(bottomGroup);

  if (bottom === 'skirt' || bottom === 'robe_hem') {
    const length = bottom === 'robe_hem' ? -0.32 : -0.17;
    const width = bottom === 'robe_hem' ? 0.245 : 0.225;
    const pts = [
      new THREE.Vector2(0.132, 0.06),
      new THREE.Vector2(0.185, -0.08),
      new THREE.Vector2(width, length),
    ];
    const skirt = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), secondaryMat);
    skirt.scale.set(1.05, 1.0, 0.85);
    skirt.position.set(0, -0.02, 0);
    skirt.castShadow = true;
    bottomGroup.add(skirt);
  } else {
    const shortsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.138, 22, 16),
      secondaryMat,
    );
    shortsMesh.scale.set(1.05, 0.74, 0.82);
    shortsMesh.userData.interactPart = 'torso';
    bottomGroup.add(shortsMesh);

    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.016, 10, 24), primaryMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.05, 0.8, 1);
    belt.position.set(0, 0.06, 0);
    bottomGroup.add(belt);
  }
}

function buildAccessoryIntoGroup(
  accessoryGroup: THREE.Group,
  accessory: AccessoryType,
  accentMat: THREE.Material,
  secondaryMat: THREE.Material,
) {
  clearGroup(accessoryGroup);
  if (accessory === 'none') return;

  if (accessory === 'headphones') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.222, 0.016, 10, 28, Math.PI), secondaryMat);
    band.position.set(0, 0.06, 0);
    accessoryGroup.add(band);
    [-1, 1].forEach((side) => {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.036, 18), secondaryMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.22, 0.025, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 8, 20), accentMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(side * 0.24, 0.025, 0);
      accessoryGroup.add(cup, ring);
    });
  } else if (accessory === 'glasses') {
    [-1, 1].forEach((side) => {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.005, 8, 20), accentMat);
      rim.position.set(side * 0.068, 0.018, 0.195);
      accessoryGroup.add(rim);
    });
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 8), accentMat);
    bridge.rotation.z = Math.PI / 2;
    bridge.position.set(0, 0.022, 0.195);
    accessoryGroup.add(bridge);
  } else if (accessory === 'halo') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.011, 10, 32), accentMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 0.31, -0.02);
    accessoryGroup.add(halo);
  } else if (accessory === 'visor') {
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.216, 0.216, 0.065, 24, 1, true, -Math.PI * 0.3, Math.PI * 0.6),
      accentMat,
    );
    visor.position.set(0, 0.02, 0.01);
    accessoryGroup.add(visor);
  } else if (accessory === 'horns') {
    [-1, 1].forEach((side) => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.14, 12), accentMat);
      horn.position.set(side * 0.125, 0.22, 0.04);
      horn.rotation.z = -side * 0.35;
      horn.rotation.x = 0.2;
      accessoryGroup.add(horn);
    });
  } else if (accessory === 'scarf') {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.034, 12, 24), accentMat);
    wrap.rotation.x = Math.PI / 2;
    wrap.position.set(0, -0.17, 0);
    accessoryGroup.add(wrap);
  } else if (accessory === 'cape' || accessory === 'wings') {
    if (accessory === 'cape') {
      const cape = new THREE.Mesh(createExtrudedRoundedShape(0.36, 0.56, 0.018, 0.02), accentMat);
      cape.position.set(0, -0.42, -0.15);
      cape.rotation.x = 0.14;
      accessoryGroup.add(cape);
    } else {
      [-1, 1].forEach((side) => {
        const wing = new THREE.Mesh(createExtrudedRoundedShape(0.28, 0.42, 0.015, 0.04), accentMat);
        wing.position.set(side * 0.24, -0.25, -0.15);
        wing.rotation.y = -side * 0.32;
        wing.rotation.z = side * 0.18;
        accessoryGroup.add(wing);
      });
    }
  }
}

function buildCompactChibiRobotRig(
  config: CharacterCustomization,
  materials: CharacterRig['materials'],
  textures: ProceduralTexturePack,
): CharacterRig {
  const extraMaterials: THREE.Material[] = [];
  const metallicDetail = config.metallicDetail ?? 0.65;
  const eyeGlow = config.eyeGlowIntensity ?? 1.25;

  const darkTitanium = new THREE.MeshPhysicalMaterial({
    color: 0x151b26,
    roughness: THREE.MathUtils.lerp(0.55, 0.22, metallicDetail),
    metalness: THREE.MathUtils.lerp(0.25, 0.88, metallicDetail),
    clearcoat: 0.35,
    bumpMap: textures.panelBumpMap,
    bumpScale: 0.0025,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  materials.darkMetal = darkTitanium;

  const visorBackingMat = new THREE.MeshPhysicalMaterial({
    color: 0x05080f,
    roughness: 0.22,
    metalness: 0.08,
    clearcoat: 0.15,
  });

  const visorOuterGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0c1424,
    roughness: 0.04,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  const eyeCatchlightMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
  });

  const eyeGlowMat = new THREE.MeshBasicMaterial({
    color: config.eyeColor,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  materials.eyeGlow = eyeGlowMat;

  extraMaterials.push(darkTitanium, visorBackingMat, visorOuterGlass, eyeCatchlightMat);

  // Machined ceramic / panel texture detailing + OLED pixel matrix on robot eyes
  materials.primary.roughnessMap = textures.ceramicRoughnessMap;
  materials.primary.bumpMap = textures.panelBumpMap;
  materials.primary.bumpScale = 0.003;
  materials.primary.needsUpdate = true;

  materials.eyeIris.map = textures.visorPixelMap;
  materials.eyeIris.roughness = 0.1;
  materials.eyeIris.needsUpdate = true;
  materials.eyeIris.emissiveIntensity = eyeGlow;
  materials.accent.emissiveIntensity = Math.max(0.95, 0.85 * Math.min(1.5, eyeGlow));

  const root = new THREE.Group();
  root.name = 'NEXA_COMPANION';
  root.userData.archetype = config.archetype;
  root.userData.isRobot = true;

  const headShape: RobotHeadShape = config.headShape || 'rounded_dome';
  const bodyShape: RobotBodyShape = config.bodyShape || 'compact_egg';
  const mouthStyle: RobotMouthStyle = config.mouthStyle || 'smile_arc';
  const antennaStyle: AntennaStyle = config.antennaStyle || 'single_beacon';
  const chestDesign: ChestDesign = config.chestDesign || 'reactor_ring';
  const armStyle: RobotArmStyle = config.armStyle || 'chibi_mittens';
  const legStyle: RobotLegStyle = config.legStyle || 'compact_boots';

  // True compact miniature chibi robot proportions grounded cleanly at y = 0:
  const hipsBaseY = 0.168;
  const hips = new THREE.Group();
  hips.position.set(0, hipsBaseY, 0);
  root.add(hips);

  const bottomGroup = new THREE.Group();
  const pelvis = new THREE.Mesh(
    createSuperellipsoidGeometry(0.118, 0.056, 0.104, 0.72, 0.72, 24, 18),
    materials.secondary,
  );
  pelvis.castShadow = true;
  pelvis.userData.interactPart = 'torso';
  bottomGroup.add(pelvis);

  const waistRing = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.011, 10, 26), darkTitanium);
  waistRing.rotation.x = Math.PI / 2;
  waistRing.scale.set(1.06, 0.88, 1);
  waistRing.position.y = 0.036;
  bottomGroup.add(waistRing);

  if (legStyle === 'hover_thruster') {
    const thrusterCone = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.042, 0.048, 22), darkTitanium);
    thrusterCone.position.y = -0.048;
    const thrusterGlow = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.012, 10, 24), materials.accent);
    thrusterGlow.rotation.x = Math.PI / 2;
    thrusterGlow.position.y = -0.072;
    const hoverDisc = new THREE.Mesh(new THREE.CircleGeometry(0.038, 20), materials.eyeIris);
    hoverDisc.rotation.x = Math.PI / 2;
    hoverDisc.position.y = -0.073;
    bottomGroup.add(thrusterCone, thrusterGlow, hoverDisc);
  }
  hips.add(bottomGroup);

  // Spine & Compact Sculpted Torso
  const spine = new THREE.Group();
  spine.position.set(0, 0.042, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.position.set(0, 0.02, 0);
  spine.add(chest);

  const outfitGroup = new THREE.Group();
  const bodyPowers =
    bodyShape === 'chibi_capsule'
      ? [0.54, 0.54]
      : bodyShape === 'armored_mini'
        ? [0.46, 0.5]
        : bodyShape === 'pill_bot'
          ? [0.88, 0.88]
          : [0.68, 0.72]; // compact_egg

  const chestShell = new THREE.Mesh(
    createSuperellipsoidGeometry(0.148, 0.116, 0.128, bodyPowers[0], bodyPowers[1], 30, 22),
    materials.primary,
  );
  chestShell.position.y = 0.095;
  chestShell.castShadow = true;
  chestShell.receiveShadow = true;
  chestShell.userData.interactPart = 'torso';
  outfitGroup.add(chestShell);

  // Sculpted Collar + Torso Seam Band
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.014, 10, 26), materials.secondary);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.set(0, 0.205, 0);
  outfitGroup.add(collarRing);

  // Rear 3D Backpack Spine Housing + Cooling Vents (for rich Back & Side views)
  const rearPack = new THREE.Mesh(
    createSuperellipsoidGeometry(0.076, 0.072, 0.034, 0.45, 0.45, 20, 16),
    darkTitanium,
  );
  rearPack.position.set(0, 0.105, -0.118);
  rearPack.castShadow = true;
  outfitGroup.add(rearPack);

  const rearLedBar = new THREE.Mesh(
    createExtrudedRoundedShape(0.068, 0.014, 0.012, 0.004),
    materials.accent,
  );
  rearLedBar.position.set(0, 0.128, -0.148);
  outfitGroup.add(rearLedBar);

  [-1, 1].forEach((s) => {
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.016, 14), materials.secondary);
    vent.rotation.x = Math.PI / 2;
    vent.position.set(s * 0.032, 0.078, -0.144);
    outfitGroup.add(vent);
  });

  // Chest Core Designs
  if (chestDesign === 'reactor_ring') {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.022, 24), darkTitanium);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(0, 0.112, 0.12);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.007, 10, 24), materials.accent);
    ring.position.set(0, 0.112, 0.132);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.016, 18), materials.eyeIris);
    core.position.set(0, 0.112, 0.132);
    outfitGroup.add(bezel, ring, core);
  } else if (chestDesign === 'hex_core') {
    const hexHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.05, 0.024, 6), darkTitanium);
    hexHousing.rotation.x = Math.PI / 2;
    hexHousing.position.set(0, 0.112, 0.12);
    const hexRing = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 6), materials.eyeIris);
    hexRing.position.set(0, 0.112, 0.134);
    outfitGroup.add(hexHousing, hexRing);
  } else if (chestDesign === 'heart_led') {
    const heartPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.018, 20), darkTitanium);
    heartPlate.rotation.x = Math.PI / 2;
    heartPlate.position.set(0, 0.112, 0.12);
    const leftLobe = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), materials.accent);
    leftLobe.position.set(-0.01, 0.118, 0.13);
    const rightLobe = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), materials.accent);
    rightLobe.position.set(0.01, 0.118, 0.13);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.026, 12), materials.accent);
    tip.rotation.z = Math.PI;
    tip.scale.set(1, 1, 0.55);
    tip.position.set(0, 0.105, 0.13);
    outfitGroup.add(heartPlate, leftLobe, rightLobe, tip);
  } else if (chestDesign === 'badge_strip') {
    const strip = new THREE.Mesh(createExtrudedRoundedShape(0.072, 0.016, 0.014, 0.004), darkTitanium);
    strip.position.set(0.038, 0.148, 0.122);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.007, 10, 8), materials.accent);
    dot.position.set(-0.056, 0.115, 0.126);
    outfitGroup.add(strip, dot);
  } else {
    // minimal center seam line (Ref 1)
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.16, 0.01), darkTitanium);
    seam.position.set(0, 0.105, 0.124);
    outfitGroup.add(seam);
  }

  if (bodyShape === 'armored_mini') {
    [-1, 1].forEach((side) => {
      const pauldron = new THREE.Mesh(
        createSuperellipsoidGeometry(0.048, 0.036, 0.052, 0.55, 0.55, 16, 12),
        materials.secondary,
      );
      pauldron.position.set(side * 0.155, 0.175, 0);
      pauldron.rotation.z = -side * 0.25;
      outfitGroup.add(pauldron);
    });
  }

  chest.add(outfitGroup);

  // Compact Neck Gimbal
  const neck = new THREE.Group();
  neck.position.set(0, 0.206, 0);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 0.048, 18), darkTitanium);
  neckMesh.position.y = 0.016;
  neck.add(neckMesh);

  // Large Chibi 3D Helmet (~45% of robot height)
  const head = new THREE.Group();
  head.position.set(0, 0.228, 0);
  neck.add(head);

  const headPowers =
    headShape === 'monitor_tv'
      ? [0.42, 0.44]
      : headShape === 'capsule_pod'
        ? [0.84, 0.84]
        : headShape === 'aero_visor'
          ? [0.56, 0.68]
          : [0.62, 0.62]; // rounded_dome

  const headSize =
    headShape === 'monitor_tv'
      ? [0.275, 0.212, 0.195]
      : headShape === 'capsule_pod'
        ? [0.262, 0.218, 0.205]
        : headShape === 'aero_visor'
          ? [0.265, 0.208, 0.216]
          : [0.268, 0.216, 0.204];

  const helmetMesh = new THREE.Mesh(
    createSuperellipsoidGeometry(headSize[0], headSize[1], headSize[2], headPowers[0], headPowers[1], 48, 36),
    materials.primary,
  );
  helmetMesh.castShadow = true;
  helmetMesh.receiveShadow = true;
  helmetMesh.userData.interactPart = 'head';
  head.add(helmetMesh);

  // Helmet Equator Mechanical Seam + Rear Sensor Array
  const seamBand = new THREE.Mesh(
    new THREE.TorusGeometry(headSize[0] * 0.96, 0.007, 8, 42),
    darkTitanium,
  );
  seamBand.rotation.x = Math.PI / 2;
  seamBand.scale.set(1.0, headSize[2] / headSize[0], 1);
  head.add(seamBand);

  const rearSensorPlate = new THREE.Mesh(
    createSuperellipsoidGeometry(0.11, 0.055, 0.025, 0.45, 0.45, 18, 12),
    darkTitanium,
  );
  rearSensorPlate.position.set(0, 0.015, -headSize[2] * 0.94);
  head.add(rearSensorPlate);

  const rearStatusArc = new THREE.Mesh(
    createExtrudedRoundedShape(0.11, 0.013, 0.01, 0.004),
    materials.accent,
  );
  rearStatusArc.position.set(0, 0.015, -headSize[2] * 1.03);
  head.add(rearStatusArc);

  // Curved Dark Titanium Inner Bezel + Recessed Obsidian OLED Backing + Outer Translucent Visor Glass Shell
  const bezelRx = headSize[0] * 0.84;
  const bezelRy = headSize[1] * 0.8;
  const bezelRz = headSize[2] * 0.82;
  const bezelMesh = new THREE.Mesh(
    createSuperellipsoidGeometry(
      bezelRx,
      bezelRy,
      bezelRz,
      headPowers[0],
      headPowers[1],
      48,
      36,
    ),
    darkTitanium,
  );
  bezelMesh.position.set(0, -0.004, headSize[2] * 0.255);
  head.add(bezelMesh);

  const visorRx = headSize[0] * 0.78;
  const visorRy = headSize[1] * 0.73;
  const visorRz = headSize[2] * 0.825;
  const visorFace = new THREE.Mesh(
    createSuperellipsoidGeometry(
      visorRx,
      visorRy,
      visorRz,
      headPowers[0],
      headPowers[1],
      48,
      36,
    ),
    visorBackingMat,
  );
  visorFace.position.set(0, -0.004, headSize[2] * 0.276);
  visorFace.userData.interactPart = 'head';
  head.add(visorFace);

  // Translucent curved glass shell seated cleanly ahead of OLED eyes & mouth (zero Z-fighting)
  const visorOuterShell = new THREE.Mesh(
    createSuperellipsoidGeometry(
      visorRx * 1.015,
      visorRy * 1.015,
      visorRz * 1.025,
      headPowers[0],
      headPowers[1],
      48,
      36,
    ),
    visorOuterGlass,
  );
  visorOuterShell.position.set(0, -0.004, headSize[2] * 0.292);
  visorOuterShell.renderOrder = 2;
  visorOuterShell.userData.interactPart = 'head';
  head.add(visorOuterShell);

  // Exact curved superellipsoid surface Z solver so OLED eyes & mouth sit between the backing & outer glass
  const visorSurfaceZAt = (x: number, y: number) => {
    const ny = Math.min(0.94, Math.abs(y - visorFace.position.y) / visorRy);
    const nx = Math.min(0.94, Math.abs(x) / visorRx);
    const sinV = Math.pow(ny, 1 / headPowers[0]);
    const cosV = Math.sqrt(Math.max(0.02, 1 - sinV * sinV));
    const cv = Math.pow(cosV, headPowers[0]);
    const sinU = Math.min(0.94, Math.pow(nx / Math.max(0.15, cv), 1 / headPowers[1]));
    const cosU = Math.sqrt(Math.max(0.02, 1 - sinU * sinU));
    return visorFace.position.z + visorRz * cv * Math.pow(cosU, headPowers[1]);
  };
  const visorFrontZ = visorOuterShell.position.z + visorRz * 1.025;

  // Side Robotic Ear Pods + Cyan LED Rings
  [-1, 1].forEach((side) => {
    const podGroup = new THREE.Group();
    podGroup.position.set(side * (headSize[0] * 0.98), 0.005, -0.01);

    const podBase = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.042, 24), materials.secondary);
    podBase.rotation.z = Math.PI / 2;
    podBase.castShadow = true;

    const podCap = new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 16), darkTitanium);
    podCap.scale.set(0.42, 1, 1);
    podCap.position.x = side * 0.015;

    const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.0085, 10, 26), materials.accent);
    ledRing.rotation.y = Math.PI / 2;
    ledRing.position.x = side * 0.025;

    podGroup.add(podBase, podCap, ledRing);
    podGroup.userData.interactPart = 'head';
    head.add(podGroup);
  });

  // Top Antenna & Spring Hair Group
  const hairGroup = new THREE.Group();
  head.add(hairGroup);
  const hairSprings: THREE.Object3D[] = [];

  if (antennaStyle === 'single_beacon') {
    const antPivot = new THREE.Group();
    antPivot.position.set(-0.045, headSize[1] * 0.96, -0.02);
    const stem = new THREE.Mesh(
      createCurvedTube(
        [
          [0, 0, 0],
          [-0.012, 0.055, -0.008],
          [-0.025, 0.105, -0.016],
        ],
        0.01,
        10,
      ),
      darkTitanium,
    );
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.016, 14), materials.secondary);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 14), materials.accent);
    beacon.position.set(-0.025, 0.108, -0.016);
    antPivot.add(collar, stem, beacon);
    hairGroup.add(antPivot);
    hairSprings.push(antPivot);
  } else if (antennaStyle === 'dual_ears') {
    [-1, 1].forEach((side) => {
      const antPivot = new THREE.Group();
      antPivot.position.set(side * (headSize[0] * 0.94), 0.08, -0.01);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.01, 0.125, 12), darkTitanium);
      rod.position.y = 0.06;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 10), materials.accent);
      tip.position.y = 0.125;
      antPivot.add(rod, tip);
      hairGroup.add(antPivot);
      hairSprings.push(antPivot);
    });
  } else if (antennaStyle === 'halo_fin') {
    const fin = new THREE.Mesh(createExtrudedRoundedShape(0.026, 0.11, 0.085, 0.01), materials.secondary);
    fin.position.set(0, headSize[1] * 1.05, -0.03);
    fin.rotation.x = -0.25;
    const finStrip = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.08, 0.012), materials.accent);
    finStrip.position.set(0, headSize[1] * 1.05, -0.07);
    finStrip.rotation.x = -0.25;
    hairGroup.add(fin, finStrip);
    hairSprings.push(fin);
  } else if (antennaStyle === 'rabbit_ears') {
    [-1, 1].forEach((side) => {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.125, headSize[1] * 0.88, -0.01);
      earPivot.rotation.z = -side * 0.22;
      const outer = new THREE.Mesh(
        createSuperellipsoidGeometry(0.042, 0.095, 0.026, 0.65, 0.65, 16, 12),
        materials.primary,
      );
      outer.position.y = 0.075;
      const inner = new THREE.Mesh(
        createSuperellipsoidGeometry(0.022, 0.065, 0.012, 0.65, 0.65, 12, 10),
        materials.accent,
      );
      inner.position.set(0, 0.072, 0.018);
      earPivot.add(outer, inner);
      hairGroup.add(earPivot);
      hairSprings.push(earPivot);
    });
  }

  // Glowing OLED LED Eyes with crisp catchlights seated inside the curved visor glass
  const makeRobotEye = (side: number) => {
    const eyeX = side * 0.072;
    const eyeY = 0.014;
    const eyeZ = visorSurfaceZAt(eyeX, eyeY) + 0.004;

    const group = new THREE.Group();
    group.position.set(eyeX, eyeY, eyeZ);
    group.rotation.y = side * 0.14;

    const isRound = config.eyeShape === 'round';
    const isTall = config.eyeShape === 'large_anime';
    const eyeGeo = isRound
      ? new THREE.SphereGeometry(0.03, 20, 16)
      : isTall
        ? new THREE.CapsuleGeometry(0.024, 0.042, 8, 16)
        : new THREE.CapsuleGeometry(0.025, 0.028, 8, 16);

    const iris = new THREE.Mesh(eyeGeo, materials.eyeIris);
    iris.scale.set(1.02, 1.0, 0.28);

    const catchlight = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 10, 8), eyeCatchlightMat);
    catchlight.position.set(-0.009, 0.014, 0.0075);
    catchlight.scale.set(1, 1, 0.4);
    iris.add(catchlight);

    const glow = new THREE.Mesh(eyeGeo, eyeGlowMat);
    glow.scale.set(1.36, 1.32, 0.18);
    glow.position.z = -0.003;

    const eyelid = new THREE.Mesh(
      new THREE.BoxGeometry(0.062, 0.01, 0.014),
      visorBackingMat,
    );
    eyelid.position.set(0, 0.038, 0.006);
    eyelid.visible = false;

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.006, 0.006), materials.accent);
    brow.position.set(0, 0.056, 0.006);
    brow.visible = false;

    group.add(glow, iris, eyelid, brow);
    head.add(group);
    return { group, iris, eyelid, brow, glow };
  };

  const leftEye = makeRobotEye(-1);
  const rightEye = makeRobotEye(1);

  // Expressive OLED Mouth cleanly seated on the front of the curved visor
  const mouthY = -0.048;
  const mouth = new THREE.Group();
  mouth.position.set(0, mouthY, visorSurfaceZAt(0, mouthY) + 0.007);
  head.add(mouth);

  let mouthGeo: THREE.BufferGeometry;
  let mouthRotZ = 0;
  if (mouthStyle === 'led_bar') {
    mouthGeo = new THREE.CapsuleGeometry(0.0065, 0.068, 4, 10);
    mouthRotZ = Math.PI / 2;
  } else if (mouthStyle === 'dot_cute') {
    mouthGeo = new THREE.SphereGeometry(0.015, 14, 10);
  } else if (mouthStyle === 'waveform') {
    mouthGeo = new THREE.BoxGeometry(0.052, 0.013, 0.008);
  } else {
    mouthGeo = new THREE.TorusGeometry(0.024, 0.0062, 10, 22, Math.PI * 0.85);
    mouthRotZ = Math.PI + Math.PI * 0.075;
  }

  const mouthMesh = new THREE.Mesh(mouthGeo, materials.eyeIris);
  mouthMesh.rotation.z = mouthRotZ;
  mouthMesh.scale.z = 0.45;
  mouthMesh.visible = mouthStyle !== 'none';
  mouth.add(mouthMesh);

  // Optional Headset Mic Boom / Wings / Cape Accessory
  const accessoryGroup = new THREE.Group();
  head.add(accessoryGroup);

  if (config.accessory === 'headphones') {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(headSize[0] * 0.97, 0.015, 10, 34, Math.PI),
      darkTitanium,
    );
    band.position.set(0, 0.035, -0.01);
    const micCurve = new THREE.Mesh(
      createCurvedTube(
        [
          [headSize[0] * 0.96, -0.02, 0.02],
          [headSize[0] * 0.88, -0.075, 0.11],
          [0.125, -0.082, visorFrontZ * 0.82],
        ],
        0.007,
        10,
      ),
      darkTitanium,
    );
    const micTip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), darkTitanium);
    micTip.position.set(0.125, -0.082, visorFrontZ * 0.82);
    accessoryGroup.add(band, micCurve, micTip);
  } else if (config.accessory === 'halo') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.011, 10, 32), materials.accent);
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, headSize[1] * 1.32, -0.01);
    accessoryGroup.add(halo);
  } else if (config.accessory === 'wings') {
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(
        createExtrudedRoundedShape(0.18, 0.24, 0.012, 0.03),
        materials.accent,
      );
      wing.position.set(side * 0.18, -0.25, -0.15);
      wing.rotation.y = -side * 0.35;
      wing.rotation.z = side * 0.18;
      accessoryGroup.add(wing);
    });
  } else if (config.accessory === 'cape') {
    const cape = new THREE.Mesh(
      createExtrudedRoundedShape(0.26, 0.3, 0.014, 0.02),
      materials.secondary,
    );
    cape.position.set(0, -0.32, -0.14);
    cape.rotation.x = 0.16;
    accessoryGroup.add(cape);
  } else if (config.accessory === 'scarf') {
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.025, 12, 24), materials.accent);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, -0.21, 0);
    accessoryGroup.add(scarf);
  }

  // Compact Chibi Arms (short, adorable, properly scaled)
  const makeRobotArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.162, 0.15, 0);
    chest.add(shoulder);

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.034, 16, 14), darkTitanium);
    shoulder.add(shoulderJoint);
    const shoulderRing = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.007, 8, 18), materials.secondary);
    shoulderRing.rotation.y = Math.PI / 2;
    shoulder.add(shoulderRing);

    const upperArmPts = [
      new THREE.Vector2(0.028, -0.088),
      new THREE.Vector2(0.035, -0.044),
      new THREE.Vector2(0.034, 0.0),
    ];
    const upperArm = new THREE.Mesh(new THREE.LatheGeometry(upperArmPts, 18), materials.primary);
    upperArm.castShadow = true;
    upperArm.userData.interactPart = 'arm';
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.09, 0);
    shoulder.add(elbow);

    const wrist = new THREE.Group();

    if (armStyle === 'paddle_fins') {
      const paddle = new THREE.Mesh(
        createSuperellipsoidGeometry(0.032, 0.072, 0.042, 0.65, 0.65, 16, 14),
        materials.primary,
      );
      paddle.position.set(side * 0.005, -0.048, 0);
      paddle.castShadow = true;
      paddle.userData.interactPart = 'hand';
      const ledStrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, 0.048, 4, 8), materials.accent);
      ledStrip.position.set(side * 0.033, -0.048, 0.01);
      wrist.position.set(0, -0.078, 0);
      elbow.add(paddle, ledStrip, wrist);
      return { shoulder, elbow, wrist };
    }

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 12), darkTitanium);
    elbow.add(elbowJoint);

    const forearmPts = [
      new THREE.Vector2(0.024, -0.078),
      new THREE.Vector2(0.032, -0.038),
      new THREE.Vector2(0.027, 0.0),
    ];
    const forearm = new THREE.Mesh(new THREE.LatheGeometry(forearmPts, 18), materials.primary);
    forearm.castShadow = true;
    forearm.userData.interactPart = 'hand';
    elbow.add(forearm);

    wrist.position.set(0, -0.078, 0);
    elbow.add(wrist);

    const wristCuff = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 8, 16), materials.secondary);
    wristCuff.rotation.x = Math.PI / 2;
    wrist.add(wristCuff);

    if (armStyle === 'articulated_hands') {
      const palm = new THREE.Mesh(createExtrudedRoundedShape(0.042, 0.04, 0.026, 0.012), darkTitanium);
      palm.position.y = -0.02;
      palm.userData.interactPart = 'hand';
      wrist.add(palm);
      [-1, 0, 1].forEach((fi) => {
        const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, 0.018, 4, 8), materials.secondary);
        finger.position.set(fi * 0.012, -0.042, 0.005);
        wrist.add(finger);
      });
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0055, 0.014, 4, 8), materials.secondary);
      thumb.position.set(-side * 0.022, -0.02, 0.014);
      thumb.rotation.z = side * 0.65;
      wrist.add(thumb);
    } else {
      const mitten = new THREE.Mesh(
        createSuperellipsoidGeometry(0.028, 0.032, 0.024, 0.72, 0.72, 16, 12),
        materials.primary,
      );
      mitten.position.y = -0.024;
      mitten.userData.interactPart = 'hand';
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.014, 6, 10), materials.primary);
      thumb.position.set(-side * 0.022, -0.016, 0.014);
      thumb.rotation.z = side * 0.7;
      wrist.add(mitten, thumb);
    }

    return { shoulder, elbow, wrist };
  };

  const leftArm = makeRobotArm(-1);
  const rightArm = makeRobotArm(1);

  // Compact Chubby Legs & Articulated Ankle Boots (~19% of total height, flush at y = 0)
  const makeRobotLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.068, -0.015, 0);
    hips.add(hip);

    if (legStyle === 'hover_thruster') {
      const fin = new THREE.Mesh(
        createSuperellipsoidGeometry(0.026, 0.048, 0.04, 0.65, 0.65, 14, 10),
        materials.secondary,
      );
      fin.position.set(side * 0.022, -0.025, -0.01);
      fin.rotation.z = side * 0.32;
      hip.add(fin);
      const knee = new THREE.Group();
      const ankle = new THREE.Group();
      knee.add(ankle);
      hip.add(knee);
      return { hip, knee, ankle };
    }

    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 14), darkTitanium);
    hip.add(hipJoint);

    const thighPts = [
      new THREE.Vector2(0.036, -0.056),
      new THREE.Vector2(0.042, -0.026),
      new THREE.Vector2(0.038, 0.0),
    ];
    const thigh = new THREE.Mesh(new THREE.LatheGeometry(thighPts, 18), materials.primary);
    thigh.castShadow = true;
    thigh.userData.interactPart = 'leg';
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.056, 0);
    hip.add(knee);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.029, 14, 12), materials.secondary);
    knee.add(kneeJoint);

    const shinPts = [
      new THREE.Vector2(0.04, -0.052),
      new THREE.Vector2(0.044, -0.024),
      new THREE.Vector2(0.036, 0.0),
    ];
    const shin = new THREE.Mesh(new THREE.LatheGeometry(shinPts, 18), materials.primary);
    shin.castShadow = true;
    knee.add(shin);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.052, 0);
    knee.add(ankle);

    if (legStyle === 'stubby_paws') {
      const paw = new THREE.Mesh(
        createSuperellipsoidGeometry(0.048, 0.026, 0.064, 0.72, 0.72, 18, 14),
        materials.primary,
      );
      paw.position.set(0, -0.02, 0.014);
      paw.castShadow = true;
      ankle.add(paw);
      [-1, 0, 1].forEach((ti) => {
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), materials.secondary);
        toe.position.set(ti * 0.02, -0.028, 0.068);
        ankle.add(toe);
      });
    } else {
      const boot = new THREE.Mesh(
        createSuperellipsoidGeometry(0.052, 0.026, 0.07, 0.56, 0.56, 20, 14),
        materials.secondary,
      );
      boot.position.set(0, -0.02, 0.015);
      boot.castShadow = true;
      ankle.add(boot);

      const sole = new THREE.Mesh(
        createSuperellipsoidGeometry(0.055, 0.012, 0.074, 0.48, 0.48, 18, 12),
        darkTitanium,
      );
      sole.position.set(0, -0.038, 0.015);
      ankle.add(sole);
    }

    return { hip, knee, ankle };
  };

  const leftLeg = makeRobotLeg(-1);
  const rightLeg = makeRobotLeg(1);

  const rig: CharacterRig = {
    isRobot: true,
    hipsBaseY,
    buildSignature: getRigBuildSignature(config),
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftEye,
    rightEye,
    mouth,
    mouthMesh,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftWrist: leftArm.wrist,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightWrist: rightArm.wrist,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    hairGroup,
    hairSprings,
    accessoryGroup,
    outfitGroup,
    bottomGroup,
    baseEyeGlowIntensity: eyeGlow,
    materials,
    dispose: () => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      Object.values(materials).forEach((m) => m?.dispose());
      extraMaterials.forEach((m) => m.dispose());
    },
  };

  applyCustomizationToRig(rig, config);
  return rig;
}

export function buildCharacterRig(
  config: CharacterCustomization,
  textures: ProceduralTexturePack,
): CharacterRig {
  const isMetallic = config.surfaceFinish === 'metallic';
  const isCeramic = config.surfaceFinish === 'ceramic';
  const roughness = isMetallic
    ? 0.28
    : isCeramic
      ? 0.2
      : config.surfaceFinish === 'satin'
        ? 0.42
        : 0.72;
  const metalness = isMetallic ? 0.78 : isCeramic ? 0.14 : 0.05;

  const materials: CharacterRig['materials'] = {
    skin: new THREE.MeshStandardMaterial({
      color: config.skinColor,
      roughness: 0.62,
      metalness: 0.02,
    }),
    hair: new THREE.MeshStandardMaterial({
      color: config.hairColor,
      roughness: 0.52,
      metalness: 0.06,
      bumpMap: textures.weaveBumpMap,
      bumpScale: 0.004,
    }),
    hairHighlight: new THREE.MeshStandardMaterial({
      color: config.hairHighlightColor,
      roughness: 0.48,
      metalness: 0.08,
    }),
    eyeIris: new THREE.MeshStandardMaterial({
      color: config.eyeColor,
      map: textures.irisMap,
      roughness: 0.15,
      emissive: config.eyeColor,
      emissiveIntensity: 0.18,
    }),
    primary: new THREE.MeshPhysicalMaterial({
      color: config.primaryColor,
      roughness,
      metalness,
      bumpMap: textures.weaveBumpMap,
      bumpScale: 0.005,
      clearcoat: isCeramic ? 0.62 : 0.12,
      clearcoatRoughness: isCeramic ? 0.14 : 0.35,
    }),
    secondary: new THREE.MeshStandardMaterial({
      color: config.secondaryColor,
      roughness: Math.min(0.85, roughness + 0.08),
      metalness: metalness * 0.85,
      bumpMap: textures.weaveBumpMap,
      bumpScale: 0.006,
    }),
    accent: new THREE.MeshStandardMaterial({
      color: config.accentColor,
      roughness: 0.28,
      metalness: 0.22,
      emissive: config.accentColor,
      emissiveIntensity: 0.24,
    }),
    footwear: new THREE.MeshStandardMaterial({
      color: config.footwearColor,
      roughness: 0.48,
      metalness: 0.12,
    }),
    blush: new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  };

  const isRobot = config.archetype === 'robot_companion' || config.eyeShape === 'visor';
  if (isRobot) {
    return buildCompactChibiRobotRig(config, materials, textures);
  }

  // Stylized Human / Anime / Creature Rig
  const root = new THREE.Group();
  root.name = 'NEXA_COMPANION';
  root.userData.archetype = config.archetype;
  root.userData.isRobot = false;

  const hipsBaseY = 0.78;
  const hips = new THREE.Group();
  hips.position.set(0, hipsBaseY, 0);
  root.add(hips);

  const bottomGroup = new THREE.Group();
  hips.add(bottomGroup);
  buildBottomIntoGroup(bottomGroup, config.outfitBottom, materials.primary, materials.secondary);

  const spine = new THREE.Group();
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.position.set(0, 0.04, 0);
  spine.add(chest);

  const outfitGroup = new THREE.Group();
  chest.add(outfitGroup);
  buildOutfitTopIntoGroup(
    outfitGroup,
    config.outfitTop,
    materials.primary,
    materials.secondary,
    materials.accent,
  );

  const neck = new THREE.Group();
  neck.position.set(0, 0.36, 0);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.052, 0.08, 14),
    materials.skin,
  );
  neckMesh.position.y = 0.025;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, 0.195, 0);
  neck.add(head);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.202, 28, 24), materials.skin);
  headMesh.scale.set(0.98, 1.04, 0.95);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.userData.interactPart = 'head';
  head.add(headMesh);

  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), materials.skin);
    ear.scale.set(0.5, 1.0, 0.7);
    ear.position.set(side * 0.194, -0.01, -0.01);
    head.add(ear);
  });

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), materials.skin);
  nose.scale.set(0.8, 0.9, 1.1);
  nose.position.set(0, -0.022, 0.194);
  head.add(nose);

  const isAnimeEyes = config.eyeShape === 'large_anime';
  const makeEye = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * 0.066, 0.014, 0.172);
    group.rotation.y = side * 0.11;

    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(isAnimeEyes ? 0.041 : 0.035, 20, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xfefefe, roughness: 0.12, clearcoat: 0.85 }),
    );
    sclera.scale.set(0.95, isAnimeEyes ? 1.12 : 0.92, 0.34);

    const iris = new THREE.Mesh(
      new THREE.SphereGeometry(isAnimeEyes ? 0.031 : 0.025, 20, 16),
      materials.eyeIris,
    );
    iris.rotation.y = -Math.PI / 2;
    iris.position.z = 0.008;
    iris.scale.set(0.34, isAnimeEyes ? 1.05 : 0.92, 0.94);

    const upperLash = new THREE.Mesh(
      new THREE.TorusGeometry(isAnimeEyes ? 0.038 : 0.032, 0.0038, 8, 18, Math.PI * 0.82),
      materials.hair,
    );
    upperLash.position.set(0, 0.004, 0.013);
    upperLash.rotation.z = Math.PI * 0.09;

    const eyelid = new THREE.Mesh(
      new THREE.SphereGeometry(isAnimeEyes ? 0.044 : 0.038, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      materials.skin,
    );
    eyelid.position.set(0, 0.02, 0.006);
    eyelid.scale.set(1.04, 0.05, 0.42);

    const brow = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0048, 0.034, 4, 8),
      materials.hair,
    );
    brow.rotation.z = Math.PI / 2;
    brow.position.set(0, isAnimeEyes ? 0.054 : 0.046, 0.015);

    group.add(sclera, iris, upperLash, eyelid, brow);
    head.add(group);
    return { group, iris, eyelid, brow };
  };

  const leftEye = makeEye(-1);
  const rightEye = makeEye(1);

  const blushLeft = new THREE.Mesh(new THREE.CircleGeometry(0.024, 14), materials.blush);
  blushLeft.position.set(-0.096, -0.032, 0.166);
  blushLeft.rotation.y = -0.38;
  const blushRight = new THREE.Mesh(new THREE.CircleGeometry(0.024, 14), materials.blush);
  blushRight.position.set(0.096, -0.032, 0.166);
  blushRight.rotation.y = 0.38;
  head.add(blushLeft, blushRight);

  const mouth = new THREE.Group();
  mouth.position.set(0, -0.058, 0.178);
  head.add(mouth);

  const mouthMesh = new THREE.Mesh(
    new THREE.TorusGeometry(0.018, 0.0052, 8, 18, Math.PI * 0.85),
    new THREE.MeshBasicMaterial({ color: 0xb94a5e }),
  );
  mouthMesh.rotation.z = Math.PI + Math.PI * 0.075;
  mouth.add(mouthMesh);

  const hairGroup = new THREE.Group();
  head.add(hairGroup);
  const hairSprings: THREE.Object3D[] = [];
  buildHairIntoGroup(
    hairGroup,
    hairSprings,
    config.hairStyle,
    materials.hair,
    materials.hairHighlight,
    materials.accent,
  );

  const accessoryGroup = new THREE.Group();
  head.add(accessoryGroup);
  buildAccessoryIntoGroup(accessoryGroup, config.accessory, materials.accent, materials.secondary);

  const makeArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.185, 0.305, 0);
    chest.add(shoulder);

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 14), materials.primary);
    shoulder.add(shoulderJoint);

    const upperArmPts = [
      new THREE.Vector2(0.034, -0.205),
      new THREE.Vector2(0.042, -0.105),
      new THREE.Vector2(0.044, 0.0),
    ];
    const upperArm = new THREE.Mesh(new THREE.LatheGeometry(upperArmPts, 18), materials.primary);
    upperArm.castShadow = true;
    upperArm.userData.interactPart = 'arm';
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.205, 0);
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), materials.skin);
    elbow.add(elbowJoint);

    const forearmPts = [
      new THREE.Vector2(0.024, -0.195),
      new THREE.Vector2(0.031, -0.08),
      new THREE.Vector2(0.032, 0.0),
    ];
    const forearm = new THREE.Mesh(new THREE.LatheGeometry(forearmPts, 18), materials.skin);
    forearm.castShadow = true;
    forearm.userData.interactPart = 'hand';
    elbow.add(forearm);

    const wrist = new THREE.Group();
    wrist.position.set(0, -0.195, 0);
    elbow.add(wrist);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), materials.skin);
    hand.position.y = -0.014;
    hand.scale.set(0.88, 1.12, 0.74);
    hand.userData.interactPart = 'hand';
    wrist.add(hand);

    return { shoulder, elbow, wrist };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const makeLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.084, -0.04, 0);
    hips.add(hip);

    const legMat = config.outfitBottom === 'skirt' ? materials.skin : materials.secondary;
    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.054, 16, 14), legMat);
    hip.add(hipJoint);

    const thighPts = [
      new THREE.Vector2(0.042, -0.33),
      new THREE.Vector2(0.052, -0.15),
      new THREE.Vector2(0.054, 0.0),
    ];
    const thigh = new THREE.Mesh(new THREE.LatheGeometry(thighPts, 18), legMat);
    thigh.castShadow = true;
    thigh.userData.interactPart = 'leg';
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.33, 0);
    hip.add(knee);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.041, 14, 12), legMat);
    knee.add(kneeJoint);

    const shinPts = [
      new THREE.Vector2(0.031, -0.315),
      new THREE.Vector2(0.042, -0.12),
      new THREE.Vector2(0.04, 0.0),
    ];
    const shin = new THREE.Mesh(new THREE.LatheGeometry(shinPts, 18), legMat);
    shin.castShadow = true;
    knee.add(shin);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.315, 0);
    knee.add(ankle);

    const shoe = new THREE.Mesh(createExtrudedRoundedShape(0.086, 0.054, 0.145, 0.024), materials.footwear);
    shoe.position.set(0, -0.02, 0.032);
    shoe.castShadow = true;
    ankle.add(shoe);

    return { hip, knee, ankle };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const rig: CharacterRig = {
    isRobot: false,
    hipsBaseY,
    buildSignature: getRigBuildSignature(config),
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftEye,
    rightEye,
    mouth,
    mouthMesh,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftWrist: leftArm.wrist,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightWrist: rightArm.wrist,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    hairGroup,
    hairSprings,
    accessoryGroup,
    outfitGroup,
    bottomGroup,
    baseEyeGlowIntensity: config.eyeGlowIntensity ?? 0.35,
    materials,
    dispose: () => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      Object.values(materials).forEach((m) => m?.dispose());
    },
  };

  applyCustomizationToRig(rig, config);
  return rig;
}

export function applyCustomizationToRig(rig: CharacterRig, config: CharacterCustomization) {
  const isAthletic = config.bodyType === 'athletic';
  const isPetite = config.bodyType === 'petite';
  const isChibi = config.bodyType === 'chibi';

  const widthMul = isAthletic ? 1.07 : isPetite ? 0.93 : isChibi ? 1.04 : 1.0;
  const hScale = config.heightScale * (rig.isRobot ? 1.0 : isChibi ? 0.88 : 1.0);
  rig.root.scale.set(hScale * widthMul, hScale, hScale * widthMul);

  const headMul = config.headScale * (rig.isRobot ? 1.0 : isChibi ? 1.18 : 1.0);
  rig.head.scale.setScalar(headMul);

  rig.materials.skin.color.set(config.skinColor);
  rig.materials.hair.color.set(config.hairColor);
  rig.materials.hairHighlight.color.set(config.hairHighlightColor);
  rig.materials.eyeIris.color.set(config.eyeColor);
  rig.materials.eyeIris.emissive.set(config.eyeColor);
  rig.materials.primary.color.set(config.primaryColor);
  rig.materials.secondary.color.set(config.secondaryColor);
  rig.materials.accent.color.set(config.accentColor);
  rig.materials.accent.emissive.set(config.accentColor);
  rig.materials.footwear.color.set(config.footwearColor);

  const isMetallic = config.surfaceFinish === 'metallic';
  const isCeramic = config.surfaceFinish === 'ceramic';
  const isSatin = config.surfaceFinish === 'satin';
  const metallicDetail = config.metallicDetail ?? 0.65;
  const eyeGlow = config.eyeGlowIntensity ?? (rig.isRobot ? 1.25 : 0.25);
  rig.baseEyeGlowIntensity = eyeGlow;

  rig.materials.primary.roughness = isMetallic ? 0.26 : isCeramic ? 0.18 : isSatin ? 0.42 : 0.7;
  rig.materials.primary.metalness = isMetallic ? 0.78 : isCeramic ? 0.14 : 0.05;
  rig.materials.primary.clearcoat = isCeramic ? 0.64 : isMetallic ? 0.22 : 0.1;

  if (rig.materials.darkMetal) {
    rig.materials.darkMetal.roughness = THREE.MathUtils.lerp(0.55, 0.22, metallicDetail);
    rig.materials.darkMetal.metalness = THREE.MathUtils.lerp(0.25, 0.88, metallicDetail);
  }

  if (rig.materials.eyeGlow) {
    rig.materials.eyeGlow.color.set(config.eyeColor);
  }

  if (rig.isRobot) {
    rig.materials.eyeIris.emissiveIntensity = eyeGlow;
    rig.materials.accent.emissiveIntensity = Math.max(0.95, 0.8 * Math.min(1.5, eyeGlow));
    return;
  }

  if (rig.hairGroup.userData.hairStyle !== config.hairStyle) {
    rig.hairGroup.userData.hairStyle = config.hairStyle;
    buildHairIntoGroup(
      rig.hairGroup,
      rig.hairSprings,
      config.hairStyle,
      rig.materials.hair,
      rig.materials.hairHighlight,
      rig.materials.accent,
    );
  }

  if (rig.accessoryGroup.userData.accessory !== config.accessory) {
    rig.accessoryGroup.userData.accessory = config.accessory;
    buildAccessoryIntoGroup(
      rig.accessoryGroup,
      config.accessory,
      rig.materials.accent,
      rig.materials.secondary,
    );
  }

  if (rig.outfitGroup.userData.outfitTop !== config.outfitTop) {
    rig.outfitGroup.userData.outfitTop = config.outfitTop;
    buildOutfitTopIntoGroup(
      rig.outfitGroup,
      config.outfitTop,
      rig.materials.primary,
      rig.materials.secondary,
      rig.materials.accent,
    );
  }

  if (rig.bottomGroup.userData.outfitBottom !== config.outfitBottom) {
    rig.bottomGroup.userData.outfitBottom = config.outfitBottom;
    buildBottomIntoGroup(
      rig.bottomGroup,
      config.outfitBottom,
      rig.materials.primary,
      rig.materials.secondary,
    );
  }
}
