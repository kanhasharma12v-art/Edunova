import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  AlertCircle,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDocs, limit, query, setDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';

interface StudentAccessRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  classLevel: string;
  stream?: 'PCM' | 'PCB' | 'PCMB';
  batchId?: string;
  codeMask: string;
  status: 'active' | 'inactive' | 'suspended' | 'revoked';
  expiresAt?: string | null;
  lastActiveAt?: string | null;
  notes?: string;
  createdAt: string;
}

export const AdminStudentAccessPanel: React.FC = () => {
  const { sessionToken } = useAuth();
  const [students, setStudents] = useState<StudentAccessRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 350);
  const [classFilter, setClassFilter] = useState('all');

  const [showCreate, setShowCreate] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [classLevel, setClassLevel] = useState('Class 11');
  const [stream, setStream] = useState<'PCM' | 'PCB' | 'PCMB'>('PCM');
  const [customCode, setCustomCode] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [issuedBanner, setIssuedBanner] = useState<{ name: string; code: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const authHeaders = useCallback(
    (json = false): Record<string, string> => ({
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
      Accept: 'application/json',
    }),
    [sessionToken]
  );

  const stripUndefined = (obj: Record<string, any>) => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = v;
    }
    return out;
  };

  const backupToCloud = useCallback(async (record: any) => {
    if (!auth.currentUser || !record?.id) return;
    try {
      await setDoc(doc(db, 'studentAccessCodes', record.id), stripUndefined(record), { merge: true });
    } catch (err) {
      console.warn('Cloud backup skipped for student code:', err);
    }
  }, []);

  const fetchStudents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Pull permanent cloud records from Firestore (survives refreshes & server restarts)
      let cloudRecords: any[] = [];
      if (auth.currentUser) {
        try {
          const snap = await getDocs(query(collection(db, 'studentAccessCodes'), limit(500)));
          cloudRecords = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch {
          cloudRecords = [];
        }
      }

      // 2. Restore any cloud-only codes back into the active server lookup index
      if (cloudRecords.length > 0) {
        const restoreRes = await fetch('/api/student-access/restore', {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({ records: cloudRecords }),
        }).catch(() => null);
        if (restoreRes && restoreRes.ok) {
          const restoredData = await restoreRes.json().catch(() => ({}));
          if (Array.isArray(restoredData?.students)) {
            setStudents(restoredData.students);
            // Also push any server-only records up to Firestore
            const backupRes = await fetch('/api/student-access/backup', { headers: authHeaders() }).catch(() => null);
            if (backupRes && backupRes.ok) {
              const bd = await backupRes.json().catch(() => ({}));
              const cloudIds = new Set(cloudRecords.map((r) => r.id));
              if (Array.isArray(bd?.records)) {
                for (const rec of bd.records) {
                  if (rec?.id && !cloudIds.has(rec.id)) {
                    void backupToCloud(rec);
                  }
                }
              }
            }
            return;
          }
        }
      }

      const res = await fetch('/api/student-access', { headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not load student access codes.');
      }
      const list = Array.isArray(data.students) ? data.students : [];
      setStudents(list);

      // Seed permanent cloud backup for any existing server-side records
      if (auth.currentUser && list.length > 0) {
        const backupRes = await fetch('/api/student-access/backup', { headers: authHeaders() }).catch(() => null);
        if (backupRes && backupRes.ok) {
          const bd = await backupRes.json().catch(() => ({}));
          if (Array.isArray(bd?.records)) {
            for (const rec of bd.records) {
              void backupToCloud(rec);
            }
          }
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load student access codes.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, backupToCloud]);

  useEffect(() => {
    void fetchStudents();
  }, [fetchStudents]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentName.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/student-access', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          studentName: studentName.trim(),
          studentEmail: studentEmail.trim(),
          classLevel,
          stream,
          notes: notes.trim(),
          ...(customCode.trim() ? { accessCode: customCode.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to create student code.');
      }
      if (data.backupRecord) {
        await backupToCloud(data.backupRecord);
      }
      setStudents((prev) => [data.student, ...prev]);
      setIssuedBanner({ name: data.student.studentName, code: data.issuedCode });
      setStudentName('');
      setStudentEmail('');
      setCustomCode('');
      setNotes('');
      setShowCreate(false);
    } catch (err: any) {
      setError(err?.message || 'Could not create student code.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (s: StudentAccessRecord) => {
    const nextStatus = s.status === 'active' ? 'suspended' : 'active';
    setBusyId(s.id);
    setError(null);
    try {
      const res = await fetch(`/api/student-access/${encodeURIComponent(s.id)}`, {
        method: 'PATCH',
        headers: authHeaders(true),
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update status.');
      }
      if (data.backupRecord) {
        await backupToCloud(data.backupRecord);
      }
      setStudents((prev) => prev.map((item) => (item.id === s.id ? data.student : item)));
    } catch (err: any) {
      setError(err?.message || 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRegenerate = async (s: StudentAccessRecord) => {
    setBusyId(s.id);
    setError(null);
    try {
      const res = await fetch(`/api/student-access/${encodeURIComponent(s.id)}/regenerate`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to regenerate code.');
      }
      if (data.backupRecord) {
        await backupToCloud(data.backupRecord);
      }
      setStudents((prev) => prev.map((item) => (item.id === s.id ? data.student : item)));
      setIssuedBanner({ name: data.student.studentName, code: data.issuedCode });
    } catch (err: any) {
      setError(err?.message || 'Could not regenerate code.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (s: StudentAccessRecord) => {
    setBusyId(s.id);
    setError(null);
    try {
      const res = await fetch(`/api/student-access/${encodeURIComponent(s.id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to delete student code.');
      }
      if (auth.currentUser) {
        void deleteDoc(doc(db, 'studentAccessCodes', s.id)).catch(() => {});
      }
      setStudents((prev) => prev.filter((item) => item.id !== s.id));
      setConfirmDeleteId(null);
    } catch (err: any) {
      setError(err?.message || 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => setCopiedId((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (classFilter !== 'all' && s.classLevel !== classFilter) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        (s.studentEmail || '').toLowerCase().includes(q) ||
        (s.classLevel || '').toLowerCase().includes(q) ||
        (s.codeMask || '').toLowerCase().includes(q)
      );
    });
  }, [students, debouncedSearch, classFilter]);

  return (
    <div className="space-y-4">
      {/* Header & Create Toggle */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600 dark:text-sky-400" />
            <span>Student Access Codes</span>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">({students.length})</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Assign unique permanent codes to students. Each code strictly opens only their assigned class Student Portal.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchStudents()}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Assign Student</span>
          </button>
        </div>
      </div>

      {/* One-time Issued Code Banner */}
      {issuedBanner && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
              Code ready for {issuedBanner.name} (shown once — save or share now)
            </p>
            <p className="font-mono text-lg font-extrabold tracking-widest text-emerald-700 dark:text-emerald-300 select-all">
              {issuedBanner.code}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copyText('issued', issuedBanner.code)}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedId === 'issued' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'issued' ? 'Copied' : 'Copy Code'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIssuedBanner(null)}
              className="h-9 px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Create Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-slate-900 p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Student Name *</label>
              <input
                type="text"
                required
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Class *</label>
              <select
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="Class 9">Class 9</option>
                <option value="Class 10">Class 10</option>
                <option value="Class 11">Class 11</option>
                <option value="Class 12">Class 12</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Stream</label>
              <select
                value={stream}
                onChange={(e) => setStream(e.target.value as 'PCM' | 'PCB' | 'PCMB')}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="PCM">PCM</option>
                <option value="PCB">PCB</option>
                <option value="PCMB">PCMB</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Email (optional)</label>
              <input
                type="email"
                value={studentEmail}
                onChange={(e) => setStudentEmail(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Custom Code (leave blank to auto-generate)
              </label>
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Notes (optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !studentName.trim()}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              <span>Generate &amp; Assign Code</span>
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name or class..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
        >
          <option value="all">All Classes</option>
          <option value="Class 9">Class 9</option>
          <option value="Class 10">Class 10</option>
          <option value="Class 11">Class 11</option>
          <option value="Class 12">Class 12</option>
        </select>
      </div>

      {/* Students List */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            <span>Loading student codes...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-1">
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No student access codes yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click "Assign Student" to generate a unique permanent code for a student.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((s) => (
              <div
                key={s.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate">{s.studentName}</span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 text-[10px] font-bold">
                      {s.classLevel}
                      {s.stream ? ` · ${s.stream}` : ''}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        s.status === 'active'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{s.codeMask}</span>
                    {s.studentEmail ? <span>{s.studentEmail}</span> : null}
                    {s.lastActiveAt ? <span>Last used {new Date(s.lastActiveAt).toLocaleDateString()}</span> : <span>Never used</span>}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleToggleStatus(s)}
                    title={s.status === 'active' ? 'Pause code' : 'Activate code'}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {s.status === 'active' ? <PauseCircle className="w-3.5 h-3.5 text-amber-600" /> : <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />}
                    <span>{s.status === 'active' ? 'Pause' : 'Resume'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => void handleRegenerate(s)}
                    title="Regenerate new code"
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">New Code</span>
                  </button>
                  {confirmDeleteId === s.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void handleDelete(s)}
                        className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 px-2 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => setConfirmDeleteId(s.id)}
                      title="Delete student code"
                      className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
