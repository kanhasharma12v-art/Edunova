import React from 'react';
import { Home, BookOpen, HelpCircle, Sparkles, User, Radio, MessageSquare } from 'lucide-react';
import { TabType } from '../types';

export type { TabType };

interface BottomNavProps {
  currentTab: TabType;
  onSelectTab: (tab: TabType) => void;
  pendingDoubtsCount?: number;
  liveClassesCount?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onSelectTab,
  pendingDoubtsCount = 0,
  liveClassesCount = 0,
}) => {
  const tabs: Array<{ id: TabType; label: string; icon: typeof Home; badge?: number; isLive?: boolean }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'live', label: 'Live', icon: Radio, badge: liveClassesCount, isLive: liveClassesCount > 0 },
    { id: 'learn', label: 'Learn', icon: BookOpen },
    { id: 'doubts', label: 'Doubts', icon: HelpCircle, badge: pendingDoubtsCount },
    { id: 'community', label: 'Groups', icon: MessageSquare },
    { id: 'ai', label: 'AI Tutor', icon: Sparkles },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="app-chrome-nav fixed bottom-2 left-2.5 right-2.5 z-40 pointer-events-none pb-safe flex justify-center">
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto glass-dock w-full max-w-2xl rounded-2xl px-1.5 sm:px-2.5 py-1 transition-all"
      >
        <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] sm:text-[11px] font-bold transition-colors duration-150 cursor-pointer select-none whitespace-nowrap ${
                  isActive
                    ? 'bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 text-white shadow-[0_6px_14px_-4px_rgba(59,91,219,0.55)]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-300 hover:bg-blue-50/70 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="relative">
                  <Icon
                    className={`w-[18px] h-[18px] ${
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
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  ) : null}
                </div>

                <span className="leading-none truncate max-w-full px-0.5">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
