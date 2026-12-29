import React from 'react';
import {
  Home,
  PlayCircle,
  BookOpen,
  MessageSquareText,
  Users,
  Sparkles,
  User,
  Search,
  Sun,
  Moon,
} from 'lucide-react';
import { TabType } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { EduNovaLogo } from './EduNovaLogo';

interface DesktopNavRailProps {
  currentTab: TabType;
  onSelectTab: (tab: TabType) => void;
  onPrefetchTab?: (tab: TabType) => void;
  onOpenQuickJump?: () => void;
  pendingDoubtsCount?: number;
  liveClassesCount?: number;
}

export const DesktopNavRail: React.FC<DesktopNavRailProps> = ({
  currentTab,
  onSelectTab,
  onPrefetchTab,
  onOpenQuickJump,
  pendingDoubtsCount = 0,
  liveClassesCount = 0,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { role, activeAssignment } = useAuth();

  const roleLine =
    role === 'teacher' && activeAssignment
      ? `${activeAssignment.subjectName} · ${activeAssignment.classLevel}`
      : role === 'admin'
      ? 'Admin Console'
      : 'Student Workspace';

  const navItems: Array<{
    id: TabType;
    label: string;
    icon: typeof Home;
    count?: number;
    isLive?: boolean;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    {
      id: 'live',
      label: 'Live Classes',
      icon: PlayCircle,
      count: liveClassesCount,
      isLive: liveClassesCount > 0,
    },
    { id: 'learn', label: 'Subjects', icon: BookOpen },
    { id: 'doubts', label: 'Doubts', icon: MessageSquareText, count: pendingDoubtsCount },
    { id: 'community', label: 'Community', icon: Users },
    { id: 'ai', label: 'AI Tutor', icon: Sparkles },
  ];

  const renderItem = (item: (typeof navItems)[number]) => {
    const Icon = item.icon;
    const isActive = currentTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectTab(item.id)}
        onMouseEnter={() => onPrefetchTab?.(item.id)}
        onFocus={() => onPrefetchTab?.(item.id)}
        aria-current={isActive ? 'page' : undefined}
        className={`group relative w-full h-11 px-3 rounded-xl flex items-center justify-between gap-2.5 text-sm font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
          isActive
            ? 'bg-violet-600/12 dark:bg-violet-500/20 text-violet-700 dark:text-violet-200'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <Icon
            className={`w-[18px] h-[18px] shrink-0 transition-transform duration-150 ${
              isActive
                ? 'stroke-[2.3] text-violet-600 dark:text-violet-300'
                : 'stroke-[1.9] text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white'
            }`}
          />
          <span className="truncate">{item.label}</span>
        </span>

        {item.isLive ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
            </span>
            {item.count}
          </span>
        ) : item.count && item.count > 0 ? (
          <span className="text-xs font-bold tabular-nums text-violet-700 dark:text-violet-300 shrink-0">
            {item.count > 99 ? '99+' : item.count}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <aside
      aria-label="Workspace navigation"
      className="app-chrome-nav hidden lg:flex fixed inset-y-0 left-0 z-40 w-[232px] flex-col glass-rail border-r border-violet-200/60 dark:border-violet-400/15 px-3.5 py-4 select-none"
    >
      {/* Brand Lockup */}
      <button
        type="button"
        onClick={() => onSelectTab('home')}
        className="flex items-center gap-2.5 px-1.5 py-1 mb-5 text-left rounded-xl hover:bg-violet-50/70 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0"
      >
        <EduNovaLogo className="w-9 h-9 shrink-0 drop-shadow-[0_4px_10px_rgba(99,22,245,0.22)]" />
        <div className="min-w-0 leading-tight">
          <span className="block font-bold text-lg tracking-tight edunova-gradient-text whitespace-nowrap">
            EduNova
          </span>
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-[148px]">
            {roleLine}
          </span>
        </div>
      </button>

      {/* Primary Links */}
      <nav className="flex-1 flex flex-col gap-1 overflow-y-auto no-scrollbar" aria-label="Primary sections">
        {navItems.map(renderItem)}
      </nav>

      {/* Bottom Utility Rail */}
      <div className="pt-3 mt-3 border-t border-slate-200/70 dark:border-violet-400/15 flex flex-col gap-1 shrink-0">
        {onOpenQuickJump && (
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="w-full h-10 px-3 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Search className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span className="truncate">Quick Search</span>
            </span>
            <kbd className="font-mono text-[10px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">
              ⌘K
            </kbd>
          </button>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          className="w-full h-10 px-3 rounded-xl flex items-center gap-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/6 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {isDark ? (
            <Sun className="w-4 h-4 shrink-0 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 shrink-0 text-slate-500" />
          )}
          <span className="truncate">{isDark ? 'Light mode' : 'Dark mode'}</span>
        </button>

        {renderItem({ id: 'profile', label: 'Profile', icon: User })}
      </div>
    </aside>
  );
};
