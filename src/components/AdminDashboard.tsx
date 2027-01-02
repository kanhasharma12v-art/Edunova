import React, { useState, useEffect } from 'react';
import { EngagementAnalyticsPanel } from './EngagementAnalyticsPanel';
import { StudyOpsHub } from './StudyOpsHub';
import { InstituteAndPlannerHub } from './InstituteAndPlannerHub';
import {
  ShieldCheck,
  Users,
  HelpCircle,
  CheckCircle,
  Clock,
  Video,
  FileText,
  Trash2,
  ExternalLink,
  BookOpen,
  Sparkles,
  Layers,
  Database,
  KeyRound,
  Filter,
  Check,
  Eye,
  AlertTriangle,
  Pencil,
  Plus,
  X,
  Search,
  GraduationCap,
  Copy,
  UserCheck,
  Atom,
  Dna,
  TrendingUp,
  Palette,
  School,
  Target,
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  doc,
  deleteDoc,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  Doubt,
  Solution,
  Flashcard,
  Quiz,
  StudyMaterial,
  TopicItem,
  TabType,
  UserProfile,
} from '../types';
import { SUBJECTS } from '../lib/constants';
import { AdminTeacherAssignmentsPanel } from './AdminTeacherAssignmentsPanel';
import { AdminPlatformControlsPanel } from './AdminPlatformControlsPanel';
import { AdminStudentAccessPanel } from './AdminStudentAccessPanel';
import { AdminBackupVaultPanel } from './AdminBackupVaultPanel';
import { useAuth } from '../context/AuthContext';

export interface AccessCodeRecord {
  id: string;
  code: string;
  batchName: string;
  role: 'student' | 'teacher';
  status: 'active' | 'used' | 'revoked';
  createdAt: string;
  createdBy: string;
}

const INITIAL_DEMO_CODES: AccessCodeRecord[] = [];

async function createStudentAccessCode(batchName: string, createdBy: string, prefix = 'STU'): Promise<AccessCodeRecord> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 5; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const code = `${prefix}-${rand}`;
  const record: AccessCodeRecord = {
    id: `code-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    code,
    batchName,
    role: prefix === 'FAC' ? 'teacher' : 'student',
    status: 'active',
    createdAt: new Date().toISOString(),
    createdBy,
  };
  try {
    await setDoc(doc(db, 'accessCodes', record.id), record);
  } catch (err) {
    console.warn('Notice saving access code to db:', err);
  }
  return record;
}
import {
  Button,
  Card,
  Badge,
  PageTitle,
  SectionTitle,
  CardTitle,
  Body,
  Caption,
  MonoData,
  EmptyState,
} from '../design-system';

interface AdminDashboardProps {
  doubts: Doubt[];
  solutions: Solution[];
  flashcards: Flashcard[];
  quizzes: Quiz[];
  materials: StudyMaterial[];
  topics?: TopicItem[];
  liveClasses?: any[];
  subjectFolders?: any[];
  chapterFolders?: any[];
  onOpenDoubt: (doubt: Doubt) => void;
  onEditDoubtSubject?: (doubt: Doubt) => void;
  onNavigateTab: (tab: TabType) => void;
  onDeleteDoubt: (doubtId: string) => Promise<void>;
  onSwitchPersona: (role: 'student' | 'teacher' | 'admin') => void;
  onAddTopic?: (topic: Omit<TopicItem, 'id' | 'createdAt'>) => Promise<void> | void;
  onUpdateTopic?: (topicId: string, updates: Partial<TopicItem>) => Promise<void> | void;
  onDeleteTopic?: (topicId: string) => Promise<void> | void;
  onUpdateMaterial?: (materialId: string, updates: Partial<StudyMaterial>) => Promise<void> | void;
  onDeleteMaterial?: (materialId: string) => Promise<void> | void;
  onDeleteFlashcard?: (cardId: string) => Promise<void> | void;
  onDeleteQuiz?: (quizId: string) => Promise<void> | void;
  onPurgeAllData?: () => Promise<void> | void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  doubts,
  solutions,
  flashcards,
  quizzes,
  materials,
  topics = [],
  liveClasses = [],
  subjectFolders = [],
  chapterFolders = [],
  onOpenDoubt,
  onEditDoubtSubject,
  onNavigateTab,
  onDeleteDoubt,
  onSwitchPersona,
  onAddTopic,
  onUpdateTopic,
  onDeleteTopic,
  onUpdateMaterial,
  onDeleteMaterial,
  onDeleteFlashcard,
  onDeleteQuiz,
  onPurgeAllData,
}) => {
  const { setupAdminPassword, sessionToken } = useAuth();
  const [activeTab, setActiveTab] = useState<'platform' | 'students' | 'codes' | 'teachers' | 'backups' | 'overview' | 'doubts' | 'solutions' | 'subjects' | 'security'>('teachers');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'accepted' | 'solved'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Permanent Admin Access Code Rotation State (inside Admin Panel only)
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [savingAdminCode, setSavingAdminCode] = useState(false);
  const [adminCodeMsg, setAdminCodeMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Student Directory & Academic Data State
  const [studentsList, setStudentsList] = useState<UserProfile[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState<string>('all');
  const [studentStreamFilter, setStudentStreamFilter] = useState<string>('all');

  // Access Codes Management State
  const [accessCodesList, setAccessCodesList] = useState<AccessCodeRecord[]>(INITIAL_DEMO_CODES);
  const [isGenerateCodeOpen, setIsGenerateCodeOpen] = useState(false);
  const [newCodeBatch, setNewCodeBatch] = useState('Class 11 - Science (PCM)');
  const [newCodeRole, setNewCodeRole] = useState<'student' | 'teacher'>('student');
  const [generatingCode, setGeneratingCode] = useState(false);
  const [copiedCodeStr, setCopiedCodeStr] = useState<string | null>(null);

  // Listen to legacy Firestore users and accessCodes only when a Firebase Auth user is active
  useEffect(() => {
    if (!auth.currentUser) return;
    // 1. Students listener
    const usersUnsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const loaded: UserProfile[] = [];
        snap.forEach((docSnap) => {
          const u = docSnap.data() as UserProfile;
          if (u.role === 'student' || !u.role) {
            loaded.push(u);
          }
        });
        setStudentsList(loaded);
      },
      (err) => console.warn('Students directory realtime notice:', err)
    );

    // 2. Access codes listener
    const codesUnsub = onSnapshot(
      collection(db, 'accessCodes'),
      (snap) => {
        const loaded: AccessCodeRecord[] = [];
        snap.forEach((docSnap) => {
          loaded.push(docSnap.data() as AccessCodeRecord);
        });
        loaded.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        setAccessCodesList(loaded.length > 0 ? loaded : INITIAL_DEMO_CODES);
      },
      (err) => {
        console.warn('Access codes realtime notice:', err);
        setAccessCodesList(INITIAL_DEMO_CODES);
      }
    );

    return () => {
      usersUnsub();
      codesUnsub();
    };
  }, []);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeStr(code);
      setTimeout(() => setCopiedCodeStr(null), 2500);
    } catch {
      setCopiedCodeStr(code);
      setTimeout(() => setCopiedCodeStr(null), 2500);
    }
  };

  const handleGenerateSingleCode = async () => {
    try {
      setGeneratingCode(true);
      const prefix = newCodeRole === 'teacher' ? 'FAC' : 'STU';
      await createStudentAccessCode(newCodeBatch, 'priyankasharma1986d@gmail.com', prefix);
      setIsGenerateCodeOpen(false);
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleGenerateBatch5Codes = async () => {
    try {
      setGeneratingCode(true);
      const batches = [
        'Class 11 - Science (PCM)',
        'Class 11 - Science (PCB)',
        'Class 12 - Science (PCM)',
        'Class 12 - Science (PCB)',
        'Class 11 - Commerce',
      ];
      for (const b of batches) {
        await createStudentAccessCode(b, 'priyankasharma1986d@gmail.com', 'STU');
      }
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleRevokeCode = async (codeId: string) => {
    try {
      await updateDoc(doc(db, 'accessCodes', codeId), {
        status: 'revoked',
      });
    } catch (err) {
      console.warn('Error revoking code:', err);
    }
  };

  const handleDeleteCode = async (codeId: string) => {
    try {
      await deleteDoc(doc(db, 'accessCodes', codeId));
    } catch (err) {
      console.warn('Error deleting code:', err);
    }
  };

  // Curriculum & Uploads State
  const [curriculumSection, setCurriculumSection] = useState<'topics' | 'materials' | 'assessments'>('topics');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [searchFilter, setSearchFilter] = useState<string>('');

  // Topic Modal State
  const [isTopicModalOpen, setIsTopicModalOpen] = useState(false);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [topicFormSubject, setTopicFormSubject] = useState(SUBJECTS[0].name);
  const [topicFormChapter, setTopicFormChapter] = useState(SUBJECTS[0].chapters[0] || '');
  const [topicFormTitle, setTopicFormTitle] = useState('');
  const [topicFormDescription, setTopicFormDescription] = useState('');
  const [confirmDeleteTopicId, setConfirmDeleteTopicId] = useState<string | null>(null);

  // Material Modal State
  const [isMaterialModalOpen, setIsMaterialModalOpen] = useState(false);
  const [editingMaterialId, setEditingMaterialId] = useState<string | null>(null);
  const [materialFormTitle, setMaterialFormTitle] = useState('');
  const [materialFormSubject, setMaterialFormSubject] = useState(SUBJECTS[0].name);
  const [materialFormChapter, setMaterialFormChapter] = useState(SUBJECTS[0].chapters[0] || '');
  const [materialFormTopic, setMaterialFormTopic] = useState('');
  const [materialFormType, setMaterialFormType] = useState<'note' | 'pdf' | 'formula' | 'diagram' | '3d-model'>('note');
  const [materialFormContent, setMaterialFormContent] = useState('');
  const [confirmDeleteMaterialId, setConfirmDeleteMaterialId] = useState<string | null>(null);
  const [confirmDeleteAssessmentId, setConfirmDeleteAssessmentId] = useState<string | null>(null);

  // Database Purge / Clean Slate State
  const [isPurging, setIsPurging] = useState(false);
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
  const [purgeSuccess, setPurgeSuccess] = useState(false);

  const handleExecutePurge = async () => {
    if (!onPurgeAllData) return;
    setIsPurging(true);
    try {
      await onPurgeAllData();
      setShowPurgeConfirm(false);
      setPurgeSuccess(true);
      setTimeout(() => setPurgeSuccess(false), 4500);
    } catch (err) {
      console.error(err);
    } finally {
      setIsPurging(false);
    }
  };

  // Compute metrics
  const pendingCount = doubts.filter((d) => d.status === 'pending').length;
  const acceptedCount = doubts.filter((d) => d.status === 'accepted').length;
  const solvedCount = doubts.filter((d) => d.status === 'solved').length;
  const resolutionRate = doubts.length > 0 ? Math.round((solvedCount / doubts.length) * 100) : 100;
  const videoSolutionsCount = solutions.filter((s) => s.videoUrl).length;

  const filteredDoubts = doubts.filter((d) => {
    if (statusFilter === 'all') return true;
    return d.status === statusFilter;
  });

  const handleDelete = async (id: string) => {
    try {
      setDeletingId(id);
      await onDeleteDoubt(id);
      setDeleteConfirmId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 pb-6 lg:pb-8 animate-slide-up">
      {/* 1. Luminous Frosted Admin Header */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold text-[#5b18e8] dark:text-violet-300">
              Platform Administration
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              EduNova Command Center
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg">
              Manage teacher assignments, access codes, doubts, curriculum, and platform security.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Admin Verified</span>
          </div>
        </div>

        {/* Hairline-divided KPI Strip */}
        <div className="border-t border-slate-200/60 dark:border-indigo-300/12 grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200/60 dark:divide-indigo-300/12 tabular-nums">
          <div className="p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Doubts</div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">{doubts.length}</div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
              {solvedCount} solved · {resolutionRate}%
            </p>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Pending Queue</div>
            <div className="text-2xl font-extrabold text-amber-700 dark:text-amber-400 mt-0.5">{pendingCount}</div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{acceptedCount} in progress</p>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Video Solutions</div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">{videoSolutionsCount}</div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Recorded by faculty</p>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Study Assets</div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">{flashcards.length}</div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{quizzes.length} quizzes</p>
          </div>
        </div>
      </section>

      {/* 2. Clean Underline Navigation Tabs */}
      <nav className="flex items-center gap-5 border-b border-slate-200/70 dark:border-indigo-300/15 overflow-x-auto no-scrollbar px-1">
        {[
          { id: 'teachers' as const, label: 'Teacher Codes' },
          { id: 'students' as const, label: 'Student Codes' },
          { id: 'platform' as const, label: 'Doubt Subjects & Live' },
          { id: 'backups' as const, label: 'Backup & Recovery' },
          { id: 'overview' as const, label: 'Overview' },
          { id: 'doubts' as const, label: `Doubts (${doubts.length})` },
          { id: 'solutions' as const, label: `Solutions (${solutions.length})` },
          { id: 'subjects' as const, label: 'Curriculum' },
          { id: 'security' as const, label: 'Security & Admin Code' },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`pb-2.5 pt-1 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer tabular-nums ${
                active
                  ? 'border-violet-600 dark:border-violet-400 text-violet-700 dark:text-violet-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* 3b. Tab: Teacher Management & Subject-Wise Assignments */}
      {activeTab === 'teachers' && <AdminTeacherAssignmentsPanel />}

      {/* 3b2. Tab: Student Access Codes */}
      {activeTab === 'students' && <AdminStudentAccessPanel />}

      {/* 3c. Tab: Subjects CRUD, All Live Classes End/Delete & Reports 1-Tap Block */}
      {activeTab === 'platform' && <AdminPlatformControlsPanel />}

      {/* 3d. Tab: Full Backup Vault, Disappeared-Data Recovery & Per-Item Visibility */}
      {activeTab === 'backups' && (
        <AdminBackupVaultPanel
          extraLiveData={{
            liveClasses,
            subjectFolders,
            chapterFolders,
            topics,
            materials,
            quizzes,
            doubts,
            solutions,
            students: studentsList,
          }}
        />
      )}

      {/* 4. Tab: Overview & Quick Review */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          <EngagementAnalyticsPanel
            userId="admin"
            userName="Admin"
            role="admin"
            defaultSection="reports"
          />
          <StudyOpsHub
            userId="admin"
            role="admin"
            sessionToken={sessionToken}
          />
          <InstituteAndPlannerHub
            userId="admin"
            role="admin"
            sessionToken={sessionToken}
          />
          {/* Realtime Doubt Queue Alert */}
          {pendingCount > 0 && (
            <div className="glass-panel rounded-2xl p-4 border-amber-300/60 dark:border-amber-700/50">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center font-bold shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                      {pendingCount} doubts pending faculty assignment
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Students are waiting for explanations. You can monitor progress or answer directly.
                    </p>
                  </div>
                </div>
                <Button
                  variant="amber"
                  size="sm"
                  onClick={() => setActiveTab('doubts')}
                >
                  Inspect Queue
                </Button>
              </div>
            </div>
          )}

          {/* Quick Subject Breakdown */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <SectionTitle className="flex items-center gap-2 text-slate-900 dark:text-white">
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-sky-400" />
              <span>Subject Performance &amp; Inquiries</span>
            </SectionTitle>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SUBJECTS.map((sub) => {
                const subDoubts = doubts.filter((d) => d.subjectId === sub.id);
                const subSolved = subDoubts.filter((d) => d.status === 'solved').length;
                const subMaterials = materials.filter(
                  (m) =>
                    (m.subject || '').toLowerCase() === sub.name.toLowerCase() ||
                    (m.subject || '').toLowerCase() === sub.id.toLowerCase()
                );
                const pct = subDoubts.length > 0 ? Math.round((subSolved / subDoubts.length) * 100) : 100;

                return (
                  <div
                    key={sub.id}
                    className="p-3.5 rounded-2xl glass-subtle hover:border-blue-300/80 dark:hover:border-sky-500/40 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-white">{sub.name}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {subSolved}/{subDoubts.length} solved
                      </span>
                    </div>

                    <div className="w-full bg-violet-100 dark:bg-violet-950 rounded-full h-1.5 mb-2 overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#4b1fe0] to-[#8420ff] h-1.5 rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{subMaterials.length} materials published</span>
                      <span className="font-bold text-[#5b18e8] dark:text-violet-300">{pct}% clearance</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Recent Doubts Log */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <SectionTitle className="flex items-center gap-2 text-slate-900 dark:text-white">
                <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span>Recent Platform Doubts</span>
              </SectionTitle>
              <button
                onClick={() => setActiveTab('doubts')}
                className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer tabular-nums"
              >
                View all ({doubts.length})
              </button>
            </div>

            <div className="divide-y divide-slate-200/60 dark:divide-indigo-300/12">
              {doubts.slice(0, 4).map((doubt) => (
                <div key={doubt.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap mb-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span
                        className={`font-semibold capitalize ${
                          doubt.status === 'solved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : doubt.status === 'accepted'
                            ? 'text-blue-600 dark:text-sky-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {doubt.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{doubt.subjectName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {doubt.classLevels && doubt.classLevels.length > 0
                          ? doubt.classLevels.join(', ')
                          : doubt.classLevel || 'Unassigned'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{doubt.studentName}</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 truncate">{doubt.questionText}</p>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenDoubt(doubt)}
                    icon={<Eye className="w-4 h-4 text-slate-500" />}
                    title="View Doubt Details"
                  >
                    View
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. Tab: Doubt Moderation */}
      {activeTab === 'doubts' && (
        <div className="space-y-4">
          {/* Status Filter */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {(['all', 'pending', 'accepted', 'solved'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize whitespace-nowrap transition cursor-pointer ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {st} ({st === 'all' ? doubts.length : doubts.filter((d) => d.status === st).length})
                </button>
              ))}
            </div>
          </div>

          {/* Doubts List */}
          <div className="space-y-3">
            {filteredDoubts.length === 0 ? (
              <EmptyState
                icon={<HelpCircle className="w-8 h-8 text-slate-400" />}
                title="No doubts in this filter"
                description="Try selecting a different status filter above to inspect student questions."
              />
            ) : (
              filteredDoubts.map((doubt) => {
                const solution = solutions.find((s) => s.doubtId === doubt.id);

                return (
                  <Card
                    key={doubt.id}
                    className="p-4 sm:p-5 space-y-3 hover:border-slate-300"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            variant={
                              doubt.status === 'solved'
                                ? 'emerald'
                                : doubt.status === 'accepted'
                                ? 'indigo'
                                : 'amber'
                            }
                          >
                            {doubt.status}
                          </Badge>
                          <span className="text-xs font-bold text-slate-900">{doubt.subjectName}</span>
                          <span className="text-xs text-slate-400">/</span>
                          <span className="text-xs text-slate-600">{doubt.chapterTitle}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200">
                            {doubt.classLevels && doubt.classLevels.length > 0
                              ? doubt.classLevels.join(', ')
                              : doubt.classLevel || 'Unassigned'}
                          </span>
                        </div>
                        <h4 className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                          {doubt.questionText}
                        </h4>
                      </div>

                      <div className="flex items-center flex-wrap justify-end gap-1.5 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Pencil className="w-3.5 h-3.5" />}
                          onClick={() => (onEditDoubtSubject ? onEditDoubtSubject(doubt) : onOpenDoubt(doubt))}
                          title="Edit Doubt Subject and Target Classes"
                        >
                          Edit Subject
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Eye className="w-3.5 h-3.5" />}
                          onClick={() => onOpenDoubt(doubt)}
                        >
                          View
                        </Button>

                        {deleteConfirmId === doubt.id ? (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={deletingId === doubt.id}
                              isLoading={deletingId === doubt.id}
                              onClick={() => handleDelete(doubt.id)}
                            >
                              Confirm
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeleteConfirmId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            icon={<Trash2 className="w-4 h-4" />}
                            onClick={() => setDeleteConfirmId(doubt.id)}
                            title="Delete / Moderate Doubt"
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Metadata footer */}
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Student: <strong className="text-slate-600">{doubt.studentName}</strong></span>
                      <span>
                        {doubt.status === 'solved' && solution ? (
                          <span className="text-emerald-600 font-medium">
                            Solved by {solution.teacherName} {solution.videoUrl ? '📹 (With Video)' : ''}
                          </span>
                        ) : doubt.status === 'accepted' ? (
                          <span className="text-indigo-600 font-medium">Under review by {doubt.teacherName}</span>
                        ) : (
                          <span className="text-amber-600 font-medium">Pending teacher</span>
                        )}
                      </span>
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 6. Tab: Teacher Solutions Moderation */}
      {activeTab === 'solutions' && (
        <div className="space-y-4">
          <Card className="bg-indigo-50/80 border-indigo-200/80 p-4 text-xs text-indigo-900">
            <strong>Faculty Solutions Review:</strong> All video explanations and written steps published by teachers
            are stored in Firestore and Google Cloud Storage. You can review them below to ensure curricular quality.
          </Card>

          <div className="space-y-4">
            {solutions.map((sol) => {
              const matchedDoubt = doubts.find((d) => d.id === sol.doubtId);

              return (
                <Card key={sol.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-slate-900">{sol.teacherName}</span>
                      <p className="text-[11px] text-slate-500">
                        For Doubt: {matchedDoubt?.chapterTitle || sol.doubtId}
                      </p>
                    </div>
                    {sol.videoUrl && (
                      <Badge variant="violet" className="flex items-center gap-1">
                        <Video className="w-3 h-3" />
                        Video Attached
                      </Badge>
                    )}
                  </div>

                  {/* Video Player if present */}
                  {sol.videoUrl && (
                    <div className="rounded-2xl overflow-hidden bg-black/90 aspect-video max-w-md mx-auto shadow-md">
                      <video
                        src={sol.videoUrl}
                        controls
                        playsInline
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )}

                  {/* Written Explanation preview */}
                  <div className="bg-slate-50 rounded-2xl p-4 text-xs text-slate-700 whitespace-pre-wrap font-sans max-h-36 overflow-y-auto border border-slate-200/80">
                    {sol.text}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-100">
                    <span>Published: {new Date(sol.createdAt).toLocaleDateString()}</span>
                    {matchedDoubt && (
                      <button
                        onClick={() => onOpenDoubt(matchedDoubt)}
                        className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                      >
                        Inspect Full Doubt →
                      </button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* 7. Tab: Curriculum, Topics & Uploaded Materials Manager */}
      {activeTab === 'subjects' && (
        <div className="space-y-5">
          {/* Sub-navigation for Curriculum section */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#110e2b] p-4 rounded-2xl border border-slate-200 dark:border-violet-400/15">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
              <button
                onClick={() => setCurriculumSection('topics')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  curriculumSection === 'topics'
                    ? 'btn-edunova text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-white/6 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Topics & Chapters ({topics.length})</span>
              </button>
              <button
                onClick={() => setCurriculumSection('materials')}
                className={`px-3.5 py-2 rounded-2xl font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  curriculumSection === 'materials'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Uploaded Materials ({materials.length})</span>
              </button>
              <button
                onClick={() => setCurriculumSection('assessments')}
                className={`px-3.5 py-2 rounded-2xl font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  curriculumSection === 'assessments'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Quizzes & Flashcards ({quizzes.length + flashcards.length})</span>
              </button>
            </div>

            {curriculumSection === 'topics' && onAddTopic && (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  setEditingTopicId(null);
                  setTopicFormSubject(SUBJECTS[0].name);
                  setTopicFormChapter(SUBJECTS[0].chapters[0]);
                  setTopicFormTitle('');
                  setTopicFormDescription('');
                  setIsTopicModalOpen(true);
                }}
              >
                Add New Topic
              </Button>
            )}
          </div>

          {/* Subject Filter Bar */}
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
            <button
              onClick={() => setSubjectFilter('all')}
              className={`px-3 py-1.5 rounded-xl font-bold text-xs whitespace-nowrap transition cursor-pointer ${
                subjectFilter === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              All Subjects
            </button>
            {SUBJECTS.map((sub) => (
              <button
                key={sub.id}
                onClick={() => setSubjectFilter(sub.name)}
                className={`px-3 py-1.5 rounded-xl font-bold text-xs whitespace-nowrap transition cursor-pointer ${
                  subjectFilter === sub.name
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {sub.name}
              </button>
            ))}
          </div>

          {/* SUB-SECTION 1: TOPICS MANAGEMENT (Add, Change, Delete Topics) */}
          {curriculumSection === 'topics' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <SectionTitle>Syllabus Topics Governance</SectionTitle>
                  <p className="text-xs text-slate-500">
                    Edit or remove unnecessary topics, update titles or chapters to correct mistakes.
                  </p>
                </div>
              </div>

              {topics.filter(
                (t) => subjectFilter === 'all' || (t.subjectName || '').toLowerCase() === subjectFilter.toLowerCase()
              ).length === 0 ? (
                <Card className="p-8 text-center text-slate-500 space-y-2">
                  <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-bold text-slate-800">No topics found for this subject</p>
                  <p className="text-xs text-slate-400">Click &ldquo;Add New Topic&rdquo; to add a topic to the curriculum.</p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {topics
                    .filter(
                      (t) => subjectFilter === 'all' || (t.subjectName || '').toLowerCase() === subjectFilter.toLowerCase()
                    )
                    .map((topic) => (
                      <Card key={topic.id} className="p-4 space-y-3 border-slate-200 hover:border-indigo-300 transition">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 mb-1">
                              <Badge variant="indigo">{topic.subjectName}</Badge>
                              <span className="text-[11px] text-slate-500 font-semibold truncate max-w-[150px]">
                                {topic.chapterTitle}
                              </span>
                            </div>
                            <h3 className="text-sm font-bold text-slate-900">{topic.title}</h3>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => {
                                setEditingTopicId(topic.id);
                                setTopicFormSubject(topic.subjectName);
                                setTopicFormChapter(topic.chapterTitle);
                                setTopicFormTitle(topic.title);
                                setTopicFormDescription(topic.description || '');
                                setIsTopicModalOpen(true);
                              }}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                              title="Edit / Correct Topic"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setConfirmDeleteTopicId(topic.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Delete Topic"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {topic.description && (
                          <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-2 rounded-xl border border-slate-100">
                            {topic.description}
                          </p>
                        )}

                        {confirmDeleteTopicId === topic.id && (
                          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-in fade-in">
                            <span className="text-xs font-semibold text-rose-900">
                              Delete this topic from curriculum?
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                onClick={() => setConfirmDeleteTopicId(null)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-slate-700 hover:bg-rose-100 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={async () => {
                                  if (onDeleteTopic) await onDeleteTopic(topic.id);
                                  setConfirmDeleteTopicId(null);
                                }}
                                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        )}
                      </Card>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-SECTION 2: UPLOADED MATERIALS & RESOURCES (Edit & Delete after uploading) */}
          {curriculumSection === 'materials' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <SectionTitle>Uploaded Study Notes & Materials Manager</SectionTitle>
                  <p className="text-xs text-slate-500">
                    Edit materials to fix mistakes in formulas/notes, or delete outdated resources.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigateTab('learn')}
                >
                  Open Materials View →
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {materials
                  .filter(
                    (m) => subjectFilter === 'all' || (m.subject || '').toLowerCase() === subjectFilter.toLowerCase()
                  )
                  .map((mat) => (
                    <Card key={mat.id} className="p-4 space-y-2.5 border-slate-200 hover:border-indigo-300 transition">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 mb-1">
                            <Badge variant="indigo">{mat.type}</Badge>
                            <span className="text-[11px] font-semibold text-slate-500">
                              {mat.subject} · {mat.chapter}
                            </span>
                          </div>
                          <CardTitle className="text-slate-900 text-sm leading-snug">{mat.title}</CardTitle>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              setEditingMaterialId(mat.id);
                              setMaterialFormTitle(mat.title);
                              setMaterialFormSubject(mat.subject);
                              setMaterialFormChapter(mat.chapter);
                              setMaterialFormTopic(mat.topic || '');
                              setMaterialFormType(mat.type);
                              setMaterialFormContent(mat.content);
                              setIsMaterialModalOpen(true);
                            }}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                            title="Edit / Correct Material"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setConfirmDeleteMaterialId(mat.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            title="Delete Material"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-3 bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-sans">
                        {mat.summary || mat.content}
                      </p>

                      <div className="pt-2 text-[11px] text-slate-400 border-t border-slate-100 flex items-center justify-between">
                        <span>Topic: <strong>{mat.topic}</strong></span>
                        <span className="text-indigo-600 font-semibold">{mat.tags?.join(', ') || 'Curriculum'}</span>
                      </div>

                      {confirmDeleteMaterialId === mat.id && (
                        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-in fade-in">
                          <span className="text-xs font-semibold text-rose-900">
                            Delete this uploaded material permanently?
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => setConfirmDeleteMaterialId(null)}
                              className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-slate-700 hover:bg-rose-100 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={async () => {
                                if (onDeleteMaterial) await onDeleteMaterial(mat.id);
                                setConfirmDeleteMaterialId(null);
                              }}
                              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </Card>
                  ))}
              </div>
            </div>
          )}

          {/* SUB-SECTION 3: ASSESSMENTS (Quizzes & Flashcards) */}
          {curriculumSection === 'assessments' && (
            <div className="space-y-4">
              <SectionTitle>Flashcards & Quizzes Management</SectionTitle>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Flashcards List */}
                <Card className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">Active Flashcards ({flashcards.length})</span>
                    <Badge variant="indigo">Flashcards</Badge>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {flashcards.map((fc) => (
                      <div key={fc.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900">{fc.question}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">{fc.answer}</p>
                        </div>
                        {onDeleteFlashcard && (
                          <button
                            onClick={() => onDeleteFlashcard(fc.id)}
                            className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                            title="Delete flashcard"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>

                {/* Quizzes List */}
                <Card className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">Active Quizzes ({quizzes.length})</span>
                    <Badge variant="emerald">MCQ Tests</Badge>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {quizzes.map((qz) => (
                      <div key={qz.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900">{qz.title}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{qz.questions.length} questions · {qz.subject}</p>
                        </div>
                        {onDeleteQuiz && (
                          <button
                            onClick={() => onDeleteQuiz(qz.id)}
                            className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                            title="Delete quiz"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOPIC ADD / EDIT MODAL */}
      {isTopicModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white dark:bg-[#110e2b] rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 dark:border-violet-400/20 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingTopicId ? 'Edit Curriculum Topic' : 'Add New Curriculum Topic'}
              </h3>
              <button
                onClick={() => setIsTopicModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!topicFormTitle.trim()) return;

                if (editingTopicId && onUpdateTopic) {
                  await onUpdateTopic(editingTopicId, {
                    title: topicFormTitle.trim(),
                    subjectName: topicFormSubject,
                    chapterTitle: topicFormChapter,
                    description: topicFormDescription.trim(),
                  });
                } else if (onAddTopic) {
                  await onAddTopic({
                    subjectId: topicFormSubject.toLowerCase().replace(/\s+/g, '-'),
                    subjectName: topicFormSubject,
                    chapterTitle: topicFormChapter,
                    title: topicFormTitle.trim(),
                    description: topicFormDescription.trim(),
                  });
                }
                setIsTopicModalOpen(false);
              }}
              className="space-y-3.5 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Subject</label>
                  <select
                    value={topicFormSubject}
                    onChange={(e) => {
                      setTopicFormSubject(e.target.value);
                      const sub = SUBJECTS.find((s) => s.name === e.target.value);
                      if (sub && sub.chapters.length > 0) {
                        setTopicFormChapter(sub.chapters[0]);
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-900"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Chapter</label>
                  {(SUBJECTS.find((s) => s.name === topicFormSubject)?.chapters || []).length > 0 ? (
                    <select
                      value={topicFormChapter}
                      onChange={(e) => setTopicFormChapter(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-900 truncate"
                    >
                      <option value="">Select chapter...</option>
                      {(SUBJECTS.find((s) => s.name === topicFormSubject)?.chapters || []).map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      placeholder="Enter chapter name..."
                      value={topicFormChapter}
                      onChange={(e) => setTopicFormChapter(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-900"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Topic Name / Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Topic Name or Key Concept"
                  value={topicFormTitle}
                  onChange={(e) => setTopicFormTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Topic Summary & Key Concepts</label>
                <textarea
                  rows={3}
                  placeholder="Brief description of formulas, core mechanisms, or key takeaways..."
                  value={topicFormDescription}
                  onChange={(e) => setTopicFormDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setIsTopicModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  {editingTopicId ? 'Save Changes' : 'Create Topic'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MATERIAL EDIT MODAL (So mistakes after uploading can be corrected) */}
      {isMaterialModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white dark:bg-[#110e2b] rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-violet-400/20 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Uploaded Material</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Correct any errors in title, chapter, topic, formulas, or text.</p>
              </div>
              <button
                onClick={() => setIsMaterialModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!materialFormTitle.trim() || !editingMaterialId || !onUpdateMaterial) return;

                await onUpdateMaterial(editingMaterialId, {
                  title: materialFormTitle.trim(),
                  subject: materialFormSubject,
                  chapter: materialFormChapter,
                  topic: materialFormTopic.trim() || 'General',
                  type: materialFormType,
                  content: materialFormContent.trim(),
                  summary: materialFormContent.trim().slice(0, 120) + '...',
                });
                setIsMaterialModalOpen(false);
              }}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className="font-bold text-slate-700 block mb-1">Material Title</label>
                <input
                  type="text"
                  required
                  value={materialFormTitle}
                  onChange={(e) => setMaterialFormTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Subject</label>
                  <select
                    value={materialFormSubject}
                    onChange={(e) => {
                      setMaterialFormSubject(e.target.value);
                      const sub = SUBJECTS.find((s) => s.name === e.target.value);
                      if (sub && sub.chapters.length > 0) {
                        setMaterialFormChapter(sub.chapters[0]);
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-semibold text-slate-900"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Chapter</label>
                  {(SUBJECTS.find((s) => s.name === materialFormSubject)?.chapters || []).length > 0 ? (
                    <select
                      value={materialFormChapter}
                      onChange={(e) => setMaterialFormChapter(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-semibold text-slate-900 truncate"
                    >
                      <option value="">Select chapter...</option>
                      {(SUBJECTS.find((s) => s.name === materialFormSubject)?.chapters || []).map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      placeholder="Chapter name..."
                      value={materialFormChapter}
                      onChange={(e) => setMaterialFormChapter(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-semibold text-slate-900"
                    />
                  )}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Resource Type</label>
                  <select
                    value={materialFormType}
                    onChange={(e) => setMaterialFormType(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 font-semibold text-slate-900"
                  >
                    <option value="note">Study Note</option>
                    <option value="formula">Formula Sheet</option>
                    <option value="3d-model">3D Interactive Model</option>
                    <option value="diagram">Diagram / Chart</option>
                    <option value="pdf">PDF Document</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Specific Topic</label>
                <input
                  type="text"
                  value={materialFormTopic}
                  onChange={(e) => setMaterialFormTopic(e.target.value)}
                  placeholder="e.g. Kirchhoff's Voltage Law"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Study Material Content (Markdown supported)</label>
                <textarea
                  rows={7}
                  required
                  value={materialFormContent}
                  onChange={(e) => setMaterialFormContent(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-mono text-slate-900 text-xs resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setIsMaterialModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  Save Corrected Material
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}


      {/* 8. Tab: Security & Access Codes */}
      {activeTab === 'security' && (
        <div className="space-y-4">
          <Card className="space-y-4">
            <SectionTitle className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-600" />
              <span>Role Verification Security Architecture</span>
            </SectionTitle>

            <Body>
              Privileged access codes are <strong>never</strong> bundled as plain-text constants in client-side JavaScript.
              Instead, verification is executed securely through the server-side endpoint{' '}
              <code className="bg-slate-100 px-1 py-0.5 rounded text-indigo-600 font-mono">/api/auth/verify-role-code</code>.
            </Body>

            <div className="space-y-3 pt-2">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-xs text-slate-900 dark:text-white">Faculty Login Policy</span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Shared faculty codes are disabled. Teachers can only sign in using unique admin-issued assignment codes verified via salted hashes.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="emerald">Enforced</Badge>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-xs text-slate-900 dark:text-white">Permanent Fixed Admin Access Code</span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Saved permanently on the server. Only an authenticated Admin can change it here.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-3 py-1 rounded-lg tracking-widest">
                      ••••••••
                    </span>
                    <Badge variant="emerald">Protected</Badge>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setAdminCodeMsg(null);
                    const nextCode = newAdminCode.trim();
                    const confCode = confirmAdminCode.trim();
                    if (nextCode.length < 8) {
                      setAdminCodeMsg({ type: 'err', text: 'Admin code must be at least 8 characters long.' });
                      return;
                    }
                    if (nextCode !== confCode) {
                      setAdminCodeMsg({ type: 'err', text: 'Both code fields must match.' });
                      return;
                    }
                    setSavingAdminCode(true);
                    try {
                      const res = await setupAdminPassword(nextCode, confCode);
                      if (res.success) {
                        setNewAdminCode('');
                        setConfirmAdminCode('');
                        setAdminCodeMsg({
                          type: 'ok',
                          text: res.message || 'Admin fixed code updated and saved permanently.',
                        });
                      } else {
                        setAdminCodeMsg({ type: 'err', text: res.error || 'Could not update admin code.' });
                      }
                    } finally {
                      setSavingAdminCode(false);
                    }
                  }}
                  className="grid sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700"
                >
                  <input
                    type="password"
                    value={newAdminCode}
                    onChange={(e) => setNewAdminCode(e.target.value)}
                    placeholder="New fixed admin code"
                    autoComplete="new-password"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <input
                    type="password"
                    value={confirmAdminCode}
                    onChange={(e) => setConfirmAdminCode(e.target.value)}
                    placeholder="Confirm new code"
                    autoComplete="new-password"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={savingAdminCode || !newAdminCode.trim() || !confirmAdminCode.trim()}
                    className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingAdminCode ? 'Saving...' : 'Save Fixed Admin Code'}
                  </button>
                </form>

                {adminCodeMsg && (
                  <p
                    className={`text-xs font-semibold ${
                      adminCodeMsg.type === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    {adminCodeMsg.text}
                  </p>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <p>
                <strong className="text-slate-700 dark:text-slate-200">Unified Continue Entry:</strong> Students, Teachers, and Admin all paste their assigned code on the single blank entry screen. The server strictly verifies each code and routes to the exact permitted dashboard only.
              </p>
            </div>
          </Card>

          {/* Database Clean Slate / Reset All Uploaded Data */}
          <Card className="space-y-4 border-rose-200 bg-rose-50/30">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <SectionTitle className="flex items-center gap-2 text-rose-950">
                  <Database className="w-4 h-4 text-rose-600" />
                  <span>Database Lifecycle & Clean Slate</span>
                </SectionTitle>
                <p className="text-xs text-slate-600 mt-1">
                  Permanently purge all legacy seed data or uploaded items across questions, solutions, materials, topics, quizzes, and flashcards so the platform starts completely empty for a new user.
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowPurgeConfirm(true)}
                className="bg-rose-600 hover:bg-rose-700 text-white border-rose-600 whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                <span>Reset / Clean Database</span>
              </Button>
            </div>

            {purgeSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>All uploaded data has been wiped from backend Firestore. The app is in a completely fresh state.</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
              <div className="bg-white/80 p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">Stored Doubts</span>
                <span className="text-base font-extrabold text-slate-900">{doubts.length}</span>
              </div>
              <div className="bg-white/80 p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">Stored Solutions</span>
                <span className="text-base font-extrabold text-slate-900">{solutions.length}</span>
              </div>
              <div className="bg-white/80 p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">Study Materials</span>
                <span className="text-base font-extrabold text-slate-900">{materials.length}</span>
              </div>
              <div className="bg-white/80 p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">Curriculum Topics</span>
                <span className="text-base font-extrabold text-slate-900">{topics.length}</span>
              </div>
            </div>

            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80 text-[11px] text-amber-900">
              <p className="font-semibold mb-0.5">Persistence & Permission Rules Active:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
                <li>Whenever students or teachers upload items, they are saved directly in Firestore backend and stay visible until deleted.</li>
                <li>Students can only delete their own questions. When deleted by a student, the doubt is removed from their personal study feed while securely preserved in the Teacher and Admin portals.</li>
                <li>Students cannot delete teacher replies, verified solutions, or curriculum topics.</li>
              </ul>
            </div>
          </Card>
        </div>
      )}

      {/* Purge Confirmation Modal */}
      {showPurgeConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-[#110e2b] rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-violet-400/20 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Clean Slate: Purge All Data?</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                This will delete all documents from backend Firestore collections (doubts, solutions, study materials, curriculum topics, quizzes, and flashcards). Newly uploaded items after this will start cleanly from zero and persist as you create them.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowPurgeConfirm(false)}
                disabled={isPurging}
              >
                Cancel
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExecutePurge}
                disabled={isPurging}
                className="bg-rose-600 hover:bg-rose-700 text-white border-rose-600 cursor-pointer"
              >
                {isPurging ? 'Purging Firestore...' : 'Yes, Wipe All Data'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
