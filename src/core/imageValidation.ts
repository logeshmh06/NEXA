export const ACCEPTED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const ACCEPTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
export const MAX_IMAGE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per upload
export const MAX_GLB_FILE_BYTES = 32 * 1024 * 1024; // 32 MB per 3D model
export const MAX_NORMALIZED_DIMENSION = 1280;

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
  normalizedMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
}

export function validateImageFileMeta(input: {
  name: string;
  type: string;
  size: number;
}): ImageValidationResult {
  const lowerName = input.name.trim().toLowerCase();
  const mime = input.type.trim().toLowerCase();
  const extAllowed = ACCEPTED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const mimeAllowed = mime ? ACCEPTED_IMAGE_MIME_TYPES.has(mime) : false;

  if (!mimeAllowed && !(mime === '' && extAllowed)) {
    return {
      valid: false,
      error: `Invalid image format "${input.type || lowerName}". Upload a JPG, JPEG, PNG, or WebP image.`,
    };
  }

  if (input.size <= 0) {
    return {
      valid: false,
      error: 'Invalid image format: selected file is empty (0 bytes).',
    };
  }

  if (input.size > MAX_IMAGE_FILE_BYTES) {
    return {
      valid: false,
      error: `Image too large (${formatBytes(input.size)}). Maximum allowed file size is 10 MB.`,
    };
  }

  let normalizedMimeType: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png';
  if (mime === 'image/jpeg' || mime === 'image/jpg' || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    normalizedMimeType = 'image/jpeg';
  } else if (mime === 'image/webp' || lowerName.endsWith('.webp')) {
    normalizedMimeType = 'image/webp';
  }

  return { valid: true, normalizedMimeType };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function calculateNormalizedDimensions(
  width: number,
  height: number,
  maxSide = MAX_NORMALIZED_DIMENSION,
): { width: number; height: number; resized: boolean } {
  if (width <= 0 || height <= 0) {
    return { width: 512, height: 512, resized: false };
  }
  const longest = Math.max(width, height);
  if (longest <= maxSide) {
    return { width: Math.round(width), height: Math.round(height), resized: false };
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

export function isGLBBinaryBuffer(buffer: ArrayBuffer | Uint8Array): boolean {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 12) return false;
  // GLB magic bytes "glTF" = 0x67, 0x6C, 0x54, 0x46
  return bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
}

export function classifyImageTo3DHttpError(
  status: number,
  code?: string,
  serverMessage?: string,
): string {
  if (code === 'INVALID_IMAGE_FORMAT') return serverMessage || 'Invalid image format.';
  if (code === 'IMAGE_TOO_LARGE' || status === 413) return serverMessage || 'Image too large.';
  if (code === 'API_AUTH_FAILED' || status === 401 || status === 403) {
    return serverMessage || 'API authentication failed.';
  }
  if (code === 'RATE_LIMITED' || status === 429) {
    return serverMessage || 'API quota or rate limit exceeded.';
  }
  if (code === 'GENERATION_TIMEOUT' || status === 504) {
    return serverMessage || 'Generation timed out.';
  }
  if (code === 'PROVIDER_NOT_CONFIGURED' || code === 'SERVICE_UNAVAILABLE' || status === 503) {
    return serverMessage || 'Generation service unavailable.';
  }
  if (code === 'MODEL_DOWNLOAD_FAILED') {
    return serverMessage || 'Model download failed.';
  }
  if (code === 'UNSUPPORTED_OUTPUT') {
    return serverMessage || 'Unsupported 3D output.';
  }
  return serverMessage || `Generation failed (HTTP ${status}).`;
}
