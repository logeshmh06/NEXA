import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { isGLBBinaryBuffer } from '../core/imageValidation';
import {
  BeforeAfterMeshReport,
  createDefaultFinishingOptions,
  FinishingOptions,
  MeshStatsSummary,
  pruneDegenerateTriangles,
  quantizedVertexSimplify,
} from '../core/modelFinishing';
import { GLBValidationReport } from '../core/types';

export interface LoadedGLBAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  report: GLBValidationReport;
  finishingSummary?: BeforeAfterMeshReport;
  sourceBuffer?: ArrayBuffer;
  rawOriginalBuffer?: ArrayBuffer;
  modelId?: string;
  mappedBones: {
    head?: THREE.Bone;
    spine?: THREE.Bone;
    hips?: THREE.Bone;
  };
}

const HUMANOID_BONE_HINTS = [
  'hips',
  'pelvis',
  'spine',
  'chest',
  'neck',
  'head',
  'leftarm',
  'rightarm',
  'leftupleg',
  'rightupleg',
  'leftleg',
  'rightleg',
];

function collectMeshStats(model: THREE.Object3D): {
  stats: MeshStatsSummary;
  mappedBones: LoadedGLBAsset['mappedBones'];
  humanoidBonesMapped: string[];
  morphTargetCount: number;
} {
  let meshCount = 0;
  let triangleCount = 0;
  let vertexCount = 0;
  let boneCount = 0;
  let morphTargetCount = 0;
  const materialSet = new Set<THREE.Material>();
  const textureSet = new Set<THREE.Texture>();
  const humanoidBonesMapped: string[] = [];
  const mappedBones: LoadedGLBAsset['mappedBones'] = {};

  model.traverse((node) => {
    if ((node as THREE.Bone).isBone) {
      const bone = node as THREE.Bone;
      boneCount += 1;
      const cleanName = bone.name.toLowerCase().replace(/[^a-z]/g, '');
      if (HUMANOID_BONE_HINTS.some((hint) => cleanName.includes(hint))) {
        humanoidBonesMapped.push(bone.name);
      }
      if (!mappedBones.head && cleanName.includes('head')) mappedBones.head = bone;
      if (!mappedBones.spine && (cleanName.includes('spine') || cleanName.includes('chest'))) {
        mappedBones.spine = bone;
      }
      if (!mappedBones.hips && (cleanName.includes('hips') || cleanName.includes('pelvis'))) {
        mappedBones.hips = bone;
      }
    }

    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh;
      meshCount += 1;
      const pos = mesh.geometry?.getAttribute('position');
      if (pos) {
        vertexCount += pos.count;
        const idx = mesh.geometry.getIndex();
        triangleCount += idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      }
      if (Array.isArray(mesh.morphTargetInfluences)) {
        morphTargetCount += mesh.morphTargetInfluences.length;
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        materialSet.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map) textureSet.add(std.map);
        if (std.normalMap) textureSet.add(std.normalMap);
        if (std.roughnessMap) textureSet.add(std.roughnessMap);
      }
    }
  });

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);

  return {
    stats: {
      meshCount,
      triangleCount,
      vertexCount,
      materialCount: materialSet.size,
      textureCount: textureSet.size,
      boneCount,
      degenerateTrianglesRemoved: 0,
      boundsSize: {
        x: Number(size.x.toFixed(3)) || 0,
        y: Number(size.y.toFixed(3)) || 0,
        z: Number(size.z.toFixed(3)) || 0,
      },
    },
    mappedBones,
    humanoidBonesMapped,
    morphTargetCount,
  };
}

function parseGLTFBuffer(buffer: ArrayBuffer, fileName: string) {
  const lower = fileName.toLowerCase();
  const isGlb = lower.endsWith('.glb') || isGLBBinaryBuffer(buffer);
  const isGltf = lower.endsWith('.gltf');

  if (!isGlb && !isGltf) {
    throw new Error('Unsupported 3D output. Please select or generate a valid .glb or .gltf file.');
  }
  if (buffer.byteLength < 12) {
    throw new Error('Model loading failed: 3D file is empty or truncated.');
  }
  if (lower.endsWith('.glb') && !isGLBBinaryBuffer(buffer)) {
    throw new Error('Unsupported 3D output: file does not have a valid binary .glb header.');
  }

  const loader = new GLTFLoader();
  return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (gltf) => resolve({ scene: gltf.scene, animations: gltf.animations }),
      (error) => {
        const message =
          error instanceof Error ? error.message : 'Model loading failed: invalid GLB/GLTF structure.';
        reject(new Error(`Model loading failed: ${message}`));
      },
    );
  });
}

export async function applyModelFinishing(
  rawBuffer: ArrayBuffer,
  fileName: string,
  options: FinishingOptions,
  modelId?: string,
): Promise<LoadedGLBAsset> {
  const parsed = await parseGLTFBuffer(rawBuffer, fileName);
  const model = parsed.scene;

  const initialCollected = collectMeshStats(model);
  if (initialCollected.stats.meshCount === 0) {
    throw new Error('Unsupported 3D output: file contains zero renderable meshes.');
  }

  const before = initialCollected.stats;
  const actionsTaken: string[] = [];
  let totalDegenerateRemoved = 0;

  const toRemove: THREE.Object3D[] = [];

  model.traverse((node) => {
    if (!(node as THREE.Mesh).isMesh) return;
    const mesh = node as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.interactPart = 'body';

    if (options.preserveOriginal) return;

    const geom = mesh.geometry;
    const posAttr = geom?.getAttribute('position');
    if (!geom || !posAttr || posAttr.count < 3) {
      if (options.cleanupBrokenFragments) {
        toRemove.push(mesh);
      }
      return;
    }

    const isSkinned = Boolean((mesh as THREE.SkinnedMesh).isSkinnedMesh);

    if (options.cleanupBrokenFragments && !isSkinned) {
      const posArr = new Float32Array(posAttr.array as ArrayLike<number>);
      const idxAttr = geom.getIndex();
      const idxArr = idxAttr ? (idxAttr.array as ArrayLike<number>) : null;
      const pruned = pruneDegenerateTriangles(posArr, idxArr);
      totalDegenerateRemoved += pruned.degenerateRemoved;

      if (pruned.indices.length < 3) {
        toRemove.push(mesh);
        return;
      }

      let finalPositions = pruned.positions;
      let finalIndices = pruned.indices;

      if (options.simplifyRatio < 0.99) {
        const simplified = quantizedVertexSimplify(
          pruned.positions,
          pruned.indices,
          options.simplifyRatio,
        );
        finalPositions = simplified.positions;
        finalIndices = simplified.indices;
        if (simplified.positions.length !== pruned.positions.length) {
          // Drop mismatched UV/normal lengths after vertex welding so normals recompute cleanly
          geom.deleteAttribute('uv');
          geom.deleteAttribute('normal');
          geom.deleteAttribute('tangent');
        }
      }

      if (pruned.degenerateRemoved > 0 || options.simplifyRatio < 0.99) {
        geom.setAttribute('position', new THREE.BufferAttribute(finalPositions, 3));
        geom.setIndex(new THREE.BufferAttribute(finalIndices, 1));
      }
    }

    if (options.fixNormals) {
      geom.computeVertexNormals();
      if (geom.getAttribute('uv') && geom.getAttribute('normal') && geom.getIndex()) {
        try {
          geom.computeTangents();
        } catch {
          // Skip tangent computation if degenerate UVs remain
        }
      }
    }

    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    // Material sanity clamping for overly black/mirror outputs
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const std = mat as THREE.MeshStandardMaterial;
        if (std.metalness > 0.85) std.metalness = 0.85;
        if (std.roughness < 0.08) std.roughness = 0.08;
        std.needsUpdate = true;
      }
    }
  });

  if (!options.preserveOriginal && toRemove.length > 0) {
    for (const node of toRemove) {
      node.parent?.remove(node);
    }
    actionsTaken.push(`Removed ${toRemove.length} broken/empty fragment(s)`);
  }

  if (options.preserveOriginal) {
    actionsTaken.push('Preserved original geometry & materials cleanly');
  } else {
    if (totalDegenerateRemoved > 0) {
      actionsTaken.push(`Pruned ${totalDegenerateRemoved} degenerate triangle(s)`);
    }
    if (options.fixNormals) actionsTaken.push('Recomputed smooth vertex normals & tangents');
    if (options.simplifyRatio < 0.99) {
      actionsTaken.push(`Simplified non-skinned meshes (${Math.round(options.simplifyRatio * 100)}% target)`);
    }
  }

  // Scale & grounding normalization
  if (options.preserveOriginal || options.normalizeScale) {
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.y, size.x, size.z, 0.001);
    const targetScale = 1.25 / maxDim;
    model.scale.setScalar(targetScale);
    if (!options.preserveOriginal) actionsTaken.push('Normalized scale to 1.25m stage height');
  }

  model.updateMatrixWorld(true);
  if (options.preserveOriginal || options.centerAndGround) {
    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    model.position.x -= scaledCenter.x;
    model.position.z -= scaledCenter.z;
    model.position.y -= scaledBox.min.y;
    if (!options.preserveOriginal) actionsTaken.push('Centered pivot & grounded feet at Y=0');
  }

  const root = new THREE.Group();
  root.name = 'ImportedGLBRoot';
  root.add(model);

  const afterCollected = collectMeshStats(model);
  const after: MeshStatsSummary = {
    ...afterCollected.stats,
    degenerateTrianglesRemoved: totalDegenerateRemoved,
  };

  const warnings: string[] = [];
  if (after.boneCount === 0) {
    warnings.push('Unrigged static mesh: lacks armature bones. Rig separately in Blender or Mixamo for limb articulation.');
  } else if (afterCollected.humanoidBonesMapped.length < 3) {
    warnings.push('Non-standard bone naming detected; root motion & embedded clips active.');
  }
  if (parsed.animations.length === 0) {
    warnings.push('No embedded animation clips; subtle breathing & floating motion applied.');
  }

  const report: GLBValidationReport = {
    fileName,
    fileSizeBytes: rawBuffer.byteLength,
    valid: after.meshCount > 0,
    meshCount: after.meshCount,
    materialCount: after.materialCount,
    textureCount: after.textureCount,
    boneCount: after.boneCount,
    humanoidBonesMapped: afterCollected.humanoidBonesMapped.slice(0, 12),
    morphTargetCount: afterCollected.morphTargetCount,
    animationClips: parsed.animations.map((c) => c.name || 'Unnamed Clip'),
    warnings,
    triangleCount: after.triangleCount,
    vertexCount: after.vertexCount,
    degenerateTrianglesRemoved: totalDegenerateRemoved,
    boundsSize: after.boundsSize,
    finishingApplied: !options.preserveOriginal,
  };

  return {
    scene: root,
    animations: parsed.animations,
    report,
    finishingSummary: {
      before,
      after,
      finishingApplied: !options.preserveOriginal,
      actionsTaken,
    },
    sourceBuffer: rawBuffer,
    rawOriginalBuffer: rawBuffer,
    modelId,
    mappedBones: afterCollected.mappedBones,
  };
}

export async function loadAndValidateGLBBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  modelId?: string,
  options?: FinishingOptions,
): Promise<LoadedGLBAsset> {
  return applyModelFinishing(buffer, fileName, options || createDefaultFinishingOptions(), modelId);
}

export async function loadAndValidateGLBFile(
  file: File,
  options?: FinishingOptions,
): Promise<LoadedGLBAsset> {
  const buffer = await file.arrayBuffer();
  return loadAndValidateGLBBuffer(buffer, file.name, undefined, options);
}

export async function loadAndValidateGLBFromUrl(
  url: string,
  fileName: string,
  modelId?: string,
  signal?: AbortSignal,
  options?: FinishingOptions,
): Promise<LoadedGLBAsset> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Model download failed (HTTP ${res.status}).`);
  }
  const buffer = await res.arrayBuffer();
  return loadAndValidateGLBBuffer(buffer, fileName, modelId, options);
}

export async function exportObjectToGLBBuffer(root: THREE.Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      root,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          reject(new Error('Unsupported export output: expected binary GLB ArrayBuffer.'));
        }
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('Failed to export 3D character to GLB.'));
      },
      { binary: true },
    );
  });
}

export async function exportObjectToGLTFJson(root: THREE.Object3D): Promise<string> {
  const exporter = new GLTFExporter();
  return new Promise<string>((resolve, reject) => {
    exporter.parse(
      root,
      (result) => {
        if (!(result instanceof ArrayBuffer)) {
          resolve(JSON.stringify(result, null, 2));
        } else {
          reject(new Error('Unsupported export output: expected JSON GLTF structure.'));
        }
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('Failed to export 3D character to GLTF.'));
      },
      { binary: false },
    );
  });
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
