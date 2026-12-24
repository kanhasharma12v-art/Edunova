import React, { useEffect, useRef, useState } from 'react';
import { X, Bell, CheckCheck, ChevronRight } from 'lucide-react';
import { NotificationItem } from '../types';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkAllRead: (ids?: string[]) => void;
  onSelectNotification?: (notif: NotificationItem) => void;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAllRead,
  onSelectNotification,
}) => {
  // Snapshot which IDs were unread when opened so they stay gently highlighted during this view,
  // while immediately persisting read=true in storage, Firestore, and backend.
  const [newlyViewedIds, setNewlyViewedIds] = useState<Set<string>>(new Set());
  const markedForOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      markedForOpenRef.current = false;
      setNewlyViewedIds(new Set());
      return;
    }

    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length > 0 && !markedForOpenRef.current) {
      markedForOpenRef.current = true;
      setNewlyViewedIds(new Set(unreadIds));
      onMarkAllRead(unreadIds);
    }
  }, [isOpen, notifications, onMarkAllRead]);

  if (!isOpen) return null;

  const hasUnread = notifications.some((n) => !n.read);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#0f172a] rounded-2xl w-full max-w-md border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Notifications
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {notifications.length === 0
                ? 'No recent alerts'
                : newlyViewedIds.size > 0
                ? `Marked ${newlyViewedIds.size} new alert${newlyViewedIds.size === 1 ? '' : 's'} as read`
                : 'All caught up'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {hasUnread && (
              <button
                type="button"
                onClick={() => onMarkAllRead()}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* List */}
        <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {notifications.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <Bell className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No notifications yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Doubt replies, class schedules, and assignment updates will appear here.
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const isJustOpenedUnread = newlyViewedIds.has(n.id);
              const isClickable = Boolean(n.relatedId && onSelectNotification);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNotification?.(n)}
                  className={`w-full text-left px-5 py-3.5 transition flex items-start justify-between gap-3 ${
                    isClickable ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50' : 'cursor-default'
                  } ${
                    isJustOpenedUnread
                      ? 'bg-emerald-50/45 dark:bg-emerald-950/20'
                      : 'bg-transparent'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {n.title}
                      </h4>
                      {isJustOpenedUnread && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 shrink-0">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {n.message}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatRelativeTime(n.createdAt)}
                      {n.subjectId ? ` · ${n.subjectId}` : ''}
                      {n.classLevel ? ` · ${n.classLevel}` : ''}
                    </p>
                  </div>
                  {isClickable && (
                    <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
