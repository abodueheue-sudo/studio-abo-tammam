import { OutfitTemplate } from '../types/studio';
import { getPreferenceFromDB, savePreferenceToDB } from './indexedDb';
import { getBuiltInOutfits } from './outfitLibrary';

export const DEFAULT_OUTFIT_STORAGE_KEY = 'abu_tammam_default_outfit';
export const OUTFIT_SCALES_STORAGE_KEY = 'abu_tammam_outfit_scales';
export const HIDDEN_OUTFITS_STORAGE_KEY = 'abu_tammam_hidden_outfits';

export function hashOutfitDataUrl(dataUrl: string): string {
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(dataUrl.length / 2048));
  for (let i = 0; i < dataUrl.length; i += step) {
    hash ^= dataUrl.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `custom_${(hash >>> 0).toString(16)}_${dataUrl.length}`;
}

export function resolveOutfitKey(
  dataUrl: string | null,
  customOutfits: OutfitTemplate[] = []
): string | null {
  if (!dataUrl) return null;
  const builtIn = getBuiltInOutfits().find((o) => o.dataUrl === dataUrl);
  if (builtIn) return builtIn.id;

  const custom = customOutfits.find((o) => o.dataUrl === dataUrl);
  if (custom) return custom.id;

  return hashOutfitDataUrl(dataUrl);
}

export function getSavedOutfitScalesSync(): Record<string, number> {
  try {
    const raw = localStorage.getItem(OUTFIT_SCALES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function getSavedScaleForOutfitSync(
  dataUrl: string | null,
  customOutfits: OutfitTemplate[] = [],
  scalesMap?: Record<string, number>
): number | null {
  const key = resolveOutfitKey(dataUrl, customOutfits);
  if (!key) return null;
  const map = scalesMap ?? getSavedOutfitScalesSync();
  const val = map[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

export async function saveOutfitScalePref(
  dataUrl: string,
  scale: number,
  customOutfits: OutfitTemplate[] = []
): Promise<Record<string, number>> {
  const key = resolveOutfitKey(dataUrl, customOutfits);
  const current = getSavedOutfitScalesSync();
  if (!key) return current;

  const cleanScale = Number(Math.max(0.2, Math.min(3, scale)).toFixed(2));
  const next = { ...current, [key]: cleanScale };

  try {
    localStorage.setItem(OUTFIT_SCALES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage quota failure; IndexedDB remains authoritative
  }

  try {
    await savePreferenceToDB(OUTFIT_SCALES_STORAGE_KEY, next);
  } catch {
    // Ignore if IndexedDB unavailable
  }

  return next;
}

export function getHiddenBuiltInOutfitIdsSync(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_OUTFITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function hideBuiltInOutfitIdPref(id: string): Promise<string[]> {
  const current = getHiddenBuiltInOutfitIdsSync();
  const next = current.includes(id) ? current : [...current, id];
  try {
    localStorage.setItem(HIDDEN_OUTFITS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  try {
    await savePreferenceToDB(HIDDEN_OUTFITS_STORAGE_KEY, next);
  } catch {
    // Ignore
  }
  return next;
}

export async function restoreAllBuiltInOutfitsPref(): Promise<string[]> {
  try {
    localStorage.setItem(HIDDEN_OUTFITS_STORAGE_KEY, JSON.stringify([]));
  } catch {
    // Ignore
  }
  try {
    await savePreferenceToDB(HIDDEN_OUTFITS_STORAGE_KEY, []);
  } catch {
    // Ignore
  }
  return [];
}

export async function hydratePreferencesFromDB(): Promise<{
  scales: Record<string, number>;
  hiddenIds: string[];
  defaultOutfitSrc: string | null | undefined;
}> {
  let scales = getSavedOutfitScalesSync();
  let hiddenIds = getHiddenBuiltInOutfitIdsSync();
  let defaultOutfitSrc: string | null | undefined = undefined;

  try {
    const dbScales = await getPreferenceFromDB<Record<string, number>>(OUTFIT_SCALES_STORAGE_KEY);
    if (dbScales && Object.keys(dbScales).length > 0) {
      scales = { ...dbScales, ...scales };
      try {
        localStorage.setItem(OUTFIT_SCALES_STORAGE_KEY, JSON.stringify(scales));
      } catch {
        // Ignore
      }
    }

    const dbHidden = await getPreferenceFromDB<string[]>(HIDDEN_OUTFITS_STORAGE_KEY);
    if (Array.isArray(dbHidden) && dbHidden.length > 0) {
      hiddenIds = Array.from(new Set([...hiddenIds, ...dbHidden]));
      try {
        localStorage.setItem(HIDDEN_OUTFITS_STORAGE_KEY, JSON.stringify(hiddenIds));
      } catch {
        // Ignore
      }
    }

    const dbDefault = await getPreferenceFromDB<string | null>(DEFAULT_OUTFIT_STORAGE_KEY);
    if (dbDefault !== null) {
      defaultOutfitSrc = dbDefault === 'none' ? null : dbDefault;
    }
  } catch {
    // Fallback cleanly to localStorage values
  }

  return { scales, hiddenIds, defaultOutfitSrc };
}
