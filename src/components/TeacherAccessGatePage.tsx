import React, { useState } from 'react';
import {
  KeyRound,
  ShieldCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  Lock,
  GraduationCap,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const TeacherAccessGatePage: React.FC = () => {
  const { userProfile, permissionStatus, verifyAssignmentCode, refreshAssignments, signOut } = useAuth();
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const statusMeta: Record<string, { title: string; message: string; tone: 'amber' | 'rose' | 'slate' }> = {
    suspended: {
      title: 'Assignment Suspended',
      message: 'Your assignment is temporarily suspended by the administrator. Enter a new active code or contact Admin.',
      tone: 'amber',
    },
    revoked: {
      title: 'Access Revoked',
      message: 'Your previous code has been revoked. Enter an updated code issued by your administrator.',
      tone: 'rose',
    },
    expired: {
      title: 'Assignment Expired',
      message: 'Your assignment has expired. Enter a renewed code issued by Admin to continue.',
      tone: 'amber',
    },
    unassigned: {
      title: 'Assigned Code Required',
      message: 'Enter the unique faculty assignment code issued by your administrator. Shared faculty codes are disabled.',
      tone: 'slate',
    },
  };

  const banner = statusMeta[permissionStatus] || statusMeta.unassigned;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setErrorMsg('Please enter your admin-issued assignment code.');
      return;
    }

    setVerifying(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const result = await verifyAssignmentCode(code.trim(), userProfile?.displayName);
      if (result.success) {
        setSuccessMsg(
          result.message ||
            `Verified! Opening your ${result.assignment?.subjectName || 'assigned'} portal...`
        );
        setCode('');
      } else {
        setErrorMsg(result.error || 'Invalid or unauthorized assignment code.');
      }
    } catch {
      setErrorMsg('Network connection failed. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  const handleRetryStatus = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await refreshAssignments();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen edunova-canvas text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="bg-white/75 dark:bg-[#0b1122]/75 backdrop-blur-2xl border-b border-white/85 dark:border-indigo-300/12 shadow-[0_6px_28px_-12px_rgba(79,114,229,0.16)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl hero-edunova text-white flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </div>
            <span className="font-extrabold text-[17px] tracking-tight bg-gradient-to-r from-slate-900 via-blue-900 to-indigo-800 dark:from-white dark:via-sky-200 dark:to-violet-200 bg-clip-text text-transparent">EduNova</span>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-2xl bg-white/80 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md glass-panel rounded-[30px] p-6 sm:p-8 space-y-6 animate-slide-up">
          <div className="space-y-1.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white flex items-center justify-center mb-3 shadow-[0_10px_22px_-6px_rgba(59,130,246,0.5)]">
              <KeyRound className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Teacher Verification
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Signed in as <strong className="text-slate-900 dark:text-slate-200">{userProfile?.displayName || 'Educator'}</strong>
            </p>
          </div>

          <div
            className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
              banner.tone === 'rose'
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200'
                : banner.tone === 'amber'
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{banner.title}</p>
              <p className="mt-0.5 leading-relaxed opacity-90">{banner.message}</p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{errorMsg}</p>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{successMsg}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Assigned Faculty Code
              </label>
              <div className="relative">
                <input
                  type={showCode ? 'text' : 'password'}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="e.g. MAT-XXXX-XXXX"
                  autoComplete="off"
                  autoFocus
                  className="w-full h-11 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-3.5 pr-10 text-sm font-mono font-semibold tracking-widest uppercase text-slate-900 dark:text-white placeholder:font-sans placeholder:font-normal placeholder:tracking-normal focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowCode((s) => !s)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
                  aria-label={showCode ? 'Hide code' : 'Show code'}
                >
                  {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Verified securely on the server with rate limiting.</span>
              </p>
            </div>

            <button
              type="submit"
              disabled={verifying || !code.trim()}
              className="w-full h-12 rounded-2xl btn-edunova disabled:opacity-50 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {verifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <span>Verify Assigned Code</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleRetryStatus}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Checking...' : 'Check Status'}</span>
            </button>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">One-time verification</span>
          </div>
        </div>
      </main>
    </div>
  );
};
