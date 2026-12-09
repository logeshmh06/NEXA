import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultFinishingOptions,
  pruneDegenerateTriangles,
  quantizedVertexSimplify,
} from './modelFinishing';

test('pruneDegenerateTriangles removes zero-area, duplicate-vertex, and NaN triangles cleanly', () => {
  // Triangle 0: valid unit triangle in XY plane
  // Triangle 1: collinear / zero area (0,0,0 -> 1,0,0 -> 2,0,0)
  // Triangle 2: contains NaN
  const positions = new Float32Array([
    0, 0, 0,  1, 0, 0,  0, 1, 0,
    0, 0, 0,  1, 0, 0,  2, 0, 0,
    0, 0, 0,  Number.NaN, 1, 0,  1, 1, 0,
  ]);

  const res = pruneDegenerateTriangles(positions, null);
  assert.equal(res.degenerateRemoved, 2);
  assert.equal(res.indices.length, 3);
  assert.deepEqual(Array.from(res.indices), [0, 1, 2]);
});

test('quantizedVertexSimplify reduces dense triangle meshes safely when simplifyRatio < 1', () => {
  // Build a deterministic 4x4 grid of quads -> 32 triangles across 16 distinct regions
  const tris: number[] = [];
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const x0 = gx * 0.1;
      const x1 = (gx + 0.08) * 0.1;
      const y0 = gy * 0.1;
      const y1 = (gy + 0.08) * 0.1;
      tris.push(x0, y0, 0, x1, y0, 0, x0, y1, 0);
      tris.push(x1, y0, 0, x1, y1, 0, x0, y1, 0);
    }
  }
  const src = new Float32Array(tris);
  const originalTriCount = src.length / 9;
  assert.equal(originalTriCount, 32);

  const simplified = quantizedVertexSimplify(src, null, 0.35);
  const nextTriCount = simplified.indices.length / 3;
  assert.ok(nextTriCount < originalTriCount, `expected ${nextTriCount} < ${originalTriCount}`);
  assert.ok(nextTriCount >= 1, 'should preserve valid non-collapsed triangles');
});

test('createDefaultFinishingOptions enables quality repair without altering detail ratio 1.0', () => {
  const opts = createDefaultFinishingOptions();
  assert.equal(opts.fixNormals, true);
  assert.equal(opts.centerAndGround, true);
  assert.equal(opts.cleanupBrokenFragments, true);
  assert.equal(opts.simplifyRatio, 1);
});
