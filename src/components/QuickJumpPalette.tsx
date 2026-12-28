import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Home,
  Radio,
  BookOpen,
  HelpCircle,
  MessageSquare,
  Sparkles,
  User,
  Folder,
  Layers,
  Plus,
  Bell,
  Sun,
  Moon,
  ArrowRight,
  GraduationCap,
  X,
  FileQuestion,
} from 'lucide-react';
import {
  ChapterFolder,
  Doubt,
  LiveClass,
  SubjectFolder,
  TabType,
  TeacherAssignment,
  UserRole,
} from '../types';

export interface QuickJumpPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  role: UserRole | null;
  subjectFolders: SubjectFolder[];
  chapterFolders: ChapterFolder[];
  liveClasses: LiveClass[];
  doubts: Doubt[];
  teacherAssignments?: TeacherAssignment[];
  activeAssignmentId?: string | null;
  isDark: boolean;
  onNavigateTab: (tab: TabType) => void;
  onOpenAskDoubt: (mode?: 'type' | 'upload') => void;
  onOpenAITutor: (initialQuery?: string, initialTab?: 'doubt' | 'flashcards' | 'quiz' | 'mistakes') => void;
  onOpenDoubt: (doubt: Doubt) => void;
  onOpenNotifications: () => void;
  onToggleTheme: () => void;
  onSwitchAssignment?: (assignmentId: string) => Promise<unknown> | void;
}

interface JumpItem {
  id: string;
  group: 'Pages' | 'Actions' | 'Subjects' | 'Chapters' | 'Live' | 'Doubts' | 'Classes';
  title: string;
  subtitle: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export const QuickJumpPalette: React.FC<QuickJumpPaletteProps> = ({
  isOpen,
  onClose,
  role,
  subjectFolders,
  chapterFolders,
  liveClasses,
  doubts,
  teacherAssignments = [],
  activeAssignmentId,
  isDark,
  onNavigateTab,
  onOpenAskDoubt,
  onOpenAITutor,
  onOpenDoubt,
  onOpenNotifications,
  onToggleTheme,
  onSwitchAssignment,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const allItems = useMemo<JumpItem[]>(() => {
    const items: JumpItem[] = [
      {
        id: 'nav-home',
        group: 'Pages',
        title: role === 'admin' ? 'Admin Command Center' : role === 'teacher' ? 'Teacher Workspace' : 'Home Dashboard',
        subtitle: 'Overview, recent updates & quick links',
        keywords: 'home dashboard overview start main',
        icon: Home,
        onSelect: () => onNavigateTab('home'),
      },
      {
        id: 'nav-live',
        group: 'Pages',
        title: 'Live Classes & Recordings',
        subtitle: role === 'student' ? 'Join live streams & watch replays' : 'Schedule, host & upload videos',
        keywords: 'live class stream recording video schedule replay',
        icon: Radio,
        onSelect: () => onNavigateTab('live'),
      },
      {
        id: 'nav-learn',
        group: 'Pages',
        title: 'Study Library',
        subtitle: 'Subject folders, chapters, notes, DPPs & tests',
        keywords: 'learn library notes pdf dpp materials subject chapter folders',
        icon: BookOpen,
        onSelect: () => onNavigateTab('learn'),
      },
      {
        id: 'nav-doubts',
        group: 'Pages',
        title: 'Doubts Hub',
        subtitle: role === 'teacher' ? 'Pending student questions queue' : 'Ask & track faculty solutions',
        keywords: 'doubts questions solutions help pending solved',
        icon: HelpCircle,
        onSelect: () => onNavigateTab('doubts'),
      },
      {
        id: 'nav-community',
        group: 'Pages',
        title: 'Community Groups',
        subtitle: 'Class discussions & study announcements',
        keywords: 'community groups chat class discussion announcements',
        icon: MessageSquare,
        onSelect: () => onNavigateTab('community'),
      },
      {
        id: 'nav-ai',
        group: 'Pages',
        title: 'AI Tutor',
        subtitle: 'Instant explanations, voice & image doubt solver',
        keywords: 'ai tutor assistant gemini ask explain solve voice',
        icon: Sparkles,
        onSelect: () => onOpenAITutor(undefined, 'doubt'),
      },
      {
        id: 'nav-profile',
        group: 'Pages',
        title: 'Profile & Saved Bookmarks',
        subtitle: 'Account details, class & saved items',
        keywords: 'profile account settings bookmarks saved',
        icon: User,
        onSelect: () => onNavigateTab('profile'),
      },
    ];

    if (role !== 'admin') {
      items.push(
        {
          id: 'act-ask-doubt',
          group: 'Actions',
          title: 'Ask a New Doubt',
          subtitle: 'Type a question or upload a photo',
          keywords: 'ask doubt new question photo upload',
          icon: Plus,
          onSelect: () => onOpenAskDoubt('type'),
        },
        {
          id: 'act-quiz',
          group: 'Actions',
          title: 'Practice Quizzes & Flashcards',
          subtitle: 'Open active recall & timed test studio',
          keywords: 'quiz test flashcards practice revision mistakes',
          icon: FileQuestion,
          onSelect: () => onOpenAITutor(undefined, 'quiz'),
        }
      );
    }

    items.push(
      {
        id: 'act-notifs',
        group: 'Actions',
        title: 'Notifications',
        subtitle: 'View recent alerts and class updates',
        keywords: 'notifications alerts updates bell',
        icon: Bell,
        onSelect: onOpenNotifications,
      },
      {
        id: 'act-theme',
        group: 'Actions',
        title: isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        subtitle: 'Toggle display appearance',
        keywords: 'theme dark light mode appearance',
        icon: isDark ? Sun : Moon,
        onSelect: onToggleTheme,
      }
    );

    if (role === 'teacher' && teacherAssignments.length > 1 && onSwitchAssignment) {
      for (const a of teacherAssignments) {
        const isCurrent = a.id === activeAssignmentId;
        items.push({
          id: `assign-${a.id}`,
          group: 'Classes',
          title: `${a.classLevel} · ${a.subjectName}`,
          subtitle: isCurrent ? 'Current active class' : `Switch workspace · ${a.stream || ''} ${a.batchId || ''}`.trim(),
          keywords: `switch class ${a.classLevel} ${a.subjectName} ${a.stream || ''} ${a.batchId || ''}`,
          icon: GraduationCap,
          onSelect: () => {
            void onSwitchAssignment(a.id);
            onNavigateTab('home');
          },
        });
      }
    }

    for (const cls of liveClasses.slice(0, 8)) {
      const status = String(cls.status || '').toUpperCase();
      items.push({
        id: `live-${cls.id}`,
        group: 'Live',
        title: cls.title,
        subtitle: `${status === 'LIVE' ? 'Live Now' : status === 'AVAILABLE' ? 'Recording' : 'Scheduled'} · ${cls.subjectName || cls.classLevel || 'Class'}`,
        keywords: `${cls.title} ${cls.subjectName || ''} ${cls.teacherName || ''} ${cls.classLevel || ''} ${status}`,
        icon: Radio,
        onSelect: () => onNavigateTab('live'),
      });
    }

    for (const sf of subjectFolders.slice(0, 12)) {
      const clsSummary =
        sf.classLevels && sf.classLevels.length > 0 ? sf.classLevels.join(', ') : 'All Classes';
      items.push({
        id: `subj-${sf.id}`,
        group: 'Subjects',
        title: sf.name,
        subtitle: `Subject folder · ${clsSummary}`,
        keywords: `${sf.name} ${clsSummary} subject folder library`,
        icon: Folder,
        onSelect: () => onNavigateTab('learn'),
      });
    }

    for (const cf of chapterFolders.slice(0, 14)) {
      items.push({
        id: `chap-${cf.id}`,
        group: 'Chapters',
        title: cf.name,
        subtitle: cf.description ? `Chapter · ${cf.description}` : 'Chapter folder in Study Library',
        keywords: `${cf.name} ${cf.description || ''} chapter folder library`,
        icon: Layers,
        onSelect: () => onNavigateTab('learn'),
      });
    }

    for (const d of doubts.slice(0, 10)) {
      if (d.studentDeleted) continue;
      items.push({
        id: `doubt-${d.id}`,
        group: 'Doubts',
        title: d.questionText || d.chapterTitle || d.subjectName,
        subtitle: `${d.subjectName}${d.chapterTitle ? ` · ${d.chapterTitle}` : ''} · ${d.status}`,
        keywords: `${d.questionText || ''} ${d.subjectName || ''} ${d.chapterTitle || ''} ${d.studentName || ''} doubt`,
        icon: HelpCircle,
        onSelect: () => onOpenDoubt(d),
      });
    }

    return items;
  }, [
    role,
    subjectFolders,
    chapterFolders,
    liveClasses,
    doubts,
    teacherAssignments,
    activeAssignmentId,
    isDark,
    onNavigateTab,
    onOpenAskDoubt,
    onOpenAITutor,
    onOpenDoubt,
    onOpenNotifications,
    onToggleTheme,
    onSwitchAssignment,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return allItems.filter((item) => item.group === 'Pages' || item.group === 'Actions' || item.group === 'Classes' || item.group === 'Live').slice(0, 14);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return allItems
      .filter((item) => {
        const haystack = `${item.title} ${item.subtitle} ${item.keywords} ${item.group}`.toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .slice(0, 20);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (filteredItems.length ? (idx + 1) % filteredItems.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) =>
          filteredItems.length ? (idx - 1 + filteredItems.length) % filteredItems.length : 0
        );
      } else if (e.key === 'Enter' && filteredItems[activeIndex]) {
        e.preventDefault();
        filteredItems[activeIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, filteredItems, activeIndex, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLButtonElement>(`[data-jump-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!isOpen) return null;

  const grouped = new Map<string, Array<{ item: JumpItem; flatIndex: number }>>();
  filteredItems.forEach((item, flatIndex) => {
    const arr = grouped.get(item.group) || [];
    arr.push({ item, flatIndex });
    grouped.set(item.group, arr);
  });

  return (
    <div
      className="fixed inset-0 z-[150] flex items-start justify-center pt-[8vh] sm:pt-[11vh] px-3 sm:px-4 pb-6"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Jump navigation"
    >
      <div
        className="fixed inset-0 bg-slate-950/40 dark:bg-black/65 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-xl glass-spotlight rounded-3xl overflow-hidden animate-page-enter flex flex-col max-h-[78dvh]">
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200/70 dark:border-indigo-300/15">
          <Search className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to class, subject, chapter, doubt, or tool..."
            className="flex-1 min-w-0 bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-2 rounded-lg text-[11px] font-semibold text-slate-500 dark:text-slate-400 border border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Results */}
        <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-3">
          {filteredItems.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-1">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No matching results</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try searching a subject name, chapter, live class, or tool like "Quiz" or "Doubts".
              </p>
            </div>
          ) : (
            Array.from(grouped.entries()).map(([groupName, entries]) => (
              <div key={groupName} className="space-y-0.5">
                <p className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  {groupName}
                </p>
                {entries.map(({ item, flatIndex }) => {
                  const Icon = item.icon;
                  const isActive = flatIndex === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-jump-idx={flatIndex}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => {
                        item.onSelect();
                        onClose();
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-gradient-to-r from-sky-500/14 via-blue-500/14 to-violet-500/14 dark:from-sky-500/20 dark:via-blue-500/20 dark:to-violet-500/20 text-slate-900 dark:text-white'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-gradient-to-br from-sky-500 to-violet-600 text-white shadow-sm'
                            : 'bg-slate-100/90 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs sm:text-sm font-semibold truncate">{item.title}</span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.subtitle}
                        </span>
                      </span>
                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          isActive
                            ? 'text-blue-600 dark:text-sky-400 translate-x-0.5'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
