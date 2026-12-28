import React from 'react';
import { GraduationCap, Bell, Sun, Moon, LogOut, Search } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  onOpenNotifications: () => void;
  onOpenQuickJump?: () => void;
  unreadNotificationsCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenNotifications,
  onOpenQuickJump,
  unreadNotificationsCount,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { role, activeAssignment, signOut } = useAuth();

  const contextLabel =
    role === 'teacher' && activeAssignment
      ? `${activeAssignment.subjectName} · ${activeAssignment.classLevel}`
      : role === 'admin'
      ? 'Admin'
      : role === 'student'
      ? 'Student Hub'
      : null;

  return (
    <header className="app-chrome-nav sticky top-0 z-40 pt-safe glass-bar transition-colors">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Brand Lockup */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <div className="w-8 h-8 rounded-xl hero-edunova text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <span className="font-extrabold text-base tracking-tight edunova-gradient-text whitespace-nowrap">
            EduNova
          </span>
          {contextLabel && (
            <span className="hidden md:inline text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap truncate max-w-[180px]">
              · {contextLabel}
            </span>
          )}
        </div>

        {/* Center Connected Quick Jump Trigger */}
        {onOpenQuickJump && (
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="hidden sm:flex flex-1 max-w-xs h-9 px-3 rounded-2xl glass-subtle items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-blue-300/80 dark:hover:border-sky-500/40 transition-colors cursor-pointer press-spring"
            aria-label="Search and jump anywhere"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 shrink-0 text-blue-600 dark:text-sky-400" />
              <span className="truncate">Search classes, notes, doubts...</span>
            </span>
            <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 shrink-0 hidden lg:inline">
              ⌘K
            </span>
          </button>
        )}

        {/* Tactile Frosted Glass Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenQuickJump && (
            <button
              type="button"
              onClick={onOpenQuickJump}
              className="sm:hidden w-9 h-9 flex items-center justify-center rounded-2xl glass-subtle text-slate-600 dark:text-slate-200 hover:text-blue-600 dark:hover:text-sky-300 transition-colors cursor-pointer press-spring"
              title="Search & jump"
              aria-label="Search and jump anywhere"
            >
              <Search className="w-[17px] h-[17px]" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-2xl glass-subtle text-slate-600 dark:text-slate-200 hover:text-blue-600 dark:hover:text-sky-300 hover:border-blue-300/80 dark:hover:border-sky-500/40 transition-colors cursor-pointer press-spring"
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-[17px] h-[17px] text-amber-400" /> : <Moon className="w-[17px] h-[17px]" />}
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-2xl glass-subtle text-slate-600 dark:text-slate-200 hover:text-blue-600 dark:hover:text-sky-300 hover:border-blue-300/80 dark:hover:border-sky-500/40 transition-colors cursor-pointer press-spring"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-[17px] h-[17px]" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 text-white text-[10px] font-bold flex items-center justify-center shadow-md shadow-rose-500/40 ring-2 ring-white dark:ring-[#0b1122] tabular-nums">
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={signOut}
            className="h-9 sm:h-10 px-2.5 sm:px-3.5 flex items-center gap-1.5 rounded-2xl glass-subtle text-xs font-semibold text-slate-600 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-700/60 hover:bg-rose-50/80 dark:hover:bg-rose-950/30 transition-colors cursor-pointer whitespace-nowrap shrink-0 press-spring"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>
      <div aria-hidden="true" className="h-[1.5px] w-full nav-gradient-line opacity-55" />
    </header>
  );
};
