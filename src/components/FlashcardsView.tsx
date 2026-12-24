import React, { useState } from 'react';
import {
  Layers,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  CheckCircle,
  Clock,
  Bookmark,
  BookmarkCheck,
  Plus,
  Sparkles,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { Flashcard } from '../types';
import { generateAIFlashcards } from '../lib/ai';
import { SUBJECTS } from '../lib/constants';

interface FlashcardsViewProps {
  flashcards: Flashcard[];
  onCreateFlashcard: (card: Omit<Flashcard, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateFlashcardStatus: (cardId: string, status: 'known' | 'review' | 'bookmarked') => Promise<void>;
  onDeleteFlashcard: (cardId: string) => Promise<void>;
}

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  flashcards,
  onCreateFlashcard,
  onUpdateFlashcardStatus,
  onDeleteFlashcard,
}) => {
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [showGeneratorModal, setShowGeneratorModal] = useState<boolean>(false);

  // AI Generator Form States
  const [genSubject, setGenSubject] = useState<string>(SUBJECTS[0].name);
  const [genTopic, setGenTopic] = useState<string>('');
  const [genCount, setGenCount] = useState<number>(5);
  const [genLoading, setGenLoading] = useState<boolean>(false);

  const filteredCards = flashcards.filter((card) => {
    if (selectedSubject === 'all') return true;
    return card.subject === selectedSubject;
  });

  const activeCard = filteredCards[currentIndex] || filteredCards[0];

  const handleNext = () => {
    setIsFlipped(false);
    setCurrentIndex((prev) => (prev + 1) % (filteredCards.length || 1));
  };

  const handlePrev = () => {
    setIsFlipped(false);
    setCurrentIndex((prev) => (prev - 1 + (filteredCards.length || 1)) % (filteredCards.length || 1));
  };

  const handleGenerateCards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genTopic.trim()) return;

    try {
      setGenLoading(true);
      const generated = await generateAIFlashcards({
        subject: genSubject,
        topic: genTopic.trim(),
        count: genCount,
      });

      for (const item of generated) {
        await onCreateFlashcard({
          userId: 'student-demo-101',
          question: item.question,
          answer: item.answer,
          concept: item.concept,
          difficulty: item.difficulty,
          subject: genSubject,
          chapter: genTopic,
          status: 'review',
        });
      }

      setShowGeneratorModal(false);
      setGenTopic('');
    } catch (err) {
      console.error('Error generating flashcards:', err);
    } finally {
      setGenLoading(false);
    }
  };

  const knownCount = filteredCards.filter((c) => c.status === 'known').length;
  const reviewCount = filteredCards.filter((c) => c.status === 'review').length;

  return (
    <div className="space-y-6 pb-24">
      {/* 1. Header & Actions */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Layers className="w-5 h-5 text-purple-600" />
            <span>AI Flashcards</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Spaced repetition and active recall memory decks</p>
        </div>

        <button
          onClick={() => setShowGeneratorModal(true)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-600/20 transition"
        >
          <Sparkles className="w-4 h-4" />
          <span>Generate with AI</span>
        </button>
      </div>

      {/* 2. Subject Filter & Mastery Counters */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
          <button
            onClick={() => {
              setSelectedSubject('all');
              setCurrentIndex(0);
              setIsFlipped(false);
            }}
            className={`px-3 py-1.5 rounded-full font-bold text-[11px] whitespace-nowrap transition ${
              selectedSubject === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            All Decks ({flashcards.length})
          </button>
          {SUBJECTS.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                setSelectedSubject(s.name);
                setCurrentIndex(0);
                setIsFlipped(false);
              }}
              className={`px-3 py-1.5 rounded-full font-semibold text-xs whitespace-nowrap transition ${
                selectedSubject === s.name
                  ? 'bg-purple-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>

        <div className="flex items-center space-x-2 text-xs font-semibold">
          <span className="flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
            {knownCount} Known
          </span>
          <span className="flex items-center gap-1 text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            {reviewCount} Review
          </span>
        </div>
      </div>

      {/* 3. Interactive 3D Flip Card Viewport */}
      {filteredCards.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 text-center border border-slate-200 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center mx-auto">
            <Layers className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-slate-900 text-sm">No flashcards in this deck</h3>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            Click "Generate with AI" above to automatically create flashcards for any chapter or syllabus topic.
          </p>
          <button
            onClick={() => setShowGeneratorModal(true)}
            className="px-4 py-2 bg-purple-600 text-white font-bold text-xs rounded-xl hover:bg-purple-700 transition"
          >
            Generate Deck
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative min-h-[320px] sm:min-h-[360px] perspective-1000">
            <div
              onClick={() => setIsFlipped(!isFlipped)}
              className={`w-full min-h-[320px] sm:min-h-[360px] cursor-pointer rounded-3xl p-6 sm:p-8 flex flex-col justify-between transition-all duration-500 transform-style-3d shadow-xl border ${
                isFlipped
                  ? 'bg-gradient-to-br from-slate-900 to-indigo-950 text-white border-slate-800'
                  : 'bg-white text-slate-900 border-slate-200'
              }`}
            >
              {/* Card Header */}
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center space-x-2">
                  <span
                    className={`font-bold uppercase tracking-wider text-[10px] px-2.5 py-0.5 rounded-full ${
                      isFlipped
                        ? 'bg-purple-500/20 text-purple-300 border border-purple-400/30'
                        : 'bg-purple-50 text-purple-700 border border-purple-200'
                    }`}
                  >
                    {activeCard.concept || activeCard.subject}
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      activeCard.difficulty === 'Hard'
                        ? 'bg-rose-500/20 text-rose-300'
                        : activeCard.difficulty === 'Medium'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {activeCard.difficulty}
                  </span>
                </div>

                <div className="flex items-center space-x-2">
                  <span className="text-[11px] font-mono opacity-60">
                    {currentIndex + 1} / {filteredCards.length}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateFlashcardStatus(
                        activeCard.id,
                        activeCard.status === 'bookmarked' ? 'review' : 'bookmarked'
                      );
                    }}
                    className={`p-1.5 rounded-full transition ${
                      activeCard.status === 'bookmarked'
                        ? 'text-amber-400'
                        : 'text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    {activeCard.status === 'bookmarked' ? (
                      <BookmarkCheck className="w-4 h-4 fill-current" />
                    ) : (
                      <Bookmark className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Card Center Body */}
              <div className="my-auto py-4 text-center">
                {!isFlipped ? (
                  <div>
                    <span className="text-[11px] uppercase tracking-wider font-bold text-purple-600 block mb-2">
                      Question Prompt
                    </span>
                    <h3 className="text-base sm:text-lg font-bold leading-relaxed">{activeCard.question}</h3>
                    <p className="text-[11px] text-slate-400 mt-4 flex items-center justify-center gap-1">
                      <RotateCw className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '6s' }} />
                      Click card to flip and reveal answer
                    </p>
                  </div>
                ) : (
                  <div>
                    <span className="text-[11px] uppercase tracking-wider font-bold text-cyan-400 block mb-2">
                      Answer & Explanation
                    </span>
                    <p className="text-sm sm:text-base font-medium leading-relaxed text-slate-200">
                      {activeCard.answer}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-4">Click to flip back</p>
                  </div>
                )}
              </div>

              {/* Card Footer: Subject & Chapter label */}
              <div className="flex items-center justify-between text-[11px] opacity-60 border-t border-current/10 pt-3">
                <span>{activeCard.subject}</span>
                <span>{activeCard.chapter}</span>
              </div>
            </div>
          </div>

          {/* 4. Study Controls: Known / Review / Navigation */}
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={handlePrev}
              className="p-3 bg-white border border-slate-200 rounded-2xl hover:bg-slate-50 text-slate-700 transition"
              title="Previous card"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2">
              <button
                onClick={() => onUpdateFlashcardStatus(activeCard.id, 'review')}
                className={`px-4 py-2.5 rounded-2xl text-xs font-bold border transition flex items-center gap-1.5 ${
                  activeCard.status === 'review'
                    ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50/50'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Review Again</span>
              </button>

              <button
                onClick={() => onUpdateFlashcardStatus(activeCard.id, 'known')}
                className={`px-4 py-2.5 rounded-2xl text-xs font-bold border transition flex items-center gap-1.5 ${
                  activeCard.status === 'known'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50/50'
                }`}
              >
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Known</span>
              </button>
            </div>

            <button
              onClick={handleNext}
              className="p-3 bg-white border border-slate-200 rounded-2xl hover:bg-slate-50 text-slate-700 transition"
              title="Next card"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* 5. AI Flashcard Generator Modal */}
      {showGeneratorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600" />
                <span>Generate Flashcards with Gemini</span>
              </h3>
              <button onClick={() => setShowGeneratorModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateCards} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
                <select
                  value={genSubject}
                  onChange={(e) => setGenSubject(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Topic, Chapter or Formula Focus
                </label>
                <input
                  type="text"
                  placeholder="e.g. Electromagnetic Induction, Lenz's Law, Faraday's Experiments"
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Number of Cards</label>
                <input
                  type="number"
                  min="3"
                  max="10"
                  value={genCount}
                  onChange={(e) => setGenCount(parseInt(e.target.value, 10) || 5)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGeneratorModal(false)}
                  disabled={genLoading}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={genLoading || !genTopic.trim()}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5"
                >
                  {genLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Generating Deck...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Create Flashcards</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
