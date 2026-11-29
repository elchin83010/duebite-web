export const DEFAULT_MAX_DIMENSION_PX = 1280;
export const DEFAULT_JPEG_QUALITY = 0.8;

export const ACCEPTED_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

const SUPPORTED_MIME_SET = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const SUPPORTED_EXT_RE = /\.(jpe?g|png|webp|heic|heif)$/i;

export interface PreparedJpeg {
  base64: string;
  origWidth: number;
  origHeight: number;
  outWidth: number;
  outHeight: number;
}

export function isSupportedImageFile(file: Blob, fileName?: string): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime) {
    return SUPPORTED_MIME_SET.has(mime);
  }
  const name = fileName ?? ('name' in file && typeof file.name === 'string' ? file.name : '');
  return SUPPORTED_EXT_RE.test(name.trim());
}

export function extractImageFromDataTransfer(dt: DataTransfer | null): {
  file: File | null;
  hadUnsupportedFile: boolean;
} {
  if (!dt) return { file: null, hadUnsupportedFile: false };

  let hadUnsupportedFile = false;

  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i++) {
      const item = dt.items[i];
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (!file) continue;
      if (isSupportedImageFile(file, file.name)) {
        return { file, hadUnsupportedFile: false };
      }
      hadUnsupportedFile = true;
    }
  }

  if (dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i++) {
      const file = dt.files[i];
      if (isSupportedImageFile(file, file.name)) {
        return { file, hadUnsupportedFile: false };
      }
      hadUnsupportedFile = true;
    }
  }

  return { file: null, hadUnsupportedFile };
}

export function canReadClipboardImages(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard !== 'undefined' &&
    typeof navigator.clipboard.read === 'function'
  );
}

export type ClipboardImageReadResult =
  | { status: 'ok'; file: File }
  | { status: 'no_image' }
  | { status: 'unsupported_type' }
  | { status: 'denied' }
  | { status: 'unsupported' };

export async function readImageFromClipboard(): Promise<ClipboardImageReadResult> {
  if (!canReadClipboardImages()) {
    return { status: 'unsupported' };
  }
  try {
    const items = await navigator.clipboard.read();
    let sawNonSupportedImage = false;
    for (const item of items) {
      const supportedType = item.types.find((type) => SUPPORTED_MIME_SET.has(type.toLowerCase()));
      if (supportedType) {
        const blob = await item.getType(supportedType);
        const ext = supportedType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const file = new File([blob], `clipboard.${ext}`, { type: supportedType });
        return { status: 'ok', file };
      }
      if (item.types.some((type) => type.toLowerCase().startsWith('image/'))) {
        sawNonSupportedImage = true;
      }
    }
    return { status: sawNonSupportedImage ? 'unsupported_type' : 'no_image' };
  } catch {
    return { status: 'denied' };
  }
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimensionPx: number = DEFAULT_MAX_DIMENSION_PX,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const maxSide = Math.max(width, height);
  if (maxSide <= maxDimensionPx) return { width, height };
  const scale = maxDimensionPx / maxSide;
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}

export async function prepareScaledJpeg(
  file: Blob,
  maxDimensionPx: number = DEFAULT_MAX_DIMENSION_PX,
  jpegQuality: number = DEFAULT_JPEG_QUALITY,
): Promise<PreparedJpeg | null> {
  try {
    let source: CanvasImageSource;
    let origWidth: number;
    let origHeight: number;
    let closeBitmap: (() => void) | null = null;

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        source = bitmap;
        origWidth = bitmap.width;
        origHeight = bitmap.height;
        closeBitmap = () => bitmap.close();
      } catch {
        const img = await loadImageElement(file);
        source = img;
        origWidth = img.naturalWidth || img.width;
        origHeight = img.naturalHeight || img.height;
      }
    } else {
      const img = await loadImageElement(file);
      source = img;
      origWidth = img.naturalWidth || img.width;
      origHeight = img.naturalHeight || img.height;
    }

    try {
      if (origWidth <= 0 || origHeight <= 0) return null;
      const { width: outWidth, height: outHeight } = computeScaledDimensions(
        origWidth,
        origHeight,
        maxDimensionPx,
      );
      const canvas = document.createElement('canvas');
      canvas.width = outWidth;
      canvas.height = outHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(source, 0, 0, outWidth, outHeight);
      const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return null;
      const base64 = dataUrl.slice(commaIdx + 1);
      if (!base64) return null;
      return { base64, origWidth, origHeight, outWidth, outHeight };
    } finally {
      closeBitmap?.();
    }
  } catch {
    return null;
  }
}
