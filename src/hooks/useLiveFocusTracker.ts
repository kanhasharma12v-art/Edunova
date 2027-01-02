import { useEffect, useRef, useState } from 'react';
import { postLiveFocusMetric } from '../lib/studyOpsClient';

interface UseLiveFocusTrackerOptions {
  classId: string;
  userId: string;
  userName: string;
  enabled: boolean;
}

export interface LiveFocusSnapshot {
  tabSwitches: number;
  awaySeconds: number;
  focusPct: number;
}

export function useLiveFocusTracker({
  classId,
  userId,
  userName,
  enabled,
}: UseLiveFocusTrackerOptions): LiveFocusSnapshot {
  const [snapshot, setSnapshot] = useState<LiveFocusSnapshot>({
    tabSwitches: 0,
    awaySeconds: 0,
    focusPct: 100,
  });

  const joinedAtRef = useRef<number>(Date.now());
  const awayStartedRef = useRef<number | null>(null);
  const awayMsRef = useRef<number>(0);
  const switchesRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled || !classId || !userId) return;

    joinedAtRef.current = Date.now();
    awayStartedRef.current = document.hidden ? Date.now() : null;
    awayMsRef.current = 0;
    switchesRef.current = 0;

    const compute = (): LiveFocusSnapshot => {
      const now = Date.now();
      const totalMs = Math.max(1000, now - joinedAtRef.current);
      const extraAway = awayStartedRef.current ? Math.max(0, now - awayStartedRef.current) : 0;
      const totalAwayMs = awayMsRef.current + extraAway;
      const awaySeconds = Math.round(totalAwayMs / 1000);
      const focusPct = Math.max(0, Math.min(100, Math.round(((totalMs - totalAwayMs) / totalMs) * 100)));
      return {
        tabSwitches: switchesRef.current,
        awaySeconds,
        focusPct,
      };
    };

    const pushMetric = () => {
      const next = compute();
      setSnapshot(next);
      void postLiveFocusMetric(classId, {
        userId,
        userName: userName || 'Student',
        ...next,
      });
    };

    const markAway = () => {
      if (awayStartedRef.current === null) {
        awayStartedRef.current = Date.now();
        switchesRef.current += 1;
        setSnapshot(compute());
      }
    };

    const markBack = () => {
      if (awayStartedRef.current !== null) {
        awayMsRef.current += Math.max(0, Date.now() - awayStartedRef.current);
        awayStartedRef.current = null;
        pushMetric();
      }
    };

    const handleVisibility = () => {
      if (document.hidden) markAway();
      else markBack();
    };

    const handleBlur = () => markAway();
    const handleFocus = () => markBack();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    // Send initial focus record and periodic updates every 25s
    pushMetric();
    const interval = window.setInterval(pushMetric, 25000);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      if (awayStartedRef.current !== null) {
        awayMsRef.current += Math.max(0, Date.now() - awayStartedRef.current);
        awayStartedRef.current = null;
      }
      const finalMetric = compute();
      void postLiveFocusMetric(classId, {
        userId,
        userName: userName || 'Student',
        ...finalMetric,
      });
    };
  }, [classId, userId, userName, enabled]);

  return snapshot;
}
