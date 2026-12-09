export interface FinishingOptions {
  preserveOriginal: boolean;
  fixNormals: boolean;
  centerAndGround: boolean;
  normalizeScale: boolean;
  cleanupBrokenFragments: boolean;
  simplifyRatio: number; // 0.3 to 1.0 (1.0 = no simplification)
}

export interface MeshStatsSummary {
  meshCount: number;
  triangleCount: number;
  vertexCount: number;
  materialCount: number;
  textureCount: number;
  boneCount: number;
  degenerateTrianglesRemoved: number;
  boundsSize: { x: number; y: number; z: number };
}

export interface BeforeAfterMeshReport {
  before: MeshStatsSummary;
  after: MeshStatsSummary;
  finishingApplied: boolean;
  actionsTaken: string[];
}

export interface PrunedGeometryResult {
  positions: Float32Array;
  indices: Uint32Array;
  degenerateRemoved: number;
}

export function createDefaultFinishingOptions(): FinishingOptions {
  return {
    preserveOriginal: true,
    fixNormals: true,
    centerAndGround: true,
    normalizeScale: true,
    cleanupBrokenFragments: true,
    simplifyRatio: 1.0,
  };
}

function isFiniteTriplet(arr: Float32Array, idx: number): boolean {
  const o = idx * 3;
  return (
    Number.isFinite(arr[o]) &&
    Number.isFinite(arr[o + 1]) &&
    Number.isFinite(arr[o + 2])
  );
}

/**
 * Removes degenerate (zero-area / collinear / NaN) triangles from a triangle soup or indexed mesh.
 */
export function pruneDegenerateTriangles(
  positions: Float32Array,
  indices: ArrayLike<number> | null,
  minAreaSq = 1e-12,
): PrunedGeometryResult {
  const vertCount = Math.floor(positions.length / 3);
  const triCount = indices
    ? Math.floor(indices.length / 3)
    : Math.floor(vertCount / 3);

  const keptIndices: number[] = [];
  let degenerateRemoved = 0;

  for (let t = 0; t < triCount; t += 1) {
    const a = indices ? indices[t * 3] : t * 3;
    const b = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const c = indices ? indices[t * 3 + 2] : t * 3 + 2;

    if (
      a === b ||
      b === c ||
      c === a ||
      a < 0 ||
      b < 0 ||
      c < 0 ||
      a >= vertCount ||
      b >= vertCount ||
      c >= vertCount ||
      !isFiniteTriplet(positions, a) ||
      !isFiniteTriplet(positions, b) ||
      !isFiniteTriplet(positions, c)
    ) {
      degenerateRemoved += 1;
      continue;
    }

    const ax = positions[a * 3];
    const ay = positions[a * 3 + 1];
    const az = positions[a * 3 + 2];

    const abx = positions[b * 3] - ax;
    const aby = positions[b * 3 + 1] - ay;
    const abz = positions[b * 3 + 2] - az;

    const acx = positions[c * 3] - ax;
    const acy = positions[c * 3 + 1] - ay;
    const acz = positions[c * 3 + 2] - az;

    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;

    const areaSq = (cx * cx + cy * cy + cz * cz) * 0.25;
    if (!Number.isFinite(areaSq) || areaSq <= minAreaSq) {
      degenerateRemoved += 1;
      continue;
    }

    keptIndices.push(a, b, c);
  }

  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(keptIndices),
    degenerateRemoved,
  };
}

/**
 * Deterministic spatial voxel-grid vertex clustering simplification.
 * Reduces triangle & vertex counts when simplifyRatio < 0.99 while dropping collapsed triangles.
 */
export function quantizedVertexSimplify(
  positions: Float32Array,
  indices: ArrayLike<number> | null,
  simplifyRatio: number,
): { positions: Float32Array; indices: Uint32Array; collapsedCount: number } {
  const clampedRatio = Math.max(0.25, Math.min(1, simplifyRatio));
  const vertCount = Math.floor(positions.length / 3);
  const srcIndices =
    indices && indices.length >= 3
      ? Array.from(indices)
      : Array.from({ length: vertCount }, (_, i) => i);

  if (clampedRatio >= 0.99 || vertCount < 12) {
    return {
      positions: new Float32Array(positions),
      indices: new Uint32Array(srcIndices),
      collapsedCount: 0,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertCount; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-4);
  // Fewer grid subdivisions at lower simplifyRatio -> stronger decimation
  const gridResolution = Math.max(6, Math.round(6 + clampedRatio * 34));
  const cellSize = extent / gridResolution;

  const cellMap = new Map<string, { newIndex: number; sumX: number; sumY: number; sumZ: number; count: number }>();
  const oldToNew = new Int32Array(vertCount);

  let nextVertIndex = 0;
  for (let i = 0; i < vertCount; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      oldToNew[i] = -1;
      continue;
    }
    const gx = Math.floor((x - minX) / cellSize);
    const gy = Math.floor((y - minY) / cellSize);
    const gz = Math.floor((z - minZ) / cellSize);
    const key = `${gx}:${gy}:${gz}`;

    let bucket = cellMap.get(key);
    if (!bucket) {
      bucket = { newIndex: nextVertIndex, sumX: x, sumY: y, sumZ: z, count: 1 };
      cellMap.set(key, bucket);
      nextVertIndex += 1;
    } else {
      bucket.sumX += x;
      bucket.sumY += y;
      bucket.sumZ += z;
      bucket.count += 1;
    }
    oldToNew[i] = bucket.newIndex;
  }

  const newPositions = new Float32Array(nextVertIndex * 3);
  for (const bucket of cellMap.values()) {
    const idx = bucket.newIndex * 3;
    newPositions[idx] = bucket.sumX / bucket.count;
    newPositions[idx + 1] = bucket.sumY / bucket.count;
    newPositions[idx + 2] = bucket.sumZ / bucket.count;
  }

  const keptIndices: number[] = [];
  let collapsedCount = 0;
  const triCount = Math.floor(srcIndices.length / 3);
  for (let t = 0; t < triCount; t += 1) {
    const a = oldToNew[srcIndices[t * 3]];
    const b = oldToNew[srcIndices[t * 3 + 1]];
    const c = oldToNew[srcIndices[t * 3 + 2]];
    if (a < 0 || b < 0 || c < 0 || a === b || b === c || c === a) {
      collapsedCount += 1;
      continue;
    }
    keptIndices.push(a, b, c);
  }

  // If extreme simplification collapsed every triangle, keep original geometry safely
  if (keptIndices.length < 3) {
    return {
      positions: new Float32Array(positions),
      indices: new Uint32Array(srcIndices),
      collapsedCount: 0,
    };
  }

  return {
    positions: newPositions,
    indices: new Uint32Array(keptIndices),
    collapsedCount,
  };
}
