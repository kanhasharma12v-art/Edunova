import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, CheckCheck, ChevronRight } from 'lucide-react';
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
  const [filter, setFilter] = useState<'all' | 'new'>('all');
  const markedForOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      markedForOpenRef.current = false;
      setNewlyViewedIds(new Set());
      setFilter('all');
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
  const visibleNotifications =
    filter === 'new' ? notifications.filter((n) => newlyViewedIds.has(n.id)) : notifications;

  return (
    <div className="fixed inset-0 z-[70] edunova-canvas text-slate-900 dark:text-slate-100 overflow-y-auto animate-page-enter">
      {/* Sticky Dedicated Page Header */}
      <header className="sticky top-0 z-20 glass-bar pt-safe">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="w-10 h-10 rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.24)] flex items-center justify-center text-slate-700 dark:text-violet-100 hover:text-[#5b18e8] transition cursor-pointer shrink-0 press-spring"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                Notifications
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-violet-200/70 tabular-nums truncate">
                {notifications.length === 0
                  ? 'No recent alerts'
                  : newlyViewedIds.size > 0
                  ? `Marked ${newlyViewedIds.size} new alert${newlyViewedIds.size === 1 ? '' : 's'} as read`
                  : 'All caught up'}
              </p>
            </div>
          </div>

          {hasUnread && (
            <button
              type="button"
              onClick={() => onMarkAllRead()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 text-xs font-bold text-[#5b18e8] dark:text-violet-300 shadow-xs hover:bg-violet-50 dark:hover:bg-violet-950/60 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-16 space-y-4">
        {/* Filter Segmented Control */}
        {notifications.length > 0 && newlyViewedIds.size > 0 && (
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl glass-subtle">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`h-8 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer tabular-nums ${
                filter === 'all'
                  ? 'btn-edunova text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#5b18e8]'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('new')}
              className={`h-8 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer tabular-nums ${
                filter === 'new'
                  ? 'btn-edunova text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#5b18e8]'
              }`}
            >
              New ({newlyViewedIds.size})
            </button>
          </div>
        )}

        {/* Notifications Card List */}
        <section className="glass-panel rounded-[26px] overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-500/15">
          {visibleNotifications.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[#efeaff] dark:bg-violet-950/60 text-[#6d1cf5] dark:text-violet-300 flex items-center justify-center mx-auto">
                <Bell className="w-6 h-6" />
              </div>
              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {filter === 'new' ? 'No new notifications' : 'No notifications yet'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Doubt replies, class schedules, and assignment updates will appear here.
              </p>
            </div>
          ) : (
            visibleNotifications.map((n) => {
              const isJustOpenedUnread = newlyViewedIds.has(n.id);
              const isClickable = Boolean(n.relatedId && onSelectNotification);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNotification?.(n)}
                  className={`w-full text-left px-5 py-4 transition flex items-start justify-between gap-3 ${
                    isClickable ? 'cursor-pointer hover:bg-violet-50/55 dark:hover:bg-violet-950/30' : 'cursor-default'
                  } ${
                    isJustOpenedUnread
                      ? 'bg-violet-50/65 dark:bg-violet-950/30'
                      : 'bg-transparent'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {n.title}
                      </h2>
                      {isJustOpenedUnread && (
                        <span className="text-[11px] font-bold text-[#5b18e8] dark:text-violet-300 shrink-0">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {n.message}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatRelativeTime(n.createdAt)}
                      {n.subjectId ? ` · ${n.subjectId}` : ''}
                      {n.classLevel ? ` · ${n.classLevel}` : ''}
                    </p>
                  </div>
                  {isClickable && (
                    <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 mt-1" />
                  )}
                </button>
              );
            })
          )}
        </section>
      </main>
    </div>
  );
};
