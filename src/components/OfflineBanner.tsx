import React, { useEffect, useState, useCallback } from 'react';
import { WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';

interface OfflineBannerProps {
  onReconnect?: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onReconnect }) => {
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [checking, setChecking] = useState(false);
  const [justRestored, setJustRestored] = useState(false);

  const probeServer = useCallback(async () => {
    setChecking(true);
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4500);
      const res = await fetch('/api/health/live', {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (res.ok) {
        setIsOffline(false);
        setJustRestored(true);
        onReconnect?.();
        window.setTimeout(() => setJustRestored(false), 2600);
      } else {
        setIsOffline(true);
      }
    } catch {
      setIsOffline(true);
    } finally {
      setChecking(false);
    }
  }, [onReconnect]);

  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
      setJustRestored(false);
    };
    const handleOnline = () => {
      void probeServer();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [probeServer]);

  if (!isOffline && !justRestored) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-0 inset-x-0 z-[120] px-3 py-2 flex items-center justify-center gap-3 text-xs font-semibold shadow-lg transition-all ${
        isOffline
          ? 'bg-amber-600 text-white'
          : 'bg-emerald-600 text-white'
      }`}
    >
      {isOffline ? (
        <>
          <WifiOff className="w-4 h-4 shrink-0" />
          <span className="truncate">
            You are offline — showing last synced data. Connect and retry for live updates.
          </span>
          <button
            type="button"
            onClick={() => void probeServer()}
            disabled={checking}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-black/25 hover:bg-black/40 border border-white/25 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking...' : 'Retry'}
          </button>
        </>
      ) : (
        <>
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Back online — syncing latest classes and notes.</span>
        </>
      )}
    </div>
  );
};
