import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info, WifiOff, X } from 'lucide-react';
import {
  AppSection,
  LayerId,
  OutfitTemplate,
  StudioBackground,
  StudioLayer,
  StudioProject,
  StudioSnapshot,
} from './types/studio';
import {
  deleteCustomOutfitFromDB,
  deleteProjectFromDB,
  getAllCustomOutfits,
  getAllProjects,
  renameProjectInDB,
  saveCustomOutfitToDB,
  savePreferenceToDB,
  saveProjectToDB,
} from './utils/indexedDb';
import { loadImage, renderCompositeCanvas } from './utils/imageProcessing';
import { getBuiltInOutfits } from './utils/outfitLibrary';
import {
  DEFAULT_OUTFIT_STORAGE_KEY,
  getHiddenBuiltInOutfitIdsSync,
  getSavedOutfitScalesSync,
  getSavedScaleForOutfitSync,
  hashOutfitDataUrl,
  hideBuiltInOutfitIdPref,
  hydratePreferencesFromDB,
  restoreAllBuiltInOutfitsPref,
  saveOutfitScalePref,
} from './utils/outfitPreferences';
import { useOnlineStatus } from './hooks/usePWA';
import { StudioHeader } from './components/StudioHeader';
import { WorkspaceView } from './components/WorkspaceView';
import { Print4RStudio } from './components/Print4RStudio';
import { CameraView } from './components/CameraView';
import { ProjectsView } from './components/ProjectsView';

const CANVAS_WIDTH = 900;
const CANVAS_HEIGHT = 1200;

function getSavedDefaultOutfitSrc(): string | null {
  try {
    const saved = localStorage.getItem(DEFAULT_OUTFIT_STORAGE_KEY);
    if (saved === 'none') return null;
    if (saved === '__idb__') return null; // Will be hydrated asynchronously from IndexedDB
    if (saved) return saved;
    const hidden = getHiddenBuiltInOutfitIdsSync();
    const builtIn = getBuiltInOutfits().find((o) => !hidden.includes(o.id));
    return builtIn ? builtIn.dataUrl : null;
  } catch {
    return null;
  }
}

function createInitialPersonLayer(): StudioLayer {
  return {
    id: 'person',
    name: 'صورة الشخص',
    src: null,
    naturalWidth: 0,
    naturalHeight: 0,
    visible: true,
    locked: false,
    zIndex: 1,
    transform: {
      x: CANVAS_WIDTH / 2,
      y: CANVAS_HEIGHT * 0.44,
      scale: 1,
      rotation: 0,
      opacity: 1,
      flipX: false,
    },
    filters: {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      sharpness: 0,
    },
    crop: null,
  };
}

function createInitialOutfitLayer(
  defaultSrc: string | null,
  scalesMap?: Record<string, number>,
  customOutfits: OutfitTemplate[] = []
): StudioLayer {
  const savedScale = getSavedScaleForOutfitSync(defaultSrc, customOutfits, scalesMap);
  return {
    id: 'outfit',
    name: 'الزي الرسمي',
    src: defaultSrc,
    naturalWidth: defaultSrc ? 800 : 0,
    naturalHeight: defaultSrc ? 760 : 0,
    visible: true,
    locked: false,
    zIndex: 2,
    transform: {
      x: CANVAS_WIDTH / 2,
      y: CANVAS_HEIGHT * 0.69,
      scale: savedScale ?? 0.95,
      rotation: 0,
      opacity: 1,
      flipX: false,
    },
    filters: {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      sharpness: 0,
    },
    crop: null,
  };
}

interface ToastMessage {
  id: number;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('abu_tammam_theme');
    return saved ? saved === 'dark' : true;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('abu_tammam_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('abu_tammam_theme', 'light');
    }
  }, [isDark]);

  const [defaultOutfitSrc, setDefaultOutfitSrc] = useState<string | null>(() =>
    getSavedDefaultOutfitSrc()
  );
  const [outfitScales, setOutfitScales] = useState<Record<string, number>>(() =>
    getSavedOutfitScalesSync()
  );
  const [customOutfits, setCustomOutfits] = useState<OutfitTemplate[]>([]);
  const [hiddenBuiltInIds, setHiddenBuiltInIds] = useState<string[]>(() =>
    getHiddenBuiltInOutfitIdsSync()
  );

  const [activeSection, setActiveSection] = useState<AppSection>('workspace');
  const [selectedLayerId, setSelectedLayerId] = useState<LayerId>('person');

  const [personLayer, setPersonLayer] = useState<StudioLayer>(() => createInitialPersonLayer());
  const [outfitLayer, setOutfitLayer] = useState<StudioLayer>(() =>
    createInitialOutfitLayer(getSavedDefaultOutfitSrc(), getSavedOutfitScalesSync())
  );
  const [background, setBackground] = useState<StudioBackground>('white');

  const [personImg, setPersonImg] = useState<HTMLImageElement | null>(null);
  const [outfitImg, setOutfitImg] = useState<HTMLImageElement | null>(null);

  // Undo / Redo Stacks
  const [history, setHistory] = useState<StudioSnapshot[]>(() => [
    {
      personLayer: createInitialPersonLayer(),
      outfitLayer: createInitialOutfitLayer(getSavedDefaultOutfitSrc(), getSavedOutfitScalesSync()),
      background: 'white',
    },
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const latestStateRef = useRef<StudioSnapshot>({
    personLayer,
    outfitLayer,
    background,
  });
  latestStateRef.current = { personLayer, outfitLayer, background };

  // Projects & IndexedDB State
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [currentProjectName, setCurrentProjectName] = useState<string>('مشروع استوديو أبو تمام');
  const [currentCreatedAt, setCurrentCreatedAt] = useState<number>(() => Date.now());
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(true);
  const [lastAutoSaveAt, setLastAutoSaveAt] = useState<number | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Print Modal & Quick Print State
  const [compositePrintUrl, setCompositePrintUrl] = useState<string | null>(null);
  const [quickPrintUrl, setQuickPrintUrl] = useState<string | null>(null);
  const [browserPrintSheetUrl, setBrowserPrintSheetUrl] = useState<string | null>(null);

  // Toast Notification
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    setToast({ id: Date.now(), type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Decode HTMLImageElements whenever layer srcs change
  useEffect(() => {
    let active = true;
    if (!personLayer.src) {
      setPersonImg(null);
      return;
    }
    loadImage(personLayer.src)
      .then((img) => {
        if (active) setPersonImg(img);
      })
      .catch(() => {
        if (active) setPersonImg(null);
      });
    return () => {
      active = false;
    };
  }, [personLayer.src]);

  useEffect(() => {
    let active = true;
    if (!outfitLayer.src) {
      setOutfitImg(null);
      return;
    }
    loadImage(outfitLayer.src)
      .then((img) => {
        if (active) setOutfitImg(img);
      })
      .catch(() => {
        if (active) setOutfitImg(null);
      });
    return () => {
      active = false;
    };
  }, [outfitLayer.src]);

  const refreshProjects = useCallback(async () => {
    try {
      const list = await getAllProjects();
      setProjects(list);
    } catch {
      // Ignore if indexedDB unavailable
    }
  }, []);

  useEffect(() => {
    refreshProjects();
  }, [refreshProjects]);

  // Hydrate custom outfits, saved outfit scales, hidden built-ins & large default outfit from IndexedDB
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [loadedCustom, prefs] = await Promise.all([
          getAllCustomOutfits(),
          hydratePreferencesFromDB(),
        ]);
        if (!active) return;

        setCustomOutfits(loadedCustom);
        setOutfitScales(prefs.scales);
        setHiddenBuiltInIds(prefs.hiddenIds);

        const resolvedDefault =
          prefs.defaultOutfitSrc !== undefined ? prefs.defaultOutfitSrc : defaultOutfitSrc;
        if (prefs.defaultOutfitSrc !== undefined) {
          setDefaultOutfitSrc(prefs.defaultOutfitSrc);
        }

        // Apply hydrated default outfit or saved scale onto untouched initial session
        if (!isDirty && !currentProjectId) {
          const currentSrc = latestStateRef.current.outfitLayer.src;
          const targetSrc = currentSrc ?? resolvedDefault;
          const savedScale = getSavedScaleForOutfitSync(targetSrc, loadedCustom, prefs.scales);
          if (targetSrc && (!currentSrc || savedScale !== null)) {
            let natW = latestStateRef.current.outfitLayer.naturalWidth || 800;
            let natH = latestStateRef.current.outfitLayer.naturalHeight || 760;
            if (!currentSrc) {
              try {
                const img = await loadImage(targetSrc);
                natW = img.naturalWidth;
                natH = img.naturalHeight;
              } catch {
                // Keep defaults
              }
            }
            if (!active) return;
            const hydratedOutfit: StudioLayer = {
              ...latestStateRef.current.outfitLayer,
              src: targetSrc,
              naturalWidth: natW,
              naturalHeight: natH,
              transform: {
                ...latestStateRef.current.outfitLayer.transform,
                scale: savedScale ?? latestStateRef.current.outfitLayer.transform.scale,
              },
            };
            latestStateRef.current.outfitLayer = hydratedOutfit;
            setOutfitLayer(hydratedOutfit);
            setHistory((prev) =>
              prev.length === 1
                ? [{ ...prev[0], outfitLayer: structuredClone(hydratedOutfit) }]
                : prev
            );
          }
        }
      } catch {
        // Fallback silently to localStorage state
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const pushSnapshot = useCallback(
    (snapshot: StudioSnapshot) => {
      setHistory((prev) => {
        const truncated = prev.slice(0, historyIdx + 1);
        const next = [...truncated, snapshot].slice(-35);
        setHistoryIdx(next.length - 1);
        return next;
      });
      setIsDirty(true);
    },
    [historyIdx]
  );

  const handleCommitHistory = useCallback(() => {
    pushSnapshot({
      personLayer: structuredClone(latestStateRef.current.personLayer),
      outfitLayer: structuredClone(latestStateRef.current.outfitLayer),
      background: latestStateRef.current.background,
    });
  }, [pushSnapshot]);

  const handleChangeLayerLive = useCallback(
    (id: LayerId, updater: (layer: StudioLayer) => StudioLayer) => {
      if (id === 'person') {
        setPersonLayer((prev) => {
          const next = updater(prev);
          latestStateRef.current.personLayer = next;
          return next;
        });
      } else {
        setOutfitLayer((prev) => {
          const next = updater(prev);
          latestStateRef.current.outfitLayer = next;
          return next;
        });
      }
      setIsDirty(true);
    },
    []
  );

  const handleCommitLayerUpdate = useCallback(
    (id: LayerId, updater: (layer: StudioLayer) => StudioLayer) => {
      const nextPerson =
        id === 'person'
          ? updater(latestStateRef.current.personLayer)
          : latestStateRef.current.personLayer;
      const nextOutfit =
        id === 'outfit'
          ? updater(latestStateRef.current.outfitLayer)
          : latestStateRef.current.outfitLayer;

      setPersonLayer(nextPerson);
      setOutfitLayer(nextOutfit);
      latestStateRef.current = {
        personLayer: nextPerson,
        outfitLayer: nextOutfit,
        background: latestStateRef.current.background,
      };
      pushSnapshot({
        personLayer: structuredClone(nextPerson),
        outfitLayer: structuredClone(nextOutfit),
        background: latestStateRef.current.background,
      });
    },
    [pushSnapshot]
  );

  const handleChangeBackground = useCallback(
    (bg: StudioBackground) => {
      setBackground(bg);
      latestStateRef.current.background = bg;
      pushSnapshot({
        personLayer: structuredClone(latestStateRef.current.personLayer),
        outfitLayer: structuredClone(latestStateRef.current.outfitLayer),
        background: bg,
      });
    },
    [pushSnapshot]
  );

  const handleApplySmartBlendResult = useCallback(
    (nextPerson: StudioLayer, nextOutfit: StudioLayer, nextBg: StudioBackground) => {
      setPersonLayer(nextPerson);
      setOutfitLayer(nextOutfit);
      setBackground(nextBg);
      latestStateRef.current = {
        personLayer: nextPerson,
        outfitLayer: nextOutfit,
        background: nextBg,
      };
      pushSnapshot({
        personLayer: structuredClone(nextPerson),
        outfitLayer: structuredClone(nextOutfit),
        background: nextBg,
      });
    },
    [pushSnapshot]
  );

  const handleSwapLayerOrder = useCallback(() => {
    const pZ = latestStateRef.current.personLayer.zIndex;
    const oZ = latestStateRef.current.outfitLayer.zIndex;
    const nextPerson = { ...latestStateRef.current.personLayer, zIndex: oZ };
    const nextOutfit = { ...latestStateRef.current.outfitLayer, zIndex: pZ };
    setPersonLayer(nextPerson);
    setOutfitLayer(nextOutfit);
    latestStateRef.current.personLayer = nextPerson;
    latestStateRef.current.outfitLayer = nextOutfit;
    pushSnapshot({
      personLayer: structuredClone(nextPerson),
      outfitLayer: structuredClone(nextOutfit),
      background: latestStateRef.current.background,
    });
    notify('info', 'تم تبديل ترتيب الطبقات بنجاح.');
  }, [notify, pushSnapshot]);

  const handleResetLayer = useCallback(
    (id: LayerId) => {
      handleCommitLayerUpdate(id, (prev) => {
        const savedOutfitScale =
          id === 'outfit'
            ? getSavedScaleForOutfitSync(prev.src, customOutfits, outfitScales)
            : null;
        return {
          ...prev,
          visible: true,
          locked: false,
          crop: null,
          transform: {
            x: CANVAS_WIDTH / 2,
            y: id === 'person' ? CANVAS_HEIGHT * 0.44 : CANVAS_HEIGHT * 0.69,
            scale: id === 'person' ? 1 : savedOutfitScale ?? 0.95,
            rotation: 0,
            opacity: 1,
            flipX: false,
          },
          filters: {
            brightness: 100,
            contrast: 100,
            saturation: 100,
            sharpness: 0,
          },
        };
      });
      notify('info', 'تمت إعادة ضبط إعدادات الطبقة.');
    },
    [customOutfits, handleCommitLayerUpdate, notify, outfitScales]
  );

  const handleSetDefaultOutfit = useCallback(
    async (dataUrl: string | null, name?: string) => {
      try {
        await savePreferenceToDB(DEFAULT_OUTFIT_STORAGE_KEY, dataUrl ?? 'none');
      } catch {
        // Ignore IDB failure and proceed with localStorage
      }
      try {
        if (dataUrl) {
          try {
            localStorage.setItem(DEFAULT_OUTFIT_STORAGE_KEY, dataUrl);
          } catch {
            // If huge PNG exceeds localStorage quota, store marker and rely on IndexedDB
            localStorage.setItem(DEFAULT_OUTFIT_STORAGE_KEY, '__idb__');
          }
          setDefaultOutfitSrc(dataUrl);
          notify('success', `تم حفظ «${name ?? 'الزي'}» كزي افتراضي بنجاح.`);
        } else {
          localStorage.setItem(DEFAULT_OUTFIT_STORAGE_KEY, 'none');
          setDefaultOutfitSrc(null);
          notify('info', 'تم إلغاء تعيين الزي الافتراضي.');
        }
      } catch {
        notify('warning', 'تعذر حفظ الزي الافتراضي في ذاكرة المتصفح.');
      }
    },
    [notify]
  );

  const handleSaveOutfitScale = useCallback(
    async (dataUrl: string, scale: number) => {
      const nextMap = await saveOutfitScalePref(dataUrl, scale, customOutfits);
      setOutfitScales(nextMap);
      notify(
        'success',
        `تم حفظ حجم الزي (${Math.round(scale * 100)}%) بنجاح لاستعادته تلقائياً في الزيارات القادمة.`
      );
    },
    [customOutfits, notify]
  );

  const handleAddCustomOutfit = useCallback(
    async (dataUrl: string, fileName: string) => {
      const isBuiltIn = getBuiltInOutfits().some((o) => o.dataUrl === dataUrl);
      if (isBuiltIn) return;
      const existing = customOutfits.find((o) => o.dataUrl === dataUrl);
      if (existing) return;

      const cleanTitle =
        fileName.replace(/\.[^/.]+$/, '').trim() || `زي مخصص ${customOutfits.length + 1}`;
      const newOutfit: OutfitTemplate = {
        id: hashOutfitDataUrl(dataUrl),
        name: cleanTitle,
        category: 'أزياء مخصصة',
        description: 'زي PNG مضاف من جهازك',
        collarYRatio: 0.22,
        dataUrl,
        isCustom: true,
      };
      try {
        await saveCustomOutfitToDB(newOutfit);
      } catch {
        // Keep in memory even if IDB fails
      }
      setCustomOutfits((prev) => [newOutfit, ...prev]);
    },
    [customOutfits]
  );

  const handleClearPersonFromWorkspace = useCallback(() => {
    handleCommitLayerUpdate('person', (prev) => ({
      ...prev,
      src: null,
      originalSrc: null,
      processingState: undefined,
      naturalWidth: 0,
      naturalHeight: 0,
      crop: null,
      locked: false,
      visible: true,
      transform: {
        x: CANVAS_WIDTH / 2,
        y: CANVAS_HEIGHT * 0.44,
        scale: 1,
        rotation: 0,
        opacity: 1,
        flipX: false,
      },
      filters: {
        brightness: 100,
        contrast: 100,
        saturation: 100,
        sharpness: 0,
      },
    }));
    notify('info', 'تم حذف صورة الشخص من مساحة العمل مع الإبقاء على طبقة الزي كما هي.');
  }, [handleCommitLayerUpdate, notify]);

  const handleClearOutfitFromWorkspace = useCallback(() => {
    handleCommitLayerUpdate('outfit', (prev) => ({
      ...prev,
      src: null,
      naturalWidth: 0,
      naturalHeight: 0,
      crop: null,
      locked: false,
      visible: true,
      transform: {
        x: CANVAS_WIDTH / 2,
        y: CANVAS_HEIGHT * 0.69,
        scale: 0.95,
        rotation: 0,
        opacity: 1,
        flipX: false,
      },
      filters: {
        brightness: 100,
        contrast: 100,
        saturation: 100,
        sharpness: 0,
      },
    }));
    notify('info', 'تمت إزالة الزي من مساحة العمل مع الإبقاء على صورة الشخص دون مساس.');
  }, [handleCommitLayerUpdate, notify]);

  const handleDeleteOutfit = useCallback(
    async (target: { id?: string; dataUrl: string; name?: string; isCustom?: boolean }) => {
      if (target.isCustom && target.id) {
        try {
          await deleteCustomOutfitFromDB(target.id);
        } catch {
          // Ignore IDB error
        }
        setCustomOutfits((prev) => prev.filter((o) => o.id !== target.id));
      } else if (target.id) {
        const nextHidden = await hideBuiltInOutfitIdPref(target.id);
        setHiddenBuiltInIds(nextHidden);
      }

      if (defaultOutfitSrc === target.dataUrl) {
        try {
          localStorage.setItem(DEFAULT_OUTFIT_STORAGE_KEY, 'none');
          await savePreferenceToDB(DEFAULT_OUTFIT_STORAGE_KEY, 'none');
        } catch {
          // Ignore
        }
        setDefaultOutfitSrc(null);
      }

      if (latestStateRef.current.outfitLayer.src === target.dataUrl) {
        handleClearOutfitFromWorkspace();
      }

      notify('info', `تم حذف «${target.name ?? 'الزي'}» مع الإبقاء على صورة الشخص دون مساس.`);
    },
    [defaultOutfitSrc, handleClearOutfitFromWorkspace, notify]
  );

  const handleRestoreBuiltInOutfits = useCallback(async () => {
    const next = await restoreAllBuiltInOutfitsPref();
    setHiddenBuiltInIds(next);
    notify('success', 'تمت استعادة جميع الأزياء الافتراضية الجاهزة.');
  }, [notify]);

  const handleUndo = useCallback(() => {
    if (historyIdx <= 0) return;
    const target = history[historyIdx - 1];
    setHistoryIdx(historyIdx - 1);
    setPersonLayer(structuredClone(target.personLayer));
    setOutfitLayer(structuredClone(target.outfitLayer));
    setBackground(target.background);
    setIsDirty(true);
  }, [history, historyIdx]);

  const handleRedo = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const target = history[historyIdx + 1];
    setHistoryIdx(historyIdx + 1);
    setPersonLayer(structuredClone(target.personLayer));
    setOutfitLayer(structuredClone(target.outfitLayer));
    setBackground(target.background);
    setIsDirty(true);
  }, [history, historyIdx]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const persistCurrentProject = useCallback(
    async (opts?: { forceNew?: boolean; customName?: string; silent?: boolean }) => {
      const pLayer = latestStateRef.current.personLayer;
      const oLayer = latestStateRef.current.outfitLayer;
      const bg = latestStateRef.current.background;

      if (!pLayer.src && !oLayer.src && opts?.silent) return;

      if (!opts?.silent) setIsSaving(true);
      try {
        const id =
          opts?.forceNew || !currentProjectId ? `proj_${Date.now()}` : currentProjectId;
        const name = opts?.customName || currentProjectName;
        const created = opts?.forceNew ? Date.now() : currentCreatedAt;

        const thumbCanvas = renderCompositeCanvas(
          pLayer,
          oLayer,
          personImg,
          outfitImg,
          bg,
          CANVAS_WIDTH,
          CANVAS_HEIGHT,
          0.35
        );

        const project: StudioProject = {
          id,
          name,
          createdAt: created,
          updatedAt: Date.now(),
          canvasWidth: CANVAS_WIDTH,
          canvasHeight: CANVAS_HEIGHT,
          background: bg,
          personLayer: structuredClone(pLayer),
          outfitLayer: structuredClone(oLayer),
          thumbnailDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.8),
        };

        await saveProjectToDB(project);
        setCurrentProjectId(id);
        setCurrentProjectName(name);
        setCurrentCreatedAt(created);
        setLastAutoSaveAt(Date.now());
        setIsDirty(false);
        await refreshProjects();

        if (!opts?.silent) {
          notify('success', `تم حفظ المشروع «${name}» محلياً بنجاح.`);
        }
      } catch (err) {
        if (!opts?.silent) {
          notify('error', err instanceof Error ? err.message : 'تعذر حفظ المشروع.');
        }
      } finally {
        if (!opts?.silent) setIsSaving(false);
      }
    },
    [
      currentCreatedAt,
      currentProjectId,
      currentProjectName,
      notify,
      outfitImg,
      personImg,
      refreshProjects,
    ]
  );

  useEffect(() => {
    if (!autoSaveEnabled) return;
    const timer = window.setInterval(() => {
      if (isDirty && (latestStateRef.current.personLayer.src || latestStateRef.current.outfitLayer.src)) {
        persistCurrentProject({ silent: true });
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [autoSaveEnabled, isDirty, persistCurrentProject]);

  const handleOpen4RPrintFromComposite = () => {
    if (!personLayer.src && !outfitLayer.src) {
      notify('warning', 'يرجى استيراد صورة الشخص أو الزي أولاً لتجهيز ورقة الطباعة.');
      return;
    }
    const highRes = renderCompositeCanvas(
      personLayer,
      outfitLayer,
      personImg,
      outfitImg,
      background,
      CANVAS_WIDTH,
      CANVAS_HEIGHT,
      1.5
    );
    setCompositePrintUrl(highRes.toDataURL('image/png'));
  };

  const handleTriggerBrowserPrint = useCallback(
    (sheetDataUrl: string, widthMm: number, heightMm: number) => {
      document.documentElement.style.setProperty('--print-w', `${widthMm}mm`);
      document.documentElement.style.setProperty('--print-h', `${heightMm}mm`);

      let styleEl = document.getElementById('dynamic-print-page-style') as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'dynamic-print-page-style';
        document.head.appendChild(styleEl);
      }
      const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
      styleEl.textContent = `@media print { @page { size: ${widthMm}mm ${heightMm}mm ${orientation}; margin: 0 !important; } }`;

      setBrowserPrintSheetUrl(sheetDataUrl);
      window.setTimeout(() => {
        window.print();
      }, 160);
    },
    []
  );

  const handleUseCameraInWorkspace = async (dataUrl: string) => {
    try {
      const img = await loadImage(dataUrl);
      handleCommitLayerUpdate('person', (prev) => ({
        ...prev,
        src: dataUrl,
        originalSrc: dataUrl,
        processingState: { bgRemoved: false, qualityEnhanced: false },
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        visible: true,
        crop: null,
        transform: {
          ...prev.transform,
          x: CANVAS_WIDTH / 2,
          y: CANVAS_HEIGHT * 0.44,
          scale: 1,
          rotation: 0,
        },
      }));
      setSelectedLayerId('person');
      setActiveSection('workspace');
      notify('success', 'تمت إضافة صورة الكاميرا إلى الطبقة 1 (صورة الشخص).');
    } catch {
      notify('error', 'تعذر تحميل الصورة الملتقطة.');
    }
  };

  const handleLoadProject = (proj: StudioProject) => {
    const p = structuredClone(proj.personLayer);
    const o = structuredClone(proj.outfitLayer);
    setPersonLayer(p);
    setOutfitLayer(o);
    setBackground(proj.background);
    setCurrentProjectId(proj.id);
    setCurrentProjectName(proj.name);
    setCurrentCreatedAt(proj.createdAt);
    setHistory([{ personLayer: p, outfitLayer: o, background: proj.background }]);
    setHistoryIdx(0);
    setIsDirty(false);
    setActiveSection('workspace');
    notify('success', `تم فتح مشروع «${proj.name}» بكامل طبقاته المستقلة.`);
  };

  const handleCreateNewProject = () => {
    const p = createInitialPersonLayer();
    const o = createInitialOutfitLayer(defaultOutfitSrc, outfitScales, customOutfits);
    setPersonLayer(p);
    setOutfitLayer(o);
    setBackground('white');
    setCurrentProjectId(null);
    setCurrentProjectName(`مشروع جديد ${projects.length + 1}`);
    setCurrentCreatedAt(Date.now());
    setHistory([{ personLayer: p, outfitLayer: o, background: 'white' }]);
    setHistoryIdx(0);
    setIsDirty(false);
    setActiveSection('workspace');
    notify('info', 'تم إنشاء مساحة عمل جديدة.');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F6F2] text-zinc-900 dark:bg-[#0C0D10] dark:text-zinc-100">
      <StudioHeader
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        canUndo={historyIdx > 0}
        canRedo={historyIdx < history.length - 1}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSaveProject={() => persistCurrentProject()}
        isSaving={isSaving}
        isOnline={isOnline}
      />

      <main className="no-print flex-1 pb-12">
        {activeSection === 'workspace' && (
          <WorkspaceView
            canvasWidth={CANVAS_WIDTH}
            canvasHeight={CANVAS_HEIGHT}
            background={background}
            onChangeBackground={handleChangeBackground}
            personLayer={personLayer}
            outfitLayer={outfitLayer}
            personImg={personImg}
            outfitImg={outfitImg}
            selectedLayerId={selectedLayerId}
            onSelectLayer={setSelectedLayerId}
            onChangeLayerLive={handleChangeLayerLive}
            onCommitLayerUpdate={handleCommitLayerUpdate}
            onApplySmartBlendResult={handleApplySmartBlendResult}
            onCommitHistory={handleCommitHistory}
            onSwapLayerOrder={handleSwapLayerOrder}
            onResetLayer={handleResetLayer}
            onOpen4RPrintFromComposite={handleOpen4RPrintFromComposite}
            onSwitchToCamera={() => setActiveSection('camera')}
            defaultOutfitSrc={defaultOutfitSrc}
            onSetDefaultOutfit={handleSetDefaultOutfit}
            outfitScales={outfitScales}
            customOutfits={customOutfits}
            hiddenBuiltInIds={hiddenBuiltInIds}
            onSaveOutfitScale={handleSaveOutfitScale}
            onAddCustomOutfit={handleAddCustomOutfit}
            onDeleteOutfit={handleDeleteOutfit}
            onClearOutfitFromWorkspace={handleClearOutfitFromWorkspace}
            onClearPersonFromWorkspace={handleClearPersonFromWorkspace}
            onRestoreBuiltInOutfits={handleRestoreBuiltInOutfits}
            isOnline={isOnline}
            onNotify={notify}
          />
        )}

        {activeSection === 'quick-print' && (
          <Print4RStudio
            sourceDataUrl={quickPrintUrl}
            onSetSourceDataUrl={setQuickPrintUrl}
            onTriggerBrowserPrint={handleTriggerBrowserPrint}
            onNotify={notify}
          />
        )}

        {activeSection === 'camera' && (
          <CameraView
            onUseInWorkspace={handleUseCameraInWorkspace}
            onSendToQuickPrint={(dataUrl) => {
              setQuickPrintUrl(dataUrl);
              setActiveSection('quick-print');
            }}
            onNotify={notify}
          />
        )}

        {activeSection === 'projects' && (
          <ProjectsView
            projects={projects}
            currentProjectId={currentProjectId}
            currentProjectName={currentProjectName}
            autoSaveEnabled={autoSaveEnabled}
            lastAutoSaveAt={lastAutoSaveAt}
            onToggleAutoSave={setAutoSaveEnabled}
            onSaveCurrentAs={async (name) => {
              await persistCurrentProject({ forceNew: true, customName: name });
            }}
            onLoadProject={handleLoadProject}
            onRenameProject={async (id, newName) => {
              await renameProjectInDB(id, newName);
              if (id === currentProjectId) setCurrentProjectName(newName);
              await refreshProjects();
              notify('success', 'تم تحديث اسم المشروع.');
            }}
            onDeleteProject={async (id) => {
              await deleteProjectFromDB(id);
              if (id === currentProjectId) setCurrentProjectId(null);
              await refreshProjects();
              notify('info', 'تم حذف المشروع.');
            }}
            onCreateNewProject={handleCreateNewProject}
          />
        )}
      </main>

      {/* Instant Print Modal over Workspace */}
      {compositePrintUrl && (
        <Print4RStudio
          isModal
          sourceDataUrl={compositePrintUrl}
          onClose={() => setCompositePrintUrl(null)}
          onTriggerBrowserPrint={handleTriggerBrowserPrint}
          onNotify={notify}
        />
      )}

      {!isOnline && (
        <div className="no-print fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/95 px-3.5 py-2 text-xs font-semibold text-amber-200 shadow-lg">
          <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />
          <span>وضع عدم الاتصال — جميع أدوات التحرير والطباعة والحفظ تعمل محلياً</span>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-4 left-4 z-50 flex max-w-md items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold shadow-xl ${
            toast.type === 'error'
              ? 'border-red-500/40 bg-red-950 text-red-100'
              : toast.type === 'warning'
              ? 'border-amber-500/40 bg-amber-950 text-amber-100'
              : toast.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950 text-emerald-100'
              : 'border-zinc-700 bg-zinc-900 text-zinc-100'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : toast.type === 'info' ? (
            <Info className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-70 hover:opacity-100 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {browserPrintSheetUrl &&
        createPortal(
          <div id="print-sheet-portal" className="hidden print:block">
            <img src={browserPrintSheetUrl} alt="ورقة طباعة استوديو أبو تمام" />
          </div>,
          document.body
        )}
    </div>
  );
}
