import { OutfitTemplate, StudioProject } from '../types/studio';

const DB_NAME = 'abu_tammam_studio_db';
const DB_VERSION = 2;
const STORE_NAME = 'projects';
const CUSTOM_OUTFITS_STORE = 'custom_outfits';
const PREFS_STORE = 'preferences';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('المتصفح لا يدعم IndexedDB للتخزين المحلي.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(CUSTOM_OUTFITS_STORE)) {
        db.createObjectStore(CUSTOM_OUTFITS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PREFS_STORE)) {
        db.createObjectStore(PREFS_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('تعذر فتح قاعدة البيانات المحلية.'));
  });
}

export async function getAllProjects(): Promise<StudioProject[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as StudioProject[]) ?? [];
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('تعذر قراءة المشاريع المحفوظة.'));
  });
}

export async function getProjectById(id: string): Promise<StudioProject | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as StudioProject) ?? null);
    req.onerror = () => reject(req.error ?? new Error('تعذر تحميل المشروع.'));
  });
}

export async function saveProjectToDB(project: StudioProject): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(project);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('تعذر حفظ المشروع محلياً.'));
  });
}

export async function renameProjectInDB(id: string, newName: string): Promise<void> {
  const existing = await getProjectById(id);
  if (!existing) return;
  await saveProjectToDB({
    ...existing,
    name: newName.trim() || existing.name,
    updatedAt: Date.now(),
  });
}

export async function deleteProjectFromDB(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('تعذر حذف المشروع.'));
  });
}

export async function getAllCustomOutfits(): Promise<OutfitTemplate[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CUSTOM_OUTFITS_STORE, 'readonly');
    const store = tx.objectStore(CUSTOM_OUTFITS_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      resolve((req.result as OutfitTemplate[]) ?? []);
    };
    req.onerror = () => reject(req.error ?? new Error('تعذر قراءة الأزياء المخصصة.'));
  });
}

export async function saveCustomOutfitToDB(outfit: OutfitTemplate): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CUSTOM_OUTFITS_STORE, 'readwrite');
    const store = tx.objectStore(CUSTOM_OUTFITS_STORE);
    const req = store.put(outfit);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('تعذر حفظ الزي المخصص.'));
  });
}

export async function deleteCustomOutfitFromDB(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CUSTOM_OUTFITS_STORE, 'readwrite');
    const store = tx.objectStore(CUSTOM_OUTFITS_STORE);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('تعذر حذف الزي المخصص.'));
  });
}

export async function getPreferenceFromDB<T>(key: string): Promise<T | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PREFS_STORE, 'readonly');
    const store = tx.objectStore(PREFS_STORE);
    const req = store.get(key);
    req.onsuccess = () => {
      const record = req.result as { key: string; value: T } | undefined;
      resolve(record ? record.value : null);
    };
    req.onerror = () => reject(req.error ?? new Error('تعذر قراءة التفضيلات المحفوظة.'));
  });
}

export async function savePreferenceToDB<T>(key: string, value: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PREFS_STORE, 'readwrite');
    const store = tx.objectStore(PREFS_STORE);
    const req = store.put({ key, value });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('تعذر حفظ التفضيلات محلياً.'));
  });
}

