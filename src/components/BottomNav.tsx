import React from 'react';
import { Home, PlayCircle, BookOpen, MessageSquareText, Users, Sparkles, User } from 'lucide-react';
import { TabType } from '../types';

export type { TabType };

interface BottomNavProps {
  currentTab: TabType;
  onSelectTab: (tab: TabType) => void;
  onPrefetchTab?: (tab: TabType) => void;
  pendingDoubtsCount?: number;
  liveClassesCount?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onSelectTab,
  onPrefetchTab,
  pendingDoubtsCount = 0,
  liveClassesCount = 0,
}) => {
  const tabs: Array<{
    id: TabType;
    label: string;
    mobileLabel?: string;
    icon: typeof Home;
    badge?: number;
    isLive?: boolean;
    hideOnTiny?: boolean;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'live', label: 'Live Classes', mobileLabel: 'Live', icon: PlayCircle, badge: liveClassesCount, isLive: liveClassesCount > 0 },
    { id: 'learn', label: 'Subject', mobileLabel: 'Subject', icon: BookOpen },
    { id: 'doubts', label: 'Doubts', icon: MessageSquareText, badge: pendingDoubtsCount },
    { id: 'community', label: 'Community', mobileLabel: 'Groups', icon: Users },
    { id: 'ai', label: 'AI Tutor', mobileLabel: 'AI', icon: Sparkles, hideOnTiny: true },
    { id: 'profile', label: 'Profile', icon: User, hideOnTiny: true },
  ];

  return (
    <div className="app-chrome-nav lg:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-white/92 dark:bg-[#0c0a24]/92 backdrop-blur-xl border-t border-violet-200/60 dark:border-violet-400/15 shadow-[0_-6px_24px_-10px_rgba(45,20,184,0.16)]">
      <nav
        aria-label="Primary navigation"
        className="max-w-2xl mx-auto px-1.5 sm:px-3"
      >
        <div className="grid grid-cols-5 sm:grid-cols-7 gap-0.5 sm:gap-1 min-w-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                onMouseEnter={() => onPrefetchTab?.(tab.id)}
                onTouchStart={() => onPrefetchTab?.(tab.id)}
                onFocus={() => onPrefetchTab?.(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative min-w-0 min-h-[54px] px-1 flex flex-col items-center justify-center gap-1 text-[10px] sm:text-[11px] font-semibold transition-colors duration-150 cursor-pointer select-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-xl active:scale-95 ${
                  tab.hideOnTiny ? 'hidden sm:flex' : 'flex'
                } ${
                  isActive
                    ? 'text-[#5b18e8] dark:text-[#c4b5fd]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#5b18e8] dark:hover:text-violet-200'
                }`}
              >
                <div className="relative shrink-0">
                  <Icon
                    className={`w-[20px] h-[20px] transition-transform ${
                      isActive ? 'stroke-[2.3] -translate-y-0.5' : 'stroke-[1.9]'
                    }`}
                  />

                  {/* Real live broadcast indicator */}
                  {tab.isLive && (
                    <span className="absolute -top-0.5 -right-1 flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 ring-2 ring-white dark:ring-[#0c0a24]" />
                    </span>
                  )}

                  {!tab.isLive && tab.badge && tab.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-[#0c0a24]">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  ) : null}
                </div>

                {tab.mobileLabel ? (
                  <>
                    <span className="sm:hidden leading-none truncate max-w-full px-0.5">{tab.mobileLabel}</span>
                    <span className="hidden sm:inline leading-none truncate max-w-full px-0.5">{tab.label}</span>
                  </>
                ) : (
                  <span className="leading-none truncate max-w-full px-0.5">{tab.label}</span>
                )}

                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-full bg-gradient-to-r from-[#4b1fe0] to-[#8420ff]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
