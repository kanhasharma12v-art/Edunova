import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  Loader2,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { ManagedSubject, publishManagedSubjects } from '../lib/subjectsStore';
import { LiveClass } from '../types';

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
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editingSubjectName, setEditingSubjectName] = useState('');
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

  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoadingSubjects(true);
    setLoadingClasses(true);
    setLoadingReports(true);
    const [subRes, clsRes, repRes] = await Promise.allSettled([
      fetch('/api/subjects', { cache: 'no-store' }),
      fetch('/api/live/classes', { cache: 'no-store' }),
      fetch('/api/community/reports', { headers: authHeaders, cache: 'no-store' }),
    ]);

    if (subRes.status === 'fulfilled' && subRes.value.ok) {
      const data = await subRes.value.json().catch(() => ({}));
      if (Array.isArray(data.subjects)) {
        setSubjects(data.subjects);
        publishManagedSubjects(data.subjects);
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
  }, [token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectName.trim()) return;
    try {
      const res = await fetch('/api/subjects', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ name: newSubjectName.trim(), color: newSubjectColor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not add subject.');
      if (Array.isArray(data.subjects)) {
        setSubjects(data.subjects);
        publishManagedSubjects(data.subjects);
      }
      if (data.subject?.id) {
        void setDoc(doc(db, 'subjects', data.subject.id), { ...data.subject }, { merge: true }).catch(() => {});
      }
      setNewSubjectName('');
      flash('ok', `Added subject "${data.subject?.name || newSubjectName.trim()}".`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to add subject.');
    }
  };

  const handleRenameSubject = async (id: string) => {
    if (!editingSubjectName.trim()) return;
    try {
      const res = await fetch(`/api/subjects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ name: editingSubjectName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not rename subject.');
      if (Array.isArray(data.subjects)) {
        setSubjects(data.subjects);
        publishManagedSubjects(data.subjects);
      }
      if (data.subject?.id) {
        void setDoc(doc(db, 'subjects', data.subject.id), { ...data.subject }, { merge: true }).catch(() => {});
      }
      setEditingSubjectId(null);
      flash('ok', `Subject renamed to "${data.subject?.name}".`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to rename subject.');
    }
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
      void deleteDoc(doc(db, 'subjects', id)).catch(() => {});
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
      const res = await fetch(`/api/classes/${encodeURIComponent(cls.id)}/end`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          role: 'admin',
          userId: currentUser?.uid || userProfile?.id || 'admin',
          userName: userProfile?.displayName || 'Admin',
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not end class.');
      }
      await setDoc(doc(db, 'liveClasses', cls.id), { status: nextStatus, actualEndedAt: endedAt, updatedAt: endedAt }, { merge: true }).catch(() => {});
      setLiveClasses((prev) => prev.map((c) => (c.id === cls.id ? { ...c, status: nextStatus, actualEndedAt: endedAt } : c)));
      setConfirmEndClassId(null);
      flash('ok', `Ended "${cls.title}".`);
    } catch (err: any) {
      flash('err', err?.message || 'Failed to end class.');
    }
  };

  const handleDeleteClass = async (cls: LiveClass) => {
    try {
      const res = await fetch(`/api/live/classes/${encodeURIComponent(cls.id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!res.ok && res.status !== 404) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not delete class.');
      }
      await deleteDoc(doc(db, 'liveClasses', cls.id)).catch(() => {});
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
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600" /> Official Subjects Manager
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add, rename, or remove subjects. Changes immediately update Doubts filters and dropdowns across Edunova.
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

        <form onSubmit={handleAddSubject} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
            placeholder="New subject name (e.g., Computer Science)"
            className="flex-1 min-w-[200px] h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
          />
          <div className="flex items-center gap-1">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setNewSubjectColor(hex)}
                className={`w-6 h-6 rounded-full cursor-pointer border-2 ${newSubjectColor === hex ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: hex }}
                aria-label={`Select color ${hex}`}
              />
            ))}
          </div>
          <button
            type="submit"
            disabled={!newSubjectName.trim()}
            className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Subject
          </button>
        </form>

        {loadingSubjects ? (
          <div className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading subjects...</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {subjects.map((sub) => {
              const isEditing = editingSubjectId === sub.id;
              const isConfirmDel = confirmDeleteSubId === sub.id;
              return (
                <div
                  key={sub.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1.5 flex-1">
                      <input
                        type="text"
                        value={editingSubjectName}
                        onChange={(e) => setEditingSubjectName(e.target.value)}
                        className="flex-1 h-8 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 px-2 text-xs"
                        autoFocus
                      />
                      <button type="button" onClick={() => void handleRenameSubject(sub.id)} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setEditingSubjectId(null)} className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: sub.color || '#2563eb' }} />
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{sub.name}</span>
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
                              onClick={() => {
                                setEditingSubjectId(sub.id);
                                setEditingSubjectName(sub.name);
                              }}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              title="Rename subject"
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
    </div>
  );
};
