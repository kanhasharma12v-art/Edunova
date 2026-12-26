import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Smartphone, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const GoToAppBanner: React.FC = () => {
  const { isAuthenticated, isAndroidWebView, createAppHandoffCode } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [syncCode, setSyncCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);

  const isMobileBrowser = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /Android|iPhone|iPad|iPod/i.test(ua);
  }, []);

  if (!isAuthenticated || isAndroidWebView || !isMobileBrowser || dismissed) {
    return null;
  }

  const ensureCode = async (): Promise<string | null> => {
    if (syncCode) return syncCode;
    setLoading(true);
    setErrText(null);
    const res = await createAppHandoffCode();
    setLoading(false);
    if (res.success && res.code) {
      setSyncCode(res.code);
      return res.code;
    }
    setErrText(res.error || 'Could not prepare app link.');
    return null;
  };

  const handleGoToApp = async () => {
    const code = await ensureCode();
    if (!code) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('app_handoff', code);
      const isAndroid = /Android/i.test(navigator.userAgent || '');
      if (isAndroid) {
        const hostAndPath = `${url.host}${url.pathname}${url.search}`;
        const intentUrl = `intent://${hostAndPath}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(url.toString())};end`;
        window.location.href = intentUrl;
      } else {
        window.location.href = url.toString();
      }
    } catch {
      // Fallback: user can copy the 6-digit code shown right inside the banner
    }
  };

  const handleCopyCode = async () => {
    const code = await ensureCode();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="bg-indigo-600 text-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm z-50">
      <div className="flex items-center gap-2 min-w-0">
        <Smartphone className="w-4 h-4 shrink-0 text-indigo-200" />
        <div className="min-w-0">
          <span className="font-bold">Signed in! </span>
          {syncCode ? (
            <span>
              App code: <strong className="tracking-widest bg-white/20 px-1.5 py-0.5 rounded">{syncCode}</strong>
            </span>
          ) : (
            <span className="text-indigo-100">Open back in your EduNova app with the same account.</span>
          )}
          {errText && <span className="ml-2 text-amber-200">{errText}</span>}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleGoToApp()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white text-indigo-700 font-bold hover:bg-indigo-50 cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>{loading ? '...' : 'Go to App'}</span>
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleCopyCode()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/80 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
          title="Copy 6-digit sync code for APK login"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{copied ? 'Copied' : 'Code'}</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="p-1 rounded hover:bg-white/15 cursor-pointer"
          aria-label="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
