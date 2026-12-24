import React, { useState } from 'react';
import {
  X,
  Calendar,
  Clock,
  BookOpen,
  Users,
  Video,
  Radio,
  Sparkles,
  Layers,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import { LiveClass, LiveClassType, StudentAccessScope, TeacherAssignment } from '../types';
import { SUBJECTS } from '../lib/constants';
import { useAuth } from '../context/AuthContext';

interface CreateLiveClassModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (classData: Omit<LiveClass, 'id' | 'createdAt' | 'updatedAt' | 'recordingStatus'> & { assignmentId?: string }) => Promise<void>;
  existingDraft?: Partial<LiveClass> | null;
  lockedAssignment?: TeacherAssignment | null;
}

export const CreateLiveClassModal: React.FC<CreateLiveClassModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  existingDraft,
  lockedAssignment,
}) => {
  const { userProfile, currentUser } = useAuth();

  // Form State (auto-filled and locked when lockedAssignment is present)
  const [title, setTitle] = useState(existingDraft?.title || '');
  const [description, setDescription] = useState(existingDraft?.description || '');
  const [classLevel, setClassLevel] = useState<string>(lockedAssignment?.classLevel || existingDraft?.classLevel || 'Class 12');
  const [stream, setStream] = useState<'PCM' | 'PCB' | 'PCMB'>(((lockedAssignment?.stream as any) || 'PCM'));
  const [batchId, setBatchId] = useState(lockedAssignment?.batchId || existingDraft?.batchId || 'Batch 2026 - Academic Scholars');
  const [subjectId, setSubjectId] = useState(lockedAssignment?.subjectId || existingDraft?.subjectId || 'physics');
  const [chapterTitle, setChapterTitle] = useState(existingDraft?.chapterTitle || '');

  // Tomorrow's date default
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultDateStr = tomorrow.toISOString().split('T')[0];

  const [scheduledDate, setScheduledDate] = useState(existingDraft?.scheduledDate || defaultDateStr);
  const [scheduledTime, setScheduledTime] = useState('17:00'); // 5:00 PM
  const [expectedDurationMinutes, setExpectedDurationMinutes] = useState<number>(60);
  const [classType, setClassType] = useState<LiveClassType>('Regular Lecture');
  const [recordingPreference, setRecordingPreference] = useState<'record' | 'no_record'>('record');
  const [studentAccess, setStudentAccess] = useState<StudentAccessScope>('batch');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!isOpen) return null;

  const currentSubjectObj = SUBJECTS.find((s) => s.id === subjectId) || SUBJECTS[0];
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
      const endTimestamp = new Date(new Date(startIso).getTime() + expectedDurationMinutes * 60 * 1000).toISOString();

      const newRoomId = `room-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;

      const effectiveClass = lockedAssignment?.classLevel || classLevel;
      const effectiveStream = lockedAssignment?.stream || (isSenior ? stream : null);
      const effectiveBatch = lockedAssignment?.batchId || batchId || 'Batch 2026 - Academic Scholars';
      const effectiveSubjectId = lockedAssignment?.subjectId || currentSubjectObj.id;
      const effectiveSubjectName = lockedAssignment?.subjectName || currentSubjectObj.name;

      await onSubmit({
        title: title.trim(),
        description: description.trim() || 'Comprehensive interactive academic masterclass on EduNova.',
        teacherId: currentUser?.uid || userProfile?.id || 'faculty-educator',
        teacherName: lockedAssignment?.teacherName || userProfile?.displayName || 'Faculty Educator',
        teacherAvatar: userProfile?.photoURL || null,
        classLevel: effectiveClass,
        stream: effectiveStream as any,
        batchId: effectiveBatch,
        subjectId: effectiveSubjectId,
        subjectName: effectiveSubjectName,
        chapterTitle: chapterTitle.trim() || currentSubjectObj.chapters[0] || 'General Curriculum',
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
      });

      onClose();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to schedule live class. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#0a192f]/70 backdrop-blur-sm animate-in fade-in overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl p-6 sm:p-8 space-y-6 my-auto max-h-[92vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shadow-xs">
              <Radio className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="font-black text-[#0a192f] text-base sm:text-lg">Schedule Live Class</h3>
              <p className="text-[11px] text-slate-500 font-medium">
                Create a high-definition interactive virtual classroom session
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error Notice */}
        {formError && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="space-y-4 text-xs text-[#0a192f]">
          {/* 1. Title & Description */}
          <div className="space-y-1.5">
            <label className="block font-bold uppercase tracking-wider text-[11px] text-slate-700">
              Class Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Electromagnetic Induction & Lenz's Law Masterclass"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-[#0a192f] font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block font-bold uppercase tracking-wider text-[11px] text-slate-700">
              Description / Learning Objectives
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what students will learn, problem solving goals, and materials needed..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-[#0a192f] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition"
            />
          </div>

          {/* 2. Grade, Stream & Subject (Locked when teacher has verified assignment) */}
          {lockedAssignment && (
            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">
                <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Locked to assignment: {lockedAssignment.subjectName} · {lockedAssignment.classLevel} ({lockedAssignment.stream}) · {lockedAssignment.batchId}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Class / Grade <span className="text-rose-500">*</span>
              </label>
              <select
                value={lockedAssignment?.classLevel || classLevel}
                disabled={Boolean(lockedAssignment)}
                onChange={(e) => setClassLevel(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-75 disabled:cursor-not-allowed"
              >
                <option value="Class 9">Class 9</option>
                <option value="Class 10">Class 10</option>
                <option value="Class 11">Class 11</option>
                <option value="Class 12">Class 12</option>
              </select>
            </div>

            {isSenior || lockedAssignment ? (
              <div className="space-y-1">
                <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                  Stream <span className="text-rose-500">*</span>
                </label>
                <select
                  value={(lockedAssignment?.stream as any) || stream}
                  disabled={Boolean(lockedAssignment)}
                  onChange={(e) => setStream(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-75 disabled:cursor-not-allowed"
                >
                  <option value="PCM">PCM (Math)</option>
                  <option value="PCB">PCB (Biology)</option>
                  <option value="PCMB">PCMB (Both)</option>
                </select>
              </div>
            ) : (
              <div className="space-y-1">
                <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                  Batch Code
                </label>
                <input
                  type="text"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-medium"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Subject <span className="text-rose-500">*</span>
              </label>
              <select
                value={lockedAssignment?.subjectId || subjectId}
                disabled={Boolean(lockedAssignment)}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  const sub = SUBJECTS.find((s) => s.id === e.target.value);
                  if (sub?.chapters[0]) setChapterTitle(sub.chapters[0]);
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-75 disabled:cursor-not-allowed"
              >
                {SUBJECTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {lockedAssignment && (
            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Batch (Locked)
              </label>
              <input
                type="text"
                value={lockedAssignment.batchId}
                disabled
                className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 cursor-not-allowed"
              />
            </div>
          )}

          {/* Chapter selection */}
          <div className="space-y-1">
            <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
              Chapter / Syllabus Topic
            </label>
            <input
              type="text"
              value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)}
              placeholder="e.g. Chapter 4: Laws of Motion & Friction"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium focus:bg-white focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* 3. Schedule Date, Start Time & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Start Time <span className="text-rose-500">*</span>
              </label>
              <input
                type="time"
                required
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Expected Duration
              </label>
              <select
                value={expectedDurationMinutes}
                onChange={(e) => setExpectedDurationMinutes(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-blue-600"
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
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Class Type
              </label>
              <select
                value={classType}
                onChange={(e) => setClassType(e.target.value as any)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-blue-600"
              >
                <option value="Regular Lecture">Regular Lecture</option>
                <option value="Doubt Session">Doubt Session</option>
                <option value="Revision Class">Revision Class</option>
                <option value="Test Discussion">Test Discussion</option>
                <option value="Special Lecture">Special Lecture</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-600">
                Recording Preference
              </label>
              <select
                value={recordingPreference}
                onChange={(e) => setRecordingPreference(e.target.value as any)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-blue-600"
              >
                <option value="record">Record Session for Replay</option>
                <option value="no_record">Live Only (No Recording)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Modal Footer Buttons per Section 3: SAVE DRAFT, SCHEDULE CLASS, CANCEL */}
        <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2.5 text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSubmit(true)}
            className="w-full sm:w-auto px-4 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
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
