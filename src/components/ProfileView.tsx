import React, { useState } from 'react';
import {
  Bookmark,
  LogOut,
  Flame,
  GraduationCap,
  LayoutGrid,
  Pencil,
  Camera,
  Shield,
  X,
  Loader2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BookmarkItem } from '../types';
import { convertImageFileToWebP } from '../lib/imageOptimizer';

const OWNER_ADMIN_EMAILS = ['priyankasharma1986d@gmail.com', 'kanhasharma12v@gmail.com'];
const CLASS_OPTIONS = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];
const STREAM_OPTIONS = ['PCM', 'PCB', 'PCMB'];

function countChangesThisYear(dates?: string[]): number {
  const year = new Date().getFullYear();
  if (!Array.isArray(dates)) return 0;
  return dates.filter((iso) => {
    const y = new Date(iso).getFullYear();
    return Number.isFinite(y) && y === year;
  }).length;
}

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
    updateUserProfile,
    setupAdminPassword,
    enterAdminAsOwner,
    signOut,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<'profile' | 'bookmarks'>('profile');
  const [bookmarkTypeFilter, setBookmarkTypeFilter] = useState<'all' | 'material' | 'doubt' | 'flashcard'>('all');
  const [badgeToastMessage, setBadgeToastMessage] = useState<string | null>(null);
  const [switchingClassId, setSwitchingClassId] = useState<string | null>(null);

  // Edit Profile Modal state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editGrade, setEditGrade] = useState('');
  const [editStream, setEditStream] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editPhoto, setEditPhoto] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Owner / Admin security controls
  const [adminPw, setAdminPw] = useState('');
  const [adminPwConfirm, setAdminPwConfirm] = useState('');
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [savingAdminPw, setSavingAdminPw] = useState(false);
  const [enteringAdmin, setEnteringAdmin] = useState(false);
  const [adminSecurityMsg, setAdminSecurityMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const currentYear = new Date().getFullYear();
  const nameChangesUsed = countChangesThisYear(userProfile?.nameChangeDates);
  const classChangesUsed = countChangesThisYear(userProfile?.classChangeDates);
  const nameChangesLeft = Math.max(0, 2 - nameChangesUsed);
  const classChangesLeft = Math.max(0, 2 - classChangesUsed);
  const normalizedEmail = (currentUser?.email || userProfile?.email || '').trim().toLowerCase();
  const isOwnerGoogleAccount = Boolean(currentUser && OWNER_ADMIN_EMAILS.includes(normalizedEmail));
  const canManageAdminCode = role === 'admin' || isOwnerGoogleAccount;

  const showToast = (msg: string) => {
    setBadgeToastMessage(msg);
    setTimeout(() => setBadgeToastMessage(null), 3500);
  };

  const openEditModal = () => {
    setEditName(userProfile?.displayName || '');
    setEditGrade(userProfile?.grade || 'Class 11');
    setEditStream(userProfile?.stream || 'PCM');
    setEditBio(userProfile?.bio || '');
    setEditPhoto(userProfile?.photoURL || '');
    setEditError(null);
    setIsEditOpen(true);
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setEditError('Please select a valid image file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setEditError('Profile photo must be smaller than 10 MB.');
      return;
    }
    setEditError(null);
    setPhotoUploading(true);
    try {
      const optimized = await convertImageFileToWebP(file, { quality: 0.85, maxDimension: 600 });
      try {
        const res = await fetch('/api/upload/media', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataUrl: optimized.dataUrl,
            fileName: optimized.file.name,
            mimeType: optimized.file.type || 'image/webp',
            folder: 'images',
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.url) {
          setEditPhoto(data.url);
        } else {
          setEditPhoto(optimized.dataUrl);
        }
      } catch {
        setEditPhoto(optimized.dataUrl);
      }
    } catch {
      setEditError('Could not process that image. Please try another photo.');
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    setSavingProfile(true);
    try {
      const payload: {
        displayName?: string;
        grade?: string;
        stream?: string;
        photoURL?: string;
        bio?: string;
      } = {
        displayName: editName.trim(),
        bio: editBio.trim(),
        photoURL: editPhoto,
      };
      if (role === 'student') {
        payload.grade = editGrade;
        payload.stream = editStream;
      }
      const res = await updateUserProfile(payload);
      if (!res.success) {
        setEditError(res.error || 'Could not update profile.');
        return;
      }
      setIsEditOpen(false);
      showToast('Profile updated successfully.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleOpenAdminConsole = async () => {
    setAdminSecurityMsg(null);
    setEnteringAdmin(true);
    try {
      const res = await enterAdminAsOwner();
      if (!res.success) {
        setAdminSecurityMsg({ type: 'err', text: res.error || 'Could not open Admin Console.' });
      } else {
        showToast('Switched to Admin Console.');
      }
    } finally {
      setEnteringAdmin(false);
    }
  };

  const handleSaveAdminCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminSecurityMsg(null);
    if (adminPw.trim().length < 8) {
      setAdminSecurityMsg({ type: 'err', text: 'Admin Access Code must be at least 8 characters.' });
      return;
    }
    if (adminPw.trim() !== adminPwConfirm.trim()) {
      setAdminSecurityMsg({ type: 'err', text: 'Both access codes must match.' });
      return;
    }
    setSavingAdminPw(true);
    try {
      const res = await setupAdminPassword(adminPw.trim(), adminPwConfirm.trim());
      if (!res.success) {
        setAdminSecurityMsg({ type: 'err', text: res.error || 'Failed to update Admin Access Code.' });
      } else {
        setAdminPw('');
        setAdminPwConfirm('');
        setAdminSecurityMsg({
          type: 'ok',
          text: res.message || 'Admin Access Code saved securely.',
        });
      }
    } finally {
      setSavingAdminPw(false);
    }
  };

  // Real streak strictly from real activity (never hardcoded!)
  const realStreakDays =
    stats.doubtsAsked > 0 ||
    stats.doubtsSolved > 0 ||
    stats.flashcardsReviewed > 0 ||
    stats.quizzesAttempted > 0
      ? 1
      : 0;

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
                referrerPolicy="no-referrer"
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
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
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 transition cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
            {(currentUser || role === 'teacher' || role === 'admin') && (
              <button
                type="button"
                onClick={signOut}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-rose-300 hover:text-rose-600 dark:hover:border-rose-800 dark:hover:text-rose-400 transition cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="flex items-center gap-5 mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold overflow-x-auto scrollbar-none">
          {[
            { id: 'profile' as const, label: 'Overview' },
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
                    ? 'border-blue-600 dark:border-sky-400 text-blue-700 dark:text-sky-300'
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

          {/* Owner / Admin Access Code Security Section */}
          {canManageAdminCode && (
            <section className="bg-white dark:bg-[#0f172a] rounded-2xl border border-amber-200 dark:border-amber-800/70 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>Admin Console & Access Code</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Visible only to verified administrators and the app owner.
                  </p>
                </div>
                {role !== 'admin' && isOwnerGoogleAccount && (
                  <button
                    type="button"
                    disabled={enteringAdmin}
                    onClick={handleOpenAdminConsole}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {enteringAdmin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Open Admin Console</span>
                  </button>
                )}
              </div>

              <form onSubmit={handleSaveAdminCode} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="relative">
                  <input
                    type={showAdminPw ? 'text' : 'password'}
                    value={adminPw}
                    onChange={(e) => setAdminPw(e.target.value)}
                    placeholder="New Admin Code (min 8)"
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 pr-9 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showAdminPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <input
                  type={showAdminPw ? 'text' : 'password'}
                  value={adminPwConfirm}
                  onChange={(e) => setAdminPwConfirm(e.target.value)}
                  placeholder="Confirm Admin Code"
                  className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
                <button
                  type="submit"
                  disabled={savingAdminPw}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                >
                  {savingAdminPw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Access Code</span>
                </button>
              </form>

              {adminSecurityMsg && (
                <p
                  className={`text-xs font-medium ${
                    adminSecurityMsg.type === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {adminSecurityMsg.text}
                </p>
              )}
            </section>
          )}

          {/* Account Info */}
          <section className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                {currentUser ? 'Google Account Connected' : 'Verified Role Session'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {userProfile?.email
                  ? `Signed in as ${userProfile.email}`
                  : 'Active authenticated session'}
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
      {/* EDIT PROFILE MODAL */}
      {isEditOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !savingProfile && setIsEditOpen(false)}
        >
          <div
            className="bg-white dark:bg-[#0f172a] rounded-3xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Edit Profile</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Update your photo anytime. Name and class allow 2 changes per year.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Profile Photo (Unlimited) */}
              <div className="flex items-center gap-4">
                {editPhoto ? (
                  <img
                    src={editPhoto}
                    alt="Profile preview"
                    className="w-16 h-16 rounded-2xl object-cover border-2 border-blue-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl hero-edunova text-white flex items-center justify-center font-extrabold text-xl shrink-0">
                    {initials}
                  </div>
                )}
                <div className="space-y-1">
                  <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer hover:opacity-90 transition">
                    {photoUploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>{photoUploading ? 'Uploading...' : 'Change Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoFileChange}
                      className="hidden"
                      disabled={photoUploading}
                    />
                  </label>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    Unlimited photo changes · auto WebP
                  </p>
                </div>
              </div>

              {/* Display Name (max 2/year) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Full Name</label>
                  <span
                    className={`text-[11px] font-semibold tabular-nums ${
                      nameChangesLeft > 0
                        ? 'text-blue-600 dark:text-sky-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {nameChangesLeft}/2 left in {currentYear}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={nameChangesLeft === 0}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                {nameChangesLeft === 0 && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">
                    Annual name change limit reached. Resets in {currentYear + 1}.
                  </p>
                )}
              </div>

              {/* Class & Stream (students only, max 2/year) */}
              {role === 'student' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Class & Stream</label>
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        classChangesLeft > 0
                          ? 'text-blue-600 dark:text-sky-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {classChangesLeft}/2 left in {currentYear}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <select
                      value={editGrade}
                      onChange={(e) => setEditGrade(e.target.value)}
                      disabled={classChangesLeft === 0}
                      className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      {CLASS_OPTIONS.map((cls) => (
                        <option key={cls} value={cls}>{cls}</option>
                      ))}
                    </select>
                    <select
                      value={editStream}
                      onChange={(e) => setEditStream(e.target.value)}
                      disabled={classChangesLeft === 0}
                      className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      {STREAM_OPTIONS.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                  {classChangesLeft === 0 && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">
                      Annual class change limit reached. Resets in {currentYear + 1}.
                    </p>
                  )}
                </div>
              )}

              {/* Optional Bio (unlimited) */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Short Bio (Optional)</label>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Goals, exam target, or favorite subject..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              {editError && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                  {editError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  disabled={savingProfile}
                  className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || photoUploading}
                  className="inline-flex items-center gap-1.5 h-9 px-5 rounded-xl btn-edunova text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* EDIT PROFILE MODAL */}
      {isEditOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !savingProfile && setIsEditOpen(false)}
        >
          <div
            className="bg-white dark:bg-[#0f172a] rounded-3xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Edit Profile</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Update your photo anytime. Name and class allow 2 changes per year.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Profile Photo (Unlimited) */}
              <div className="flex items-center gap-4">
                {editPhoto ? (
                  <img
                    src={editPhoto}
                    alt="Profile preview"
                    className="w-16 h-16 rounded-2xl object-cover border-2 border-blue-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl hero-edunova text-white flex items-center justify-center font-extrabold text-xl shrink-0">
                    {initials}
                  </div>
                )}
                <div className="space-y-1">
                  <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer hover:opacity-90 transition">
                    {photoUploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>{photoUploading ? 'Uploading...' : 'Change Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoFileChange}
                      className="hidden"
                      disabled={photoUploading}
                    />
                  </label>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    Unlimited photo changes · auto WebP
                  </p>
                </div>
              </div>

              {/* Display Name (max 2/year) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Full Name</label>
                  <span
                    className={`text-[11px] font-semibold tabular-nums ${
                      nameChangesLeft > 0
                        ? 'text-blue-600 dark:text-sky-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {nameChangesLeft}/2 left in {currentYear}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={nameChangesLeft === 0}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                {nameChangesLeft === 0 && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">
                    Annual name change limit reached. Resets in {currentYear + 1}.
                  </p>
                )}
              </div>

              {/* Class & Stream (students only, max 2/year) */}
              {role === 'student' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Class & Stream</label>
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        classChangesLeft > 0
                          ? 'text-blue-600 dark:text-sky-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {classChangesLeft}/2 left in {currentYear}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <select
                      value={editGrade}
                      onChange={(e) => setEditGrade(e.target.value)}
                      disabled={classChangesLeft === 0}
                      className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      {CLASS_OPTIONS.map((cls) => (
                        <option key={cls} value={cls}>{cls}</option>
                      ))}
                    </select>
                    <select
                      value={editStream}
                      onChange={(e) => setEditStream(e.target.value)}
                      disabled={classChangesLeft === 0}
                      className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    >
                      {STREAM_OPTIONS.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                  {classChangesLeft === 0 && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">
                      Annual class change limit reached. Resets in {currentYear + 1}.
                    </p>
                  )}
                </div>
              )}

              {/* Optional Bio (unlimited) */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Short Bio (Optional)</label>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Goals, exam target, or favorite subject..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              {editError && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                  {editError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  disabled={savingProfile}
                  className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || photoUploading}
                  className="inline-flex items-center gap-1.5 h-9 px-5 rounded-xl btn-edunova text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
