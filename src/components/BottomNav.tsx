import React from 'react';
import { Home, BookOpen, HelpCircle, Sparkles, User, Radio, MessageSquare } from 'lucide-react';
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
  const tabs: Array<{ id: TabType; label: string; shortLabel?: string; icon: typeof Home; badge?: number; isLive?: boolean }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'live', label: 'Live', icon: Radio, badge: liveClassesCount, isLive: liveClassesCount > 0 },
    { id: 'learn', label: 'Learn', icon: BookOpen },
    { id: 'doubts', label: 'Doubts', icon: HelpCircle, badge: pendingDoubtsCount },
    { id: 'community', label: 'Groups', icon: MessageSquare },
    { id: 'ai', label: 'AI Tutor', shortLabel: 'AI', icon: Sparkles },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="app-chrome-nav fixed bottom-1.5 sm:bottom-2.5 left-1.5 right-1.5 sm:left-3 sm:right-3 z-40 pointer-events-none pb-safe flex justify-center">
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto glass-dock w-full max-w-2xl rounded-2xl px-1 sm:px-2 py-1 transition-all"
      >
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1 min-w-0">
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
                className={`relative min-w-0 min-h-[46px] sm:min-h-[50px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[9.5px] sm:text-[11px] font-bold transition-[transform,background-color,color,box-shadow] duration-150 cursor-pointer select-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-95 ${
                  isActive
                    ? 'bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 text-white shadow-[0_8px_18px_-6px_rgba(59,91,219,0.58)]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="relative shrink-0">
                  <Icon
                    className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] ${
                      isActive ? 'stroke-[2.25]' : 'stroke-[1.9]'
                    }`}
                  />

                  {/* Real live broadcast indicator */}
                  {tab.isLive && (
                    <span className="absolute -top-0.5 -right-1 flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-80" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500 ring-1 ring-white dark:ring-[#0c1324]" />
                    </span>
                  )}

                  {!tab.isLive && tab.badge && tab.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  ) : null}
                </div>

                {tab.shortLabel ? (
                  <>
                    <span className="sm:hidden leading-none truncate max-w-full px-0.5">{tab.shortLabel}</span>
                    <span className="hidden sm:inline leading-none truncate max-w-full px-0.5">{tab.label}</span>
                  </>
                ) : (
                  <span className="leading-none truncate max-w-full px-0.5">{tab.label}</span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
