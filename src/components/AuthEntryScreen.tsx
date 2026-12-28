import React, { useMemo, useState } from 'react';
import {
  GraduationCap,
  ArrowRight,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Sparkles,
  Radio,
  HelpCircle,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { UserRole } from '../types';
import auth3dImg from '../assets/images/edunova_auth_3d_1797853636087.jpg';

interface AuthEntryScreenProps {
  onSuccess: (role: UserRole) => void;
}

export const AuthEntryScreen: React.FC<AuthEntryScreenProps> = ({ onSuccess }) => {
  const {
    continueWithCode,
    signInWithGoogle,
    enterAdminAsOwner,
    authError,
    clearAuthError,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<{ title: string; body: string } | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Invisible owner-only recovery trigger via URL query (?recovery=1), never shown in normal UI
  const isRecoveryMode = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('recovery') === '1';
    } catch {
      return false;
    }
  }, []);

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned || submitting) return;

    setSubmitting(true);
    setScreenError(null);
    clearAuthError();

    try {
      const result = await continueWithCode(cleaned);
      if (result.success && result.role) {
        setCode('');
        onSuccess(result.role);
      } else {
        setScreenError(result.error || 'Invalid access code.');
      }
    } catch (err: any) {
      setScreenError(err?.message || 'Unable to verify right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOwnerRecovery = async () => {
    if (googleLoading) return;
    setGoogleLoading(true);
    setScreenError(null);
    clearAuthError();
    try {
      const result = await signInWithGoogle();
      if (result.success) {
        const adminRes = await enterAdminAsOwner();
        if (adminRes.success) {
          onSuccess('admin');
        } else {
          setScreenError(adminRes.error || 'This account is not authorized as an administrator.');
        }
      } else if (result.error) {
        setScreenError(result.error);
      }
    } catch (err: any) {
      setScreenError(err?.message || 'Unable to continue.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const activeError = screenError || authError;

  return (
    <div className="min-h-screen edunova-canvas text-slate-900 dark:text-slate-100 grid lg:grid-cols-12 transition-colors overflow-x-hidden">
      {/* LEFT: Luminous 3D Glass Visual Showcase */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative overflow-hidden p-8 xl:p-12 items-stretch">
        <div className="relative w-full rounded-[34px] overflow-hidden shadow-[0_30px_70px_-20px_rgba(78,107,245,0.48)] border border-white/40 flex flex-col justify-between">
          <img
            src={auth3dImg}
            alt="EduNova learning workspace"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#1a2266]/88 via-[#26378c]/20 to-[#1e3a8a]/18"
          />

          <div className="relative z-10 p-8 xl:p-10 flex items-center justify-between">
            <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#131d52]/65 backdrop-blur-md border border-white/30 shadow-lg">
              <div className="w-9 h-9 rounded-xl bg-white text-blue-600 flex items-center justify-center shadow-sm">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <p className="font-extrabold text-base tracking-tight text-white leading-none">EduNova</p>
                <p className="text-[11px] font-medium text-sky-100 mt-1 leading-none">Learn · Solve · Grow</p>
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#131d52]/65 backdrop-blur-md border border-white/30 text-[11px] font-semibold text-white">
              <Sparkles className="w-3.5 h-3.5 text-sky-200" />
              <span>Next-Gen Study Hub</span>
            </div>
          </div>

          <div className="relative z-10 p-8 xl:p-10 space-y-6 text-white">
            <div className="max-w-lg space-y-2.5">
              <h1 className="text-3xl xl:text-[40px] font-extrabold tracking-tight leading-[1.12] drop-shadow-sm">
                Your smart classroom, AI tutor &amp; doubt hub in one place.
              </h1>
              <p className="text-sm xl:text-[15px] text-sky-100/90 leading-relaxed max-w-md">
                Join interactive live classes, revise with recordings, and master chapters with flashcards, quizzes &amp; instant explanations.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3.5">
              {[
                { icon: Radio, title: 'Live Classes', desc: 'HD video & whiteboard' },
                { icon: HelpCircle, title: 'Instant Doubts', desc: 'Quick academic help' },
                { icon: Sparkles, title: 'AI Companion', desc: 'Quizzes & flashcards' },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-2xl bg-[#111b4d]/60 backdrop-blur-md border border-white/25 p-3.5 space-y-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                  >
                    <div className="w-8 h-8 rounded-xl bg-white/22 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-white" />
                    </div>
                    <p className="text-xs font-bold text-white leading-tight">{feat.title}</p>
                    <p className="text-[11px] text-sky-100/85 leading-snug">{feat.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </aside>

      {/* RIGHT: Pure Unified Code Entry Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between min-h-screen p-5 sm:p-8 lg:p-10">
        {/* Top Mobile Brand + Theme Toggle */}
        <div className="flex items-center justify-between">
          <div className="flex lg:hidden items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl hero-edunova text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight bg-gradient-to-r from-blue-700 to-violet-600 dark:from-sky-300 dark:to-violet-300 bg-clip-text text-transparent block leading-none">
                EduNova
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Learn · Solve · Grow
              </span>
            </div>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={toggleTheme}
            className="w-10 h-10 flex items-center justify-center rounded-2xl glass-panel text-slate-600 dark:text-slate-200 hover:text-blue-600 dark:hover:text-sky-300 transition-all cursor-pointer active:scale-95"
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Center Minimal Glass Card — Blank code bracket + Continue ONLY */}
        <div className="w-full max-w-[400px] mx-auto my-auto py-6">
          <div className="glass-panel rounded-[30px] p-6 sm:p-8 animate-slide-up space-y-6">
            <div className="text-center space-y-3">
              <div className="relative w-16 h-16 mx-auto">
                <div
                  aria-hidden="true"
                  className="absolute -inset-2 rounded-3xl bg-gradient-to-tr from-sky-400/35 to-violet-500/35 blur-xl"
                />
                <div className="relative w-16 h-16 rounded-2xl hero-edunova text-white flex items-center justify-center">
                  <GraduationCap className="w-8 h-8" />
                </div>
              </div>
              <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight edunova-gradient-text">
                EduNova
              </h2>
            </div>

            {activeError && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">{activeError}</p>
              </div>
            )}

            <form onSubmit={handleContinue} className="space-y-4" autoComplete="off">
              <div className="relative">
                <input
                  type={showCode ? 'text' : 'password'}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    if (screenError) setScreenError(null);
                  }}
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-label="Access code"
                  className="w-full h-14 bg-white/95 dark:bg-slate-900/95 border-2 border-slate-200/90 dark:border-slate-700 rounded-2xl pl-4 pr-12 text-center text-base font-mono font-bold tracking-[0.14em] text-slate-900 dark:text-white focus:outline-none focus:ring-4 focus:ring-blue-500/15 focus:border-blue-500 transition shadow-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-blue-600 dark:hover:text-sky-300 transition cursor-pointer"
                  aria-label={showCode ? 'Hide' : 'Show'}
                >
                  {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !code.trim()}
                className="w-full h-13 rounded-2xl btn-edunova disabled:opacity-50 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {isRecoveryMode && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                <button
                  type="button"
                  onClick={handleOwnerRecovery}
                  disabled={googleLoading}
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-400 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Continue</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <footer className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-2">
          <span>© {new Date().getFullYear()} EduNova</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                setInfoNotice({
                  title: 'Terms of Service',
                  body: 'EduNova is an academic learning platform. Users agree to maintain respectful classroom conduct and keep their personal access code confidential.',
                })
              }
              className="hover:text-blue-600 dark:hover:text-sky-300 transition cursor-pointer"
            >
              Terms
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() =>
                setInfoNotice({
                  title: 'Privacy Policy',
                  body: 'Access codes are securely verified on the server and never shared publicly. Your classroom activity remains private to your assigned portal.',
                })
              }
              className="hover:text-blue-600 dark:hover:text-sky-300 transition cursor-pointer"
            >
              Privacy
            </button>
          </div>
        </footer>
      </div>

      {/* Info Modal */}
      {infoNotice && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-3xl glass-panel p-6 space-y-4 animate-slide-up">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{infoNotice.title}</h3>
              <button
                type="button"
                onClick={() => setInfoNotice(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer transition"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{infoNotice.body}</p>
            <button
              type="button"
              onClick={() => setInfoNotice(null)}
              className="w-full h-11 rounded-2xl btn-edunova text-xs font-bold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
