import { jsPDF } from 'jspdf';
import {
  BackgroundRemovalPlan,
  LayerFilters,
  StudioBackground,
  StudioLayer,
} from '../types/studio';

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر تحميل بيانات الصورة.'));
    img.src = src;
  });
}

export function dataUrlToBase64Parts(dataUrl: string): { base64: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { base64: dataUrl, mimeType: 'image/png' };
  }
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Compresses an HTMLImageElement to a lightweight temporary JPEG (<= maxDim px)
 * for blazing-fast Gemini AI cloud calls on slow connections, without altering the full-res original.
 */
export function compressImageForAI(
  img: HTMLImageElement,
  maxDim = 1024,
  quality = 0.82,
  preferPng = false
): { base64: string; mimeType: string } {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { base64: '', mimeType: 'image/jpeg' };
  }
  if (!preferPng) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);

  const mimeType = preferPng ? 'image/png' : 'image/jpeg';
  const dataUrl = preferPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
  return dataUrlToBase64Parts(dataUrl);
}

/**
 * Instant Studio Merge (Local < 1s):
 * Removes background at full original resolution using multi-edge sampling, portrait-core protection,
 * adaptive flood-fill, and 2-pass soft alpha feathering around hair & neck.
 */
export function removeBackgroundLocallyFullRes(img: HTMLImageElement): string {
  // Preserve full original resolution (up to 2400px safe canvas cap)
  const maxDim = 2400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // If image already has substantial outer transparency (pre-cut PNG), return clean high-res PNG immediately
  let transparentEdgeSamples = 0;
  const checkPts = [
    [2, 2],
    [w - 3, 2],
    [Math.floor(w / 2), 2],
    [2, Math.floor(h * 0.3)],
    [w - 3, Math.floor(h * 0.3)],
  ];
  for (const [cx, cy] of checkPts) {
    if (data[(cy * w + cx) * 4 + 3] < 32) transparentEdgeSamples++;
  }
  if (transparentEdgeSamples >= 3) {
    return canvas.toDataURL('image/png');
  }

  // Sample outer perimeter strips (top + upper left/right) to compute median-like mean & variance of background
  const samples: Array<[number, number, number]> = [];
  const stepX = Math.max(2, Math.floor(w / 40));
  const stepY = Math.max(2, Math.floor(h / 40));
  for (let x = 2; x < w - 2; x += stepX) {
    const idx = (2 * w + x) * 4;
    samples.push([data[idx], data[idx + 1], data[idx + 2]]);
  }
  for (let y = 2; y < Math.floor(h * 0.65); y += stepY) {
    const idxL = (y * w + 2) * 4;
    const idxR = (y * w + (w - 3)) * 4;
    samples.push([data[idxL], data[idxL + 1], data[idxL + 2]]);
    samples.push([data[idxR], data[idxR + 1], data[idxR + 2]]);
  }

  let sumR = 0, sumG = 0, sumB = 0;
  for (const [r, g, b] of samples) {
    sumR += r; sumG += g; sumB += b;
  }
  const refR = sumR / Math.max(1, samples.length);
  const refG = sumG / Math.max(1, samples.length);
  const refB = sumB / Math.max(1, samples.length);

  let varSum = 0;
  for (const [r, g, b] of samples) {
    varSum += Math.hypot(r - refR, g - refG, b - refB);
  }
  const avgDev = varSum / Math.max(1, samples.length);
  const tol = Math.max(30, Math.min(62, 30 + avgDev * 1.35));

  // Protect inner portrait core (center face ellipse + neck/shoulders core) so facial skin & eyes are never touched
  const headCx = w * 0.5;
  const headCy = h * 0.33;
  const headRx = w * 0.16;
  const headRy = h * 0.19;
  const isProtectedCore = (x: number, y: number) => {
    const nx = (x - headCx) / headRx;
    const ny = (y - headCy) / headRy;
    if (nx * nx + ny * ny <= 1.0) return true;
    // Protect inner neck & chest center
    if (y >= h * 0.45 && y <= h * 0.92 && Math.abs(x - headCx) <= w * 0.16) return true;
    return false;
  };

  const visited = new Uint8Array(w * h);
  const bgMask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number, seedR: number, seedG: number, seedB: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    visited[p] = 1;
    if (isProtectedCore(x, y)) return;

    const idx = p * 4;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    const distGlobal = Math.hypot(r - refR, g - refG, b - refB);
    const distLocal = Math.hypot(r - seedR, g - seedG, b - seedB);

    if (distGlobal <= tol || (distGlobal <= tol * 1.35 && distLocal <= 18)) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0, refR, refG, refB);
    tryPush(x, h - 1, refR, refG, refB);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y, refR, refG, refB);
    tryPush(w - 1, y, refR, refG, refB);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    const idx = p * 4;
    const sr = data[idx], sg = data[idx + 1], sb = data[idx + 2];
    tryPush(x + 1, y, sr, sg, sb);
    tryPush(x - 1, y, sr, sg, sb);
    tryPush(x, y + 1, sr, sg, sb);
    tryPush(x, y - 1, sr, sg, sb);
  }

  // Soft 2-pass alpha edge feathering for natural hair & neck transitions onto pure white #FFFFFF
  const alphaOut = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    alphaOut[i] = bgMask[i] ? 0 : data[i * 4 + 3];
  }

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (bgMask[p]) {
        data[p * 4 + 3] = 0;
        continue;
      }
      let bgNeighbors = 0;
      if (bgMask[p - 1]) bgNeighbors++;
      if (bgMask[p + 1]) bgNeighbors++;
      if (bgMask[p - w]) bgNeighbors++;
      if (bgMask[p + w]) bgNeighbors++;
      if (bgMask[p - w - 1]) bgNeighbors += 0.5;
      if (bgMask[p - w + 1]) bgNeighbors += 0.5;
      if (bgMask[p + w - 1]) bgNeighbors += 0.5;
      if (bgMask[p + w + 1]) bgNeighbors += 0.5;

      if (bgNeighbors > 0) {
        const factor = Math.max(0.25, 1 - bgNeighbors * 0.14);
        data[p * 4 + 3] = Math.round(alphaOut[p] * factor);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Computes balanced studio front-lighting adjustments locally (< 10ms)
 * by sampling the person's face/neck luminance and matching with studio target exposure.
 */
export function computeAutoStudioLighting(
  personImg: HTMLImageElement,
  outfitImg: HTMLImageElement | null
): { brightness: number; contrast: number; saturation: number } {
  const sw = 96;
  const sh = 128;
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { brightness: 104, contrast: 102, saturation: 100 };

  ctx.drawImage(personImg, 0, 0, sw, sh);
  const { data } = ctx.getImageData(
    Math.floor(sw * 0.3),
    Math.floor(sh * 0.18),
    Math.floor(sw * 0.4),
    Math.floor(sh * 0.42)
  );

  let lumSum = 0;
  let lumSqSum = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 40) continue;
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    lumSum += lum;
    lumSqSum += lum * lum;
    count++;
  }

  const meanLum = count > 0 ? lumSum / count : 135;
  const stdLum = count > 0 ? Math.sqrt(Math.max(0, lumSqSum / count - meanLum * meanLum)) : 38;

  // Target balanced studio face luminance ~150
  const rawBrightness = 100 + (148 - meanLum) * 0.28;
  // Slightly adapt contrast for soft front studio lighting (avoid harsh shadows)
  const rawContrast = stdLum < 30 ? 105 : stdLum > 58 ? 97 : 102;

  // Gentle outfit harmony check (never alters outfit, only gently adapts person exposure)
  let outfitBias = 0;
  if (outfitImg) {
    ctx.clearRect(0, 0, sw, sh);
    ctx.drawImage(outfitImg, 0, 0, sw, sh);
    const oData = ctx.getImageData(0, 0, sw, sh).data;
    let oLum = 0, oCount = 0;
    for (let i = 0; i < oData.length; i += 4) {
      if (oData[i + 3] > 60) {
        oLum += 0.299 * oData[i] + 0.587 * oData[i + 1] + 0.114 * oData[i + 2];
        oCount++;
      }
    }
    const avgOutfitLum = oCount > 0 ? oLum / oCount : 70;
    if (avgOutfitLum < 55) outfitBias = 2;
  }

  return {
    brightness: Math.round(Math.max(96, Math.min(114, rawBrightness + outfitBias))),
    contrast: Math.round(Math.max(97, Math.min(107, rawContrast))),
    saturation: 101,
  };
}

/**
 * Applies a 3x3 unsharp convolution kernel to Canvas ImageData for local offline Sharpness control.
 */
export function applySharpenToImageData(imageData: ImageData, amount0to100: number): ImageData {
  if (amount0to100 <= 0) return imageData;
  const strength = (amount0to100 / 100) * 1.4;
  const { width, height, data } = imageData;
  const src = new Uint8ClampedArray(data);

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = (row + x) * 4;
      if (src[idx + 3] === 0) continue;

      const idxUp = ((y - 1) * width + x) * 4;
      const idxDown = ((y + 1) * width + x) * 4;
      const idxLeft = (row + x - 1) * 4;
      const idxRight = (row + x + 1) * 4;

      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const neighbors =
          (src[idxUp + c] + src[idxDown + c] + src[idxLeft + c] + src[idxRight + c]) * 0.25;
        const sharpened = center + (center - neighbors) * strength;
        data[idx + c] = Math.max(0, Math.min(255, sharpened));
      }
    }
  }
  return imageData;
}

export function hasActiveFilters(filters: LayerFilters): boolean {
  return (
    filters.brightness !== 100 ||
    filters.contrast !== 100 ||
    filters.saturation !== 100 ||
    filters.sharpness > 0
  );
}

/**
 * Produces an offscreen canvas with the layer's crop and local filters baked in.
 */
export function buildProcessedLayerCanvas(
  layer: StudioLayer,
  img: HTMLImageElement,
  maxDim = 1600
): HTMLCanvasElement {
  const crop = layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const sx = Math.max(0, Math.round(crop.x * img.naturalWidth));
  const sy = Math.max(0, Math.round(crop.y * img.naturalHeight));
  const sw = Math.max(1, Math.round(crop.width * img.naturalWidth));
  const sh = Math.max(1, Math.round(crop.height * img.naturalHeight));

  const scaleDown = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scaleDown));
  const dh = Math.max(1, Math.round(sh * scaleDown));

  const offscreen = document.createElement('canvas');
  offscreen.width = dw;
  offscreen.height = dh;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return offscreen;

  const { brightness, contrast, saturation, sharpness } = layer.filters;
  ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  ctx.filter = 'none';

  if (sharpness > 0) {
    const imgData = ctx.getImageData(0, 0, dw, dh);
    applySharpenToImageData(imgData, sharpness);
    ctx.putImageData(imgData, 0, 0);
  }

  return offscreen;
}

export function resolveBackgroundColor(bg: StudioBackground): string | null {
  if (bg === 'transparent') return null;
  if (bg === 'white') return '#FFFFFF';
  if (bg === 'blue') return '#E0EEFF';
  if (bg === 'gray') return '#E5E7EB';
  return bg;
}

/**
 * Renders both layers in zIndex order onto a crisp output canvas (used for export & 4R sheet generation).
 */
export function renderCompositeCanvas(
  personLayer: StudioLayer,
  outfitLayer: StudioLayer,
  personImg: HTMLImageElement | null,
  outfitImg: HTMLImageElement | null,
  background: StudioBackground,
  canvasWidth: number,
  canvasHeight: number,
  scaleMultiplier = 1
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.round(canvasWidth * scaleMultiplier);
  out.height = Math.round(canvasHeight * scaleMultiplier);
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  const bgColor = resolveBackgroundColor(background);
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, out.width, out.height);
  } else {
    ctx.clearRect(0, 0, out.width, out.height);
  }

  const layers: Array<{ layer: StudioLayer; img: HTMLImageElement | null }> = [
    { layer: personLayer, img: personImg },
    { layer: outfitLayer, img: outfitImg },
  ].sort((a, b) => a.layer.zIndex - b.layer.zIndex);

  for (const item of layers) {
    const { layer, img } = item;
    if (!layer.visible || !img) continue;

    const processed = buildProcessedLayerCanvas(layer, img, 2200);
    const drawW = processed.width;
    const drawH = processed.height;

    // Fit base dimensions relative to canvas width/height
    const baseFitScale = Math.min(
      (canvasWidth * 0.72) / drawW,
      (canvasHeight * 0.72) / drawH
    );

    const effectiveW = drawW * baseFitScale * layer.transform.scale * scaleMultiplier;
    const effectiveH = drawH * baseFitScale * layer.transform.scale * scaleMultiplier;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.transform.opacity));
    ctx.translate(
      layer.transform.x * scaleMultiplier,
      layer.transform.y * scaleMultiplier
    );
    ctx.rotate((layer.transform.rotation * Math.PI) / 180);
    if (layer.transform.flipX) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(processed, -effectiveW / 2, -effectiveH / 2, effectiveW, effectiveH);
    ctx.restore();
  }

  return out;
}

/**
 * Gemini-assisted smart edge-seeded flood fill + soft alpha matting background removal.
 */
export function removeBackgroundWithPlan(
  img: HTMLImageElement,
  plan: BackgroundRemovalPlan
): string {
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Protected core regions from Gemini vision analysis (face + inner torso)
  const faceMinX = Math.floor((plan.faceXmin / 1000) * w);
  const faceMaxX = Math.ceil((plan.faceXmax / 1000) * w);
  const faceMinY = Math.floor((plan.faceYmin / 1000) * h);
  const faceMaxY = Math.ceil((plan.faceYmax / 1000) * h);

  const torsoMinX = Math.floor((plan.torsoXmin / 1000) * w);
  const torsoMaxX = Math.ceil((plan.torsoXmax / 1000) * w);
  const torsoMinY = Math.floor((plan.torsoYmin / 1000) * h);
  const torsoMaxY = Math.ceil((plan.torsoYmax / 1000) * h);

  const isProtectedCore = (x: number, y: number) => {
    const inFace =
      x >= faceMinX + 4 && x <= faceMaxX - 4 && y >= faceMinY + 4 && y <= faceMaxY - 4;
    const inTorso =
      x >= torsoMinX + (torsoMaxX - torsoMinX) * 0.15 &&
      x <= torsoMaxX - (torsoMaxX - torsoMinX) * 0.15 &&
      y >= torsoMinY + (torsoMaxY - torsoMinY) * 0.12 &&
      y <= torsoMaxY;
    return inFace || inTorso;
  };

  // Sample actual corner pixels to blend with Gemini's bg estimate
  const corners = [
    [2, 2],
    [w - 3, 2],
    [Math.floor(w / 2), 2],
    [2, Math.floor(h / 2)],
    [w - 3, Math.floor(h / 2)],
  ];
  let sumR = plan.bgR;
  let sumG = plan.bgG;
  let sumB = plan.bgB;
  let count = 1;
  for (const [cx, cy] of corners) {
    const idx = (cy * w + cx) * 4;
    sumR += data[idx];
    sumG += data[idx + 1];
    sumB += data[idx + 2];
    count++;
  }
  const refR = sumR / count;
  const refG = sumG / count;
  const refB = sumB / count;
  const tol = Math.max(24, Math.min(72, plan.colorTolerance || 38));

  const visited = new Uint8Array(w * h);
  const bgMask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    visited[p] = 1;
    if (isProtectedCore(x, y)) return;

    const idx = p * 4;
    const dist = Math.hypot(data[idx] - refR, data[idx + 1] - refG, data[idx + 2] - refB);

    // Outside subject bounding box gets slightly higher tolerance
    const outsideSubject =
      x < (plan.subjectXmin / 1000) * w ||
      x > (plan.subjectXmax / 1000) * w ||
      y < (plan.subjectYmin / 1000) * h;

    const effectiveTol = outsideSubject ? tol * 1.45 : tol;

    if (dist <= effectiveTol) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed flood fill from all outer edges
  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  // Apply transparency + 1px soft edge feathering
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      if (bgMask[p] === 1) {
        data[idx + 3] = 0;
      } else {
        // Check 4-neighbors for soft anti-aliased edge
        let bgNeighbors = 0;
        if (x > 0 && bgMask[p - 1] === 1) bgNeighbors++;
        if (x < w - 1 && bgMask[p + 1] === 1) bgNeighbors++;
        if (y > 0 && bgMask[p - w] === 1) bgNeighbors++;
        if (y < h - 1 && bgMask[p + w] === 1) bgNeighbors++;
        if (bgNeighbors > 0) {
          const factor = 1 - bgNeighbors * 0.18;
          data[idx + 3] = Math.round(data[idx + 3] * factor);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface Print4ROptions {
  showCutGuides: boolean;
  showPhotoBorder: boolean;
  paperWidthMm?: number;
  paperHeightMm?: number;
  dpi?: number;
  rows?: number;
  cols?: number;
  photoCount?: number;
  marginMm?: number;
  gutterMm?: number;
  verticalFocus?: number; // 0 (top) .. 1 (bottom), default 0.25 for faces
}

export const PRINT_4R_WIDTH_MM = 152;
export const PRINT_4R_HEIGHT_MM = 102;
export const PRINT_4R_DPI = 300;
export const PRINT_4R_WIDTH_PX = Math.round((PRINT_4R_WIDTH_MM / 25.4) * PRINT_4R_DPI);  // 1795 px
export const PRINT_4R_HEIGHT_PX = Math.round((PRINT_4R_HEIGHT_MM / 25.4) * PRINT_4R_DPI); // 1205 px

export function getPrintSheetMetrics(options: Print4ROptions) {
  const widthMm = Math.max(50, options.paperWidthMm ?? PRINT_4R_WIDTH_MM);
  const heightMm = Math.max(50, options.paperHeightMm ?? PRINT_4R_HEIGHT_MM);
  const dpi = Math.max(100, Math.min(600, options.dpi ?? PRINT_4R_DPI));
  const cols = Math.max(1, Math.min(8, options.cols ?? 4));
  const rows = Math.max(1, Math.min(8, options.rows ?? 2));
  const maxPhotos = rows * cols;
  const photoCount = Math.max(1, Math.min(maxPhotos, options.photoCount ?? maxPhotos));
  const marginMm = Math.max(0, options.marginMm ?? 4);
  const gutterMm = Math.max(0, options.gutterMm ?? 3);

  const pxPerMm = dpi / 25.4;
  const widthPx = Math.round(widthMm * pxPerMm);
  const heightPx = Math.round(heightMm * pxPerMm);
  const marginPx = Math.round(marginMm * pxPerMm);
  const gutterPx = Math.round(gutterMm * pxPerMm);

  const cellW = Math.max(40, Math.floor((widthPx - marginPx * 2 - gutterPx * (cols - 1)) / cols));
  const cellH = Math.max(40, Math.floor((heightPx - marginPx * 2 - gutterPx * (rows - 1)) / rows));

  return {
    widthMm,
    heightMm,
    dpi,
    widthPx,
    heightPx,
    marginPx,
    gutterPx,
    rows,
    cols,
    photoCount,
    cellW,
    cellH,
    cellWidthMm: Number((cellW / pxPerMm).toFixed(1)),
    cellHeightMm: Number((cellH / pxPerMm).toFixed(1)),
  };
}

/**
 * Generates an exact 300 DPI print sheet for 4R (15.2x10.2cm) or any configured paper size and grid.
 */
export function generate4RSheetCanvas(
  sourceCanvasOrImage: HTMLCanvasElement | HTMLImageElement,
  options: Print4ROptions
): HTMLCanvasElement {
  const m = getPrintSheetMetrics(options);
  const sheet = document.createElement('canvas');
  sheet.width = m.widthPx;
  sheet.height = m.heightPx;
  const ctx = sheet.getContext('2d');
  if (!ctx) return sheet;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  // Center the exact grid block cleanly inside the selected paper
  const totalGridW = m.cellW * m.cols + m.gutterPx * (m.cols - 1);
  const totalGridH = m.cellH * m.rows + m.gutterPx * (m.rows - 1);
  const startX = Math.floor((sheet.width - totalGridW) / 2);
  const startY = Math.floor((sheet.height - totalGridH) / 2);

  const srcW =
    sourceCanvasOrImage instanceof HTMLImageElement
      ? sourceCanvasOrImage.naturalWidth
      : sourceCanvasOrImage.width;
  const srcH =
    sourceCanvasOrImage instanceof HTMLImageElement
      ? sourceCanvasOrImage.naturalHeight
      : sourceCanvasOrImage.height;

  // Aspect-ratio preserving COVER crop (prevents head clipping or stretching!)
  const coverScale = Math.max(m.cellW / srcW, m.cellH / srcH);
  const cropW = m.cellW / coverScale;
  const cropH = m.cellH / coverScale;
  const cropX = Math.max(0, (srcW - cropW) / 2);
  const focus = options.verticalFocus ?? 0.25;
  const cropY = Math.max(0, Math.min(srcH - cropH, (srcH - cropH) * focus));

  let rendered = 0;
  for (let r = 0; r < m.rows; r++) {
    for (let c = 0; c < m.cols; c++) {
      if (rendered >= m.photoCount) break;
      rendered++;

      const dx = startX + c * (m.cellW + m.gutterPx);
      const dy = startY + r * (m.cellH + m.gutterPx);

      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, m.cellW, m.cellH);
      ctx.clip();

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(dx, dy, m.cellW, m.cellH);

      ctx.drawImage(
        sourceCanvasOrImage,
        cropX,
        cropY,
        cropW,
        cropH,
        dx,
        dy,
        m.cellW,
        m.cellH
      );
      ctx.restore();

      if (options.showPhotoBorder) {
        ctx.strokeStyle = '#D4D4D8';
        ctx.lineWidth = 2;
        ctx.strokeRect(dx, dy, m.cellW, m.cellH);
      }

      if (options.showCutGuides) {
        const tick = 14;
        ctx.strokeStyle = '#9CA3AF';
        ctx.lineWidth = 1.5;

        ctx.beginPath();
        // Top-left
        ctx.moveTo(dx - tick, dy);
        ctx.lineTo(dx - 3, dy);
        ctx.moveTo(dx, dy - tick);
        ctx.lineTo(dx, dy - 3);
        // Top-right
        ctx.moveTo(dx + m.cellW + 3, dy);
        ctx.lineTo(dx + m.cellW + tick, dy);
        ctx.moveTo(dx + m.cellW, dy - tick);
        ctx.lineTo(dx + m.cellW, dy - 3);
        // Bottom-left
        ctx.moveTo(dx - tick, dy + m.cellH);
        ctx.lineTo(dx - 3, dy + m.cellH);
        ctx.moveTo(dx, dy + m.cellH + 3);
        ctx.lineTo(dx, dy + m.cellH + tick);
        // Bottom-right
        ctx.moveTo(dx + m.cellW + 3, dy + m.cellH);
        ctx.lineTo(dx + m.cellW + tick, dy + m.cellH);
        ctx.moveTo(dx + m.cellW, dy + m.cellH + 3);
        ctx.lineTo(dx + m.cellW, dy + m.cellH + tick);
        ctx.stroke();
      }
    }
  }

  return sheet;
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function export4RAsJpg(
  sheetCanvas: HTMLCanvasElement,
  filename = 'AbuTammam_4R_300DPI.jpg',
  jpegQuality = 0.98
) {
  const jpgUrl = sheetCanvas.toDataURL('image/jpeg', jpegQuality);
  downloadDataUrl(jpgUrl, filename);
}

export function export4RAsPdf(
  sheetCanvas: HTMLCanvasElement,
  filename = 'AbuTammam_4R_300DPI.pdf',
  widthMm = PRINT_4R_WIDTH_MM,
  heightMm = PRINT_4R_HEIGHT_MM,
  jpegQuality = 0.98
) {
  const imgData = sheetCanvas.toDataURL('image/jpeg', jpegQuality);
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });
  doc.addImage(imgData, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  doc.save(filename);
}
