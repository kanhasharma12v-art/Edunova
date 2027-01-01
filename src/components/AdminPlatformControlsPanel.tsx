import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDocs, limit, query, setDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { ALL_CLASS_LEVELS, ManagedSubject, publishManagedSubjects } from '../lib/subjectsStore';
import { LiveClass } from '../types';
import { getLocalAutoBackupMeta, runLocalAutoBackup } from '../lib/autoBackup';

interface AggregatedReport {
  id: string;
  groupId: string;
  groupName: string;
  groupClassLevel: string;
  userId: string;
  userName: string;
  userRole: string;
  excerpt: string;
  matchedTerm: string;
  actionTaken: 'auto_blocked' | 'reported';
  createdAt: string;
  isBlocked: boolean;
}

const COLOR_SWATCHES = ['#2563eb', '#059669', '#7c3aed', '#d97706', '#dc2626', '#0891b2', '#db2777'];

export const AdminPlatformControlsPanel: React.FC = () => {
  const { sessionToken, userProfile, currentUser } = useAuth();
  const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-edunova-role': 'admin',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  // --- Official Subjects State ---
  const [subjects, setSubjects] = useState<ManagedSubject[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(true);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectColor, setNewSubjectColor] = useState('#2563eb');
  const [newSubjectClasses, setNewSubjectClasses] = useState<string[]>([...ALL_CLASS_LEVELS]);
  const [newSubjectVisible, setNewSubjectVisible] = useState(true);
  const [newSubjectTeacher, setNewSubjectTeacher] = useState('');
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editingSubjectName, setEditingSubjectName] = useState('');
  const [editingSubjectTeacher, setEditingSubjectTeacher] = useState('');
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);

  // --- Live Classes State ---
  const [liveClasses, setLiveClasses] = useState<LiveClass[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [confirmDeleteClassId, setConfirmDeleteClassId] = useState<string | null>(null);
  const [confirmEndClassId, setConfirmEndClassId] = useState<string | null>(null);

  // --- Community Reports State ---
  const [reports, setReports] = useState<AggregatedReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);
  const [blockingId, setBlockingId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [backupStatus, setBackupStatus] = useState<{
    lastBackupAt: string | null;
    snapshotCount: number;
    retentionCount: number;
  } | null>(null);
  const [backupSnapshots, setBackupSnapshots] = useState<
    Array<{ id: string; createdAt: string; files: string[]; totalBytes: number }>
  >([]);
  const [localBackupAt, setLocalBackupAt] = useState<string | null>(() => getLocalAutoBackupMeta()?.savedAt || null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoringSnapId, setRestoringSnapId] = useState<string | null>(null);

  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoadingSubjects(true);
    setLoadingClasses(true);
    setLoadingReports(true);

    // 1. Load permanent subjects from Firestore first so admin edits survive server restarts
    let cloudSubjects: ManagedSubject[] = [];
    if (auth.currentUser) {
      try {
        const snap = await getDocs(query(collection(db, 'subjects'), limit(120)));
        if (!snap.empty) {
          cloudSubjects = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) }))
            .filter((s) => s && typeof s.name === 'string' && s.name.trim())
            .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        }
      } catch {
        cloudSubjects = [];
      }
    }

    const [subRes, clsRes, repRes] = await Promise.allSettled([
      fetch('/api/subjects', { cache: 'no-store' }),
      fetch('/api/live/classes', { cache: 'no-store' }),
      fetch('/api/community/reports', { headers: authHeaders, cache: 'no-store' }),
    ]);

    if (cloudSubjects.length > 0) {
      setSubjects(cloudSubjects);
      publishManagedSubjects(cloudSubjects);
      // Keep server subjects store permanently hydrated from Firestore
      void fetch('/api/subjects/restore', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ subjects: cloudSubjects }),
      }).catch(() => {});
    } else if (subRes.status === 'fulfilled' && subRes.value.ok) {
      const data = await subRes.value.json().catch(() => ({}));
      if (Array.isArray(data.subjects)) {
        setSubjects(data.subjects);
        publishManagedSubjects(data.subjects);
        // Seed Firestore permanently if empty
        if (auth.currentUser) {
          for (const s of data.subjects) {
            if (s?.id) {
              void setDoc(doc(db, 'subjects', s.id), { ...s }, { merge: true }).catch(() => {});
            }
          }
        }
      }
    }
    setLoadingSubjects(false);

    if (clsRes.status === 'fulfilled' && clsRes.value.ok) {
      const data = await clsRes.value.json().catch(() => ({}));
      if (Array.isArray(data.liveClasses)) {
        setLiveClasses(data.liveClasses);
      }
    }
    setLoadingClasses(false);

    if (repRes.status === 'fulfilled' && repRes.value.ok) {
      const data = await repRes.value.json().catch(() => ({}));
      if (Array.isArray(data.reports)) {
        setReports(data.reports);
      }
    }
    setLoadingReports(false);

    try {
      const bRes = await fetch('/api/ops/backups', { headers: authHeaders, cache: 'no-store' });
      if (bRes.ok) {
        const bData = await bRes.json().catch(() => ({}));
        if (bData?.status) setBackupStatus(bData.status);
        if (Array.isArray(bData?.snapshots)) setBackupSnapshots(bData.snapshots);
      }
    } catch {}
    setLocalBackupAt(getLocalAutoBackupMeta()?.savedAt || null);
  }, [token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const persistSubjectCloud = (subject: ManagedSubject) => {
    if (!auth.currentUser || !subject?.id) return;
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(subject)) {
      if (v !== undefined) clean[k] = v;
    }
    void setDoc(doc(db, 'subjects', subject.id), clean, { merge: true }).catch(() => {});
  };

  const handleToggleNewClass = (cls: string) => {
    setNewSubjectClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectName.trim()) return;
    const classLevels = newSubjectClasses.length > 0 ? newSubjectClasses : [...ALL_CLASS_LEVELS];
    const assignedTeacherNames = newSubjectTeacher
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await fetch('/api/subjects', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: newSubjectName.trim(),
          color: newSubjectColor,
          visibleToStudents: newSubjectVisible,
          classLevels,
          assignedTeacherNames,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not add subject.');
      const savedSub: ManagedSubject = {
        ...data.subject,
        visibleToStudents: newSubjectVisible,
        classLevels,
        ...(assignedTeacherNames.length > 0 ? { assignedTeacherNames } : {}),
      };
      const nextList = Array.isArray(data.subjects)
        ? data.subjects.map((s: ManagedSubject) => (s.id === savedSub.id ? savedSub : s))
        : [...subjects, savedSub];
      setSubjects(nextList);
      publishManagedSubjects(nextList);
      persistSubjectCloud(savedSub);
      setNewSubjectName('');
      setNewSubjectTeacher('');
      setNewSubjectClasses([...ALL_CLASS_LEVELS]);
      setNewSubjectVisible(true);
      flash('ok', `Added "${savedSub.name}" (${classLevels.join(', ')}).`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to add subject.');
    }
  };

  const handleUpdateSubject = async (id: string, patch: Partial<ManagedSubject>, msg?: string) => {
    // Optimistic UI update so toggles feel instant!
    const prevSubjects = subjects;
    const optimistic = subjects.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s));
    setSubjects(optimistic);
    publishManagedSubjects(optimistic);

    try {
      const res = await fetch(`/api/subjects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update subject.');
      const confirmedTarget = data.subject?.id ? data.subject : optimistic.find((s) => s.id === id);
      if (confirmedTarget) {
        persistSubjectCloud(confirmedTarget);
      }
      if (Array.isArray(data.subjects)) {
        setSubjects(data.subjects);
        publishManagedSubjects(data.subjects);
      }
      if (msg) flash('ok', msg);
    } catch (err: any) {
      setSubjects(prevSubjects);
      publishManagedSubjects(prevSubjects);
      flash('err', err?.message || 'Failed to update subject.');
    }
  };

  const handleSaveSubjectEdit = async (id: string) => {
    if (!editingSubjectName.trim()) return;
    const assignedTeacherNames = editingSubjectTeacher
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await handleUpdateSubject(
      id,
      { name: editingSubjectName.trim(), assignedTeacherNames },
      `Saved "${editingSubjectName.trim()}".`
    );
    setEditingSubjectId(null);
  };

  const handleToggleSubjectClass = (sub: ManagedSubject, cls: string) => {
    const current = sub.classLevels && sub.classLevels.length > 0 ? sub.classLevels : [...ALL_CLASS_LEVELS];
    const next = current.includes(cls) ? current.filter((c) => c !== cls) : [...current, cls];
    if (next.length === 0) {
      flash('err', 'Keep at least one class selected, or hide the subject from students.');
      return;
    }
    void handleUpdateSubject(sub.id, { classLevels: next });
  };

  const handleDeleteSubject = async (id: string) => {
    try {
      const res = await fetch(`/api/subjects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not delete subject.');
      if (Array.isArray(data.subjects)) {
        setSubjects(data.subjects);
        publishManagedSubjects(data.subjects);
      }
      if (auth.currentUser) {
        void deleteDoc(doc(db, 'subjects', id)).catch(() => {});
      }
      setConfirmDeleteSubId(null);
      flash('ok', 'Subject removed across Doubts and dropdowns.');
    } catch (err: any) {
      flash('err', err?.message || 'Failed to delete subject.');
    }
  };

  const handleEndClass = async (cls: LiveClass) => {
    try {
      const endedAt = new Date().toISOString();
      const nextStatus: LiveClass['status'] = cls.recordingUrl ? 'AVAILABLE' : 'ENDED';
      const [srvRes, fsRes] = await Promise.allSettled([
        fetch(`/api/classes/${encodeURIComponent(cls.id)}/end`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            role: 'admin',
            userId: currentUser?.uid || userProfile?.id || 'admin',
            userName: userProfile?.displayName || 'Admin',
            title: cls.title,
            classLevel: cls.classLevel,
            subjectId: cls.subjectId,
            subjectName: cls.subjectName,
          }),
        }),
        setDoc(doc(db, 'liveClasses', cls.id), { status: nextStatus, actualEndedAt: endedAt, updatedAt: endedAt }, { merge: true }),
      ]);
      const srvOk = srvRes.status === 'fulfilled' && srvRes.value.ok;
      const fsOk = fsRes.status === 'fulfilled';
      if (!srvOk && !fsOk) {
        const d = srvRes.status === 'fulfilled' ? await srvRes.value.json().catch(() => ({})) : {};
        throw new Error(d.error || 'Could not end class.');
      }
      try {
        const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
        const set = new Set<string>(rawEnded ? JSON.parse(rawEnded) : []);
        set.add(String(cls.id));
        localStorage.setItem('edunova_ended_class_ids_v1', JSON.stringify(Array.from(set).slice(-300)));
      } catch {}
      window.dispatchEvent(
        new CustomEvent('edunova:live_class_mutated', {
          detail: { action: 'ended', classId: cls.id, status: nextStatus, actualEndedAt: endedAt },
        })
      );
      setLiveClasses((prev) => prev.map((c) => (c.id === cls.id ? { ...c, status: nextStatus, actualEndedAt: endedAt } : c)));
      setConfirmEndClassId(null);
      flash('ok', `Ended "${cls.title}".`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to end class.');
    }
  };

  const handleDeleteClass = async (cls: LiveClass) => {
    try {
      const [srvRes, fsRes] = await Promise.allSettled([
        fetch(`/api/live/classes/${encodeURIComponent(cls.id)}`, {
          method: 'DELETE',
          headers: authHeaders,
        }),
        deleteDoc(doc(db, 'liveClasses', cls.id)),
      ]);
      const srvOk = srvRes.status === 'fulfilled' && (srvRes.value.ok || srvRes.value.status === 404);
      const fsOk = fsRes.status === 'fulfilled';
      if (!srvOk && !fsOk) {
        const d = srvRes.status === 'fulfilled' ? await srvRes.value.json().catch(() => ({})) : {};
        throw new Error(d.error || 'Could not delete class.');
      }
      try {
        const rawDel = localStorage.getItem('edunova_deleted_live_classes_v1');
        const set = new Set<string>(rawDel ? JSON.parse(rawDel) : []);
        set.add(String(cls.id));
        localStorage.setItem('edunova_deleted_live_classes_v1', JSON.stringify(Array.from(set).slice(-500)));
      } catch {}
      window.dispatchEvent(
        new CustomEvent('edunova:live_class_mutated', {
          detail: { action: 'deleted', classId: cls.id },
        })
      );
      setLiveClasses((prev) => prev.filter((c) => c.id !== cls.id));
      setConfirmDeleteClassId(null);
      flash('ok', `Deleted "${cls.title}" permanently.`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to delete class.');
    }
  };

  const handleBlockFromReport = async (rep: AggregatedReport) => {
    setBlockingId(rep.id);
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(rep.groupId)}/block`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          targetUserId: rep.userId,
          targetUserName: rep.userName,
          reason: rep.matchedTerm || 'Blocked by admin from report',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not block user.');
      setReports((prev) =>
        prev.map((r) =>
          r.groupId === rep.groupId && r.userId === rep.userId ? { ...r, isBlocked: true } : r
        )
      );
      setConfirmBlockId(null);
      flash('ok', `Blocked ${rep.userName} from ${rep.groupName}.`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to block user.');
    } finally {
      setBlockingId(null);
    }
  };

  return (
    <div className="space-y-6">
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

      {/* 1. Official Subjects Manager */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-violet-600 dark:text-violet-400" /> Doubt &amp; Official Subjects Manager
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add, rename, hide, or assign classes and teachers. Changes sync permanently to Firestore and immediately update Doubts filters and dropdowns.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleAddSubject} className="space-y-3 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
              placeholder="New subject name (e.g., Economics, Computer Science)"
              className="flex-1 min-w-[180px] h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
            />
            <input
              type="text"
              value={newSubjectTeacher}
              onChange={(e) => setNewSubjectTeacher(e.target.value)}
              placeholder="Assigned teacher(s), comma-separated"
              className="flex-1 min-w-[170px] h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
            />
            <button
              type="submit"
              disabled={!newSubjectName.trim()}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Subject
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-slate-500 mr-1">Visible for:</span>
              {ALL_CLASS_LEVELS.map((cls) => {
                const active = newSubjectClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => handleToggleNewClass(cls)}
                    className={`px-2 py-1 rounded-lg font-bold border cursor-pointer transition ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {cls.replace('Class ', '')}th
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewSubjectColor(hex)}
                    className={`w-5 h-5 rounded-full cursor-pointer border-2 ${newSubjectColor === hex ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'}`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Select color ${hex}`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setNewSubjectVisible((v) => !v)}
                className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer border ${
                  newSubjectVisible
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-slate-200 text-slate-600 border-slate-300 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                {newSubjectVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span>{newSubjectVisible ? 'Visible' : 'Hidden'}</span>
              </button>
            </div>
          </div>
        </form>

        {loadingSubjects ? (
          <div className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading subjects...</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {subjects.map((sub) => {
              const isEditing = editingSubjectId === sub.id;
              const isConfirmDel = confirmDeleteSubId === sub.id;
              const isVisible = sub.visibleToStudents !== false;
              const activeClasses = sub.classLevels && sub.classLevels.length > 0 ? sub.classLevels : [...ALL_CLASS_LEVELS];
              return (
                <div
                  key={sub.id}
                  className={`rounded-xl border px-3 py-3 space-y-2.5 transition ${
                    isVisible
                      ? 'border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50'
                      : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900/50 opacity-75'
                  }`}
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingSubjectName}
                          onChange={(e) => setEditingSubjectName(e.target.value)}
                          placeholder="Subject name"
                          className="flex-1 h-8 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 px-2 text-xs"
                          autoFocus
                        />
                        <button type="button" onClick={() => void handleSaveSubjectEdit(sub.id)} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer" title="Save"><Check className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => setEditingSubjectId(null)} className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 cursor-pointer" title="Cancel"><X className="w-3.5 h-3.5" /></button>
                      </div>
                      <input
                        type="text"
                        value={editingSubjectTeacher}
                        onChange={(e) => setEditingSubjectTeacher(e.target.value)}
                        placeholder="Teacher name(s), comma-separated"
                        className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: sub.color || '#2563eb' }} />
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{sub.name}</span>
                          {!isVisible && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                              Hidden
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {isConfirmDel ? (
                            <>
                              <button type="button" onClick={() => void handleDeleteSubject(sub.id)} className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer">Delete</button>
                              <button type="button" onClick={() => setConfirmDeleteSubId(null)} className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold cursor-pointer">No</button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleUpdateSubject(
                                    sub.id,
                                    { visibleToStudents: !isVisible },
                                    !isVisible ? `"${sub.name}" is now visible to students.` : `"${sub.name}" is hidden from students.`
                                  )
                                }
                                className={`p-1.5 rounded-lg cursor-pointer transition ${
                                  isVisible
                                    ? 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                    : 'text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                                title={isVisible ? 'Hide from students' : 'Show to students'}
                              >
                                {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSubjectId(sub.id);
                                  setEditingSubjectName(sub.name);
                                  setEditingSubjectTeacher((sub.assignedTeacherNames || []).join(', '));
                                }}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                title="Edit subject & teacher"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSubId(sub.id)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Delete subject"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Class-level visibility toggles */}
                      <div className="flex flex-wrap items-center gap-1">
                        {ALL_CLASS_LEVELS.map((cls) => {
                          const enabled = activeClasses.includes(cls);
                          return (
                            <button
                              key={cls}
                              type="button"
                              onClick={() => handleToggleSubjectClass(sub, cls)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer transition ${
                                enabled
                                  ? 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
                                  : 'bg-white/60 text-slate-400 border-slate-200 dark:bg-slate-900/60 dark:border-slate-700 line-through'
                              }`}
                            >
                              {cls}
                            </button>
                          );
                        })}
                      </div>

                      {sub.assignedTeacherNames && sub.assignedTeacherNames.length > 0 && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <UserCheck className="w-3 h-3 text-blue-600 dark:text-sky-400 shrink-0" />
                          <span className="truncate font-medium">{sub.assignedTeacherNames.join(', ')}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. All Live Classes Control (End or Delete any class) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Radio className="w-4 h-4 text-rose-600" /> Live Classes & Recordings ({liveClasses.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Force-end any stuck live session or permanently delete classes across all subjects and classes.
          </p>
        </div>

        {loadingClasses ? (
          <div className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading classes...</div>
        ) : liveClasses.length === 0 ? (
          <p className="text-xs text-slate-400">No live classes found.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
            {liveClasses.map((cls) => (
              <div key={cls.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white truncate">{cls.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                        cls.status === 'LIVE'
                          ? 'bg-rose-500 text-white'
                          : cls.status === 'AVAILABLE'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {cls.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {cls.subjectName} · {cls.classLevel} · {cls.teacherName}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {cls.status === 'LIVE' && (
                    confirmEndClassId === cls.id ? (
                      <>
                        <button type="button" onClick={() => void handleEndClass(cls)} className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-[11px] cursor-pointer">Confirm End</button>
                        <button type="button" onClick={() => setConfirmEndClassId(null)} className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 font-bold text-[11px] cursor-pointer">No</button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmEndClassId(cls.id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" /> End
                      </button>
                    )
                  )}
                  {confirmDeleteClassId === cls.id ? (
                    <>
                      <button type="button" onClick={() => void handleDeleteClass(cls)} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] cursor-pointer">Confirm Delete</button>
                      <button type="button" onClick={() => setConfirmDeleteClassId(null)} className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 font-bold text-[11px] cursor-pointer">No</button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteClassId(cls.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Community Reports & 1-Tap Block */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" /> Reported Users &amp; Violations ({reports.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tap Block directly on any reported member — no User ID lookup needed.
          </p>
        </div>

        {loadingReports ? (
          <div className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading reports...</div>
        ) : reports.length === 0 ? (
          <p className="text-xs text-slate-400">No community reports or violations right now.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
            {reports.map((rep) => (
              <div key={rep.id} className="py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{rep.userName}</span>
                    <span className="text-[10px] font-semibold text-slate-500">{rep.groupName} · {rep.groupClassLevel}</span>
                  </div>
                  <div className="text-[11px] font-semibold text-rose-600">{rep.matchedTerm}</div>
                  {rep.excerpt && <div className="text-[11px] text-slate-600 dark:text-slate-300 italic">"{rep.excerpt}"</div>}
                </div>
                <div className="shrink-0">
                  {rep.isBlocked ? (
                    <span className="px-2 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold">Blocked</span>
                  ) : confirmBlockId === rep.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={blockingId === rep.id}
                        onClick={() => void handleBlockFromReport(rep)}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {blockingId === rep.id ? '...' : 'Confirm Block'}
                      </button>
                      <button type="button" onClick={() => setConfirmBlockId(null)} className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold cursor-pointer">No</button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmBlockId(rep.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Ban className="w-3 h-3" /> Block {rep.userName.split(' ')[0]}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Automatic Backup & Recovery */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-emerald-600" /> Auto-Backup &amp; Recovery
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All classes, recordings, subjects, chapters, student names, and tests are backed up automatically on changes and every hour.
            </p>
          </div>
          <button
            type="button"
            disabled={backupBusy}
            onClick={async () => {
              setBackupBusy(true);
              try {
                const localMeta = await runLocalAutoBackup();
                if (localMeta?.savedAt) setLocalBackupAt(localMeta.savedAt);
                const res = await fetch('/api/ops/backups/run', {
                  method: 'POST',
                  headers: authHeaders,
                });
                if (!res.ok) throw new Error('Backup failed.');
                await new Promise((r) => setTimeout(r, 400));
                const listRes = await fetch('/api/ops/backups', { headers: authHeaders, cache: 'no-store' });
                if (listRes.ok) {
                  const bData = await listRes.json().catch(() => ({}));
                  if (bData?.status) setBackupStatus(bData.status);
                  if (Array.isArray(bData?.snapshots)) setBackupSnapshots(bData.snapshots);
                }
                flash('ok', 'Full backup snapshot saved.');
              } catch (err: any) {
                flash('err', err?.message || 'Backup could not complete.');
              } finally {
                setBackupBusy(false);
              }
            }}
            className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {backupBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>Backup Now</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
          <span>
            Server snapshots: <strong className="tabular-nums">{backupStatus?.snapshotCount ?? backupSnapshots.length}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Last server backup:{' '}
            <strong className="tabular-nums">
              {backupStatus?.lastBackupAt ? new Date(backupStatus.lastBackupAt).toLocaleString() : 'Active'}
            </strong>
          </span>
          {localBackupAt && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Browser backup: <strong className="tabular-nums">{new Date(localBackupAt).toLocaleTimeString()}</strong>
              </span>
            </>
          )}
        </div>

        {backupSnapshots.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
            {backupSnapshots.slice(0, 6).map((snap) => (
              <div key={snap.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white truncate tabular-nums">
                    {snap.createdAt ? new Date(snap.createdAt).toLocaleString() : snap.id}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {snap.files.length} files · {Math.max(1, Math.round(snap.totalBytes / 1024))} KB
                  </p>
                </div>
                <button
                  type="button"
                  disabled={restoringSnapId === snap.id}
                  onClick={async () => {
                    setRestoringSnapId(snap.id);
                    try {
                      const res = await fetch('/api/ops/backups/restore', {
                        method: 'POST',
                        headers: authHeaders,
                        body: JSON.stringify({ snapshotId: snap.id }),
                      });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) throw new Error(data?.error || 'Restore failed.');
                      flash('ok', `Restored ${data.restoredFiles?.length || 0} files from backup.`);
                      void loadAll();
                    } catch (err: any) {
                      flash('err', err?.message || 'Could not restore snapshot.');
                    } finally {
                      setRestoringSnapId(null);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {restoringSnapId === snap.id ? 'Restoring...' : 'Restore'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
