import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BookmarkCheck,
  Camera,
  Check,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Grid,
  ImagePlus,
  Lock,
  Printer,
  RotateCcw,
  RotateCw,
  Save,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  User,
  Wand2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  LayerCrop,
  LayerId,
  OutfitTemplate,
  SmartBlendResponse,
  StudioBackground,
  StudioLayer,
} from '../types/studio';
import {
  compressImageForAI,
  fileToDataUrl,
  loadImage,
  renderCompositeCanvas,
} from '../utils/imageProcessing';
import { removeBackgroundStage1 } from '../utils/portraitSegmentation';
import { enhanceStudioQualityStage2 } from '../utils/studioQualityEnhancer';
import { getBuiltInOutfits } from '../utils/outfitLibrary';
import {
  getSavedScaleForOutfitSync,
  resolveOutfitKey,
} from '../utils/outfitPreferences';
import { WorkspaceCanvas } from './WorkspaceCanvas';
import { CompareEngineMode, SmartBlendCompareModal } from './SmartBlendCompareModal';

interface WorkspaceViewProps {
  canvasWidth: number;
  canvasHeight: number;
  background: StudioBackground;
  onChangeBackground: (bg: StudioBackground) => void;
  personLayer: StudioLayer;
  outfitLayer: StudioLayer;
  personImg: HTMLImageElement | null;
  outfitImg: HTMLImageElement | null;
  selectedLayerId: LayerId;
  onSelectLayer: (id: LayerId) => void;
  onChangeLayerLive: (id: LayerId, updater: (layer: StudioLayer) => StudioLayer) => void;
  onCommitLayerUpdate: (id: LayerId, updater: (layer: StudioLayer) => StudioLayer) => void;
  onApplySmartBlendResult: (nextPerson: StudioLayer, nextOutfit: StudioLayer, nextBg: StudioBackground) => void;
  onCommitHistory: () => void;
  onSwapLayerOrder: () => void;
  onResetLayer: (id: LayerId) => void;
  onOpen4RPrintFromComposite: () => void;
  onSwitchToCamera: () => void;
  defaultOutfitSrc: string | null;
  onSetDefaultOutfit: (dataUrl: string | null, name?: string) => void;
  outfitScales: Record<string, number>;
  customOutfits: OutfitTemplate[];
  hiddenBuiltInIds: string[];
  onSaveOutfitScale: (dataUrl: string, scale: number) => void;
  onAddCustomOutfit: (dataUrl: string, fileName: string) => void;
  onDeleteOutfit: (target: { id?: string; dataUrl: string; name?: string; isCustom?: boolean }) => void;
  onClearOutfitFromWorkspace: () => void;
  onClearPersonFromWorkspace: () => void;
  onRestoreBuiltInOutfits: () => void;
  isOnline: boolean;
  onNotify: (type: 'info' | 'success' | 'warning' | 'error', message: string) => void;
}

const BACKGROUNDS: Array<{ id: StudioBackground; label: string; swatch: string }> = [
  { id: 'white', label: 'أبيض استوديو', swatch: '#FFFFFF' },
  { id: 'blue', label: 'أزرق سماوي', swatch: '#E0EEFF' },
  { id: 'gray', label: 'رمادي ناعم', swatch: '#E5E7EB' },
  { id: 'transparent', label: 'شفاف', swatch: 'transparent' },
];

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  canvasWidth,
  canvasHeight,
  background,
  onChangeBackground,
  personLayer,
  outfitLayer,
  personImg,
  outfitImg,
  selectedLayerId,
  onSelectLayer,
  onChangeLayerLive,
  onCommitLayerUpdate,
  onApplySmartBlendResult,
  onCommitHistory,
  onSwapLayerOrder,
  onResetLayer,
  onOpen4RPrintFromComposite,
  onSwitchToCamera,
  defaultOutfitSrc,
  onSetDefaultOutfit,
  outfitScales,
  customOutfits,
  hiddenBuiltInIds,
  onSaveOutfitScale,
  onAddCustomOutfit,
  onDeleteOutfit,
  onClearOutfitFromWorkspace,
  onClearPersonFromWorkspace,
  onRestoreBuiltInOutfits,
  isOnline,
  onNotify,
}) => {
  const personInputRef = useRef<HTMLInputElement | null>(null);
  const outfitInputRef = useRef<HTMLInputElement | null>(null);

  const [showGuideOverlay, setShowGuideOverlay] = useState(true);
  const [showOutfitDrawer, setShowOutfitDrawer] = useState(false);
  const [cropModeLayerId, setCropModeLayerId] = useState<LayerId | null>(null);
  const [aiBusy, setAiBusy] = useState<'instant' | 'blend' | 'bg' | 'quality' | null>(null);
  const [progressState, setProgressState] = useState<{ label: string; pct: number } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'person-workspace' }
    | { kind: 'outfit-workspace' }
    | { kind: 'outfit-library'; outfit: OutfitTemplate }
    | null
  >(null);
  const [pendingBlend, setPendingBlend] = useState<{
    beforeDataUrl: string;
    afterDataUrl: string;
    nextPerson: StudioLayer;
    nextOutfit: StudioLayer;
    nextBg: StudioBackground;
    summaryAr: string;
    engineMode: CompareEngineMode;
  } | null>(null);

  const builtInOutfits = useMemo(() => getBuiltInOutfits(), []);
  const availableOutfits = useMemo(
    () => [
      ...customOutfits,
      ...builtInOutfits.filter((o) => !hiddenBuiltInIds.includes(o.id)),
    ],
    [builtInOutfits, customOutfits, hiddenBuiltInIds]
  );

  const activeLayer = selectedLayerId === 'person' ? personLayer : outfitLayer;
  const isCurrentOutfitDefault = Boolean(outfitLayer.src && defaultOutfitSrc === outfitLayer.src);
  const savedScaleForCurrentOutfit = useMemo(
    () => getSavedScaleForOutfitSync(outfitLayer.src, customOutfits, outfitScales),
    [outfitLayer.src, customOutfits, outfitScales]
  );
  const isCurrentScaleSaved =
    savedScaleForCurrentOutfit !== null &&
    Math.abs(savedScaleForCurrentOutfit - outfitLayer.transform.scale) < 0.005;

  const hasProcessedPerson = Boolean(
    personLayer.src &&
      personLayer.originalSrc &&
      personLayer.originalSrc !== personLayer.src
  );

  const handleImportFile = async (id: LayerId, file: File) => {
    try {
      const dataUrl = await fileToDataUrl(file);
      const img = await loadImage(dataUrl);
      if (id === 'outfit') {
        onAddCustomOutfit(dataUrl, file.name);
      }
      const restoredScale =
        id === 'outfit'
          ? getSavedScaleForOutfitSync(dataUrl, customOutfits, outfitScales) ?? 0.92
          : 1;

      onCommitLayerUpdate(id, (prev) => ({
        ...prev,
        src: dataUrl,
        ...(id === 'person'
          ? {
              originalSrc: dataUrl,
              processingState: { bgRemoved: false, qualityEnhanced: false },
            }
          : {}),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        visible: true,
        crop: null,
        transform: {
          ...prev.transform,
          x: canvasWidth / 2,
          y: id === 'person' ? canvasHeight * 0.44 : canvasHeight * 0.68,
          scale: restoredScale,
          rotation: 0,
        },
      }));
      onSelectLayer(id);
      onNotify('success', id === 'person' ? 'تم استيراد صورة الشخص بنجاح.' : 'تم استيراد الزي بنجاح.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحميل الصورة.');
    }
  };

  const handleSelectBuiltInOutfit = async (dataUrl: string, name: string) => {
    try {
      const img = await loadImage(dataUrl);
      const savedScale = getSavedScaleForOutfitSync(dataUrl, customOutfits, outfitScales);
      const appliedScale = savedScale ?? 0.95;

      onCommitLayerUpdate('outfit', (prev) => ({
        ...prev,
        src: dataUrl,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        visible: true,
        crop: null,
        transform: {
          ...prev.transform,
          x: canvasWidth / 2,
          y: canvasHeight * 0.69,
          scale: appliedScale,
          rotation: 0,
          opacity: 1,
          flipX: false,
        },
      }));
      onSelectLayer('outfit');
      setShowOutfitDrawer(false);
      onNotify(
        'success',
        savedScale !== null
          ? `تم تطبيق «${name}» بالحجم المحفوظ (${Math.round(savedScale * 100)}%).`
          : `تم تطبيق «${name}» على طبقة الزي.`
      );
    } catch {
      onNotify('error', 'تعذر تحميل الزي المختار.');
    }
  };

  /**
   * Stage 1: Accurate Portrait Background Removal -> True Alpha Transparent PNG
   * Preserves 100% of original face, hair, ears, neck, and shoulders pixels.
   */
  const handleRemoveBackgroundStage1 = async () => {
    if (!personLayer.src || !personImg) {
      onNotify('warning', 'يرجى استيراد صورة الشخص أولاً قبل تشغيل إزالة الخلفية.');
      return;
    }

    setAiBusy('bg');
    setProgressState({ label: 'جاري تهيئة محرك عزل الخلفية الدقيق...', pct: 12 });

    try {
      const sourceForStage1 = personLayer.originalSrc
        ? await loadImage(personLayer.originalSrc)
        : personImg;

      const result = await removeBackgroundStage1(sourceForStage1, (label, pct) => {
        setProgressState({ label, pct });
      });

      const nextImg = await loadImage(result.dataUrl);

      const nextPerson: StudioLayer = {
        ...personLayer,
        src: result.dataUrl,
        originalSrc: personLayer.originalSrc ?? personLayer.src,
        processingState: {
          ...personLayer.processingState,
          bgRemoved: true,
        },
        naturalWidth: nextImg.naturalWidth,
        naturalHeight: nextImg.naturalHeight,
        visible: true,
      };

      const engineLabel =
        result.engineUsed === 'mediapipe-multiclass'
          ? 'MediaPipe Multiclass Portrait Mask'
          : result.engineUsed === 'mediapipe-binary'
          ? 'MediaPipe Neural Segmentation'
          : result.engineUsed === 'server-gemini-mask'
          ? 'Gemini Spatial Mask'
          : 'Local Edge Matting';

      setPendingBlend({
        beforeDataUrl: personLayer.originalSrc ?? personLayer.src,
        afterDataUrl: result.dataUrl,
        nextPerson,
        nextOutfit: outfitLayer,
        nextBg: background,
        engineMode: 'bg-removal',
        summaryAr: `تم فصل الخلفية إلى PNG شفاف خلال ${(result.durationMs / 1000).toFixed(2)} ثانية (${engineLabel}) مع الحفاظ التام على ملامح الوجه والشعر والأذنين والرقبة.`,
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر عزل الخلفية لهذه الصورة.');
    } finally {
      setAiBusy(null);
      setProgressState(null);
    }
  };

  /**
   * Stage 2: Independent Conservative Studio Quality Enhancement
   * Enhances exposure, white balance, contrast, chroma noise, and detail clarity without altering facial identity or skin texture.
   */
  const handleEnhanceQualityStage2 = async () => {
    if (!personLayer.src || !personImg) {
      onNotify('warning', 'يرجى استيراد صورة الشخص أولاً قبل تحسين الجودة.');
      return;
    }

    setAiBusy('quality');
    setProgressState({ label: 'جاري تحليل الإضاءة وتوازن اللون الأبيض...', pct: 18 });

    try {
      const result = await enhanceStudioQualityStage2(personImg, (label, pct) => {
        setProgressState({ label, pct });
      });

      const nextImg = await loadImage(result.dataUrl);

      const nextPerson: StudioLayer = {
        ...personLayer,
        src: result.dataUrl,
        originalSrc: personLayer.originalSrc ?? personLayer.src,
        processingState: {
          ...personLayer.processingState,
          qualityEnhanced: true,
        },
        naturalWidth: nextImg.naturalWidth,
        naturalHeight: nextImg.naturalHeight,
        visible: true,
        filters: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          sharpness: personLayer.filters.sharpness,
        },
      };

      setPendingBlend({
        beforeDataUrl: personLayer.src,
        afterDataUrl: result.dataUrl,
        nextPerson,
        nextOutfit: outfitLayer,
        nextBg: background,
        engineMode: 'quality',
        summaryAr: `${result.summaryAr} (خلال ${(result.durationMs / 1000).toFixed(2)} ثانية).`,
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحسين جودة الصورة.');
    } finally {
      setAiBusy(null);
      setProgressState(null);
    }
  };

  /**
   * Instant Two-Stage Studio Merge (Stage 1 Background Removal -> Stage 2 Quality Polish -> White Studio Preview)
   */
  const handleInstantStudioMerge = async () => {
    if (!personLayer.src || !personImg) {
      onNotify('warning', 'يرجى استيراد صورة الشخص أولاً قبل تنفيذ الدمج الفوري.');
      return;
    }

    setAiBusy('instant');
    setProgressState({ label: 'المرحلة 1: جاري عزل الخلفية بدقة كاملة...', pct: 20 });

    try {
      const t0 = performance.now();
      const sourceImg = personLayer.originalSrc
        ? await loadImage(personLayer.originalSrc)
        : personImg;

      const stage1 = await removeBackgroundStage1(sourceImg, (label, pct) => {
        setProgressState({ label: `المرحلة 1: ${label}`, pct: Math.round(pct * 0.55) });
      });
      const cutoutImg = await loadImage(stage1.dataUrl);

      setProgressState({ label: 'المرحلة 2: جاري تحسين الإضاءة وجودة الاستوديو...', pct: 68 });
      const stage2 = await enhanceStudioQualityStage2(cutoutImg, (label, pct) => {
        setProgressState({ label: `المرحلة 2: ${label}`, pct: 55 + Math.round(pct * 0.38) });
      });
      const finalPersonImg = await loadImage(stage2.dataUrl);

      const nextPerson: StudioLayer = {
        ...personLayer,
        src: stage2.dataUrl,
        originalSrc: personLayer.originalSrc ?? personLayer.src,
        processingState: { bgRemoved: true, qualityEnhanced: true },
        naturalWidth: finalPersonImg.naturalWidth,
        naturalHeight: finalPersonImg.naturalHeight,
        visible: true,
        filters: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          sharpness: personLayer.filters.sharpness,
        },
      };

      const nextOutfit: StudioLayer = {
        ...outfitLayer,
        visible: true,
        filters: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          sharpness: outfitLayer.filters.sharpness,
        },
      };

      setProgressState({ label: 'جاري تجهيز معاينة (قبل / بعد)...', pct: 96 });

      const beforeCanvas = renderCompositeCanvas(
        personLayer,
        outfitLayer,
        personImg,
        outfitImg,
        background,
        canvasWidth,
        canvasHeight,
        0.7
      );

      const afterCanvas = renderCompositeCanvas(
        nextPerson,
        nextOutfit,
        finalPersonImg,
        outfitImg,
        'white',
        canvasWidth,
        canvasHeight,
        0.7
      );

      const elapsedMs = Math.max(120, Math.round(performance.now() - t0));

      setPendingBlend({
        beforeDataUrl: beforeCanvas.toDataURL('image/jpeg', 0.92),
        afterDataUrl: afterCanvas.toDataURL('image/jpeg', 0.92),
        nextPerson,
        nextOutfit,
        nextBg: 'white',
        engineMode: 'instant',
        summaryAr: `تم عزل الخلفية وتحسين إضاءة الاستوديو على المرحلتين خلال ${(elapsedMs / 1000).toFixed(2)} ثانية مع بقاء طبقة الزي مستقلة وقابلة للتعديل.`,
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إتمام معالجة الاستوديو.');
    } finally {
      setAiBusy(null);
      setProgressState(null);
    }
  };

  /**
   * Optional Cloud AI Collar Alignment + Stage 1 Cutout
   */
  const handleSmartBlendAI = async () => {
    if (!isOnline) {
      onNotify(
        'warning',
        'الجهاز غير متصل بالإنترنت: المحاذاة السحابية AI تتطلب اتصالاً بالإنترنت. يمكنك استخدام «إزالة الخلفية» و«تحسين الجودة» محلياً بدون إنترنت!'
      );
      return;
    }
    if (!personLayer.src || !outfitLayer.src || !personImg || !outfitImg) {
      onNotify('warning', 'يرجى استيراد صورة الشخص واختيار الزي أولاً قبل تشغيل الدمج بالذكاء الاصطناعي.');
      return;
    }

    setAiBusy('blend');
    setProgressState({ label: 'جاري ضغط نسخة خفيفة (1024px) للرفع السريع...', pct: 22 });

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 24000);

    try {
      const pCompressed = compressImageForAI(personImg, 1024, 0.8, false);
      const oCompressed = compressImageForAI(outfitImg, 1024, 0.85, true);

      setProgressState({ label: 'جاري محاذاة فتحة الزي والرقبة عبر Gemini AI...', pct: 52 });

      const res = await fetch('/api/ai/smart-blend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personImageBase64: pCompressed.base64,
          personMimeType: pCompressed.mimeType,
          outfitImageBase64: oCompressed.base64,
          outfitMimeType: oCompressed.mimeType,
        }),
        signal: controller.signal,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'فشلت عملية المحاذاة عبر Gemini AI.');
      }

      setProgressState({ label: 'جاري عزل الخلفية بدقة كاملة دون المساس بالوجه أو الرقبة...', pct: 78 });

      const plan = data as SmartBlendResponse;
      const sourceImg = personLayer.originalSrc
        ? await loadImage(personLayer.originalSrc)
        : personImg;
      const stage1 = await removeBackgroundStage1(sourceImg);
      const cutoutImg = await loadImage(stage1.dataUrl);

      const pFitScale = Math.min(
        (canvasWidth * 0.72) / cutoutImg.naturalWidth,
        (canvasHeight * 0.72) / cutoutImg.naturalHeight
      );
      const pDispW = cutoutImg.naturalWidth * pFitScale * personLayer.transform.scale;
      const pDispH = cutoutImg.naturalHeight * pFitScale * personLayer.transform.scale;

      const neckXCanvas =
        personLayer.transform.x + (plan.neckCenterXRatio - 0.5) * pDispW;
      const neckYCanvas =
        personLayer.transform.y + (plan.neckBaseYRatio - 0.5) * pDispH;
      const targetShoulderPx = Math.max(120, plan.shoulderWidthRatio * pDispW);

      const oFitScale = Math.min(
        (canvasWidth * 0.72) / outfitImg.naturalWidth,
        (canvasHeight * 0.72) / outfitImg.naturalHeight
      );
      const oBaseW = outfitImg.naturalWidth * oFitScale;
      const oBaseH = outfitImg.naturalHeight * oFitScale;

      const desiredOutfitScale = Math.max(
        0.35,
        Math.min(2.5, (targetShoulderPx * 1.18) / oBaseW)
      );
      const outfitHeightPx = oBaseH * desiredOutfitScale;
      const collarOffsetFromCenter = (0.21 - 0.5) * outfitHeightPx;
      const targetOutfitY = neckYCanvas - collarOffsetFromCenter;

      const nextPerson: StudioLayer = {
        ...personLayer,
        src: stage1.dataUrl,
        originalSrc: personLayer.originalSrc ?? personLayer.src,
        processingState: { ...personLayer.processingState, bgRemoved: true },
        naturalWidth: cutoutImg.naturalWidth,
        naturalHeight: cutoutImg.naturalHeight,
        visible: true,
        filters: {
          ...personLayer.filters,
          brightness: Math.round(Math.max(95, Math.min(112, plan.personBrightness || 104))),
          contrast: Math.round(Math.max(96, Math.min(108, plan.personContrast || 102))),
          saturation: Math.round(Math.max(95, Math.min(106, plan.personSaturation || 100))),
        },
      };

      const nextOutfit: StudioLayer = {
        ...outfitLayer,
        visible: true,
        transform: {
          ...outfitLayer.transform,
          x: Math.round(neckXCanvas),
          y: Math.round(targetOutfitY),
          scale: Number(desiredOutfitScale.toFixed(2)),
          rotation: Math.round(Math.max(-10, Math.min(10, plan.headTiltDeg || 0))),
        },
        filters: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          sharpness: outfitLayer.filters.sharpness,
        },
      };

      const beforeCanvas = renderCompositeCanvas(
        personLayer,
        outfitLayer,
        personImg,
        outfitImg,
        background,
        canvasWidth,
        canvasHeight,
        0.7
      );

      const afterCanvas = renderCompositeCanvas(
        nextPerson,
        nextOutfit,
        cutoutImg,
        outfitImg,
        'white',
        canvasWidth,
        canvasHeight,
        0.7
      );

      setPendingBlend({
        beforeDataUrl: beforeCanvas.toDataURL('image/jpeg', 0.92),
        afterDataUrl: afterCanvas.toDataURL('image/jpeg', 0.92),
        nextPerson,
        nextOutfit,
        nextBg: 'white',
        engineMode: 'ai',
        summaryAr:
          plan.summaryAr ||
          'تمت محاذاة الياقة بالذكاء الاصطناعي وعزل الخلفية مع الحفاظ التام على الوجه والرقبة.',
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بالخادم. يمكنك استخدام «إزالة الخلفية» و«تحسين الجودة» محلياً بسرعة عالية.'
          : err instanceof Error
          ? err.message
          : 'تعذر الاتصال بخدمة Gemini AI.';
      onNotify('error', msg);
    } finally {
      window.clearTimeout(timer);
      setAiBusy(null);
      setProgressState(null);
    }
  };

  const handleOpenBeforeAfterCompare = () => {
    if (!personLayer.src || !personLayer.originalSrc) {
      onNotify('info', 'نفّذ إزالة الخلفية أو تحسين الجودة أولاً لمعاينة النتيجة قبل وبعد.');
      return;
    }
    setPendingBlend({
      beforeDataUrl: personLayer.originalSrc,
      afterDataUrl: personLayer.src,
      nextPerson: personLayer,
      nextOutfit: outfitLayer,
      nextBg: background,
      engineMode: personLayer.processingState?.qualityEnhanced ? 'quality' : 'bg-removal',
      summaryAr: 'مقارنة مباشرة بين الصورة الأصلية المحفوظة والنتيجة الحالية.',
    });
  };

  const handleRestoreOriginalPerson = async () => {
    if (!personLayer.originalSrc) return;
    try {
      const origImg = await loadImage(personLayer.originalSrc);
      onCommitLayerUpdate('person', (prev) => ({
        ...prev,
        src: personLayer.originalSrc!,
        naturalWidth: origImg.naturalWidth,
        naturalHeight: origImg.naturalHeight,
        processingState: { bgRemoved: false, qualityEnhanced: false },
        filters: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 },
      }));
      onNotify('success', 'تمت استعادة الصورة الأصلية للشخص دون أي فقدان.');
    } catch {
      onNotify('error', 'تعذر استعادة الصورة الأصلية.');
    }
  };

  const nudgeActiveLayer = (dx: number, dy: number) => {
    if (activeLayer.locked) return;
    onCommitLayerUpdate(activeLayer.id, (l) => ({
      ...l,
      transform: { ...l.transform, x: l.transform.x + dx, y: l.transform.y + dy },
    }));
  };

  const stepScaleActiveLayer = (delta: number) => {
    if (activeLayer.locked || !activeLayer.src) return;
    onCommitLayerUpdate(activeLayer.id, (l) => ({
      ...l,
      transform: {
        ...l.transform,
        scale: Number(Math.max(0.2, Math.min(3, l.transform.scale + delta)).toFixed(2)),
      },
    }));
  };

  const stepRotateActiveLayer = (deltaDeg: number) => {
    if (activeLayer.locked || !activeLayer.src) return;
    onCommitLayerUpdate(activeLayer.id, (l) => {
      let next = l.transform.rotation + deltaDeg;
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      return {
        ...l,
        transform: { ...l.transform, rotation: next },
      };
    });
  };

  const handleFinishCrop = (id: LayerId, crop: LayerCrop | null) => {
    onCommitLayerUpdate(id, (l) => ({ ...l, crop }));
    setCropModeLayerId(null);
    onNotify('info', crop ? 'تم قص الطبقة بنجاح.' : 'تمت استعادة كامل أبعاد الطبقة.');
  };

  return (
    <div className="mx-auto max-w-[1600px] px-3 sm:px-5 py-4">
      <input
        ref={personInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportFile('person', f);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={outfitInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportFile('outfit', f);
          e.currentTarget.value = '';
        }}
      />

      {/* Top Studio Action Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => personInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3.5 py-2 text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
          >
            <ImagePlus className="h-4 w-4 shrink-0" />
            <span>استيراد صورة الشخص</span>
          </button>

          <button
            type="button"
            onClick={() => setShowOutfitDrawer((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              showOutfitDrawer
                ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                : 'border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Shirt className="h-4 w-4 shrink-0" />
            <span>اختيار زي جاهز</span>
          </button>

          <button
            type="button"
            onClick={() => outfitInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 px-3 py-2 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>استيراد زي PNG</span>
          </button>

          <div className="hidden sm:block h-6 w-px bg-zinc-200 dark:bg-zinc-800 mx-0.5" />

          <button
            type="button"
            onClick={handleRemoveBackgroundStage1}
            disabled={aiBusy !== null}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 px-3 py-2 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Eraser className="h-3.5 w-3.5 shrink-0" />
            <span>{aiBusy === 'bg' ? 'جاري العزل...' : 'إزالة الخلفية'}</span>
          </button>

          <button
            type="button"
            onClick={handleEnhanceQualityStage2}
            disabled={aiBusy !== null}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 px-3 py-2 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5 shrink-0" />
            <span>{aiBusy === 'quality' ? 'جاري التحسين...' : 'تحسين جودة الصورة'}</span>
          </button>

          <button
            type="button"
            onClick={handleInstantStudioMerge}
            disabled={aiBusy !== null}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 px-3 py-2 text-xs font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>{aiBusy === 'instant' ? 'جاري الدمج...' : 'الدمج الفوري (المرحلتين)'}</span>
          </button>

          <button
            type="button"
            onClick={handleSmartBlendAI}
            disabled={aiBusy !== null}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 px-3 py-2 text-xs font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>{aiBusy === 'blend' ? 'جاري المحاذاة AI...' : 'محاذاة الزي AI'}</span>
          </button>

          {hasProcessedPerson && (
            <>
              <button
                type="button"
                onClick={handleOpenBeforeAfterCompare}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 px-3 py-2 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>معاينة قبل وبعد</span>
              </button>
              <button
                type="button"
                onClick={handleRestoreOriginalPerson}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 px-3 py-2 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>استعادة الأصلية</span>
              </button>
            </>
          )}
        </div>

        {/* Instant Print Modal Trigger */}
        <button
          type="button"
          onClick={onOpen4RPrintFromComposite}
          className="flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
        >
          <Printer className="h-4 w-4 shrink-0" />
          <span>طباعة 8 صور (4R)</span>
        </button>
      </div>

      {/* Fast Clear Progress Indicator during Instant Merge or Fast AI Polish */}
      {progressState && (
        <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200">
            <span>{progressState.label}</span>
            <span className="font-mono-num">{progressState.pct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-amber-200/70 dark:bg-amber-900/60 overflow-hidden">
            <div
              className="h-full rounded-full bg-amber-600 transition-all duration-200"
              style={{ width: `${progressState.pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Collapsible Transparent PNG Outfits Drawer */}
      {showOutfitDrawer && (
        <div className="mb-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
              مكتبة الأزياء الرسمية (PNG شفافة تعمل بدون إنترنت)
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              {outfitLayer.src && (
                <button
                  type="button"
                  onClick={() =>
                    onSetDefaultOutfit(
                      isCurrentOutfitDefault ? null : outfitLayer.src,
                      'الزي الحالي'
                    )
                  }
                  className="flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <BookmarkCheck className="h-3.5 w-3.5" />
                  <span>
                    {isCurrentOutfitDefault ? 'إزالة التعيين كافتراضي' : 'حفظ الزي الحالي كافتراضي'}
                  </span>
                </button>
              )}
              {hiddenBuiltInIds.length > 0 && (
                <button
                  type="button"
                  onClick={onRestoreBuiltInOutfits}
                  className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  استعادة الأزياء الافتراضية ({hiddenBuiltInIds.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => outfitInputRef.current?.click()}
                className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:underline cursor-pointer"
              >
                + رفع زي مخصص
              </button>
            </div>
          </div>

          {availableOutfits.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-5 text-center">
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                لا توجد أزياء محفوظة في المكتبة حالياً.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {hiddenBuiltInIds.length > 0 && (
                  <button
                    type="button"
                    onClick={onRestoreBuiltInOutfits}
                    className="rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 cursor-pointer"
                  >
                    استعادة الأزياء الجاهزة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => outfitInputRef.current?.click()}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  + رفع زي PNG
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {availableOutfits.map((outfit) => {
                const isDefault = defaultOutfitSrc === outfit.dataUrl;
                const key = resolveOutfitKey(outfit.dataUrl, customOutfits);
                const savedScale = key ? outfitScales[key] : undefined;
                return (
                  <div
                    key={outfit.id}
                    className="group relative flex flex-col justify-between rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-2.5 text-center hover:border-amber-500 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectBuiltInOutfit(outfit.dataUrl, outfit.name)}
                      className="w-full cursor-pointer"
                    >
                      <div className="relative h-24 w-full flex items-center justify-center rounded-md studio-checkerboard overflow-hidden p-1">
                        <img
                          src={outfit.dataUrl}
                          alt={outfit.name}
                          className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform"
                        />
                        {typeof savedScale === 'number' && (
                          <span className="absolute bottom-1 left-1 rounded bg-zinc-900/80 px-1.5 py-0.5 text-[10px] font-mono-num font-bold text-amber-300">
                            {Math.round(savedScale * 100)}%
                          </span>
                        )}
                      </div>
                      <span className="mt-2 block text-xs font-bold text-zinc-900 dark:text-zinc-100 line-clamp-1">
                        {outfit.name}
                      </span>
                      <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1">
                        {outfit.category}
                      </span>
                    </button>
                    <div className="mt-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectBuiltInOutfit(outfit.dataUrl, outfit.name);
                          onSetDefaultOutfit(isDefault ? null : outfit.dataUrl, outfit.name);
                        }}
                        className={`flex-1 rounded-md py-1 px-1.5 text-[10px] font-bold transition-colors cursor-pointer ${
                          isDefault
                            ? 'bg-amber-600 text-white'
                            : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-amber-600 hover:text-white'
                        }`}
                      >
                        {isDefault ? 'افتراضي ✓' : 'تعيين كافتراضي'}
                      </button>
                      <button
                        type="button"
                        title={`حذف ${outfit.name}`}
                        aria-label={`حذف ${outfit.name}`}
                        onClick={() => setPendingDelete({ kind: 'outfit-library', outfit })}
                        className="flex items-center justify-center rounded-md border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-1.5 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Split Studio Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Canvas Viewport + Bottom 3 Quick Layer Icons & Touch Controls */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-3">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-3 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 dark:border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  الطبقة النشطة: {activeLayer.name}
                </span>
                <span aria-hidden="true">·</span>
                <span>تحكم باللمس والماوس أو بالأزرار السفلية</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowGuideOverlay((v) => !v)}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                    showGuideOverlay
                      ? 'border-amber-500/50 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Grid className="h-3.5 w-3.5" />
                  <span>دليل المحاذاة</span>
                </button>
                <button
                  type="button"
                  onClick={onSwitchToCamera}
                  className="rounded-md border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  التقاط بالكاميرا
                </button>
              </div>
            </div>

            <WorkspaceCanvas
              canvasWidth={canvasWidth}
              canvasHeight={canvasHeight}
              background={background}
              personLayer={personLayer}
              outfitLayer={outfitLayer}
              personImg={personImg}
              outfitImg={outfitImg}
              selectedLayerId={selectedLayerId}
              onSelectLayer={onSelectLayer}
              onChangeLayerLive={onChangeLayerLive}
              onCommitHistory={onCommitHistory}
              showGuideOverlay={showGuideOverlay}
              cropModeLayerId={cropModeLayerId}
              onFinishCrop={handleFinishCrop}
              onCancelCrop={() => setCropModeLayerId(null)}
            />

            {/* Bottom Merged-Layer Bar: 3 Core Icons (الصورة، الزي، دمج بالذكاء الاصطناعي) + Quick Touch Controls */}
            <div className="mt-3 pt-3 border-t border-zinc-200/80 dark:border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              {/* 3 Quick Layer/AI Icons */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onSelectLayer('person');
                    if (!personLayer.src) personInputRef.current?.click();
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold border transition-colors cursor-pointer ${
                    selectedLayerId === 'person'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <User className="h-3.5 w-3.5 shrink-0" />
                  <span>الصورة</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSelectLayer('outfit');
                    if (!outfitLayer.src) setShowOutfitDrawer(true);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold border transition-colors cursor-pointer ${
                    selectedLayerId === 'outfit'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Shirt className="h-3.5 w-3.5 shrink-0" />
                  <span>الزي</span>
                </button>

                <button
                  type="button"
                  onClick={handleInstantStudioMerge}
                  disabled={aiBusy !== null}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 px-2.5 py-2 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {aiBusy === 'instant' ? 'جاري...' : 'دمج بالذكاء الاصطناعي'}
                  </span>
                </button>
              </div>

              {/* Bottom Touch Controls for Active Layer */}
              <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1">
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => nudgeActiveLayer(0, -8)}
                  title="تحريك للأعلى"
                  aria-label="تحريك للأعلى"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => nudgeActiveLayer(0, 8)}
                  title="تحريك للأسفل"
                  aria-label="تحريك للأسفل"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => nudgeActiveLayer(8, 0)}
                  title="تحريك لليمين"
                  aria-label="تحريك لليمين"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => nudgeActiveLayer(-8, 0)}
                  title="تحريك لليسار"
                  aria-label="تحريك لليسار"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>

                <div className="h-5 w-px bg-zinc-200 dark:bg-zinc-800 mx-0.5" />

                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => stepScaleActiveLayer(0.06)}
                  title="تكبير الطبقة"
                  aria-label="تكبير"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => stepScaleActiveLayer(-0.06)}
                  title="تصغير الطبقة"
                  aria-label="تصغير"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => stepRotateActiveLayer(-3)}
                  title="تدوير عكس عقارب الساعة"
                  aria-label="تدوير يسار"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!activeLayer.src || activeLayer.locked}
                  onClick={() => stepRotateActiveLayer(3)}
                  title="تدوير مع عقارب الساعة"
                  aria-label="تدوير يمين"
                  className="h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                >
                  <RotateCw className="h-4 w-4" />
                </button>

                {selectedLayerId === 'outfit' && outfitLayer.src && (
                  <button
                    type="button"
                    onClick={() =>
                      onSaveOutfitScale(outfitLayer.src!, outfitLayer.transform.scale)
                    }
                    title="حفظ مقاس الزي لاستعادته تلقائياً"
                    className={`h-9 flex items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                      isCurrentScaleSaved
                        ? 'border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                        : 'border-amber-500/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                    }`}
                  >
                    <Save className="h-3.5 w-3.5 shrink-0" />
                    <span>حفظ حجم الزي</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Independent Layer Inspector & Offline Adjustments (4/5 columns on lg) */}
        <aside className="lg:col-span-5 xl:col-span-4 space-y-4">
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-3.5">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                الطبقات المستقلة
              </h2>
              <button
                type="button"
                onClick={onSwapLayerOrder}
                className="flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <ArrowUpDown className="h-3 w-3" />
                <span>تبديل الترتيب</span>
              </button>
            </div>

            <div className="space-y-2">
              {[outfitLayer, personLayer]
                .sort((a, b) => b.zIndex - a.zIndex)
                .map((layer) => {
                  const isSelected = selectedLayerId === layer.id;
                  return (
                    <div
                      key={layer.id}
                      onClick={() => onSelectLayer(layer.id)}
                      className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/25'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-10 w-10 rounded-md border border-zinc-200 dark:border-zinc-700 studio-checkerboard flex items-center justify-center overflow-hidden shrink-0">
                          {layer.src ? (
                            <img
                              src={layer.src}
                              alt={layer.name}
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <span className="text-[10px] text-zinc-400">فارغ</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {layer.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {layer.id === 'person' ? 'الطبقة 1' : 'الطبقة 2'} ·{' '}
                            {layer.zIndex === 2 ? 'في المقدمة' : 'في الخلف'}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          title={layer.visible ? 'إخفاء الطبقة' : 'إظهار الطبقة'}
                          onClick={() =>
                            onCommitLayerUpdate(layer.id, (l) => ({ ...l, visible: !l.visible }))
                          }
                          className="rounded-md p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          {layer.visible ? (
                            <Eye className="h-4 w-4" />
                          ) : (
                            <EyeOff className="h-4 w-4 text-zinc-400" />
                          )}
                        </button>
                        <button
                          type="button"
                          title={layer.locked ? 'إلغاء قفل الطبقة' : 'قفل الطبقة'}
                          onClick={() =>
                            onCommitLayerUpdate(layer.id, (l) => ({ ...l, locked: !l.locked }))
                          }
                          className={`rounded-md p-1.5 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer ${
                            layer.locked
                              ? 'text-red-500'
                              : 'text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          {layer.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                        </button>
                        {layer.src && (
                          <button
                            type="button"
                            title={
                              layer.id === 'person'
                                ? 'حذف صورة الشخص'
                                : 'حذف الزي من مساحة العمل'
                            }
                            aria-label={
                              layer.id === 'person'
                                ? 'حذف صورة الشخص'
                                : 'حذف الزي من مساحة العمل'
                            }
                            onClick={() =>
                              setPendingDelete({
                                kind:
                                  layer.id === 'person'
                                    ? 'person-workspace'
                                    : 'outfit-workspace',
                              })
                            }
                            className="rounded-md p-1.5 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="mt-3 pt-3 border-t border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                خلفية الصورة:
              </span>
              <div className="flex items-center gap-1.5">
                {BACKGROUNDS.map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    title={bg.label}
                    onClick={() => onChangeBackground(bg.id)}
                    className={`h-7 w-7 rounded-md border transition-transform cursor-pointer ${
                      bg.id === 'transparent' ? 'studio-checkerboard' : ''
                    } ${
                      background === bg.id
                        ? 'border-amber-600 ring-2 ring-amber-500/40 scale-105'
                        : 'border-zinc-300 dark:border-zinc-700'
                    }`}
                    style={bg.id !== 'transparent' ? { backgroundColor: bg.swatch } : undefined}
                  />
                ))}
                <input
                  type="color"
                  aria-label="لون خلفية مخصص"
                  value={background.startsWith('#') ? background : '#ffffff'}
                  onChange={(e) => onChangeBackground(e.target.value)}
                  className="h-7 w-7 cursor-pointer rounded border border-zinc-300 dark:border-zinc-700 bg-transparent p-0"
                />
              </div>
            </div>
          </section>

          {/* Exclusive Active Layer Transform & Utility Controls */}
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-200/80 dark:border-zinc-800 pb-2.5">
              <div>
                <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  أدوات {activeLayer.name}
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  تؤثر هذه الأدوات على الطبقة المحددة فقط
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {activeLayer.id === 'outfit' && activeLayer.src && (
                  <button
                    type="button"
                    onClick={() =>
                      onSetDefaultOutfit(
                        isCurrentOutfitDefault ? null : activeLayer.src,
                        'الزي المختار'
                      )
                    }
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                      isCurrentOutfitDefault
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <BookmarkCheck className="h-3 w-3" />
                    <span>{isCurrentOutfitDefault ? 'افتراضي ✓' : 'حفظ كافتراضي'}</span>
                  </button>
                )}
                {activeLayer.src && (
                  <button
                    type="button"
                    onClick={() =>
                      setPendingDelete({
                        kind:
                          activeLayer.id === 'person'
                            ? 'person-workspace'
                            : 'outfit-workspace',
                      })
                    }
                    className="flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-2 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{activeLayer.id === 'person' ? 'حذف الصورة' : 'حذف الزي'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onResetLayer(activeLayer.id)}
                  className="flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>إعادة ضبط</span>
                </button>
              </div>
            </div>

            {!activeLayer.src ? (
              <div className="rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 p-4 text-center">
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mb-3">
                  لا توجد صورة محملة في طبقة «{activeLayer.name}» حالياً.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      activeLayer.id === 'person'
                        ? personInputRef.current?.click()
                        : setShowOutfitDrawer(true)
                    }
                    className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    {activeLayer.id === 'person' ? 'استيراد صورة الشخص' : 'اختيار زي جاهز أو PNG'}
                  </button>
                  {activeLayer.id === 'person' && (
                    <button
                      type="button"
                      onClick={onSwitchToCamera}
                      className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-bold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>التقاط بالكاميرا</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                {activeLayer.locked && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300">
                    هذه الطبقة مقفلة حالياً. قم بإلغاء القفل لتعديلها.
                  </div>
                )}

                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    disabled={activeLayer.locked}
                    onClick={() => setCropModeLayerId(activeLayer.id)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                  >
                    <Crop className="h-3.5 w-3.5" />
                    <span>قص</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeLayer.locked}
                    onClick={() =>
                      onCommitLayerUpdate(activeLayer.id, (l) => ({
                        ...l,
                        transform: { ...l.transform, flipX: !l.transform.flipX },
                      }))
                    }
                    className="flex items-center justify-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    <span>عكس</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeLayer.locked}
                    onClick={() => stepRotateActiveLayer(-90)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>90°-</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeLayer.locked}
                    onClick={() => stepRotateActiveLayer(90)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>90°+</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        الحجم (تكبير / تصغير)
                      </span>
                      <div className="flex items-center gap-2">
                        {activeLayer.id === 'outfit' && savedScaleForCurrentOutfit !== null && (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            محفوظ: {Math.round(savedScaleForCurrentOutfit * 100)}%
                          </span>
                        )}
                        <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                          {Math.round(activeLayer.transform.scale * 100)}%
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3}
                      step={0.01}
                      disabled={activeLayer.locked}
                      value={activeLayer.transform.scale}
                      onChange={(e) =>
                        onChangeLayerLive(activeLayer.id, (l) => ({
                          ...l,
                          transform: { ...l.transform, scale: Number(e.target.value) },
                        }))
                      }
                      onMouseUp={onCommitHistory}
                      onTouchEnd={onCommitHistory}
                      className="studio-slider w-full"
                    />
                    {activeLayer.id === 'outfit' && activeLayer.src && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveOutfitScale(activeLayer.src!, activeLayer.transform.scale)
                        }
                        className={`mt-2 w-full flex items-center justify-center gap-1.5 rounded-lg border py-2 px-3 text-xs font-bold transition-colors cursor-pointer ${
                          isCurrentScaleSaved
                            ? 'border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                            : 'border-amber-500 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 hover:bg-amber-600 hover:text-white'
                        }`}
                      >
                        {isCurrentScaleSaved ? (
                          <Check className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Save className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          حفظ حجم الزي ({Math.round(activeLayer.transform.scale * 100)}%)
                        </span>
                      </button>
                    )}
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        التدوير
                      </span>
                      <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                        {activeLayer.transform.rotation}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      disabled={activeLayer.locked}
                      value={activeLayer.transform.rotation}
                      onChange={(e) =>
                        onChangeLayerLive(activeLayer.id, (l) => ({
                          ...l,
                          transform: { ...l.transform, rotation: Number(e.target.value) },
                        }))
                      }
                      onMouseUp={onCommitHistory}
                      onTouchEnd={onCommitHistory}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        الشفافية
                      </span>
                      <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                        {Math.round(activeLayer.transform.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.01}
                      disabled={activeLayer.locked}
                      value={activeLayer.transform.opacity}
                      onChange={(e) =>
                        onChangeLayerLive(activeLayer.id, (l) => ({
                          ...l,
                          transform: { ...l.transform, opacity: Number(e.target.value) },
                        }))
                      }
                      onMouseUp={onCommitHistory}
                      onTouchEnd={onCommitHistory}
                      className="studio-slider w-full"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Local Offline Color & Sharpness Enhancement Sliders */}
          <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-3.5">
            <div className="mb-3 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 pb-2">
              <h2 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                تحسين الصورة محلياً ({activeLayer.name})
              </h2>
              <button
                type="button"
                disabled={!activeLayer.src || activeLayer.locked}
                onClick={() =>
                  onCommitLayerUpdate(activeLayer.id, (l) => ({
                    ...l,
                    filters: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 },
                  }))
                }
                className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline disabled:opacity-40 cursor-pointer"
              >
                تصفير الألوان
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">السطوع</span>
                  <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                    {activeLayer.filters.brightness}%
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={150}
                  step={1}
                  disabled={!activeLayer.src || activeLayer.locked}
                  value={activeLayer.filters.brightness}
                  onChange={(e) =>
                    onChangeLayerLive(activeLayer.id, (l) => ({
                      ...l,
                      filters: { ...l.filters, brightness: Number(e.target.value) },
                    }))
                  }
                  onMouseUp={onCommitHistory}
                  onTouchEnd={onCommitHistory}
                  className="studio-slider w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">التباين</span>
                  <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                    {activeLayer.filters.contrast}%
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={150}
                  step={1}
                  disabled={!activeLayer.src || activeLayer.locked}
                  value={activeLayer.filters.contrast}
                  onChange={(e) =>
                    onChangeLayerLive(activeLayer.id, (l) => ({
                      ...l,
                      filters: { ...l.filters, contrast: Number(e.target.value) },
                    }))
                  }
                  onMouseUp={onCommitHistory}
                  onTouchEnd={onCommitHistory}
                  className="studio-slider w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    التشبع اللوني
                  </span>
                  <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                    {activeLayer.filters.saturation}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={1}
                  disabled={!activeLayer.src || activeLayer.locked}
                  value={activeLayer.filters.saturation}
                  onChange={(e) =>
                    onChangeLayerLive(activeLayer.id, (l) => ({
                      ...l,
                      filters: { ...l.filters, saturation: Number(e.target.value) },
                    }))
                  }
                  onMouseUp={onCommitHistory}
                  onTouchEnd={onCommitHistory}
                  className="studio-slider w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">الحدة</span>
                  <span className="font-mono-num text-zinc-500 dark:text-zinc-400">
                    {activeLayer.filters.sharpness}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!activeLayer.src || activeLayer.locked}
                  value={activeLayer.filters.sharpness}
                  onChange={(e) =>
                    onChangeLayerLive(activeLayer.id, (l) => ({
                      ...l,
                      filters: { ...l.filters, sharpness: Number(e.target.value) },
                    }))
                  }
                  onMouseUp={onCommitHistory}
                  onTouchEnd={onCommitHistory}
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </section>
        </aside>
      </div>

      {pendingBlend && (
        <SmartBlendCompareModal
          beforeDataUrl={pendingBlend.beforeDataUrl}
          afterDataUrl={pendingBlend.afterDataUrl}
          summaryAr={pendingBlend.summaryAr}
          engineMode={pendingBlend.engineMode}
          isEnhancingAI={aiBusy === 'blend'}
          hasOriginalRestore={Boolean(personLayer.originalSrc)}
          onEnhanceWithAI={handleSmartBlendAI}
          onRestoreOriginal={() => {
            setPendingBlend(null);
            handleRestoreOriginalPerson();
          }}
          onAccept={() => {
            onApplySmartBlendResult(
              pendingBlend.nextPerson,
              pendingBlend.nextOutfit,
              pendingBlend.nextBg
            );
            setPendingBlend(null);
            onNotify(
              'success',
              pendingBlend.engineMode === 'bg-removal'
                ? 'تم اعتماد الخلفية الشفافة (PNG) مع بقاء طبقة الزي جاهزة للتركيب.'
                : pendingBlend.engineMode === 'quality'
                ? 'تم اعتماد تحسين جودة الاستوديو مع الحفاظ الكامل على الملامح الأصلية.'
                : 'تم اعتماد النتيجة بدقة كاملة على مساحة العمل.'
            );
          }}
          onCancel={() => {
            setPendingBlend(null);
            onNotify('info', 'تم التراجع عن المعاينة مع الحفاظ على الطبقات الأصلية.');
          }}
        />
      )}

      {/* Simple Confirmation Modal for Deleting Person Photo or Outfits */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={() => setPendingDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <Trash2 className="h-5 w-5" />
                <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                  {pendingDelete.kind === 'person-workspace'
                    ? 'حذف صورة الشخص'
                    : pendingDelete.kind === 'outfit-workspace'
                    ? 'إزالة الزي من مساحة العمل'
                    : `حذف «${pendingDelete.outfit.name}»`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              {pendingDelete.kind === 'person-workspace'
                ? 'سيتم إزالة صورة الشخص الحالية من مساحة العمل وتفريغ الطبقة لإضافة صورة جديدة، مع بقاء طبقة الزي كما هي دون مساس.'
                : pendingDelete.kind === 'outfit-workspace'
                ? 'سيتم إزالة الزي الحالي من مساحة العمل فقط، مع الحفاظ على طبقة صورة الشخص دون أي تغيير.'
                : `هل تريد إزالة «${pendingDelete.outfit.name}» من قائمة الأزياء المحفوظة وإزالته من مساحة العمل؟ ستبقى صورة الشخص محفوظة دون مساس.`}
            </p>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingDelete.kind === 'person-workspace') {
                    onClearPersonFromWorkspace();
                  } else if (pendingDelete.kind === 'outfit-workspace') {
                    onClearOutfitFromWorkspace();
                  } else {
                    onDeleteOutfit(pendingDelete.outfit);
                  }
                  setPendingDelete(null);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>تأكيد الحذف</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
