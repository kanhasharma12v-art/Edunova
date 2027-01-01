import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  Check,
  CheckSquare,
  CloudUpload,
  Database,
  Download,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { getLocalAutoBackupMeta, runLocalAutoBackup } from '../lib/autoBackup';
import {
  createFullCloudBackupSnapshot,
  downloadVaultBackupFile,
  EMPTY_VISIBILITY_REGISTRY,
  fetchAllVaultItemsFromCloud,
  fetchCloudBackupSnapshots,
  fetchLiveKeysFromCloud,
  fetchLiveServerVaultSummary,
  fetchVisibilityRegistryFromCloud,
  makeVaultDocId,
  normalizeVisibilityRegistry,
  permanentlyDeleteVaultItem,
  pickNewerVisibilityRegistry,
  publishVisibilityRegistry,
  restoreVaultItemsToLive,
  sanitizeForFirestoreMap,
  updateVaultItemCustomization,
  VAULT_CLASS_LEVELS,
  VAULT_COLLECTIONS,
  type BackupSnapshotMeta,
  type BackupVaultItem,
  type VaultCollectionKey,
  type VisibilityMode,
  type VisibilityRegistry,
} from '../lib/visibilityVault';
import { deriveItemLabels, getVisibilityMode } from '../lib/visibilityVault';
import { doc, setDoc } from 'firebase/firestore';

interface AdminBackupVaultPanelProps {
  extraLiveData?: Partial<Record<VaultCollectionKey, Record<string, any>[]>>;
  onDataRestored?: () => void;
}

type VisibilityFilter = 'all' | 'everyone' | 'teachers_admin' | 'admin_only' | 'trash' | 'missing';

interface ServerSnapshotInfo {
  id: string;
  createdAt: string;
  files: string[];
  totalBytes: number;
}

const VISIBILITY_META: Record<VisibilityMode, { label: string; badgeClass: string }> = {
  everyone: {
    label: 'Everyone',
    badgeClass: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  teachers_admin: {
    label: 'Teachers & Admin',
    badgeClass: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  admin_only: {
    label: 'Admin Only',
    badgeClass: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  trash: {
    label: 'Trash',
    badgeClass: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
};

export const AdminBackupVaultPanel: React.FC<AdminBackupVaultPanelProps> = ({
  extraLiveData,
  onDataRestored,
}) => {
  const { sessionToken, userProfile, currentUser } = useAuth();
  const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
  const actorLabel = userProfile?.email || currentUser?.email || userProfile?.displayName || 'admin';
  const authHeaders = useMemo<Record<string, string>>(
    () => ({
      'Content-Type': 'application/json',
      'x-edunova-role': 'admin',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);
  const [restoringMissing, setRestoringMissing] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [restoringServerSnapId, setRestoringServerSnapId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [vaultItems, setVaultItems] = useState<BackupVaultItem[]>([]);
  const [liveKeysSet, setLiveKeysSet] = useState<Set<string>>(new Set());
  const [registry, setRegistry] = useState<VisibilityRegistry>(EMPTY_VISIBILITY_REGISTRY);
  const [cloudSnapshots, setCloudSnapshots] = useState<BackupSnapshotMeta[]>([]);
  const [serverSnapshots, setServerSnapshots] = useState<ServerSnapshotInfo[]>([]);
  const [localBackupAt, setLocalBackupAt] = useState<string | null>(() => getLocalAutoBackupMeta()?.savedAt || null);

  // Filters & Selection
  const [categoryFilter, setCategoryFilter] = useState<'all' | VaultCollectionKey>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedClassRowId, setExpandedClassRowId] = useState<string | null>(null);

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 5000);
  }, []);

  const loadVaultState = useCallback(async () => {
    setLoading(true);
    try {
      const [serverSummary, cloudItems, cloudSnaps, cloudRegistry, cloudLiveKeys, serverBackupsRes] =
        await Promise.all([
          fetchLiveServerVaultSummary(authHeaders).catch(() => null),
          fetchAllVaultItemsFromCloud().catch(() => []),
          fetchCloudBackupSnapshots().catch(() => []),
          fetchVisibilityRegistryFromCloud().catch(() => null),
          fetchLiveKeysFromCloud().catch(() => new Set<string>()),
          fetch('/api/ops/backups', { headers: authHeaders, cache: 'no-store' }).catch(() => null),
        ]);

      const serverRegistry = serverSummary?.visibilityRegistry
        ? normalizeVisibilityRegistry(serverSummary.visibilityRegistry)
        : null;
      const nextRegistry = pickNewerVisibilityRegistry(cloudRegistry, serverRegistry);
      setRegistry(nextRegistry);
      publishVisibilityRegistry(nextRegistry);

      // If running on a fresh/restarted server whose disk registry is older or empty,
      // automatically mirror the permanent Cloud Firestore rules to that server.
      const cloudTs = cloudRegistry?.updatedAt ? Date.parse(cloudRegistry.updatedAt) || 0 : 0;
      const serverTs = serverRegistry?.updatedAt ? Date.parse(serverRegistry.updatedAt) || 0 : 0;
      if (serverSummary && cloudRegistry && cloudTs > serverTs) {
        void fetch('/api/admin/visibility', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ registry: nextRegistry }),
        }).catch(() => {});
      }

      if (serverBackupsRes && serverBackupsRes.ok) {
        const bData = await serverBackupsRes.json().catch(() => ({}));
        if (Array.isArray(bData?.snapshots)) setServerSnapshots(bData.snapshots);
      } else {
        setServerSnapshots([]);
      }
      setCloudSnapshots(cloudSnaps);
      setLocalBackupAt(getLocalAutoBackupMeta()?.savedAt || null);

      // Build live keys set from Cloud Firestore + server summary + client props
      const liveSet = new Set<string>(cloudLiveKeys);
      const combined = new Map<string, BackupVaultItem>();

      for (const item of cloudItems) {
        combined.set(item.id, item);
      }

      const absorbLive = (col: VaultCollectionKey, arr: any[] | undefined, source: 'server' | 'local') => {
        if (!Array.isArray(arr)) return;
        for (const raw of arr) {
          const eid = String(raw?.id || raw?.uid || '').trim();
          if (!eid) continue;
          const docId = makeVaultDocId(col, eid);
          liveSet.add(docId);
          if (!combined.has(docId)) {
            const cleaned = sanitizeForFirestoreMap({ ...raw, id: eid });
            const { title, subtitle } = deriveItemLabels(col, cleaned);
            combined.set(docId, {
              id: docId,
              collection: col,
              entityId: eid,
              title,
              subtitle,
              visibility: getVisibilityMode(nextRegistry, col, eid, null),
              hiddenClassLevels: nextRegistry.hiddenByClass[col]?.[eid] || [],
              source,
              deletedAt: null,
              snapshotPayload: cleaned,
              backedUpAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
              updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
            });
          }
        }
      };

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
        for (const k of serverKeys) {
          absorbLive(k, serverSummary[k], 'server');
        }
      }
      if (extraLiveData) {
        for (const [k, arr] of Object.entries(extraLiveData)) {
          absorbLive(k as VaultCollectionKey, arr, 'local');
        }
      }

      setLiveKeysSet(liveSet);
      setVaultItems(
        Array.from(combined.values()).sort((a, b) =>
          (b.updatedAt || b.backedUpAt).localeCompare(a.updatedAt || a.backedUpAt)
        )
      );
    } catch (err: any) {
      flash('err', err?.message || 'Could not load backup vault.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, extraLiveData, flash]);

  useEffect(() => {
    void loadVaultState();
  }, [loadVaultState]);

  // Derived stats
  const missingItems = useMemo(
    () => vaultItems.filter((it) => !liveKeysSet.has(it.id) && it.visibility !== 'trash'),
    [vaultItems, liveKeysSet]
  );

  const counts = useMemo(() => {
    let everyone = 0;
    let staffOnly = 0;
    let adminOnly = 0;
    let trash = 0;
    for (const it of vaultItems) {
      if (it.visibility === 'trash') trash += 1;
      else if (it.visibility === 'admin_only') adminOnly += 1;
      else if (it.visibility === 'teachers_admin') staffOnly += 1;
      else everyone += 1;
    }
    return { total: vaultItems.length, everyone, staffOnly, adminOnly, trash, missing: missingItems.length };
  }, [vaultItems, missingItems.length]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const it of vaultItems) {
      map[it.collection] = (map[it.collection] || 0) + 1;
    }
    return map;
  }, [vaultItems]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return vaultItems.filter((it) => {
      if (categoryFilter !== 'all' && it.collection !== categoryFilter) return false;
      if (visibilityFilter === 'missing') {
        if (liveKeysSet.has(it.id) || it.visibility === 'trash') return false;
      } else if (visibilityFilter !== 'all' && it.visibility !== visibilityFilter) {
        return false;
      }
      if (q) {
        const hay = `${it.title} ${it.subtitle || ''} ${it.entityId} ${it.collection}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [vaultItems, categoryFilter, visibilityFilter, searchText, liveKeysSet]);

  const handleFullBackupNow = async () => {
    setBackingUp(true);
    try {
      const localMeta = await runLocalAutoBackup();
      if (localMeta?.savedAt) setLocalBackupAt(localMeta.savedAt);
      const [cloudResult, serverSnapRes] = await Promise.all([
        createFullCloudBackupSnapshot({
          reason: 'manual_admin',
          authHeaders,
          actorLabel,
          extraLiveData,
        }),
        fetch('/api/ops/backups/run', { method: 'POST', headers: authHeaders }).catch(() => null),
      ]);
      const savedPlaces = serverSnapRes && serverSnapRes.ok
        ? 'Cloud Vault, Server Snapshot, and Browser Backup'
        : 'Cloud Vault and Browser Backup';
      flash('ok', `Saved ${cloudResult.totalItems} items to ${savedPlaces}.`);
      await loadVaultState();
    } catch (err: any) {
      flash('err', err?.message || 'Backup could not complete.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestoreMissing = async () => {
    if (missingItems.length === 0) return;
    setRestoringMissing(true);
    try {
      const res = await restoreVaultItemsToLive(missingItems, authHeaders, true);
      setRegistry(res.updatedRegistry);
      flash('ok', `Restored ${res.restoredCount} missing item(s) back to live UI and database.`);
      onDataRestored?.();
      await loadVaultState();
    } catch (err: any) {
      flash('err', err?.message || 'Failed to restore missing items.');
    } finally {
      setRestoringMissing(false);
    }
  };

  const handleSingleVisibility = async (item: BackupVaultItem, nextMode: VisibilityMode, nextHiddenClasses?: string[]) => {
    setBusyItemId(item.id);
    const hiddenClasses = nextHiddenClasses ?? item.hiddenClassLevels ?? [];
    try {
      const nextReg = await updateVaultItemCustomization({
        item,
        visibility: nextMode,
        hiddenClassLevels: hiddenClasses,
        currentRegistry: registry,
        authHeaders,
        actorLabel,
      });
      setRegistry(nextReg);
      setVaultItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                visibility: nextMode,
                hiddenClassLevels: hiddenClasses,
                deletedAt: nextMode === 'trash' ? it.deletedAt || new Date().toISOString() : null,
                updatedAt: new Date().toISOString(),
              }
            : it
        )
      );
      flash('ok', `"${item.title}" is now set to ${VISIBILITY_META[nextMode].label}.`);
    } catch (err: any) {
      flash('err', err?.message || 'Could not update visibility.');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleToggleClassHide = async (item: BackupVaultItem, cls: string) => {
    const current = item.hiddenClassLevels || [];
    const next = current.includes(cls) ? current.filter((c) => c !== cls) : [...current, cls];
    await handleSingleVisibility(item, item.visibility, next);
  };

  const handleRestoreSingle = async (item: BackupVaultItem) => {
    setBusyItemId(item.id);
    try {
      const res = await restoreVaultItemsToLive([item], authHeaders, true);
      setRegistry(res.updatedRegistry);
      setLiveKeysSet((prev) => new Set(prev).add(item.id));
      setVaultItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, visibility: 'everyone', deletedAt: null, updatedAt: new Date().toISOString() } : it
        )
      );
      flash('ok', `Restored "${item.title}" back to live UI.`);
      onDataRestored?.();
    } catch (err: any) {
      flash('err', err?.message || 'Could not restore item.');
    } finally {
      setBusyItemId(null);
    }
  };

  const handlePermanentDeleteSingle = async (item: BackupVaultItem) => {
    setBusyItemId(item.id);
    try {
      const nextReg = await permanentlyDeleteVaultItem(item, authHeaders);
      setRegistry(nextReg);
      setVaultItems((prev) => prev.filter((it) => it.id !== item.id));
      setLiveKeysSet((prev) => {
        const copy = new Set(prev);
        copy.delete(item.id);
        return copy;
      });
      setSelectedIds((prev) => {
        const copy = new Set(prev);
        copy.delete(item.id);
        return copy;
      });
      setConfirmDeleteId(null);
      flash('ok', `Permanently deleted "${item.title}".`);
      onDataRestored?.();
    } catch (err: any) {
      flash('err', err?.message || 'Permanent delete failed.');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleBulkVisibility = async (mode: VisibilityMode) => {
    const targets = vaultItems.filter((it) => selectedIds.has(it.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      let curReg = registry;
      for (const it of targets) {
        curReg = await updateVaultItemCustomization({
          item: it,
          visibility: mode,
          hiddenClassLevels: it.hiddenClassLevels || [],
          currentRegistry: curReg,
          authHeaders,
          actorLabel,
        });
      }
      setRegistry(curReg);
      flash('ok', `Updated ${targets.length} item(s) to ${VISIBILITY_META[mode].label}.`);
      setSelectedIds(new Set());
      await loadVaultState();
    } catch (err: any) {
      flash('err', err?.message || 'Bulk update failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRestore = async () => {
    const targets = vaultItems.filter((it) => selectedIds.has(it.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await restoreVaultItemsToLive(targets, authHeaders, true);
      setRegistry(res.updatedRegistry);
      flash('ok', `Restored ${res.restoredCount} item(s) to live UI.`);
      setSelectedIds(new Set());
      onDataRestored?.();
      await loadVaultState();
    } catch (err: any) {
      flash('err', err?.message || 'Bulk restore failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkPermanentDelete = async () => {
    const targets = vaultItems.filter((it) => selectedIds.has(it.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      for (const it of targets) {
        await permanentlyDeleteVaultItem(it, authHeaders);
      }
      setConfirmBulkDelete(false);
      setSelectedIds(new Set());
      flash('ok', `Permanently deleted ${targets.length} item(s).`);
      onDataRestored?.();
      await loadVaultState();
    } catch (err: any) {
      flash('err', err?.message || 'Bulk delete failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackingUp(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const importedItems: BackupVaultItem[] = Array.isArray(parsed?.items) ? parsed.items : [];
      if (importedItems.length === 0) {
        throw new Error('No valid backup items found in this JSON file.');
      }
      const res = await restoreVaultItemsToLive(importedItems, authHeaders, false);
      if (auth.currentUser) {
        for (const it of importedItems.slice(0, 400)) {
          if (!it?.id || !it?.collection || !it?.entityId) continue;
          await setDoc(doc(db, 'backupVault', it.id), sanitizeForFirestoreMap(it), { merge: true }).catch(() => {});
        }
      }
      setRegistry(res.updatedRegistry);
      flash('ok', `Imported and restored ${res.restoredCount} item(s) from backup file.`);
      onDataRestored?.();
      await loadVaultState();
    } catch (err: any) {
      flash('err', err?.message || 'Invalid backup JSON file.');
    } finally {
      setBackingUp(false);
    }
  };

  const toggleSelectAllVisible = () => {
    if (filteredItems.length === 0) return;
    const allSelected = filteredItems.every((it) => selectedIds.has(it.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((it) => it.id)));
    }
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-bold border ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Header & One-Click Recovery Actions */}
      <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>Backup Vault &amp; Visibility Control</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Permanent cloud backup for Live Classes, Students, Teachers, Subjects, Chapters, Materials, Quizzes, and Doubts. Restore anything that disappears after an update, choose exactly who can see each item, or permanently delete records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={backingUp}
              onClick={() => void handleFullBackupNow()}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {backingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
              <span>Backup All Now</span>
            </button>
            {missingItems.length > 0 && (
              <button
                type="button"
                disabled={restoringMissing}
                onClick={() => void handleRestoreMissing()}
                className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {restoringMissing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArchiveRestore className="w-3.5 h-3.5" />}
                <span>Restore Missing ({missingItems.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => downloadVaultBackupFile(vaultItems, registry)}
              className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
            <input ref={fileInputRef} type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
            <button
              type="button"
              onClick={() => void loadVaultState()}
              className="h-9 w-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
              title="Refresh vault"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 tabular-nums">
          <button
            type="button"
            onClick={() => setVisibilityFilter('all')}
            className={`p-3 rounded-2xl text-left border transition cursor-pointer ${
              visibilityFilter === 'all'
                ? 'bg-violet-50/90 dark:bg-violet-950/50 border-violet-300 dark:border-violet-700'
                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Vault</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white">{counts.total}</div>
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter('everyone')}
            className={`p-3 rounded-2xl text-left border transition cursor-pointer ${
              visibilityFilter === 'everyone'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700'
                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Visible to All</div>
            <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300">{counts.everyone}</div>
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter('teachers_admin')}
            className={`p-3 rounded-2xl text-left border transition cursor-pointer ${
              visibilityFilter === 'teachers_admin'
                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700'
                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-sky-700 dark:text-sky-400">Staff Only</div>
            <div className="text-xl font-extrabold text-sky-700 dark:text-sky-300">{counts.staffOnly}</div>
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter('admin_only')}
            className={`p-3 rounded-2xl text-left border transition cursor-pointer ${
              visibilityFilter === 'admin_only'
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700'
                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-amber-700 dark:text-amber-400">Admin Only</div>
            <div className="text-xl font-extrabold text-amber-700 dark:text-amber-300">{counts.adminOnly}</div>
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter('trash')}
            className={`p-3 rounded-2xl text-left border transition cursor-pointer ${
              visibilityFilter === 'trash'
                ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700'
                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-rose-700 dark:text-rose-400">Trash</div>
            <div className="text-xl font-extrabold text-rose-700 dark:text-rose-300">{counts.trash}</div>
          </button>
          <button
            type="button"
            onClick={() => setVisibilityFilter('missing')}
            className={`p-3 rounded-2xl text-left border transition cursor-pointer ${
              visibilityFilter === 'missing'
                ? 'bg-orange-50 dark:bg-orange-950/50 border-orange-300 dark:border-orange-700'
                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
            }`}
          >
            <div className="text-[11px] text-orange-700 dark:text-orange-400">Missing in UI</div>
            <div className="text-xl font-extrabold text-orange-700 dark:text-orange-300">{counts.missing}</div>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>Cloud snapshots: <strong className="text-slate-700 dark:text-slate-200">{cloudSnapshots.length}</strong></span>
          <span aria-hidden="true">·</span>
          <span>Server snapshots: <strong className="text-slate-700 dark:text-slate-200">{serverSnapshots.length}</strong></span>
          {localBackupAt && (
            <>
              <span aria-hidden="true">·</span>
              <span>Browser auto-backup: <strong className="text-slate-700 dark:text-slate-200">{new Date(localBackupAt).toLocaleString()}</strong></span>
            </>
          )}
        </div>
      </section>

      {/* Filters & Bulk Toolbar */}
      <section className="glass-panel rounded-3xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search live classes, students, teachers, subjects, chapters, IDs..."
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="button"
            onClick={toggleSelectAllVisible}
            className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {filteredItems.length > 0 && filteredItems.every((it) => selectedIds.has(it.id)) ? (
              <CheckSquare className="w-3.5 h-3.5 text-violet-600" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>Select Shown ({filteredItems.length})</span>
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer border transition ${
              categoryFilter === 'all'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            All ({vaultItems.length})
          </button>
          {VAULT_COLLECTIONS.map((col) => {
            const cnt = categoryCounts[col.key] || 0;
            const active = categoryFilter === col.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => setCategoryFilter(col.key)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer border transition tabular-nums ${
                  active
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {col.label} ({cnt})
              </button>
            );
          })}
        </div>

        {/* Bulk Action Bar */}
        {selectedIds.size > 0 && (
          <div className="p-3 rounded-2xl bg-violet-50/90 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-violet-900 dark:text-violet-200 tabular-nums">
              {selectedIds.size} selected
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkVisibility('everyone')}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Show to All
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkVisibility('teachers_admin')}
                className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Staff Only
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkVisibility('admin_only')}
                className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Hide from All
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkRestore()}
                className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Restore to UI
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkVisibility('trash')}
                className="px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                Move to Trash
              </button>
              {confirmBulkDelete ? (
                <>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkPermanentDelete()}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Confirm Permanent Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  Delete Forever
                </button>
              )}
            </div>
          </div>
        )}

        {/* Vault Item Rows */}
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading backup vault &amp; live inventory...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-xs text-slate-500">
            <Database className="w-7 h-7 mx-auto text-slate-400" />
            <p className="font-bold text-slate-700 dark:text-slate-200">No items match this filter</p>
            <p>Click &ldquo;Backup All Now&rdquo; to snapshot all current live classes, students, teachers, subjects, and chapters.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800 max-h-[560px] overflow-y-auto pr-1">
            {filteredItems.slice(0, 250).map((item) => {
              const isSelected = selectedIds.has(item.id);
              const isMissingFromLive = !liveKeysSet.has(item.id) && item.visibility !== 'trash';
              const isBusy = busyItemId === item.id;
              const colLabel = VAULT_COLLECTIONS.find((c) => c.key === item.collection)?.label || item.collection;
              const visMeta = VISIBILITY_META[item.visibility] || VISIBILITY_META.everyone;
              const hiddenClasses = item.hiddenClassLevels || [];

              return (
                <div key={item.id} className="py-3 space-y-2">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedIds((prev) => {
                            const copy = new Set(prev);
                            if (copy.has(item.id)) copy.delete(item.id);
                            else copy.add(item.id);
                            return copy;
                          })
                        }
                        aria-label={`Select ${item.title}`}
                        className="mt-0.5 text-slate-400 hover:text-violet-600 cursor-pointer shrink-0"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-violet-600" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate max-w-[300px]">
                            {item.title}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            {colLabel}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${visMeta.badgeClass}`}>
                            {visMeta.label}
                          </span>
                          {isMissingFromLive && (
                            <span className="px-1.5 py-0.5 rounded-md bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-300 dark:border-orange-800 text-[10px] font-bold inline-flex items-center gap-1">
                              <AlertTriangle className="w-2.5 h-2.5" /> Missing in UI
                            </span>
                          )}
                          {hiddenClasses.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-semibold">
                              Hidden from: {hiddenClasses.map((c) => c.replace('Class ', '') + 'th').join(', ')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.subtitle || item.entityId} · Backup: {new Date(item.backedUpAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    {/* Per-Item Visibility & Actions */}
                    <div className="flex flex-wrap items-center gap-1.5 pl-6 md:pl-0 shrink-0">
                      <select
                        aria-label={`Visibility for ${item.title}`}
                        value={item.visibility}
                        disabled={isBusy}
                        onChange={(e) => void handleSingleVisibility(item, e.target.value as VisibilityMode)}
                        className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <option value="everyone">Visible to Everyone</option>
                        <option value="teachers_admin">Teachers &amp; Admin Only</option>
                        <option value="admin_only">Admin Only (Hidden)</option>
                        <option value="trash">Move to Trash</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => setExpandedClassRowId((cur) => (cur === item.id ? null : item.id))}
                        title="Hide or show for specific classes"
                        className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Shield className="w-3 h-3" />
                        <span>Classes</span>
                      </button>

                      {(isMissingFromLive || item.visibility === 'trash' || item.visibility === 'admin_only') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRestoreSingle(item)}
                          className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                          <span>Restore</span>
                        </button>
                      )}

                      {confirmDeleteId === item.id ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handlePermanentDeleteSingle(item)}
                            className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded-lg bg-slate-200 dark:bg-slate-700 text-[11px] font-bold cursor-pointer"
                          >
                            No
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(item.id)}
                          title="Permanently delete everywhere"
                          className="h-8 px-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span className="hidden sm:inline">Delete</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Per-Class Hide/Show Customization Strip */}
                  {expandedClassRowId === item.id && (
                    <div className="ml-6 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-bold text-slate-600 dark:text-slate-300">Class visibility:</span>
                      {VAULT_CLASS_LEVELS.map((cls) => {
                        const isHiddenForCls = hiddenClasses.includes(cls);
                        return (
                          <button
                            key={cls}
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleClassHide(item, cls)}
                            className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 border cursor-pointer transition ${
                              isHiddenForCls
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 line-through'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            {isHiddenForCls ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            <span>{cls}</span>
                          </button>
                        );
                      })}
                      <span className="text-[10px] text-slate-400">
                        (Click a class to hide or reveal this item for that grade)
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Snapshot History (Cloud + Server Disk) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600" /> Cloud Backup Snapshots ({cloudSnapshots.length})
          </h3>
          {cloudSnapshots.length === 0 ? (
            <p className="text-xs text-slate-400">No cloud snapshots yet. Tap &ldquo;Backup All Now&rdquo; above.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {cloudSnapshots.slice(0, 8).map((snap) => (
                <div key={snap.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white truncate">{snap.label}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {snap.totalItems} items · {new Date(snap.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRestoreMissing()}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Recover Missing
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-sky-600" /> Server Disk Snapshots ({serverSnapshots.length})
          </h3>
          {serverSnapshots.length === 0 ? (
            <p className="text-xs text-slate-400">No server snapshots found.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {serverSnapshots.slice(0, 8).map((snap) => (
                <div key={snap.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-white truncate tabular-nums">
                      {snap.createdAt ? new Date(snap.createdAt).toLocaleString() : snap.id}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {snap.files.length} files · {Math.max(1, Math.round(snap.totalBytes / 1024))} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={restoringServerSnapId === snap.id}
                    onClick={async () => {
                      setRestoringServerSnapId(snap.id);
                      try {
                        const res = await fetch('/api/ops/backups/restore', {
                          method: 'POST',
                          headers: authHeaders,
                          body: JSON.stringify({ snapshotId: snap.id }),
                        });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) throw new Error(data?.error || 'Restore failed.');
                        flash('ok', `Restored ${data.restoredFiles?.length || 0} server files from backup.`);
                        onDataRestored?.();
                        await loadVaultState();
                      } catch (err: any) {
                        flash('err', err?.message || 'Could not restore snapshot.');
                      } finally {
                        setRestoringServerSnapId(null);
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {restoringServerSnapId === snap.id ? 'Restoring...' : 'Restore'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
