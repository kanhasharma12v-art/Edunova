import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Layers,
  FileText,
  Bookmark,
  BookmarkCheck,
  Search,
  Plus,
  ArrowRight,
  ExternalLink,
  Box,
  Atom,
  FlaskConical,
  Dna,
  Calculator,
  Cpu,
  X,
  Loader2,
  ChevronRight,
  Sparkles,
  Pencil,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { StudyMaterial } from '../types';
import { SUBJECTS } from '../lib/constants';
import { humanizeAIText } from '../lib/humanizeText';
import { CellViewer3D } from './CellViewer3D';
import { useAuth } from '../context/AuthContext';
import {
  Button,
  Card,
  Badge,
  PageTitle,
  SectionTitle,
  CardTitle,
  Body,
  Caption,
  EmptyState,
} from '../design-system';

interface MaterialsViewProps {
  materials: StudyMaterial[];
  selectedSubjectId?: string;
  onSelectSubjectId?: (id: string) => void;
  onToggleBookmark?: (material: StudyMaterial) => void;
  isBookmarked?: (id: string) => boolean;
  onAddMaterial?: (mat: Omit<StudyMaterial, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateMaterial?: (materialId: string, updates: Partial<StudyMaterial>) => Promise<void> | void;
  onDeleteMaterial?: (materialId: string) => Promise<void> | void;
}

export const MaterialsView: React.FC<MaterialsViewProps> = ({
  materials,
  selectedSubjectId: propSubjectId,
  onSelectSubjectId,
  onToggleBookmark,
  isBookmarked,
  onAddMaterial,
  onUpdateMaterial,
  onDeleteMaterial,
}) => {
  const { role, activeAssignment } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';
  const lockedSubjectId = role === 'teacher' ? activeAssignment?.subjectId || null : null;
  const lockedSubjectName = role === 'teacher' ? activeAssignment?.subjectName || null : null;
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(lockedSubjectId || propSubjectId || 'physics');
  const [selectedMaterial, setSelectedMaterial] = useState<StudyMaterial | null>(
    materials[0] || null
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [editingMaterial, setEditingMaterial] = useState<StudyMaterial | null>(null);
  const [deletingMaterialId, setDeletingMaterialId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Sync prop / locked subject changes
  useEffect(() => {
    const targetSub = lockedSubjectId || propSubjectId;
    if (targetSub && targetSub !== selectedSubjectId) {
      setSelectedSubjectId(targetSub);
      const matching = materials.find(
        (m) => m.subject.toLowerCase() === targetSub.toLowerCase()
      );
      setSelectedMaterial(matching || null);
    }
  }, [propSubjectId, lockedSubjectId, materials]);

  // New Material form state
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState(lockedSubjectName || SUBJECTS[0].name);
  const [newChapter, setNewChapter] = useState(SUBJECTS[0].chapters[0] || '');
  const [newTopic, setNewTopic] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newType, setNewType] = useState<'note' | 'formula' | '3d-model'>('note');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const effectiveSubjectId = lockedSubjectId || selectedSubjectId;
  const currentSubject = SUBJECTS.find((s) => s.id === effectiveSubjectId) || SUBJECTS[0];

  const filteredMaterials = materials.filter((m) => {
    const matchSub = m.subject.toLowerCase() === currentSubject.name.toLowerCase();
    if (!matchSub) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        m.title.toLowerCase().includes(q) ||
        m.chapter.toLowerCase().includes(q) ||
        m.topic.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleSubjectChange = (subId: string) => {
    setSelectedSubjectId(subId);
    if (onSelectSubjectId) onSelectSubjectId(subId);
    const first = materials.find((m) => m.subject.toLowerCase() === subId.toLowerCase());
    if (first) setSelectedMaterial(first);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim() || !onAddMaterial) return;
    try {
      setIsSubmitting(true);
      await onAddMaterial({
        title: newTitle.trim(),
        subject: lockedSubjectName || newSubject,
        chapter: newChapter,
        topic: newTopic.trim() || 'Core Principles',
        type: newType,
        content: newContent.trim(),
        summary: newContent.trim().slice(0, 100) + '...',
      });
      setShowAddModal(false);
      setNewTitle('');
      setNewContent('');
      setNewTopic('');
    } catch (err) {
      console.error('Error adding material:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 pb-28 animate-slide-up">
      {/* 1. Header & Teacher Upload Action */}
      <section className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-widest text-blue-600 dark:text-sky-400">
            {lockedSubjectName ? `${lockedSubjectName} Library` : 'Study Library'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Study Notes & 3D Models
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Chapter summaries, formula sheets, and interactive visualizers.
          </p>
        </div>

        {isTeacher && (
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="w-4 h-4" />}
            onClick={() => setShowAddModal(true)}
          >
            Upload Notes
          </Button>
        )}
      </section>

      {/* 2. Subject Bar Selection */}
      <div className="flex items-center gap-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none px-1">
        {(lockedSubjectId
          ? SUBJECTS.filter((sub) => sub.id === lockedSubjectId)
          : SUBJECTS
        ).map((sub) => {
          const isActive = sub.id === effectiveSubjectId;
          return (
            <button
              key={sub.id}
              onClick={() => handleSubjectChange(sub.id)}
              className={`pb-2.5 pt-1 text-xs font-bold whitespace-nowrap border-b-2 transition cursor-pointer ${
                isActive
                  ? 'border-blue-600 dark:border-sky-400 text-blue-700 dark:text-sky-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {sub.name}
            </button>
          );
        })}
      </div>

      {/* 3. Search and 2-Column Split */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Left: Materials Directory for Subject */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={`Search ${currentSubject.name} notes...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl pl-10 pr-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 shadow-xs"
            />
          </div>

          <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
            {filteredMaterials.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="w-8 h-8 text-slate-400" />}
                title="No materials found"
                description={`No resources published for ${currentSubject.name} matching your search.`}
              />
            ) : (
              filteredMaterials.map((mat) => {
                const isSelected = selectedMaterial?.id === mat.id;
                return (
                  <Card
                    key={mat.id}
                    onClick={() => setSelectedMaterial(mat)}
                    className={`p-4 cursor-pointer transition ${
                      isSelected
                        ? 'bg-gradient-to-br from-sky-50 via-blue-50/80 to-indigo-50/80 dark:from-blue-950/60 dark:to-indigo-950/50 border-blue-400 dark:border-sky-500/60 shadow-sm'
                        : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:bg-blue-50/40 dark:hover:bg-slate-800/70 hover:border-blue-200 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Badge variant="indigo">
                        {mat.type}
                      </Badge>
                      <div className="flex items-center gap-1">
                        {onUpdateMaterial && isTeacher && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingMaterial(mat);
                            }}
                            className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-800 transition cursor-pointer"
                            title="Edit / Correct Material"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onDeleteMaterial && isTeacher && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(mat.id);
                            }}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                            title="Delete Material"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onToggleBookmark && isBookmarked && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleBookmark(mat);
                            }}
                            className={`p-1 rounded-full cursor-pointer transition ${
                              isBookmarked(mat.id) ? 'text-amber-500' : 'text-slate-300 hover:text-slate-500'
                            }`}
                          >
                            <Bookmark className={`w-3.5 h-3.5 ${isBookmarked(mat.id) ? 'fill-current' : ''}`} />
                          </button>
                        )}
                      </div>
                    </div>
                    <CardTitle className="text-slate-900 dark:text-white leading-snug">{mat.title}</CardTitle>
                    <Caption className="text-slate-500 dark:text-slate-400 mt-1 block">
                      {mat.chapter} · {mat.topic}
                    </Caption>

                    {confirmDeleteId === mat.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-2 p-2 bg-rose-50 border border-rose-200 rounded-xl text-xs space-y-1.5 animate-in fade-in"
                      >
                        <p className="font-bold text-rose-900 text-[11px]">Delete this material?</p>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded bg-white border border-rose-200 text-slate-700 text-[10px]"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={async () => {
                              if (onDeleteMaterial) await onDeleteMaterial(mat.id);
                              setConfirmDeleteId(null);
                              if (selectedMaterial?.id === mat.id) {
                                setSelectedMaterial(materials.find((m) => m.id !== mat.id) || null);
                              }
                            }}
                            className="px-2.5 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Selected Material Reader or 3D Visualizer */}
        <div className="md:col-span-2 space-y-4">
          {selectedMaterial ? (
            <Card className="p-5 sm:p-6 space-y-5 glass-panel">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-slate-200/70 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <Badge variant="indigo">
                      {selectedMaterial.subject}
                    </Badge>
                    <Caption className="text-slate-500 dark:text-slate-400 font-medium">
                      {selectedMaterial.chapter} · {selectedMaterial.topic}
                    </Caption>
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">{selectedMaterial.title}</h2>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {onUpdateMaterial && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      onClick={() => setEditingMaterial(selectedMaterial)}
                    >
                      Edit Notes
                    </Button>
                  )}
                  {onDeleteMaterial && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      icon={<Trash2 className="w-3.5 h-3.5" />}
                      onClick={() => setConfirmDeleteId(selectedMaterial.id)}
                    >
                      Delete
                    </Button>
                  )}
                  {onToggleBookmark && isBookmarked && (
                    <Button
                      variant={isBookmarked(selectedMaterial.id) ? 'amber' : 'outline'}
                      size="sm"
                      icon={<Bookmark className={`w-3.5 h-3.5 ${isBookmarked(selectedMaterial.id) ? 'fill-current' : ''}`} />}
                      onClick={() => onToggleBookmark(selectedMaterial)}
                    >
                      {isBookmarked(selectedMaterial.id) ? 'Saved' : 'Bookmark'}
                    </Button>
                  )}
                </div>
              </div>

              {/* If this material has 3D Interactive Model, embed CellViewer3D */}
              {selectedMaterial.type === '3d-model' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="font-bold flex items-center gap-1.5 text-cyan-600">
                      <Box className="w-4 h-4" /> Three.js 3D Biological Organelle Explorer
                    </span>
                    <span className="text-[10px] text-slate-400">Drag to rotate · Explode layers</span>
                  </div>
                  <CellViewer3D />
                </div>
              )}

              {/* Text Note Markdown Content */}
              <div className="text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 leading-7 whitespace-pre-wrap font-sans bg-slate-50/70 dark:bg-slate-900/60 p-4 sm:p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                {humanizeAIText(selectedMaterial.content)}
              </div>
            </Card>
          ) : (
            <Card className="p-12 text-center text-slate-500 dark:text-slate-400 glass-panel">
              Select a chapter or topic from the left to read notes or explore 3D models.
            </Card>
          )}
        </div>
      </div>

      {/* Upload/Add Material Modal for Teachers */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-lg p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-extrabold text-slate-900 dark:text-white text-base">Upload Study Resource</h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Resource Title</label>
                <input
                  type="text"
                  placeholder="e.g. Electromagnetic Waves Formula Cheatsheet"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
                  <select
                    value={newSubject}
                    onChange={(e) => {
                      setNewSubject(e.target.value);
                      const s = SUBJECTS.find((sub) => sub.name === e.target.value);
                      if (s && s.chapters.length > 0) setNewChapter(s.chapters[0]);
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Resource Type</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="note">Text Note</option>
                    <option value="formula">Formula Sheet</option>
                    <option value="3d-model">3D Interactive Model</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Chapter</label>
                {((SUBJECTS.find((sub) => sub.name === newSubject)?.chapters || []).length > 0) ? (
                  <select
                    value={newChapter}
                    onChange={(e) => setNewChapter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {(SUBJECTS.find((sub) => sub.name === newSubject)?.chapters || []).map((ch) => (
                      <option key={ch} value={ch}>{ch}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    placeholder="e.g. Chapter 1: Electrostatics"
                    value={newChapter}
                    onChange={(e) => setNewChapter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Topic</label>
                <input
                  type="text"
                  placeholder="e.g. Maxwell's Equations, Displacement Current"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Content / Formulas / Breakdown</label>
                <textarea
                  rows={6}
                  placeholder="Write clear educational formulas, explanations, and key takeaways in markdown..."
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-sans leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  type="submit"
                  disabled={isSubmitting || !newTitle.trim() || !newContent.trim()}
                  isLoading={isSubmitting}
                >
                  Publish Material
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Material Modal */}
      {editingMaterial && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-7 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Edit Study Material</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Correct any mistakes in notes, formulas, topics, or chapters.</p>
              </div>
              <button
                onClick={() => setEditingMaterial(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editingMaterial.title.trim() || !editingMaterial.content.trim()) return;
                if (onUpdateMaterial) {
                  await onUpdateMaterial(editingMaterial.id, {
                    title: editingMaterial.title.trim(),
                    subject: editingMaterial.subject,
                    chapter: editingMaterial.chapter,
                    topic: editingMaterial.topic || 'General',
                    type: editingMaterial.type,
                    content: editingMaterial.content.trim(),
                    summary: editingMaterial.content.trim().slice(0, 120) + '...',
                  });
                }
                if (selectedMaterial?.id === editingMaterial.id) {
                  setSelectedMaterial({ ...editingMaterial });
                }
                setEditingMaterial(null);
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingMaterial.title}
                  onChange={(e) => setEditingMaterial({ ...editingMaterial, title: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
                  <select
                    value={editingMaterial.subject}
                    onChange={(e) => {
                      const newSub = e.target.value;
                      const match = SUBJECTS.find((s) => s.name === newSub);
                      setEditingMaterial({
                        ...editingMaterial,
                        subject: newSub,
                        chapter: match && match.chapters.length > 0 ? match.chapters[0] : editingMaterial.chapter,
                      });
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Chapter</label>
                  <select
                    value={editingMaterial.chapter}
                    onChange={(e) => setEditingMaterial({ ...editingMaterial, chapter: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold truncate"
                  >
                    {(SUBJECTS.find((s) => s.name === editingMaterial.subject)?.chapters || []).map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Format Type</label>
                  <select
                    value={editingMaterial.type}
                    onChange={(e) => setEditingMaterial({ ...editingMaterial, type: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                  >
                    <option value="note">Text Note</option>
                    <option value="formula">Formula Sheet</option>
                    <option value="3d-model">3D Interactive Model</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Topic</label>
                <input
                  type="text"
                  value={editingMaterial.topic}
                  onChange={(e) => setEditingMaterial({ ...editingMaterial, topic: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Content / Formulas (Markdown)</label>
                <textarea
                  rows={8}
                  required
                  value={editingMaterial.content}
                  onChange={(e) => setEditingMaterial({ ...editingMaterial, content: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono resize-y"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setEditingMaterial(null)}
                >
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
