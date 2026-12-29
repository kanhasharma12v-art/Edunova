import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  RotateCw,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Flashcard } from '../types';

interface FlashcardsFullScreenProps {
  flashcards: Flashcard[];
  currentUserId: string;
  onBack: () => void;
  onUpdateStatus: (cardId: string, status: 'known' | 'review' | 'bookmarked') => Promise<void> | void;
  onDeleteCard?: (cardId: string) => Promise<void> | void;
  onSynthesize: (params: {
    subject: string;
    topic: string;
    notesText: string;
    count: number;
    isCalculation: boolean;
  }) => Promise<void>;
  isSynthesizing: boolean;
  synthError: string | null;
  synthSuccess: string | null;
  autoTopicLabel?: string;
  initialSubject?: string;
  humanizeText: (text: string) => string;
}

function loadCustomSubjects(userId: string): string[] {
  try {
    const raw = localStorage.getItem(`edunova_fc_subjects_${userId || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim());
  } catch {
    return [];
  }
}

function saveCustomSubjects(userId: string, list: string[]): void {
  try {
    localStorage.setItem(`edunova_fc_subjects_${userId || 'guest'}`, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

/**
 * Full-screen, distraction-free EduNova Flashcards workspace with stacked 3D
 * flip cards, drag-to-swipe review, shuffle, bookmark, delete, and custom
 * typed subjects that dynamically populate the top filter bar.
 */
export const FlashcardsFullScreen: React.FC<FlashcardsFullScreenProps> = ({
  flashcards,
  currentUserId,
  onBack,
  onUpdateStatus,
  onDeleteCard,
  onSynthesize,
  isSynthesizing,
  synthError,
  synthSuccess,
  autoTopicLabel,
  initialSubject = 'all',
  humanizeText,
}) => {
  const [filterSubject, setFilterSubject] = useState<string>(initialSubject);
  const [customSubjects, setCustomSubjects] = useState<string[]>(() =>
    loadCustomSubjects(currentUserId)
  );
  const [deckOrder, setDeckOrder] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isShuffling, setIsShuffling] = useState(false);
  const [showGenModal, setShowGenModal] = useState(false);
  const [sessionDone, setSessionDone] = useState(false);

  // Simple session review counts (no gamification)
  const [sessionKnown, setSessionKnown] = useState(0);
  const [sessionReview, setSessionReview] = useState(0);

  // Generator form state — Subject is a free-text input, NOT a dropdown
  const [genSubject, setGenSubject] = useState<string>('');
  const [genTopic, setGenTopic] = useState<string>('');
  const [genCount, setGenCount] = useState<number>(5);
  const [genIsCalc, setGenIsCalc] = useState<boolean>(false);

  // Smooth drag-to-swipe state
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ id: number; startX: number; moved: boolean } | null>(null);

  // Lock page scroll while full-screen view is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Sync saved custom subjects when user changes
  useEffect(() => {
    setCustomSubjects(loadCustomSubjects(currentUserId));
  }, [currentUserId]);

  const registerSubject = (rawName: string): string => {
    const clean = rawName.trim().replace(/\s+/g, ' ');
    if (!clean) return '';
    setCustomSubjects((prev) => {
      if (prev.some((s) => s.toLowerCase() === clean.toLowerCase())) return prev;
      const next = [...prev, clean];
      saveCustomSubjects(currentUserId, next);
      return next;
    });
    return clean;
  };

  // Dynamic top subject list built strictly from user's cards + typed subjects
  const subjectList = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of customSubjects) {
      const clean = s.trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    for (const c of flashcards) {
      const clean = String(c.subject || '').trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(map.values());
  }, [customSubjects, flashcards]);

  // Filtered + ordered deck
  const filteredCards = useMemo(() => {
    const base =
      filterSubject === 'all'
        ? flashcards
        : flashcards.filter((c) => c.subject.trim().toLowerCase() === filterSubject.trim().toLowerCase());
    if (deckOrder.length === 0) return base;
    const rank = new Map(deckOrder.map((id, i) => [id, i]));
    return [...base].sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }, [flashcards, filterSubject, deckOrder]);

  const safeIndex = Math.min(activeIndex, Math.max(0, filteredCards.length - 1));
  const activeCard = filteredCards[safeIndex] || null;
  const nextCard1 = filteredCards[safeIndex + 1] || null;
  const nextCard2 = filteredCards[safeIndex + 2] || null;

  const handleFlip = () => {
    if (!activeCard) return;
    setIsFlipped((prev) => !prev);
  };

  const advanceCard = () => {
    setIsFlipped(false);
    setDragX(0);
    if (safeIndex + 1 >= filteredCards.length) {
      setSessionDone(true);
    } else {
      setActiveIndex((prev) => prev + 1);
    }
  };

  const handleMark = async (outcome: 'known' | 'review') => {
    if (!activeCard) return;
    if (outcome === 'known') {
      setSessionKnown((n) => n + 1);
    } else {
      setSessionReview((n) => n + 1);
    }
    void onUpdateStatus(activeCard.id, outcome);
    advanceCard();
  };

  const handleShuffle = () => {
    if (filteredCards.length < 2) return;
    setIsShuffling(true);
    const ids = filteredCards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    window.setTimeout(() => {
      setDeckOrder(ids);
      setActiveIndex(0);
      setIsFlipped(false);
      setSessionDone(false);
      setIsShuffling(false);
    }, 240);
  };

  const handleRestart = () => {
    setActiveIndex(0);
    setIsFlipped(false);
    setSessionDone(false);
    setSessionKnown(0);
    setSessionReview(0);
    setDragX(0);
  };

  // Keyboard shortcuts (Space = flip, Left = Review, Right = Known, Esc = Back)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showGenModal) return;
      if (e.key === 'Escape') onBack();
      else if (e.key === ' ') {
        e.preventDefault();
        handleFlip();
      } else if (e.key === 'ArrowRight' && isFlipped) {
        void handleMark('known');
      } else if (e.key === 'ArrowLeft' && isFlipped) {
        void handleMark('review');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGenModal, isFlipped, safeIndex, activeCard, filteredCards.length]);

  // Pointer drag handlers for physical card swipe
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { id: e.pointerId, startX: e.clientX, moved: false };
    setIsDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.id !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    if (Math.abs(dx) > 8) st.moved = true;
    setDragX(dx);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.id !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragRef.current = null;
    setIsDragging(false);

    if (!st.moved) {
      handleFlip();
      return;
    }

    if (dragX > 92) {
      void handleMark('known');
    } else if (dragX < -92) {
      void handleMark('review');
    } else {
      setDragX(0);
    }
  };

  const handleGenerateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const typedSubject = genSubject.trim().replace(/\s+/g, ' ');
    const typedTopic = genTopic.trim();
    if (!typedSubject || !typedTopic || isSynthesizing) return;

    const savedSubject = registerSubject(typedSubject);
    setFilterSubject(savedSubject);
    setShowGenModal(false);
    setSessionDone(false);
    setActiveIndex(0);
    setIsFlipped(false);
    setSessionKnown(0);
    setSessionReview(0);

    await onSynthesize({
      subject: savedSubject,
      topic: typedTopic,
      notesText: '',
      count: genCount,
      isCalculation: genIsCalc,
    });
    setGenTopic('');
  };

  const swipeRightOpacity = Math.min(1, Math.max(0, (dragX - 18) / 80));
  const swipeLeftOpacity = Math.min(1, Math.max(0, (-dragX - 18) / 80));

  const content = (
    <div
      className="fixed inset-0 z-[100] h-dvh w-screen flex flex-col overflow-hidden text-white select-none"
      style={{
        background:
          'radial-gradient(ellipse 72% 55% at 15% 10%, rgba(124, 58, 237, 0.58) 0%, transparent 56%), radial-gradient(ellipse 68% 58% at 88% 92%, rgba(37, 99, 235, 0.48) 0%, transparent 58%), linear-gradient(150deg, #100738 0%, #1d0e6b 46%, #31129c 100%)',
      }}
    >
      {/* Subtle Ambient Aura Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-[12%] w-80 h-80 rounded-full bg-fuchsia-500/20 blur-3xl animate-float-gentle"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 left-[8%] w-72 h-72 rounded-full bg-sky-400/18 blur-3xl"
      />

      {/* CLEAN TOP BAR: Back + Title + Add Deck */}
      <header className="relative z-20 px-3 sm:px-6 pt-3 pb-2.5 flex items-center justify-between gap-3 border-b border-white/10 backdrop-blur-md bg-[#120842]/45">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-3 sm:px-3.5 rounded-2xl bg-white/12 hover:bg-white/22 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition active:scale-95 shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[#ffd426] shrink-0" />
            <span className="font-extrabold text-sm tracking-tight truncate">Flashcards</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!genSubject && filterSubject !== 'all') setGenSubject(filterSubject);
            setShowGenModal(true);
          }}
          className="h-9 px-3.5 rounded-full bg-[#ffd426] hover:bg-amber-300 text-[#1a104f] text-xs font-black inline-flex items-center gap-1.5 shadow-md cursor-pointer transition active:scale-95 shrink-0"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.8]" />
          <span>New Deck</span>
        </button>
      </header>

      {/* DYNAMIC SUBJECT FILTER BAR (shows All + every subject typed/created by user) */}
      <div className="relative z-10 px-3 sm:px-6 pt-3 max-w-4xl w-full mx-auto">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setFilterSubject('all');
              setActiveIndex(0);
              setIsFlipped(false);
              setSessionDone(false);
            }}
            className={`h-8 px-3 rounded-full font-bold whitespace-nowrap cursor-pointer transition shrink-0 ${
              filterSubject === 'all'
                ? 'bg-white text-[#28139e] shadow-sm'
                : 'bg-white/10 text-violet-100 hover:bg-white/20 border border-white/12'
            }`}
          >
            All ({flashcards.length})
          </button>
          {subjectList.map((subjectName) => {
            const count = flashcards.filter(
              (c) => c.subject.trim().toLowerCase() === subjectName.toLowerCase()
            ).length;
            const isSelected = filterSubject.trim().toLowerCase() === subjectName.toLowerCase();
            return (
              <button
                key={subjectName.toLowerCase()}
                type="button"
                onClick={() => {
                  setFilterSubject(subjectName);
                  setActiveIndex(0);
                  setIsFlipped(false);
                  setSessionDone(false);
                }}
                className={`h-8 px-3 rounded-full font-bold whitespace-nowrap cursor-pointer transition shrink-0 ${
                  isSelected
                    ? 'bg-white text-[#28139e] shadow-sm'
                    : 'bg-white/10 text-violet-100 hover:bg-white/20 border border-white/12'
                }`}
              >
                {subjectName}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setGenSubject('');
              setShowGenModal(true);
            }}
            className="h-8 px-3 rounded-full font-bold whitespace-nowrap cursor-pointer transition shrink-0 bg-white/8 hover:bg-white/18 border border-dashed border-white/30 text-violet-100 inline-flex items-center gap-1"
            title="Add new subject deck"
          >
            <Plus className="w-3 h-3" />
            <span>Add Subject</span>
          </button>
        </div>
      </div>

      {/* Status notices */}
      {synthSuccess && !isSynthesizing && (
        <div className="relative z-20 mx-auto mt-2 px-4 py-1.5 rounded-full bg-emerald-500/22 border border-emerald-400/45 text-emerald-100 text-xs font-bold inline-flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{synthSuccess}</span>
        </div>
      )}
      {synthError && (
        <div className="relative z-20 mx-auto mt-2 px-4 py-1.5 rounded-full bg-rose-500/25 border border-rose-400/45 text-rose-100 text-xs font-bold inline-flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>{synthError}</span>
        </div>
      )}

      {/* CENTER STAGE: Stacked 3D Flashcards / Skeleton / Empty / Complete */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-4 max-w-2xl w-full mx-auto">
        {/* Skeleton Loading State while synthesizing AI flashcards */}
        {isSynthesizing ? (
          <div className="w-full max-w-lg rounded-[32px] bg-white/12 backdrop-blur-md border border-white/20 p-7 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 animate-spin text-[#ffd426]" />
              <div>
                <p className="text-sm font-extrabold">Building your flashcards…</p>
                {autoTopicLabel && <p className="text-xs text-violet-200">{autoTopicLabel}</p>}
              </div>
            </div>
            <div className="h-4 w-28 rounded-full bg-white/20 shimmer-effect" />
            <div className="space-y-3 py-8">
              <div className="h-6 w-4/5 mx-auto rounded-xl bg-white/20 shimmer-effect" />
              <div className="h-6 w-3/5 mx-auto rounded-xl bg-white/15 shimmer-effect" />
            </div>
            <div className="flex justify-between">
              <div className="h-10 w-28 rounded-2xl bg-white/15 shimmer-effect" />
              <div className="h-10 w-28 rounded-2xl bg-white/15 shimmer-effect" />
            </div>
          </div>
        ) : filteredCards.length === 0 ? (
          <div className="w-full max-w-md rounded-[32px] bg-white/10 backdrop-blur-xl border border-white/20 p-8 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 rounded-3xl bg-white/14 border border-white/20 flex items-center justify-center mx-auto">
              <Layers className="w-8 h-8 text-[#ffd426]" />
            </div>
            <h2 className="text-xl font-extrabold">
              {filterSubject === 'all' ? 'No flashcards yet' : `No cards in ${filterSubject} yet`}
            </h2>
            <p className="text-xs sm:text-sm text-violet-100/85 leading-relaxed">
              Type any subject name and topic to generate clean, focused flashcards for quick revision.
            </p>
            <button
              type="button"
              onClick={() => {
                if (filterSubject !== 'all') setGenSubject(filterSubject);
                setShowGenModal(true);
              }}
              className="h-12 px-6 rounded-full bg-[#ffd426] hover:bg-amber-300 text-[#1a104f] font-black text-sm inline-flex items-center gap-2 shadow-lg cursor-pointer transition active:scale-95"
            >
              <Sparkles className="w-4 h-4" />
              <span>Create Flashcard Deck</span>
            </button>
          </div>
        ) : sessionDone ? (
          /* CLEAN DECK COMPLETE SUMMARY */
          <div className="w-full max-w-md rounded-[32px] bg-white/95 text-slate-900 p-7 text-center space-y-5 shadow-[0_32px_80px_-16px_rgba(0,0,0,0.65)] animate-slide-up">
            <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div>
              <h2 className="text-2xl font-black tracking-tight">Deck Finished</h2>
              <p className="text-xs font-semibold text-slate-500 mt-1">
                You reviewed all {filteredCards.length} cards
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="rounded-2xl bg-emerald-50 p-3.5">
                <p className="text-[11px] font-extrabold uppercase text-emerald-700">Got It</p>
                <p className="text-2xl font-black text-emerald-700 mt-0.5">{sessionKnown}</p>
              </div>
              <div className="rounded-2xl bg-amber-50 p-3.5">
                <p className="text-[11px] font-extrabold uppercase text-amber-700">Needs Review</p>
                <p className="text-2xl font-black text-amber-700 mt-0.5">{sessionReview}</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleShuffle}
                className="flex-1 h-11 rounded-2xl btn-edunova text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Shuffle className="w-4 h-4" />
                <span>Shuffle &amp; Replay</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="flex-1 h-11 rounded-2xl bg-violet-100 hover:bg-violet-200 text-[#28139e] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Practice Again</span>
              </button>
            </div>
          </div>
        ) : (
          /* INTERACTIVE STACKED 3D CARD DECK */
          <div className="w-full max-w-lg flex flex-col gap-4">
            {/* Progress & Shuffle/Restart row */}
            <div className="flex items-center justify-between text-xs font-bold text-violet-100 px-1 tabular-nums">
              <span>
                Card {safeIndex + 1} of {filteredCards.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleShuffle}
                  className="h-8 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 inline-flex items-center gap-1 cursor-pointer transition"
                >
                  <Shuffle className={`w-3.5 h-3.5 ${isShuffling ? 'animate-spin' : ''}`} />
                  <span>Shuffle</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestart}
                  className="h-8 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 inline-flex items-center gap-1 cursor-pointer transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restart</span>
                </button>
              </div>
            </div>

            {/* Clean Progress Track */}
            <div className="w-full h-1.5 rounded-full bg-white/18 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] via-[#c4b5fd] to-[#ffd426] transition-all duration-300"
                style={{ width: `${Math.round(((safeIndex + 1) / filteredCards.length) * 100)}%` }}
              />
            </div>

            {/* 3D Stacked Card Viewport */}
            <div className="relative h-[340px] sm:h-[380px] perspective-1000">
              {/* Back depth card 2 */}
              {nextCard2 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[32px] bg-white/14 border border-white/15 pointer-events-none transition-transform duration-300"
                  style={{
                    transform: isShuffling
                      ? 'translate(22px, 14px) rotate(6deg) scale(0.9)'
                      : 'translateY(16px) scale(0.92)',
                  }}
                />
              )}
              {/* Back depth card 1 */}
              {nextCard1 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[32px] bg-white/22 border border-white/25 pointer-events-none transition-transform duration-300"
                  style={{
                    transform: isShuffling
                      ? 'translate(-18px, 8px) rotate(-5deg) scale(0.95)'
                      : 'translateY(8px) scale(0.96)',
                  }}
                />
              )}

              {/* Active Swipeable + 3D Flippable Card */}
              {activeCard && (
                <div
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => {
                    dragRef.current = null;
                    setIsDragging(false);
                    setDragX(0);
                  }}
                  style={{
                    transform: `translateX(${dragX}px) rotate(${dragX * 0.045}deg)`,
                    transition: isDragging ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
                    touchAction: 'pan-y',
                  }}
                  className="relative w-full h-full cursor-pointer"
                >
                  {/* Swipe Right: GOT IT Stamp */}
                  {swipeRightOpacity > 0.05 && (
                    <div
                      style={{ opacity: swipeRightOpacity }}
                      className="pointer-events-none absolute top-6 left-6 z-30 px-4 py-1.5 rounded-xl border-4 border-emerald-500 text-emerald-600 bg-white/95 font-black text-base -rotate-12 shadow-lg"
                    >
                      GOT IT
                    </div>
                  )}
                  {/* Swipe Left: REVIEW Stamp */}
                  {swipeLeftOpacity > 0.05 && (
                    <div
                      style={{ opacity: swipeLeftOpacity }}
                      className="pointer-events-none absolute top-6 right-6 z-30 px-4 py-1.5 rounded-xl border-4 border-amber-500 text-amber-600 bg-white/95 font-black text-base rotate-12 shadow-lg"
                    >
                      REVIEW
                    </div>
                  )}

                  {/* True 3D Inner Flip Container */}
                  <div
                    className="relative w-full h-full transform-style-3d transition-transform duration-500"
                    style={{
                      transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                    }}
                  >
                    {/* FRONT FACE (QUESTION) */}
                    <div className="backface-hidden absolute inset-0 rounded-[32px] bg-white text-slate-900 p-6 sm:p-7 flex flex-col justify-between shadow-[0_30px_70px_-14px_rgba(12,7,51,0.72)] border border-white">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#efeaff] text-[#5b18e8] text-[10px] font-black uppercase tracking-wider truncate">
                            {activeCard.subject}
                          </span>
                          {activeCard.difficulty && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                activeCard.difficulty === 'Hard'
                                  ? 'bg-rose-100 text-rose-700'
                                  : activeCard.difficulty === 'Medium'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {activeCard.difficulty}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onUpdateStatus(
                                activeCard.id,
                                activeCard.status === 'bookmarked' ? 'review' : 'bookmarked'
                              );
                            }}
                            aria-label="Bookmark flashcard"
                            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition ${
                              activeCard.status === 'bookmarked'
                                ? 'bg-amber-100 text-amber-600'
                                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                            }`}
                          >
                            {activeCard.status === 'bookmarked' ? (
                              <BookmarkCheck className="w-4 h-4 fill-current" />
                            ) : (
                              <Bookmark className="w-4 h-4" />
                            )}
                          </button>
                          {onDeleteCard && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onDeleteCard(activeCard.id);
                              }}
                              aria-label="Delete flashcard"
                              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="my-auto py-4 text-center space-y-3 overflow-y-auto max-h-[210px]">
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#6d1cf5]">
                          Question • Tap to Reveal
                        </span>
                        <h3 className="text-lg sm:text-xl font-extrabold leading-snug text-slate-900">
                          {humanizeText(activeCard.question)}
                        </h3>
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 pt-3 border-t border-slate-100">
                        <span className="truncate max-w-[60%]">{activeCard.chapter || activeCard.concept}</span>
                        <span className="inline-flex items-center gap-1 text-[#6d1cf5] font-bold shrink-0">
                          <RotateCw className="w-3.5 h-3.5" /> Flip
                        </span>
                      </div>
                    </div>

                    {/* BACK FACE (ANSWER) */}
                    <div className="backface-hidden rotate-y-180 absolute inset-0 rounded-[32px] bg-gradient-to-br from-[#28139e] via-[#4a1de0] to-[#6d1cf5] text-white p-6 sm:p-7 flex flex-col justify-between shadow-[0_30px_70px_-14px_rgba(12,7,51,0.72)] border border-white/25">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-[0.2em] text-[#ffd426]">
                        <span>Answer &amp; Insight</span>
                        <span className="text-violet-200">{activeCard.subject}</span>
                      </div>

                      <div className="my-auto py-3 space-y-3 overflow-y-auto max-h-[235px] text-left">
                        <p className="text-sm sm:text-base font-bold leading-relaxed whitespace-pre-wrap">
                          {humanizeText(activeCard.answer)}
                        </p>
                        {activeCard.stepByStepCalculation && activeCard.stepByStepCalculation.length > 0 && (
                          <div className="p-3 rounded-2xl bg-black/28 border border-white/15 space-y-1.5 text-xs">
                            <p className="text-[10px] uppercase font-black tracking-wider text-[#ffd426] flex items-center gap-1">
                              <Sparkles className="w-3 h-3" /> Step-by-Step Solution
                            </p>
                            {activeCard.stepByStepCalculation.map((step, i) => (
                              <div key={i} className="flex items-start gap-2 text-violet-50">
                                <span className="text-[#ffd426] font-black">{i + 1}.</span>
                                <span>{humanizeText(step)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-bold text-violet-200 pt-3 border-t border-white/15">
                        <span>Swipe Left: Review • Right: Got It</span>
                        <span>Tap to flip back</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Clean Bottom Controls */}
            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsFlipped(false);
                  setDragX(0);
                  setActiveIndex((i) => Math.max(0, i - 1));
                }}
                disabled={safeIndex === 0}
                aria-label="Previous card"
                className="w-12 h-12 rounded-2xl bg-white/12 hover:bg-white/22 disabled:opacity-35 border border-white/18 flex items-center justify-center cursor-pointer transition active:scale-95 shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => void handleMark('review')}
                className="flex-1 h-12 rounded-2xl bg-amber-500/20 hover:bg-amber-500/32 border border-amber-400/50 text-amber-200 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer transition active:scale-95"
              >
                <Clock className="w-4 h-4" />
                <span>Review Again</span>
              </button>

              <button
                type="button"
                onClick={() => void handleMark('known')}
                className="flex-1 h-12 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#052e16] font-black text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-[0_10px_28px_-6px_rgba(16,185,129,0.58)] cursor-pointer transition active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Got It</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsFlipped(false);
                  setDragX(0);
                  setActiveIndex((i) => Math.min(filteredCards.length - 1, i + 1));
                }}
                disabled={safeIndex >= filteredCards.length - 1}
                aria-label="Next card"
                className="w-12 h-12 rounded-2xl bg-white/12 hover:bg-white/22 disabled:opacity-35 border border-white/18 flex items-center justify-center cursor-pointer transition active:scale-95 shrink-0"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* AI Deck Generator Modal — Free-text Subject input */}
      {showGenModal && (
        <div
          className="fixed inset-0 z-[110] bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => !isSynthesizing && setShowGenModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[30px] bg-white text-slate-900 p-6 space-y-4 shadow-2xl animate-slide-up"
          >
            <div className="flex items-center justify-between pb-2 border-b border-violet-100">
              <h3 className="font-extrabold text-base flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#6d1cf5]" />
                <span>Create Flashcard Deck</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowGenModal(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-[#f4f1ff] p-1 rounded-2xl text-xs font-extrabold">
              <button
                type="button"
                onClick={() => setGenIsCalc(false)}
                className={`py-2 rounded-xl cursor-pointer transition ${
                  !genIsCalc ? 'bg-white text-[#5b18e8] shadow-xs' : 'text-slate-500'
                }`}
              >
                Concept Deck
              </button>
              <button
                type="button"
                onClick={() => setGenIsCalc(true)}
                className={`py-2 rounded-xl cursor-pointer transition ${
                  genIsCalc ? 'bg-[#5b18e8] text-white shadow-xs' : 'text-slate-500'
                }`}
              >
                Calculation Deck
              </button>
            </div>

            <form onSubmit={handleGenerateSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Subject Name
                </label>
                <input
                  type="text"
                  list="edunova-flashcard-subjects"
                  value={genSubject}
                  onChange={(e) => setGenSubject(e.target.value)}
                  placeholder="Type subject name (e.g. Organic Chemistry, Physics)"
                  autoFocus
                  className="w-full h-11 bg-[#f8f7ff] border border-violet-200 rounded-xl px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
                {subjectList.length > 0 && (
                  <datalist id="edunova-flashcard-subjects">
                    {subjectList.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                )}
                <p className="text-[10.5px] text-slate-500 mt-1">
                  Jo subject aap likhenge, woh upar list mein automatically add ho jayega.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Topic / Chapter
                </label>
                <input
                  type="text"
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  placeholder={genIsCalc ? "e.g. Ohm's Law & Circuits" : 'e.g. IUPAC Nomenclature'}
                  className="w-full h-11 bg-[#f8f7ff] border border-violet-200 rounded-xl px-3 text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Number of Cards</label>
                <select
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="w-full h-11 bg-[#f8f7ff] border border-violet-200 rounded-xl px-3 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-violet-500"
                >
                  <option value={3}>3 Cards (Quick)</option>
                  <option value={5}>5 Cards (Standard)</option>
                  <option value={8}>8 Cards (Deep Revision)</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={isSynthesizing || !genSubject.trim() || !genTopic.trim()}
                className="w-full h-12 rounded-2xl btn-edunova disabled:opacity-50 text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSynthesizing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Create Deck</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
};
