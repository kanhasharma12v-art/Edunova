import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export type VaultCollectionKey =
  | 'liveClasses'
  | 'subjects'
  | 'subjectFolders'
  | 'chapterFolders'
  | 'topics'
  | 'materials'
  | 'quizzes'
  | 'doubts'
  | 'solutions'
  | 'students'
  | 'studentAccessCodes'
  | 'teachers'
  | 'teacherAssignments';

export type VisibilityMode = 'everyone' | 'teachers_admin' | 'admin_only' | 'trash';

export interface VisibilityRegistry {
  hiddenFromEveryone: Record<string, string[]>;
  hiddenFromStudents: Record<string, string[]>;
  hiddenByClass: Record<string, Record<string, string[]>>;
  updatedAt: string;
}

export interface BackupVaultItem {
  id: string;
  collection: VaultCollectionKey;
  entityId: string;
  title: string;
  subtitle?: string;
  visibility: VisibilityMode;
  hiddenClassLevels?: string[];
  source: 'cloud' | 'server' | 'local' | 'snapshot' | 'import';
  deletedAt?: string | null;
  snapshotPayload?: Record<string, any>;
  backedUpAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface BackupSnapshotMeta {
  id: string;
  label: string;
  reason?: string;
  totalItems: number;
  counts?: Record<string, number>;
  visibilitySummary?: Record<string, number>;
  createdAt: string;
  createdBy: string;
}

export const VAULT_COLLECTIONS: Array<{ key: VaultCollectionKey; label: string; firestorePath?: string }> = [
  { key: 'liveClasses', label: 'Live Classes', firestorePath: 'liveClasses' },
  { key: 'subjects', label: 'Subjects', firestorePath: 'subjects' },
  { key: 'subjectFolders', label: 'Subject Folders', firestorePath: 'subjectFolders' },
  { key: 'chapterFolders', label: 'Chapters', firestorePath: 'chapterFolders' },
  { key: 'topics', label: 'Topics', firestorePath: 'topics' },
  { key: 'materials', label: 'Materials', firestorePath: 'materials' },
  { key: 'quizzes', label: 'Quizzes', firestorePath: 'quizzes' },
  { key: 'doubts', label: 'Doubts', firestorePath: 'doubts' },
  { key: 'solutions', label: 'Solutions', firestorePath: 'solutions' },
  { key: 'students', label: 'Students', firestorePath: 'users' },
  { key: 'studentAccessCodes', label: 'Student Codes', firestorePath: 'studentAccessCodes' },
  { key: 'teachers', label: 'Teachers', firestorePath: 'teacherProfiles' },
  { key: 'teacherAssignments', label: 'Teacher Assignments', firestorePath: 'teacherAssignments' },
];

export const VAULT_CLASS_LEVELS = ['Class 9', 'Class 10', 'Class 11', 'Class 12'] as const;

const VISIBILITY_LOCAL_KEY = 'edunova_visibility_registry_v1';
const VISIBILITY_EVENT = 'edunova:visibility_registry_updated';

export const EMPTY_VISIBILITY_REGISTRY: VisibilityRegistry = {
  hiddenFromEveryone: {},
  hiddenFromStudents: {},
  hiddenByClass: {},
  updatedAt: '',
};

let memoryRegistry: VisibilityRegistry = EMPTY_VISIBILITY_REGISTRY;

function normalizeClassTag(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  const m = s.match(/(\d+)/);
  return m ? `class ${m[1]}` : s;
}

export function sanitizeVaultId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-:.@]/g, '_').slice(0, 60) || 'item';
}

export function makeVaultDocId(col: VaultCollectionKey, entityId: string): string {
  const raw = `${col}__${sanitizeVaultId(entityId)}`;
  return raw.slice(0, 124);
}

function sanitizePayloadValue(val: unknown, depth = 0): any {
  if (val === null || val === undefined) return undefined;
  if (depth > 6) return String(val).slice(0, 300);
  if (typeof val === 'string') return val.length > 18000 ? val.slice(0, 18000) : val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val
      .slice(0, 120)
      .map((item) => sanitizePayloadValue(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (!k || k.length > 100) continue;
      // Never back up raw plaintext passwords/access codes
      if (k === 'password' || k === 'plainCode' || k === 'issuedCode' || k === 'accessCode') continue;
      const cleaned = sanitizePayloadValue(v, depth + 1);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return undefined;
}

export function sanitizeForFirestoreMap(obj: Record<string, any>): Record<string, any> {
  return sanitizePayloadValue(obj, 0) || {};
}

export function normalizeVisibilityRegistry(raw: any): VisibilityRegistry {
  if (!raw || typeof raw !== 'object') return EMPTY_VISIBILITY_REGISTRY;
  const normStrMap = (src: any): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (!src || typeof src !== 'object') return out;
    for (const [k, v] of Object.entries(src)) {
      if (!Array.isArray(v)) continue;
      const cleaned = Array.from(new Set(v.map((x) => String(x || '').trim()).filter(Boolean)));
      if (cleaned.length > 0) out[k] = cleaned;
    }
    return out;
  };
  const normClassMap = (src: any): Record<string, Record<string, string[]>> => {
    const out: Record<string, Record<string, string[]>> = {};
    if (!src || typeof src !== 'object') return out;
    for (const [col, entityObj] of Object.entries(src)) {
      if (!entityObj || typeof entityObj !== 'object') continue;
      const inner: Record<string, string[]> = {};
      for (const [eid, list] of Object.entries(entityObj as Record<string, any>)) {
        if (!Array.isArray(list)) continue;
        const cleaned = Array.from(new Set(list.map((c) => String(c || '').trim()).filter(Boolean)));
        if (cleaned.length > 0) inner[eid] = cleaned;
      }
      if (Object.keys(inner).length > 0) out[col] = inner;
    }
    return out;
  };
  return {
    hiddenFromEveryone: normStrMap(raw.hiddenFromEveryone),
    hiddenFromStudents: normStrMap(raw.hiddenFromStudents),
    hiddenByClass: normClassMap(raw.hiddenByClass),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

function countRegistryEntries(reg: VisibilityRegistry): number {
  let total = 0;
  for (const list of Object.values(reg.hiddenFromEveryone)) total += list.length;
  for (const list of Object.values(reg.hiddenFromStudents)) total += list.length;
  for (const inner of Object.values(reg.hiddenByClass)) {
    for (const list of Object.values(inner)) total += list.length;
  }
  return total;
}

/**
 * Picks whichever visibility registry is genuinely newer so a fresh/wiped server
 * never overwrites permanent Cloud Firestore visibility rules with an empty state.
 */
export function pickNewerVisibilityRegistry(
  primary: VisibilityRegistry | null | undefined,
  secondary: VisibilityRegistry | null | undefined
): VisibilityRegistry {
  const a = normalizeVisibilityRegistry(primary);
  const b = normalizeVisibilityRegistry(secondary);
  const aTs = a.updatedAt ? Date.parse(a.updatedAt) || 0 : 0;
  const bTs = b.updatedAt ? Date.parse(b.updatedAt) || 0 : 0;
  if (aTs > bTs) return a;
  if (bTs > aTs) return b;
  const aCount = countRegistryEntries(a);
  const bCount = countRegistryEntries(b);
  if (bCount > aCount) return b;
  return a;
}

function loadRegistryFromLocal(): VisibilityRegistry {
  if (memoryRegistry.updatedAt) return memoryRegistry;
  if (typeof window === 'undefined') return EMPTY_VISIBILITY_REGISTRY;
  try {
    const raw = localStorage.getItem(VISIBILITY_LOCAL_KEY);
    if (raw) {
      const norm = normalizeVisibilityRegistry(JSON.parse(raw));
      memoryRegistry = norm;
      return norm;
    }
  } catch {
    // ignore storage errors
  }
  return EMPTY_VISIBILITY_REGISTRY;
}

export function publishVisibilityRegistry(next: VisibilityRegistry): void {
  const norm = normalizeVisibilityRegistry(next);
  memoryRegistry = norm;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(VISIBILITY_LOCAL_KEY, JSON.stringify(norm));
    } catch {
      // ignore quota errors
    }
    window.dispatchEvent(new CustomEvent(VISIBILITY_EVENT, { detail: norm }));
  }
}

export function getVisibilityMode(
  registry: VisibilityRegistry,
  col: VaultCollectionKey,
  entityId: string,
  deletedAt?: string | null
): VisibilityMode {
  if (deletedAt) return 'trash';
  if ((registry.hiddenFromEveryone[col] || []).includes(entityId)) return 'admin_only';
  if ((registry.hiddenFromStudents[col] || []).includes(entityId)) return 'teachers_admin';
  return 'everyone';
}

export function isItemVisibleForRole(
  registry: VisibilityRegistry | null | undefined,
  col: VaultCollectionKey,
  entityId: string | undefined | null,
  role: 'student' | 'teacher' | 'admin' | null | undefined,
  classLevel?: string | null
): boolean {
  if (!entityId || role === 'admin') return true;
  const reg = registry || EMPTY_VISIBILITY_REGISTRY;
  if ((reg.hiddenFromEveryone[col] || []).includes(entityId)) {
    return false;
  }
  if (role === 'student' || !role) {
    if ((reg.hiddenFromStudents[col] || []).includes(entityId)) {
      return false;
    }
    const hiddenClasses = reg.hiddenByClass[col]?.[entityId];
    if (hiddenClasses && hiddenClasses.length > 0 && classLevel) {
      const normStudent = normalizeClassTag(classLevel);
      if (hiddenClasses.some((c) => normalizeClassTag(c) === normStudent)) {
        return false;
      }
    }
  }
  return true;
}

export function getVisibilityRegistrySync(): VisibilityRegistry {
  return loadRegistryFromLocal();
}

export async function fetchVisibilityRegistryFromCloud(): Promise<VisibilityRegistry | null> {
  if (!auth.currentUser) return null;
  try {
    const snap = await getDoc(doc(db, 'systemSettings', 'visibility_registry'));
    if (!snap.exists()) return null;
    return normalizeVisibilityRegistry(snap.data());
  } catch {
    return null;
  }
}

export async function fetchLiveKeysFromCloud(): Promise<Set<string>> {
  const keys = new Set<string>();
  if (!auth.currentUser) return keys;
  await Promise.all(
    VAULT_COLLECTIONS.map(async (meta) => {
      if (!meta.firestorePath) return;
      try {
        const snap = await getDocs(query(collection(db, meta.firestorePath), limit(400)));
        snap.forEach((d) => {
          const data = d.data() as Record<string, any>;
          if (meta.key === 'students' && data.role && data.role !== 'student') return;
          keys.add(makeVaultDocId(meta.key, d.id));
        });
      } catch {
        // skip unreadable collection safely
      }
    })
  );
  return keys;
}

export function useVisibilityRegistry(): VisibilityRegistry {
  const [registry, setRegistry] = useState<VisibilityRegistry>(() => loadRegistryFromLocal());

  useEffect(() => {
    let active = true;

    const applyIfNewer = (candidate: VisibilityRegistry) => {
      if (!active) return;
      const merged = pickNewerVisibilityRegistry(memoryRegistry, candidate);
      const prevTs = memoryRegistry.updatedAt;
      const prevCount = countRegistryEntries(memoryRegistry);
      const nextCount = countRegistryEntries(merged);
      if (merged.updatedAt !== prevTs || nextCount !== prevCount) {
        publishVisibilityRegistry(merged);
        setRegistry(merged);
      }
    };

    const fetchServer = async () => {
      try {
        const res = await fetch('/api/visibility', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (active && data?.registry) {
          applyIfNewer(normalizeVisibilityRegistry(data.registry));
        }
      } catch {
        // ignore network hiccup or static-only server host
      }
    };

    void fetchServer();
    const timer = window.setInterval(fetchServer, 15000);

    let unsubFirestore: (() => void) | null = null;
    const attachFirestoreListener = () => {
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }
      if (!auth.currentUser) return;
      try {
        unsubFirestore = onSnapshot(
          doc(db, 'systemSettings', 'visibility_registry'),
          (snap) => {
            if (!active || !snap.exists()) return;
            const norm = normalizeVisibilityRegistry(snap.data());
            applyIfNewer(norm);
          },
          () => {
            // ignore permission hiccups when switching accounts
          }
        );
      } catch {
        // ignore
      }
    };

    attachFirestoreListener();
    const unsubAuth = onAuthStateChanged(auth, () => {
      if (active) attachFirestoreListener();
    });

    const onLocal = (e: Event) => {
      const detail = (e as CustomEvent<VisibilityRegistry>).detail;
      if (detail) setRegistry(normalizeVisibilityRegistry(detail));
    };
    window.addEventListener(VISIBILITY_EVENT, onLocal);

    return () => {
      active = false;
      window.clearInterval(timer);
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
      window.removeEventListener(VISIBILITY_EVENT, onLocal);
    };
  }, []);

  return registry;
}

export async function saveVisibilityRegistryEverywhere(
  next: VisibilityRegistry,
  authHeaders: Record<string, string>
): Promise<VisibilityRegistry> {
  const payload: VisibilityRegistry = {
    ...normalizeVisibilityRegistry(next),
    updatedAt: new Date().toISOString(),
  };
  publishVisibilityRegistry(payload);

  // 1. Server mirror (instant effect for access-code users without Firebase Auth)
  await fetch('/api/admin/visibility', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ registry: payload }),
  }).catch(() => {});

  // 2. Permanent Firestore mirror
  if (auth.currentUser) {
    try {
      await setDoc(doc(db, 'systemSettings', 'visibility_registry'), payload);
    } catch (err) {
      console.warn('Firestore visibility registry sync notice:', err);
    }
  }
  return payload;
}

export function deriveItemLabels(col: VaultCollectionKey, raw: Record<string, any>): {
  title: string;
  subtitle: string;
} {
  const clean = (s: unknown) => String(s || '').trim();
  switch (col) {
    case 'liveClasses':
      return {
        title: clean(raw.title) || 'Live Class',
        subtitle: [clean(raw.subjectName), clean(raw.classLevel), clean(raw.teacherName), clean(raw.status)]
          .filter(Boolean)
          .join(' · '),
      };
    case 'subjects':
      return {
        title: clean(raw.name) || clean(raw.id) || 'Subject',
        subtitle: Array.isArray(raw.classLevels) && raw.classLevels.length > 0 ? raw.classLevels.join(', ') : 'All Classes',
      };
    case 'subjectFolders':
      return {
        title: clean(raw.name) || 'Subject Folder',
        subtitle: Array.isArray(raw.classLevels) && raw.classLevels.length > 0 ? raw.classLevels.join(', ') : 'Study Library',
      };
    case 'chapterFolders':
      return {
        title: clean(raw.name) || 'Chapter',
        subtitle: [clean(raw.subjectName), clean(raw.classLevel)].filter(Boolean).join(' · ') || 'Chapter Folder',
      };
    case 'topics':
      return {
        title: clean(raw.title) || 'Topic',
        subtitle: [clean(raw.subjectName), clean(raw.chapterTitle)].filter(Boolean).join(' · '),
      };
    case 'materials':
      return {
        title: clean(raw.title) || 'Study Material',
        subtitle: [clean(raw.type).toUpperCase(), clean(raw.subject), clean(raw.chapter)].filter(Boolean).join(' · '),
      };
    case 'quizzes':
      return {
        title: clean(raw.title) || 'Quiz',
        subtitle: [clean(raw.subject), clean(raw.chapter), clean(raw.source)].filter(Boolean).join(' · '),
      };
    case 'doubts':
      return {
        title: clean(raw.title || raw.questionText).slice(0, 120) || 'Student Doubt',
        subtitle: [clean(raw.subjectName), clean(raw.studentName), clean(raw.status)].filter(Boolean).join(' · '),
      };
    case 'solutions':
      return {
        title: clean(raw.text).slice(0, 100) || `Solution (${clean(raw.id).slice(0, 8)})`,
        subtitle: [clean(raw.teacherName), raw.videoUrl ? 'Video' : 'Text'].filter(Boolean).join(' · '),
      };
    case 'students':
      return {
        title: clean(raw.displayName || raw.name) || clean(raw.email) || 'Student',
        subtitle: [clean(raw.grade || raw.classLevel), clean(raw.stream), clean(raw.email)].filter(Boolean).join(' · '),
      };
    case 'studentAccessCodes':
      return {
        title: clean(raw.studentName) || 'Student Code',
        subtitle: [clean(raw.classLevel), clean(raw.stream), clean(raw.codeMask), clean(raw.status)].filter(Boolean).join(' · '),
      };
    case 'teachers':
      return {
        title: clean(raw.displayName || raw.name) || 'Teacher',
        subtitle: [clean(raw.email), clean(raw.status)].filter(Boolean).join(' · '),
      };
    case 'teacherAssignments':
      return {
        title: `${clean(raw.teacherName) || 'Teacher'} — ${clean(raw.subjectName) || 'Subject'}`,
        subtitle: [clean(raw.classLevel), clean(raw.batchId), clean(raw.status)].filter(Boolean).join(' · '),
      };
  }
}

export async function fetchAllVaultItemsFromCloud(): Promise<BackupVaultItem[]> {
  if (!auth.currentUser) return [];
  try {
    const snap = await getDocs(query(collection(db, 'backupVault'), limit(1500)));
    const items: BackupVaultItem[] = [];
    snap.forEach((d) => {
      const data = d.data() as BackupVaultItem;
      if (data?.id && data?.collection && data?.entityId) {
        items.push({ ...data, id: d.id });
      }
    });
    return items.sort((a, b) => (b.updatedAt || b.backedUpAt).localeCompare(a.updatedAt || a.backedUpAt));
  } catch (err) {
    console.warn('Could not load backupVault from Firestore:', err);
    return [];
  }
}

export async function fetchCloudBackupSnapshots(): Promise<BackupSnapshotMeta[]> {
  if (!auth.currentUser) return [];
  try {
    const snap = await getDocs(query(collection(db, 'backupSnapshots'), limit(40)));
    const list: BackupSnapshotMeta[] = [];
    snap.forEach((d) => {
      const data = d.data() as BackupSnapshotMeta;
      if (data?.id && data?.createdAt) {
        list.push({ ...data, id: d.id });
      }
    });
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    console.warn('Could not load backupSnapshots:', err);
    return [];
  }
}

export async function fetchLiveServerVaultSummary(authHeaders: Record<string, string>) {
  const res = await fetch('/api/admin/vault/summary', {
    headers: authHeaders,
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

/**
 * Gathers live data from BOTH Firestore AND the server store across every required
 * category (Live Classes, Students, Teachers, Subjects, Chapters, Materials, Quizzes, etc.)
 * and saves deduplicated permanent records into backupVault + a summary snapshot in backupSnapshots.
 * Preserves existing Admin visibility customizations unless missing.
 */
export async function createFullCloudBackupSnapshot(params: {
  reason?: string;
  label?: string;
  authHeaders: Record<string, string>;
  actorLabel: string;
  extraLiveData?: Partial<Record<VaultCollectionKey, Record<string, any>[]>>;
}): Promise<{ snapshot: BackupSnapshotMeta; totalItems: number; counts: Record<string, number> }> {
  const { reason = 'manual_admin', label, authHeaders, actorLabel, extraLiveData = {} } = params;
  const nowIso = new Date().toISOString();
  const counts: Record<string, number> = {};
  const mergedByKey = new Map<string, { col: VaultCollectionKey; entityId: string; payload: Record<string, any>; source: 'cloud' | 'server' | 'local' }>();

  const registerRecord = (col: VaultCollectionKey, raw: any, source: 'cloud' | 'server' | 'local') => {
    if (!raw || typeof raw !== 'object') return;
    const entityId = String(raw.id || raw.uid || '').trim();
    if (!entityId) return;
    const key = makeVaultDocId(col, entityId);
    const cleaned = sanitizeForFirestoreMap({ ...raw, id: entityId });
    const existing = mergedByKey.get(key);
    if (!existing) {
      mergedByKey.set(key, { col, entityId, payload: cleaned, source });
    } else {
      const prevTs = Date.parse(String(existing.payload.updatedAt || existing.payload.createdAt || '')) || 0;
      const nextTs = Date.parse(String(cleaned.updatedAt || cleaned.createdAt || '')) || 0;
      if (nextTs >= prevTs) {
        mergedByKey.set(key, { col, entityId, payload: { ...existing.payload, ...cleaned }, source });
      }
    }
  };

  // 1. Server summary (works for access-code records & server-persisted live classes/library)
  const serverSummary = await fetchLiveServerVaultSummary(authHeaders).catch(() => null);
  if (serverSummary) {
    const serverKeys: VaultCollectionKey[] = [
      'liveClasses',
      'subjects',
      'subjectFolders',
      'chapterFolders',
      'materials',
      'quizzes',
      'studentAccessCodes',
      'teachers',
      'teacherAssignments',
      'doubts',
      'solutions',
    ];
    for (const key of serverKeys) {
      const arr = serverSummary[key];
      if (Array.isArray(arr)) {
        arr.forEach((item: any) => registerRecord(key, item, 'server'));
      }
    }
  }

  // 2. Client live props passed from App/AdminDashboard
  for (const [colKey, arr] of Object.entries(extraLiveData)) {
    if (Array.isArray(arr)) {
      arr.forEach((item) => registerRecord(colKey as VaultCollectionKey, item, 'local'));
    }
  }

  // 3. Firestore live collections (source of truth across redeploys/updates)
  let existingVaultMap = new Map<string, BackupVaultItem>();
  if (auth.currentUser) {
    const existingItems = await fetchAllVaultItemsFromCloud();
    existingVaultMap = new Map(existingItems.map((i) => [i.id, i]));

    for (const meta of VAULT_COLLECTIONS) {
      if (!meta.firestorePath) continue;
      try {
        const snap = await getDocs(query(collection(db, meta.firestorePath), limit(400)));
        snap.forEach((d) => {
          const data = d.data() as Record<string, any>;
          if (meta.key === 'students' && data.role && data.role !== 'student') {
            return;
          }
          registerRecord(meta.key, { id: d.id, ...data }, 'cloud');
        });
      } catch {
        // skip unreadable collection safely
      }
    }
  }

  // 4. Write deduplicated entries into backupVault (preserving visibility customization!)
  const visibilitySummary: Record<string, number> = {
    everyone: 0,
    teachers_admin: 0,
    admin_only: 0,
    trash: 0,
  };
  const cloudRegistry = await fetchVisibilityRegistryFromCloud().catch(() => null);
  const serverRegistry = serverSummary?.visibilityRegistry
    ? normalizeVisibilityRegistry(serverSummary.visibilityRegistry)
    : null;
  const registry = pickNewerVisibilityRegistry(
    pickNewerVisibilityRegistry(cloudRegistry, serverRegistry),
    getVisibilityRegistrySync()
  );

  const entries = Array.from(mergedByKey.entries());
  for (const [docId, entry] of entries) {
    counts[entry.col] = (counts[entry.col] || 0) + 1;
    const prev = existingVaultMap.get(docId);
    const visibility: VisibilityMode = prev?.visibility
      ? prev.visibility
      : getVisibilityMode(registry, entry.col, entry.entityId, null);
    visibilitySummary[visibility] = (visibilitySummary[visibility] || 0) + 1;

    const { title, subtitle } = deriveItemLabels(entry.col, entry.payload);
    const vaultItem: BackupVaultItem = {
      id: docId,
      collection: entry.col,
      entityId: entry.entityId,
      title: title.slice(0, 240),
      subtitle: subtitle.slice(0, 240),
      visibility,
      hiddenClassLevels: prev?.hiddenClassLevels || registry.hiddenByClass[entry.col]?.[entry.entityId] || [],
      source: entry.source,
      deletedAt: prev?.deletedAt ?? null,
      snapshotPayload: entry.payload,
      backedUpAt: nowIso,
      updatedAt: nowIso,
      updatedBy: actorLabel.slice(0, 128),
    };

    if (auth.currentUser) {
      try {
        await setDoc(doc(db, 'backupVault', docId), vaultItem, { merge: false });
      } catch (err) {
        console.warn('BackupVault write notice for', docId, err);
      }
    }
  }

  const snapId = `bsnap_${Date.now()}`;
  const snapshot: BackupSnapshotMeta = {
    id: snapId,
    label: (label || `Full Backup — ${new Date(nowIso).toLocaleString()}`).slice(0, 160),
    reason: reason.slice(0, 64),
    totalItems: entries.length,
    counts,
    visibilitySummary,
    createdAt: nowIso,
    createdBy: actorLabel.slice(0, 128),
  };

  if (auth.currentUser) {
    try {
      await setDoc(doc(db, 'backupSnapshots', snapId), snapshot);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `backupSnapshots/${snapId}`);
    }
  }

  return { snapshot, totalItems: entries.length, counts };
}

/**
 * Restores backed-up item(s) directly back into live Firestore collections AND server JSON stores
 * so disappeared UI data immediately reappears for the selected audience.
 */
export async function restoreVaultItemsToLive(
  items: BackupVaultItem[],
  authHeaders: Record<string, string>,
  unhideToEveryone = true
): Promise<{ restoredCount: number; updatedRegistry: VisibilityRegistry }> {
  const valid = items.filter((it) => it && it.entityId && it.snapshotPayload);
  if (valid.length === 0) {
    return { restoredCount: 0, updatedRegistry: getVisibilityRegistrySync() };
  }

  // 1. Push to server JSON stores immediately
  await fetch('/api/admin/vault/restore-item', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      items: valid.map((it) => ({
        collection: it.collection,
        entityId: it.entityId,
        payload: it.snapshotPayload,
      })),
    }),
  }).catch(() => {});

  // 2. Push to Firestore live collections & clear trash flag in backupVault
  const nowIso = new Date().toISOString();
  let restoredCount = 0;

  const reg = getVisibilityRegistrySync();
  const nextEveryone: Record<string, string[]> = { ...reg.hiddenFromEveryone };
  const nextStudents: Record<string, string[]> = { ...reg.hiddenFromStudents };

  for (const item of valid) {
    const colMeta = VAULT_COLLECTIONS.find((c) => c.key === item.collection);
    const payload = sanitizeForFirestoreMap({
      ...(item.snapshotPayload || {}),
      id: item.entityId,
      updatedAt: nowIso,
    });

    if (auth.currentUser && colMeta?.firestorePath) {
      try {
        await setDoc(doc(db, colMeta.firestorePath, item.entityId), payload, { merge: true });
      } catch (err) {
        console.warn('Firestore restore notice for', colMeta.firestorePath, item.entityId, err);
      }
    }

    if (unhideToEveryone) {
      if (nextEveryone[item.collection]) {
        nextEveryone[item.collection] = nextEveryone[item.collection].filter((id) => id !== item.entityId);
        if (nextEveryone[item.collection].length === 0) delete nextEveryone[item.collection];
      }
      if (nextStudents[item.collection]) {
        nextStudents[item.collection] = nextStudents[item.collection].filter((id) => id !== item.entityId);
        if (nextStudents[item.collection].length === 0) delete nextStudents[item.collection];
      }
    }

    if (auth.currentUser) {
      try {
        await setDoc(
          doc(db, 'backupVault', item.id),
          {
            visibility: unhideToEveryone ? 'everyone' : item.visibility === 'trash' ? 'admin_only' : item.visibility,
            deletedAt: null,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } catch {
        // ignore vault metadata update error
      }
    }
    restoredCount += 1;
  }

  const updatedRegistry = await saveVisibilityRegistryEverywhere(
    {
      ...reg,
      hiddenFromEveryone: nextEveryone,
      hiddenFromStudents: nextStudents,
      updatedAt: nowIso,
    },
    authHeaders
  );

  return { restoredCount, updatedRegistry };
}

/**
 * Permanently deletes an item from Live Firestore, Server disk stores, Visibility Registry, AND Backup Vault.
 */
export async function permanentlyDeleteVaultItem(
  item: BackupVaultItem,
  authHeaders: Record<string, string>
): Promise<VisibilityRegistry> {
  // 1. Delete from server JSON store + visibility registry
  await fetch('/api/admin/vault/delete-item', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ collection: item.collection, entityId: item.entityId }),
  }).catch(() => {});

  // 2. Delete from Firestore live collection and backupVault
  if (auth.currentUser) {
    const colMeta = VAULT_COLLECTIONS.find((c) => c.key === item.collection);
    if (colMeta?.firestorePath) {
      try {
        await deleteDoc(doc(db, colMeta.firestorePath, item.entityId));
      } catch {
        // ignore if already removed from live collection
      }
    }
    try {
      await deleteDoc(doc(db, 'backupVault', item.id));
    } catch (err) {
      console.warn('Could not delete from backupVault:', err);
    }
  }

  // 3. Clean local visibility registry
  const reg = getVisibilityRegistrySync();
  const nextEveryone = { ...reg.hiddenFromEveryone };
  const nextStudents = { ...reg.hiddenFromStudents };
  const nextByClass = { ...reg.hiddenByClass };
  if (nextEveryone[item.collection]) {
    nextEveryone[item.collection] = nextEveryone[item.collection].filter((id) => id !== item.entityId);
    if (nextEveryone[item.collection].length === 0) delete nextEveryone[item.collection];
  }
  if (nextStudents[item.collection]) {
    nextStudents[item.collection] = nextStudents[item.collection].filter((id) => id !== item.entityId);
    if (nextStudents[item.collection].length === 0) delete nextStudents[item.collection];
  }
  if (nextByClass[item.collection]?.[item.entityId]) {
    const copy = { ...nextByClass[item.collection] };
    delete copy[item.entityId];
    if (Object.keys(copy).length === 0) delete nextByClass[item.collection];
    else nextByClass[item.collection] = copy;
  }

  return saveVisibilityRegistryEverywhere(
    {
      hiddenFromEveryone: nextEveryone,
      hiddenFromStudents: nextStudents,
      hiddenByClass: nextByClass,
      updatedAt: new Date().toISOString(),
    },
    authHeaders
  );
}

export async function updateVaultItemCustomization(params: {
  item: BackupVaultItem;
  visibility: VisibilityMode;
  hiddenClassLevels: string[];
  currentRegistry: VisibilityRegistry;
  authHeaders: Record<string, string>;
  actorLabel: string;
}): Promise<VisibilityRegistry> {
  const { item, visibility, hiddenClassLevels, currentRegistry, authHeaders, actorLabel } = params;
  const nowIso = new Date().toISOString();

  const nextEveryone = { ...currentRegistry.hiddenFromEveryone };
  const nextStudents = { ...currentRegistry.hiddenFromStudents };
  const nextByClass = { ...currentRegistry.hiddenByClass };

  const eSet = new Set(nextEveryone[item.collection] || []);
  const sSet = new Set(nextStudents[item.collection] || []);
  eSet.delete(item.entityId);
  sSet.delete(item.entityId);
  if (visibility === 'admin_only' || visibility === 'trash') eSet.add(item.entityId);
  else if (visibility === 'teachers_admin') sSet.add(item.entityId);

  if (eSet.size > 0) nextEveryone[item.collection] = Array.from(eSet);
  else delete nextEveryone[item.collection];
  if (sSet.size > 0) nextStudents[item.collection] = Array.from(sSet);
  else delete nextStudents[item.collection];

  if (hiddenClassLevels.length > 0) {
    nextByClass[item.collection] = {
      ...(nextByClass[item.collection] || {}),
      [item.entityId]: hiddenClassLevels,
    };
  } else if (nextByClass[item.collection]) {
    const copy = { ...nextByClass[item.collection] };
    delete copy[item.entityId];
    if (Object.keys(copy).length === 0) delete nextByClass[item.collection];
    else nextByClass[item.collection] = copy;
  }

  // Persist to Firestore vault item
  if (auth.currentUser) {
    try {
      await setDoc(
        doc(db, 'backupVault', item.id),
        {
          id: item.id,
          collection: item.collection,
          entityId: item.entityId,
          title: item.title,
          subtitle: item.subtitle || '',
          visibility,
          hiddenClassLevels,
          source: item.source || 'cloud',
          deletedAt: visibility === 'trash' ? item.deletedAt || nowIso : null,
          backedUpAt: item.backedUpAt || nowIso,
          updatedAt: nowIso,
          updatedBy: actorLabel.slice(0, 128),
          ...(item.snapshotPayload ? { snapshotPayload: item.snapshotPayload } : {}),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Could not update vault item visibility:', err);
    }
  }

  return saveVisibilityRegistryEverywhere(
    {
      hiddenFromEveryone: nextEveryone,
      hiddenFromStudents: nextStudents,
      hiddenByClass: nextByClass,
      updatedAt: nowIso,
    },
    authHeaders
  );
}

export function downloadVaultBackupFile(items: BackupVaultItem[], registry: VisibilityRegistry): void {
  const payload = {
    app: 'edunova-backup-vault',
    version: 1,
    exportedAt: new Date().toISOString(),
    visibilityRegistry: registry,
    items,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `edunova-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
