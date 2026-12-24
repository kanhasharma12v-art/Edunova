import React, { useState } from 'react';
import { Search, X, BookOpen, HelpCircle, Layers, ArrowRight } from 'lucide-react';
import { Doubt, StudyMaterial, Flashcard } from '../types';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  doubts: Doubt[];
  materials: StudyMaterial[];
  flashcards: Flashcard[];
  onSelectDoubt: (doubt: Doubt) => void;
  onSelectMaterial: (material: StudyMaterial) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  doubts,
  materials,
  flashcards,
  onSelectDoubt,
  onSelectMaterial,
}) => {
  const [query, setQuery] = useState('');

  if (!isOpen) return null;

  const q = query.trim().toLowerCase();

  const matchedDoubts = q
    ? doubts.filter(
        (d) =>
          d.questionText.toLowerCase().includes(q) ||
          d.chapterTitle.toLowerCase().includes(q) ||
          d.subjectName.toLowerCase().includes(q)
      )
    : [];

  const matchedMaterials = q
    ? materials.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.chapter.toLowerCase().includes(q) ||
          m.topic.toLowerCase().includes(q) ||
          m.content.toLowerCase().includes(q)
      )
    : [];

  const matchedFlashcards = q
    ? flashcards.filter(
        (f) =>
          f.question.toLowerCase().includes(q) ||
          f.answer.toLowerCase().includes(q) ||
          f.concept.toLowerCase().includes(q)
      )
    : [];

  const hasResults =
    matchedDoubts.length > 0 || matchedMaterials.length > 0 || matchedFlashcards.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[80vh] transition-colors">
        {/* Search input header */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <Search className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <input
            autoFocus
            type="text"
            placeholder="Search across all subjects, notes, doubts, and flashcards..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none bg-transparent"
          />
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Results Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          {!q ? (
            <div className="text-center py-8 text-xs text-slate-400 dark:text-slate-500">
              Type keywords to search across your uploaded study notes, doubts, and flashcards.
            </div>
          ) : !hasResults ? (
            <div className="text-center py-8 text-xs text-slate-500 dark:text-slate-400">
              No matching content found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Materials / Notes */}
              {matchedMaterials.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Study Notes &amp; Formulas ({matchedMaterials.length})</span>
                  </h4>
                  <div className="space-y-1.5">
                    {matchedMaterials.slice(0, 4).map((mat) => (
                      <div
                        key={mat.id}
                        onClick={() => {
                          onSelectMaterial(mat);
                          onClose();
                        }}
                        className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 hover:bg-blue-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 cursor-pointer transition flex items-center justify-between"
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">{mat.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{mat.subject} • {mat.chapter}</p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Doubts */}
              {matchedDoubts.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2 flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Academic Doubts ({matchedDoubts.length})</span>
                  </h4>
                  <div className="space-y-1.5">
                    {matchedDoubts.slice(0, 4).map((d) => (
                      <div
                        key={d.id}
                        onClick={() => {
                          onSelectDoubt(d);
                          onClose();
                        }}
                        className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 cursor-pointer transition flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100/60 dark:bg-indigo-950 px-1.5 py-0.2 rounded">
                              {d.subjectName}
                            </span>
                            <span className="text-[10px] text-slate-400">{d.status}</span>
                          </div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">{d.questionText}</p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-400" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Flashcards */}
              {matchedFlashcards.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <span>Flashcards ({matchedFlashcards.length})</span>
                  </h4>
                  <div className="space-y-1.5">
                    {matchedFlashcards.slice(0, 3).map((f) => (
                      <div key={f.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                        <p className="font-bold text-slate-900 dark:text-white">Q: {f.question}</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">A: {f.answer}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
