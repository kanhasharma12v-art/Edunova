import React from 'react';
import { Bell, Sun, Moon, Search } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { EduNovaLogo } from './EduNovaLogo';
import defaultAvatar3d from '../assets/images/student_avatar_3d_1798131028699.jpg';

interface NavbarProps {
  onOpenNotifications: () => void;
  onOpenQuickJump?: () => void;
  onOpenProfile?: () => void;
  unreadNotificationsCount: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenNotifications,
  onOpenQuickJump,
  onOpenProfile,
  unreadNotificationsCount,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { role, activeAssignment, userProfile } = useAuth();

  const subtitle =
    role === 'teacher' && activeAssignment
      ? `${activeAssignment.subjectName} • ${activeAssignment.classLevel}`
      : role === 'admin'
      ? 'Admin Control Center'
      : 'Learn • Practice • Excel';

  const avatarSrc = userProfile?.photoURL || defaultAvatar3d;

  return (
    <header className="app-chrome-nav sticky top-0 z-40 pt-safe glass-bar transition-colors">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Brand Lockup matching reference */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <EduNovaLogo className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 drop-shadow-[0_4px_10px_rgba(99,22,245,0.22)]" />
          <div className="min-w-0 leading-none">
            <span className="block font-extrabold text-[19px] sm:text-[21px] tracking-tight edunova-gradient-text whitespace-nowrap">
              EduNova
            </span>
            <span className="block text-[9.5px] sm:text-[10.5px] font-semibold text-slate-500 dark:text-violet-200/70 tracking-wide whitespace-nowrap truncate max-w-[165px] sm:max-w-[220px] mt-0.5">
              {subtitle}
            </span>
          </div>
        </div>

        {/* Center Quick Jump Trigger (Desktop/Tablet) */}
        {onOpenQuickJump && (
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="hidden md:flex flex-1 max-w-xs h-10 px-3.5 rounded-2xl bg-white/85 dark:bg-[#171336]/80 border border-violet-200/70 dark:border-violet-400/20 shadow-xs items-center justify-between gap-2 text-xs text-slate-500 dark:text-violet-200/65 hover:text-slate-800 dark:hover:text-white hover:border-violet-400/70 transition-colors cursor-pointer press-spring"
            aria-label="Search and jump anywhere"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
              <span className="truncate">Search classes, notes, doubts...</span>
            </span>
            <span className="text-[10px] font-bold text-violet-500/80 dark:text-violet-300/70 shrink-0">
              ⌘K
            </span>
          </button>
        )}

        {/* Right Controls: Search (mobile), Theme, Notification Bell with count, Avatar, Sign Out */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenQuickJump && (
            <button
              type="button"
              onClick={onOpenQuickJump}
              className="md:hidden w-9 h-9 flex items-center justify-center rounded-full bg-white/80 dark:bg-[#171336]/80 border border-violet-200/60 dark:border-violet-400/20 text-slate-700 dark:text-violet-100 hover:text-violet-600 transition-colors cursor-pointer press-spring"
              title="Search & jump"
              aria-label="Search and jump anywhere"
            >
              <Search className="w-[17px] h-[17px]" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white/80 dark:bg-[#171336]/80 border border-violet-200/60 dark:border-violet-400/20 text-slate-700 dark:text-violet-100 hover:text-violet-600 transition-colors cursor-pointer press-spring"
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-[17px] h-[17px] text-[#ffd426]" /> : <Moon className="w-[17px] h-[17px]" />}
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white/80 dark:bg-[#171336]/80 border border-violet-200/60 dark:border-violet-400/20 text-slate-800 dark:text-violet-100 hover:text-violet-600 transition-colors cursor-pointer press-spring"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-[18px] h-[18px] stroke-[2.1]" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[19px] h-[19px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-md shadow-rose-500/40 ring-2 ring-white dark:ring-[#09071a] tabular-nums">
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </span>
            )}
          </button>

          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full p-[2px] bg-gradient-to-tr from-[#4b1fe0] via-[#6d1cf5] to-[#a855f7] shadow-sm cursor-pointer shrink-0 press-spring"
              title="Open Profile"
              aria-label="Open Profile"
            >
              <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-slate-900">
                <img
                  src={avatarSrc}
                  alt={userProfile?.displayName || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-top"
                />
              </div>
            </button>
          )}

        </div>
      </div>
      <div aria-hidden="true" className="h-[1.5px] w-full nav-gradient-line opacity-45" />
    </header>
  );
};
