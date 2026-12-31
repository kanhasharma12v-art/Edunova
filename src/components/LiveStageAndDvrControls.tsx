import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
  Hand,
  X,
  History,
  BookmarkCheck,
  MessageSquare,
  HelpCircle,
  BarChart2,
  SmilePlus,
  Settings,
  Maximize2,
  Minimize2,
  Radio,
} from 'lucide-react';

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
  const [isDragging, setIsDragging] = React.useState(false);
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

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || bufferedCount === 0) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onSeekOffsetSeconds(-10);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      onSeekOffsetSeconds(10);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      onSeekTs(sliderMin);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      onGoLive();
    }
  };

  if (!visible && isBehindLive) {
    return (
      <button
        type="button"
        data-no-autohide
        onClick={onGoLive}
        className="absolute top-14 left-3 z-30 flex items-center gap-2 min-h-[36px] px-3 py-1 rounded-full bg-[#09101f]/92 border border-amber-400/50 text-amber-200 text-xs font-semibold shadow-lg cursor-pointer hover:bg-amber-500/20 transition-colors"
      >
        <History className="w-3.5 h-3.5 shrink-0" />
        <span className="tabular-nums">
          {isPaused ? 'Paused' : 'Behind'} · {formatBehindLabel(behindMs)}
        </span>
        <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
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
          aria-label={isPaused ? 'Resume playback' : 'Pause live playback'}
          title={isPaused ? 'Resume (Space)' : 'Pause (Space)'}
          className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
        >
          {isPaused ? <Play className="w-3.5 h-3.5 fill-current ml-0.5" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => onSeekOffsetSeconds(-10)}
          disabled={disabled || bufferedCount === 0}
          aria-label="Rewind 10 seconds"
          title="Rewind 10s"
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-40 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <span className="hidden sm:inline text-[11px] font-semibold text-slate-200 tabular-nums shrink-0 pl-0.5">
          {bufferedCount === 0 ? '--:--' : formatOffset(positionMs)}
        </span>

        <div
          role="slider"
          aria-label="Live DVR timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(spanMs / 1000)}
          aria-valuenow={Math.round(positionMs / 1000)}
          aria-valuetext={bufferedCount === 0 ? 'No buffer yet' : `${formatOffset(positionMs)} of ${formatOffset(spanMs)}`}
          tabIndex={0}
          onKeyDown={handleSliderKeyDown}
          className={`relative flex-1 min-w-[60px] flex items-center h-7 touch-none group/dvr mx-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-400 rounded ${
            disabled || bufferedCount === 0 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
          }`}
          onPointerDown={(e) => {
            if (disabled || bufferedCount === 0) return;
            draggingRef.current = true;
            setIsDragging(true);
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
              setIsDragging(false);
              if (e.pointerType !== 'mouse') setHoverPct(null);
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {}
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            setIsDragging(false);
            setHoverPct(null);
          }}
          onMouseLeave={() => {
            if (!draggingRef.current) setHoverPct(null);
          }}
        >
          {hoverPct !== null && bufferedCount > 0 && (
            <span
              className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-slate-950/95 border border-white/20 text-sky-300 text-[10px] font-bold tabular-nums shadow-lg whitespace-nowrap"
              style={{ left: `${Math.max(8, Math.min(92, hoverPct))}%` }}
            >
              {formatOffset((hoverPct / 100) * spanMs)}
            </span>
          )}
          <div className="w-full h-1.5 group-hover/dvr:h-2 rounded-full bg-white/20 overflow-hidden relative transition-[height]">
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
            className={`pointer-events-none absolute w-3 h-3 rounded-full bg-white border border-sky-400 shadow -translate-x-1/2 transition-transform ${
              isDragging ? 'scale-125' : 'scale-100'
            }`}
            style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
          />
        </div>

        <button
          type="button"
          onClick={() => onSeekOffsetSeconds(10)}
          disabled={disabled || !isBehindLive}
          aria-label="Forward 10 seconds"
          title="Forward 10s"
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-30 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onCycleSpeed}
          title="Playback speed"
          aria-label={`Playback speed ${playbackSpeed}x`}
          className="h-8 px-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-sky-300 text-[11px] font-bold tabular-nums shrink-0 cursor-pointer whitespace-nowrap"
        >
          {playbackSpeed}x
        </button>

        <button
          type="button"
          onClick={onGoLive}
          title={isBehindLive ? 'Jump to live edge' : 'At live edge'}
          className={`h-8 px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition whitespace-nowrap ${
            isBehindLive
              ? 'bg-rose-600 hover:bg-rose-500 text-white'
              : 'bg-rose-500/20 text-rose-200 border border-rose-500/35'
          }`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" />
          <span className="tabular-nums">
            {isBehindLive ? `-${formatOffset(behindMs)}` : 'Live'}
          </span>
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
  onVolumeChange?: (volume: number) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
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
  onVolumeChange,
  isFullscreen = false,
  onToggleFullscreen,
  onToggleHand,
  onToggleChat,
  onToggleDoubts,
  onTogglePolls,
  onOpenReactions,
  onOpenSettings,
}) => {
  const [hoverPct, setHoverPct] = React.useState<number | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const draggingRef = React.useRef(false);

  const spanMs = Math.max(0, newestTs - oldestTs);
  const behindMs = Math.max(0, newestTs - cursorTs);
  const positionMs = Math.max(0, (isBehindLive ? cursorTs : newestTs) - oldestTs);
  const sliderMin = oldestTs || 0;
  const sliderMax = Math.max(sliderMin + 1000, newestTs || 1000);
  const sliderVal = Math.max(sliderMin, Math.min(sliderMax, isBehindLive ? cursorTs : sliderMax));
  const pct = sliderMax > sliderMin ? ((sliderVal - sliderMin) / (sliderMax - sliderMin)) * 100 : 100;
  const VolumeIcon = teacherAudioMuted || teacherAudioVolume === 0 ? VolumeX : teacherAudioVolume < 0.5 ? Volume1 : Volume2;

  const seekFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setHoverPct(rel * 100);
    return sliderMin + rel * (sliderMax - sliderMin);
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (bufferedCount === 0) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onSeekOffsetSeconds(-10);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      onSeekOffsetSeconds(10);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      onSeekTs(sliderMin);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      onGoLive();
    }
  };

  return (
    <div className="pointer-events-auto w-full max-w-3xl rounded-2xl bg-[#080f1e]/94 border border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.55)] overflow-visible">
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

      {/* Integrated Timeline / DVR Scrubber */}
      {dvrEnabled ? (
        <div className="px-3 pt-2 pb-0.5 flex items-center gap-2.5">
          <span className="hidden sm:inline text-[11px] font-medium text-slate-300 tabular-nums shrink-0">
            {bufferedCount === 0 ? '--:--' : formatOffset(positionMs)}
          </span>

          <div
            role="slider"
            aria-label="Live class timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(spanMs / 1000)}
            aria-valuenow={Math.round(positionMs / 1000)}
            aria-valuetext={
              bufferedCount === 0
                ? 'Timeline loading'
                : isBehindLive
                ? `${formatBehindLabel(behindMs)}`
                : 'Watching live'
            }
            tabIndex={0}
            onKeyDown={handleSliderKeyDown}
            className={`relative flex-1 min-w-[60px] flex items-center h-6 touch-none group/bar focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-400 rounded ${
              bufferedCount === 0 ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
            }`}
            onPointerDown={(e) => {
              if (bufferedCount === 0) return;
              draggingRef.current = true;
              setIsDragging(true);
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
                setIsDragging(false);
                if (e.pointerType !== 'mouse') setHoverPct(null);
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
              }
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
              setIsDragging(false);
              setHoverPct(null);
            }}
            onMouseLeave={() => {
              if (!draggingRef.current) setHoverPct(null);
            }}
          >
            {hoverPct !== null && bufferedCount > 0 ? (
              <span
                className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-[#050912] border border-white/20 text-sky-300 text-[10px] font-bold tabular-nums shadow-lg whitespace-nowrap"
                style={{ left: `${Math.max(8, Math.min(92, hoverPct))}%` }}
              >
                {formatOffset((hoverPct / 100) * spanMs)}
              </span>
            ) : null}
            <div className="w-full h-1.5 group-hover/bar:h-2 rounded-full bg-white/20 overflow-hidden relative transition-[height]">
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
              className={`pointer-events-none absolute w-3 h-3 rounded-full shadow -translate-x-1/2 transition-transform ${
                isDragging ? 'scale-125' : 'scale-100'
              } ${
                isBehindLive ? 'bg-amber-300 border border-slate-900' : 'bg-rose-500 border border-white'
              }`}
              style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
            />
          </div>

          <button
            type="button"
            onClick={onGoLive}
            title={isBehindLive ? 'Jump to live broadcast' : 'Watching live'}
            className={`h-6 px-2.5 rounded-full text-[10.5px] font-bold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-transform whitespace-nowrap ${
              isBehindLive
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                : 'bg-rose-600/95 text-white'
            }`}
          >
            <Radio className="w-3 h-3 shrink-0" />
            <span className="tabular-nums">
              {isBehindLive ? `Go Live · -${formatOffset(behindMs)}` : 'Live'}
            </span>
          </button>
        </div>
      ) : null}

      {/* Clean Single-Row Controls */}
      <div className="px-2 sm:px-3 py-1.5 flex items-center justify-between gap-1 sm:gap-2 overflow-x-auto sm:overflow-visible scrollbar-none">
        {/* Left: Playback + Audio + Speed */}
        <div className="flex items-center gap-1 shrink-0">
          {dvrEnabled ? (
            <>
              <button
                type="button"
                onClick={onTogglePause}
                disabled={bufferedCount === 0}
                aria-label={isPaused ? 'Play' : 'Pause'}
                title={isPaused ? 'Play (Space)' : 'Pause (Space)'}
                className="w-9 h-9 rounded-full bg-white/12 hover:bg-white/22 disabled:opacity-40 text-white flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer"
              >
                {isPaused ? <Play className="w-4 h-4 fill-current ml-0.5" /> : <Pause className="w-4 h-4 fill-current" />}
              </button>

              <button
                type="button"
                onClick={() => onSeekOffsetSeconds(-10)}
                disabled={bufferedCount === 0}
                aria-label="Rewind 10 seconds"
                title="Rewind 10s (J / ←)"
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-35 text-slate-100 flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer relative"
              >
                <RotateCcw className="w-4 h-4" />
                <span className="sr-only">Back 10s</span>
              </button>

              <button
                type="button"
                onClick={() => onSeekOffsetSeconds(10)}
                disabled={!isBehindLive}
                aria-label="Forward 10 seconds"
                title="Forward 10s (L / →)"
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.18] disabled:opacity-30 text-slate-100 flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </>
          ) : null}

          <div className="relative flex items-center group/livevol shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={teacherAudioMuted ? 'Unmute sound' : 'Mute sound'}
              title={teacherAudioMuted ? 'Unmute (M)' : 'Mute (M)'}
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition-transform cursor-pointer ${
                teacherAudioMuted || teacherAudioVolume === 0
                  ? 'bg-rose-500/25 border border-rose-400/45 text-rose-300'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <VolumeIcon className="w-4 h-4" />
            </button>
            {onVolumeChange ? (
              <div className="hidden sm:block absolute bottom-full left-1/2 -translate-x-1/2 pb-2 opacity-0 pointer-events-none group-hover/livevol:opacity-100 group-hover/livevol:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity duration-150 z-40">
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#080f1e]/96 border border-white/15 shadow-2xl">
                  <input
                    type="range"
                    aria-label="Class audio volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={teacherAudioMuted ? 0 : teacherAudioVolume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    className="w-24 accent-sky-400 cursor-pointer"
                  />
                  <span className="text-[10.5px] font-semibold tabular-nums text-slate-200 w-8 text-right">
                    {teacherAudioMuted ? '0%' : `${Math.round(teacherAudioVolume * 100)}%`}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {dvrEnabled ? (
            <button
              type="button"
              onClick={onCycleSpeed}
              title="Playback speed (< / >)"
              aria-label={`Playback speed ${playbackSpeed}x`}
              className={`${
                isBehindLive ? 'flex' : 'hidden sm:flex'
              } h-9 px-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-sky-300 text-xs font-bold tabular-nums items-center shrink-0 active:scale-90 transition-transform cursor-pointer whitespace-nowrap`}
            >
              {playbackSpeed}x
            </button>
          ) : null}
        </div>

        {/* Right: Hand, Chat, Doubts, Poll, React, Settings, Fullscreen */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleHand}
            aria-label={isHandRaised ? 'Lower hand' : 'Raise hand'}
            title={isHandRaised ? 'Lower hand' : 'Raise hand'}
            className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer shrink-0 ${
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
            className={`relative h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold active:scale-90 transition-transform cursor-pointer shrink-0 whitespace-nowrap ${
              activeDrawer === 'chat' && !chatMinimized
                ? 'bg-blue-600 text-white shadow'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span className="hidden md:inline">Chat</span>
            {unreadChatCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums">
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onToggleDoubts}
            aria-label="Open doubts"
            title="Doubts"
            className={`relative h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold active:scale-90 transition-transform cursor-pointer shrink-0 whitespace-nowrap ${
              activeDrawer === 'qa'
                ? 'bg-blue-600 text-white shadow'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
            <span className="hidden md:inline">Doubts</span>
            {pendingQuestionsCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-400 text-slate-950 text-[9.5px] font-bold flex items-center justify-center tabular-nums">
                {pendingQuestionsCount > 99 ? '99+' : pendingQuestionsCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onTogglePolls}
            aria-label="Open polls"
            title="Live Polls"
            className={`relative h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-semibold active:scale-90 transition-transform cursor-pointer shrink-0 whitespace-nowrap ${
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
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-emerald-400 text-slate-950 text-[9.5px] font-black flex items-center justify-center tabular-nums">
                {activePollsCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onOpenReactions}
            aria-label="Send reaction"
            title={reactionsEnabled ? 'Reactions' : 'Reactions paused'}
            className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform cursor-pointer shrink-0 ${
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
            title="Quality & Audio Settings"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center active:scale-90 transition-transform cursor-pointer shrink-0"
          >
            <Settings className="w-4 h-4" />
          </button>

          {onToggleFullscreen ? (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center active:scale-90 transition-transform cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
});
