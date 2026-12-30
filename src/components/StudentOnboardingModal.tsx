import React, { useState } from 'react';
import {
  GraduationCap,
  Sparkles,
  ArrowRight,
  User,
  BookOpen,
  Layers,
  AlertCircle,
  Loader2,
  CheckCircle,
  Camera,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface StudentOnboardingModalProps {
  onComplete: () => void;
}

export const StudentOnboardingModal: React.FC<StudentOnboardingModalProps> = ({ onComplete }) => {
  const { currentUser, userProfile, completeStudentOnboarding, authError, signOut } = useAuth();

  const [displayName, setDisplayName] = useState(
    userProfile?.displayName || currentUser?.displayName || ''
  );
  const [selectedClass, setSelectedClass] = useState<string>('12');
  const [selectedStream, setSelectedStream] = useState<'PCM' | 'PCB' | 'PCMB'>('PCM');
  const [photoURL, setPhotoURL] = useState<string>(
    userProfile?.photoURL || currentUser?.photoURL || ''
  );
  const [customAvatarSeed, setCustomAvatarSeed] = useState<string>('scholar');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Sync state if currentUser resolves after initial render
  React.useEffect(() => {
    if (!displayName && (currentUser?.displayName || userProfile?.displayName)) {
      setDisplayName(currentUser?.displayName || userProfile?.displayName || '');
    }
    if (!photoURL && (currentUser?.photoURL || userProfile?.photoURL)) {
      setPhotoURL(currentUser?.photoURL || userProfile?.photoURL || '');
    }
  }, [currentUser, userProfile]);

  const isSeniorSecondary = selectedClass === '11' || selectedClass === '12';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setFormError('Please enter your full name.');
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);

      const result = await completeStudentOnboarding({
        displayName: displayName.trim(),
        grade: `Class ${selectedClass}`,
        stream: isSeniorSecondary ? selectedStream : undefined,
        photoURL: photoURL || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(displayName || customAvatarSeed)}`,
      });

      if (!result.success) {
        setFormError(result.error || 'Failed to save student profile.');
        return;
      }

      onComplete();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to complete profile onboarding.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 edunova-canvas overflow-y-auto flex items-center justify-center p-4 sm:p-6 animate-page-enter">
      <div className="w-full max-w-lg glass-panel rounded-[30px] overflow-hidden p-6 sm:p-8 space-y-6 animate-slide-up my-auto">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl hero-edunova text-white flex items-center justify-center mx-auto mb-3">
            <GraduationCap className="w-7 h-7" />
          </div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Complete Student Profile
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            Select your class and stream to personalize live classes, doubts, and materials.
          </p>
        </div>

        {/* Form Error Notice */}
        {(formError || authError) && (
          <div className="p-3 bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 rounded-2xl text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError || authError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* 1. Student Name */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Full Name <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full h-11 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 rounded-2xl pl-4 pr-10 text-sm text-slate-900 dark:text-white font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 transition shadow-xs"
              />
              <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
            </div>
            {currentUser?.email && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Connected Google account:{' '}
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {currentUser.email}
                </span>
              </p>
            )}
          </div>

          {/* 2. Class Selection: 9, 10, 11, or 12 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Academic Class <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(['9', '10', '11', '12'] as const).map((cls) => (
                <button
                  type="button"
                  key={cls}
                  onClick={() => setSelectedClass(cls)}
                  className={`h-11 rounded-2xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center border active:scale-95 ${
                    selectedClass === cls
                      ? 'btn-edunova border-transparent'
                      : 'bg-white/80 dark:bg-slate-900/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-300 dark:hover:border-sky-500/40'
                  }`}
                >
                  <span>Class {cls}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Stream Selection: PCM, PCB, PCMB */}
          {isSeniorSecondary && (
            <div className="space-y-1.5 animate-slide-up">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Senior Secondary Stream <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'PCM', label: 'PCM', desc: 'Physics, Chem, Math' },
                  { id: 'PCB', label: 'PCB', desc: 'Physics, Chem, Bio' },
                  { id: 'PCMB', label: 'PCMB', desc: 'Math & Biology' },
                ].map((st) => (
                  <button
                    type="button"
                    key={st.id}
                    onClick={() => setSelectedStream(st.id as any)}
                    className={`p-3 rounded-2xl text-left border transition-all cursor-pointer active:scale-95 ${
                      selectedStream === st.id
                        ? 'bg-gradient-to-br from-sky-50 to-indigo-50 dark:from-blue-950/60 dark:to-violet-950/60 border-blue-500 dark:border-sky-400 text-blue-950 dark:text-sky-100 shadow-sm'
                        : 'bg-white/80 dark:bg-slate-900/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold">{st.label}</span>
                      {selectedStream === st.id && (
                        <CheckCircle className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5 line-clamp-1">
                      {st.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4. Optional Profile Image */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Profile Photo URL <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
                {photoURL ? (
                  <img src={photoURL} alt="Profile" referrerPolicy="no-referrer" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                ) : (
                  <User className="w-5 h-5 text-slate-400" />
                )}
              </div>
              <input
                type="url"
                value={photoURL}
                onChange={(e) => setPhotoURL(e.target.value)}
                placeholder="Paste avatar image URL or leave blank"
                className="flex-1 h-11 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 rounded-2xl px-3.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 transition shadow-xs"
              />
            </div>
          </div>

          {/* Submit Button */}
          <div className="pt-2 space-y-2">
            <button
              type="submit"
              disabled={submitting || !displayName.trim()}
              className="w-full h-12 px-4 rounded-2xl btn-edunova disabled:opacity-50 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving Profile...</span>
                </>
              ) : (
                <>
                  <span>Enter Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={signOut}
              className="w-full py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition text-center cursor-pointer"
            >
              Cancel and sign out
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
