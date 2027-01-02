import { useEffect, useState } from 'react';
import type { LiveClass } from '../types';

const FIRED_KEY = 'edunova_fired_reminders_v1';
const PREF_KEY = 'edunova_reminders_enabled_v1';

export interface ActiveClassReminder {
  classId: string;
  title: string;
  subjectName: string;
  teacherName: string;
  minutesAway: number;
  liveClass: LiveClass;
}

export function isClassRemindersEnabled(): boolean {
  try {
    const val = localStorage.getItem(PREF_KEY);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function setClassRemindersEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('edunova-reminders-pref', { detail: enabled }));
  } catch {
    // ignore
  }
}

function getFiredMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(FIRED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function markFired(key: string): void {
  try {
    const map = getFiredMap();
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const pruned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(map)) {
      if (Number(ts) > cutoff) pruned[k] = Number(ts);
    }
    pruned[key] = Date.now();
    localStorage.setItem(FIRED_KEY, JSON.stringify(pruned));
  } catch {
    // ignore
  }
}

export function useClassReminders(liveClasses: LiveClass[]) {
  const [activeReminder, setActiveReminder] = useState<ActiveClassReminder | null>(null);
  const [enabled, setEnabled] = useState<boolean>(() => isClassRemindersEnabled());

  useEffect(() => {
    const onPref = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') setEnabled(custom.detail);
      else setEnabled(isClassRemindersEnabled());
    };
    window.addEventListener('edunova-reminders-pref', onPref);
    return () => window.removeEventListener('edunova-reminders-pref', onPref);
  }, []);

  useEffect(() => {
    if (!enabled || liveClasses.length === 0) return;

    const scan = () => {
      const now = Date.now();
      const fired = getFiredMap();

      for (const cls of liveClasses) {
        const status = String(cls.status || '').toUpperCase();
        if (status !== 'SCHEDULED') continue;
        if (!cls.scheduledStartAt) continue;
        const startMs = new Date(cls.scheduledStartAt).getTime();
        if (!Number.isFinite(startMs)) continue;
        const diffMin = Math.round((startMs - now) / 60000);
        if (diffMin < -2 || diffMin > 30) continue;

        const bucket = diffMin <= 5 ? '5m' : '30m';
        const key = `${cls.id}:${bucket}`;
        if (fired[key]) continue;

        markFired(key);
        const reminder: ActiveClassReminder = {
          classId: cls.id,
          title: cls.title,
          subjectName: cls.subjectName || 'Live Class',
          teacherName: cls.teacherName || 'Faculty',
          minutesAway: Math.max(0, diffMin),
          liveClass: cls,
        };
        setActiveReminder(reminder);

        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification(`${reminder.subjectName} starts ${reminder.minutesAway <= 1 ? 'now' : `in ${reminder.minutesAway} min`}`, {
              body: `${reminder.title} • ${reminder.teacherName}`,
            });
          } catch {
            // ignore notification failure
          }
        }
        break;
      }
    };

    scan();
    const timer = window.setInterval(scan, 60000);
    return () => window.clearInterval(timer);
  }, [enabled, liveClasses]);

  const dismissReminder = () => setActiveReminder(null);

  return { activeReminder, dismissReminder, enabled };
}
