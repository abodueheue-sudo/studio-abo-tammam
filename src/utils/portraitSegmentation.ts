import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { BackgroundRemovalPlan } from '../types/studio';
import { compressImageForAI } from './imageProcessing';

export interface SegmentationSemanticInfo {
  width: number;
  height: number;
  faceSkinProb: Float32Array;
  bodySkinProb: Float32Array;
  hairProb: Float32Array;
  fgProb: Float32Array;
}

export interface BackgroundRemovalResult {
  dataUrl: string;
  width: number;
  height: number;
  engineUsed: 'mediapipe-multiclass' | 'mediapipe-binary' | 'server-gemini-mask' | 'local-edge-matting';
  durationMs: number;
  foregroundCoveragePct: number;
  semanticInfo?: SegmentationSemanticInfo;
}

let cachedSegmenterPromise: Promise<{
  segmenter: ImageSegmenter;
  mode: 'multiclass' | 'binary';
}> | null = null;

let cachedBinarySegmenterPromise: Promise<ImageSegmenter> | null = null;

async function getPortraitSegmenter(): Promise<{
  segmenter: ImageSegmenter;
  mode: 'multiclass' | 'binary';
}> {
  if (cachedSegmenterPromise) return cachedSegmenterPromise;

  cachedSegmenterPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');

    const tryCreate = async (modelAssetPath: string, delegate: 'GPU' | 'CPU') => {
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath,
          delegate,
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    };

    // 1. Try high-precision 6-class portrait model (Hair, Face, Body-skin, Clothes, Accessories, Background)
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        const seg = await tryCreate('/mediapipe/models/selfie_multiclass_256x256.tflite', delegate);
        return { segmenter: seg, mode: 'multiclass' as const };
      } catch {
        // Fallback cleanly to next delegate or lightweight binary model
      }
    }

    // 2. Fallback to ultra-fast 244KB binary selfie segmenter
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        const seg = await tryCreate('/mediapipe/models/selfie_segmenter.tflite', delegate);
        return { segmenter: seg, mode: 'binary' as const };
      } catch {
        // Try next
      }
    }

    throw new Error('تعذر تهيئة محرك العزل العصبي على هذا المتصفح.');
  })();

  try {
    return await cachedSegmenterPromise;
  } catch (err) {
    cachedSegmenterPromise = null;
    throw err;
  }
}

async function getBinaryCompanionSegmenter(): Promise<ImageSegmenter | null> {
  if (!cachedBinarySegmenterPromise) {
    cachedBinarySegmenterPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/models/selfie_segmenter.tflite',
              delegate,
            },
            runningMode: 'IMAGE',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        } catch {
          // Try CPU next
        }
      }
      throw new Error('Binary companion unavailable');
    })();
  }
  try {
    return await cachedBinarySegmenterPromise;
  } catch {
    cachedBinarySegmenterPromise = null;
    return null;
  }
}

function sampleBilinear(
  arr: Float32Array,
  mw: number,
  mh: number,
  nx: number,
  ny: number
): number {
  const gx = Math.max(0, Math.min(mw - 1, nx * (mw - 1)));
  const gy = Math.max(0, Math.min(mh - 1, ny * (mh - 1)));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(mw - 1, x0 + 1);
  const y1 = Math.min(mh - 1, y0 + 1);
  const tx = gx - x0;
  const ty = gy - y0;

  const v00 = arr[y0 * mw + x0];
  const v10 = arr[y0 * mw + x1];
  const v01 = arr[y1 * mw + x0];
  const v11 = arr[y1 * mw + x1];

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Fills enclosed interior background holes (face, eyes, glasses, neck, upper torso)
 * using a fast border-seeded BFS on a downsampled silhouette mask.
 */
function closeEnclosedInteriorHoles(
  refinedAlpha: Float32Array,
  coreProtect: Uint8Array,
  w: number,
  h: number
): void {
  const maxGrid = 512;
  const scale = Math.min(1, maxGrid / Math.max(w, h));
  const gw = Math.max(32, Math.round(w * scale));
  const gh = Math.max(32, Math.round(h * scale));
  const gLen = gw * gh;

  const isBgCell = new Uint8Array(gLen);
  for (let gy = 0; gy < gh; gy++) {
    const sy = Math.min(h - 1, Math.round((gy / Math.max(1, gh - 1)) * (h - 1)));
    const rowOff = sy * w;
    for (let gx = 0; gx < gw; gx++) {
      const sx = Math.min(w - 1, Math.round((gx / Math.max(1, gw - 1)) * (w - 1)));
      if (refinedAlpha[rowOff + sx] < 0.38) {
        isBgCell[gy * gw + gx] = 1;
      }
    }
  }

  const reachable = new Uint8Array(gLen);
  const queue = new Int32Array(gLen);
  let head = 0;
  let tail = 0;

  const pushIfBg = (gx: number, gy: number) => {
    if (gx < 0 || gx >= gw || gy < 0 || gy >= gh) return;
    const gp = gy * gw + gx;
    if (reachable[gp] || !isBgCell[gp]) return;
    reachable[gp] = 1;
    queue[tail++] = gp;
  };

  for (let gx = 0; gx < gw; gx++) {
    pushIfBg(gx, 0);
    pushIfBg(gx, gh - 1);
  }
  for (let gy = 0; gy < gh; gy++) {
    pushIfBg(0, gy);
    pushIfBg(gw - 1, gy);
  }

  while (head < tail) {
    const gp = queue[head++];
    const gx = gp % gw;
    const gy = (gp - gx) / gw;
    pushIfBg(gx + 1, gy);
    pushIfBg(gx - 1, gy);
    pushIfBg(gx, gy + 1);
    pushIfBg(gx, gy - 1);
  }

  // Any pixel inside an enclosed hole in the upper/central portrait zone (or small interior hole) becomes solid FG
  const upperCutoff = Math.round(h * 0.8);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.round((y / Math.max(1, h - 1)) * (gh - 1)));
    const gRow = gy * gw;
    const pRow = y * w;
    for (let x = 0; x < w; x++) {
      const p = pRow + x;
      if (refinedAlpha[p] >= 0.92) continue;
      const gx = Math.min(gw - 1, Math.round((x / Math.max(1, w - 1)) * (gw - 1)));
      const gp = gRow + gx;
      if (isBgCell[gp] && !reachable[gp] && y < upperCutoff) {
        refinedAlpha[p] = 1;
        coreProtect[p] = 1;
      }
    }
  }
}

/**
 * Stage 1: Accurate Portrait Background Removal -> True Alpha-Channel Transparent PNG.
 * Uses MediaPipe neural segmentation + Joint Bilateral Edge Refinement at full resolution.
 * Never modifies or regenerates facial features, neck, or skin inside the foreground.
 */
export async function removeBackgroundStage1(
  img: HTMLImageElement,
  onProgress?: (label: string, pct: number) => void
): Promise<BackgroundRemovalResult> {
  const t0 = performance.now();

  onProgress?.('جاري تهيئة محرك فصل الخلفية الدقيق...', 18);

  const maxDim = 2400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) {
    throw new Error('تعذر إنشاء مساحة معالجة الصور في المتصفح.');
  }
  srcCtx.drawImage(img, 0, 0, w, h);

  // Check if image already has clean outer transparency (already cut PNG)
  const rawImageData = srcCtx.getImageData(0, 0, w, h);
  const rawPixels = rawImageData.data;
  let preTransparentCorners = 0;
  const checkPts = [
    [2, 2],
    [w - 3, 2],
    [Math.floor(w / 2), 2],
    [2, Math.floor(h * 0.3)],
    [w - 3, Math.floor(h * 0.3)],
  ];
  for (const [cx, cy] of checkPts) {
    if (rawPixels[(cy * w + cx) * 4 + 3] < 24) preTransparentCorners++;
  }

  // Try neural MediaPipe segmentation first
  try {
    onProgress?.('جاري تحديد الرأس والشعر والأذنين والرقبة والكتفين...', 42);
    const { segmenter, mode } = await getPortraitSegmenter();

    // Run segmentation on source canvas (guarantees orientation & clean pixel buffer)
    const result = segmenter.segment(srcCanvas);
    const masks = result.confidenceMasks;

    if (!masks || masks.length === 0) {
      throw new Error('لم يُرجع محرك العزل قناعاً صالحاً.');
    }

    const mw = masks[0].width;
    const mh = masks[0].height;
    const len = mw * mh;

    const fgSmall = new Float32Array(len);
    const faceSkinSmall = new Float32Array(len);
    const bodySkinSmall = new Float32Array(len);
    const hairSmall = new Float32Array(len);

    if (mode === 'multiclass' && masks.length >= 6) {
      const bgArr = masks[0].getAsFloat32Array();
      const hairArr = masks[1].getAsFloat32Array();
      const bodyArr = masks[2].getAsFloat32Array();
      const faceArr = masks[3].getAsFloat32Array();
      const clothesArr = masks[4].getAsFloat32Array();
      const otherArr = masks[5].getAsFloat32Array();

      for (let i = 0; i < len; i++) {
        hairSmall[i] = hairArr[i];
        bodySkinSmall[i] = bodyArr[i];
        faceSkinSmall[i] = faceArr[i];
        const sumParts = Math.min(
          1,
          hairArr[i] + bodyArr[i] + faceArr[i] + clothesArr[i] + otherArr[i]
        );
        const invBg = Math.max(0, Math.min(1, 1 - bgArr[i]));
        fgSmall[i] = Math.max(invBg, sumParts);
      }
    } else if (masks.length >= 2) {
      const personArr = masks[1].getAsFloat32Array();
      for (let i = 0; i < len; i++) {
        fgSmall[i] = personArr[i];
      }
    } else {
      const personArr = masks[0].getAsFloat32Array();
      for (let i = 0; i < len; i++) {
        fgSmall[i] = personArr[i];
      }
    }

    // Release native WASM MPImage memory immediately
    for (const m of masks) {
      m.close();
    }

    // Check face/neck continuity & confidence; if multiclass has uncertainty or thin neck/torso, reinforce with 244KB binary selfie segmenter
    let faceSum = 0;
    let faceCount = 0;
    let fMinX = mw;
    let fMaxX = -1;
    let fMinY = mh;
    let fMaxY = -1;
    let roughFgSum = 0;

    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const i = my * mw + mx;
        if (fgSmall[i] > 0.45) roughFgSum++;
        if (faceSkinSmall[i] > 0.28) {
          faceSum += fgSmall[i];
          faceCount++;
          if (mx < fMinX) fMinX = mx;
          if (mx > fMaxX) fMaxX = mx;
          if (my < fMinY) fMinY = my;
          if (my > fMaxY) fMaxY = my;
        }
      }
    }

    const avgFaceConf = faceCount > 0 ? faceSum / faceCount : 1;
    const roughCoverage = roughFgSum / len;

    // Check neck zone directly below detected face
    let weakNeck = false;
    if (faceCount > 10) {
      const faceCx = Math.round((fMinX + fMaxX) / 2);
      const faceW = Math.max(4, fMaxX - fMinX);
      const faceH = Math.max(4, fMaxY - fMinY);
      const nYStart = Math.min(mh - 1, fMaxY);
      const nYEnd = Math.min(mh - 1, Math.round(fMaxY + faceH * 0.55));
      const nXStart = Math.max(0, Math.round(faceCx - faceW * 0.25));
      const nXEnd = Math.min(mw - 1, Math.round(faceCx + faceW * 0.25));
      let neckSum = 0;
      let neckCells = 0;
      for (let my = nYStart; my <= nYEnd; my++) {
        for (let mx = nXStart; mx <= nXEnd; mx++) {
          neckSum += fgSmall[my * mw + mx];
          neckCells++;
        }
      }
      if (neckCells > 0 && neckSum / neckCells < 0.72) {
        weakNeck = true;
      }
    }

    // Companion binary ensemble rescue for busy/uncertain scenes or weak neck continuity
    if (mode === 'multiclass' && (avgFaceConf < 0.9 || roughCoverage < 0.14 || weakNeck)) {
      const binSeg = await getBinaryCompanionSegmenter();
      if (binSeg) {
        const binRes = binSeg.segment(srcCanvas);
        const binMasks = binRes.confidenceMasks;
        if (binMasks && binMasks.length > 0) {
          const bMask = binMasks.length >= 2 ? binMasks[1] : binMasks[0];
          const bw = bMask.width;
          const bh = bMask.height;
          const bArr = bMask.getAsFloat32Array();
          for (let my = 0; my < mh; my++) {
            const ny = my / Math.max(1, mh - 1);
            for (let mx = 0; mx < mw; mx++) {
              const nx = mx / Math.max(1, mw - 1);
              const bVal = sampleBilinear(bArr, bw, bh, nx, ny);
              const idx = my * mw + mx;
              // Boost interior face/neck/torso where binary segmenter is confident
              if (bVal > 0.52) {
                fgSmall[idx] = Math.max(fgSmall[idx], Math.min(1, bVal * 1.05));
              } else {
                fgSmall[idx] = Math.max(fgSmall[idx], bVal * 0.82);
              }
            }
          }
          for (const m of binMasks) m.close();
        }
      }
    }

    // Anatomical neck-column protection directly beneath detected face (prevents chin-to-collar cut)
    if (faceCount > 10) {
      const faceCx = (fMinX + fMaxX) / 2;
      const faceW = Math.max(4, fMaxX - fMinX);
      const faceH = Math.max(4, fMaxY - fMinY);
      const neckMinX = Math.max(0, Math.floor(faceCx - faceW * 0.28));
      const neckMaxX = Math.min(mw - 1, Math.ceil(faceCx + faceW * 0.28));
      const neckMinY = Math.max(0, Math.floor(fMaxY - faceH * 0.08));
      const neckMaxY = Math.min(mh - 1, Math.ceil(fMaxY + faceH * 0.55));
      for (let my = neckMinY; my <= neckMaxY; my++) {
        for (let mx = neckMinX; mx <= neckMaxX; mx++) {
          const i = my * mw + mx;
          if (fgSmall[i] > 0.22) {
            bodySkinSmall[i] = Math.max(bodySkinSmall[i], 0.65);
            fgSmall[i] = Math.max(fgSmall[i], 0.92);
          }
        }
      }
    }

    onProgress?.('جاري تنقية حواف الشعر والرقبة والكتفين بدقة كاملة...', 74);
    await new Promise((r) => setTimeout(r, 10));

    // Upsample coarse mask + build full-res alpha via Joint Bilateral Edge Refinement
    const totalPixels = w * h;
    const coarseAlpha = new Float32Array(totalPixels);
    const coreProtect = new Uint8Array(totalPixels);
    const hairMask = new Float32Array(totalPixels);

    for (let y = 0; y < h; y++) {
      const ny = y / Math.max(1, h - 1);
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const nx = x / Math.max(1, w - 1);
        const idx = rowOffset + x;
        const fg = sampleBilinear(fgSmall, mw, mh, nx, ny);
        const faceP = sampleBilinear(faceSkinSmall, mw, mh, nx, ny);
        const bodyP = sampleBilinear(bodySkinSmall, mw, mh, nx, ny);
        const hairP = sampleBilinear(hairSmall, mw, mh, nx, ny);

        coarseAlpha[idx] = fg;
        hairMask[idx] = hairP;

        // Strictly lock face & neck skin pixels so they can NEVER become transparent
        if (faceP > 0.30 || bodyP > 0.38) {
          coreProtect[idx] = 1;
        }
      }
    }

    // Joint Bilateral Filter ONLY in the boundary transition band (0.06 < fg < 0.92)
    const refinedAlpha = new Float32Array(totalPixels);
    const radius = Math.max(2, Math.round(Math.min(w, h) / 360));
    const step = radius > 2 ? 2 : 1;
    const invSigmaColorSq = 1 / (2 * 28 * 28); // RGB color affinity sigma = 28

    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const p = rowOffset + x;
        const origA = rawPixels[p * 4 + 3];

        // Respect pre-existing transparency if PNG already had cut edges
        if (preTransparentCorners >= 3 && origA < 20) {
          refinedAlpha[p] = 0;
          continue;
        }

        if (coreProtect[p]) {
          refinedAlpha[p] = 1;
          continue;
        }

        const c = coarseAlpha[p];
        if (c >= 0.92) {
          refinedAlpha[p] = 1;
          continue;
        }
        if (c <= 0.05) {
          refinedAlpha[p] = 0;
          continue;
        }

        // Edge-aware Joint Bilateral Refinement guided by full-res original RGB
        const cIdx = p * 4;
        const cr = rawPixels[cIdx];
        const cg = rawPixels[cIdx + 1];
        const cb = rawPixels[cIdx + 2];

        let weightSum = 0;
        let alphaSum = 0;

        const yStart = Math.max(0, y - radius);
        const yEnd = Math.min(h - 1, y + radius);
        const xStart = Math.max(0, x - radius);
        const xEnd = Math.min(w - 1, x + radius);

        for (let ny = yStart; ny <= yEnd; ny += step) {
          const nRow = ny * w;
          for (let nx = xStart; nx <= xEnd; nx += step) {
            const np = nRow + nx;
            const nIdx = np * 4;
            const dr = rawPixels[nIdx] - cr;
            const dg = rawPixels[nIdx + 1] - cg;
            const db = rawPixels[nIdx + 2] - cb;
            const colorDistSq = dr * dr + dg * dg + db * db;
            const wt = Math.exp(-colorDistSq * invSigmaColorSq);
            weightSum += wt;
            alphaSum += wt * coarseAlpha[np];
          }
        }

        const jbf = weightSum > 0 ? alphaSum / weightSum : c;
        // Soft wispy alpha ONLY on hair fringe; crisp solid interior >= 0.56 on skin & clothes
        const mapped =
          hairMask[p] > 0.22
            ? smoothstep(0.20, 0.70, jbf)
            : jbf >= 0.56
            ? 1
            : smoothstep(0.22, 0.56, jbf);
        refinedAlpha[p] = mapped;
      }
    }

    // Close any enclosed holes inside face, glasses, ears, neck, or upper torso
    closeEnclosedInteriorHoles(refinedAlpha, coreProtect, w, h);

    let fgCount = 0;
    for (let i = 0; i < totalPixels; i++) {
      if (refinedAlpha[i] > 0.5) fgCount++;
    }

    const coveragePct = (fgCount / totalPixels) * 100;
    if (coveragePct < 3 || coveragePct > 98.5) {
      throw new Error('النسبة المكتشفة للشخص غير متوقعة.');
    }

    onProgress?.('جاري إخراج صورة PNG شفافة وحماية الألوان الأصلية...', 92);

    // Apply alpha channel + gentle RGB halo decontamination ONLY on semi-transparent non-skin fringes
    const origCopy = new Uint8ClampedArray(rawPixels);
    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        const p = rowOffset + x;
        const idx = p * 4;
        const aFloat = refinedAlpha[p];
        const alphaByte = Math.max(0, Math.min(255, Math.round(aFloat * (origCopy[idx + 3] / 255) * 255)));

        rawPixels[idx + 3] = alphaByte;

        // Edge decontamination ONLY in semi-transparent hair/clothes fringe (never touch face/skin!)
        if (alphaByte >= 14 && alphaByte <= 205 && !coreProtect[p]) {
          let sumR = 0, sumG = 0, sumB = 0, nCount = 0;
          const rScan = 2;
          for (let sy = Math.max(0, y - rScan); sy <= Math.min(h - 1, y + rScan); sy++) {
            for (let sx = Math.max(0, x - rScan); sx <= Math.min(w - 1, x + rScan); sx++) {
              const sp = sy * w + sx;
              if (refinedAlpha[sp] >= 0.9) {
                const sIdx = sp * 4;
                sumR += origCopy[sIdx];
                sumG += origCopy[sIdx + 1];
                sumB += origCopy[sIdx + 2];
                nCount++;
              }
            }
          }
          if (nCount > 0) {
            const blend = 0.55 * (1 - alphaByte / 205);
            rawPixels[idx] = Math.round(origCopy[idx] * (1 - blend) + (sumR / nCount) * blend);
            rawPixels[idx + 1] = Math.round(origCopy[idx + 1] * (1 - blend) + (sumG / nCount) * blend);
            rawPixels[idx + 2] = Math.round(origCopy[idx + 2] * (1 - blend) + (sumB / nCount) * blend);
          }
        }
      }
    }

    srcCtx.putImageData(rawImageData, 0, 0);
    const outPng = srcCanvas.toDataURL('image/png');
    const durationMs = Math.round(performance.now() - t0);

    return {
      dataUrl: outPng,
      width: w,
      height: h,
      engineUsed: mode === 'multiclass' ? 'mediapipe-multiclass' : 'mediapipe-binary',
      durationMs,
      foregroundCoveragePct: Number(coveragePct.toFixed(1)),
      semanticInfo: {
        width: mw,
        height: mh,
        faceSkinProb: faceSkinSmall,
        bodySkinProb: bodySkinSmall,
        hairProb: hairSmall,
        fgProb: fgSmall,
      },
    };
  } catch (mediapipeError) {
    // Try server Gemini spatial segmentation plan if online, else local edge-matting fallback
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        onProgress?.('جاري الاستعانة بمحرك الخادم لتحليل الخلفية المزدحمة...', 58);
        const compressed = compressImageForAI(img, 1024, 0.82, false);
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 22000);
        try {
          const res = await fetch('/api/ai/remove-background', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: compressed.base64,
              mimeType: compressed.mimeType,
            }),
            signal: controller.signal,
          });
          const data = await res.json();
          if (res.ok) {
            onProgress?.('جاري تطبيق قناع الشفافية بدقة كاملة...', 85);
            const plan = data as BackgroundRemovalPlan;
            const outPng = applyServerBackgroundPlanFullRes(srcCanvas, rawImageData, plan);
            return {
              dataUrl: outPng,
              width: w,
              height: h,
              engineUsed: 'server-gemini-mask',
              durationMs: Math.round(performance.now() - t0),
              foregroundCoveragePct: 50,
            };
          }
        } finally {
          window.clearTimeout(timer);
        }
      } catch {
        // Proceed cleanly to local fallback or rethrow if nothing worked
      }
    }

    // Re-throw clear error if pre-existing PNG wasn't already transparent, OR run local flood-fill fallback
    if (preTransparentCorners >= 3) {
      return {
        dataUrl: srcCanvas.toDataURL('image/png'),
        width: w,
        height: h,
        engineUsed: 'local-edge-matting',
        durationMs: Math.round(performance.now() - t0),
        foregroundCoveragePct: 55,
      };
    }

    // Local adaptive multi-seed fallback if neural model failed to load
    try {
      onProgress?.('جاري تشغيل محرك العزل المحلي الاحتياطي...', 75);
      const outPng = localAdaptiveEdgeMatting(srcCanvas, rawImageData);
      return {
        dataUrl: outPng,
        width: w,
        height: h,
        engineUsed: 'local-edge-matting',
        durationMs: Math.round(performance.now() - t0),
        foregroundCoveragePct: 50,
      };
    } catch {
      throw mediapipeError instanceof Error
        ? mediapipeError
        : new Error('تعذر عزل الخلفية لهذه الصورة.');
    }
  }
}

/**
 * Uses Gemini's 16x16 foreground probability grid + face/torso protection + perimeter flood-fill
 * to remove complex backgrounds while preserving original pixels.
 */
function applyServerBackgroundPlanFullRes(
  canvas: HTMLCanvasElement,
  imageData: ImageData,
  plan: BackgroundRemovalPlan
): string {
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const w = canvas.width;
  const h = canvas.height;
  const data = imageData.data;

  const faceMinX = Math.floor((plan.faceXmin / 1000) * w);
  const faceMaxX = Math.ceil((plan.faceXmax / 1000) * w);
  const faceMinY = Math.floor((plan.faceYmin / 1000) * h);
  const faceMaxY = Math.ceil((plan.faceYmax / 1000) * h);

  const torsoMinX = Math.floor((plan.torsoXmin / 1000) * w);
  const torsoMaxX = Math.ceil((plan.torsoXmax / 1000) * w);
  const torsoMinY = Math.floor((plan.torsoYmin / 1000) * h);
  const torsoMaxY = Math.ceil((plan.torsoYmax / 1000) * h);

  const grid =
    Array.isArray(plan.foregroundGrid16) && plan.foregroundGrid16.length === 256
      ? Float32Array.from(plan.foregroundGrid16.map((v) => Math.max(0, Math.min(1, v / 100))))
      : null;

  const faceCx = (faceMinX + faceMaxX) / 2;
  const faceW = Math.max(10, faceMaxX - faceMinX);
  const isProtectedCore = (x: number, y: number) => {
    const inFace = x >= faceMinX && x <= faceMaxX && y >= faceMinY && y <= faceMaxY;
    const inNeck =
      y >= faceMaxY - 4 &&
      y <= torsoMinY + 6 &&
      Math.abs(x - faceCx) <= faceW * 0.34;
    const inTorso =
      x >= torsoMinX + (torsoMaxX - torsoMinX) * 0.1 &&
      x <= torsoMaxX - (torsoMaxX - torsoMinX) * 0.1 &&
      y >= torsoMinY &&
      y <= torsoMaxY;
    return inFace || inNeck || inTorso;
  };

  const tol = Math.max(26, Math.min(72, plan.colorTolerance || 40));
  const refinedAlpha = new Float32Array(w * h);
  const coreProtect = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      if (isProtectedCore(x, y)) {
        refinedAlpha[p] = 1;
        coreProtect[p] = 1;
        continue;
      }

      const nx = x / Math.max(1, w - 1);
      const gridProb = grid ? sampleBilinear(grid, 16, 16, nx, ny) : 0.5;

      const outsideSubject =
        x < (plan.subjectXmin / 1000) * w ||
        x > (plan.subjectXmax / 1000) * w ||
        y < (plan.subjectYmin / 1000) * h;

      if (gridProb < 0.22 || outsideSubject) {
        refinedAlpha[p] = 0;
      } else if (gridProb < 0.72) {
        const dist = Math.hypot(data[idx] - plan.bgR, data[idx + 1] - plan.bgG, data[idx + 2] - plan.bgB);
        refinedAlpha[p] = dist < tol ? smoothstep(0.25, 0.72, gridProb) : 1;
      } else {
        refinedAlpha[p] = 1;
      }
    }
  }

  closeEnclosedInteriorHoles(refinedAlpha, coreProtect, w, h);

  for (let p = 0; p < w * h; p++) {
    data[p * 4 + 3] = Math.round(data[p * 4 + 3] * refinedAlpha[p]);
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function localAdaptiveEdgeMatting(canvas: HTMLCanvasElement, imageData: ImageData): string {
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const w = canvas.width;
  const h = canvas.height;
  const data = imageData.data;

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

  const tol = 38;
  const headCx = w * 0.5;
  const headCy = h * 0.35;
  const isProtected = (x: number, y: number) => {
    const nx = (x - headCx) / (w * 0.19);
    const ny = (y - headCy) / (h * 0.22);
    if (nx * nx + ny * ny <= 1) return true;
    return y >= h * 0.45 && y <= h * 0.94 && Math.abs(x - headCx) <= w * 0.2;
  };

  const visited = new Uint8Array(w * h);
  const bgMask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;

  const tryPush = (x: number, y: number, sr: number, sg: number, sb: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    visited[p] = 1;
    if (isProtected(x, y)) return;
    const idx = p * 4;
    const dg = Math.hypot(data[idx] - refR, data[idx + 1] - refG, data[idx + 2] - refB);
    const dl = Math.hypot(data[idx] - sr, data[idx + 1] - sg, data[idx + 2] - sb);
    if (dg <= tol || (dg <= tol * 1.35 && dl <= 18)) {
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
    tryPush(x + 1, y, data[idx], data[idx + 1], data[idx + 2]);
    tryPush(x - 1, y, data[idx], data[idx + 1], data[idx + 2]);
    tryPush(x, y + 1, data[idx], data[idx + 1], data[idx + 2]);
    tryPush(x, y - 1, data[idx], data[idx + 1], data[idx + 2]);
  }

  for (let i = 0; i < w * h; i++) {
    if (bgMask[i]) data[i * 4 + 3] = 0;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}
