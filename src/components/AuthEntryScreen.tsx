import React, { useState } from 'react';
import {
  School,
  ShieldCheck,
  GraduationCap,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Sun,
  Moon,
  X,
  Sparkles,
  Radio,
  HelpCircle,
  CheckCircle2,
  Copy,
  Check,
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
    signInWithGoogle,
    signInWithGoogleRedirect,
    loginWithRoleCode,
    verifyAssignmentCode,
    authError,
    authErrorCode,
    canUseRedirectFallback,
    isAndroidWebView,
    redeemAppHandoffCode,
    clearAuthError,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [view, setView] = useState<'main' | 'teacher' | 'admin'>('main');
  const [accessCode, setAccessCode] = useState('');
  const [adminConfigured, setAdminConfigured] = useState<boolean | null>(null);
  const [adminStatusLoading, setAdminStatusLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<{ title: string; body: string } | null>(null);
  const [showSyncCodeBox, setShowSyncCodeBox] = useState(false);
  const [syncCodeInput, setSyncCodeInput] = useState('');
  const [redeemingSync, setRedeemingSync] = useState(false);

  const checkAdminStatus = async () => {
    setAdminStatusLoading(true);
    try {
      const res = await fetch('/api/auth/admin-status', { headers: { Accept: 'application/json' } });
      if (!res.ok) {
        setAdminConfigured(true);
        return;
      }
      const data = await res.json().catch(() => null);
      if (data && typeof data.configured === 'boolean') {
        setAdminConfigured(data.configured);
      }
    } catch {
      setAdminConfigured(true);
    } finally {
      setAdminStatusLoading(false);
    }
  };

  const handleSwitchView = (newView: 'main' | 'teacher' | 'admin') => {
    setView(newView);
    setAccessCode('');
    setShowPassword(false);
    setScreenError(null);
    clearAuthError();
    if (newView === 'admin') {
      void checkAdminStatus();
    }
  };

  const handleStudentGoogleLogin = async () => {
    if (googleLoading) return;
    try {
      setGoogleLoading(true);
      setScreenError(null);
      clearAuthError();

      const result = await signInWithGoogle();
      if (result.success) {
        onSuccess('student');
      } else if (result.error) {
        setScreenError(result.error);
      }
    } catch (err: any) {
      console.error('Student login error:', err);
      setScreenError(err?.message || 'Failed to authenticate with Google. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleRedirectLogin = async () => {
    if (googleLoading) return;
    try {
      setGoogleLoading(true);
      setScreenError(null);
      clearAuthError();
      const res = await signInWithGoogleRedirect();
      if (!res.success && res.error) {
        setScreenError(res.error);
        setGoogleLoading(false);
      }
    } catch (err: any) {
      setScreenError(err?.message || 'Redirect sign-in failed.');
      setGoogleLoading(false);
    }
  };

  const handleCopyCurrentDomain = async () => {
    try {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (!host) return;
      await navigator.clipboard.writeText(host);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleVerifyAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessCode.trim() || (view !== 'teacher' && view !== 'admin')) return;

    try {
      setSubmitting(true);
      setScreenError(null);
      clearAuthError();

      const targetRole = view;
      const result =
        targetRole === 'teacher'
          ? await verifyAssignmentCode(accessCode.trim())
          : await loginWithRoleCode('admin', accessCode.trim());

      if (result.success) {
        onSuccess(targetRole);
      } else {
        setScreenError(result.error || 'Access authorization failed.');
      }
    } catch (err: any) {
      setScreenError(err?.message || 'Access verification failed. Please check network.');
    } finally {
      setSubmitting(false);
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
            alt="Floating translucent books, prism, graduation cap and orbital rings"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          {/* Subtle atmospheric bottom scrim for crisp typography */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#1a2266]/88 via-[#26378c]/20 to-[#1e3a8a]/18"
          />

          {/* Top Floating Glass Brand Chip */}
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

          {/* Bottom Showcase Content + Glass Feature Cards */}
          <div className="relative z-10 p-8 xl:p-10 space-y-6 text-white">
            <div className="max-w-lg space-y-2.5">
              <h1 className="text-3xl xl:text-[40px] font-extrabold tracking-tight leading-[1.12] drop-shadow-sm">
                Your smart classroom, AI tutor &amp; doubt hub in one place.
              </h1>
              <p className="text-sm xl:text-[15px] text-sky-100/90 leading-relaxed max-w-md">
                Join interactive live classes, ask doubts directly to faculty, and master chapters with flashcards, quizzes &amp; instant AI explanations.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3.5">
              {[
                { icon: Radio, title: 'Live Classes', desc: 'HD video & whiteboard' },
                { icon: HelpCircle, title: 'Instant Doubts', desc: 'Subject faculty routing' },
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

      {/* RIGHT: Frosted Glass Authentication Column */}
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

        {/* Center Glass Auth Card */}
        <div className="w-full max-w-[420px] mx-auto my-auto py-6">
          <div className="glass-panel rounded-[30px] p-6 sm:p-8 animate-slide-up">
            {/* VIEW 1: MAIN ENTRY */}
            {view === 'main' && (
              <div className="space-y-6">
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
                  <div className="space-y-1">
                    <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight edunova-gradient-text">
                      Welcome to EduNova
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      Choose your portal to start learning or teaching
                    </p>
                  </div>
                </div>

                {activeError && (() => {
                  const isCancelled =
                    authErrorCode === 'auth/popup-closed-by-user' ||
                    authErrorCode === 'auth/cancelled-popup-request';
                  const isUnauthorized = authErrorCode === 'auth/unauthorized-domain';
                  const isPopupBlocked = authErrorCode === 'auth/popup-blocked';
                  return (
                    <div
                      className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                        isCancelled
                          ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/70 text-amber-800 dark:text-amber-200'
                          : 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div>
                          <p className="font-bold">{isCancelled ? 'Sign-in Cancelled' : 'Sign-in Notice'}</p>
                          <p className="mt-0.5 leading-relaxed opacity-95">{activeError}</p>
                        </div>
                        {isUnauthorized && (
                          <button
                            type="button"
                            onClick={handleCopyCurrentDomain}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition cursor-pointer"
                          >
                            {copiedDomain ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedDomain ? 'Domain Copied' : 'Copy Domain'}</span>
                          </button>
                        )}
                        {isPopupBlocked && canUseRedirectFallback && (
                          <button
                            type="button"
                            onClick={handleGoogleRedirectLogin}
                            disabled={googleLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                          >
                            <span>Try Redirect Sign-In</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(isPopupBlocked || isAndroidWebView) && typeof window !== 'undefined' && (
                          <a
                            href={window.location.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ml-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <span>Open in Browser</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-4">
                  {/* Primary Student Google Button */}
                  <button
                    type="button"
                    onClick={handleStudentGoogleLogin}
                    disabled={googleLoading}
                    className="w-full h-13 px-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-blue-200/80 dark:border-indigo-500/30 hover:border-blue-400 dark:hover:border-sky-400 text-slate-900 dark:text-white font-bold text-sm shadow-[0_8px_24px_-10px_rgba(59,130,246,0.28)] hover:shadow-[0_14px_30px_-10px_rgba(59,130,246,0.38)] transition-all flex items-center justify-center gap-3 disabled:opacity-60 cursor-pointer active:scale-[0.985]"
                  >
                    {googleLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-sky-400" />
                        <span className="text-slate-600 dark:text-slate-300">Connecting Google...</span>
                      </>
                    ) : (
                      <>
                        <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                          />
                        </svg>
                        <span>Continue with Google</span>
                        <span className="ml-auto text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-gradient-to-r from-sky-500/12 to-indigo-500/12 text-blue-700 dark:text-sky-300 border border-blue-200/70 dark:border-sky-500/30">
                          Student
                        </span>
                      </>
                    )}
                  </button>

                  {/* WebView/APK fast escape controls when Google hangs or runs inside Web2APK */}
                  {googleLoading && (
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => {
                          setGoogleLoading(false);
                          setScreenError('Sign-in reset. You can retry or use Redirect Sign-In below.');
                        }}
                        className="text-[11px] font-bold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-300 transition cursor-pointer"
                      >
                        Cancel &amp; Retry
                      </button>
                    </div>
                  )}

                  {isAndroidWebView && canUseRedirectFallback && !googleLoading && (
                    <button
                      type="button"
                      onClick={handleGoogleRedirectLogin}
                      className="w-full h-10 px-4 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/70 text-blue-700 dark:text-sky-300 text-xs font-bold flex items-center justify-center gap-2 transition hover:bg-blue-100/80 cursor-pointer"
                    >
                      <span>Fast Redirect Sign-In (Recommended for APK)</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Sync same Google session from browser into Android App */}
                  {!showSyncCodeBox ? (
                    <button
                      type="button"
                      onClick={() => setShowSyncCodeBox(true)}
                      className="w-full text-center text-[11px] font-bold text-indigo-600 dark:text-sky-400 hover:underline py-1 cursor-pointer"
                    >
                      Signed in on Chrome? Use 6-digit Go to App code
                    </button>
                  ) : (
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 p-2.5 flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={syncCodeInput}
                        onChange={(e) => setSyncCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit code"
                        className="flex-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 px-3 py-1.5 text-sm font-bold tracking-widest text-center text-slate-900 dark:text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={redeemingSync || syncCodeInput.length !== 6}
                        onClick={async () => {
                          setRedeemingSync(true);
                          setScreenError(null);
                          const res = await redeemAppHandoffCode(syncCodeInput);
                          setRedeemingSync(false);
                          if (res.success) {
                            onSuccess('student');
                          } else {
                            setScreenError(res.error || 'Could not redeem sync code.');
                          }
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        {redeemingSync ? '...' : 'Sign In'}
                      </button>
                    </div>
                  )}

                  {/* Divider */}
                  <div className="flex items-center gap-3 py-1">
                    <div className="flex-1 h-px bg-gradient-to-r from-transparent via-slate-300/80 dark:via-slate-700 to-slate-300/80 dark:to-slate-700" />
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                      Faculty &amp; Admin
                    </span>
                    <div className="flex-1 h-px bg-gradient-to-l from-transparent via-slate-300/80 dark:via-slate-700 to-slate-300/80 dark:to-slate-700" />
                  </div>

                  {/* Role Cards with Enhanced 3D Glass Feel */}
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => handleSwitchView('teacher')}
                      className="card-3d-hover p-4 rounded-2xl glass-ice text-left cursor-pointer group flex flex-col gap-3"
                    >
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white flex items-center justify-center shadow-[0_8px_18px_-6px_rgba(59,130,246,0.55)] group-hover:scale-105 transition-transform">
                        <School className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                          Teacher Portal
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Faculty code login
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchView('admin')}
                      className="card-3d-hover p-4 rounded-2xl glass-ice text-left cursor-pointer group flex flex-col gap-3"
                    >
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-[0_8px_18px_-6px_rgba(124,58,237,0.55)] group-hover:scale-105 transition-transform">
                        <ShieldCheck className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                          Admin Console
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Manage institution
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Subtle Trust Row */}
                <div className="pt-2 flex items-center justify-center gap-4 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 dark:text-sky-400" />
                    Secure Auth
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-violet-500 dark:text-violet-400" />
                    Instant Sync
                  </span>
                </div>
              </div>
            )}

            {/* VIEW 2: TEACHER ACCESS */}
            {view === 'teacher' && (
              <div className="space-y-6 animate-slide-up">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleSwitchView('main')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-300 px-2.5 py-1.5 -ml-2 rounded-xl hover:bg-blue-50/70 dark:hover:bg-slate-800/70 transition cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 border border-blue-200/70 dark:border-blue-800/70">
                    Faculty Portal
                  </span>
                </div>

                <div className="text-center space-y-2.5">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white flex items-center justify-center mx-auto shadow-[0_12px_26px_-8px_rgba(59,130,246,0.55)]">
                    <School className="w-7 h-7" />
                  </div>
                  <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    Teacher Access
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Enter your unique admin-assigned faculty code to unlock your subject and assigned classes.
                  </p>
                </div>

                {activeError && (
                  <div className="p-3.5 rounded-2xl bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">{activeError}</p>
                  </div>
                )}

                <form onSubmit={handleVerifyAccessCode} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                      Assigned Faculty Code
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoFocus
                        placeholder="MAT-XXXX-XXXX"
                        value={accessCode}
                        onChange={(e) => setAccessCode(e.target.value)}
                        className="w-full h-12 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 rounded-2xl pl-4 pr-11 text-sm text-slate-900 dark:text-white font-mono font-semibold tracking-widest uppercase placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition shadow-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-3.5 text-slate-400 hover:text-blue-600 dark:hover:text-sky-300 transition cursor-pointer"
                        aria-label={showPassword ? 'Hide code' : 'Show code'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !accessCode.trim()}
                    className="w-full h-12 rounded-2xl btn-edunova disabled:opacity-50 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Verifying code...</span>
                      </>
                    ) : (
                      <>
                        <span>Open Teacher Dashboard</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* VIEW 3: ADMIN ACCESS */}
            {view === 'admin' && (
              <div className="space-y-6 animate-slide-up">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleSwitchView('main')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-violet-300 px-2.5 py-1.5 -ml-2 rounded-xl hover:bg-indigo-50/70 dark:hover:bg-slate-800/70 transition cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-200/70 dark:border-violet-800/70">
                    Admin Console
                  </span>
                </div>

                <div className="text-center space-y-2.5">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center mx-auto shadow-[0_12px_26px_-8px_rgba(124,58,237,0.55)]">
                    <ShieldCheck className="w-7 h-7" />
                  </div>
                  <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    Admin Access
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Enter your administrator security code to manage faculty assignments and platform resources.
                  </p>
                </div>

                {adminConfigured === false && (
                  <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
                    Admin access code is managed by the owner. Sign in with the owner Google account to configure it under Profile, or set <code className="font-mono font-bold">ADMIN_ACCESS_CODE</code> in server environment variables.
                  </div>
                )}

                {activeError && (
                  <div className="p-3.5 rounded-2xl bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">{activeError}</p>
                  </div>
                )}

                {adminStatusLoading ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-violet-500" />
                    <span>Checking status...</span>
                  </div>
                ) : (
                  <form onSubmit={handleVerifyAccessCode} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        Admin Access Code
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoFocus
                          placeholder="Enter admin access code"
                          value={accessCode}
                          onChange={(e) => setAccessCode(e.target.value)}
                          className="w-full h-12 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 rounded-2xl pl-4 pr-11 text-sm text-slate-900 dark:text-white font-mono font-semibold tracking-wider placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-violet-500 transition shadow-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3.5 top-3.5 text-slate-400 hover:text-violet-600 dark:hover:text-violet-300 transition cursor-pointer"
                          aria-label={showPassword ? 'Hide code' : 'Show code'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !accessCode.trim()}
                      className="w-full h-12 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 text-white font-bold text-sm shadow-[0_12px_26px_-8px_rgba(124,58,237,0.55)] transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985]"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Authorizing...</span>
                        </>
                      ) : (
                        <>
                          <span>Continue to Admin Console</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>
                )}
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
                  body: 'EduNova is an academic learning platform. Users agree to maintain respectful classroom conduct, protect account credentials, and avoid unauthorized recording or sharing of class content.',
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
                  body: 'Your Google profile and learning records are used strictly for classroom authentication, attendance, and academic progress. Contact details are never publicly exposed inside live classes.',
                })
              }
              className="hover:text-blue-600 dark:hover:text-sky-300 transition cursor-pointer"
            >
              Privacy
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() =>
                setInfoNotice({
                  title: 'Support',
                  body: 'If Google Sign-In popup is blocked, allow popups for this site or open EduNova in Chrome/Safari. For faculty or batch access codes, contact your institution coordinator.',
                })
              }
              className="hover:text-blue-600 dark:hover:text-sky-300 transition cursor-pointer"
            >
              Support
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
