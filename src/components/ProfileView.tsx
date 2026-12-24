import React, { useState } from 'react';
import {
  Bookmark,
  Award,
  Layers,
  CheckCircle2,
  HelpCircle,
  LogOut,
  LogIn,
  ArrowRight,
  Flame,
  Sparkles,
  Lock,
  RefreshCw,
  BrainCircuit,
  Trophy,
  GraduationCap,
  LayoutGrid,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BookmarkItem, UserBadge } from '../types';
import {
  evaluateUserBadges,
  persistBadgesToFirestore,
  fireBadgeConfetti,
} from '../lib/badges';

interface ProfileViewProps {
  stats: {
    doubtsAsked: number;
    doubtsSolved: number;
    flashcardsReviewed: number;
    quizzesAttempted: number;
  };
  bookmarks: BookmarkItem[];
  onOpenBookmark: (bookmark: BookmarkItem) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onOpenAuthEntry?: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  stats,
  bookmarks,
  onOpenBookmark,
  onRemoveBookmark,
}) => {
  const {
    userProfile,
    role,
    currentUser,
    teacherAssignments,
    activeAssignment,
    selectAssignment,
    openClassPicker,
    signInWithGoogle,
    signOut,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<'profile' | 'badges' | 'bookmarks'>('profile');
  const [bookmarkTypeFilter, setBookmarkTypeFilter] = useState<'all' | 'material' | 'doubt' | 'flashcard'>('all');
  const [selectedBadge, setSelectedBadge] = useState<UserBadge | null>(null);
  const [syncingBadges, setSyncingBadges] = useState(false);
  const [badgeToastMessage, setBadgeToastMessage] = useState<string | null>(null);
  const [switchingClassId, setSwitchingClassId] = useState<string | null>(null);

  // Real streak strictly from real activity (never hardcoded!)
  const realStreakDays =
    stats.doubtsAsked > 0 ||
    stats.doubtsSolved > 0 ||
    stats.flashcardsReviewed > 0 ||
    stats.quizzesAttempted > 0
      ? 1
      : 0;

  const { badges } = evaluateUserBadges(
    {
      ...stats,
      bookmarksCount: bookmarks.length,
      streakDays: realStreakDays,
    },
    userProfile
  );

  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const totalXp = badges
    .filter((b) => b.unlocked)
    .reduce((acc, b) => acc + (b.xpReward || 100), 0);

  const handleClaimOrSyncBadges = async () => {
    setSyncingBadges(true);
    try {
      const evaluation = evaluateUserBadges(
        {
          ...stats,
          bookmarksCount: bookmarks.length,
          streakDays: realStreakDays,
        },
        userProfile
      );

      const allUnlocked = evaluation.badges.filter((b) => b.unlocked);
      const recordsToSave = allUnlocked.map((b) => ({
        badgeId: b.id,
        earnedAt: b.earnedAt || new Date().toISOString(),
      }));

      const targetId = currentUser?.uid || userProfile?.id || 'student-demo-101';
      await persistBadgesToFirestore(targetId, recordsToSave);

      if (evaluation.newlyUnlocked.length > 0) {
        fireBadgeConfetti();
        setBadgeToastMessage(`Unlocked ${evaluation.newlyUnlocked.length} new badge(s).`);
      } else {
        setBadgeToastMessage(`Badges synced (${allUnlocked.length}/${badges.length} unlocked).`);
      }
    } finally {
      setSyncingBadges(false);
      setTimeout(() => setBadgeToastMessage(null), 3500);
    }
  };

  const handleSwitchClass = async (assignmentId: string) => {
    if (assignmentId === activeAssignment?.id) return;
    setSwitchingClassId(assignmentId);
    try {
      await selectAssignment(assignmentId);
    } finally {
      setSwitchingClassId(null);
    }
  };

  const filteredBookmarks = bookmarks.filter((b) =>
    bookmarkTypeFilter === 'all' ? true : b.itemType === bookmarkTypeFilter
  );

  const roleSubtitle =
    role === 'teacher' && activeAssignment
      ? `${activeAssignment.subjectName} · ${activeAssignment.classLevel} (${activeAssignment.batchId})`
      : role === 'admin'
      ? 'Platform Administrator'
      : userProfile?.grade || 'Student';

  const initials = (userProfile?.displayName || 'EduNova')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="space-y-6 pb-28">
      {/* Subtle toast */}
      {badgeToastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-xl shadow-lg text-xs font-semibold">
          {badgeToastMessage}
        </div>
      )}

      {/* Profile Header */}
      <section className="glass-panel rounded-3xl p-5 sm:p-6 animate-slide-up">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {userProfile?.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={userProfile.displayName || 'Profile'}
                className="w-16 h-16 rounded-2xl object-cover border-2 border-white dark:border-slate-700 shadow-md shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl hero-edunova text-white flex items-center justify-center font-extrabold text-xl shrink-0">
                {initials}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
                  {userProfile?.displayName || 'EduNova Scholar'}
                </h1>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 capitalize">
                  · {role}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {userProfile?.email || roleSubtitle}
              </p>
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mt-1.5 tabular-nums flex-wrap">
                <span>{roleSubtitle}</span>
                {role === 'student' && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                      <Flame className="w-3.5 h-3.5" />
                      {realStreakDays} day streak
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <Trophy className="w-3.5 h-3.5" />
                      {totalXp} XP
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser || role === 'teacher' || role === 'admin' ? (
              <button
                type="button"
                onClick={signOut}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-rose-300 hover:text-rose-600 dark:hover:border-rose-800 dark:hover:text-rose-400 transition cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-emerald-500 transition cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="flex items-center gap-5 mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold overflow-x-auto scrollbar-none">
          {[
            { id: 'profile' as const, label: 'Overview' },
            ...(role === 'student'
              ? [{ id: 'badges' as const, label: `Badges (${unlockedCount}/${badges.length})` }]
              : []),
            { id: 'bookmarks' as const, label: `Saved (${bookmarks.length})` },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`pb-2 border-b-2 transition cursor-pointer whitespace-nowrap tabular-nums ${
                  active
                    ? 'border-emerald-600 dark:border-emerald-400 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Teacher Class Switcher inside Profile */}
      {role === 'teacher' && teacherAssignments.length > 0 && activeTab === 'profile' && (
        <section className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Assigned Classes</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {teacherAssignments.length > 1
                  ? 'Switch between your assigned classes anytime. Your entire dashboard, doubts, and schedule update instantly.'
                  : 'Your current verified teaching assignment.'}
              </p>
            </div>
            {teacherAssignments.length > 1 && (
              <button
                type="button"
                onClick={openClassPicker}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Class Picker</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {teacherAssignments.map((asgn) => {
              const isCurrent = asgn.id === activeAssignment?.id;
              const isBusy = switchingClassId === asgn.id;
              return (
                <button
                  key={asgn.id}
                  type="button"
                  disabled={Boolean(switchingClassId)}
                  onClick={() => handleSwitchClass(asgn.id)}
                  className={`text-left p-3.5 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                    isCurrent
                      ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {asgn.classLevel} · {asgn.subjectName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {asgn.stream} · {asgn.batchId}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold shrink-0 ${
                      isCurrent
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {isBusy ? 'Switching...' : isCurrent ? 'Active' : 'Switch'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* OVERVIEW TAB */}
      {activeTab === 'profile' && (
        <div className="space-y-4">
          {/* Glass Stats Strip */}
          <section className="glass-panel rounded-3xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/60 dark:divide-slate-800">
            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Doubts Asked</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {stats.doubtsAsked}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Doubts Solved</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                {stats.doubtsSolved}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Cards Mastered</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {stats.flashcardsReviewed}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Quizzes Taken</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {stats.quizzesAttempted}
              </div>
            </div>
          </section>

          {role === 'student' && (
            <section className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span className="tabular-nums">
                    Academic Badges · {unlockedCount} of {badges.length} unlocked
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Earn milestones as you ask doubts, review cards, and complete quizzes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('badges')}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span>View Badges</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </section>
          )}

          {/* Account Info */}
          <section className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                {currentUser ? 'Google Account Connected' : 'Verified Role Session'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {userProfile?.email ? `Signed in as ${userProfile.email}` : 'Active authenticated session'}
              </p>
            </div>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </section>
        </div>
      )}

      {/* BADGES TAB */}
      {activeTab === 'badges' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Academic Badges</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Milestones automatically saved to your profile.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClaimOrSyncBadges}
              disabled={syncingBadges}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingBadges ? 'animate-spin' : ''}`} />
              <span>{syncingBadges ? 'Syncing...' : 'Sync Badges'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {badges.map((badge) => {
              const pct = Math.min(100, Math.round((badge.currentProgress / badge.milestoneReq) * 100));
              return (
                <button
                  key={badge.id}
                  type="button"
                  onClick={() => setSelectedBadge(badge)}
                  className={`text-left p-4 rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-3 ${
                    badge.unlocked
                      ? 'bg-white dark:bg-[#0f172a] border-emerald-300 dark:border-emerald-700/70'
                      : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-80 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {badge.tier}
                    </span>
                    {badge.unlocked ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Unlocked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Lock className="w-3 h-3" />
                        Locked
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center mb-2 ${
                        badge.unlocked
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
                      }`}
                    >
                      {badge.id === 'doubts-10' && <CheckCircle2 className="w-4 h-4" />}
                      {badge.id === 'flashcard-master' && <Layers className="w-4 h-4" />}
                      {badge.id === 'doubts-1' && <HelpCircle className="w-4 h-4" />}
                      {badge.id === 'doubts-5' && <Sparkles className="w-4 h-4" />}
                      {badge.id === 'flashcard-starter' && <BrainCircuit className="w-4 h-4" />}
                      {badge.id === 'quiz-ace' && <Award className="w-4 h-4" />}
                      {badge.id === 'streak-champion' && <Flame className="w-4 h-4" />}
                      {badge.id === 'curator-scholar' && <Bookmark className="w-4 h-4" />}
                    </div>
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white leading-tight">
                      {badge.title}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {badge.description}
                    </p>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>+{badge.xpReward} XP</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {badge.currentProgress}/{badge.milestoneReq}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${badge.unlocked ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-600'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {selectedBadge && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setSelectedBadge(null)}
            >
              <div
                className="bg-white dark:bg-[#0f172a] rounded-2xl max-w-sm w-full p-6 space-y-4 border border-slate-200 dark:border-slate-800 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    {selectedBadge.tier} tier
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {selectedBadge.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {selectedBadge.description}
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800 text-xs tabular-nums">
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Progress</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {selectedBadge.currentProgress} / {selectedBadge.milestoneReq}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Status</span>
                    <span className={selectedBadge.unlocked ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>
                      {selectedBadge.unlocked ? 'Unlocked' : 'In progress'}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Reward</span>
                    <span className="font-semibold text-slate-900 dark:text-white">+{selectedBadge.xpReward} XP</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedBadge(null)}
                  className="w-full h-9 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* BOOKMARKS TAB */}
      {activeTab === 'bookmarks' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Saved Items</h2>
            <div className="flex items-center gap-1 text-xs">
              {(['all', 'material', 'doubt', 'flashcard'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setBookmarkTypeFilter(type)}
                  className={`px-2.5 py-1.5 rounded-lg capitalize font-semibold transition cursor-pointer ${
                    bookmarkTypeFilter === type
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          {filteredBookmarks.length === 0 ? (
            <div className="bg-white dark:bg-[#0f172a] rounded-2xl p-10 text-center border border-slate-200 dark:border-slate-800 space-y-2">
              <Bookmark className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">No saved items</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bookmark notes, doubts, or flashcards to keep them handy here.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              {filteredBookmarks.map((bm) => (
                <div
                  key={bm.id}
                  onClick={() => onOpenBookmark(bm)}
                  className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 capitalize tabular-nums">
                      {bm.itemType} · {new Date(bm.createdAt).toLocaleDateString()}
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                      {bm.title}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                      {bm.snippet}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveBookmark(bm.id);
                    }}
                    className="text-xs font-semibold text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 px-2 py-1 shrink-0 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
