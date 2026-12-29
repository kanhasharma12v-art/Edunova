import React, { useState } from 'react';
import {
  ArrowRight,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Sparkles,
  Radio,
  MessageSquareText,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { UserRole } from '../types';
import { EduNovaLogo } from './EduNovaLogo';
import auth3dImg from '../assets/images/edunova_auth_3d_1797853636087.jpg';

interface AuthEntryScreenProps {
  onSuccess: (role: UserRole) => void;
}

export const AuthEntryScreen: React.FC<AuthEntryScreenProps> = ({ onSuccess }) => {
  const { continueWithCode, authError, clearAuthError } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<{ title: string; body: string } | null>(null);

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
        setScreenError(result.error || 'Invalid Access');
      }
    } catch (err: any) {
      setScreenError(err?.message || 'Unable to verify right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = screenError || authError;

  return (
    <div className="min-h-screen edunova-canvas text-slate-900 dark:text-slate-100 grid lg:grid-cols-12 transition-colors overflow-x-hidden">
      {/* LEFT: Electric Royal Indigo-Violet Showcase */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative overflow-hidden p-8 xl:p-12 items-stretch">
        <div className="relative w-full rounded-[34px] overflow-hidden shadow-[0_32px_72px_-20px_rgba(45,20,184,0.58)] border border-white/35 flex flex-col justify-between hero-edunova">
          <img
            src={auth3dImg}
            alt="EduNova learning workspace"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-55 mix-blend-luminosity"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#190a7a]/94 via-[#2f16be]/52 to-[#4c1ee8]/36"
          />

          <div className="relative z-10 p-8 xl:p-10 flex items-center justify-between">
            <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white/14 backdrop-blur-md border border-white/28 shadow-lg">
              <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shadow-sm">
                <EduNovaLogo className="w-8 h-8" />
              </div>
              <div>
                <p className="font-extrabold text-lg tracking-tight text-white leading-none">EduNova</p>
                <p className="text-[10.5px] font-semibold text-violet-100 mt-1 leading-none">
                  Learn • Practice • Excel
                </p>
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/14 backdrop-blur-md border border-white/28 text-[11px] font-bold text-white">
              <Sparkles className="w-3.5 h-3.5 text-[#ffd426]" />
              <span>Next-Gen Study Hub</span>
            </div>
          </div>

          <div className="relative z-10 p-8 xl:p-10 space-y-6 text-white">
            <div className="max-w-lg space-y-3">
              <h1 className="text-3xl xl:text-[42px] font-extrabold tracking-tight leading-[1.12]">
                Let’s learn something{' '}
                <span className="text-[#ffd426]">amazing</span> every single day.
              </h1>
              <p className="text-sm xl:text-[15px] text-indigo-100/92 leading-relaxed max-w-md">
                Join interactive live classes, revise with structured tables &amp; memory tricks, and solve doubts fast with faculty and AI.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3.5">
              {[
                { icon: Radio, title: 'Live Classes', desc: 'HD video & whiteboard' },
                { icon: MessageSquareText, title: 'Instant Doubts', desc: 'Step-by-step faculty help' },
                { icon: Sparkles, title: 'AI Tutor', desc: 'Tables, tricks & quizzes' },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-2xl bg-white/12 backdrop-blur-md border border-white/22 p-4 space-y-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                  >
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-[#ffd426]" />
                    </div>
                    <p className="text-xs font-extrabold text-white leading-tight">{feat.title}</p>
                    <p className="text-[11px] text-indigo-100/85 leading-snug">{feat.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </aside>

      {/* RIGHT: Crisp Access Code Card */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between min-h-screen p-5 sm:p-8 lg:p-10">
        {/* Top Mobile Brand + Theme Toggle */}
        <div className="flex items-center justify-between">
          <div className="flex lg:hidden items-center gap-2.5">
            <EduNovaLogo className="w-9 h-9 shrink-0" />
            <div>
              <span className="font-extrabold text-lg tracking-tight edunova-gradient-text block leading-none">
                EduNova
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-violet-200/70">
                Learn • Practice • Excel
              </span>
            </div>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={toggleTheme}
            className="w-10 h-10 flex items-center justify-center rounded-full glass-panel text-slate-700 dark:text-violet-100 hover:text-violet-600 transition-all cursor-pointer active:scale-95"
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-4 h-4 text-[#ffd426]" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Center Card */}
        <div className="w-full max-w-[420px] mx-auto my-auto py-6">
          <div className="glass-panel rounded-[32px] p-6 sm:p-8 animate-slide-up space-y-6">
            <div className="text-center space-y-2.5">
              <div className="relative w-20 h-20 mx-auto rounded-[24px] bg-[#f4f1ff] dark:bg-violet-950/60 border border-violet-200/70 dark:border-violet-700/40 flex items-center justify-center shadow-[0_14px_30px_-10px_rgba(99,22,245,0.28)]">
                <EduNovaLogo className="w-14 h-14" />
              </div>
              <h2 className="text-3xl font-extrabold tracking-tight edunova-gradient-text">
                EduNova
              </h2>
              <p className="text-xs font-semibold text-slate-500 dark:text-violet-200/70">
                Enter your personal access code to begin
              </p>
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
                  placeholder="Enter access code"
                  aria-label="Access code"
                  className="w-full h-14 bg-[#f8f7ff] dark:bg-[#151133] border-2 border-violet-200/90 dark:border-violet-700/60 rounded-2xl pl-4 pr-12 text-center text-base font-mono font-bold tracking-[0.14em] placeholder:tracking-normal placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 text-slate-900 dark:text-white focus:outline-none focus:ring-4 focus:ring-violet-500/18 focus:border-[#6d1cf5] transition shadow-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-violet-600 dark:hover:text-violet-300 transition cursor-pointer"
                  aria-label={showCode ? 'Hide' : 'Show'}
                >
                  {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !code.trim()}
                className="w-full h-13 rounded-2xl btn-edunova disabled:opacity-50 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <span>Continue Learning</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <footer className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-violet-200/60 pt-2">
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
              className="hover:text-violet-600 dark:hover:text-violet-300 transition cursor-pointer"
            >
              Terms
            </button>
            <span aria-hidden="true" className="text-violet-200 dark:text-violet-800">•</span>
            <button
              type="button"
              onClick={() =>
                setInfoNotice({
                  title: 'Privacy Policy',
                  body: 'Access codes are securely verified on the server and never shared publicly. Your classroom activity remains private to your assigned portal.',
                })
              }
              className="hover:text-violet-600 dark:hover:text-violet-300 transition cursor-pointer"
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
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-violet-50 dark:hover:bg-violet-950/50 cursor-pointer transition"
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
