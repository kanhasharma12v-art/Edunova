import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Radio,
  Star,
  LayoutGrid,
  User,
  Users,
  Monitor,
  PenTool,
  Video,
  VideoOff,
  Mic,
  MicOff,
  VolumeX,
  Hand,
  Lock,
  Unlock,
  X,
  History,
  UserMinus,
  SkipBack,
  BookmarkCheck,
  AlertTriangle,
} from 'lucide-react';
import type { LiveParticipant, TeachingMode } from '../types';

export type StageLayoutMode = 'teacher' | 'split' | 'student';

export interface DvrFrameEntry {
  ts: number;
  url: string;
  mode: 'camera' | 'screen' | 'whiteboard';
  isObjectUrl?: boolean;
}

export interface DvrGapMarker {
  startTs: number;
  endTs: number;
  durationMs: number;
}

export const DVR_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export function formatOffset(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBehindLabel(behindMs: number): string {
  const totalSec = Math.max(0, Math.floor(behindMs / 1000));
  if (totalSec < 60) return `${totalSec}s behind`;
  const min = Math.floor(totalSec / 60);
  if (min < 60) return `${min} min behind`;
  const h = Math.floor(min / 60);
  const remMin = min % 60;
  return `${h}h ${remMin}m behind`;
}

export interface LiveDvrBarProps {
  visible: boolean;
  isBehindLive: boolean;
  isPaused: boolean;
  playbackSpeed: number;
  oldestTs: number;
  newestTs: number;
  cursorTs: number;
  bufferedCount: number;
  gaps?: DvrGapMarker[];
  hasAudio?: boolean;
  resumePromptMs?: number | null;
  disabled?: boolean;
  onTogglePause: () => void;
  onSeekOffsetSeconds: (deltaSec: number) => void;
  onSeekTs: (ts: number) => void;
  onStartFromBeginning?: () => void;
  onResumeSavedProgress?: () => void;
  onDismissResumePrompt?: () => void;
  onCycleSpeed: () => void;
  onGoLive: () => void;
  onClose?: () => void;
}

export const LiveDvrBar: React.FC<LiveDvrBarProps> = ({
  visible,
  isBehindLive,
  isPaused,
  playbackSpeed,
  oldestTs,
  newestTs,
  cursorTs,
  bufferedCount,
  gaps = [],
  hasAudio = false,
  resumePromptMs = null,
  disabled,
  onTogglePause,
  onSeekOffsetSeconds,
  onSeekTs,
  onStartFromBeginning,
  onResumeSavedProgress,
  onDismissResumePrompt,
  onCycleSpeed,
  onGoLive,
  onClose,
}) => {
  const [hoverPct, setHoverPct] = React.useState<number | null>(null);
  const draggingRef = React.useRef(false);

  if (!visible && !isBehindLive && !resumePromptMs) return null;

  const spanMs = Math.max(0, newestTs - oldestTs);
  const behindMs = Math.max(0, newestTs - cursorTs);
  const positionMs = Math.max(0, (isBehindLive ? cursorTs : newestTs) - oldestTs);
  const sliderMin = oldestTs || 0;
  const sliderMax = Math.max(sliderMin + 1000, newestTs || 1000);
  const sliderVal = Math.max(sliderMin, Math.min(sliderMax, isBehindLive ? cursorTs : sliderMax));
  const pct = sliderMax > sliderMin ? ((sliderVal - sliderMin) / (sliderMax - sliderMin)) * 100 : 100;

  const seekFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setHoverPct(rel * 100);
    return sliderMin + rel * (sliderMax - sliderMin);
  };

  if (!visible && isBehindLive) {
    return (
      <button
        type="button"
        data-no-autohide
        onClick={onGoLive}
        className="absolute top-3 left-3 z-30 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/75 backdrop-blur-xl border border-amber-400/50 text-amber-200 text-[10px] font-bold shadow-lg cursor-pointer hover:bg-amber-500/20"
      >
        <History className="w-3 h-3 shrink-0" />
        <span className="tabular-nums">
          {isPaused ? 'PAUSED' : 'LIVE'} · {formatBehindLabel(behindMs)}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
          Go Live
        </span>
      </button>
    );
  }

  return (
    <div
      data-no-autohide
      className="fixed bottom-[76px] left-1/2 -translate-x-1/2 w-[96vw] max-w-3xl z-30 rounded-2xl bg-slate-950/65 backdrop-blur-xl border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.48)] px-3 sm:px-4 py-2.5 space-y-2"
    >
      {/* Resume Watching Banner when saved playback progress exists */}
      {resumePromptMs && resumePromptMs > 5000 && onResumeSavedProgress && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-sky-500/20 border border-sky-400/35 text-[11px] text-sky-100">
          <div className="flex items-center gap-1.5 min-w-0">
            <BookmarkCheck className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="truncate">
              Resume from <strong className="tabular-nums">{formatOffset(resumePromptMs)}</strong>?
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onResumeSavedProgress}
              className="px-2.5 py-0.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-white font-bold cursor-pointer"
            >
              Resume
            </button>
            {onDismissResumePrompt && (
              <button
                type="button"
                onClick={onDismissResumePrompt}
                aria-label="Dismiss resume prompt"
                className="p-0.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onTogglePause}
          disabled={disabled || bufferedCount === 0}
          aria-label={isPaused || !isBehindLive ? 'Pause live playback' : 'Play DVR playback'}
          className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-transform duration-150 active:scale-95"
        >
          {isPaused ? <Play className="w-3.5 h-3.5 fill-current ml-0.5" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
        </button>

        {onStartFromBeginning && (
          <button
            type="button"
            onClick={onStartFromBeginning}
            disabled={disabled || bufferedCount === 0 || spanMs < 3000}
            aria-label="Start from beginning"
            title="Watch from start of class (0:00)"
            className="h-8 px-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-35 text-slate-100 text-[10.5px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
          >
            <SkipBack className="w-3 h-3" />
            <span className="hidden sm:inline">Start</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onSeekOffsetSeconds(-10)}
          disabled={disabled || bufferedCount === 0}
          aria-label="Rewind 10 seconds"
          title="Rewind 10s"
          className="h-8 px-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-40 text-slate-100 text-[10.5px] font-semibold flex items-center gap-0.5 shrink-0 cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span className="tabular-nums">10</span>
        </button>

        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <div
            role="slider"
            aria-label="Full-session DVR live playback timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(spanMs / 1000)}
            aria-valuenow={Math.round(positionMs / 1000)}
            tabIndex={0}
            className={`relative flex items-center h-6 touch-none group/dvr ${
              disabled || bufferedCount === 0 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            }`}
            onPointerDown={(e) => {
              if (disabled || bufferedCount === 0) return;
              draggingRef.current = true;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {}
              onSeekTs(seekFromEvent(e));
            }}
            onPointerMove={(e) => {
              if (disabled || bufferedCount === 0) return;
              const ts = seekFromEvent(e);
              if (draggingRef.current) onSeekTs(ts);
            }}
            onPointerUp={(e) => {
              if (draggingRef.current) {
                draggingRef.current = false;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
              }
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
            onMouseLeave={() => {
              if (!draggingRef.current) setHoverPct(null);
            }}
          >
            {hoverPct !== null && bufferedCount > 0 && (
              <span
                className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-lg bg-slate-950/90 backdrop-blur-xl border border-white/20 text-sky-300 text-[10px] font-bold tabular-nums shadow-xl whitespace-nowrap"
                style={{ left: `${Math.max(8, Math.min(92, hoverPct))}%` }}
              >
                {formatOffset((hoverPct / 100) * spanMs)}
              </span>
            )}
            <div className="w-full h-1.5 group-hover/dvr:h-2 rounded-full bg-white/20 overflow-hidden relative transition-[height] duration-150">
              <div
                className={`h-full rounded-full ${
                  isBehindLive
                    ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                    : 'bg-gradient-to-r from-sky-400 via-blue-500 to-rose-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
              />
              {/* Honest recording interruption markers */}
              {spanMs > 0 &&
                gaps.map((g, idx) => {
                  const leftPct = Math.max(0, Math.min(100, ((g.startTs - sliderMin) / (sliderMax - sliderMin)) * 100));
                  const widthPct = Math.max(0.8, Math.min(100 - leftPct, (g.durationMs / (sliderMax - sliderMin)) * 100));
                  return (
                    <span
                      key={`${g.startTs}_${idx}`}
                      title={`Recording gap (${Math.round(g.durationMs / 1000)}s)`}
                      className="absolute top-0 bottom-0 bg-rose-400/90"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  );
                })}
            </div>
            <span
              className="pointer-events-none absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.7)] -translate-x-1/2"
              style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[9.5px] font-semibold text-slate-300/90 tabular-nums leading-none">
            <span className="truncate flex items-center gap-1.5">
              {bufferedCount === 0 ? (
                'Preparing session DVR timeline...'
              ) : (
                <>
                  <span>
                    {formatOffset(positionMs)} / {formatOffset(spanMs)}
                  </span>
                  {hasAudio && (
                    <span className="text-emerald-300/90 hidden sm:inline">• Audio DVR</span>
                  )}
                  {gaps.length > 0 && (
                    <span
                      className="text-rose-300 inline-flex items-center gap-0.5"
                      title={`${gaps.length} recording interruption(s) detected`}
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {gaps.length} gap{gaps.length > 1 ? 's' : ''}
                    </span>
                  )}
                </>
              )}
            </span>
            <span className={`shrink-0 ${isBehindLive ? 'text-amber-300 font-bold' : 'text-rose-400 font-bold'}`}>
              {isBehindLive ? `LIVE · ${formatBehindLabel(behindMs)}` : 'At Live Edge'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onSeekOffsetSeconds(10)}
          disabled={disabled || !isBehindLive}
          aria-label="Forward 10 seconds"
          title="Forward 10s"
          className="h-7 px-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-35 text-slate-200 text-[10px] font-bold flex items-center gap-0.5 shrink-0 cursor-pointer"
        >
          <span>10</span>
          <RotateCw className="w-3 h-3" />
        </button>

        <button
          type="button"
          onClick={onCycleSpeed}
          title="Playback speed (0.5x – 2x)"
          className="h-7 px-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-sky-300 text-[10px] font-bold tabular-nums shrink-0 cursor-pointer"
        >
          {playbackSpeed}x
        </button>

        <button
          type="button"
          onClick={onGoLive}
          className={`h-7 px-2.5 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1 shrink-0 cursor-pointer transition ${
            isBehindLive
              ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/50'
              : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
          }`}
        >
          <Radio className={`w-3 h-3 ${isBehindLive ? 'animate-pulse' : ''}`} />
          <span>{isBehindLive ? 'Go Live' : 'Live'}</span>
        </button>

        {onClose && !isBehindLive && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide DVR bar"
            className="w-6 h-6 rounded-full hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

export interface StageControlPanelProps {
  isOpen: boolean;
  onClose: () => void;
  teachingMode: TeachingMode;
  stageLayout: StageLayoutMode;
  stageLocked: boolean;
  dvrEnabled: boolean;
  isClassPaused: boolean;
  spotlightUserId?: string | null;
  spotlightUserName?: string | null;
  participants: LiveParticipant[];
  currentUid: string;
  onSwitchTeachingMode: (mode: TeachingMode) => void;
  onChangeStageLayout: (layout: StageLayoutMode) => void;
  onToggleStageLock: () => void;
  onToggleDvrEnabled: () => void;
  onTogglePauseClass: () => void;
  onSpotlightParticipant: (target: LiveParticipant) => void;
  onClearSpotlight: () => void;
  onToggleParticipantMic: (target: LiveParticipant) => void;
  onToggleParticipantCamera: (target: LiveParticipant) => void;
  onMuteAllStudents: () => void;
  onLowerAllHands: () => void;
}

export const StageControlPanel: React.FC<StageControlPanelProps> = ({
  isOpen,
  onClose,
  teachingMode,
  stageLayout,
  stageLocked,
  dvrEnabled,
  isClassPaused,
  spotlightUserId,
  spotlightUserName,
  participants,
  currentUid,
  onSwitchTeachingMode,
  onChangeStageLayout,
  onToggleStageLock,
  onToggleDvrEnabled,
  onTogglePauseClass,
  onSpotlightParticipant,
  onClearSpotlight,
  onToggleParticipantMic,
  onToggleParticipantCamera,
  onMuteAllStudents,
  onLowerAllHands,
}) => {
  if (!isOpen) return null;

  const students = participants.filter((p) => !p.removed && p.role !== 'teacher' && p.userId !== currentUid);
  const raisedCount = students.filter((p) => p.isHandRaised).length;
  const activeSpotlightStudent = students.find((p) => p.userId === spotlightUserId) || null;

  return (
    <div
      data-no-autohide
      className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[84dvh] bg-[#0b1325] border-t sm:border border-white/15 rounded-t-[26px] sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white"
      >
        <header className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center">
              <LayoutGrid className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold leading-tight">Stage &amp; Live DVR Control</h2>
              <p className="text-[11px] text-slate-400">Synced live to every student in this class</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stage control"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Main Stage Source</h3>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'camera', label: 'Camera', icon: <Video className="w-4 h-4" /> },
                  { id: 'whiteboard', label: 'Board', icon: <PenTool className="w-4 h-4" /> },
                  { id: 'audio-only', label: 'Audio', icon: <Mic className="w-4 h-4" /> },
                ] as Array<{ id: TeachingMode; label: string; icon: React.ReactNode }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSwitchTeachingMode(m.id)}
                  className={`py-2.5 px-2 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer transition ${
                    teachingMode === m.id
                      ? 'bg-blue-600 border-blue-400 text-white'
                      : 'bg-white/[0.06] border-white/10 text-slate-200 hover:bg-white/[0.12]'
                  }`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Stage Layout</h3>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'teacher', label: 'Teacher Focus', desc: 'Full stage teacher', icon: <User className="w-4 h-4" /> },
                  { id: 'split', label: 'Split Stage', desc: 'Teacher + student', icon: <Users className="w-4 h-4" /> },
                  { id: 'student', label: 'Student Focus', desc: 'Spotlight full stage', icon: <Star className="w-4 h-4" /> },
                ] as Array<{ id: StageLayoutMode; label: string; desc: string; icon: React.ReactNode }>
              ).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onChangeStageLayout(l.id)}
                  className={`p-2.5 rounded-xl border text-left space-y-1 cursor-pointer transition ${
                    stageLayout === l.id
                      ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                      : 'bg-white/[0.05] border-white/10 text-slate-200 hover:bg-white/[0.1]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    {l.icon}
                    <span className="truncate">{l.label}</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-tight">{l.desc}</p>
                </button>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onTogglePauseClass}
              className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                isClassPaused
                  ? 'bg-amber-500/30 border-amber-400 text-amber-100'
                  : 'bg-white/[0.06] border-white/10 text-slate-200 hover:bg-white/[0.12]'
              }`}
            >
              {isClassPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{isClassPaused ? 'Resume Class' : 'Pause Class'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDvrEnabled}
              className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                dvrEnabled
                  ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200'
                  : 'bg-white/[0.06] border-white/10 text-slate-300'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>DVR {dvrEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleStageLock}
              className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                stageLocked
                  ? 'bg-rose-600/25 border-rose-400/60 text-rose-200'
                  : 'bg-white/[0.06] border-white/10 text-slate-200'
              }`}
            >
              {stageLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{stageLocked ? 'Stage Locked' : 'Stage Open'}</span>
            </button>

            <button
              type="button"
              onClick={onMuteAllStudents}
              className="h-10 px-3 rounded-xl border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer text-slate-200"
            >
              <VolumeX className="w-3.5 h-3.5 text-rose-300" />
              <span>Mute All</span>
            </button>

            <button
              type="button"
              onClick={onLowerAllHands}
              disabled={raisedCount === 0}
              className="h-10 px-3 rounded-xl border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer text-slate-200 col-span-1 sm:col-span-2"
            >
              <Hand className="w-3.5 h-3.5 text-amber-300" />
              <span>Lower Hands ({raisedCount})</span>
            </button>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">On Stage Student</h3>
              {spotlightUserId && (
                <button
                  type="button"
                  onClick={onClearSpotlight}
                  className="text-[11px] font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                >
                  <UserMinus className="w-3 h-3" /> Remove from Stage
                </button>
              )}
            </div>

            {spotlightUserId ? (
              <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0" />
                  <span className="text-xs font-bold truncate">{spotlightUserName || 'Student'}</span>
                </div>
                {activeSpotlightStudent && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleParticipantMic(activeSpotlightStudent)}
                      className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                      title="Mute/allow mic"
                    >
                      {activeSpotlightStudent.isMuted ? (
                        <MicOff className="w-3.5 h-3.5 text-rose-300" />
                      ) : (
                        <Mic className="w-3.5 h-3.5 text-emerald-300" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleParticipantCamera(activeSpotlightStudent)}
                      className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                      title="Toggle student camera"
                    >
                      {activeSpotlightStudent.hasVideo ? (
                        <Video className="w-3.5 h-3.5 text-blue-300" />
                      ) : (
                        <VideoOff className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 rounded-xl border border-dashed border-white/15 px-3 py-2.5">
                No student on stage yet. Tap a student below to bring them live.
              </p>
            )}

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {students.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-3">No students currently connected.</p>
              ) : (
                students.map((s) => {
                  const onStage = spotlightUserId === s.userId;
                  return (
                    <div
                      key={s.userId}
                      className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-indigo-600/60 text-xs font-bold flex items-center justify-center shrink-0">
                          {(s.displayName || 'S').charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{s.displayName}</p>
                          <p className="text-[10px] text-slate-400 flex items-center gap-1">
                            {s.isHandRaised && <span className="text-amber-300 font-bold">Hand Raised</span>}
                            {onStage && <span className="text-emerald-300 font-bold">On Stage</span>}
                            {!s.isHandRaised && !onStage && <span>{s.isOnline === false ? 'Idle' : 'Online'}</span>}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSpotlightParticipant(s)}
                        className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${
                          onStage
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white/10 hover:bg-amber-500/30 text-amber-200'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${onStage ? 'fill-current' : ''}`} />
                        <span>{onStage ? 'Remove' : 'Stage'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
