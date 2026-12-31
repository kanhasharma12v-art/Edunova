// Client-side resilient Auto-Backup (IndexedDB + localStorage rolling snapshot)
// Ensures classes, subjects, chapters, quizzes, student names, and preferences survive
// browser refreshes, app updates, and temporary server restarts.

const IDB_NAME = 'edunova_auto_backup_db';
const IDB_STORE = 'snapshots';
const LATEST_KEY = 'latest';
const META_KEY = 'edunova_auto_backup_meta_v1';
const FALLBACK_KEY = 'edunova_auto_backup_latest_v1';

export interface AutoBackupPayload {
  savedAt: string;
  version: number;
  data: Record<string, string>;
}

export interface AutoBackupMeta {
  savedAt: string;
  keyCount: number;
  approxBytes: number;
}

const BACKUP_KEY_PREFIXES = [
  'edunova_student_name_backup_',
  'edunova_cached_profile_',
  'edunova_ended_class_ids_',
  'edunova_deleted_live_class_ids',
  'edunova_subjects',
  'edunova_managed_subjects',
  'edunova_chapter_folders',
  'edunova_subject_folders',
  'edunova_live_classes',
  'edunova_materials',
  'edunova_quizzes',
  'edunova_quiz_attempts',
  'edunova_player_volume',
  'edunova_player_speed',
  'edunova_watch_progress',
];

function openBackupDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function collectCriticalLocalData(): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof localStorage === 'undefined') return out;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k === FALLBACK_KEY || k === META_KEY) continue;
      if (BACKUP_KEY_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        const val = localStorage.getItem(k);
        if (val !== null && val.length < 400_000) {
          out[k] = val;
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  return out;
}

export async function runLocalAutoBackup(): Promise<AutoBackupMeta | null> {
  const data = collectCriticalLocalData();
  const keys = Object.keys(data);
  if (keys.length === 0) return null;

  const payload: AutoBackupPayload = {
    savedAt: new Date().toISOString(),
    version: 1,
    data,
  };
  const serialized = JSON.stringify(payload);
  const meta: AutoBackupMeta = {
    savedAt: payload.savedAt,
    keyCount: keys.length,
    approxBytes: serialized.length,
  };

  try {
    const db = await openBackupDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(payload, LATEST_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      db.close();
    }
  } catch {
    // fall through to localStorage fallback
  }

  try {
    if (serialized.length < 1_500_000) {
      localStorage.setItem(FALLBACK_KEY, serialized);
    }
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // quota full — IndexedDB snapshot still holds latest backup
  }

  return meta;
}

export async function restoreMissingFromLocalBackup(): Promise<number> {
  if (typeof localStorage === 'undefined') return 0;
  let payload: AutoBackupPayload | null = null;

  try {
    const db = await openBackupDb();
    if (db) {
      payload = await new Promise<AutoBackupPayload | null>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(LATEST_KEY);
          req.onsuccess = () => resolve((req.result as AutoBackupPayload) || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      db.close();
    }
  } catch {
    payload = null;
  }

  if (!payload) {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      if (raw) payload = JSON.parse(raw) as AutoBackupPayload;
    } catch {
      payload = null;
    }
  }

  if (!payload || !payload.data) return 0;

  let restoredCount = 0;
  for (const [k, v] of Object.entries(payload.data)) {
    try {
      // Only restore missing keys so newer live updates are NEVER overwritten
      if (localStorage.getItem(k) === null && typeof v === 'string') {
        localStorage.setItem(k, v);
        restoredCount += 1;
      }
    } catch {
      // ignore quota errors
    }
  }
  return restoredCount;
}

export function getLocalAutoBackupMeta(): AutoBackupMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as AutoBackupMeta) : null;
  } catch {
    return null;
  }
}

let autoBackupTimer: number | null = null;
export function startAutomaticBackupLoop(): () => void {
  if (typeof window === 'undefined') return () => {};
  void restoreMissingFromLocalBackup().then(() => runLocalAutoBackup());
  if (autoBackupTimer !== null) window.clearInterval(autoBackupTimer);
  autoBackupTimer = window.setInterval(() => {
    void runLocalAutoBackup();
  }, 5 * 60 * 1000);
  const onVis = () => {
    if (document.visibilityState === 'hidden') {
      void runLocalAutoBackup();
    }
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('beforeunload', onVis);
  return () => {
    if (autoBackupTimer !== null) {
      window.clearInterval(autoBackupTimer);
      autoBackupTimer = null;
    }
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('beforeunload', onVis);
  };
}
