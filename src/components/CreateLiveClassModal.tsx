import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Radio,
  AlertCircle,
  Loader2,
  Lock,
  Upload,
  FileText,
  Link2,
  Trash2,
  Paperclip,
  CheckCircle2,
  XCircle,
  CalendarClock,
  FolderOpen,
} from 'lucide-react';
import {
  LiveClass,
  LiveClassType,
  StudentAccessScope,
  TeacherAssignment,
  SubjectFolder,
  ChapterFolder,
} from '../types';
import { SUBJECTS } from '../lib/constants';
import { useManagedSubjects } from '../lib/subjectsStore';
import { useAuth } from '../context/AuthContext';
import { resolveLiveClassPoster } from '../lib/subjectPosters';

function normalizeSubjectToken(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function canonicalSubjectKey(val: string): string {
  const c = normalizeSubjectToken(val);
  if (!c) return '';
  if (/\b(math|maths|mathematics)\b/.test(c)) return 'mathematics';
  if (/\b(phy|physics)\b/.test(c)) return 'physics';
  if (/\b(chem|chemistry)\b/.test(c)) return 'chemistry';
  if (/\b(bio|biology)\b/.test(c)) return 'biology';
  if (/\b(eng|english)\b/.test(c)) return 'english';
  if (/\b(hin|hindi)\b/.test(c)) return 'hindi';
  if (/\b(cs|comp|computer science|computer)\b/.test(c)) return 'computer science';
  if (/\b(sst|social science|social studies)\b/.test(c)) return 'social science';
  if (/\b(sci|science)\b/.test(c)) return 'science';
  return c;
}

function subjectLabelsMatch(a: string, b: string): boolean {
  const na = normalizeSubjectToken(a);
  const nb = normalizeSubjectToken(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ca = canonicalSubjectKey(na);
  const cb = canonicalSubjectKey(nb);
  if (ca && cb && ca === cb) return true;
  return na.length >= 3 && nb.length >= 3 && (na.includes(nb) || nb.includes(na));
}

function folderMatchesClass(classLevels: string[] | undefined, targetClass: string): boolean {
  if (!Array.isArray(classLevels) || classLevels.length === 0) return false;
  const tNorm = normalizeSubjectToken(targetClass);
  const tDigits = tNorm.match(/\b(\d{1,2})\b/)?.[1];
  return classLevels.some((lv) => {
    const lNorm = normalizeSubjectToken(lv);
    if (!lNorm) return false;
    if (lNorm === 'all' || lNorm === 'all classes') return true;
    if (lNorm === tNorm) return true;
    const lDigits = lNorm.match(/\b(\d{1,2})\b/)?.[1];
    return Boolean(tDigits && lDigits && tDigits === lDigits);
  });
}

function formatLocalDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDefaultUpcomingSlot(): { date: string; time: string } {
  const now = new Date();
  const candidate = new Date(now.getTime() + 15 * 60 * 1000);
  const rem = candidate.getMinutes() % 15;
  if (rem !== 0) {
    candidate.setMinutes(candidate.getMinutes() + (15 - rem), 0, 0);
  } else {
    candidate.setSeconds(0, 0);
  }
  const hh = String(candidate.getHours()).padStart(2, '0');
  const mm = String(candidate.getMinutes()).padStart(2, '0');
  return {
    date: formatLocalDateInput(candidate),
    time: `${hh}:${mm}`,
  };
}

export interface PreClassAttachmentDraft {
  id: string;
  name: string;
  fileUrl: string;
  fileType: string;
  fileSize?: number;
}

interface CreateLiveClassModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    classData: Omit<LiveClass, 'id' | 'createdAt' | 'updatedAt' | 'recordingStatus'> & {
      assignmentId?: string;
      preClassResources?: PreClassAttachmentDraft[];
    }
  ) => Promise<void>;
  existingDraft?: Partial<LiveClass> | null;
  lockedAssignment?: TeacherAssignment | null;
  teacherAssignments?: TeacherAssignment[];
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
}

export const CreateLiveClassModal: React.FC<CreateLiveClassModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  existingDraft,
  lockedAssignment,
  teacherAssignments = [],
  subjectFolders = [],
  chapterFolders = [],
}) => {
  const { userProfile, currentUser, sessionToken } = useAuth();
  const managedSubjects = useManagedSubjects();
  const initialSlot = useMemo(() => getDefaultUpcomingSlot(), []);

  // All schedulable teacher assignments (falls back to single lockedAssignment)
  const effectiveAssignments = useMemo(() => {
    if (Array.isArray(teacherAssignments) && teacherAssignments.length > 0) {
      const schedulable = teacherAssignments.filter(
        (a) => a.permissions?.canScheduleClasses !== false
      );
      return schedulable.length > 0 ? schedulable : teacherAssignments;
    }
    return lockedAssignment ? [lockedAssignment] : [];
  }, [teacherAssignments, lockedAssignment]);

  const isTeacherScoped = effectiveAssignments.length > 0;
  const availableTeacherClasses = useMemo(() => {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const a of effectiveAssignments) {
      const raw = String(a.classLevel || '').trim();
      const key = normalizeSubjectToken(raw);
      if (raw && key && !seen.has(key)) {
        seen.add(key);
        unique.push(raw);
      }
    }
    return unique;
  }, [effectiveAssignments]);

  const [title, setTitle] = useState(existingDraft?.title || '');
  const [description, setDescription] = useState(existingDraft?.description || '');
  const [selectedClassLevel, setSelectedClassLevel] = useState<string>(
    lockedAssignment?.classLevel || existingDraft?.classLevel || availableTeacherClasses[0] || 'Class 11'
  );
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    lockedAssignment?.id || effectiveAssignments[0]?.id || ''
  );
  const [stream, setStream] = useState<'PCM' | 'PCB' | 'PCMB'>(
    (lockedAssignment?.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM'
  );
  const [batchId, setBatchId] = useState(
    lockedAssignment?.batchId || existingDraft?.batchId || 'Batch 2026 - Academic Scholars'
  );
  const [subjectId, setSubjectId] = useState(
    lockedAssignment?.subjectId || existingDraft?.subjectId || 'physics'
  );
  const [subjectInput, setSubjectInput] = useState(existingDraft?.subjectName || '');
  const [subjectFolderId, setSubjectFolderId] = useState<string>(
    existingDraft?.subjectFolderId || ''
  );
  const [chapterFolderId, setChapterFolderId] = useState<string>(
    existingDraft?.chapterFolderId || ''
  );
  const [chapterTitle, setChapterTitle] = useState(existingDraft?.chapterTitle || '');

  const [scheduledDate, setScheduledDate] = useState(existingDraft?.scheduledDate || initialSlot.date);
  const [scheduledTime, setScheduledTime] = useState(initialSlot.time);
  const [expectedDurationMinutes, setExpectedDurationMinutes] = useState<number>(60);
  const [classType, setClassType] = useState<LiveClassType>('Regular Lecture');
  const [recordingPreference, setRecordingPreference] = useState<'record' | 'no_record'>('record');
  const [studentAccess] = useState<StudentAccessScope>('batch');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [preClassResources, setPreClassResources] = useState<PreClassAttachmentDraft[]>([]);
  const [posterUrl, setPosterUrl] = useState<string>(existingDraft?.posterUrl || '');
  const [uploadingPoster, setUploadingPoster] = useState(false);
  const posterInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Assignments matching the currently picked Class (for multi-class teachers)
  const assignmentsForSelectedClass = useMemo(() => {
    if (!isTeacherScoped) return [];
    const targetNorm = normalizeSubjectToken(selectedClassLevel);
    return effectiveAssignments.filter(
      (a) => normalizeSubjectToken(a.classLevel) === targetNorm
    );
  }, [isTeacherScoped, effectiveAssignments, selectedClassLevel]);

  const activeTeacherAssignment = useMemo(() => {
    if (!isTeacherScoped) return null;
    return (
      assignmentsForSelectedClass.find((a) => a.id === selectedAssignmentId) ||
      assignmentsForSelectedClass[0] ||
      effectiveAssignments[0] ||
      null
    );
  }, [isTeacherScoped, assignmentsForSelectedClass, selectedAssignmentId, effectiveAssignments]);

  const effectiveClassForFolders = activeTeacherAssignment?.classLevel || selectedClassLevel;

  const catalogSubjects = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const s of [...managedSubjects, ...SUBJECTS]) {
      const k = canonicalSubjectKey(s.name || s.id);
      if (k && !map.has(k)) map.set(k, { id: s.id, name: s.name });
    }
    return Array.from(map.values());
  }, [managedSubjects]);

  // Verify typed subject name against active class assignment (teachers) or catalog/folders (admins)
  const subjectVerification = useMemo<{
    status: 'idle' | 'accepted' | 'rejected';
    reason: string;
    matchedSubjectId?: string;
    matchedSubjectName?: string;
  }>(() => {
    const trimmed = subjectInput.trim();
    if (!trimmed) {
      return { status: 'idle', reason: 'Type the subject name to verify.' };
    }
    if (activeTeacherAssignment) {
      const targetName = activeTeacherAssignment.subjectName || activeTeacherAssignment.subjectId || '';
      const ok =
        subjectLabelsMatch(trimmed, targetName) ||
        subjectLabelsMatch(trimmed, activeTeacherAssignment.subjectId || '');
      if (ok) {
        return {
          status: 'accepted',
          reason: `Matched ${activeTeacherAssignment.subjectName} for ${activeTeacherAssignment.classLevel}.`,
          matchedSubjectId: activeTeacherAssignment.subjectId,
          matchedSubjectName: activeTeacherAssignment.subjectName,
        };
      }
      return {
        status: 'rejected',
        reason: `Assigned subject for ${activeTeacherAssignment.classLevel} is ${activeTeacherAssignment.subjectName}.`,
      };
    }

    const matchedCatalog = catalogSubjects.find(
      (s) => subjectLabelsMatch(trimmed, s.name) || subjectLabelsMatch(trimmed, s.id)
    );
    if (matchedCatalog) {
      return {
        status: 'accepted',
        reason: `Verified ${matchedCatalog.name} for ${effectiveClassForFolders}.`,
        matchedSubjectId: matchedCatalog.id,
        matchedSubjectName: matchedCatalog.name,
      };
    }
    const matchedFolder = subjectFolders.find(
      (f) =>
        folderMatchesClass(f.classLevels, effectiveClassForFolders) &&
        subjectLabelsMatch(trimmed, f.name)
    );
    if (matchedFolder) {
      return {
        status: 'accepted',
        reason: `Verified ${matchedFolder.name} folder for ${effectiveClassForFolders}.`,
        matchedSubjectId: canonicalSubjectKey(matchedFolder.name) || matchedFolder.id,
        matchedSubjectName: matchedFolder.name,
      };
    }
    return {
      status: 'rejected',
      reason: `"${trimmed}" is not a recognized subject for ${effectiveClassForFolders}.`,
    };
  }, [subjectInput, activeTeacherAssignment, catalogSubjects, subjectFolders, effectiveClassForFolders]);

  // Strictly scoped subject folders for the chosen Class + Subject
  const visibleSubjectFolders = useMemo(() => {
    if (activeTeacherAssignment) {
      const targetName = activeTeacherAssignment.subjectName || '';
      const targetId = activeTeacherAssignment.subjectId || '';
      return subjectFolders.filter((f) => {
        const classOk = folderMatchesClass(f.classLevels, activeTeacherAssignment.classLevel);
        if (!classOk) return false;
        const folderSubjId = String((f as { subjectId?: string }).subjectId || '');
        return (
          (folderSubjId && targetId && subjectLabelsMatch(folderSubjId, targetId)) ||
          subjectLabelsMatch(f.name, targetName) ||
          subjectLabelsMatch(f.name, targetId)
        );
      });
    }
    const classScoped = subjectFolders.filter((f) =>
      folderMatchesClass(f.classLevels, effectiveClassForFolders)
    );
    if (subjectVerification.status === 'accepted' && subjectVerification.matchedSubjectName) {
      const subjMatched = classScoped.filter((f) =>
        subjectLabelsMatch(f.name, subjectVerification.matchedSubjectName!)
      );
      if (subjMatched.length > 0) return subjMatched;
    }
    return classScoped;
  }, [subjectFolders, activeTeacherAssignment, effectiveClassForFolders, subjectVerification]);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    if (!existingDraft) {
      const slot = getDefaultUpcomingSlot();
      const firstAssign = lockedAssignment || effectiveAssignments[0] || null;
      setTitle('');
      setDescription('');
      setSelectedClassLevel(firstAssign?.classLevel || 'Class 11');
      setSelectedAssignmentId(firstAssign?.id || '');
      setStream((firstAssign?.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM');
      setBatchId(firstAssign?.batchId || 'Batch 2026 - Academic Scholars');
      setSubjectId(firstAssign?.subjectId || 'physics');
      setSubjectInput('');
      setSubjectFolderId('');
      setChapterFolderId('');
      setChapterTitle('');
      setScheduledDate(slot.date);
      setScheduledTime(slot.time);
      setPreClassResources([]);
    }
  }, [isOpen, lockedAssignment?.id, existingDraft]);

  // Auto-sync assignment & folder whenever teacher switches Class
  useEffect(() => {
    if (!isOpen || !activeTeacherAssignment) return;
    setSelectedAssignmentId(activeTeacherAssignment.id);
    setStream((activeTeacherAssignment.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM');
    setBatchId(activeTeacherAssignment.batchId || 'Batch 2026 - Academic Scholars');
    setSubjectId(activeTeacherAssignment.subjectId || 'physics');
    if (visibleSubjectFolders.length > 0) {
      if (!visibleSubjectFolders.some((f) => f.id === subjectFolderId)) {
        setSubjectFolderId(visibleSubjectFolders[0].id);
        setChapterFolderId('');
      }
    } else if (subjectFolderId) {
      setSubjectFolderId('');
      setChapterFolderId('');
    }
  }, [isOpen, activeTeacherAssignment, visibleSubjectFolders, subjectFolderId]);

  useEffect(() => {
    if (!isOpen || activeTeacherAssignment) return;
    if (subjectFolderId && !visibleSubjectFolders.some((f) => f.id === subjectFolderId)) {
      setSubjectFolderId('');
      setChapterFolderId('');
    }
  }, [isOpen, activeTeacherAssignment, visibleSubjectFolders, subjectFolderId]);

  const effectiveSubjectFolderId =
    activeTeacherAssignment && visibleSubjectFolders.length > 0
      ? visibleSubjectFolders.some((f) => f.id === subjectFolderId)
        ? subjectFolderId
        : visibleSubjectFolders[0].id
      : subjectFolderId;

  const selectedSubjectFolder = useMemo(
    () => visibleSubjectFolders.find((f) => f.id === effectiveSubjectFolderId) || null,
    [visibleSubjectFolders, effectiveSubjectFolderId]
  );

  const availableChapters = useMemo(
    () =>
      effectiveSubjectFolderId
        ? chapterFolders.filter((c) => c.subjectFolderId === effectiveSubjectFolderId)
        : [],
    [chapterFolders, effectiveSubjectFolderId]
  );

  const todayLocalStr = formatLocalDateInput(new Date());
  const scheduledStartMs = useMemo(() => {
    if (!scheduledDate || !scheduledTime) return NaN;
    return new Date(`${scheduledDate}T${scheduledTime}:00`).getTime();
  }, [scheduledDate, scheduledTime]);
  const isScheduledInPast =
    Number.isFinite(scheduledStartMs) && scheduledStartMs < Date.now() - 2 * 60 * 1000;

  if (!isOpen) return null;

  const handleClassSwitch = (nextClass: string) => {
    setSelectedClassLevel(nextClass);
    setSubjectFolderId('');
    setChapterFolderId('');
    setChapterTitle('');
    setFormError(null);
    if (isTeacherScoped) {
      const nextMatches = effectiveAssignments.filter(
        (a) => normalizeSubjectToken(a.classLevel) === normalizeSubjectToken(nextClass)
      );
      if (nextMatches[0]) {
        setSelectedAssignmentId(nextMatches[0].id);
        setSubjectInput(nextMatches[0].subjectName || '');
      } else {
        setSubjectInput('');
      }
    }
  };

  const handleUploadPreClassFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setFormError(null);
    setUploadingFile(true);
    try {
      const added: PreClassAttachmentDraft[] = [];
      let tok = sessionToken || '';
      if (!tok) {
        try {
          tok = localStorage.getItem('edunova_session_token') || '';
        } catch {}
      }
      const uploadHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (tok) {
        uploadHeaders.Authorization = `Bearer ${tok}`;
      } else if (currentUser) {
        try {
          const idTok = await currentUser.getIdToken();
          if (idTok) uploadHeaders.Authorization = `Bearer ${idTok}`;
        } catch {}
      }
      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) {
          throw new Error(`"${file.name}" is larger than 15 MB.`);
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
          reader.readAsDataURL(file);
        });
        const res = await fetch('/api/upload/media', {
          method: 'POST',
          credentials: 'same-origin',
          headers: uploadHeaders,
          body: JSON.stringify({
            fileBase64: dataUrl,
            fileName: file.name,
            mimeType: file.type,
            folder: file.type.startsWith('image/') ? 'whiteboard_images' : 'materials',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.url) {
          throw new Error(data?.error || `Could not upload "${file.name}".`);
        }
        added.push({
          id: `pre_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          fileUrl: data.url,
          fileType: file.type || 'application/octet-stream',
          fileSize: file.size,
        });
      }
      setPreClassResources((prev) => [...prev, ...added]);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to attach pre-class file.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleUploadPoster = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('Please pick a valid image file (PNG, JPG, or WebP) for the class poster.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormError('Poster image must be 10 MB or smaller.');
      return;
    }
    setUploadingPoster(true);
    setFormError(null);
    try {
      let tok = sessionToken || '';
      if (!tok) {
        try {
          tok = localStorage.getItem('edunova_session_token') || '';
        } catch {}
      }
      const uploadHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (tok) {
        uploadHeaders.Authorization = `Bearer ${tok}`;
      } else if (currentUser) {
        try {
          const idTok = await currentUser.getIdToken();
          if (idTok) uploadHeaders.Authorization = `Bearer ${idTok}`;
        } catch {}
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read poster image.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/upload/media', {
        method: 'POST',
        credentials: 'same-origin',
        headers: uploadHeaders,
        body: JSON.stringify({
          fileBase64: dataUrl,
          fileName: file.name,
          mimeType: file.type,
          folder: 'images',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || 'Could not upload poster image.');
      }
      setPosterUrl(String(data.url));
    } catch (err: any) {
      setFormError(err?.message || 'Failed to upload poster image.');
    } finally {
      setUploadingPoster(false);
    }
  };

  const handleAddPreClassLink = () => {
    const cleanName = linkName.trim();
    const cleanUrl = linkUrl.trim();
    if (!cleanName || !/^https?:\/\//i.test(cleanUrl)) {
      setFormError('Enter a valid note name and http(s) link.');
      return;
    }
    setFormError(null);
    setPreClassResources((prev) => [
      ...prev,
      {
        id: `link_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        fileUrl: cleanUrl,
        fileType: 'link',
      },
    ]);
    setLinkName('');
    setLinkUrl('');
  };

  const currentSubjectObj =
    managedSubjects.find((s) => s.id === subjectId) ||
    SUBJECTS.find((s) => s.id === subjectId) ||
    managedSubjects[0] ||
    SUBJECTS[0];
  const isSenior = effectiveClassForFolders === 'Class 11' || effectiveClassForFolders === 'Class 12';

  const handleSubmit = async (isDraft = false) => {
    if (submitLockRef.current || saving) return;
    if (!title.trim()) {
      setFormError('Class Title is required.');
      return;
    }
    if (subjectVerification.status !== 'accepted') {
      setFormError(
        subjectVerification.status === 'rejected'
          ? `Rejected — ${subjectVerification.reason}`
          : 'Please type and verify the Subject Name before scheduling.'
      );
      return;
    }
    if (!scheduledDate || !scheduledTime) {
      setFormError('Scheduled Date and Start Time are required.');
      return;
    }
    if (!Number.isFinite(scheduledStartMs) || scheduledStartMs < Date.now() - 2 * 60 * 1000) {
      setFormError('Cannot schedule a live class in the past. Please choose a current or future date and time.');
      return;
    }

    submitLockRef.current = true;
    try {
      setSaving(true);
      setFormError(null);

      const startIso = new Date(scheduledStartMs).toISOString();
      const endTimestamp = new Date(
        scheduledStartMs + expectedDurationMinutes * 60 * 1000
      ).toISOString();

      const newRoomId = `room-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const effectiveClass = activeTeacherAssignment?.classLevel || selectedClassLevel;
      const effectiveStream = activeTeacherAssignment?.stream || (isSenior ? stream : null);
      const effectiveBatch = activeTeacherAssignment?.batchId || batchId || 'Batch 2026 - Academic Scholars';
      const effectiveSubjectId =
        activeTeacherAssignment?.subjectId || subjectVerification.matchedSubjectId || currentSubjectObj.id;
      const effectiveSubjectName =
        activeTeacherAssignment?.subjectName ||
        subjectVerification.matchedSubjectName ||
        selectedSubjectFolder?.name ||
        currentSubjectObj.name;
      const matchedChapter = chapterFolders.find((c) => c.id === chapterFolderId);

      await onSubmit({
        title: title.trim(),
        description:
          description.trim() || 'Comprehensive interactive academic masterclass on EduNova.',
        teacherId: activeTeacherAssignment?.teacherId || currentUser?.uid || userProfile?.id || 'faculty-educator',
        teacherName: activeTeacherAssignment?.teacherName || userProfile?.displayName || 'Faculty Educator',
        teacherAvatar: userProfile?.photoURL || null,
        ...(posterUrl.trim() ? { posterUrl: posterUrl.trim() } : {}),
        classLevel: effectiveClass,
        stream: effectiveStream as any,
        batchId: effectiveBatch,
        subjectId: effectiveSubjectId,
        subjectName: effectiveSubjectName,
        ...(effectiveSubjectFolderId ? { subjectFolderId: effectiveSubjectFolderId } : {}),
        ...(chapterFolderId ? { chapterFolderId } : {}),
        chapterTitle:
          chapterTitle.trim() ||
          matchedChapter?.name ||
          (Array.isArray((currentSubjectObj as any)?.chapters) ? (currentSubjectObj as any).chapters[0] : null) ||
          'General Curriculum',
        scheduledDate,
        scheduledStartAt: startIso,
        scheduledEndAt: endTimestamp,
        expectedDurationMinutes: Number(expectedDurationMinutes) || 60,
        classType: classType || 'Regular Lecture',
        recordingPreference: recordingPreference || 'record',
        studentAccess: studentAccess || 'batch',
        status: isDraft ? 'SCHEDULED' : 'SCHEDULED',
        mediaRoomId: newRoomId,
        ...(activeTeacherAssignment ? { assignmentId: activeTeacherAssignment.id } : {}),
        ...(preClassResources.length > 0 ? { preClassResources } : {}),
      });

      onClose();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to schedule live class. Please try again.');
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-11 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm text-slate-900 dark:text-white font-medium focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 transition';
  const labelClass =
    'block font-bold text-[11px] text-slate-600 dark:text-slate-300';

  const canSubmit = !saving && Boolean(title.trim()) && subjectVerification.status === 'accepted' && !isScheduledInPast;

  return (
    <div className="fixed inset-0 z-[130] flex flex-col bg-slate-50 dark:bg-[#060b16] text-slate-900 dark:text-slate-100 h-dvh overflow-hidden">
      {/* Full-Screen Dedicated Page Header (No App Navigation) */}
      <header className="shrink-0 h-14 px-3 sm:px-6 bg-white/95 dark:bg-[#0b1222]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              Schedule Live Class
            </h1>
            <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Select class, verify subject, link chapter folder, and set a future time slot
            </p>
          </div>
        </div>
        <div className="hidden md:flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
          <CalendarClock className="w-4 h-4 text-blue-500" />
          <span>{effectiveClassForFolders}</span>
        </div>
      </header>

      {/* Scrollable Full-Page Body */}
      <main className="flex-1 overflow-y-auto overscroll-contain">
        <div className="max-w-4xl mx-auto w-full px-3 sm:px-6 lg:px-8 py-5 sm:py-7 pb-28 space-y-5">
          {formError && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 rounded-2xl text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section 1: Class, Subject & Library Folder Cascade */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  1. Class, Subject &amp; Chapter
                </h2>
              </div>
              {activeTeacherAssignment && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>
                    {activeTeacherAssignment.subjectName} · {activeTeacherAssignment.classLevel}
                  </span>
                </span>
              )}
            </div>

            {/* Interactive Class Picker (Only assigned classes for multi-class teachers) */}
            <div className="space-y-1.5">
              <label className={labelClass}>
                Select Class <span className="text-rose-500">*</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(isTeacherScoped
                  ? availableTeacherClasses
                  : ['Class 9', 'Class 10', 'Class 11', 'Class 12']
                ).map((cls) => {
                  const active =
                    normalizeSubjectToken(effectiveClassForFolders) === normalizeSubjectToken(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      disabled={isTeacherScoped && availableTeacherClasses.length === 1}
                      onClick={() => handleClassSwitch(cls)}
                      className={`h-9 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:cursor-default whitespace-nowrap ${
                        active
                          ? 'bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                      }`}
                    >
                      {cls}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {/* If teacher has >1 subject assigned inside the same class */}
              {isTeacherScoped && assignmentsForSelectedClass.length > 1 ? (
                <div className="space-y-1">
                  <label className={labelClass}>Assigned Subject</label>
                  <select
                    value={activeTeacherAssignment?.id || ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedAssignmentId(nextId);
                      const found = assignmentsForSelectedClass.find((a) => a.id === nextId);
                      if (found) setSubjectInput(found.subjectName || '');
                      setSubjectFolderId('');
                      setChapterFolderId('');
                    }}
                    className={inputClass}
                  >
                    {assignmentsForSelectedClass.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.subjectName} ({a.stream || a.classLevel})
                      </option>
                    ))}
                  </select>
                </div>
              ) : isSenior || activeTeacherAssignment ? (
                <div className="space-y-1">
                  <label className={labelClass}>Stream</label>
                  <select
                    value={(activeTeacherAssignment?.stream as any) || stream}
                    disabled={Boolean(activeTeacherAssignment)}
                    onChange={(e) => setStream(e.target.value as any)}
                    className={`${inputClass} disabled:opacity-75 disabled:cursor-not-allowed`}
                  >
                    <option value="PCM">PCM (Math)</option>
                    <option value="PCB">PCB (Biology)</option>
                    <option value="PCMB">PCMB (Both)</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className={labelClass}>Batch</label>
                  <input
                    type="text"
                    value={batchId}
                    onChange={(e) => setBatchId(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}

              {/* Subject Verification Input */}
              <div className="space-y-1 sm:col-span-1 lg:col-span-2">
                <label className={labelClass}>
                  Subject Name (Type to Verify) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={subjectInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSubjectInput(val);
                    if (!activeTeacherAssignment) {
                      const matched = catalogSubjects.find(
                        (s) => subjectLabelsMatch(val, s.name) || subjectLabelsMatch(val, s.id)
                      );
                      if (matched) setSubjectId(matched.id);
                    }
                  }}
                  placeholder={
                    activeTeacherAssignment
                      ? `Type ${activeTeacherAssignment.subjectName} to confirm`
                      : 'e.g. Mathematics, Physics, Chemistry'
                  }
                  className={`${inputClass} ${
                    subjectVerification.status === 'accepted'
                      ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500'
                      : subjectVerification.status === 'rejected'
                        ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                        : ''
                  }`}
                />
              </div>
            </div>

            {/* Instant Accepted / Rejected Verification Line */}
            <div className="flex flex-wrap items-center gap-2 -mt-1">
              {subjectVerification.status === 'accepted' && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Accepted</span>
                  <span className="font-medium opacity-90">· {subjectVerification.reason}</span>
                </div>
              )}
              {subjectVerification.status === 'rejected' && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold text-xs">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Rejected</span>
                  <span className="font-medium opacity-90">· {subjectVerification.reason}</span>
                </div>
              )}
              {subjectVerification.status === 'idle' && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Type the subject name above to unlock scheduling.
                </p>
              )}
            </div>

            {/* Auto-Cascaded Subject Folder & Chapter Folder for Selected Class */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              <div className="space-y-1">
                <label className={labelClass}>
                  Library Subject Folder ({effectiveClassForFolders})
                </label>
                {activeTeacherAssignment ? (
                  visibleSubjectFolders.length > 0 ? (
                    <select
                      value={effectiveSubjectFolderId}
                      disabled
                      className={`${inputClass} opacity-85 cursor-not-allowed`}
                    >
                      {visibleSubjectFolders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full h-11 bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 flex items-center text-xs text-slate-500 dark:text-slate-400 truncate">
                      No {activeTeacherAssignment.subjectName} folder created for {effectiveClassForFolders}
                    </div>
                  )
                ) : (
                  <select
                    value={subjectFolderId}
                    onChange={(e) => {
                      setSubjectFolderId(e.target.value);
                      setChapterFolderId('');
                    }}
                    className={inputClass}
                  >
                    <option value="">Auto-match by subject name</option>
                    {visibleSubjectFolders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className={labelClass}>Library Chapter Folder</label>
                <select
                  value={chapterFolderId}
                  disabled={!effectiveSubjectFolderId || availableChapters.length === 0}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setChapterFolderId(nextId);
                    const ch = availableChapters.find((c) => c.id === nextId);
                    if (ch) setChapterTitle(ch.name);
                  }}
                  className={`${inputClass} disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  <option value="">
                    {availableChapters.length === 0 && effectiveSubjectFolderId
                      ? 'No chapters created yet'
                      : 'Select chapter (optional)'}
                  </option>
                  {availableChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Section 2: Lecture Details */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              2. Lecture Details
            </h2>

            <div className="space-y-1">
              <label className={labelClass}>
                Class Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Electromagnetic Induction & Lenz's Law"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className={labelClass}>Chapter / Topic Name</label>
                <input
                  type="text"
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder="e.g. Laws of Motion"
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className={labelClass}>Class Type</label>
                <select
                  value={classType}
                  onChange={(e) => setClassType(e.target.value as LiveClassType)}
                  className={inputClass}
                >
                  <option value="Regular Lecture">Regular Lecture</option>
                  <option value="Doubt Session">Doubt Session</option>
                  <option value="Revision Class">Revision Class</option>
                  <option value="Test Discussion">Test Discussion</option>
                  <option value="Special Lecture">Special Lecture</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className={labelClass}>Description / Learning Goals</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share key topics and problem-solving objectives for students..."
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white font-medium focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 transition resize-none"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <label className={labelClass}>Class Poster (Auto-picked by Subject, or upload custom)</label>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                <div className="relative w-full sm:w-44 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900 shrink-0 shadow-sm">
                  <img
                    src={resolveLiveClassPoster({
                      posterUrl: posterUrl || null,
                      subjectName:
                        activeTeacherAssignment?.subjectName ||
                        subjectVerification.matchedSubjectName ||
                        subjectInput ||
                        currentSubjectObj.name,
                      subjectId:
                        activeTeacherAssignment?.subjectId ||
                        subjectVerification.matchedSubjectId ||
                        currentSubjectObj.id,
                      classLevel: effectiveClassForFolders,
                    })}
                    alt="Live class poster preview"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 w-full space-y-2">
                  <input
                    ref={posterInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadPoster}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingPoster}
                      onClick={() => posterInputRef.current?.click()}
                      className="h-9 px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-sky-300 border border-blue-200 dark:border-blue-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {uploadingPoster ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{uploadingPoster ? 'Uploading...' : posterUrl ? 'Change Poster' : 'Upload Poster'}</span>
                    </button>
                    {posterUrl && (
                      <button
                        type="button"
                        onClick={() => setPosterUrl('')}
                        className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold cursor-pointer"
                      >
                        Use Auto Subject Poster
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={posterUrl}
                    onChange={(e) => setPosterUrl(e.target.value)}
                    placeholder="Or paste custom poster image URL (https://...)"
                    className="w-full h-9 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Section 3: Schedule Time & Recording */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              3. Date, Time &amp; Recording
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="space-y-1">
                <label className={labelClass}>
                  Date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  min={todayLocalStr}
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className={`${inputClass} ${isScheduledInPast ? 'border-rose-400 dark:border-rose-600' : ''}`}
                />
              </div>
              <div className="space-y-1">
                <label className={labelClass}>
                  Start Time <span className="text-rose-500">*</span>
                </label>
                <input
                  type="time"
                  required
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className={`${inputClass} ${isScheduledInPast ? 'border-rose-400 dark:border-rose-600' : ''}`}
                />
              </div>
              <div className="space-y-1">
                <label className={labelClass}>Duration</label>
                <select
                  value={expectedDurationMinutes}
                  onChange={(e) => setExpectedDurationMinutes(Number(e.target.value))}
                  className={inputClass}
                >
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                  <option value={120}>120 min</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className={labelClass}>Recording</label>
                <select
                  value={recordingPreference}
                  onChange={(e) => setRecordingPreference(e.target.value as 'record' | 'no_record')}
                  className={inputClass}
                >
                  <option value="record">Save Replay</option>
                  <option value="no_record">Live Only</option>
                </select>
              </div>
            </div>

            {isScheduledInPast && (
              <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Selected date &amp; time is in the past. Please choose a current or future slot.</span>
              </div>
            )}
          </section>

          {/* Section 4: Pre-Class Notes, PDFs & Links */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  4. Pre-Class Notes &amp; Slides (Optional)
                </h2>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.ppt,.pptx,.doc,.docx,.png,.jpg,.jpeg,.webp,image/*,application/pdf"
                onChange={handleUploadPreClassFiles}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingFile}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-sky-300 border border-blue-200 dark:border-blue-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {uploadingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{uploadingFile ? 'Uploading...' : 'Attach Files'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
              <input
                type="text"
                value={linkName}
                onChange={(e) => setLinkName(e.target.value)}
                placeholder="Resource title"
                className={inputClass}
              />
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className={inputClass}
              />
              <button
                type="button"
                onClick={handleAddPreClassLink}
                className="h-11 px-4 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Add Link</span>
              </button>
            </div>

            {preClassResources.length > 0 && (
              <div className="space-y-2">
                {preClassResources.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {item.name}
                      </span>
                      {item.fileSize ? (
                        <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {(item.fileSize / 1024 / 1024).toFixed(1)} MB
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPreClassResources((prev) => prev.filter((r) => r.id !== item.id))
                      }
                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg cursor-pointer shrink-0"
                      aria-label="Remove attachment"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Sticky Bottom Action Bar (Mobile Thumb Zone & Desktop Clear CTA) */}
      <footer className="shrink-0 bg-white/95 dark:bg-[#0b1222]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-3 pb-safe">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving || subjectVerification.status !== 'accepted' || isScheduledInPast}
              onClick={() => handleSubmit(true)}
              className="hidden sm:inline-flex h-11 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 transition cursor-pointer items-center"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => handleSubmit(false)}
              className="btn-edunova h-11 px-5 sm:px-6 rounded-xl text-xs sm:text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Scheduling...</span>
                </>
              ) : (
                <>
                  <Radio className="w-4 h-4" />
                  <span>Schedule Class</span>
                </>
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
