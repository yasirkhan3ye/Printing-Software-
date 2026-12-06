import {
  AssetRecord,
  CellItem,
  CustomLabelDesign,
  PaperSpec,
  SavedTemplate,
  SheetLayout,
  StudioPreferences,
} from '../types/studio';

const LS_KEYS = {
  SPEC: 'ogps_paper_spec_v1',
  LAYOUT: 'ogps_sheet_layout_v1',
  TRAY: 'ogps_item_tray_v1',
  TEMPLATES: 'ogps_saved_templates_v1',
  LABEL_DESIGNS: 'ogps_label_designs_v1',
  PREFS: 'ogps_preferences_v1',
};

const IDB_NAME = 'ogps_assets_db_v1';
const IDB_STORE = 'assets';

export function saveSpecToLS(spec: PaperSpec): void {
  try {
    localStorage.setItem(LS_KEYS.SPEC, JSON.stringify(spec));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSpecFromLS(): PaperSpec | null {
  try {
    const raw = localStorage.getItem(LS_KEYS.SPEC);
    return raw ? (JSON.parse(raw) as PaperSpec) : null;
  } catch {
    return null;
  }
}

export function saveLayoutToLS(layout: SheetLayout): void {
  try {
    localStorage.setItem(LS_KEYS.LAYOUT, JSON.stringify(layout));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLayoutFromLS(): SheetLayout | null {
  try {
    const raw = localStorage.getItem(LS_KEYS.LAYOUT);
    return raw ? (JSON.parse(raw) as SheetLayout) : null;
  } catch {
    return null;
  }
}

export function saveTrayToLS(tray: CellItem[]): void {
  try {
    localStorage.setItem(LS_KEYS.TRAY, JSON.stringify(tray));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTrayFromLS(): CellItem[] | null {
  try {
    const raw = localStorage.getItem(LS_KEYS.TRAY);
    return raw ? (JSON.parse(raw) as CellItem[]) : null;
  } catch {
    return null;
  }
}

export function saveTemplatesToLS(templates: SavedTemplate[]): void {
  try {
    localStorage.setItem(LS_KEYS.TEMPLATES, JSON.stringify(templates));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTemplatesFromLS(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(LS_KEYS.TEMPLATES);
    return raw ? (JSON.parse(raw) as SavedTemplate[]) : [];
  } catch {
    return [];
  }
}

export function saveLabelDesignsToLS(designs: CustomLabelDesign[]): void {
  try {
    localStorage.setItem(LS_KEYS.LABEL_DESIGNS, JSON.stringify(designs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLabelDesignsFromLS(): CustomLabelDesign[] {
  try {
    const raw = localStorage.getItem(LS_KEYS.LABEL_DESIGNS);
    return raw ? (JSON.parse(raw) as CustomLabelDesign[]) : [];
  } catch {
    return [];
  }
}

export function savePrefsToLS(prefs: StudioPreferences): void {
  try {
    localStorage.setItem(LS_KEYS.PREFS, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPrefsFromLS(): StudioPreferences | null {
  try {
    const raw = localStorage.getItem(LS_KEYS.PREFS);
    return raw ? (JSON.parse(raw) as StudioPreferences) : null;
  } catch {
    return null;
  }
}

// IndexedDB for uploaded PNG/JPG/SVG logos & rasterized PDF pages
function openAssetDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putAssetInIDB(asset: AssetRecord): Promise<void> {
  const db = await openAssetDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(asset);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllAssetsFromIDB(): Promise<AssetRecord[]> {
  try {
    const db = await openAssetDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as AssetRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteAssetFromIDB(id: string): Promise<void> {
  try {
    const db = await openAssetDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}
