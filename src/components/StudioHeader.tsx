import React, { useState } from 'react';
import {
  Camera,
  Download,
  FolderKanban,
  Layers,
  Moon,
  Printer,
  Redo2,
  Save,
  Sun,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import { AppSection } from '../types/studio';
import { usePWAInstall } from '../hooks/usePWA';

interface StudioHeaderProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveProject: () => void;
  isSaving: boolean;
  isOnline: boolean;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'workspace', label: 'مساحة العمل والتركيب', icon: Layers },
  { id: 'quick-print', label: 'طباعة صورة جاهزة', icon: Printer },
  { id: 'camera', label: 'الكاميرا', icon: Camera },
  { id: 'projects', label: 'المشاريع المحفوظة', icon: FolderKanban },
];

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  activeSection,
  onSelectSection,
  isDark,
  onToggleTheme,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSaveProject,
  isSaving,
  isOnline,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <>
      <header className="no-print sticky top-0 z-40 border-b border-zinc-200 dark:border-zinc-800/90 bg-white/95 dark:bg-[#121318]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1600px] px-3 sm:px-5">
          {/* Primary top bar */}
          <div className="flex h-14 items-center justify-between gap-3">
            {/* Brand Logo + Name */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-900 dark:bg-zinc-800 border border-amber-600/40 shrink-0">
                <svg viewBox="0 0 36 36" className="h-5 w-5" fill="none" aria-hidden="true">
                  <circle cx="18" cy="17" r="10.5" stroke="#D97706" strokeWidth="2.2" />
                  <circle cx="18" cy="13.5" r="3" fill="#F4F4F5" />
                  <path d="M12.2 22.8C12.8 19.6 15.2 18 18 18C20.8 18 23.2 19.6 23.8 22.8" stroke="#F4F4F5" strokeWidth="2" strokeLinecap="round" />
                  <path d="M15 18.5L18 21.8L21 18.5" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <span className="font-display text-base sm:text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50 whitespace-nowrap">
                استوديو أبو تمام
              </span>
            </div>

            {/* Desktop Quick Navigation */}
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden lg:flex items-center gap-1 rounded-lg bg-zinc-100 dark:bg-zinc-900/90 p-1 border border-zinc-200/80 dark:border-zinc-800"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSection(item.id)}
                    className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-zinc-800 text-amber-700 dark:text-amber-400 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Studio Action Controls: Undo, Redo, Theme, PWA Install, Save */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {!isOnline && (
                <span
                  title="وضع العمل بدون إنترنت"
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400"
                >
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>بدون إنترنت</span>
                </span>
              )}

              <div className="flex items-center gap-1 border-e border-zinc-200 dark:border-zinc-800 pe-1.5 sm:pe-2">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title="تراجع (Ctrl+Z)"
                  aria-label="تراجع"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  title="إعادة (Ctrl+Y)"
                  aria-label="إعادة"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Redo2 className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleTheme}
                title={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
                aria-label="تبديل المظهر"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-zinc-700" />}
              </button>

              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="hidden sm:flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تثبيت التطبيق</span>
                </button>
              )}

              {!isInstalled && !isInstallable && isIOS && (
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(true)}
                  className="hidden sm:flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تثبيت</span>
                </button>
              )}

              <button
                type="button"
                onClick={onSaveProject}
                disabled={isSaving}
                className="flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 px-3 sm:px-4 h-9 text-xs font-bold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5 shrink-0" />
                <span>{isSaving ? 'جاري الحفظ...' : 'حفظ'}</span>
              </button>
            </div>
          </div>

          {/* Mobile / Tablet Quick Navigation Strip */}
          <nav
            aria-label="التنقل السريع"
            className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-2 pt-0.5 no-scrollbar"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                تثبيت استوديو أبو تمام على iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-300 list-decimal list-inside">
              <li>اضغط على زر المشاركة (Share) في شريط متصفح Safari.</li>
              <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
              <li>سيعمل الاستوديو معك لاحقاً بدون الحاجة للإنترنت.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-lg bg-amber-600 py-2 text-xs font-bold text-white hover:bg-amber-700"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
