import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  FileDown,
  FileImage,
  Grid2x2,
  ImagePlus,
  Info,
  Printer,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { PrintQualityId } from '../types/studio';
import {
  export4RAsJpg,
  export4RAsPdf,
  fileToDataUrl,
  generate4RSheetCanvas,
  getPrintSheetMetrics,
  loadImage,
} from '../utils/imageProcessing';

interface PaperPreset {
  id: '4r' | 'a5' | 'a4' | 'custom';
  label: string;
  sublabel: string;
  widthMm: number;
  heightMm: number;
}

const PAPER_PRESETS: PaperPreset[] = [
  { id: '4r', label: '4R (4×6 بوصة)', sublabel: '15.2 × 10.2 سم (الافتراضي)', widthMm: 152, heightMm: 102 },
  { id: 'a5', label: 'ورق A5', sublabel: '21.0 × 14.8 سم', widthMm: 210, heightMm: 148 },
  { id: 'a4', label: 'ورق A4', sublabel: '29.7 × 21.0 سم', widthMm: 297, heightMm: 210 },
  { id: 'custom', label: 'مقاس مخصص', sublabel: 'تحديد العرض والارتفاع', widthMm: 152, heightMm: 102 },
];

interface GridPreset {
  label: string;
  rows: number;
  cols: number;
  count: number;
}

const GRID_PRESETS: GridPreset[] = [
  { label: '8 صور (2×4)', rows: 2, cols: 4, count: 8 },
  { label: '6 صور (2×3)', rows: 2, cols: 3, count: 6 },
  { label: '4 صور (2×2)', rows: 2, cols: 2, count: 4 },
  { label: '12 صورة (3×4)', rows: 3, cols: 4, count: 12 },
  { label: 'صورة كاملة (1×1)', rows: 1, cols: 1, count: 1 },
];

interface PrintQualityOption {
  id: PrintQualityId;
  label: string;
  dpi: number;
  jpegQuality: number;
  printerSettingHint: string;
}

const PRINT_QUALITY_OPTIONS: PrintQualityOption[] = [
  {
    id: 'draft',
    label: 'مسودة / سريع',
    dpi: 150,
    jpegQuality: 0.84,
    printerSettingHint: 'Draft / Fast (مسودة سريعة)',
  },
  {
    id: 'standard',
    label: 'قياسي',
    dpi: 240,
    jpegQuality: 0.92,
    printerSettingHint: 'Standard / Normal (جودة قياسية)',
  },
  {
    id: 'high',
    label: 'عالية / صور فوتوغرافية',
    dpi: 300,
    jpegQuality: 0.97,
    printerSettingHint: 'High / Photo Paper (ورق صور عالي الجودة)',
  },
  {
    id: 'ultra',
    label: 'فائقة الدقة للاستوديو',
    dpi: 400,
    jpegQuality: 1.0,
    printerSettingHint: 'Best / Ultra Studio (أعلى دقة للصور)',
  },
];

interface Print4RStudioProps {
  sourceDataUrl: string | null;
  isModal?: boolean;
  onClose?: () => void;
  onSetSourceDataUrl?: (dataUrl: string) => void;
  onTriggerBrowserPrint: (sheetDataUrl: string, widthMm: number, heightMm: number) => void;
  onNotify: (type: 'info' | 'success' | 'warning' | 'error', message: string) => void;
}

export const Print4RStudio: React.FC<Print4RStudioProps> = ({
  sourceDataUrl,
  isModal = false,
  onClose,
  onSetSourceDataUrl,
  onTriggerBrowserPrint,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sheetCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [paperPresetId, setPaperPresetId] = useState<'4r' | 'a5' | 'a4' | 'custom'>('4r');
  const [paperWidthMm, setPaperWidthMm] = useState<number>(152);
  const [paperHeightMm, setPaperHeightMm] = useState<number>(102);

  const [rows, setRows] = useState<number>(2);
  const [cols, setCols] = useState<number>(4);
  const [photoCount, setPhotoCount] = useState<number>(8);
  const [qualityId, setQualityId] = useState<PrintQualityId>('high');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showCutGuides, setShowCutGuides] = useState(true);
  const [showPhotoBorder, setShowPhotoBorder] = useState(true);
  const [marginMm, setMarginMm] = useState(4);
  const [gutterMm, setGutterMm] = useState(3);
  const [verticalFocus, setVerticalFocus] = useState(0.25);

  const selectedQuality = useMemo(
    () => PRINT_QUALITY_OPTIONS.find((q) => q.id === qualityId) ?? PRINT_QUALITY_OPTIONS[2],
    [qualityId]
  );

  const metrics = useMemo(
    () =>
      getPrintSheetMetrics({
        paperWidthMm,
        paperHeightMm,
        dpi: selectedQuality.dpi,
        rows,
        cols,
        photoCount,
        marginMm,
        gutterMm,
        showCutGuides,
        showPhotoBorder,
        verticalFocus,
      }),
    [
      paperWidthMm,
      paperHeightMm,
      selectedQuality.dpi,
      rows,
      cols,
      photoCount,
      marginMm,
      gutterMm,
      showCutGuides,
      showPhotoBorder,
      verticalFocus,
    ]
  );

  const handleSelectPaperPreset = (preset: PaperPreset) => {
    setPaperPresetId(preset.id);
    if (preset.id !== 'custom') {
      setPaperWidthMm(preset.widthMm);
      setPaperHeightMm(preset.heightMm);
    }
  };

  const handleSwapOrientation = () => {
    setPaperWidthMm(paperHeightMm);
    setPaperHeightMm(paperWidthMm);
    setRows(cols);
    setCols(rows);
  };

  const handleSelectGridPreset = (gp: GridPreset) => {
    setRows(gp.rows);
    setCols(gp.cols);
    setPhotoCount(gp.count);
  };

  useEffect(() => {
    let cancelled = false;
    async function rebuild() {
      if (!sourceDataUrl) {
        setPreviewUrl(null);
        sheetCanvasRef.current = null;
        return;
      }
      try {
        const img = await loadImage(sourceDataUrl);
        if (cancelled) return;
        const sheet = generate4RSheetCanvas(img, {
          paperWidthMm,
          paperHeightMm,
          dpi: selectedQuality.dpi,
          rows,
          cols,
          photoCount,
          showCutGuides,
          showPhotoBorder,
          marginMm,
          gutterMm,
          verticalFocus,
        });
        sheetCanvasRef.current = sheet;
        setPreviewUrl(sheet.toDataURL('image/jpeg', 0.92));
      } catch {
        if (!cancelled) {
          onNotify('error', 'تعذر توليد ورقة الطباعة.');
        }
      }
    }
    rebuild();
    return () => {
      cancelled = true;
    };
  }, [
    sourceDataUrl,
    paperWidthMm,
    paperHeightMm,
    selectedQuality.dpi,
    rows,
    cols,
    photoCount,
    showCutGuides,
    showPhotoBorder,
    marginMm,
    gutterMm,
    verticalFocus,
    onNotify,
  ]);

  const handleImportReadyPhoto = async (file: File) => {
    try {
      const dataUrl = await fileToDataUrl(file);
      onSetSourceDataUrl?.(dataUrl);
      onNotify('success', 'تم استيراد الصورة الجاهزة وتوزيعها على ورقة الطباعة.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر قراءة الملف.');
    }
  };

  const handlePrintNow = () => {
    if (!sheetCanvasRef.current) return;
    const highResUrl = sheetCanvasRef.current.toDataURL('image/png');
    onTriggerBrowserPrint(highResUrl, metrics.widthMm, metrics.heightMm);
  };

  const handleExportJpg = () => {
    if (!sheetCanvasRef.current) return;
    export4RAsJpg(
      sheetCanvasRef.current,
      `AbuTammam_${metrics.widthMm}x${metrics.heightMm}mm_${metrics.dpi}DPI_${metrics.photoCount}photos.jpg`,
      selectedQuality.jpegQuality
    );
    onNotify(
      'success',
      `تم حفظ الورقة بصيغة JPG بدقة ${metrics.dpi} DPI (${selectedQuality.label}).`
    );
  };

  const handleExportPdf = () => {
    if (!sheetCanvasRef.current) return;
    export4RAsPdf(
      sheetCanvasRef.current,
      `AbuTammam_${metrics.widthMm}x${metrics.heightMm}mm_${metrics.dpi}DPI_${metrics.photoCount}photos.pdf`,
      metrics.widthMm,
      metrics.heightMm,
      selectedQuality.jpegQuality
    );
    onNotify(
      'success',
      `تم حفظ ملف PDF بمقاس ${(metrics.widthMm / 10).toFixed(1)} × ${(metrics.heightMm / 10).toFixed(1)} سم ودقة ${metrics.dpi} DPI.`
    );
  };

  return (
    <div
      className={
        isModal
          ? 'fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto'
          : 'mx-auto max-w-[1600px] px-3 sm:px-5 py-4'
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportReadyPhoto(f);
          e.currentTarget.value = '';
        }}
      />

      <div
        role={isModal ? 'dialog' : undefined}
        aria-modal={isModal ? true : undefined}
        className={`w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] ${
          isModal ? 'max-w-6xl max-h-[94vh] overflow-y-auto p-4 sm:p-6 shadow-2xl' : 'p-4 sm:p-6'
        }`}
      >
        {/* Header Row */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <div>
            <h1 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              {isModal ? 'إعدادات الطباعة والمعاينة الفورية' : 'طباعة صورة جاهزة'}
            </h1>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              الورقة:{' '}
              <span className="font-mono-num font-semibold text-zinc-800 dark:text-zinc-200">
                {(metrics.widthMm / 10).toFixed(1)} × {(metrics.heightMm / 10).toFixed(1)} سم
              </span>{' '}
              · الجودة:{' '}
              <span className="font-mono-num font-semibold text-amber-600 dark:text-amber-400">
                {metrics.dpi} DPI ({metrics.widthPx}×{metrics.heightPx} px)
              </span>{' '}
              ·{' '}
              <span className="font-mono-num font-semibold text-zinc-800 dark:text-zinc-200">
                {metrics.photoCount} صور ({metrics.rows}×{metrics.cols})
              </span>{' '}
              · مقاس الصورة{' '}
              <span className="font-mono-num font-semibold text-zinc-800 dark:text-zinc-200">
                {metrics.cellWidthMm} × {metrics.cellHeightMm} مم
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            {onSetSourceDataUrl && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3.5 py-2 text-xs font-bold hover:opacity-90 cursor-pointer"
              >
                <ImagePlus className="h-4 w-4" />
                <span>{sourceDataUrl ? 'تغيير الصورة الجاهزة' : 'استيراد صورة جاهزة'}</span>
              </button>
            )}
            {isModal && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق نافذة الطباعة"
                className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>إغلاق والعودة للتعديل</span>
              </button>
            )}
          </div>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Live Paper Sheet Preview (7 columns) */}
          <div className="lg:col-span-7">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#0C0D10] p-4 sm:p-6 flex flex-col items-center justify-center min-h-[380px]">
              {previewUrl ? (
                <div className="w-full max-w-[660px] flex flex-col items-center">
                  <div
                    className="relative w-full max-h-[440px] bg-white shadow-lg border border-zinc-300 dark:border-zinc-700 overflow-hidden"
                    style={{
                      aspectRatio: `${metrics.widthMm} / ${metrics.heightMm}`,
                    }}
                  >
                    <img
                      src={previewUrl}
                      alt="معاينة حية لورقة الطباعة النهائية"
                      className="block w-full h-full object-contain"
                    />
                  </div>
                  <div className="mt-3 w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span>
                      معاينة حية ({metrics.widthMm} × {metrics.heightMm} مم · {metrics.dpi} DPI)
                    </span>
                    <span className="font-mono-num">
                      توزيع تلقائي يحمي الرؤوس ويحافظ على نسبة الأبعاد 100%
                    </span>
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center max-w-sm">
                  <Printer className="mx-auto h-10 w-10 text-zinc-400 mb-3" />
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                    استورد صورة شخصية جاهزة للطباعة
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                    سيقوم النظام تلقائياً بتوزيع 8 صور متساوية بدقة 300+ DPI على مقاس 4R مع الحفاظ التام على نسب الوجه.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    <ImagePlus className="h-4 w-4" />
                    <span>اختيار صورة من الجهاز</span>
                  </button>
                </div>
              )}
            </div>

            {/* Quick Action Bar directly beneath preview */}
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={!previewUrl}
                onClick={handlePrintNow}
                className="sm:col-span-1 flex items-center justify-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 py-3 px-4 text-xs sm:text-sm font-bold text-white transition-colors disabled:opacity-40 cursor-pointer shadow-xs"
              >
                <Printer className="h-4 w-4 shrink-0" />
                <span>إرسال إلى الطابعة</span>
              </button>

              <button
                type="button"
                disabled={!previewUrl}
                onClick={handleExportPdf}
                className="flex items-center justify-center gap-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 py-3 px-4 text-xs font-bold text-zinc-900 dark:text-zinc-100 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <FileDown className="h-4 w-4 text-amber-600 shrink-0" />
                <span>حفظ كـ PDF</span>
              </button>

              <button
                type="button"
                disabled={!previewUrl}
                onClick={handleExportJpg}
                className="flex items-center justify-center gap-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 py-3 px-4 text-xs font-bold text-zinc-900 dark:text-zinc-100 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <FileImage className="h-4 w-4 text-amber-600 shrink-0" />
                <span>حفظ كـ JPG ({metrics.dpi} DPI)</span>
              </button>
            </div>

            {/* Clear Printer Dialog Guidance Box */}
            <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
              <Info className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-bold">توجيه عند إرسال الأمر للطابعة: </span>
                في نافذة طباعة النظام اختر مقاس الورق{' '}
                <span className="font-mono-num font-bold">
                  {(metrics.widthMm / 10).toFixed(1)}×{(metrics.heightMm / 10).toFixed(1)} سم
                </span>{' '}
                واختر جودة الطباعة{' '}
                <span className="font-bold">{selectedQuality.printerSettingHint}</span>{' '}
                مع ضبط الهوامش على «بلا هوامش / None» للحصول على أفضل نتيجة.
              </div>
            </div>
          </div>

          {/* Print Configuration Panel (5 columns) */}
          <div className="lg:col-span-5 space-y-3.5">
            {/* 1. Printer Quality Selection */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  <span>1. جودة الطباعة ودقة التصدير</span>
                </span>
                <span className="font-mono-num text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  {selectedQuality.dpi} DPI
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {PRINT_QUALITY_OPTIONS.map((opt) => {
                  const active = qualityId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setQualityId(opt.id)}
                      className={`rounded-lg border p-2.5 text-start transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-600 bg-amber-50/80 dark:bg-amber-950/30'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        {opt.label}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono-num text-zinc-500 dark:text-zinc-400">
                        {opt.dpi} DPI · {Math.round(opt.jpegQuality * 100)}%
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Paper Size Selection */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-2">
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  2. حجم الورق الفيزيائي
                </span>
                <button
                  type="button"
                  onClick={handleSwapOrientation}
                  className="flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  <span>{paperWidthMm >= paperHeightMm ? 'بالعرض (Landscape)' : 'بالطول (Portrait)'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {PAPER_PRESETS.map((preset) => {
                  const active = paperPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPaperPreset(preset)}
                      className={`rounded-lg border p-2.5 text-start transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-600 bg-amber-50/80 dark:bg-amber-950/30'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        {preset.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {preset.sublabel}
                      </div>
                    </button>
                  );
                })}
              </div>

              {paperPresetId === 'custom' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    العرض (مم)
                    <input
                      type="number"
                      min={50}
                      max={400}
                      value={paperWidthMm}
                      onChange={(e) =>
                        setPaperWidthMm(Math.max(50, Math.min(400, Number(e.target.value) || 152)))
                      }
                      className="mt-1 w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-mono-num text-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                  <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    الارتفاع (مم)
                    <input
                      type="number"
                      min={50}
                      max={400}
                      value={paperHeightMm}
                      onChange={(e) =>
                        setPaperHeightMm(Math.max(50, Math.min(400, Number(e.target.value) || 102)))
                      }
                      className="mt-1 w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-mono-num text-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* 3. Photo Count & Grid Layout */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
                <Grid2x2 className="h-4 w-4 text-amber-600" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  3. عدد الصور والتوزيع في الورقة
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {GRID_PRESETS.map((gp) => {
                  const active = rows === gp.rows && cols === gp.cols && photoCount === gp.count;
                  return (
                    <button
                      key={gp.label}
                      type="button"
                      onClick={() => handleSelectGridPreset(gp)}
                      className={`rounded-md px-2.5 py-1.5 text-[11px] font-bold border transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {gp.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  الصفوف
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={rows}
                    onChange={(e) => {
                      const r = Math.max(1, Math.min(8, Number(e.target.value) || 1));
                      setRows(r);
                      setPhotoCount(r * cols);
                    }}
                    className="mt-1 w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  الأعمدة
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={cols}
                    onChange={(e) => {
                      const c = Math.max(1, Math.min(8, Number(e.target.value) || 1));
                      setCols(c);
                      setPhotoCount(rows * c);
                    }}
                    className="mt-1 w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  عدد الصور
                  <input
                    type="number"
                    min={1}
                    max={rows * cols}
                    value={photoCount}
                    onChange={(e) =>
                      setPhotoCount(Math.max(1, Math.min(rows * cols, Number(e.target.value) || 1)))
                    }
                    className="mt-1 w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs font-mono-num"
                  />
                </label>
              </div>
            </div>

            {/* 4. Margins, Gutters & Framing */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3.5 space-y-3">
              <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                <SlidersHorizontal className="h-4 w-4 text-amber-600" />
                <span>4. الهوامش وتمركز الوجه</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCutGuides}
                    onChange={(e) => setShowCutGuides(e.target.checked)}
                    className="h-4 w-4 accent-amber-600 rounded"
                  />
                  <Scissors className="h-3.5 w-3.5 text-zinc-500" />
                  <span>علامات القص</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPhotoBorder}
                    onChange={(e) => setShowPhotoBorder(e.target.checked)}
                    className="h-4 w-4 accent-amber-600 rounded"
                  />
                  <Square className="h-3.5 w-3.5 text-zinc-500" />
                  <span>إطار للصور</span>
                </label>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    تمركز الوجه عمودياً (حماية الرأس)
                  </span>
                  <span className="font-mono-num text-zinc-500">
                    {Math.round(verticalFocus * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={verticalFocus}
                  onChange={(e) => setVerticalFocus(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">الهامش</span>
                    <span className="font-mono-num text-zinc-500">{marginMm} مم</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={0.5}
                    value={marginMm}
                    onChange={(e) => setMarginMm(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="font-semibold text-zinc-700 dark:text-zinc-300">المسافة</span>
                    <span className="font-mono-num text-zinc-500">{gutterMm} مم</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={gutterMm}
                    onChange={(e) => setGutterMm(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>
              </div>
            </div>

            {isModal && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex w-full items-center justify-center gap-1.5 py-2 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span>العودة لمواصلة التعديل في مساحة العمل</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
