import React, { useState } from 'react';
import { Check, Columns2, Eraser, RotateCcw, SlidersHorizontal, Sparkles, Wand2, X, Zap } from 'lucide-react';

export type CompareEngineMode = 'bg-removal' | 'quality' | 'instant' | 'ai';

interface SmartBlendCompareModalProps {
  beforeDataUrl: string;
  afterDataUrl: string;
  summaryAr: string;
  engineMode: CompareEngineMode;
  isEnhancingAI?: boolean;
  hasOriginalRestore?: boolean;
  onEnhanceWithAI?: () => void;
  onRestoreOriginal?: () => void;
  onAccept: () => void;
  onCancel: () => void;
}

export const SmartBlendCompareModal: React.FC<SmartBlendCompareModalProps> = ({
  beforeDataUrl,
  afterDataUrl,
  summaryAr,
  engineMode,
  isEnhancingAI = false,
  hasOriginalRestore = false,
  onEnhanceWithAI,
  onRestoreOriginal,
  onAccept,
  onCancel,
}) => {
  const [viewMode, setViewMode] = useState<'split' | 'side-by-side'>('side-by-side');
  const [splitPct, setSplitPct] = useState<number>(50);

  const isTransparentPreview = engineMode === 'bg-removal';

  const modalTitle =
    engineMode === 'bg-removal'
      ? 'المرحلة 1: معاينة إزالة الخلفية (PNG شفاف)'
      : engineMode === 'quality'
      ? 'المرحلة 2: معاينة تحسين جودة الاستوديو'
      : 'معاينة ومقارنة الدمج (قبل / بعد)';

  const afterBadge =
    engineMode === 'bg-removal'
      ? 'خلفية شفافة Alpha PNG'
      : engineMode === 'quality'
      ? 'إضاءة استوديو احترافية'
      : 'خلفية #FFFFFF';

  const afterHeading =
    engineMode === 'bg-removal'
      ? 'بعد إزالة الخلفية (PNG شفاف بدقة كاملة)'
      : engineMode === 'quality'
      ? 'بعد تحسين الجودة (دقة كاملة)'
      : engineMode === 'instant'
      ? 'بعد الدمج الفوري (دقة كاملة)'
      : 'بعد التحسين بالذكاء الاصطناعي (دقة كاملة)';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-4xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-4 sm:p-6 shadow-2xl"
      >
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <div>
            <div className="flex items-center gap-2">
              {engineMode === 'bg-removal' ? (
                <Eraser className="h-4 w-4 text-amber-500 shrink-0" />
              ) : engineMode === 'quality' ? (
                <Wand2 className="h-4 w-4 text-amber-500 shrink-0" />
              ) : engineMode === 'instant' ? (
                <Zap className="h-4 w-4 text-amber-500 shrink-0" />
              ) : (
                <Sparkles className="h-4 w-4 text-amber-500 shrink-0" />
              )}
              <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {modalTitle}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              {summaryAr}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 p-1">
              <button
                type="button"
                onClick={() => setViewMode('side-by-side')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  viewMode === 'side-by-side'
                    ? 'bg-white dark:bg-zinc-800 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>جنباً إلى جنب</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  viewMode === 'split'
                    ? 'bg-white dark:bg-zinc-800 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>مقارنة بالسحب</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onCancel}
              aria-label="إغلاق"
              className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-2 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Comparison Viewport */}
        {viewMode === 'side-by-side' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-700 dark:text-zinc-300">
                <span>قبل المعالجة (الأصلية)</span>
                <span className="text-[11px] font-normal text-zinc-500">دون أي تعديل</span>
              </div>
              <div className="aspect-[3/4] w-full rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700 studio-checkerboard">
                <img
                  src={beforeDataUrl}
                  alt="قبل المعالجة"
                  className="w-full h-full object-contain"
                />
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/50 bg-amber-50/30 dark:bg-amber-950/15 p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-400">
                <span>{afterHeading}</span>
                <span className="text-[11px] font-normal">{afterBadge}</span>
              </div>
              <div
                className={`aspect-[3/4] w-full rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700 ${
                  isTransparentPreview || engineMode === 'quality' ? 'studio-checkerboard' : 'bg-white'
                }`}
              >
                <img
                  src={afterDataUrl}
                  alt="بعد المعالجة"
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-[440px]">
            <div
              className={`relative aspect-[3/4] w-full rounded-xl overflow-hidden border border-zinc-300 dark:border-zinc-700 select-none ${
                isTransparentPreview || engineMode === 'quality' ? 'studio-checkerboard' : 'bg-white'
              }`}
            >
              <img
                src={afterDataUrl}
                alt="بعد المعالجة"
                className="block w-full h-full object-contain"
              />
              <div
                className="absolute inset-0 overflow-hidden studio-checkerboard"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={beforeDataUrl}
                  alt="قبل المعالجة"
                  className="block w-full h-full object-contain"
                />
              </div>
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-amber-500 shadow"
                style={{ left: `${splitPct}%` }}
              />
              <span className="pointer-events-none absolute top-2.5 left-2.5 rounded bg-black/70 px-2 py-0.5 text-[11px] font-bold text-white">
                قبل
              </span>
              <span className="pointer-events-none absolute top-2.5 right-2.5 rounded bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white">
                بعد
              </span>
            </div>

            <div className="mt-3 flex items-center gap-3">
              <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">قبل</span>
              <input
                type="range"
                min={0}
                max={100}
                value={splitPct}
                onChange={(e) => setSplitPct(Number(e.target.value))}
                className="studio-slider flex-1"
              />
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">بعد</span>
            </div>
          </div>
        )}

        {/* Studio Identity Preservation Summary */}
        <div className="mt-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3.5 py-2.5 text-[11px] text-zinc-600 dark:text-zinc-300 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>✓ حفظ 100% من ملامح الوجه والعينين والأنف والفم والرقبة دون إعادة توليد</span>
          <span>✓ الحفاظ على ملمس البشرة ولونها الطبيعي</span>
          <span>✓ طبقة الزي اليمني تبقى ظاهرة ومستقلة بالكامل</span>
        </div>

        {/* Confirm / Restore / Cancel Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {engineMode === 'instant' && onEnhanceWithAI && (
              <button
                type="button"
                disabled={isEnhancingAI}
                onClick={onEnhanceWithAI}
                className="flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 px-3.5 py-2.5 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{isEnhancingAI ? 'جاري التحسين السحابي...' : 'تحسين إضافي بالذكاء الاصطناعي AI'}</span>
              </button>
            )}
            {hasOriginalRestore && onRestoreOriginal && (
              <button
                type="button"
                onClick={onRestoreOriginal}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3.5 py-2.5 text-xs font-bold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>استعادة الصورة الأصلية</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-4 py-2.5 text-xs font-bold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>تراجع / إلغاء</span>
            </button>
            <button
              type="button"
              onClick={onAccept}
              className="flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>اعتماد النتيجة</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

