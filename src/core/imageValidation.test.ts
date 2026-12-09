import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateNormalizedDimensions,
  classifyImageTo3DHttpError,
  isGLBBinaryBuffer,
  validateImageFileMeta,
} from './imageValidation';

test('validateImageFileMeta accepts JPG, PNG, and WebP within size limit', () => {
  assert.equal(
    validateImageFileMeta({ name: 'bot.jpg', type: 'image/jpeg', size: 120_000 }).valid,
    true,
  );
  assert.equal(
    validateImageFileMeta({ name: 'bot.png', type: 'image/png', size: 4_500_000 }).valid,
    true,
  );
  assert.equal(
    validateImageFileMeta({ name: 'bot.webp', type: 'image/webp', size: 800_000 }).valid,
    true,
  );
});

test('validateImageFileMeta rejects SVG, GIF, empty, and oversized files cleanly', () => {
  const svg = validateImageFileMeta({ name: 'vector.svg', type: 'image/svg+xml', size: 4000 });
  assert.equal(svg.valid, false);
  assert.match(svg.error || '', /Invalid image format/i);

  const gif = validateImageFileMeta({ name: 'anim.gif', type: 'image/gif', size: 50_000 });
  assert.equal(gif.valid, false);
  assert.match(gif.error || '', /Invalid image format/i);

  const big = validateImageFileMeta({ name: 'huge.png', type: 'image/png', size: 14 * 1024 * 1024 });
  assert.equal(big.valid, false);
  assert.match(big.error || '', /Image too large/i);

  const empty = validateImageFileMeta({ name: 'zero.jpg', type: 'image/jpeg', size: 0 });
  assert.equal(empty.valid, false);
});

test('calculateNormalizedDimensions preserves aspect ratio and avoids unnecessary scaling', () => {
  assert.deepEqual(calculateNormalizedDimensions(800, 600), {
    width: 800,
    height: 600,
    resized: false,
  });
  assert.deepEqual(calculateNormalizedDimensions(2560, 1280), {
    width: 1280,
    height: 640,
    resized: true,
  });
});

test('isGLBBinaryBuffer validates exact glTF magic bytes', () => {
  const valid = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]);
  const invalid = new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(isGLBBinaryBuffer(valid), true);
  assert.equal(isGLBBinaryBuffer(invalid), false);
});

test('classifyImageTo3DHttpError maps status and error codes to user messages', () => {
  assert.match(classifyImageTo3DHttpError(401, 'API_AUTH_FAILED'), /authentication failed/i);
  assert.match(classifyImageTo3DHttpError(504, 'GENERATION_TIMEOUT'), /timed out/i);
  assert.match(classifyImageTo3DHttpError(503, 'PROVIDER_NOT_CONFIGURED'), /unavailable/i);
});
