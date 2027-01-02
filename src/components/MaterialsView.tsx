import React, { useState, useEffect, useMemo } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import {
  BookOpen,
  Folder,
  FolderPlus,
  FileText,
  Bookmark,
  BookmarkCheck,
  Search,
  Plus,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ExternalLink,
  X,
  Loader2,
  Pencil,
  Trash2,
  AlertTriangle,
  Upload,
  Download,
  ClipboardList,
  Clock,
  Video,
  CheckCircle2,
  ImagePlus,
  Play,
  Layers,
  GraduationCap,
} from 'lucide-react';
import {
  SubjectFolder,
  ChapterFolder,
  StudyMaterial,
  MaterialCategory,
  Quiz,
  QuizAttempt,
  MistakeItem,
  LiveClass,
} from '../types';
import { humanizeAIText } from '../lib/humanizeText';
import { convertImageFileToWebP } from '../lib/imageOptimizer';
import type { TestCompletionResult } from './TestRunnerPage';
const CellViewer3D = React.lazy(() =>
  import('./CellViewer3D').then((m) => ({ default: m.CellViewer3D }))
);
const PdfViewerPage = React.lazy(() =>
  import('./PdfViewerPage').then((m) => ({ default: m.PdfViewerPage }))
);
const CreateCustomTestModal = React.lazy(() =>
  import('./CreateCustomTestModal').then((m) => ({ default: m.CreateCustomTestModal }))
);
const TestRunnerPage = React.lazy(() =>
  import('./TestRunnerPage').then((m) => ({ default: m.TestRunnerPage }))
);
const ReplayClassPage = React.lazy(() =>
  import('./ReplayClassPage').then((m) => ({ default: m.ReplayClassPage }))
);
import {
  LectureCard,
  QuizResultModal,
  groupLecturesByDate,
  matchAssignedQuiz,
  matchLectureMaterials,
} from './LectureCard';
import {
  fetchAllWatchProgress,
  type QuizDraftRecord,
  type WatchProgressRecord,
} from '../lib/replayClient';
import { getTestAccessStatus } from '../lib/testAvailability';
import { recordEngagementEvent } from '../lib/engagementClient';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { matchesStudentClass } from '../lib/constants';

const CLASS_LEVEL_OPTIONS = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];

type ChapterTab = 'lectures' | 'notes' | 'dpp' | 'dpp_solution' | 'tests';

const CHAPTER_TABS: Array<{ id: ChapterTab; label: string }> = [
  { id: 'lectures', label: 'Lectures' },
  { id: 'notes', label: 'Notes' },
  { id: 'dpp', label: 'DPP / Quiz' },
  { id: 'dpp_solution', label: 'DPP Solution' },
  { id: 'tests', label: 'Tests' },
];

const FOLDER_GRADIENTS = [
  'from-blue-600 to-indigo-700',
  'from-emerald-600 to-teal-700',
  'from-sky-600 to-blue-700',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-violet-600 to-purple-700',
];

function getGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FOLDER_GRADIENTS[Math.abs(hash) % FOLDER_GRADIENTS.length];
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeKey(value?: string): string {
  return String(value || '').trim().toLowerCase();
}

function isClassVisible(classLevels: string[] | undefined, filterClass: string, strict = false): boolean {
  if (filterClass === 'ALL') return true;
  if (!strict && (!classLevels || classLevels.length === 0)) return true;
  return matchesStudentClass(classLevels, filterClass, { allowUnscoped: !strict });
}

function formatClassSummary(classLevels?: string[]): string {
  if (!classLevels || classLevels.length === 0 || classLevels.includes('All Classes')) {
    return 'All Classes';
  }
  return classLevels.join(', ');
}

function matchesSubject(matSubject: string, folder: SubjectFolder): boolean {
  const a = normalizeKey(matSubject);
  const b = normalizeKey(folder.name);
  return a === b || (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)));
}

function matchesChapter(
  itemChapter: string | undefined,
  folder: ChapterFolder
): boolean {
  if (!itemChapter) return false;
  const a = normalizeKey(itemChapter);
  const b = normalizeKey(folder.name);
  return a === b || (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a)));
}

interface MaterialsViewProps {
  materials: StudyMaterial[];
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
  liveClasses?: LiveClass[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (id: string) => void;
  onToggleBookmark?: (material: StudyMaterial) => void;
  isBookmarked?: (id: string) => boolean;
  onAddMaterial?: (mat: Omit<StudyMaterial, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateMaterial?: (materialId: string, updates: Partial<StudyMaterial>) => Promise<void> | void;
  onDeleteMaterial?: (materialId: string) => Promise<void> | void;
  onAddSubjectFolder?: (folder: Omit<SubjectFolder, 'id' | 'createdAt'>) => Promise<SubjectFolder | void>;
  onUpdateSubjectFolder?: (folderId: string, updates: Partial<SubjectFolder>) => Promise<void> | void;
  onDeleteSubjectFolder?: (folderId: string) => Promise<void> | void;
  onAddChapterFolder?: (folder: Omit<ChapterFolder, 'id' | 'createdAt'>) => Promise<ChapterFolder | void>;
  onUpdateChapterFolder?: (folderId: string, updates: Partial<ChapterFolder>) => Promise<void> | void;
  onDeleteChapterFolder?: (folderId: string) => Promise<void> | void;
  quizzes?: Quiz[];
  quizAttempts?: QuizAttempt[];
  quizDrafts?: Record<string, QuizDraftRecord>;
  onSaveQuiz?: (quiz: Omit<Quiz, 'id' | 'createdAt'>) => Promise<Quiz>;
  onSaveAttempt?: (attempt: Omit<QuizAttempt, 'id' | 'completedAt'>) => Promise<void>;
  onSaveQuizDraft?: (quizId: string, answers: number[], currentIndex: number) => void;
  onRecordMistake?: (mistake: Omit<MistakeItem, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteQuiz?: (quizId: string) => Promise<void> | void;
  onFullScreenChange?: (active: boolean) => void;
  initialMaterialId?: string | null;
  onClearInitialMaterial?: () => void;
}

export const MaterialsView: React.FC<MaterialsViewProps> = ({
  materials,
  subjectFolders = [],
  chapterFolders = [],
  liveClasses = [],
  onToggleBookmark,
  isBookmarked,
  onAddMaterial,
  onUpdateMaterial,
  onDeleteMaterial,
  onAddSubjectFolder,
  onUpdateSubjectFolder,
  onDeleteSubjectFolder,
  onAddChapterFolder,
  onUpdateChapterFolder,
  onDeleteChapterFolder,
  quizzes = [],
  quizAttempts = [],
  quizDrafts = {},
  onSaveQuiz,
  onSaveAttempt,
  onSaveQuizDraft,
  onRecordMistake,
  onDeleteQuiz,
  onFullScreenChange,
  initialMaterialId,
  onClearInitialMaterial,
}) => {
  const { role, userProfile, currentUser, sessionToken, activeAssignment } = useAuth();
  const isAdmin = role === 'admin';
  const isTeacher = role === 'teacher' || isAdmin;
  const teacherLockedAssignment = role === 'teacher' ? activeAssignment : null;
  const currentUid = currentUser?.uid || userProfile?.id || '';
  const studentGrade = userProfile?.grade || 'Class 11';

  // Navigation state: Level 1 (Subject Folders) -> Level 2 (Chapter Folders) -> Level 3 (Full-screen Chapter Workspace)
  const [selectedSubjectFolderId, setSelectedSubjectFolderId] = useState<string | null>(null);
  const [selectedChapterFolderId, setSelectedChapterFolderId] = useState<string | null>(null);
  const [activeChapterTab, setActiveChapterTab] = useState<ChapterTab>('lectures');

  // Filtering & search
  const [classFilter, setClassFilter] = useState<string>(isTeacher ? 'ALL' : studentGrade);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 350);

  // Full-screen overlay viewers
  const [viewingPdf, setViewingPdf] = useState<StudyMaterial | null>(null);
  const [viewingLegacyMaterial, setViewingLegacyMaterial] = useState<StudyMaterial | null>(null);
  const [runningQuiz, setRunningQuiz] = useState<Quiz | null>(null);
  const [resultQuiz, setResultQuiz] = useState<Quiz | null>(null);
  const [selectedReplayClass, setSelectedReplayClass] = useState<LiveClass | null>(null);
  const [watchProgressMap, setWatchProgressMap] = useState<Record<string, WatchProgressRecord>>({});

  // Load persistent per-student Watch Progress across reloads & devices
  useEffect(() => {
    if (!currentUid) return;
    let active = true;
    void fetchAllWatchProgress(currentUid, {
      userId: currentUid,
      userName: userProfile?.displayName || currentUser?.displayName || undefined,
      userRole: role || 'student',
      sessionToken,
    }).then((map) => {
      if (active) setWatchProgressMap(map);
    });
    return () => {
      active = false;
    };
  }, [currentUid, userProfile?.displayName, currentUser?.displayName, role, sessionToken]);

  const handleWatchProgressUpdated = (record: WatchProgressRecord) => {
    if (!record?.classId) return;
    setWatchProgressMap((prev) => ({
      ...prev,
      [record.classId]: record,
    }));
  };

  // Sync student grade default once loaded
  useEffect(() => {
    if (!isTeacher && userProfile?.grade) {
      setClassFilter(userProfile.grade);
    }
  }, [isTeacher, userProfile?.grade]);

  // Report full-screen mode to App.tsx so Navbar & BottomNav hide cleanly
  const isFullScreenActive =
    Boolean(selectedChapterFolderId) ||
    Boolean(viewingPdf) ||
    Boolean(viewingLegacyMaterial) ||
    Boolean(runningQuiz) ||
    Boolean(selectedReplayClass);

  useEffect(() => {
    onFullScreenChange?.(isFullScreenActive);
    return () => {
      onFullScreenChange?.(false);
    };
  }, [isFullScreenActive, onFullScreenChange]);

  // Strict class & subject scoping:
  // - Admin sees all folders
  // - Teachers see ONLY their assigned subject AND classLevel (e.g., Class 11 Maths != Class 12 Maths != Class 11 Physics)
  // - Students see folders assigned to their own class
  const effectiveClassFilter = teacherLockedAssignment?.classLevel
    ? teacherLockedAssignment.classLevel
    : isTeacher
      ? classFilter
      : studentGrade;

  // Only show explicit Subject Folders created by Teachers or Admins (never auto-generate from AI quizzes/flashcards)
  const mergedSubjectFolders = useMemo<SubjectFolder[]>(() => {
    const scoped = isAdmin
      ? subjectFolders
      : teacherLockedAssignment
        ? subjectFolders.filter((f) => {
            const nameNorm = (f.name || '').trim().toLowerCase();
            const subNorm = (teacherLockedAssignment.subjectName || teacherLockedAssignment.subjectId || '').trim().toLowerCase();
            const subIdNorm = (teacherLockedAssignment.subjectId || '').trim().toLowerCase();
            const matchesSubject =
              nameNorm === subNorm ||
              nameNorm === subIdNorm ||
              nameNorm.includes(subNorm) ||
              (subIdNorm === 'mathematics' && (nameNorm.includes('math')));
            const matchesClass =
              !Array.isArray(f.classLevels) ||
              f.classLevels.length === 0 ||
              isClassVisible(f.classLevels, teacherLockedAssignment.classLevel, false);
            return matchesSubject && matchesClass;
          })
        : subjectFolders.filter((f) => isClassVisible(f.classLevels, studentGrade, true));
    return [...scoped].sort(
      (a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name)
    );
  }, [subjectFolders, isAdmin, teacherLockedAssignment, studentGrade]);

  const selectedSubjectFolder = useMemo(
    () => mergedSubjectFolders.find((f) => f.id === selectedSubjectFolderId) || null,
    [mergedSubjectFolders, selectedSubjectFolderId]
  );

  // Only show explicit Chapter Folders created by Teachers or Admins (never auto-generate from AI quizzes/flashcards)
  const mergedChapterFolders = useMemo<ChapterFolder[]>(() => {
    if (!selectedSubjectFolder) return [];
    return chapterFolders
      .filter((c) => c.subjectFolderId === selectedSubjectFolder.id)
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name));
  }, [selectedSubjectFolder, chapterFolders]);

  const selectedChapterFolder = useMemo(
    () => mergedChapterFolders.find((c) => c.id === selectedChapterFolderId) || null,
    [mergedChapterFolders, selectedChapterFolderId]
  );

  // Reset selected folder if student changes class and it is no longer allowed
  useEffect(() => {
    if (selectedSubjectFolderId && !selectedSubjectFolder) {
      setSelectedSubjectFolderId(null);
      setSelectedChapterFolderId(null);
    }
  }, [selectedSubjectFolderId, selectedSubjectFolder]);

  // Unassigned uploaded materials (no matching explicit Subject Folder) — kept visible without creating fake folders
  const unassignedMaterials = useMemo<StudyMaterial[]>(() => {
    const validSubjectIds = new Set(mergedSubjectFolders.map((f) => f.id));
    const q = normalizeKey(debouncedSearch);
    return materials.filter((m) => {
      if (m.subjectFolderId && validSubjectIds.has(m.subjectFolderId)) return false;
      if (!m.subjectFolderId && mergedSubjectFolders.some((f) => matchesSubject(m.subject, f))) return false;
      if (!isClassVisible(m.classLevels, effectiveClassFilter, !isTeacher)) return false;
      if (!q) return true;
      return (
        normalizeKey(m.title).includes(q) ||
        normalizeKey(m.subject).includes(q) ||
        normalizeKey(m.chapter).includes(q) ||
        normalizeKey(m.fileName).includes(q)
      );
    });
  }, [materials, mergedSubjectFolders, effectiveClassFilter, isTeacher, debouncedSearch]);

  // Unassigned saved quizzes/tests (no matching explicit Subject Folder) — never silently hide them!
  const unassignedQuizzes = useMemo<Quiz[]>(() => {
    const validSubjectIds = new Set(mergedSubjectFolders.map((f) => f.id));
    const q = normalizeKey(debouncedSearch);
    return quizzes.filter((quiz) => {
      if (quiz.source === 'ai') return false;
      if (quiz.subjectFolderId && validSubjectIds.has(quiz.subjectFolderId)) return false;
      if (!quiz.subjectFolderId && mergedSubjectFolders.some((f) => matchesSubject(quiz.subject, f))) return false;
      if (!isClassVisible(quiz.classLevel ? [quiz.classLevel] : [], effectiveClassFilter, !isTeacher)) return false;
      if (!q) return true;
      return (
        normalizeKey(quiz.title).includes(q) ||
        normalizeKey(quiz.subject).includes(q) ||
        normalizeKey(quiz.chapter).includes(q)
      );
    });
  }, [quizzes, mergedSubjectFolders, effectiveClassFilter, isTeacher, debouncedSearch]);

  // Materials inside the selected Subject Folder that don't match an explicit Chapter Folder
  const unassignedChapterMaterials = useMemo<StudyMaterial[]>(() => {
    if (!selectedSubjectFolder) return [];
    const validChapIds = new Set(mergedChapterFolders.map((c) => c.id));
    const q = normalizeKey(debouncedSearch);
    return materials.filter((m) => {
      const subjOk =
        m.subjectFolderId === selectedSubjectFolder.id ||
        (!m.subjectFolderId && matchesSubject(m.subject, selectedSubjectFolder));
      if (!subjOk) return false;
      if (m.chapterFolderId && validChapIds.has(m.chapterFolderId)) return false;
      if (!m.chapterFolderId && mergedChapterFolders.some((c) => matchesChapter(m.chapter || '', c))) {
        return false;
      }
      if (!q) return true;
      return (
        normalizeKey(m.title).includes(q) ||
        normalizeKey(m.chapter).includes(q) ||
        normalizeKey(m.fileName).includes(q)
      );
    });
  }, [materials, selectedSubjectFolder, mergedChapterFolders, debouncedSearch]);

  // Handle deep-link from GlobalSearchModal or Profile bookmarks
  useEffect(() => {
    if (!initialMaterialId) return;
    const mat = materials.find((m) => m.id === initialMaterialId);
    if (mat) {
      if (mat.type === 'pdf' || mat.fileUrl) {
        setViewingPdf(mat);
      } else {
        setViewingLegacyMaterial(mat);
      }
    }
    onClearInitialMaterial?.();
  }, [initialMaterialId, materials, onClearInitialMaterial]);

  // Helper: items belonging to a specific chapter
  const getChapterItems = (folder: SubjectFolder, chapter: ChapterFolder) => {
    const chMaterials = materials.filter((m) => {
      if (m.chapterFolderId) return m.chapterFolderId === chapter.id;
      const subjOk =
        m.subjectFolderId === folder.id || (!m.subjectFolderId && matchesSubject(m.subject, folder));
      return subjOk && matchesChapter(m.chapter || 'General', chapter);
    });

    const chQuizzes = quizzes.filter((q) => {
      if (q.source === 'ai') return false;
      if (q.chapterFolderId) return q.chapterFolderId === chapter.id;
      const subjOk =
        q.subjectFolderId === folder.id || (!q.subjectFolderId && matchesSubject(q.subject, folder));
      return subjOk && matchesChapter(q.chapter || 'General', chapter);
    });

    const chLectures = liveClasses.filter((lc) => {
      const isRecordedOrEnded =
        lc.status === 'ENDED' ||
        lc.status === 'AVAILABLE' ||
        lc.status === 'PROCESSING' ||
        Boolean(lc.recordingUrl);
      if (!isRecordedOrEnded) return false;
      if (lc.chapterFolderId) return lc.chapterFolderId === chapter.id;
      const subjOk =
        lc.subjectFolderId === folder.id || (!lc.subjectFolderId && matchesSubject(lc.subjectName, folder));
      return subjOk && matchesChapter(lc.chapterTitle || '', chapter);
    });

    return { chMaterials, chQuizzes, chLectures };
  };

  // Filtered subject folders for Level 1
  const visibleSubjectFolders = useMemo(() => {
    const q = normalizeKey(debouncedSearch);
    return mergedSubjectFolders.filter((f) => {
      if (!isClassVisible(f.classLevels, effectiveClassFilter, !isTeacher)) return false;
      if (!q) return true;
      return (
        normalizeKey(f.name).includes(q) ||
        normalizeKey(f.description).includes(q) ||
        chapterFolders.some(
          (c) => c.subjectFolderId === f.id && normalizeKey(c.name).includes(q)
        )
      );
    });
  }, [mergedSubjectFolders, effectiveClassFilter, isTeacher, debouncedSearch, chapterFolders]);

  // Filtered chapter folders for Level 2
  const visibleChapterFolders = useMemo(() => {
    const q = normalizeKey(debouncedSearch);
    if (!q) return mergedChapterFolders;
    return mergedChapterFolders.filter(
      (c) => normalizeKey(c.name).includes(q) || normalizeKey(c.description).includes(q)
    );
  }, [mergedChapterFolders, debouncedSearch]);

  // Chapter workspace derived lists for Level 3
  const chapterData = useMemo(() => {
    if (!selectedSubjectFolder || !selectedChapterFolder) {
      return {
        lectureEntries: [] as StudyMaterial[],
        lectureClasses: [] as LiveClass[],
        noteItems: [] as StudyMaterial[],
        dppItems: [] as StudyMaterial[],
        dppQuizzes: [] as Quiz[],
        dppSolutionItems: [] as StudyMaterial[],
        testQuizzes: [] as Quiz[],
        testMaterials: [] as StudyMaterial[],
      };
    }
    const { chMaterials, chQuizzes, chLectures } = getChapterItems(
      selectedSubjectFolder,
      selectedChapterFolder
    );
    return {
      lectureEntries: chMaterials.filter((m) => m.category === 'lecture'),
      lectureClasses: chLectures.sort(
        (a, b) => new Date(b.scheduledStartAt || b.createdAt).getTime() - new Date(a.scheduledStartAt || a.createdAt).getTime()
      ),
      noteItems: chMaterials.filter((m) => !m.category || m.category === 'note'),
      dppItems: chMaterials.filter((m) => m.category === 'dpp'),
      dppQuizzes: chQuizzes.filter((q) => q.category === 'dpp'),
      dppSolutionItems: chMaterials.filter((m) => m.category === 'dpp_solution'),
      testQuizzes: chQuizzes.filter((q) => q.category !== 'dpp'),
      testMaterials: chMaterials.filter((m) => m.category === 'test'),
    };
  }, [selectedSubjectFolder, selectedChapterFolder, materials, quizzes, liveClasses]);

  // ================= Modals State =================
  // Subject Folder Modal
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubjectFolder, setEditingSubjectFolder] = useState<SubjectFolder | null>(null);
  const [subjName, setSubjName] = useState('');
  const [subjDesc, setSubjDesc] = useState('');
  const [subjClasses, setSubjClasses] = useState<string[]>(['Class 11']);
  const [subjImageUrl, setSubjImageUrl] = useState('');
  const [subjUploadingImg, setSubjUploadingImg] = useState(false);
  const [subjSaving, setSubjSaving] = useState(false);
  const [subjError, setSubjError] = useState<string | null>(null);

  // Chapter Folder Modal
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [editingChapterFolder, setEditingChapterFolder] = useState<ChapterFolder | null>(null);
  const [chapName, setChapName] = useState('');
  const [chapDesc, setChapDesc] = useState('');
  const [chapImageUrl, setChapImageUrl] = useState('');
  const [chapUploadingImg, setChapUploadingImg] = useState(false);
  const [chapSaving, setChapSaving] = useState(false);
  const [chapError, setChapError] = useState<string | null>(null);

  // PDF / Resource Upload Modal (PDF-only for notes, dpp, dpp_solution; video link or PDF for lecture)
  const [uploadModalCategory, setUploadModalCategory] = useState<MaterialCategory | null>(null);
  const [editingMaterial, setEditingMaterial] = useState<StudyMaterial | null>(null);
  const [resTitle, setResTitle] = useState('');
  const [resTopic, setResTopic] = useState('');
  const [resVideoUrl, setResVideoUrl] = useState('');
  const [resPdfUrl, setResPdfUrl] = useState('');
  const [resPdfName, setResPdfName] = useState('');
  const [resPdfSize, setResPdfSize] = useState<number>(0);
  const [resUploadingPdf, setResUploadingPdf] = useState(false);
  const [resPdfProgress, setResPdfProgress] = useState<number>(0);
  const [resSaving, setResSaving] = useState(false);
  const [resError, setResError] = useState<string | null>(null);

  // Custom Test Modal (reused for both Tests and DPP Quizzes!)
  const [customTestCategory, setCustomTestCategory] = useState<'test' | 'dpp' | null>(null);

  // Inline Delete Confirmations (no window.confirm!)
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'subject' | 'chapter' | 'material' | 'quiz';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Toast feedback
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((prev) => (prev?.text === text ? null : prev)), 3200);
  };

  // ================= Upload Helpers =================
  const uploadCoverImage = async (
    file: File,
    setUrl: (url: string) => void,
    setBusy: (b: boolean) => void,
    setErr: (e: string | null) => void
  ) => {
    if (!file.type.startsWith('image/')) {
      setErr('Please choose an image file (JPG, PNG, or WebP).');
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const optimized = await convertImageFileToWebP(file, { quality: 0.82, maxDimension: 1200 });
      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: optimized.dataUrl,
          fileName: file.name.replace(/\.[^.]+$/, '.webp'),
          mimeType: 'image/webp',
          folder: 'images',
          convertWebP: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.url) {
        setUrl(data.url);
      } else {
        // Fallback to optimized WebP data URL so cover still works smoothly
        setUrl(optimized.dataUrl);
      }
    } catch (err: any) {
      setErr(err?.message || 'Could not process cover photo.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPdfFile = async (file: File) => {
    const MAX_PDF_BYTES = 100 * 1024 * 1024;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setResError('Only PDF files (.pdf) are allowed here.');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setResError('PDF file must be 100 MB or smaller.');
      return;
    }
    setResError(null);
    setResPdfProgress(0);
    setResUploadingPdf(true);
    try {
      const token =
        sessionToken ||
        (() => {
          try {
            return localStorage.getItem('edunova_session_token') || '';
          } catch {
            return '';
          }
        })();

      const data = await new Promise<{ url?: string; error?: string }>((resolve, reject) => {
        const subjParam = teacherLockedAssignment?.subjectName || selectedSubjectFolder?.name || '';
        const classParam = teacherLockedAssignment?.classLevel || (selectedSubjectFolder?.classLevels?.[0]) || '';
        const queryParams = [
          `folder=materials`,
          `fileName=${encodeURIComponent(file.name)}`,
          subjParam ? `subjectName=${encodeURIComponent(subjParam)}` : '',
          classParam ? `classLevel=${encodeURIComponent(classParam)}` : '',
        ].filter(Boolean).join('&');
        const url = `/api/upload/media-binary?${queryParams}`;
        const xhr = new XMLHttpRequest();
        xhr.open('POST', url, true);
        xhr.setRequestHeader('Content-Type', 'application/pdf');
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            setResPdfProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}');
            if (xhr.status >= 200 && xhr.status < 300 && parsed?.url) {
              setResPdfProgress(100);
              resolve(parsed);
            } else {
              reject(new Error(parsed?.error || 'PDF upload failed. Please try again.'));
            }
          } catch {
            reject(new Error(`PDF upload failed (status ${xhr.status}).`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading PDF. Please check your connection.'));
        xhr.send(file);
      });

      if (!data?.url) {
        throw new Error(data?.error || 'PDF upload failed. Please try again.');
      }
      setResPdfUrl(data.url);
      setResPdfName(file.name);
      setResPdfSize(file.size);
      if (!resTitle.trim()) {
        setResTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
      }
    } catch (err: any) {
      setResError(err?.message || 'Could not upload PDF file.');
    } finally {
      setResUploadingPdf(false);
    }
  };

  // ================= Modal Openers & Savers =================
  const openNewSubjectModal = () => {
    setEditingSubjectFolder(null);
    setSubjName(teacherLockedAssignment?.subjectName || '');
    setSubjDesc('');
    setSubjClasses(
      teacherLockedAssignment?.classLevel
        ? [teacherLockedAssignment.classLevel]
        : classFilter === 'ALL'
        ? ['Class 11', 'Class 12']
        : [classFilter]
    );
    setSubjImageUrl('');
    setSubjError(null);
    setSubjectModalOpen(true);
  };

  const openEditSubjectModal = (folder: SubjectFolder) => {
    setEditingSubjectFolder(folder);
    setSubjName(folder.name);
    setSubjDesc(folder.description || '');
    setSubjClasses(folder.classLevels?.length ? folder.classLevels : ['All Classes']);
    setSubjImageUrl(folder.imageUrl || '');
    setSubjError(null);
    setSubjectModalOpen(true);
  };

  const handleSaveSubjectFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjName.trim()) {
      setSubjError('Please enter a subject name.');
      return;
    }
    if (subjClasses.length === 0) {
      setSubjError('Select at least one target class.');
      return;
    }
    setSubjError(null);
    setSubjSaving(true);
    try {
      const payload = {
        name: subjName.trim(),
        classLevels: subjClasses,
        description: subjDesc.trim() || undefined,
        imageUrl: subjImageUrl.trim() || undefined,
      };
      if (editingSubjectFolder && !editingSubjectFolder.id.startsWith('virtual-subj-') && onUpdateSubjectFolder) {
        await onUpdateSubjectFolder(editingSubjectFolder.id, payload);
        showToast('Subject folder updated.');
      } else if (onAddSubjectFolder) {
        await onAddSubjectFolder({
          ...payload,
          order: subjectFolders.length + 1,
          createdBy: userProfile?.displayName || 'Faculty',
        });
        showToast('Subject folder created.');
      }
      setSubjectModalOpen(false);
    } catch (err: any) {
      setSubjError(err?.message || 'Could not save subject folder.');
    } finally {
      setSubjSaving(false);
    }
  };

  const toggleClassChoice = (cls: string) => {
    if (cls === 'All Classes') {
      setSubjClasses(['All Classes']);
      return;
    }
    setSubjClasses((prev) => {
      const withoutAll = prev.filter((c) => c !== 'All Classes');
      return withoutAll.includes(cls)
        ? withoutAll.filter((c) => c !== cls)
        : [...withoutAll, cls];
    });
  };

  const openNewChapterModal = () => {
    setEditingChapterFolder(null);
    setChapName('');
    setChapDesc('');
    setChapImageUrl('');
    setChapError(null);
    setChapterModalOpen(true);
  };

  const openEditChapterModal = (chapter: ChapterFolder) => {
    setEditingChapterFolder(chapter);
    setChapName(chapter.name);
    setChapDesc(chapter.description || '');
    setChapImageUrl(chapter.imageUrl || '');
    setChapError(null);
    setChapterModalOpen(true);
  };

  const handleSaveChapterFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubjectFolder) return;
    if (!chapName.trim()) {
      setChapError('Please enter a chapter name.');
      return;
    }
    setChapError(null);
    setChapSaving(true);
    try {
      let targetSubjectFolderId = selectedSubjectFolder.id;
      // Materialize virtual subject folder if teacher adds a chapter inside it
      if (targetSubjectFolderId.startsWith('virtual-subj-') && onAddSubjectFolder) {
        const created = await onAddSubjectFolder({
          name: selectedSubjectFolder.name,
          classLevels: selectedSubjectFolder.classLevels || ['All Classes'],
          description: selectedSubjectFolder.description,
          createdBy: userProfile?.displayName || 'Faculty',
        });
        if (created?.id) {
          targetSubjectFolderId = created.id;
          setSelectedSubjectFolderId(created.id);
        }
      }
      const payload = {
        subjectFolderId: targetSubjectFolderId,
        subjectName: selectedSubjectFolder.name,
        name: chapName.trim(),
        description: chapDesc.trim() || undefined,
        imageUrl: chapImageUrl.trim() || undefined,
      };
      if (editingChapterFolder && !editingChapterFolder.id.startsWith('virtual-chap-') && onUpdateChapterFolder) {
        await onUpdateChapterFolder(editingChapterFolder.id, payload);
        showToast('Chapter folder updated.');
      } else if (onAddChapterFolder) {
        await onAddChapterFolder({
          ...payload,
          order: mergedChapterFolders.length + 1,
          createdBy: userProfile?.displayName || 'Faculty',
        });
        showToast('Chapter folder created.');
      }
      setChapterModalOpen(false);
    } catch (err: any) {
      setChapError(err?.message || 'Could not save chapter folder.');
    } finally {
      setChapSaving(false);
    }
  };

  const openUploadModal = (category: MaterialCategory) => {
    setEditingMaterial(null);
    setUploadModalCategory(category);
    setResTitle('');
    setResTopic('');
    setResVideoUrl('');
    setResPdfUrl('');
    setResPdfName('');
    setResPdfSize(0);
    setResError(null);
  };

  const openEditMaterialModal = (mat: StudyMaterial) => {
    setEditingMaterial(mat);
    setUploadModalCategory(mat.category || 'note');
    setResTitle(mat.title);
    setResTopic(mat.topic || '');
    setResVideoUrl(mat.videoUrl || '');
    setResPdfUrl(mat.fileUrl || '');
    setResPdfName(mat.fileName || '');
    setResPdfSize(mat.fileSizeBytes || 0);
    setResError(null);
  };

  const handleSaveResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadModalCategory) return;
    if (!editingMaterial && (!selectedSubjectFolder || !selectedChapterFolder)) return;
    if (!resTitle.trim()) {
      setResError('Please enter a title.');
      return;
    }

    const isLecture = uploadModalCategory === 'lecture';
    const isSolution = uploadModalCategory === 'dpp_solution';
    if (!isLecture && !isSolution && !resPdfUrl) {
      setResError('Please upload a PDF file.');
      return;
    }
    if ((isLecture || isSolution) && !resPdfUrl && !resVideoUrl.trim()) {
      setResError(
        isLecture
          ? 'Please add a lecture video link or upload a PDF slide deck.'
          : 'Please upload a solution PDF or paste a video solution link.'
      );
      return;
    }

    setResError(null);
    setResSaving(true);
    try {
      const targetSubjectName = selectedSubjectFolder?.name || editingMaterial?.subject || 'General';
      const targetChapterName = selectedChapterFolder?.name || editingMaterial?.chapter || 'General';
      const payload: Omit<StudyMaterial, 'id' | 'createdAt'> = {
        title: resTitle.trim(),
        subject: targetSubjectName,
        chapter: targetChapterName,
        topic: resTopic.trim() || targetChapterName,
        subjectFolderId: selectedSubjectFolder?.id || editingMaterial?.subjectFolderId,
        chapterFolderId: selectedChapterFolder?.id || editingMaterial?.chapterFolderId,
        category: uploadModalCategory,
        classLevels: selectedSubjectFolder?.classLevels || editingMaterial?.classLevels || ['All Classes'],
        type: resPdfUrl ? 'pdf' : 'note',
        content: resVideoUrl.trim() ? `Video link: ${resVideoUrl.trim()}` : '',
        fileUrl: resPdfUrl || undefined,
        fileName: resPdfName || undefined,
        fileSizeBytes: resPdfSize || undefined,
        videoUrl: resVideoUrl.trim() || undefined,
      };
      if (editingMaterial && onUpdateMaterial) {
        await onUpdateMaterial(editingMaterial.id, payload);
        showToast('Updated successfully.');
      } else if (onAddMaterial) {
        await onAddMaterial(payload);
        // Switch immediately to the matching tab so the uploaded PDF/resource is visible right away
        if (uploadModalCategory === 'note') setActiveChapterTab('notes');
        else if (uploadModalCategory === 'dpp') setActiveChapterTab('dpp');
        else if (uploadModalCategory === 'dpp_solution') setActiveChapterTab('dpp_solution');
        else if (uploadModalCategory === 'lecture') setActiveChapterTab('lectures');
        else if (uploadModalCategory === 'test') setActiveChapterTab('tests');
        showToast(
          uploadModalCategory === 'note'
            ? 'PDF notes uploaded.'
            : uploadModalCategory === 'dpp'
            ? 'DPP PDF uploaded.'
            : uploadModalCategory === 'dpp_solution'
            ? 'DPP solution uploaded.'
            : 'Lecture added.'
        );
      }
      setUploadModalCategory(null);
      setEditingMaterial(null);
    } catch (err: any) {
      setResError(err?.message || 'Could not save resource.');
    } finally {
      setResSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      if (confirmDelete.kind === 'subject' && onDeleteSubjectFolder) {
        await onDeleteSubjectFolder(confirmDelete.id);
        if (selectedSubjectFolderId === confirmDelete.id) {
          setSelectedSubjectFolderId(null);
          setSelectedChapterFolderId(null);
        }
        showToast('Subject folder deleted.');
      } else if (confirmDelete.kind === 'chapter' && onDeleteChapterFolder) {
        await onDeleteChapterFolder(confirmDelete.id);
        if (selectedChapterFolderId === confirmDelete.id) {
          setSelectedChapterFolderId(null);
        }
        showToast('Chapter folder deleted.');
      } else if (confirmDelete.kind === 'material' && onDeleteMaterial) {
        await onDeleteMaterial(confirmDelete.id);
        showToast('Item deleted.');
      } else if (confirmDelete.kind === 'quiz' && onDeleteQuiz) {
        await onDeleteQuiz(confirmDelete.id);
        showToast('Test deleted.');
      }
      setConfirmDelete(null);
    } catch (err: any) {
      showToast(err?.message || 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleTestComplete = async (result: TestCompletionResult) => {
    if (!runningQuiz) return;
    if (onSaveAttempt) {
      await onSaveAttempt({
        quizId: runningQuiz.id,
        quizTitle: runningQuiz.title,
        userId: userProfile?.id || 'anonymous',
        score: result.score,
        total: result.total,
        answers: result.answers,
      });
    }
    if (onRecordMistake) {
      for (const wrong of result.mistakes) {
        await onRecordMistake({
          quizId: runningQuiz.id,
          subject: runningQuiz.subject,
          chapter: runningQuiz.chapter,
          topic: runningQuiz.chapter,
          question: wrong.question,
          studentAnswer: wrong.selectedAnswer,
          correctAnswer: wrong.correctAnswer,
          explanation: wrong.explanation,
        });
      }
    }
    if (currentUid) {
      const pct = result.total > 0 ? Math.round((result.score / result.total) * 100) : 0;
      void recordEngagementEvent({
        userId: currentUid,
        userName: userProfile?.displayName || currentUser?.displayName || 'Student',
        type: 'test_complete',
        label: `Completed ${runningQuiz.title} (${pct}%)`,
        xpDelta: 50 + Math.round(pct / 5),
        minutesDelta: Math.max(2, runningQuiz.durationMinutes || 10),
        refId: `${runningQuiz.id}:${Date.now()}`,
      });
    }
  };

  // ================= Full-Screen Overlays =================
  if (viewingPdf && viewingPdf.fileUrl) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 bg-slate-950 flex items-center justify-center text-white text-xs font-semibold">Loading PDF viewer...</div>}>
        <PdfViewerPage
          url={viewingPdf.fileUrl}
          title={viewingPdf.title}
          subtitle={`${viewingPdf.subject} · ${viewingPdf.chapter}`}
          fileName={viewingPdf.fileName}
          onClose={() => setViewingPdf(null)}
        />
      </React.Suspense>
    );
  }

  if (runningQuiz) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 bg-white dark:bg-slate-950 flex items-center justify-center text-xs font-semibold text-slate-500">Loading test...</div>}>
        <TestRunnerPage
          quiz={runningQuiz}
          initialAnswers={quizDrafts[runningQuiz.id]?.answers}
          initialIndex={quizDrafts[runningQuiz.id]?.currentIndex}
          onDraftChange={
            onSaveQuizDraft
              ? (answers, idx) => onSaveQuizDraft(runningQuiz.id, answers, idx)
              : undefined
          }
          onClose={() => setRunningQuiz(null)}
          onComplete={handleTestComplete}
          userId={currentUid || undefined}
          userName={userProfile?.displayName || currentUser?.displayName || 'Student'}
        />
      </React.Suspense>
    );
  }

  if (selectedReplayClass) {
    const matchedQuiz = matchAssignedQuiz(selectedReplayClass, quizzes);
    return (
      <React.Suspense fallback={<div className="fixed inset-0 bg-slate-950 flex items-center justify-center text-white text-xs font-semibold">Loading lecture replay...</div>}>
        <ReplayClassPage
          liveClass={selectedReplayClass}
          relatedMaterials={matchLectureMaterials(selectedReplayClass, materials)}
          assignedQuiz={matchedQuiz}
          quizAttempts={matchedQuiz ? quizAttempts.filter((a) => a.quizId === matchedQuiz.id) : []}
          quizDraft={matchedQuiz ? quizDrafts[matchedQuiz.id] || null : null}
          onStartQuiz={(quiz) => setRunningQuiz(quiz)}
          onViewQuizResult={(quiz) => setResultQuiz(quiz)}
          onOpenMaterial={(mat) => {
            if (mat.fileUrl) setViewingPdf(mat);
            else setViewingLegacyMaterial(mat);
          }}
          onWatchProgressUpdated={handleWatchProgressUpdated}
          onClose={() => setSelectedReplayClass(null)}
        />
      </React.Suspense>
    );
  }

  if (viewingLegacyMaterial) {
    return (
      <div className="fixed inset-0 z-[92] bg-slate-50 dark:bg-slate-950 flex flex-col">
        <header className="h-14 sm:h-16 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setViewingLegacyMaterial(null)}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {viewingLegacyMaterial.title}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {viewingLegacyMaterial.subject} · {viewingLegacyMaterial.chapter}
              </p>
            </div>
          </div>
          {onToggleBookmark && (
            <button
              type="button"
              onClick={() => onToggleBookmark(viewingLegacyMaterial)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {isBookmarked?.(viewingLegacyMaterial.id) ? (
                <BookmarkCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              ) : (
                <Bookmark className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">Save</span>
            </button>
          )}
        </header>
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-5">
            {viewingLegacyMaterial.type === '3d-model' ? (
              <React.Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Loading 3D viewer...</div>}>
                <CellViewer3D />
              </React.Suspense>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
                <div className="prose prose-slate dark:prose-invert max-w-none whitespace-pre-wrap text-sm sm:text-[15px] leading-relaxed">
                  {humanizeAIText(viewingLegacyMaterial.content || viewingLegacyMaterial.summary || 'No content available.')}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Helper to render a PDF/Link material row inside Chapter Workspace
  const renderMaterialCard = (mat: StudyMaterial) => {
    const isPdf = Boolean(mat.fileUrl) || mat.type === 'pdf';
    const hasVideo = Boolean(mat.videoUrl);
    const saved = isBookmarked?.(mat.id);
    return (
      <div
        key={mat.id}
        className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-blue-300 dark:hover:border-blue-700/70 transition-colors"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              hasVideo && !isPdf
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
            }`}
          >
            {hasVideo && !isPdf ? (
              <Play className="w-5 h-5" />
            ) : (
              <FileText className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white truncate">
              {mat.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
              <span>{mat.topic || mat.chapter}</span>
              {mat.fileSizeBytes ? (
                <>
                  <span>·</span>
                  <span className="tabular-nums">{formatBytes(mat.fileSizeBytes)}</span>
                </>
              ) : null}
              <span>·</span>
              <span>{isPdf ? 'PDF' : hasVideo ? 'Video' : 'Note'}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {isPdf && mat.fileUrl && (
            <button
              type="button"
              onClick={() => setViewingPdf(mat)}
              className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Open PDF</span>
            </button>
          )}
          {!isPdf && !hasVideo && (
            <button
              type="button"
              onClick={() => setViewingLegacyMaterial(mat)}
              className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Open</span>
            </button>
          )}
          {hasVideo && mat.videoUrl && (
            <a
              href={getSafeHref(mat.videoUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Watch</span>
            </a>
          )}
          {isPdf && mat.fileUrl && (
            <a
              href={getSafeHref(mat.fileUrl)}
              download={mat.fileName || `${mat.title}.pdf`}
              className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center shrink-0"
              title="Download PDF"
            >
              <Download className="w-4 h-4" />
            </a>
          )}
          {onToggleBookmark && (
            <button
              type="button"
              onClick={() => onToggleBookmark(mat)}
              className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer shrink-0"
              title={saved ? 'Saved' : 'Save'}
            >
              {saved ? (
                <BookmarkCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              ) : (
                <Bookmark className="w-4 h-4" />
              )}
            </button>
          )}
          {isTeacher && onUpdateMaterial && (
            <button
              type="button"
              onClick={() => openEditMaterialModal(mat)}
              className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer shrink-0"
              title="Edit"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {isTeacher && onDeleteMaterial && (
            <button
              type="button"
              onClick={() =>
                setConfirmDelete({ kind: 'material', id: mat.id, label: mat.title })
              }
              className="h-9 w-9 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center cursor-pointer shrink-0"
              title="Delete"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  // Helper to render a Quiz / Test card
  const renderQuizCard = (quiz: Quiz) => {
    const access = getTestAccessStatus(quiz, quizAttempts, currentUid || userProfile?.id, Date.now(), isTeacher);
    return (
      <div
        key={quiz.id}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-indigo-300 dark:hover:border-indigo-700/70 transition-colors"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white truncate">
              {quiz.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="tabular-nums">{quiz.questions?.length || 0} questions</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3 h-3" />
                {quiz.durationMinutes || 15} min
              </span>
              <span>·</span>
              <span>{quiz.source === 'teacher' ? 'Faculty' : 'Practice'}</span>
              {(quiz.availableFrom || quiz.availableUntil || quiz.maxAttempts) && (
                <span
                  className={`ml-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    access.status === 'open'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : access.status === 'upcoming'
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                  }`}
                >
                  {access.badgeLabel}
                </span>
              )}
            </p>
            {(quiz.availableFrom || quiz.availableUntil || quiz.maxAttempts) && (
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{access.detail}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!access.allowed}
            onClick={() => {
              if (!access.allowed) {
                showToast(access.detail, 'error');
                return;
              }
              setRunningQuiz(quiz);
            }}
            className={`h-9 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              access.allowed
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
            }`}
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {access.allowed
                ? 'Start'
                : access.status === 'upcoming'
                  ? 'Upcoming'
                  : access.status === 'expired'
                    ? 'Closed'
                    : 'Limit Reached'}
            </span>
          </button>
          {isTeacher && onDeleteQuiz && (
            <button
              type="button"
              onClick={() => setConfirmDelete({ kind: 'quiz', id: quiz.id, label: quiz.title })}
              className="h-9 w-9 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center cursor-pointer shrink-0"
              title="Delete Test"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  // ================= Level 3: Full-Screen Chapter Workspace =================
  if (selectedSubjectFolder && selectedChapterFolder) {
    const tabCount = (id: ChapterTab): number => {
      switch (id) {
        case 'lectures':
          return chapterData.lectureClasses.length + chapterData.lectureEntries.length;
        case 'notes':
          return chapterData.noteItems.length;
        case 'dpp':
          return chapterData.dppItems.length + chapterData.dppQuizzes.length;
        case 'dpp_solution':
          return chapterData.dppSolutionItems.length;
        case 'tests':
          return chapterData.testQuizzes.length + chapterData.testMaterials.length;
      }
    };

    return (
      <div className="min-h-dvh w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        {/* Sticky Top Full-Screen Header */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedChapterFolderId(null)}
                className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {selectedChapterFolder.name}
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {selectedSubjectFolder.name} · {formatClassSummary(selectedSubjectFolder.classLevels)}
                </p>
              </div>
            </div>

            {isTeacher && (
              <div className="flex items-center gap-2 shrink-0">
                {activeChapterTab === 'lectures' && onAddMaterial && (
                  <button
                    type="button"
                    onClick={() => openUploadModal('lecture')}
                    className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="hidden sm:inline">Add Lecture</span>
                    <span className="sm:hidden">Add</span>
                  </button>
                )}
                {activeChapterTab === 'notes' && onAddMaterial && (
                  <button
                    type="button"
                    onClick={() => openUploadModal('note')}
                    className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                    <span className="hidden sm:inline">Upload PDF</span>
                    <span className="sm:hidden">PDF</span>
                  </button>
                )}
                {activeChapterTab === 'dpp' && (
                  <>
                    {onAddMaterial && (
                      <button
                        type="button"
                        onClick={() => openUploadModal('dpp')}
                        className="h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Upload DPP PDF</span>
                        <span className="sm:hidden">PDF</span>
                      </button>
                    )}
                    {onSaveQuiz && (
                      <button
                        type="button"
                        onClick={() => setCustomTestCategory('dpp')}
                        className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Add Quiz</span>
                        <span className="sm:hidden">Quiz</span>
                      </button>
                    )}
                  </>
                )}
                {activeChapterTab === 'dpp_solution' && onAddMaterial && (
                  <button
                    type="button"
                    onClick={() => openUploadModal('dpp_solution')}
                    className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                    <span className="hidden sm:inline">Add Solution</span>
                    <span className="sm:hidden">Add</span>
                  </button>
                )}
                {activeChapterTab === 'tests' && onSaveQuiz && (
                  <button
                    type="button"
                    onClick={() => setCustomTestCategory('test')}
                    className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="hidden sm:inline">Upload Test</span>
                    <span className="sm:hidden">Test</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Horizontal Side-by-Side Category Tabs */}
          <div className="max-w-6xl mx-auto px-3 sm:px-6 overflow-x-auto no-scrollbar border-t border-slate-100 dark:border-slate-800/80">
            <nav className="flex items-center gap-1 min-w-max py-2" aria-label="Chapter sections">
              {CHAPTER_TABS.map((tab) => {
                const active = activeChapterTab === tab.id;
                const count = tabCount(tab.id);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveChapterTab(tab.id)}
                    className={`h-9 px-3.5 sm:px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2 ${
                      active
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {count > 0 && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* Chapter Workspace Content */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-7 pb-16 space-y-4">
          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold flex items-center gap-2 ${
                feedback.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          {/* LECTURES TAB */}
          {activeChapterTab === 'lectures' && (
            <div className="space-y-5">
              {chapterData.lectureClasses.length === 0 && chapterData.lectureEntries.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
                  <Video className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">No lectures yet</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                    Recorded live classes scheduled for this chapter appear here automatically.
                  </p>
                </div>
              ) : (
                <>
                  {groupLecturesByDate(chapterData.lectureClasses).map((group) => (
                    <section key={group.dateKey} className="space-y-3">
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {group.label}
                        </h3>
                        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                        <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                          {group.items.length} {group.items.length === 1 ? 'lecture' : 'lectures'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {group.items.map((lc) => {
                          const matchedMats = matchLectureMaterials(lc, materials);
                          const matchedQuiz = matchAssignedQuiz(lc, quizzes);
                          const matchedAttempts = matchedQuiz
                            ? quizAttempts.filter((a) => a.quizId === matchedQuiz.id)
                            : [];
                          const matchedDraft = matchedQuiz ? quizDrafts[matchedQuiz.id] || null : null;
                          return (
                            <LectureCard
                              key={lc.id}
                              liveClass={lc}
                              watchProgress={watchProgressMap[lc.id] || null}
                              materials={matchedMats}
                              assignedQuiz={matchedQuiz}
                              quizAttempts={matchedAttempts}
                              quizDraft={matchedDraft}
                              onWatch={(target) => setSelectedReplayClass(target)}
                              onOpenMaterial={(mat) => {
                                if (mat.fileUrl) setViewingPdf(mat);
                                else setViewingLegacyMaterial(mat);
                              }}
                              onStartQuiz={(quiz) => setRunningQuiz(quiz)}
                              onViewQuizResult={(quiz) => setResultQuiz(quiz)}
                              isTeacher={isTeacher}
                            />
                          );
                        })}
                      </div>
                    </section>
                  ))}
                  {chapterData.lectureEntries.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Uploaded Lecture Resources
                      </h3>
                      {chapterData.lectureEntries.map(renderMaterialCard)}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* NOTES TAB (PDF-ONLY UPLOAD) */}
          {activeChapterTab === 'notes' && (
            <div className="space-y-3">
              {chapterData.noteItems.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
                  <FileText className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">No PDF notes yet</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                    {isTeacher
                      ? 'Upload clean PDF notes for this chapter. Students open them in full-screen reading mode.'
                      : 'Notes uploaded by your teacher will appear here.'}
                  </p>
                </div>
              ) : (
                chapterData.noteItems.map(renderMaterialCard)
              )}
            </div>
          )}

          {/* DPP / QUIZ TAB */}
          {activeChapterTab === 'dpp' && (
            <div className="space-y-4">
              {chapterData.dppItems.length === 0 && chapterData.dppQuizzes.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
                  <ClipboardList className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">No DPPs or quizzes yet</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                    Daily practice PDF sheets and chapter quizzes appear here.
                  </p>
                </div>
              ) : (
                <>
                  {chapterData.dppItems.length > 0 && (
                    <div className="space-y-3">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        DPP PDF Sheets
                      </h2>
                      {chapterData.dppItems.map(renderMaterialCard)}
                    </div>
                  )}
                  {chapterData.dppQuizzes.length > 0 && (
                    <div className="space-y-3">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Practice Quizzes
                      </h2>
                      {chapterData.dppQuizzes.map(renderQuizCard)}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* DPP SOLUTION TAB */}
          {activeChapterTab === 'dpp_solution' && (
            <div className="space-y-3">
              {chapterData.dppSolutionItems.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
                  <CheckCircle2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">No DPP solutions yet</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                    Solution PDFs and video solution links for this chapter will show up here.
                  </p>
                </div>
              ) : (
                chapterData.dppSolutionItems.map(renderMaterialCard)
              )}
            </div>
          )}

          {/* TESTS TAB */}
          {activeChapterTab === 'tests' && (
            <div className="space-y-3">
              {chapterData.testQuizzes.length === 0 && chapterData.testMaterials.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
                  <GraduationCap className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">No tests yet</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                    Custom faculty tests and chapter exams open in full-screen exam mode.
                  </p>
                </div>
              ) : (
                <>
                  {chapterData.testQuizzes.map(renderQuizCard)}
                  {chapterData.testMaterials.map(renderMaterialCard)}
                </>
              )}
            </div>
          )}
        </main>

        {/* Modals inside Level 3 */}
        {renderResourceUploadModal()}
        {renderConfirmDeleteModal()}
        {resultQuiz && (
          <QuizResultModal
            quiz={resultQuiz}
            attempts={quizAttempts.filter((a) => a.quizId === resultQuiz.id)}
            onClose={() => setResultQuiz(null)}
            onReattempt={() => setRunningQuiz(resultQuiz)}
          />
        )}
        {customTestCategory && onSaveQuiz && (
          <React.Suspense fallback={null}>
            <CreateCustomTestModal
              isOpen={Boolean(customTestCategory)}
              onClose={() => setCustomTestCategory(null)}
              onSaveQuiz={onSaveQuiz}
              defaultSubject={selectedSubjectFolder.name}
              defaultChapter={selectedChapterFolder.name}
              defaultSubjectFolderId={
                selectedSubjectFolder.id.startsWith('virtual-subj-')
                  ? undefined
                  : selectedSubjectFolder.id
              }
              defaultChapterFolderId={
                selectedChapterFolder.id.startsWith('virtual-chap-')
                  ? undefined
                  : selectedChapterFolder.id
              }
              defaultCategory={customTestCategory}
              defaultClassLevel={
                selectedSubjectFolder.classLevels?.[0] || studentGrade
              }
              createdBy={userProfile?.displayName || 'Faculty'}
            />
          </React.Suspense>
        )}
      </div>
    );
  }

  // ================= Shared Modal Renderers =================
  function renderResourceUploadModal() {
    if (!uploadModalCategory) return null;
    const isLecture = uploadModalCategory === 'lecture';
    const isSolution = uploadModalCategory === 'dpp_solution';
    const titleLabel = editingMaterial
      ? 'Edit Resource'
      : uploadModalCategory === 'note'
      ? 'Upload Notes PDF'
      : uploadModalCategory === 'dpp'
      ? 'Upload DPP PDF'
      : uploadModalCategory === 'dpp_solution'
      ? 'Add DPP Solution'
      : 'Add Lecture';

    return (
      <div className="fixed inset-0 z-[95] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{titleLabel}</h2>
            <button
              type="button"
              onClick={() => {
                setUploadModalCategory(null);
                setEditingMaterial(null);
              }}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleSaveResource} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Title *
              </label>
              <input
                type="text"
                required
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                placeholder={
                  isLecture
                    ? 'e.g. Lecture 1 — Introduction'
                    : uploadModalCategory === 'dpp'
                    ? 'e.g. DPP 01 — Practice Sheet'
                    : isSolution
                    ? 'e.g. DPP 01 — Solutions'
                    : 'e.g. Complete Chapter Notes'
                }
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Topic (optional)
              </label>
              <input
                type="text"
                value={resTopic}
                onChange={(e) => setResTopic(e.target.value)}
                placeholder={selectedChapterFolder?.name || 'Chapter topic'}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            {(isLecture || isSolution) && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Video URL {isLecture ? '' : '(optional)'}
                </label>
                <input
                  type="url"
                  value={resVideoUrl}
                  onChange={(e) => setResVideoUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                {isLecture || isSolution ? 'PDF File (optional, max 100 MB)' : 'PDF File * (PDF only, max 100 MB)'}
              </label>
              <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-600 bg-slate-50 dark:bg-slate-800/60 p-5 cursor-pointer transition-colors">
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadPdfFile(file);
                    e.target.value = '';
                  }}
                />
                {resUploadingPdf ? (
                  <div className="w-full max-w-xs space-y-2 text-center">
                    <div className="flex items-center justify-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Uploading PDF... {resPdfProgress}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-blue-100 dark:bg-blue-950 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full transition-all duration-150"
                        style={{ width: `${resPdfProgress}%` }}
                      />
                    </div>
                  </div>
                ) : resPdfUrl ? (
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 text-center">
                    <FileText className="w-4 h-4 shrink-0" />
                    <span className="truncate max-w-[260px]">{resPdfName || 'PDF uploaded'}</span>
                    {resPdfSize > 0 && <span className="tabular-nums">({formatBytes(resPdfSize)})</span>}
                  </div>
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-slate-400" />
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Click to select a PDF file
                    </span>
                  </>
                )}
              </label>
            </div>

            {resError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{resError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setUploadModalCategory(null);
                  setEditingMaterial(null);
                }}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resSaving || resUploadingPdf}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {resSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingMaterial ? 'Save Changes' : 'Publish'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  function renderSubjectFolderModal() {
    if (!subjectModalOpen) return null;
    return (
      <div className="fixed inset-0 z-[95] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg max-h-[92vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {editingSubjectFolder ? 'Edit Subject Folder' : 'New Subject Folder'}
            </h2>
            <button
              type="button"
              onClick={() => setSubjectModalOpen(false)}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleSaveSubjectFolder} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Subject Name *
              </label>
              <input
                type="text"
                required
                value={subjName}
                onChange={(e) => setSubjName(e.target.value)}
                placeholder="Type any subject (e.g. Organic Chemistry, Hindi, Physics)"
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
                Target Classes *
              </label>
              <div className="flex flex-wrap gap-2">
                {['All Classes', ...CLASS_LEVEL_OPTIONS].map((cls) => {
                  const selected = subjClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleClassChoice(cls)}
                      className={`h-8 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cls}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Description (optional)
              </label>
              <textarea
                rows={2}
                value={subjDesc}
                onChange={(e) => setSubjDesc(e.target.value)}
                placeholder="Short summary for students"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Cover Photo (optional)
              </label>
              <div className="flex items-center gap-3">
                <div className="w-24 h-16 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                  {subjImageUrl ? (
                    <img
                      src={subjImageUrl}
                      alt="Cover preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadCoverImage(file, setSubjImageUrl, setSubjUploadingImg, setSubjError);
                        e.target.value = '';
                      }}
                    />
                    {subjUploadingImg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{subjImageUrl ? 'Change' : 'Upload Photo'}</span>
                  </label>
                  {subjImageUrl && (
                    <button
                      type="button"
                      onClick={() => setSubjImageUrl('')}
                      className="h-9 px-3 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {subjError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{subjError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSubjectModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={subjSaving || subjUploadingImg}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {subjSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingSubjectFolder ? 'Save Folder' : 'Create Subject'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  function renderChapterFolderModal() {
    if (!chapterModalOpen) return null;
    return (
      <div className="fixed inset-0 z-[95] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg max-h-[92vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {editingChapterFolder ? 'Edit Chapter Folder' : 'New Chapter Folder'}
            </h2>
            <button
              type="button"
              onClick={() => setChapterModalOpen(false)}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleSaveChapterFolder} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Chapter Name *
              </label>
              <input
                type="text"
                required
                value={chapName}
                onChange={(e) => setChapName(e.target.value)}
                placeholder="Type any chapter name (e.g. Kinematics, Thermodynamics)"
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Description (optional)
              </label>
              <textarea
                rows={2}
                value={chapDesc}
                onChange={(e) => setChapDesc(e.target.value)}
                placeholder="What is covered in this chapter?"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Cover Photo (optional)
              </label>
              <div className="flex items-center gap-3">
                <div className="w-24 h-16 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                  {chapImageUrl ? (
                    <img
                      src={chapImageUrl}
                      alt="Chapter preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadCoverImage(file, setChapImageUrl, setChapUploadingImg, setChapError);
                        e.target.value = '';
                      }}
                    />
                    {chapUploadingImg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{chapImageUrl ? 'Change' : 'Upload Photo'}</span>
                  </label>
                  {chapImageUrl && (
                    <button
                      type="button"
                      onClick={() => setChapImageUrl('')}
                      className="h-9 px-3 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {chapError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{chapError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setChapterModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={chapSaving || chapUploadingImg}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {chapSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingChapterFolder ? 'Save Chapter' : 'Create Chapter'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  function renderConfirmDeleteModal() {
    if (!confirmDelete) return null;
    return (
      <div className="fixed inset-0 z-[105] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Delete {confirmDelete.kind}?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                "{confirmDelete.label}" will be removed permanently.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(null)}
              className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Delete</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================= Level 2: Chapter Folders Grid =================
  if (selectedSubjectFolder) {
    const isRealSubject = !selectedSubjectFolder.id.startsWith('virtual-subj-');
    return (
      <div className="space-y-4 sm:space-y-5 pb-8 min-w-0">
        {/* Top Back + Subject Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedSubjectFolderId(null);
                setSearchQuery('');
              }}
              className="h-9 px-2.5 sm:px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-transform"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Subjects</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white truncate">
                {selectedSubjectFolder.name}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {formatClassSummary(selectedSubjectFolder.classLevels)} · {mergedChapterFolders.length}{' '}
                {mergedChapterFolders.length === 1 ? 'chapter' : 'chapters'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isTeacher && isRealSubject && onUpdateSubjectFolder && (
              <button
                type="button"
                onClick={() => openEditSubjectModal(selectedSubjectFolder)}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
            {isTeacher && onAddChapterFolder && (
              <button
                type="button"
                onClick={openNewChapterModal}
                className="h-9 px-3.5 sm:px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 active:scale-95 transition-transform"
              >
                <FolderPlus className="w-4 h-4" />
                <span>New Chapter</span>
              </button>
            )}
          </div>
        </div>

        {/* Search */}
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chapters..."
            className="w-full h-9 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
              feedback.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        {visibleChapterFolders.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
            <Layers className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">No chapters yet</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isTeacher
                ? 'Create your first chapter folder to organize lectures, PDF notes, DPPs, and tests.'
                : 'Chapters added by your teacher will show up here.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-2.5">
            {visibleChapterFolders.map((chapter) => {
              const { chMaterials, chQuizzes, chLectures } = getChapterItems(
                selectedSubjectFolder,
                chapter
              );
              const totalCount = chMaterials.length + chQuizzes.length + chLectures.length;
              const isRealChapter = !chapter.id.startsWith('virtual-chap-');

              return (
                <div
                  key={chapter.id}
                  onClick={() => {
                    setSelectedChapterFolderId(chapter.id);
                    setActiveChapterTab('lectures');
                  }}
                  className="group bg-white/95 dark:bg-slate-900/95 rounded-xl border border-slate-200/90 dark:border-slate-800 p-2 sm:p-2.5 cursor-pointer hover:border-blue-400 dark:hover:border-blue-500/80 hover:shadow-sm active:scale-[0.985] transition-all flex items-center gap-2.5 sm:gap-3 min-w-0"
                >
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-lg relative overflow-hidden shrink-0 bg-gradient-to-br ${getGradient(
                      chapter.name
                    )}`}
                  >
                    {chapter.imageUrl ? (
                      <img
                        src={chapter.imageUrl}
                        alt={chapter.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Folder className="w-5 h-5 text-white/90" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <h3 className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white truncate leading-snug">
                      {chapter.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                      {totalCount} {totalCount === 1 ? 'item' : 'items'}
                      {chapter.description ? ` · ${chapter.description}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {isTeacher && isRealChapter && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditChapterModal(chapter)}
                          className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                          title="Edit chapter"
                          aria-label={`Edit ${chapter.name}`}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ kind: 'chapter', id: chapter.id, label: chapter.name })
                          }
                          className="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center cursor-pointer"
                          title="Delete chapter"
                          aria-label={`Delete ${chapter.name}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChapterFolderId(chapter.id);
                        setActiveChapterTab('lectures');
                      }}
                      className="w-6 h-7 inline-flex items-center justify-center text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors cursor-pointer"
                      aria-label={`Open ${chapter.name}`}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {unassignedChapterMaterials.length > 0 && (
          <section className="space-y-3 pt-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Other Uploaded PDFs & Notes
            </h2>
            <div className="space-y-3">
              {unassignedChapterMaterials.map(renderMaterialCard)}
            </div>
          </section>
        )}

        {renderSubjectFolderModal()}
        {renderChapterFolderModal()}
        {renderResourceUploadModal()}
        {renderConfirmDeleteModal()}
      </div>
    );
  }

  // ================= Level 1: Subject Folders Grid =================
  return (
    <div className="space-y-4 sm:space-y-5 pb-8 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Study Library
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Browse subject folders, chapters, recorded lectures, PDF notes, DPPs, and tests.
          </p>
        </div>

        {isTeacher && onAddSubjectFolder && (
          <button
            type="button"
            onClick={openNewSubjectModal}
            className="h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto active:scale-95 transition-transform"
          >
            <FolderPlus className="w-4 h-4" />
            <span>New Subject Folder</span>
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 md:pb-0">
          {teacherLockedAssignment ? (
            <div className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-blue-600/10 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold whitespace-nowrap shrink-0">
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Assigned: {teacherLockedAssignment.subjectName} · {teacherLockedAssignment.classLevel}</span>
            </div>
          ) : isTeacher ? (
            ['ALL', ...CLASS_LEVEL_OPTIONS].map((cls) => {
              const active = classFilter === cls;
              return (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setClassFilter(cls)}
                  className={`h-8 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {cls === 'ALL' ? 'All Classes' : cls}
                </button>
              );
            })
          ) : (
            <div className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold whitespace-nowrap shrink-0">
              <GraduationCap className="w-3.5 h-3.5" />
              <span>{studentGrade} Library</span>
            </div>
          )}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search subjects or chapters..."
            className="w-full h-10 pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900'
              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {visibleSubjectFolders.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
          <Folder className="w-11 h-11 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">No subject folders found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
            {isTeacher
              ? 'Create a custom subject folder for any class, with an optional cover photo.'
              : 'No folders match this class filter yet.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
          {visibleSubjectFolders.map((folder) => {
            const isReal = !folder.id.startsWith('virtual-subj-');
            const explicitChapCount = chapterFolders.filter((c) => c.subjectFolderId === folder.id).length;
            const matCount = materials.filter(
              (m) => m.subjectFolderId === folder.id || (!m.subjectFolderId && matchesSubject(m.subject, folder))
            ).length;

            return (
              <div
                key={folder.id}
                onClick={() => {
                  setSelectedSubjectFolderId(folder.id);
                  setSearchQuery('');
                }}
                className="group bg-white/95 dark:bg-slate-900/95 rounded-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden cursor-pointer hover:border-blue-400 dark:hover:border-blue-500/80 hover:shadow-md active:scale-[0.98] transition-all flex flex-col min-w-0"
              >
                <div
                  className={`h-20 sm:h-24 relative overflow-hidden bg-gradient-to-br ${getGradient(
                    folder.name
                  )}`}
                >
                  {folder.imageUrl ? (
                    <img
                      src={folder.imageUrl}
                      alt={folder.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <BookOpen className="w-7 h-7 sm:w-8 sm:h-8 text-white/85" />
                    </div>
                  )}

                  {isTeacher && isReal && (
                    <div
                      className="absolute top-1.5 right-1.5 flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openEditSubjectModal(folder)}
                        className="w-7 h-7 rounded-lg bg-slate-950/65 hover:bg-slate-950/85 text-white inline-flex items-center justify-center cursor-pointer backdrop-blur-xs"
                        title="Edit folder"
                        aria-label={`Edit ${folder.name}`}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({ kind: 'subject', id: folder.id, label: folder.name })
                        }
                        className="w-7 h-7 rounded-lg bg-rose-600/85 hover:bg-rose-600 text-white inline-flex items-center justify-center cursor-pointer backdrop-blur-xs"
                        title="Delete folder"
                        aria-label={`Delete ${folder.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-2.5 sm:p-3 flex-1 flex flex-col min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-1 leading-snug">
                    {folder.name}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1 tabular-nums">
                    {formatClassSummary(folder.classLevels)} ·{' '}
                    {explicitChapCount > 0
                      ? `${explicitChapCount} ch`
                      : `${matCount} ${matCount === 1 ? 'item' : 'items'}`}
                  </p>
                  <div className="mt-auto pt-2 flex items-center justify-between text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                    <span>Open</span>
                    <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {unassignedMaterials.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Other Uploaded PDFs & Notes
          </h2>
          <div className="space-y-3">
            {unassignedMaterials.map(renderMaterialCard)}
          </div>
        </section>
      )}

      {unassignedQuizzes.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Other Saved Quizzes & Tests
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {unassignedQuizzes.map((quiz) => {
              const access = getTestAccessStatus(quiz, quizAttempts, currentUid || userProfile?.id, Date.now(), isTeacher);
              return (
                <div
                  key={quiz.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{quiz.title}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {quiz.subject} · {quiz.chapter} · {quiz.questions.length} Qs
                      {quiz.classLevel ? ` · ${quiz.classLevel}` : ''}
                    </p>
                    {(quiz.availableFrom || quiz.availableUntil || quiz.maxAttempts) && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5 truncate">
                        {access.badgeLabel}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!access.allowed}
                    onClick={() => {
                      if (!access.allowed) {
                        showToast(access.detail, 'error');
                        return;
                      }
                      setRunningQuiz(quiz);
                    }}
                    className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold ${
                      access.allowed
                        ? 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {access.allowed ? 'Start' : access.status === 'upcoming' ? 'Upcoming' : access.status === 'expired' ? 'Closed' : 'Limit'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {renderSubjectFolderModal()}
      {renderResourceUploadModal()}
      {renderConfirmDeleteModal()}
    </div>
  );
};
