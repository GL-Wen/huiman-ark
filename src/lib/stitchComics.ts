export interface ComicStitchItem {
  src: string;
  title?: string;
  cut?: string;
}

/**
 * Loads an image from a src URL (data URL or standard URL) into an HTMLImageElement
 */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for stitching'));
    img.src = src;
  });
}

// Browsers refuse canvases past ~32767px per side (Chrome) or ~16.7M pixels (iOS Safari); toBlob then
// returns null. Stay well inside both and split long stories into several strips.
export const MAX_STRIP_HEIGHT = 16_000;
export const MAX_STRIP_AREA = 16_000_000;

/** Groups consecutive page heights into strips whose total height (with gaps) fits `maxHeight`. */
export function planStripChunks(heights: number[], gap: number, maxHeight: number): number[][] {
  const chunks: number[][] = [];
  let current: number[] = [];
  let currentHeight = gap;
  heights.forEach((height, index) => {
    const added = height + gap;
    if (current.length && currentHeight + added > maxHeight) {
      chunks.push(current);
      current = [];
      currentHeight = gap;
    }
    current.push(index);
    currentHeight += added;
  });
  if (current.length) chunks.push(current);
  return chunks;
}

const canvasToBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error('Failed to convert canvas to blob'));
  }, 'image/png');
});

/**
 * Stitches comic images vertically into Webtoon long strips. Returns one Blob per strip; long stories
 * produce several strips so each canvas stays within browser size limits.
 */
export async function stitchComicsToBlobs(
  items: ComicStitchItem[],
  options: {
    targetWidth?: number;
    gap?: number;
    backgroundColor?: string;
  } = {},
): Promise<Blob[]> {
  if (items.length === 0) {
    throw new Error('No images to stitch');
  }

  const { gap = 16, backgroundColor = '#0f172a' } = options;
  const loadedImages = await Promise.all(items.map((item) => loadImage(item.src)));
  const maxHeight = Math.min(MAX_STRIP_HEIGHT, Math.floor(MAX_STRIP_AREA / (options.targetWidth ?? 1200)));
  // Narrow the strip if even a single page would not fit on its own.
  const tallestRatio = Math.max(...loadedImages.map((img) => img.height / img.width));
  const targetWidth = Math.max(1, Math.min(options.targetWidth ?? 1200, Math.floor((maxHeight - gap * 2) / tallestRatio)));
  const heights = loadedImages.map((img) => Math.round(img.height * (targetWidth / img.width)));

  const blobs: Blob[] = [];
  for (const chunk of planStripChunks(heights, gap, maxHeight)) {
    const totalHeight = chunk.reduce((acc, index) => acc + heights[index] + gap, gap);
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire canvas 2D context');
    }
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, targetWidth, totalHeight);
    let currentY = gap;
    for (const index of chunk) {
      ctx.drawImage(loadedImages[index], 0, currentY, targetWidth, heights[index]);
      currentY += heights[index] + gap;
    }
    blobs.push(await canvasToBlob(canvas));
    canvas.width = 0;
    canvas.height = 0;
  }
  return blobs;
}
