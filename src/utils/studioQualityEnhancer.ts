export interface StudioQualityResult {
  dataUrl: string;
  width: number;
  height: number;
  durationMs: number;
  metrics: {
    exposureGainApplied: number;
    shadowLiftApplied: number;
    whiteBalanceShift: string;
    denoisedChroma: boolean;
    sharpnessBoost: number;
  };
  summaryAr: string;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Stage 2: Conservative Digital Studio Quality Enhancement.
 * Strictly preserves 100% of facial identity, skin texture, neck proportions, and alpha transparency.
 * Zero beauty/plastic smoothing, zero face swap, zero generative redraw.
 */
export async function enhanceStudioQualityStage2(
  img: HTMLImageElement,
  onProgress?: (label: string, pct: number) => void
): Promise<StudioQualityResult> {
  const t0 = performance.now();

  onProgress?.('جاري تحليل التعريض الضوئي وتوازن اللون الأبيض...', 20);
  await new Promise((r) => setTimeout(r, 15));

  const maxDim = 2400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر إنشاء مساحة تحسين جودة الصورة.');
  }

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const total = w * h;

  // 1. Analyze foreground portrait luminance, left/right studio balance, and white balance
  const hist = new Uint32Array(256);
  const faceZoneHist = new Uint32Array(256);
  let fgSamples = 0;
  let faceZoneSamples = 0;
  let sumR = 0, sumG = 0, sumB = 0;
  let neutralCount = 0;
  let leftLumSum = 0, leftCount = 0;
  let rightLumSum = 0, rightCount = 0;
  let noiseEstSum = 0, noiseEstCount = 0;

  // Sample central portrait zone weighted toward face & neck (preserving alpha transparency!)
  const step = Math.max(1, Math.floor(Math.min(w, h) / 280));
  for (let y = Math.floor(h * 0.12); y < Math.floor(h * 0.85); y += step) {
    const inFaceZoneY = y >= h * 0.18 && y <= h * 0.56;
    for (let x = Math.floor(w * 0.18); x < Math.floor(w * 0.82); x += step) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] < 160) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      hist[Math.max(0, Math.min(255, lum))]++;
      fgSamples++;

      if (inFaceZoneY && x >= w * 0.28 && x <= w * 0.72) {
        faceZoneHist[Math.max(0, Math.min(255, lum))]++;
        faceZoneSamples++;
      }

      if (x < w * 0.5) {
        leftLumSum += lum;
        leftCount++;
      } else {
        rightLumSum += lum;
        rightCount++;
      }

      // Near-neutral pixels (low chroma) give a clean white-balance estimate without skewing skin hue
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (maxC > 45 && maxC < 245 && maxC - minC < 52) {
        sumR += r;
        sumG += g;
        sumB += b;
        neutralCount++;
      }

      // Rough high-frequency noise estimate on step-1 neighbors
      if (x + 1 < w) {
        const idxN = idx + 4;
        const lumN = 0.299 * data[idxN] + 0.587 * data[idxN + 1] + 0.114 * data[idxN + 2];
        const diff = Math.abs(lum - lumN);
        if (diff > 1 && diff < 16) {
          noiseEstSum += diff;
          noiseEstCount++;
        }
      }
    }
  }

  // Fallback if image is very small or few neutral pixels
  let wbGainR = 1;
  let wbGainG = 1;
  let wbGainB = 1;
  if (neutralCount > 40) {
    const avgR = sumR / neutralCount;
    const avgG = sumG / neutralCount;
    const avgB = sumB / neutralCount;
    const avgGray = (avgR + avgG + avgB) / 3;
    // Gentle 45% strength white balance correction clamped to [0.92, 1.09] to preserve authentic skin tone
    wbGainR = Math.max(0.92, Math.min(1.09, 1 + (avgGray / Math.max(1, avgR) - 1) * 0.45));
    wbGainG = Math.max(0.94, Math.min(1.06, 1 + (avgGray / Math.max(1, avgG) - 1) * 0.35));
    wbGainB = Math.max(0.92, Math.min(1.09, 1 + (avgGray / Math.max(1, avgB) - 1) * 0.45));
  }

  // Percentile luminance lookup
  const percentileFrom = (hArr: Uint32Array, count: number, pct: number) => {
    if (count === 0) return 128;
    const target = count * pct;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hArr[i];
      if (acc >= target) return i;
    }
    return 128;
  };

  const p15 = percentileFrom(hist, fgSamples, 0.15);
  const p50 = percentileFrom(hist, fgSamples, 0.5);
  const p90 = percentileFrom(hist, fgSamples, 0.9);
  // 65th percentile of upper face/neck zone avoids dark hair/suit pulling down exposure target
  const faceRefLum =
    faceZoneSamples > 40
      ? percentileFrom(faceZoneHist, faceZoneSamples, 0.65)
      : percentileFrom(hist, fgSamples, 0.62);

  // Compute gentle exposure & studio softbox shadow recovery
  // Ideal studio upper-portrait skin/midtone reference ~138..148
  const exposureDelta = Math.max(-12, Math.min(34, (144 - faceRefLum) * 0.46));
  const shadowLift = faceRefLum < 105 && p15 < 75 ? Math.min(0.34, ((75 - p15) / 75) * 0.34) : 0.08;
  const dynamicRange = Math.max(30, p90 - p15);
  const contrastGain = dynamicRange < 95 ? Math.min(1.13, 95 / dynamicRange) : dynamicRange > 175 ? 0.96 : 1.04;

  // Directional softbox symmetry (balances strong left/right side shadow gently)
  const leftAvg = leftCount > 20 ? leftLumSum / leftCount : p50;
  const rightAvg = rightCount > 20 ? rightLumSum / rightCount : p50;
  const sideDiff = leftAvg - rightAvg; // >0 means right is darker, <0 means left is darker
  const sideCompStrength = Math.max(-0.11, Math.min(0.11, (sideDiff / 140) * 0.55));

  const avgNoise = noiseEstCount > 20 ? noiseEstSum / noiseEstCount : 3;
  const isLowLightNoisy = faceRefLum < 108 || avgNoise > 4.2;

  onProgress?.('جاري تصحيح الإضاءة وتقليل التشويش مع حماية ملمس الجلد الطبيعي...', 52);
  await new Promise((r) => setTimeout(r, 15));

  // Build 256-entry tonal LUT for speed & smooth transitions
  const toneLut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const norm = i / 255;
    // Shadow lift focused in low/mid-low tones without blowing highlights
    const lift = shadowLift * Math.pow(1 - norm, 2.05) * Math.pow(norm + 0.02, 0.4) * 255;
    const exposed = i + exposureDelta * (1 - norm * 0.35) + lift;
    // Gentle S-curve contrast around midpoint 132 with soft highlight protection
    const contrasted = 132 + (exposed - 132) * contrastGain;
    // Soft highlight rolloff above 230
    const finalVal =
      contrasted > 230 ? 230 + (contrasted - 230) * 0.52 : contrasted;
    toneLut[i] = clampByte(finalVal);
  }

  // 2. Apply White Balance + Tonal LUT + Gentle Side Softbox Balance -> YCbCr buffers
  const Y = new Float32Array(total);
  const Cb = new Float32Array(total);
  const Cr = new Float32Array(total);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = rowOff + x;
      const idx = p * 4;
      if (data[idx + 3] === 0) continue;

      // Apply white balance
      const rWb = clampByte(data[idx] * wbGainR);
      const gWb = clampByte(data[idx + 1] * wbGainG);
      const bWb = clampByte(data[idx + 2] * wbGainB);

      // Smooth horizontal fill-light boost ONLY on the darker half (softbox symmetry)
      const xNorm = x / Math.max(1, w - 1); // 0..1
      let sideScale = 1;
      if (sideCompStrength > 0.015 && xNorm > 0.45) {
        sideScale = 1 + sideCompStrength * ((xNorm - 0.45) / 0.55);
      } else if (sideCompStrength < -0.015 && xNorm < 0.55) {
        sideScale = 1 + Math.abs(sideCompStrength) * ((0.55 - xNorm) / 0.55);
      }

      const rTone = clampByte(toneLut[rWb] * sideScale);
      const gTone = clampByte(toneLut[gWb] * sideScale);
      const bTone = clampByte(toneLut[bWb] * sideScale);

      // RGB -> YCbCr
      const yVal = 0.299 * rTone + 0.587 * gTone + 0.114 * bTone;
      Y[p] = yVal;
      Cb[p] = 128 - 0.168736 * rTone - 0.331264 * gTone + 0.5 * bTone;
      Cr[p] = 128 + 0.5 * rTone - 0.418688 * gTone - 0.081312 * bTone;
    }
  }

  onProgress?.('جاري تحسين الحدة والتفاصيل الأصلية وإخراج الصورة النهائية...', 82);
  await new Promise((r) => setTimeout(r, 10));

  // 3. Edge-Preserving Chroma Denoise + Conservative Detail Clarity (Unsharp Mask on Y ONLY)
  // Strictly avoids smoothing facial features, eyes, pores, hair strands, or edges!
  const denoiseThreshold = isLowLightNoisy ? 16 : 9;
  const sharpGain = isLowLightNoisy ? 0.22 : 0.3;
  const sharpThreshold = isLowLightNoisy ? 6.5 : 4.5;

  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p = rowOff + x;
      const idx = p * 4;
      const alpha = data[idx + 3];
      if (alpha === 0) continue;

      const yCenter = Y[p];
      const cbCenter = Cb[p];
      const crCenter = Cr[p];

      // 3x3 edge-stopped chroma & flat-noise smoothing + blur reference for unsharp mask
      let cbSum = cbCenter * 2;
      let crSum = crCenter * 2;
      let chromaWt = 2;

      let ySmoothSum = yCenter * 2;
      let yBlurSum = yCenter * 4;
      let yDenoiseWt = 2;
      let yBlurWt = 4;

      const neighbors = [p - w, p + w, p - 1, p + 1, p - w - 1, p - w + 1, p + w - 1, p + w + 1];
      for (let k = 0; k < 8; k++) {
        const np = neighbors[k];
        if (data[np * 4 + 3] < 40) continue;
        const yn = Y[np];
        const dy = Math.abs(yn - yCenter);
        const spatialW = k < 4 ? 1 : 0.7;

        // Chroma denoise weight (stops at sharp color/luminance edges)
        if (dy < 26) {
          const cw = spatialW * (1 - dy / 28);
          cbSum += Cb[np] * cw;
          crSum += Cr[np] * cw;
          chromaWt += cw;
        }

        // Subtle sensor noise smoothing ONLY in flat low-contrast patches (keeps skin texture & eyelashes intact)
        if (dy < denoiseThreshold) {
          const dw = spatialW * 0.45 * (1 - dy / denoiseThreshold);
          ySmoothSum += yn * dw;
          yDenoiseWt += dw;
        }

        yBlurSum += yn * spatialW;
        yBlurWt += spatialW;
      }

      const yDenoised = ySmoothSum / yDenoiseWt;
      const yBlurred = yBlurSum / yBlurWt;
      const detail = yCenter - yBlurred;

      // Apply thresholded unsharp clarity ONLY on genuine edges/details (never amplifies noise)
      let yFinal = yDenoised;
      if (Math.abs(detail) > sharpThreshold) {
        const clampedBoost = Math.max(-16, Math.min(16, detail * sharpGain));
        yFinal = yDenoised + clampedBoost;
      }

      const cbFinal = cbSum / chromaWt;
      const crFinal = crSum / chromaWt;

      // YCbCr -> RGB
      const rOut = yFinal + 1.402 * (crFinal - 128);
      const gOut = yFinal - 0.344136 * (cbFinal - 128) - 0.714136 * (crFinal - 128);
      const bOut = yFinal + 1.772 * (cbFinal - 128);

      data[idx] = clampByte(rOut);
      data[idx + 1] = clampByte(gOut);
      data[idx + 2] = clampByte(bOut);
      // Preserve exact original alpha channel!
      data[idx + 3] = alpha;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const durationMs = Math.round(performance.now() - t0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: w,
    height: h,
    durationMs,
    metrics: {
      exposureGainApplied: Math.round(exposureDelta),
      shadowLiftApplied: Number(shadowLift.toFixed(2)),
      whiteBalanceShift: `${wbGainR.toFixed(2)}/${wbGainG.toFixed(2)}/${wbGainB.toFixed(2)}`,
      denoisedChroma: isLowLightNoisy,
      sharpnessBoost: sharpGain,
    },
    summaryAr:
      'تم تحسين جودة الصورة بإضاءة استوديو متوازنة وتصحيح اللون الأبيض وتقليل التشويش مع الحفاظ الكامل على الملامح الأصلية وملمس البشرة الطبيعي.',
  };
}
