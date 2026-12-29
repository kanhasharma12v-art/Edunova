import React, { useState, useEffect, useCallback } from 'react';
import {
  UserPlus,
  Users,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  RefreshCw,
  Ban,
  Trash2,
  Pencil,
  History,
  AlertCircle,
  Loader2,
  Search,
  X,
  CheckCircle2,
  Clock,
  BookOpen,
  Lock,
  Sparkles,
  Calendar,
} from 'lucide-react';
import {
  TeacherAssignment,
  TeacherAssignmentPermissions,
  TeacherAssignmentStatus,
  TeacherRoleType,
  TeacherProfileRecord,
  AssignmentAuditEntry,
  AssignmentDashboardStats,
  Doubt,
} from '../types';
import { useManagedSubjects } from '../lib/subjectsStore';
import { useDebounce } from '../hooks/useDebounce';
import { useAuth } from '../context/AuthContext';
import { Button, Card, Badge, SectionTitle } from '../design-system';

const DEFAULT_PERMS: TeacherAssignmentPermissions = {
  canManageDoubts: true,
  canScheduleClasses: true,
  canStartLive: true,
  canManageMaterials: true,
  canViewAttendance: true,
  canViewProgress: true,
  canManageRecordings: true,
};

const PERMISSION_LABELS: Array<{ key: keyof TeacherAssignmentPermissions; label: string }> = [
  { key: 'canManageDoubts', label: 'Manage Doubts' },
  { key: 'canScheduleClasses', label: 'Schedule Classes' },
  { key: 'canStartLive', label: 'Start Live Classes' },
  { key: 'canManageMaterials', label: 'Teaching Materials' },
  { key: 'canViewAttendance', label: 'View Attendance' },
  { key: 'canViewProgress', label: 'Student Progress' },
  { key: 'canManageRecordings', label: 'Class Recordings' },
];

const CLASS_LEVELS = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];
const STREAMS = ['PCM', 'PCB', 'PCMB'];

function generatePreviewCode(subjectId: string): string {
  const prefix = subjectId.slice(0, 3).toUpperCase() || 'EDU';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) {
    p1 += chars[Math.floor(Math.random() * chars.length)];
    p2 += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${p1}-${p2}`;
}

export const AdminTeacherAssignmentsPanel: React.FC = () => {
  const { sessionToken } = useAuth();
  const managedSubjects = useManagedSubjects();

  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [teachers, setTeachers] = useState<TeacherProfileRecord[]>([]);
  const [stats, setStats] = useState<AssignmentDashboardStats | null>(null);
  const [unassignedDoubts, setUnassignedDoubts] = useState<Doubt[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // One-time revealed code banner after create / regenerate
  const [issuedCodeBanner, setIssuedCodeBanner] = useState<{
    teacherName: string;
    subjectName: string;
    code: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterClass, setFilterClass] = useState('all');
  const [filterBatch, setFilterBatch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const debouncedSearch = useDebounce(searchQuery, 400);
  const debouncedBatch = useDebounce(filterBatch, 400);

  // Create / Edit Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<TeacherAssignment | null>(null);
  const [teacherMode, setTeacherMode] = useState<'new' | 'existing'>('new');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [formTeacherName, setFormTeacherName] = useState('');
  const [formTeacherEmail, setFormTeacherEmail] = useState('');
  const [formSubjectId, setFormSubjectId] = useState('mathematics');
  const [formClassLevel, setFormClassLevel] = useState('Class 11');
  const [formClassLevels, setFormClassLevels] = useState<string[]>(['Class 11']);
  const [formStream, setFormStream] = useState('PCM');
  const [formBatchId, setFormBatchId] = useState('JEE 2027');
  const [formAccessCode, setFormAccessCode] = useState('');
  const [formStatus, setFormStatus] = useState<TeacherAssignmentStatus>('active');
  const [formRoleType, setFormRoleType] = useState<TeacherRoleType>('primary');
  const [formSingleUse, setFormSingleUse] = useState(false);
  const [formExpiresAt, setFormExpiresAt] = useState('');
  const [formPermissions, setFormPermissions] = useState<TeacherAssignmentPermissions>({ ...DEFAULT_PERMS });
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Audit history drawer/modal
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AssignmentAuditEntry[]>([]);
  const [auditTargetName, setAuditTargetName] = useState<string>('All Activity');
  const [auditLoading, setAuditLoading] = useState(false);

  // Delete confirm
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const authHeaders = useCallback((): HeadersInit => {
    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [sessionToken]);

  const fetchData = useCallback(async () => {
    try {
      setErrorMsg(null);
      const params = new URLSearchParams();
      if (filterSubject !== 'all') params.set('subject', filterSubject);
      if (filterClass !== 'all') params.set('classLevel', filterClass);
      if (debouncedBatch.trim()) params.set('batchId', debouncedBatch.trim());
      if (filterStatus !== 'all') params.set('status', filterStatus);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());

      const res = await fetch(`/api/admin/assignments?${params.toString()}`, {
        headers: authHeaders(),
      });
      const rawText = await res.text().catch(() => '');
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!res.ok || !data) {
        setErrorMsg(
          data?.error ||
            (res.status === 404 || res.status === 405
              ? 'Backend API (/api/admin/assignments) is not running on this host.'
              : 'Failed to load teacher assignments.')
        );
        return;
      }
      setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
      setTeachers(Array.isArray(data.teachers) ? data.teachers : []);
      setStats(data.stats || null);
      setUnassignedDoubts(Array.isArray(data.unassignedDoubts) ? data.unassignedDoubts : []);
    } catch {
      setErrorMsg('Network error loading teacher assignments.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, filterSubject, filterClass, debouncedBatch, filterStatus, debouncedSearch]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const openCreateModal = () => {
    setEditingAssignment(null);
    setTeacherMode(teachers.length > 0 ? 'existing' : 'new');
    setSelectedTeacherId(teachers[0]?.id || '');
    setFormTeacherName(teachers[0]?.displayName || '');
    setFormTeacherEmail(teachers[0]?.email || '');
    const defaultSubId = managedSubjects[0]?.id || 'mathematics';
    setFormSubjectId(defaultSubId);
    setFormClassLevel('Class 11');
    setFormClassLevels(['Class 11']);
    setFormStream('PCM');
    setFormBatchId('JEE 2027');
    setFormAccessCode(generatePreviewCode(defaultSubId));
    setFormStatus('active');
    setFormRoleType('primary');
    setFormSingleUse(false);
    setFormExpiresAt('');
    setFormPermissions({ ...DEFAULT_PERMS });
    setFormNotes('');
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const openEditModal = (a: TeacherAssignment) => {
    setEditingAssignment(a);
    setTeacherMode('existing');
    setSelectedTeacherId(a.teacherId);
    setFormTeacherName(a.teacherName);
    setFormTeacherEmail(a.teacherEmail);
    setFormSubjectId(a.subjectId);
    setFormClassLevel(a.classLevel);
    setFormStream(a.stream || 'PCM');
    setFormBatchId(a.batchId);
    setFormAccessCode('');
    setFormStatus(a.status);
    setFormRoleType(a.roleType);
    setFormSingleUse(a.singleUse);
    setFormExpiresAt(a.expiresAt ? a.expiresAt.slice(0, 10) : '');
    setFormPermissions({ ...DEFAULT_PERMS, ...a.permissions });
    setFormNotes(a.notes || '');
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTeacherName.trim() || !formBatchId.trim()) {
      setErrorMsg('Teacher name and batch are required.');
      return;
    }
    if (!editingAssignment && formClassLevels.length === 0) {
      setErrorMsg('Please select at least one class (Class 9–12).');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        ...(teacherMode === 'existing' && selectedTeacherId ? { teacherId: selectedTeacherId } : {}),
        teacherName: formTeacherName.trim(),
        teacherEmail: formTeacherEmail.trim(),
        subjectId: formSubjectId,
        classLevel: editingAssignment ? formClassLevel : formClassLevels[0],
        ...(!editingAssignment ? { classLevels: formClassLevels } : {}),
        stream: formStream,
        batchId: formBatchId.trim(),
        roleType: formRoleType,
        status: formStatus,
        singleUse: formSingleUse,
        expiresAt: formExpiresAt ? `${formExpiresAt}T23:59:59.000Z` : null,
        permissions: formPermissions,
        notes: formNotes.trim(),
        ...(!editingAssignment && formAccessCode.trim() ? { accessCode: formAccessCode.trim() } : {}),
      };

      const url = editingAssignment
        ? `/api/admin/assignments/${editingAssignment.id}`
        : '/api/admin/assignments';
      const method = editingAssignment ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save assignment.');
        return;
      }

      setIsFormOpen(false);
      if (data.issuedAccessCode) {
        const classLabel =
          Array.isArray(data.assignments) && data.assignments.length > 1
            ? data.assignments.map((x: TeacherAssignment) => x.classLevel).join(', ')
            : data.assignment.classLevel;
        setIssuedCodeBanner({
          teacherName: data.assignment.teacherName,
          subjectName: `${data.assignment.subjectName} · ${classLabel}`,
          code: data.issuedAccessCode,
        });
      }
      showToast(data.message || 'Assignment saved.');
      await fetchData();
    } catch {
      setErrorMsg('Network error saving assignment.');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (
    assignment: TeacherAssignment,
    action: 'suspend' | 'revoke' | 'reactivate' | 'regenerate' | 'delete'
  ) => {
    setActionBusyId(assignment.id);
    setErrorMsg(null);
    try {
      let res: Response;
      if (action === 'delete') {
        res = await fetch(`/api/admin/assignments/${assignment.id}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
      } else if (action === 'reactivate') {
        res = await fetch(`/api/admin/assignments/${assignment.id}`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify({ status: 'active' }),
        });
      } else if (action === 'regenerate') {
        res = await fetch(`/api/admin/assignments/${assignment.id}/regenerate-code`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({}),
        });
      } else {
        res = await fetch(`/api/admin/assignments/${assignment.id}/${action}`, {
          method: 'POST',
          headers: authHeaders(),
        });
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || `Failed to ${action} assignment.`);
        return;
      }

      if (action === 'regenerate' && data.issuedAccessCode) {
        setIssuedCodeBanner({
          teacherName: assignment.teacherName,
          subjectName: assignment.subjectName,
          code: data.issuedAccessCode,
        });
      }
      setConfirmDeleteId(null);
      showToast(data.message || 'Action completed.');
      await fetchData();
    } catch {
      setErrorMsg('Network error updating assignment.');
    } finally {
      setActionBusyId(null);
    }
  };

  const openAuditLogs = async (assignment?: TeacherAssignment) => {
    setAuditTargetName(assignment ? `${assignment.teacherName} (${assignment.subjectName})` : 'All Assignment Activity');
    setAuditOpen(true);
    setAuditLoading(true);
    try {
      const url = assignment
        ? `/api/admin/assignments/audit-logs?assignmentId=${encodeURIComponent(assignment.id)}`
        : '/api/admin/assignments/audit-logs';
      const res = await fetch(url, { headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch {
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleCopyIssuedCode = async () => {
    if (!issuedCodeBanner) return;
    try {
      await navigator.clipboard.writeText(issuedCodeBanner.code);
    } catch {
      // ignore clipboard restrictions
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <SectionTitle className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <span>Teacher Management → Assign Teacher</span>
          </SectionTitle>
          <p className="text-xs text-slate-500 mt-0.5">
            Assign teachers to specific subjects, classes, streams & batches using hashed unique access codes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            icon={<History className="w-3.5 h-3.5" />}
            onClick={() => openAuditLogs()}
          >
            Activity Logs
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<UserPlus className="w-3.5 h-3.5" />}
            onClick={openCreateModal}
          >
            Assign Teacher
          </Button>
        </div>
      </div>

      {/* One-Time Access Code Banner */}
      {issuedCodeBanner && (
        <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm animate-in fade-in">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800 uppercase tracking-wider">
              <KeyRound className="w-4 h-4" />
              <span>Copy Access Code Now (Shown Once Only)</span>
            </div>
            <p className="text-xs text-emerald-900">
              For <strong>{issuedCodeBanner.teacherName}</strong> ({issuedCodeBanner.subjectName}). It is stored strictly as a salted hash and cannot be viewed again.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3.5 py-2 rounded-xl bg-white border border-emerald-300 font-mono font-black text-sm tracking-widest text-emerald-900">
              {issuedCodeBanner.code}
            </span>
            <button
              type="button"
              onClick={handleCopyIssuedCode}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIssuedCodeBanner(null)}
              className="p-1.5 text-emerald-700 hover:bg-emerald-100 rounded-lg cursor-pointer"
              aria-label="Dismiss code banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Toast & Error */}
      {toastMsg && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Statistics Dashboard */}
      {stats && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <Card className="p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Teachers</div>
              <div className="text-xl font-black text-slate-900 mt-0.5">{stats.totalTeachers}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Active</div>
              <div className="text-xl font-black text-emerald-700 mt-0.5">{stats.activeTeachers}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Unassigned</div>
              <div className="text-xl font-black text-slate-700 mt-0.5">{stats.unassignedTeachers}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Suspended</div>
              <div className="text-xl font-black text-amber-700 mt-0.5">{stats.suspendedTeachers}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600">Unassigned Doubts</div>
              <div className="text-xl font-black text-rose-700 mt-0.5">{stats.pendingUnassignedDoubts}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Upcoming Classes</div>
              <div className="text-xl font-black text-indigo-700 mt-0.5">{stats.upcomingClassesCount}</div>
            </Card>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Card className="p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                <span>Subject-Wise Teacher Count</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {Object.entries(stats.subjectWiseTeacherCount || {}).map(([subj, count]) => (
                  <div key={subj} className="bg-slate-50 rounded-xl px-2.5 py-2 border border-slate-100 flex items-center justify-between">
                    <span className="font-semibold text-slate-700 truncate">{subj}</span>
                    <span className="font-black text-slate-900 ml-1">{count}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-500" />
                <span>Class-Wise Teacher Count</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {Object.entries(stats.classWiseTeacherCount || {}).map(([cls, count]) => (
                  <div key={cls} className="bg-slate-50 rounded-xl px-2.5 py-2 border border-slate-100 flex items-center justify-between">
                    <span className="font-semibold text-slate-700">{cls}</span>
                    <span className="font-black text-slate-900 ml-1">{count}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Unassigned Doubts Queue Warning */}
      {unassignedDoubts.length > 0 && (
        <Card className="bg-rose-50 border-rose-200 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-extrabold text-rose-900">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{unassignedDoubts.length} student doubt(s) waiting in Unassigned Queue (no matching active teacher)</span>
          </div>
          <div className="space-y-1.5">
            {unassignedDoubts.slice(0, 3).map((d) => (
              <div key={d.id} className="text-xs bg-white/80 rounded-xl px-3 py-2 border border-rose-100 flex items-center justify-between gap-2">
                <span className="truncate">
                  <strong>{d.subjectName}</strong> ({d.classLevel || 'Class'} • {d.batchId || 'All'}): {d.questionText}
                </span>
                <span className="text-[11px] text-rose-700 font-semibold shrink-0">{d.studentName}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Filters */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="relative sm:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search teacher, subject, batch..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Subjects</option>
            {managedSubjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Classes</option>
            {CLASS_LEVELS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="suspended">Suspended</option>
            <option value="revoked">Revoked</option>
            <option value="expired">Expired</option>
          </select>
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <input
            type="text"
            value={filterBatch}
            onChange={(e) => setFilterBatch(e.target.value)}
            placeholder="Filter by batch (e.g. JEE 2027)..."
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs w-full sm:w-64"
          />
          <button
            type="button"
            onClick={fetchData}
            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            title="Refresh list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </Card>

      {/* Management Table */}
      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading teacher assignments...</span>
          </div>
        ) : assignments.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-800">No teacher assignments yet</p>
            <p className="text-xs text-slate-500">
              Click &ldquo;Assign Teacher&rdquo; to bind a faculty member to a subject, class, stream, and batch.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Teacher</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Class & Stream</th>
                  <th className="px-4 py-3">Batch</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Active</th>
                  <th className="px-4 py-3">Assigned</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignments.map((a) => {
                  const isExp = a.expiresAt ? Date.parse(a.expiresAt) <= Date.now() : false;
                  const busy = actionBusyId === a.id;
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70 transition">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{a.teacherName}</div>
                        <div className="text-[11px] text-slate-400">{a.teacherEmail}</div>
                        <span className="inline-block mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-600">
                          {a.roleType}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-800">{a.subjectName}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{a.classLevel}</div>
                        <div className="text-[11px] text-slate-400">{a.stream}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700">{a.batchId}</td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded-lg inline-block">
                          {a.codeMasked}
                        </div>
                        {a.singleUse && (
                          <span className="block text-[10px] text-slate-400 mt-0.5">
                            {a.isUsed ? 'Single-use (Used)' : 'Single-use'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            isExp
                              ? 'rose'
                              : a.status === 'active'
                              ? 'emerald'
                              : a.status === 'suspended'
                              ? 'amber'
                              : 'rose'
                          }
                        >
                          {isExp ? 'expired' : a.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-500">
                        {a.lastActiveAt ? new Date(a.lastActiveAt).toLocaleDateString() : 'Never'}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-500">
                        {new Date(a.assignedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(a)}
                            disabled={busy}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                            title="Edit / Change Subject, Class, Batch or Permissions"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction(a, 'regenerate')}
                            disabled={busy}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                            title="Regenerate Access Code"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openAuditLogs(a)}
                            disabled={busy}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            title="View Activity History"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          {a.status === 'active' ? (
                            <button
                              type="button"
                              onClick={() => handleAction(a, 'suspend')}
                              disabled={busy}
                              className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 cursor-pointer"
                              title="Suspend Access"
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </button>
                          ) : a.status !== 'revoked' ? (
                            <button
                              type="button"
                              onClick={() => handleAction(a, 'reactivate')}
                              disabled={busy}
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                              title="Reactivate Assignment"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                          {a.status !== 'revoked' && (
                            <button
                              type="button"
                              onClick={() => handleAction(a, 'revoke')}
                              disabled={busy}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Revoke Access Immediately"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {confirmDeleteId === a.id ? (
                            <div className="flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                onClick={() => handleAction(a, 'delete')}
                                disabled={busy}
                                className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-bold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(a.id)}
                              disabled={busy}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete Assignment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Assign / Edit Teacher Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingAssignment ? 'Edit Teacher Assignment' : 'Assign Teacher'}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingAssignment
                    ? 'Changes to subject, class, batch, status, or permissions apply immediately.'
                    : 'Bind a teacher to a subject, class, stream & batch with a unique hashed code.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSaveAssignment} className="space-y-4 text-xs">
              {/* Select existing or invite new */}
              {!editingAssignment && teachers.length > 0 && (
                <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl w-fit">
                  <button
                    type="button"
                    onClick={() => setTeacherMode('new')}
                    className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      teacherMode === 'new' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Invite New Teacher
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherMode('existing')}
                    className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      teacherMode === 'existing' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Select Existing
                  </button>
                </div>
              )}

              {!editingAssignment && teacherMode === 'existing' && teachers.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Existing Teacher</label>
                  <select
                    value={selectedTeacherId}
                    onChange={(e) => {
                      const found = teachers.find((t) => t.id === e.target.value);
                      setSelectedTeacherId(e.target.value);
                      if (found) {
                        setFormTeacherName(found.displayName);
                        setFormTeacherEmail(found.email);
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.displayName} ({t.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Teacher Name *</label>
                  <input
                    type="text"
                    required
                    value={formTeacherName}
                    onChange={(e) => setFormTeacherName(e.target.value)}
                    placeholder="e.g. Rahul Sir"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Teacher Email</label>
                  <input
                    type="email"
                    value={formTeacherEmail}
                    onChange={(e) => setFormTeacherEmail(e.target.value)}
                    placeholder="e.g. rahul@edunova.edu"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Subject *</label>
                  <select
                    value={formSubjectId}
                    onChange={(e) => {
                      setFormSubjectId(e.target.value);
                      if (!editingAssignment) {
                        setFormAccessCode(generatePreviewCode(e.target.value));
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  >
                    {managedSubjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Stream *</label>
                  <select
                    value={formStream}
                    onChange={(e) => setFormStream(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  >
                    {STREAMS.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Class selector: Multi-select checkboxes when creating, single select when editing */}
              {editingAssignment ? (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Class *</label>
                  <select
                    value={formClassLevel}
                    onChange={(e) => setFormClassLevel(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  >
                    {CLASS_LEVELS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-slate-700">
                      Assign Classes * <span className="font-normal text-slate-400">(select one or multiple)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setFormClassLevels((prev) =>
                          prev.length === CLASS_LEVELS.length ? ['Class 11'] : [...CLASS_LEVELS]
                        )
                      }
                      className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      {formClassLevels.length === CLASS_LEVELS.length ? 'Reset' : 'Select All (9–12)'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {CLASS_LEVELS.map((cls) => {
                      const checked = formClassLevels.includes(cls);
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() =>
                            setFormClassLevels((prev) =>
                              prev.includes(cls) ? prev.filter((item) => item !== cls) : [...prev, cls]
                            )
                          }
                          className={`h-9 px-3 rounded-lg border text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                            checked
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          <span>{cls}</span>
                        </button>
                      );
                    })}
                  </div>
                  {formClassLevels.length > 1 && (
                    <p className="text-[11px] text-emerald-700">
                      One unique access code will unlock all {formClassLevels.length} selected classes with an automatic Class Picker page for this teacher.
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block font-bold text-slate-700 mb-1">Batch *</label>
                  <input
                    type="text"
                    required
                    value={formBatchId}
                    onChange={(e) => setFormBatchId(e.target.value)}
                    placeholder="e.g. JEE 2027"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Role Type</label>
                  <select
                    value={formRoleType}
                    onChange={(e) => setFormRoleType(e.target.value as TeacherRoleType)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  >
                    <option value="primary">Primary</option>
                    <option value="secondary">Secondary</option>
                    <option value="substitute">Substitute</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as TeacherAssignmentStatus)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Disabled / Inactive</option>
                    <option value="suspended">Suspended</option>
                    {editingAssignment && <option value="revoked">Revoked</option>}
                  </select>
                </div>
              </div>

              {!editingAssignment && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-slate-700">Unique Teacher Access Code *</label>
                    <button
                      type="button"
                      onClick={() => setFormAccessCode(generatePreviewCode(formSubjectId))}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Auto-Generate
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={formAccessCode}
                    onChange={(e) => setFormAccessCode(e.target.value.toUpperCase())}
                    placeholder="Minimum 6 characters"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 font-mono font-bold tracking-widest text-slate-900"
                  />
                  <p className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-emerald-600" />
                    <span>Saved strictly as a salted hash on the backend. Never exposed in frontend code or logs.</span>
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-500" />
                    Expiry Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={formExpiresAt}
                    onChange={(e) => setFormExpiresAt(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formSingleUse}
                      onChange={(e) => setFormSingleUse(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="font-semibold text-slate-700">Single-use code (binds to first teacher)</span>
                  </label>
                </div>
              </div>

              {/* Permissions Grid */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block font-bold text-slate-700">Teacher Permissions</label>
                <div className="grid grid-cols-2 gap-2">
                  {PERMISSION_LABELS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={formPermissions[key]}
                        onChange={(e) =>
                          setFormPermissions((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="font-semibold text-slate-800">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Admin Notes (Optional)</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Optional internal note"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <Button type="button" variant="ghost" size="sm" onClick={() => setIsFormOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={saving}>
                  {saving ? 'Saving...' : editingAssignment ? 'Save Changes' : 'Save Assignment'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit Logs Modal */}
      {auditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-black text-slate-900">Activity & Audit History</h3>
                <p className="text-xs text-slate-500">{auditTargetName} — Private admin-only log (codes never logged)</p>
              </div>
              <button
                type="button"
                onClick={() => setAuditOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 pr-1 flex-1">
              {auditLoading ? (
                <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading audit logs...
                </div>
              ) : auditLogs.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">No activity recorded yet.</p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900 uppercase text-[10px] tracking-wider">
                        {log.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-700">{log.details}</p>
                    <p className="text-[10px] text-slate-400">
                      Actor: {log.actorName} ({log.actorRole})
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
