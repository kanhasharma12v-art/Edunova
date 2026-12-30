import React, { useMemo, useState, useEffect } from 'react';
import {
  ArrowLeft,
  X,
  Camera,
  AlertCircle,
  Loader2,
  Sparkles,
  CheckCircle2,
  GraduationCap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { matchesStudentClass } from '../lib/constants';
import { filterSubjectsForStudent, useManagedSubjects } from '../lib/subjectsStore';
import { useDebounce } from '../hooks/useDebounce';
import { uploadMedia } from '../lib/storage';
import { convertImageFileToWebP } from '../lib/imageOptimizer';
import { ChapterFolder, SubjectFolder } from '../types';

interface AskDoubtModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitDoubt: (doubtData: {
    subjectId: string;
    subjectName: string;
    classLevel: string;
    stream: string;
    batchId: string;
    chapterTitle: string;
    topicTitle: string;
    questionText: string;
    questionImageUrl: string | null;
  }) => Promise<void>;
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
  initialMode?: 'type' | 'upload';
}

interface AvailableSubjectEntry {
  id: string;
  name: string;
  chapters: string[];
}

export const AskDoubtModal: React.FC<AskDoubtModalProps> = ({
  isOpen,
  onClose,
  onSubmitDoubt,
  subjectFolders = [],
  chapterFolders = [],
}) => {
  const { userProfile, role } = useAuth();
  const isStudent = role === 'student';
  const defaultClass = userProfile?.grade || 'Class 11';

  const [subjectInput, setSubjectInput] = useState<string>('');
  const [classLevel, setClassLevel] = useState<string>(defaultClass);
  const [stream, setStream] = useState<string>(String(userProfile?.stream || 'PCM'));
  const [batchId, setBatchId] = useState<string>('JEE 2027');
  const [chapterTitle, setChapterTitle] = useState<string>('');
  const [topicTitle, setTopicTitle] = useState<string>('');
  const [questionText, setQuestionText] = useState<string>('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && userProfile?.grade) {
      setClassLevel(userProfile.grade);
    }
    if (isOpen && userProfile?.stream) {
      setStream(String(userProfile.stream));
    }
  }, [isOpen, userProfile?.grade, userProfile?.stream]);

  const managedSubjects = useManagedSubjects();
  const debouncedSubjectInput = useDebounce(subjectInput, 400);

  // Build available subjects strictly for the active class (admin-controlled visibility + class-matching folders)
  const availableSubjects = useMemo<AvailableSubjectEntry[]>(() => {
    const map = new Map<string, AvailableSubjectEntry>();

    // First include explicit admin/teacher-created subject folders matching this class
    for (const folder of subjectFolders) {
      if (!matchesStudentClass(folder.classLevels, classLevel, { allowUnscoped: false })) {
        continue;
      }
      const key = folder.name.trim().toLowerCase();
      if (!key) continue;
      const folderChapters = chapterFolders
        .filter((c) => c.subjectFolderId === folder.id)
        .map((c) => c.name);
      map.set(key, {
        id: folder.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || folder.id,
        name: folder.name.trim(),
        chapters: folderChapters,
      });
    }

    // Include admin-managed subjects strictly visible for this student's class
    const allowedManaged = isStudent
      ? filterSubjectsForStudent(managedSubjects, classLevel)
      : managedSubjects;

    for (const s of allowedManaged) {
      const key = s.name.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, { id: s.id, name: s.name, chapters: [...(s.chapters || [])] });
      }
    }

    return Array.from(map.values());
  }, [subjectFolders, chapterFolders, classLevel, managedSubjects, isStudent]);

  const normalizedInput = subjectInput.trim().toLowerCase();
  const debouncedNormalized = debouncedSubjectInput.trim().toLowerCase();
  const matchedSubject = useMemo<AvailableSubjectEntry | null>(() => {
    if (!normalizedInput) return null;
    const exact = availableSubjects.find(
      (s) => s.name.trim().toLowerCase() === normalizedInput || s.id.toLowerCase() === normalizedInput
    );
    if (exact) return exact;
    // Allow standard shorthand aliases
    if (normalizedInput === 'math' || normalizedInput === 'maths') {
      return availableSubjects.find((s) => s.id === 'mathematics' || s.name.toLowerCase() === 'mathematics') || null;
    }
    if (normalizedInput === 'cs' || normalizedInput === 'comp sci') {
      return availableSubjects.find((s) => s.id === 'computer-science' || s.name.toLowerCase().includes('computer')) || null;
    }
    return null;
  }, [availableSubjects, normalizedInput]);

  // Only show invalid warning after the user pauses typing (debounce) so partial words never flash errors
  const isSubjectInvalid =
    debouncedNormalized.length > 0 &&
    debouncedNormalized === normalizedInput &&
    !matchedSubject;

  if (!isOpen) return null;

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 15 * 1024 * 1024) {
        setErrorMessage('Image size exceeds 15MB limit. Please choose a smaller photo.');
        return;
      }
      setErrorMessage(null);
      const optimized = await convertImageFileToWebP(file, { quality: 0.82, maxDimension: 1800 });
      setImageFile(optimized.file);
      setImagePreview(optimized.dataUrl);
    }
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    setImagePreview(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Personal doubt routed strictly to authenticated faculty teacher
    if (!subjectInput.trim()) {
      setErrorMessage('Please type the subject name.');
      return;
    }
    if (!matchedSubject) {
      setErrorMessage('Subject not available');
      return;
    }
    if (!questionText.trim() && !imageFile) {
      setErrorMessage('Please provide your problem statement or attach a question photo.');
      return;
    }

    try {
      setIsSubmitting(true);
      let questionImageUrl: string | null = null;

      if (imageFile) {
        const path = `question-images/${userProfile?.id || 'guest'}_${Date.now()}_${imageFile.name}`;
        questionImageUrl = await uploadMedia(imageFile, path, (progress) => {
          setUploadProgress(progress);
        });
      }

      await onSubmitDoubt({
        subjectId: matchedSubject.id,
        subjectName: matchedSubject.name,
        classLevel,
        stream,
        batchId: batchId.trim() || 'All',
        chapterTitle: chapterTitle.trim() || 'General',
        topicTitle: topicTitle.trim() || 'General Problem',
        questionText: questionText.trim() || 'Please see the attached question problem image.',
        questionImageUrl,
      });

      setQuestionText('');
      setSubjectInput('');
      setChapterTitle('');
      setTopicTitle('');
      setImageFile(null);
      setImagePreview(null);
      onClose();
    } catch (err: any) {
      console.error('Error submitting doubt:', err);
      setErrorMessage(err?.message || 'Failed to submit doubt. Please retry.');
    } finally {
      setIsSubmitting(false);
      setUploadProgress(0);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] edunova-canvas text-slate-900 dark:text-slate-100 overflow-y-auto animate-page-enter">
      {/* Sticky Dedicated Page Header */}
      <header className="sticky top-0 z-20 glass-bar pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Back"
              className="w-10 h-10 rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.24)] flex items-center justify-center text-slate-700 dark:text-violet-100 hover:text-[#5b18e8] transition cursor-pointer shrink-0 press-spring"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                Ask a Doubt
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-violet-200/70 truncate">
                Sent directly to your verified subject teacher
              </p>
            </div>
          </div>

          <span className="text-[11px] font-semibold text-[#5b18e8] dark:text-violet-300 whitespace-nowrap shrink-0 hidden sm:inline">
            Faculty Desk
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-16">
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Primary Form */}
          <div className="lg:col-span-8 glass-panel rounded-[26px] p-5 sm:p-7 space-y-5">
            {errorMessage && (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
          {/* Free-text Subject with live validation & Chapter */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Subject Name *
              </label>
              <input
                type="text"
                value={subjectInput}
                onChange={(e) => {
                  setSubjectInput(e.target.value);
                  if (errorMessage === 'Subject not available') setErrorMessage(null);
                }}
                placeholder="Type subject (e.g. Physics)"
                className={`w-full bg-slate-50 dark:bg-slate-800 border rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 transition ${
                  isSubjectInvalid
                    ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                    : matchedSubject
                    ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-indigo-500'
                }`}
              />
              {isSubjectInvalid && (
                <p className="mt-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Subject not available</span>
                </p>
              )}
              {matchedSubject && (
                <p className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Accepted: {matchedSubject.name}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Syllabus Chapter</label>
              {matchedSubject && matchedSubject.chapters.length > 0 ? (
                <select
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 truncate"
                >
                  <option value="">Select chapter...</option>
                  {matchedSubject.chapters.map((chap) => (
                    <option key={chap} value={chap}>
                      {chap}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder="Enter chapter name..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>
          </div>

          {/* Class, Stream & Batch routing metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Class</label>
              {isStudent ? (
                <div className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                  {classLevel}
                </div>
              ) : (
                <select
                  value={classLevel}
                  onChange={(e) => setClassLevel(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  <option value="Class 9">Class 9</option>
                  <option value="Class 10">Class 10</option>
                  <option value="Class 11">Class 11</option>
                  <option value="Class 12">Class 12</option>
                </select>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Stream</label>
              <select
                value={stream}
                onChange={(e) => setStream(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="PCM">PCM</option>
                <option value="PCB">PCB</option>
                <option value="PCMB">PCMB</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Batch</label>
              <input
                type="text"
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                placeholder="e.g. JEE 2027"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Optional Sub-Topic / Specific Exercise */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Specific Concept / Exercise <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Kirchhoff's Second Law, Exercise 3.12, Question 4"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400"
            />
          </div>

          {/* Question Text */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Problem Description / Question
            </label>
            <textarea
              rows={4}
              placeholder="Describe what you are trying to solve, state where you got stuck, or transcribe the problem text..."
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400 resize-none font-sans leading-relaxed"
            />
          </div>

          {/* Question Photo Attachment */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
              <span>Question Photo / Schematic Diagram</span>
              <span className="text-[10px] text-slate-400 font-normal">JPG, PNG, WEBP up to 15MB</span>
            </label>

            {imagePreview ? (
              <div className="relative rounded-2xl overflow-hidden border border-indigo-300 dark:border-indigo-700 bg-slate-900/5 dark:bg-slate-950/50 group">
                <img
                  src={imagePreview}
                  alt="Question Preview"
                  className="w-full max-h-52 object-contain rounded-2xl"
                />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="absolute top-2 right-2 p-1.5 bg-rose-600 text-white rounded-full shadow hover:bg-rose-700 transition cursor-pointer"
                  title="Remove Image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 rounded-2xl p-5 bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50/20 dark:hover:bg-indigo-950/20 cursor-pointer transition">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-1.5 shadow-2xs">
                  <Camera className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-900 dark:text-white">Upload or Snap Question Diagram</span>
                <span className="text-[10px] text-slate-400 mt-0.5">High clarity diagram enables faster video solutions</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {/* Upload Progress Bar if submitting media */}
          {isSubmitting && uploadProgress > 0 && uploadProgress < 100 && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold tabular-nums">
                <span>Uploading question image...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-indigo-100 dark:bg-indigo-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-violet-100/70 dark:border-violet-500/15">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-9 px-4 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !matchedSubject || (!questionText.trim() && !imageFile)}
              className="h-9 px-5 disabled:opacity-50 btn-edunova text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Submit to Teachers</span>
                </>
              )}
            </button>
          </div>
            </form>
          </div>

          {/* Right Helpful Routing Guide */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="glass-panel rounded-[26px] p-5 space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-[#efeaff] dark:bg-violet-950/70 text-[#6d1cf5] dark:text-violet-300 flex items-center justify-center">
                <GraduationCap className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Verified Faculty Review
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Every doubt is routed straight to the assigned teacher for your class and subject so you get clear step-by-step text or video solutions.
              </p>
              <div className="pt-2 border-t border-violet-100/70 dark:border-violet-500/15 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <p>· Clear photo lighting speeds up faculty answers.</p>
                <p>· Add chapter & question number for exact textbook context.</p>
                <p>· Need instant help? Open AI Tutor from the home dock.</p>
              </div>
            </div>

            {availableSubjects.length > 0 && (
              <div className="glass-panel rounded-[26px] p-5 space-y-2.5">
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Available Subjects ({classLevel})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {availableSubjects.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setSubjectInput(sub.name);
                        if (errorMessage === 'Subject not available') setErrorMessage(null);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        matchedSubject?.id === sub.id
                          ? 'btn-edunova text-white'
                          : 'bg-violet-50 dark:bg-violet-950/50 text-[#5b18e8] dark:text-violet-200 hover:bg-violet-100 dark:hover:bg-violet-900/50'
                      }`}
                    >
                      {sub.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
};
