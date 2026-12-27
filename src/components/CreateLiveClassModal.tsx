import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  X,
  Radio,
  AlertCircle,
  Loader2,
  Lock,
  Upload,
  FileText,
  Link2,
  Trash2,
  Paperclip,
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
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
}

export const CreateLiveClassModal: React.FC<CreateLiveClassModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  existingDraft,
  lockedAssignment,
  subjectFolders = [],
  chapterFolders = [],
}) => {
  const { userProfile, currentUser } = useAuth();

  // Form State (auto-filled and locked when lockedAssignment is present)
  const [title, setTitle] = useState(existingDraft?.title || '');
  const [description, setDescription] = useState(existingDraft?.description || '');
  const [classLevel, setClassLevel] = useState<string>(
    lockedAssignment?.classLevel || existingDraft?.classLevel || 'Class 12'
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
  const [subjectFolderId, setSubjectFolderId] = useState<string>(
    existingDraft?.subjectFolderId || ''
  );
  const [chapterFolderId, setChapterFolderId] = useState<string>(
    existingDraft?.chapterFolderId || ''
  );
  const [chapterTitle, setChapterTitle] = useState(existingDraft?.chapterTitle || '');

  // Tomorrow's date default
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultDateStr = tomorrow.toISOString().split('T')[0];

  const [scheduledDate, setScheduledDate] = useState(existingDraft?.scheduledDate || defaultDateStr);
  const [scheduledTime, setScheduledTime] = useState('17:00');
  const [expectedDurationMinutes, setExpectedDurationMinutes] = useState<number>(60);
  const [classType, setClassType] = useState<LiveClassType>('Regular Lecture');
  const [recordingPreference, setRecordingPreference] = useState<'record' | 'no_record'>('record');
  const [studentAccess] = useState<StudentAccessScope>('batch');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [preClassResources, setPreClassResources] = useState<PreClassAttachmentDraft[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    if (!existingDraft) {
      setTitle('');
      setDescription('');
      setClassLevel(lockedAssignment?.classLevel || 'Class 11');
      setStream((lockedAssignment?.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM');
      setBatchId(lockedAssignment?.batchId || 'Batch 2026 - Academic Scholars');
      setSubjectId(lockedAssignment?.subjectId || 'physics');
      setSubjectFolderId('');
      setChapterFolderId('');
      setChapterTitle('');
      const nextDay = new Date();
      nextDay.setDate(nextDay.getDate() + 1);
      setScheduledDate(nextDay.toISOString().split('T')[0]);
      setPreClassResources([]);
    }
  }, [isOpen, lockedAssignment?.id, lockedAssignment?.classLevel, lockedAssignment?.stream, lockedAssignment?.batchId, lockedAssignment?.subjectId, existingDraft]);

  const selectedSubjectFolder = useMemo(
    () => subjectFolders.find((f) => f.id === subjectFolderId) || null,
    [subjectFolders, subjectFolderId]
  );

  const availableChapters = useMemo(
    () =>
      subjectFolderId
        ? chapterFolders.filter((c) => c.subjectFolderId === subjectFolderId)
        : [],
    [chapterFolders, subjectFolderId]
  );

  if (!isOpen) return null;

  const handleUploadPreClassFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setFormError(null);
    setUploadingFile(true);
    try {
      const added: PreClassAttachmentDraft[] = [];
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
          headers: { 'Content-Type': 'application/json' },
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

  const managedSubjects = useManagedSubjects();
  const currentSubjectObj =
    managedSubjects.find((s) => s.id === subjectId) ||
    SUBJECTS.find((s) => s.id === subjectId) ||
    managedSubjects[0] ||
    SUBJECTS[0];
  const isSenior = classLevel === 'Class 11' || classLevel === 'Class 12';

  const handleSubmit = async (isDraft = false) => {
    if (!title.trim()) {
      setFormError('Class Title is required.');
      return;
    }
    if (!scheduledDate || !scheduledTime) {
      setFormError('Scheduled Date and Start Time are required.');
      return;
    }

    try {
      setSaving(true);
      setFormError(null);

      const startIso = new Date(`${scheduledDate}T${scheduledTime}:00`).toISOString();
      const endTimestamp = new Date(
        new Date(startIso).getTime() + expectedDurationMinutes * 60 * 1000
      ).toISOString();

      const newRoomId = `room-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const effectiveClass = lockedAssignment?.classLevel || classLevel;
      const effectiveStream = lockedAssignment?.stream || (isSenior ? stream : null);
      const effectiveBatch = lockedAssignment?.batchId || batchId || 'Batch 2026 - Academic Scholars';
      const effectiveSubjectId = lockedAssignment?.subjectId || currentSubjectObj.id;
      const effectiveSubjectName =
        lockedAssignment?.subjectName || selectedSubjectFolder?.name || currentSubjectObj.name;
      const matchedChapter = chapterFolders.find((c) => c.id === chapterFolderId);

      await onSubmit({
        title: title.trim(),
        description:
          description.trim() || 'Comprehensive interactive academic masterclass on EduNova.',
        teacherId: currentUser?.uid || userProfile?.id || 'faculty-educator',
        teacherName: lockedAssignment?.teacherName || userProfile?.displayName || 'Faculty Educator',
        teacherAvatar: userProfile?.photoURL || null,
        classLevel: effectiveClass,
        stream: effectiveStream as any,
        batchId: effectiveBatch,
        subjectId: effectiveSubjectId,
        subjectName: effectiveSubjectName,
        ...(subjectFolderId ? { subjectFolderId } : {}),
        ...(chapterFolderId ? { chapterFolderId } : {}),
        chapterTitle:
          chapterTitle.trim() ||
          matchedChapter?.name ||
          currentSubjectObj.chapters[0] ||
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
        ...(lockedAssignment ? { assignmentId: lockedAssignment.id } : {}),
        ...(preClassResources.length > 0 ? { preClassResources } : {}),
      });

      onClose();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to schedule live class. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-medium focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 transition';
  const labelClass =
    'block font-bold uppercase tracking-wider text-[10px] text-slate-600 dark:text-slate-400';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 sm:p-8 space-y-6 my-auto max-h-[92vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center border border-blue-100 dark:border-blue-900/60">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 dark:text-white text-base sm:text-lg">
                Schedule Live Class
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                Create an interactive classroom session linked to your Study Library
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error Notice */}
        {formError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 rounded-2xl text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="space-y-4 text-xs text-slate-900 dark:text-slate-100">
          {/* 1. Title & Description */}
          <div className="space-y-1.5">
            <label className="block font-bold uppercase tracking-wider text-[11px] text-slate-700 dark:text-slate-300">
              Class Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Electromagnetic Induction & Lenz's Law Masterclass"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block font-bold uppercase tracking-wider text-[11px] text-slate-700 dark:text-slate-300">
              Description / Learning Objectives
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what students will learn, problem solving goals, and materials needed..."
              className={inputClass}
            />
          </div>

          {/* 2. Grade, Stream & Subject */}
          {lockedAssignment && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200 flex items-center gap-2 font-bold">
              <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>
                Locked to assignment: {lockedAssignment.subjectName} · {lockedAssignment.classLevel}{' '}
                ({lockedAssignment.stream}) · {lockedAssignment.batchId}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className={labelClass}>
                Class / Grade <span className="text-rose-500">*</span>
              </label>
              <select
                value={lockedAssignment?.classLevel || classLevel}
                disabled={Boolean(lockedAssignment)}
                onChange={(e) => setClassLevel(e.target.value)}
                className={`${inputClass} disabled:opacity-75 disabled:cursor-not-allowed`}
              >
                <option value="Class 9">Class 9</option>
                <option value="Class 10">Class 10</option>
                <option value="Class 11">Class 11</option>
                <option value="Class 12">Class 12</option>
              </select>
            </div>

            {isSenior || lockedAssignment ? (
              <div className="space-y-1">
                <label className={labelClass}>
                  Stream <span className="text-rose-500">*</span>
                </label>
                <select
                  value={(lockedAssignment?.stream as any) || stream}
                  disabled={Boolean(lockedAssignment)}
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
                <label className={labelClass}>Batch Code</label>
                <input
                  type="text"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            <div className="space-y-1">
              <label className={labelClass}>
                Subject <span className="text-rose-500">*</span>
              </label>
              <select
                value={lockedAssignment?.subjectId || subjectId}
                disabled={Boolean(lockedAssignment)}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  const sub = SUBJECTS.find((s) => s.id === e.target.value);
                  if (sub?.chapters[0] && !chapterTitle) setChapterTitle(sub.chapters[0]);
                }}
                className={`${inputClass} disabled:opacity-75 disabled:cursor-not-allowed`}
              >
                {managedSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional Study Library Folder Linking so recordings auto-appear under Chapter Lectures */}
          {subjectFolders.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
              <div className="space-y-1">
                <label className={labelClass}>Library Subject Folder</label>
                <select
                  value={subjectFolderId}
                  onChange={(e) => {
                    setSubjectFolderId(e.target.value);
                    setChapterFolderId('');
                  }}
                  className={inputClass}
                >
                  <option value="">Auto-match by subject name</option>
                  {subjectFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className={labelClass}>Library Chapter Folder</label>
                <select
                  value={chapterFolderId}
                  disabled={!subjectFolderId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setChapterFolderId(nextId);
                    const ch = chapterFolders.find((c) => c.id === nextId);
                    if (ch) setChapterTitle(ch.name);
                  }}
                  className={`${inputClass} disabled:opacity-60`}
                >
                  <option value="">Select chapter (optional)</option>
                  {availableChapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {lockedAssignment && (
            <div className="space-y-1">
              <label className={labelClass}>Batch (Locked)</label>
              <input
                type="text"
                value={lockedAssignment.batchId}
                disabled
                className="w-full bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-not-allowed"
              />
            </div>
          )}

          {/* Chapter title free text */}
          <div className="space-y-1">
            <label className={labelClass}>Chapter / Syllabus Topic</label>
            <input
              type="text"
              value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)}
              placeholder="e.g. Laws of Motion & Friction"
              className={inputClass}
            />
          </div>

          {/* 3. Schedule Date, Start Time & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label className={labelClass}>
                Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className={inputClass}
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
                className={inputClass}
              />
            </div>

            <div className="space-y-1">
              <label className={labelClass}>Expected Duration</label>
              <select
                value={expectedDurationMinutes}
                onChange={(e) => setExpectedDurationMinutes(Number(e.target.value))}
                className={inputClass}
              >
                <option value={30}>30 Minutes</option>
                <option value={45}>45 Minutes</option>
                <option value={60}>60 Minutes (1 Hour)</option>
                <option value={90}>90 Minutes (1.5 Hours)</option>
                <option value={120}>120 Minutes (2 Hours)</option>
              </select>
            </div>
          </div>

          {/* 4. Class Type & Recording Preference */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className={labelClass}>Class Type</label>
              <select
                value={classType}
                onChange={(e) => setClassType(e.target.value as any)}
                className={inputClass}
              >
                <option value="Regular Lecture">Regular Lecture</option>
                <option value="Doubt Session">Doubt Session</option>
                <option value="Revision Class">Revision Class</option>
                <option value="Test Discussion">Test Discussion</option>
                <option value="Special Lecture">Special Lecture</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className={labelClass}>Recording Preference</label>
              <select
                value={recordingPreference}
                onChange={(e) => setRecordingPreference(e.target.value as any)}
                className={inputClass}
              >
                <option value="record">Record Session for Replay</option>
                <option value="no_record">Live Only (No Recording)</option>
              </select>
            </div>
          </div>

          {/* 5. Pre-Class Notes, PDFs & Slides */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-700 dark:text-slate-300">
                  Pre-Class Notes & Slides (Optional)
                </label>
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
                className="px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {uploadingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{uploadingFile ? 'Uploading...' : 'Attach Files'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Upload PDFs, images, or notes before class starts. They will be ready inside the Live
              Classroom and Digital Whiteboard.
            </p>

            <div className="flex flex-col sm:flex-row gap-1.5">
              <input
                type="text"
                value={linkName}
                onChange={(e) => setLinkName(e.target.value)}
                placeholder="Note title (optional link)"
                className={`flex-1 ${inputClass}`}
              />
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className={`flex-1 ${inputClass}`}
              />
              <button
                type="button"
                onClick={handleAddPreClassLink}
                className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0"
              >
                <Link2 className="w-3 h-3" />
                <span>Add Link</span>
              </button>
            </div>

            {preClassResources.length > 0 && (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {preClassResources.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {item.name}
                      </span>
                      {item.fileSize ? (
                        <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                          {(item.fileSize / 1024 / 1024).toFixed(1)} MB
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPreClassResources((prev) => prev.filter((r) => r.id !== item.id))
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg cursor-pointer shrink-0"
                      title="Remove attachment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSubmit(true)}
            className="w-full sm:w-auto px-4 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer"
          >
            Save Draft
          </button>

          <button
            type="button"
            disabled={saving || !title.trim()}
            onClick={() => handleSubmit(false)}
            className="w-full sm:w-auto px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl shadow-md shadow-blue-600/20 transition flex items-center justify-center gap-1.5 cursor-pointer"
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
    </div>
  );
};
