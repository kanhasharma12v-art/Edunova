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
    <header className="app-chrome-nav sticky top-0 z-30 pt-safe glass-bar transition-colors">
      <div className="max-w-7xl mx-auto px-3 min-[390px]:px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-6 min-w-0">
        {/* Brand Lockup (mobile/tablet only; desktop shows brand in left nav rail) */}
        <div className="flex lg:hidden items-center gap-2 sm:gap-2.5 min-w-0 shrink">
          <EduNovaLogo className="w-7 h-7 min-[380px]:w-8 min-[380px]:h-8 sm:w-9 sm:h-9 shrink-0 drop-shadow-[0_4px_10px_rgba(99,22,245,0.22)]" />
          <div className="min-w-0 leading-none">
            <span className="block font-bold text-[16px] min-[380px]:text-[18px] sm:text-[20px] tracking-tight edunova-gradient-text whitespace-nowrap truncate">
              EduNova
            </span>
            <span className="hidden min-[360px]:block text-[9.5px] min-[390px]:text-[10px] font-medium text-slate-500 dark:text-violet-200/70 tracking-wide whitespace-nowrap truncate max-w-[110px] min-[390px]:max-w-[155px] sm:max-w-[220px] mt-0.5">
              {subtitle}
            </span>
          </div>
        </div>

        {/* Center/Left Quick Jump Search Trigger (Desktop/Tablet) */}
        {onOpenQuickJump ? (
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="hidden md:flex flex-1 max-w-md h-10 px-3.5 rounded-xl bg-white/85 dark:bg-[#171336]/80 border border-violet-200/70 dark:border-violet-400/20 shadow-xs items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-violet-200/70 hover:text-slate-800 dark:hover:text-white hover:border-violet-400/70 transition-colors cursor-pointer press-spring whitespace-nowrap"
            aria-label="Search and jump anywhere"
          >
            <span className="inline-flex items-center gap-2 truncate min-w-0">
              <Search className="w-4 h-4 shrink-0 text-violet-600 dark:text-violet-400" />
              <span className="truncate">Search classes, notes, doubts...</span>
            </span>
            <kbd className="font-mono text-[10px] font-semibold text-violet-600/80 dark:text-violet-300/75 shrink-0">
              ⌘K
            </kbd>
          </button>
        ) : (
          <div className="hidden lg:block flex-1" />
        )}

        {/* Right Controls: Search (mobile), Theme, Notifications, Profile */}
        <div className="flex items-center gap-1 min-[380px]:gap-1.5 sm:gap-2 shrink-0">
          {onOpenQuickJump && (
            <button
              type="button"
              onClick={onOpenQuickJump}
              className="md:hidden w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 flex items-center justify-center rounded-xl min-[380px]:rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.28)] text-slate-700 dark:text-violet-100 hover:text-violet-600 transition-colors cursor-pointer press-spring"
              title="Search & jump"
              aria-label="Search and jump anywhere"
            >
              <Search className="w-[17px] h-[17px] min-[380px]:w-[18px] min-[380px]:h-[18px]" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="lg:hidden w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 flex items-center justify-center rounded-xl min-[380px]:rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.28)] text-slate-700 dark:text-violet-100 hover:text-violet-600 transition-colors cursor-pointer press-spring"
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-[17px] h-[17px] min-[380px]:w-[18px] min-[380px]:h-[18px] text-[#ffd426]" /> : <Moon className="w-[17px] h-[17px] min-[380px]:w-[18px] min-[380px]:h-[18px]" />}
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 flex items-center justify-center rounded-xl min-[380px]:rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.28)] text-slate-800 dark:text-violet-100 hover:text-violet-600 transition-colors cursor-pointer press-spring"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-[17px] h-[17px] min-[380px]:w-[18px] min-[380px]:h-[18px] stroke-[2.1]" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-[#09071a] tabular-nums">
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </span>
            )}
          </button>

          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 rounded-full p-[2px] bg-gradient-to-tr from-[#4b1fe0] via-[#6d1cf5] to-[#a855f7] shadow-xs cursor-pointer shrink-0 press-spring"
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
      <div aria-hidden="true" className="h-[1px] w-full nav-gradient-line opacity-35" />
    </header>
  );
};
