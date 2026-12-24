import React, { useState } from 'react';
import { X, Camera, Upload, Check, AlertCircle, Loader2, Sparkles, Image as ImageIcon, BookOpen } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SUBJECTS } from '../lib/constants';
import { uploadMedia } from '../lib/storage';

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
  initialMode?: 'type' | 'upload';
}

export const AskDoubtModal: React.FC<AskDoubtModalProps> = ({
  isOpen,
  onClose,
  onSubmitDoubt,
  initialMode = 'type',
}) => {
  const { userProfile } = useAuth();
  const [subjectId, setSubjectId] = useState<string>(SUBJECTS[0].id);
  const [classLevel, setClassLevel] = useState<string>(userProfile?.grade || 'Class 11');
  const [stream, setStream] = useState<string>(String(userProfile?.stream || 'PCM'));
  const [batchId, setBatchId] = useState<string>('JEE 2027');
  const [chapterTitle, setChapterTitle] = useState<string>(SUBJECTS[0].chapters[0] || '');
  const [topicTitle, setTopicTitle] = useState<string>('');
  const [questionText, setQuestionText] = useState<string>('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const currentSubject = SUBJECTS.find((s) => s.id === subjectId) || SUBJECTS[0];

  const handleSubjectChange = (newSubjectId: string) => {
    setSubjectId(newSubjectId);
    const sub = SUBJECTS.find((s) => s.id === newSubjectId);
    if (sub && sub.chapters.length > 0) {
      setChapterTitle(sub.chapters[0]);
    } else {
      setChapterTitle('');
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 15 * 1024 * 1024) {
        setErrorMessage('Image size exceeds 15MB limit. Please choose a smaller photo.');
        return;
      }
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
      setErrorMessage(null);
    }
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    setImagePreview(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionText.trim() && !imageFile) {
      setErrorMessage('Please provide your problem statement or attach a question photo.');
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      let questionImageUrl: string | null = null;

      if (imageFile) {
        const path = `question-images/${userProfile?.id || 'guest'}_${Date.now()}_${imageFile.name}`;
        questionImageUrl = await uploadMedia(imageFile, path, (progress) => {
          setUploadProgress(progress);
        });
      }

      await onSubmitDoubt({
        subjectId: currentSubject.id,
        subjectName: currentSubject.name,
        classLevel,
        stream,
        batchId: batchId.trim() || 'All',
        chapterTitle,
        topicTitle: topicTitle.trim() || 'General Problem',
        questionText: questionText.trim() || 'Please see the attached question problem image.',
        questionImageUrl,
      });

      setQuestionText('');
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-3xl w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200 p-6 sm:p-7 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>Submit Academic Doubt</span>
              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full uppercase tracking-wider">
                Teacher Verified
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Assigned to certified faculty educators for video & text solutions</p>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Subject & Chapter Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {SUBJECTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Syllabus Chapter</label>
              {currentSubject.chapters.length > 0 ? (
                <select
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 truncate"
                >
                  <option value="">Select chapter...</option>
                  {currentSubject.chapters.map((chap) => (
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
                  placeholder="Enter chapter name (e.g. Unit 1)..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>
          </div>

          {/* Class, Stream & Batch routing metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Class</label>
              <select
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="Class 9">Class 9</option>
                <option value="Class 10">Class 10</option>
                <option value="Class 11">Class 11</option>
                <option value="Class 12">Class 12</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Stream</label>
              <select
                value={stream}
                onChange={(e) => setStream(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900"
              >
                <option value="PCM">PCM</option>
                <option value="PCB">PCB</option>
                <option value="PCMB">PCMB</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Batch</label>
              <input
                type="text"
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                placeholder="e.g. JEE 2027"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900"
              />
            </div>
          </div>

          {/* Optional Sub-Topic / Specific Exercise */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Specific Concept / Exercise <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Kirchhoff's Second Law, Exercise 3.12, Question 4"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400"
            />
          </div>

          {/* Question Text */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Problem Description / Question
            </label>
            <textarea
              rows={4}
              placeholder="Describe what you are trying to solve, state where you got stuck, or transcribe the problem text..."
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400 resize-none font-sans leading-relaxed"
            />
          </div>

          {/* Question Photo Attachment */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
              <span>Question Photo / Schematic Diagram</span>
              <span className="text-[10px] text-slate-400 font-normal">JPG, PNG, WEBP up to 15MB</span>
            </label>

            {imagePreview ? (
              <div className="relative rounded-2xl overflow-hidden border border-indigo-300 bg-slate-900/5 group">
                <img
                  src={imagePreview}
                  alt="Question Preview"
                  className="w-full max-h-52 object-contain rounded-2xl"
                />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="absolute top-2 right-2 p-1.5 bg-rose-600 text-white rounded-full shadow hover:bg-rose-700 transition"
                  title="Remove Image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-indigo-500 rounded-2xl p-5 bg-slate-50 hover:bg-indigo-50/20 cursor-pointer transition">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mb-1.5 shadow-2xs">
                  <Camera className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-900">Upload or Snap Question Diagram</span>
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
              <div className="flex justify-between text-[11px] text-indigo-700 font-semibold">
                <span>Uploading question image...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (!questionText.trim() && !imageFile)}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-bold text-xs rounded-xl shadow-md shadow-indigo-600/20 transition flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Submitting Question...</span>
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
    </div>
  );
};
