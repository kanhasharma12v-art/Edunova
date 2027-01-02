import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Upload,
  Video,
  AlertCircle,
  Loader2,
  Lock,
  CheckCircle2,
  Calendar,
  FolderOpen,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useManagedSubjects } from '../lib/subjectsStore';
import { SUBJECTS } from '../lib/constants';
import type { ChapterFolder, LiveClass, SubjectFolder, TeacherAssignment } from '../types';

interface UploadRecordingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: (created: LiveClass) => void;
  lockedAssignment?: TeacherAssignment | null;
  teacherAssignments?: TeacherAssignment[];
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
}

function normalizeToken(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function canonicalSubjectKey(val: string): string {
  const c = normalizeToken(val);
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
  const na = normalizeToken(a);
  const nb = normalizeToken(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ca = canonicalSubjectKey(na);
  const cb = canonicalSubjectKey(nb);
  if (ca && cb && ca === cb) return true;
  return na.length >= 3 && nb.length >= 3 && (na.includes(nb) || nb.includes(na));
}

function folderMatchesClass(classLevels: string[] | undefined, targetClass: string): boolean {
  if (!Array.isArray(classLevels) || classLevels.length === 0) return false;
  const tNorm = normalizeToken(targetClass);
  const tDigits = tNorm.match(/\b(\d{1,2})\b/)?.[1];
  return classLevels.some((lv) => {
    const lNorm = normalizeToken(lv);
    if (!lNorm) return false;
    if (lNorm === 'all' || lNorm === 'all classes') return true;
    if (lNorm === tNorm) return true;
    const lDigits = lNorm.match(/\b(\d{1,2})\b/)?.[1];
    return Boolean(tDigits && lDigits && tDigits === lDigits);
  });
}

function readVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.preload = 'metadata';
      const cleanup = () => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      };
      const timer = window.setTimeout(() => {
        cleanup();
        resolve(0);
      }, 4000);
      v.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : 0;
        cleanup();
        resolve(dur);
      };
      v.onerror = () => {
        window.clearTimeout(timer);
        cleanup();
        resolve(0);
      };
      v.src = url;
    } catch {
      resolve(0);
    }
  });
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export const UploadRecordingModal: React.FC<UploadRecordingModalProps> = ({
  isOpen,
  onClose,
  onUploaded,
  lockedAssignment,
  teacherAssignments = [],
  subjectFolders = [],
  chapterFolders = [],
}) => {
  const { userProfile, currentUser, sessionToken } = useAuth();
  const managedSubjects = useManagedSubjects();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveAssignments = useMemo(() => {
    if (Array.isArray(teacherAssignments) && teacherAssignments.length > 0) {
      return teacherAssignments;
    }
    return lockedAssignment ? [lockedAssignment] : [];
  }, [teacherAssignments, lockedAssignment]);

  const isTeacherScoped = effectiveAssignments.length > 0;
  const availableTeacherClasses = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const a of effectiveAssignments) {
      const raw = String(a.classLevel || '').trim();
      const k = normalizeToken(raw);
      if (raw && k && !seen.has(k)) {
        seen.add(k);
        out.push(raw);
      }
    }
    return out;
  }, [effectiveAssignments]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedClassLevel, setSelectedClassLevel] = useState(
    lockedAssignment?.classLevel || availableTeacherClasses[0] || 'Class 11'
  );
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    lockedAssignment?.id || effectiveAssignments[0]?.id || ''
  );
  const [stream, setStream] = useState<'PCM' | 'PCB' | 'PCMB'>(
    (lockedAssignment?.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM'
  );
  const [subjectId, setSubjectId] = useState(lockedAssignment?.subjectId || 'physics');
  const [subjectFolderId, setSubjectFolderId] = useState('');
  const [chapterFolderId, setChapterFolderId] = useState('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const subjectOptions = useMemo(() => {
    const base = managedSubjects.length > 0 ? managedSubjects : SUBJECTS;
    return base.map((s) => ({ id: s.id, name: s.name }));
  }, [managedSubjects]);

  const assignmentsForClass = useMemo(() => {
    if (!isTeacherScoped) return [];
    const targetNorm = normalizeToken(selectedClassLevel);
    return effectiveAssignments.filter((a) => normalizeToken(a.classLevel) === targetNorm);
  }, [isTeacherScoped, effectiveAssignments, selectedClassLevel]);

  const activeTeacherAssignment = useMemo(() => {
    if (!isTeacherScoped) return null;
    return (
      assignmentsForClass.find((a) => a.id === selectedAssignmentId) ||
      assignmentsForClass[0] ||
      effectiveAssignments[0] ||
      null
    );
  }, [isTeacherScoped, assignmentsForClass, selectedAssignmentId, effectiveAssignments]);

  const effectiveClassLevel = activeTeacherAssignment?.classLevel || selectedClassLevel;

  // Strictly filtered subject folders for the chosen class & subject
  const visibleSubjectFolders = useMemo(() => {
    if (activeTeacherAssignment) {
      return subjectFolders.filter((f) => {
        if (!folderMatchesClass(f.classLevels, activeTeacherAssignment.classLevel)) return false;
        const folderSubjId = String((f as { subjectId?: string }).subjectId || '');
        return (
          (folderSubjId && subjectLabelsMatch(folderSubjId, activeTeacherAssignment.subjectId)) ||
          subjectLabelsMatch(f.name, activeTeacherAssignment.subjectName) ||
          subjectLabelsMatch(f.name, activeTeacherAssignment.subjectId)
        );
      });
    }
    return subjectFolders.filter((f) => folderMatchesClass(f.classLevels, effectiveClassLevel));
  }, [subjectFolders, activeTeacherAssignment, effectiveClassLevel]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setProgressPct(0);
    setUploading(false);
    setTitle('');
    setDescription('');
    setSelectedFile(null);
    setDurationSec(0);
    setSubjectFolderId('');
    setChapterFolderId('');
    setChapterTitle('');
    const d = new Date();
    setScheduledDate(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    );
    const first = lockedAssignment || effectiveAssignments[0] || null;
    setSelectedClassLevel(first?.classLevel || 'Class 11');
    setSelectedAssignmentId(first?.id || '');
    setStream((first?.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM');
    setSubjectId(first?.subjectId || subjectOptions[0]?.id || 'physics');
  }, [isOpen, lockedAssignment?.id]);

  // Auto-select & lock matching subject folder whenever class/assignment changes
  useEffect(() => {
    if (!isOpen) return;
    if (activeTeacherAssignment) {
      setSelectedAssignmentId(activeTeacherAssignment.id);
      setStream((activeTeacherAssignment.stream as 'PCM' | 'PCB' | 'PCMB') || 'PCM');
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
    } else if (subjectFolderId && !visibleSubjectFolders.some((f) => f.id === subjectFolderId)) {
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

  const matchingChapterFolders = useMemo(
    () =>
      effectiveSubjectFolderId
        ? chapterFolders.filter((cf) => cf.subjectFolderId === effectiveSubjectFolderId)
        : [],
    [chapterFolders, effectiveSubjectFolderId]
  );

  if (!isOpen) return null;

  const handleClassSwitch = (nextClass: string) => {
    setSelectedClassLevel(nextClass);
    setSubjectFolderId('');
    setChapterFolderId('');
    setChapterTitle('');
    if (isTeacherScoped) {
      const nextMatches = effectiveAssignments.filter(
        (a) => normalizeToken(a.classLevel) === normalizeToken(nextClass)
      );
      if (nextMatches[0]) {
        setSelectedAssignmentId(nextMatches[0].id);
        setSubjectId(nextMatches[0].subjectId || 'physics');
      }
    }
  };

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    setError(null);
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|ogv)$/i.test(file.name);
    if (!isVideo) {
      setError('Please select a valid video file (MP4, WebM, MOV, or MKV).');
      return;
    }
    const maxBytes = 240 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError('Video file must be 240 MB or smaller.');
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(cleanName.slice(0, 120));
    }
    const dur = await readVideoDurationSeconds(file);
    setDurationSec(dur);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (uploading) return;
    if (!title.trim()) {
      setError('Please enter a lecture title.');
      return;
    }
    if (!selectedFile) {
      setError('Please choose a video file to upload.');
      return;
    }

    setUploading(true);
    setProgressPct(2);
    setError(null);

    try {
      let localTok = sessionToken || '';
      if (!localTok) {
        try {
          localTok = localStorage.getItem('edunova_session_token') || '';
        } catch {}
      }
      const idToken = !localTok && currentUser ? await currentUser.getIdToken().catch(() => null) : null;
      const bearer = localTok || idToken || '';
      const safeName = encodeURIComponent(selectedFile.name);
      const mime = selectedFile.type || 'video/mp4';

      const uploadData = await new Promise<{ url: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/upload/media-binary?folder=live_recordings&fileName=${safeName}`);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Content-Type', mime);
        if (bearer) xhr.setRequestHeader('Authorization', `Bearer ${bearer}`);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            setProgressPct(Math.max(5, Math.min(92, Math.round((ev.loaded / ev.total) * 90))));
          }
        };
        xhr.onload = () => {
          let json: any = {};
          try {
            json = JSON.parse(xhr.responseText || '{}');
          } catch {}
          if (xhr.status >= 200 && xhr.status < 300 && json?.url) {
            resolve({ url: String(json.url) });
          } else {
            reject(new Error(json?.error || `Video upload failed (HTTP ${xhr.status}).`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading video.'));
        xhr.send(selectedFile);
      });

      setProgressPct(95);

      const resolvedSubject = subjectOptions.find((s) => s.id === subjectId);
      const resolvedSubjectName =
        activeTeacherAssignment?.subjectName || resolvedSubject?.name || 'General';
      const resolvedClassLevel = activeTeacherAssignment?.classLevel || effectiveClassLevel;
      const selectedChapterFolder = chapterFolders.find((c) => c.id === chapterFolderId);
      const resolvedChapterTitle = chapterTitle.trim() || selectedChapterFolder?.name || '';
      const nowIso = new Date().toISOString();
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (bearer) headers.Authorization = `Bearer ${bearer}`;

      const saveRes = await fetch('/api/live/classes/upload-recording', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          id,
          title: title.trim(),
          description: description.trim(),
          classLevel: resolvedClassLevel,
          stream,
          subjectId: activeTeacherAssignment?.subjectId || subjectId,
          subjectName: resolvedSubjectName,
          subjectFolderId: effectiveSubjectFolderId || undefined,
          chapterFolderId: chapterFolderId || undefined,
          chapterTitle: resolvedChapterTitle,
          teacherId: activeTeacherAssignment?.teacherId || currentUser?.uid || userProfile?.id || 'faculty',
          teacherName: activeTeacherAssignment?.teacherName || userProfile?.displayName || currentUser?.displayName || 'Instructor',
          scheduledDate,
          recordingUrl: uploadData.url,
          recordingDurationSeconds: durationSec || undefined,
        }),
      });

      const saveJson = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok || !saveJson?.liveClass) {
        throw new Error(saveJson?.error || 'Could not publish uploaded recording.');
      }

      const created: LiveClass = saveJson.liveClass;

      // Sync recording metadata to Firestore cloud for instant cross-device visibility
      if (currentUser) {
        try {
          const cleanPayload = Object.fromEntries(
            Object.entries({
              ...created,
              videoUrl: created.recordingUrl,
              updatedAt: nowIso,
            }).filter(([, v]) => v !== undefined)
          );
          await setDoc(doc(db, 'liveClasses', created.id), cleanPayload, { merge: true });
        } catch {
          // Server storage already saved the recording permanently
        }
      }

      setProgressPct(100);
      onUploaded(created);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not upload recording. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const inputClass =
    'w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-sm text-slate-900 dark:text-white font-medium focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 transition';
  const labelClass = 'block text-[11px] font-bold text-slate-600 dark:text-slate-300';

  return (
    <div className="fixed inset-0 z-[130] flex flex-col bg-slate-50 dark:bg-[#060b16] text-slate-900 dark:text-slate-100 h-dvh overflow-hidden">
      {/* Full-Screen Header (No App Nav Bar) */}
      <header className="shrink-0 h-14 px-3 sm:px-6 bg-white/95 dark:bg-[#0b1222]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              Upload Recorded Lecture
            </h1>
            <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Choose class to auto-filter its subject &amp; created chapters
            </p>
          </div>
        </div>
        <Video className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0 hidden sm:block" />
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto overscroll-contain">
        <form
          onSubmit={handleSubmit}
          className="max-w-4xl mx-auto w-full px-3 sm:px-6 lg:px-8 py-5 sm:py-7 pb-28 space-y-5"
        >
          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-medium flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Video File Picker */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              1. Video File
            </h2>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/*"
              className="hidden"
              onChange={(e) => void handleFilePick(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className={`w-full rounded-2xl border-2 border-dashed p-5 sm:p-7 text-center transition cursor-pointer disabled:opacity-60 ${
                selectedFile
                  ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/25'
                  : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-slate-50/80 dark:bg-slate-800/40'
              }`}
            >
              {selectedFile ? (
                <div className="flex items-center justify-center gap-3 text-left">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatFileSize(selectedFile.size)}
                      {durationSec > 0 ? ` · ${Math.floor(durationSec / 60)}m ${durationSec % 60}s` : ''} · Tap to replace
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Upload className="w-7 h-7 text-blue-600 dark:text-sky-400 mx-auto" />
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Tap to choose video (MP4, WebM, MOV, MKV)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Up to 240 MB · Saved permanently and synced across devices
                  </p>
                </div>
              )}
            </button>
          </section>

          {/* 2. Class -> Subject -> Chapter Cascade */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  2. Class, Subject &amp; Chapter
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

            <div className="space-y-1.5">
              <label className={labelClass}>Select Class *</label>
              <div className="flex flex-wrap gap-1.5">
                {(isTeacherScoped
                  ? availableTeacherClasses
                  : ['Class 9', 'Class 10', 'Class 11', 'Class 12', 'Dropper']
                ).map((cls) => {
                  const active = normalizeToken(effectiveClassLevel) === normalizeToken(cls);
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="space-y-1">
                <label className={labelClass}>Subject *</label>
                {activeTeacherAssignment ? (
                  assignmentsForClass.length > 1 ? (
                    <select
                      value={activeTeacherAssignment.id}
                      onChange={(e) => {
                        setSelectedAssignmentId(e.target.value);
                        setSubjectFolderId('');
                        setChapterFolderId('');
                      }}
                      className={inputClass}
                    >
                      {assignmentsForClass.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.subjectName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled
                      value={activeTeacherAssignment.subjectName}
                      className={`${inputClass} opacity-80 cursor-not-allowed`}
                    />
                  )
                ) : (
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className={inputClass}
                  >
                    {subjectOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className={labelClass}>Subject Folder ({effectiveClassLevel})</label>
                {activeTeacherAssignment ? (
                  visibleSubjectFolders.length > 0 ? (
                    <select
                      value={effectiveSubjectFolderId}
                      disabled
                      className={`${inputClass} opacity-80 cursor-not-allowed`}
                    >
                      {visibleSubjectFolders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 flex items-center text-xs text-slate-500 dark:text-slate-400 truncate">
                      No folder for {effectiveClassLevel}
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
                    <option value="">Auto-match</option>
                    {visibleSubjectFolders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className={labelClass}>Chapter Folder</label>
                <select
                  value={chapterFolderId}
                  disabled={!effectiveSubjectFolderId || matchingChapterFolders.length === 0}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setChapterFolderId(nextId);
                    const ch = matchingChapterFolders.find((c) => c.id === nextId);
                    if (ch) setChapterTitle(ch.name);
                  }}
                  className={`${inputClass} disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  <option value="">
                    {matchingChapterFolders.length === 0 && effectiveSubjectFolderId
                      ? 'No chapters created yet'
                      : 'Select chapter (optional)'}
                  </option>
                  {matchingChapterFolders.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* 3. Lecture Details */}
          <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              3. Lecture Details
            </h2>

            <div className="space-y-1">
              <label className={labelClass}>Lecture Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Electrostatics Part 2 — Gauss Law"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className={labelClass}>Chapter Name</label>
                <input
                  type="text"
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder="e.g. Limits & Continuity"
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className={`${labelClass} flex items-center gap-1`}>
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Lecture Date</span>
                </label>
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className={labelClass}>Notes / Summary</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional key topics covered in this lecture..."
                className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
              />
            </div>

            {uploading && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs font-bold text-blue-700 dark:text-sky-300">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {progressPct >= 95 ? 'Publishing lecture...' : 'Uploading video...'}
                  </span>
                  <span className="tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </section>
        </form>
      </main>

      {/* Sticky Bottom Action Bar */}
      <footer className="shrink-0 bg-white/95 dark:bg-[#0b1222]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-3 pb-safe">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={uploading || !selectedFile || !title.trim()}
            onClick={() => void handleSubmit()}
            className="btn-edunova h-11 px-5 sm:px-6 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{uploading ? `Uploading ${progressPct}%` : 'Publish Recording'}</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
