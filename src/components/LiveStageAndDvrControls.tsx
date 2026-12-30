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
  Volume2,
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
  MessageSquare,
  HelpCircle,
  BarChart2,
  SmilePlus,
  Settings,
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
  compactOffset?: boolean;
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
  compactOffset = false,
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
        className="absolute top-14 left-3 z-30 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#09101f]/92 border border-amber-400/50 text-amber-200 text-[10px] font-bold shadow-lg cursor-pointer hover:bg-amber-500/20"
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
      className={`absolute left-1/2 -translate-x-1/2 w-[calc(100%-20px)] max-w-xl z-30 rounded-full bg-[#09101f]/92 border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.5)] px-2 py-1 ${
        compactOffset ? 'bottom-2' : 'bottom-[68px]'
      }`}
    >
      {/* Compact Resume Watching chip when saved playback progress exists */}
      {resumePromptMs && resumePromptMs > 5000 && onResumeSavedProgress && (
        <div className="mb-1 flex items-center justify-between gap-2 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-[10px] text-sky-100">
          <span className="truncate flex items-center gap-1">
            <BookmarkCheck className="w-3 h-3 text-sky-300 shrink-0" />
            Resume <strong className="tabular-nums">{formatOffset(resumePromptMs)}</strong>?
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onResumeSavedProgress}
              className="px-2 py-px rounded-full bg-blue-500 hover:bg-blue-400 text-white font-bold cursor-pointer"
            >
              Go
            </button>
            {onDismissResumePrompt && (
              <button
                type="button"
                onClick={onDismissResumePrompt}
                aria-label="Dismiss resume prompt"
                className="p-0.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onTogglePause}
          disabled={disabled || bufferedCount === 0}
          aria-label={isPaused || !isBehindLive ? 'Pause live playback' : 'Play DVR playback'}
          className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
        >
          {isPaused ? <Play className="w-3 h-3 fill-current ml-0.5" /> : <Pause className="w-3 h-3 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => onSeekOffsetSeconds(-10)}
          disabled={disabled || bufferedCount === 0}
          aria-label="Rewind 10 seconds"
          title="Rewind 10s"
          className="w-6 h-6 rounded-full bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-40 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
        </button>

        <span className="hidden xs:inline text-[9.5px] font-semibold text-slate-300 tabular-nums shrink-0 pl-0.5">
          {bufferedCount === 0 ? '--:--' : formatOffset(positionMs)}
        </span>

        <div
          role="slider"
          aria-label="Live DVR timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(spanMs / 1000)}
          aria-valuenow={Math.round(positionMs / 1000)}
          tabIndex={0}
          className={`relative flex-1 min-w-[60px] flex items-center h-5 touch-none group/dvr mx-1 ${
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
              className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-950/95 border border-white/20 text-sky-300 text-[9.5px] font-bold tabular-nums shadow-lg whitespace-nowrap"
              style={{ left: `${Math.max(8, Math.min(92, hoverPct))}%` }}
            >
              {formatOffset((hoverPct / 100) * spanMs)}
            </span>
          )}
          <div className="w-full h-1 group-hover/dvr:h-1.5 rounded-full bg-white/20 overflow-hidden relative transition-[height]">
            <div
              className={`h-full rounded-full ${
                isBehindLive
                  ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                  : 'bg-gradient-to-r from-sky-400 via-blue-500 to-rose-500'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
            />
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
            className="pointer-events-none absolute w-2.5 h-2.5 rounded-full bg-white border border-sky-400 shadow -translate-x-1/2"
            style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
          />
        </div>

        <button
          type="button"
          onClick={() => onSeekOffsetSeconds(10)}
          disabled={disabled || !isBehindLive}
          aria-label="Forward 10 seconds"
          title="Forward 10s"
          className="w-6 h-6 rounded-full bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-30 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <RotateCw className="w-3 h-3" />
        </button>

        <button
          type="button"
          onClick={onCycleSpeed}
          title="Playback speed"
          className="h-6 px-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-sky-300 text-[9.5px] font-bold tabular-nums shrink-0 cursor-pointer"
        >
          {playbackSpeed}x
        </button>

        <button
          type="button"
          onClick={onGoLive}
          className={`h-6 px-2 rounded-full text-[9.5px] font-black uppercase tracking-wide flex items-center gap-1 shrink-0 cursor-pointer transition ${
            isBehindLive
              ? 'bg-rose-600 hover:bg-rose-500 text-white'
              : 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${isBehindLive ? 'bg-white animate-pulse' : 'bg-rose-400'}`} />
          <span>{isBehindLive ? `-${Math.floor(behindMs / 1000)}s` : 'LIVE'}</span>
        </button>

        {onClose && !isBehindLive && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide DVR bar"
            className="w-5 h-5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3 h-3" />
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
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Connected Students ({students.length})</h3>
            </div>
            <p className="text-[11px] text-slate-400 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2">
              Students join in receive-only mode (no student camera or microphone). Only teachers and admins can broadcast audio/video.
            </p>
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {students.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-3">No students currently connected.</p>
              ) : (
                students.map((s) => (
                  <div
                    key={s.userId}
                    className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex items-center gap-2 flex-1">
                      <span className="w-7 h-7 rounded-full bg-indigo-600/60 text-xs font-bold flex items-center justify-center shrink-0">
                        {(s.displayName || 'S').charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{s.displayName}</p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-1.5">
                          {s.isHandRaised ? (
                            <span className="text-amber-300 font-bold">Hand Raised</span>
                          ) : (
                            <span>{s.isOnline === false ? 'Connecting' : 'Listening'}</span>
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export interface LiveStudentDockProps {
  dvrEnabled: boolean;
  isBehindLive: boolean;
  isPaused: boolean;
  playbackSpeed: number;
  oldestTs: number;
  newestTs: number;
  cursorTs: number;
  bufferedCount: number;
  gaps?: DvrGapMarker[];
  resumePromptMs?: number | null;
  teacherAudioMuted: boolean;
  teacherAudioVolume: number;
  canControlOwnMic: boolean;
  micEnabled: boolean;
  canControlOwnCamera: boolean;
  cameraEnabled: boolean;
  isHandRaised: boolean;
  activeDrawer: string | null;
  chatMinimized: boolean;
  unreadChatCount: number;
  pendingQuestionsCount: number;
  activePollsCount: number;
  reactionsEnabled: boolean;
  onTogglePause: () => void;
  onSeekOffsetSeconds: (deltaSec: number) => void;
  onSeekTs: (ts: number) => void;
  onCycleSpeed: () => void;
  onGoLive: () => void;
  onResumeSavedProgress?: () => void;
  onDismissResumePrompt?: () => void;
  onToggleMute: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleHand: () => void;
  onToggleChat: () => void;
  onToggleDoubts: () => void;
  onTogglePolls: () => void;
  onOpenReactions: () => void;
  onOpenSettings: () => void;
}

/**
 * High-speed, YouTube-grade student live player dock with integrated timeline scrubber,
 * one-tap playback controls (-10s, +10s, play/pause, speed, mute, LIVE jump), and zero
 * heavy GPU backdrop-blur repaints.
 */
export const LiveStudentDock = React.memo<LiveStudentDockProps>(({
  dvrEnabled,
  isBehindLive,
  isPaused,
  playbackSpeed,
  oldestTs,
  newestTs,
  cursorTs,
  bufferedCount,
  gaps = [],
  resumePromptMs = null,
  teacherAudioMuted,
  teacherAudioVolume,
  canControlOwnMic,
  micEnabled,
  canControlOwnCamera,
  cameraEnabled,
  isHandRaised,
  activeDrawer,
  chatMinimized,
  unreadChatCount,
  pendingQuestionsCount,
  activePollsCount,
  reactionsEnabled,
  onTogglePause,
  onSeekOffsetSeconds,
  onSeekTs,
  onCycleSpeed,
  onGoLive,
  onResumeSavedProgress,
  onDismissResumePrompt,
  onToggleMute,
  onToggleMic,
  onToggleCamera,
  onToggleHand,
  onToggleChat,
  onToggleDoubts,
  onTogglePolls,
  onOpenReactions,
  onOpenSettings,
}) => {
  const [hoverPct, setHoverPct] = React.useState<number | null>(null);
  const draggingRef = React.useRef(false);

  const spanMs = Math.max(0, newestTs - oldestTs);
  const behindMs = Math.max(0, newestTs - cursorTs);
  const sliderMin = oldestTs || 0;
  const sliderMax = Math.max(sliderMin + 1000, newestTs || 1000);
  const sliderVal = Math.max(sliderMin, Math.min(sliderMax, isBehindLive ? cursorTs : sliderMax));
  const pct = sliderMax > sliderMin ? ((sliderVal - sliderMin) / (sliderMax - sliderMin)) * 100 : 100;
  const behindSec = Math.max(0, Math.floor(behindMs / 1000));

  const seekFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setHoverPct(rel * 100);
    return sliderMin + rel * (sliderMax - sliderMin);
  };

  return (
    <div className="pointer-events-auto w-full max-w-3xl rounded-2xl bg-[#080f1e]/92 border border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.55)] overflow-hidden">
      {/* Compact Resume Watching prompt */}
      {dvrEnabled && resumePromptMs && resumePromptMs > 5000 && onResumeSavedProgress ? (
        <div className="px-3 py-1 bg-sky-500/20 border-b border-sky-400/30 flex items-center justify-between gap-2 text-[10.5px] text-sky-100">
          <span className="truncate flex items-center gap-1.5">
            <BookmarkCheck className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            Resume from <strong className="tabular-nums">{formatOffset(resumePromptMs)}</strong>?
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onResumeSavedProgress}
              className="px-2.5 py-0.5 rounded-full bg-blue-500 hover:bg-blue-400 text-white font-bold cursor-pointer"
            >
              Resume
            </button>
            {onDismissResumePrompt ? (
              <button
                type="button"
                onClick={onDismissResumePrompt}
                aria-label="Dismiss resume prompt"
                className="p-0.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Integrated YouTube-Style Timeline / DVR Scrubber */}
      {dvrEnabled ? (
        <div className="px-3 pt-1.5 pb-0.5 flex items-center gap-2">
          <div
            role="slider"
            aria-label="Live class timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(spanMs / 1000)}
            aria-valuenow={Math.round((isBehindLive ? cursorTs - sliderMin : spanMs) / 1000)}
            tabIndex={0}
            className={`relative flex-1 min-w-[60px] flex items-center h-4 touch-none group/bar ${
              bufferedCount === 0 ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
            }`}
            onPointerDown={(e) => {
              if (bufferedCount === 0) return;
              draggingRef.current = true;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {}
              onSeekTs(seekFromEvent(e));
            }}
            onPointerMove={(e) => {
              if (bufferedCount === 0) return;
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
            {hoverPct !== null && bufferedCount > 0 ? (
              <span
                className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#050912] border border-white/20 text-sky-300 text-[9.5px] font-bold tabular-nums shadow-lg whitespace-nowrap"
                style={{ left: `${Math.max(8, Math.min(92, hoverPct))}%` }}
              >
                {formatOffset((hoverPct / 100) * spanMs)}
              </span>
            ) : null}
            <div className="w-full h-1 group-hover/bar:h-1.5 rounded-full bg-white/20 overflow-hidden relative transition-[height]">
              <div
                className={`h-full rounded-full ${
                  isBehindLive
                    ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                    : 'bg-gradient-to-r from-rose-500 to-rose-400'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
              />
              {spanMs > 0 &&
                gaps.map((g, idx) => {
                  const leftPct = Math.max(
                    0,
                    Math.min(100, ((g.startTs - sliderMin) / (sliderMax - sliderMin)) * 100)
                  );
                  const widthPct = Math.max(
                    0.8,
                    Math.min(100 - leftPct, (g.durationMs / (sliderMax - sliderMin)) * 100)
                  );
                  return (
                    <span
                      key={`${g.startTs}_${idx}`}
                      title={`Gap (${Math.round(g.durationMs / 1000)}s)`}
                      className="absolute top-0 bottom-0 bg-rose-300/80"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  );
                })}
            </div>
            <span
              className={`pointer-events-none absolute w-2.5 h-2.5 rounded-full shadow -translate-x-1/2 ${
                isBehindLive ? 'bg-amber-300 border border-slate-900' : 'bg-rose-500 border border-white'
              }`}
              style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
            />
          </div>

          <button
            type="button"
            onClick={onGoLive}
            title={isBehindLive ? 'Jump to Live' : 'Watching Live'}
            className={`h-5 px-2 rounded-full text-[9.5px] font-black uppercase tracking-wide flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-transform ${
              isBehindLive
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                : 'bg-rose-600/95 text-white'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isBehindLive ? 'bg-slate-950' : 'bg-white animate-pulse'
              }`}
            />
            <span>{isBehindLive ? `-${behindSec >= 60 ? `${Math.floor(behindSec / 60)}m` : `${behindSec}s`} LIVE` : 'LIVE'}</span>
          </button>
        </div>
      ) : null}

      {/* Ultra-simple Single-Row Controls */}
      <div className="px-2 sm:px-3 py-1.5 flex items-center justify-between gap-1 sm:gap-2">
        {/* Left: Playback + Audio + Optional Mic/Cam */}
        <div className="flex items-center gap-1 min-w-0">
          {dvrEnabled ? (
            <>
              <button
                type="button"
                onClick={onTogglePause}
                disabled={bufferedCount === 0}
                aria-label={isPaused ? 'Play' : 'Pause'}
                title={isPaused ? 'Play (Space)' : 'Pause (Space)'}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/12 hover:bg-white/22 disabled:opacity-40 text-white flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer"
              >
                {isPaused ? <Play className="w-4 h-4 fill-current ml-0.5" /> : <Pause className="w-4 h-4 fill-current" />}
              </button>

              <button
                type="button"
                onClick={() => onSeekOffsetSeconds(-10)}
                disabled={bufferedCount === 0}
                aria-label="Rewind 10 seconds"
                title="Rewind 10s (J / ←)"
                className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-35 text-slate-100 flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onSeekOffsetSeconds(10)}
                disabled={!isBehindLive}
                aria-label="Forward 10 seconds"
                title="Forward 10s (L / →)"
                className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-30 text-slate-100 flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={teacherAudioMuted ? 'Unmute sound' : 'Mute sound'}
            title={teacherAudioMuted ? 'Unmute (M)' : 'Mute (M)'}
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer ${
              teacherAudioMuted || teacherAudioVolume === 0
                ? 'bg-rose-500/25 border border-rose-400/45 text-rose-300'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            {teacherAudioMuted || teacherAudioVolume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>

          {dvrEnabled ? (
            <button
              type="button"
              onClick={onCycleSpeed}
              title="Playback speed"
              className="hidden sm:flex h-8 px-2 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-sky-300 text-[10.5px] font-bold tabular-nums items-center shrink-0 active:scale-90 transition-transform cursor-pointer"
            >
              {playbackSpeed}x
            </button>
          ) : null}
        </div>

        {/* Right: Hand, Chat, Doubts, Poll, React, Settings */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleHand}
            aria-label={isHandRaised ? 'Lower hand' : 'Raise hand'}
            title={isHandRaised ? 'Lower hand' : 'Raise hand'}
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer ${
              isHandRaised
                ? 'bg-amber-400 text-slate-950 shadow'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Hand className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleChat}
            aria-label="Open live chat"
            title="Live Chat (C)"
            className={`relative h-8 sm:h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold active:scale-90 transition-transform cursor-pointer ${
              activeDrawer === 'chat' && !chatMinimized
                ? 'bg-blue-600 text-white shadow'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span className="hidden md:inline">Chat</span>
            {unreadChatCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onToggleDoubts}
            aria-label="Open doubts"
            title="Doubts"
            className={`relative h-8 sm:h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold active:scale-90 transition-transform cursor-pointer ${
              activeDrawer === 'qa'
                ? 'bg-blue-600 text-white shadow'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
            <span className="hidden md:inline">Doubts</span>
            {pendingQuestionsCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-bold flex items-center justify-center">
                {pendingQuestionsCount > 99 ? '99+' : pendingQuestionsCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onTogglePolls}
            aria-label="Open polls"
            title="Live Polls"
            className={`relative h-8 sm:h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold active:scale-90 transition-transform cursor-pointer ${
              activeDrawer === 'polls'
                ? 'bg-indigo-600 text-white shadow'
                : activePollsCount > 0
                ? 'bg-indigo-500/35 border border-indigo-400/60 text-indigo-100'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <BarChart2 className="w-4 h-4" />
            <span className="hidden md:inline">Poll</span>
            {activePollsCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-emerald-400 text-slate-950 text-[9px] font-black flex items-center justify-center animate-pulse">
                {activePollsCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onOpenReactions}
            aria-label="Send reaction"
            title={reactionsEnabled ? 'Reactions' : 'Reactions paused'}
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer ${
              reactionsEnabled
                ? 'bg-white/10 hover:bg-white/20 text-white'
                : 'bg-white/[0.04] text-slate-500 border border-white/10'
            }`}
          >
            <SmilePlus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Quality & Speed Settings"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
});
