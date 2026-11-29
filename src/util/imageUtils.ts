export const DEFAULT_MAX_DIMENSION_PX = 1280;
export const DEFAULT_JPEG_QUALITY = 0.8;

export interface PreparedJpeg {
  base64: string;
  origWidth: number;
  origHeight: number;
  outWidth: number;
  outHeight: number;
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
