import React, { useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  Volume2,
  SlidersHorizontal,
  Hand,
  SmilePlus,
  MessageSquare,
  Users,
  HelpCircle,
  BarChart2,
  Monitor,
  MonitorOff,
  Eye,
  FolderDown,
  BookOpen,
  Captions,
  Settings,
  Wifi,
  Maximize2,
  Minimize2,
  LogOut,
  PhoneOff,
  Circle,
  Square,
  X,
  Pause,
  Play,
  Lock,
  Unlock,
} from 'lucide-react';
import type { LiveConnectionState, VideoQualityPreset } from '../types';
import { VIDEO_QUALITY_PRESETS } from '../lib/webrtc';

export interface LiveControlSheetProps {
  isOpen: boolean;
  onClose: () => void;
  isTeacher: boolean;
  // Media state
  microphoneEnabled: boolean;
  cameraEnabled: boolean;
  cameraFacingMode: 'user' | 'environment';
  canSwitchCamera: boolean;
  isSwitchingCamera: boolean;
  screenShareEnabled: boolean;
  hasRemoteScreenShare: boolean;
  viewingSharedScreen: boolean;
  videoQuality: VideoQualityPreset;
  connectionState: LiveConnectionState;
  // Interaction state
  isHandRaised: boolean;
  unreadChatCount: number;
  pendingQuestionsCount: number;
  participantCount: number;
  captionsEnabled: boolean;
  isFullscreen: boolean;
  isRecording: boolean;
  recordingStateLabel?: string;
  // Actions
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onOpenAudioOutput: () => void;
  onCycleVideoQuality: () => void;
  onToggleHand: () => void;
  onOpenReactions: () => void;
  onOpenChat: () => void;
  onOpenParticipants: () => void;
  onOpenQA: () => void;
  onOpenPolls: () => void;
  onToggleScreenShare: () => void;
  onToggleViewSharedScreen: () => void;
  onOpenResources: () => void;
  onOpenMaterials: () => void;
  onToggleCaptions: () => void;
  onOpenSettings: () => void;
  onOpenConnectionInfo: () => void;
  onToggleFullscreen: () => void;
  onToggleRecording?: () => void;
  onLeaveClass: () => void;
  onEndClass?: () => void;
  isPaused?: boolean;
  entryLocked?: boolean;
  reactionsEnabled?: boolean;
  questionsEnabled?: boolean;
  onTogglePauseClass?: () => void;
  onToggleEntryLock?: () => void;
  onToggleReactionsEnabled?: () => void;
  onToggleQuestionsEnabled?: () => void;
}

interface ControlTileProps {
  icon: React.ReactNode;
  label: string;
  sublabel?: string;
  active?: boolean;
  danger?: boolean;
  accent?: boolean;
  disabled?: boolean;
  badge?: number;
  onClick: () => void;
}

const ControlTile: React.FC<ControlTileProps> = ({
  icon,
  label,
  sublabel,
  active,
  danger,
  accent,
  disabled,
  badge,
  onClick,
}) => {
  const toneClasses = danger
    ? 'bg-rose-500/20 border-rose-500/40 text-rose-200 hover:bg-rose-500/30 active:bg-rose-500/35'
    : active
    ? 'bg-blue-600/25 border-blue-400/50 text-blue-100 hover:bg-blue-600/35'
    : accent
    ? 'bg-amber-500/20 border-amber-400/45 text-amber-100 hover:bg-amber-500/30'
    : 'bg-white/[0.06] border-white/[0.08] text-slate-100 hover:bg-white/[0.11] active:bg-white/[0.16]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`relative flex flex-col items-center justify-center gap-1.5 min-h-[72px] px-2 py-2.5 rounded-2xl border transition-all duration-150 select-none active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none ${toneClasses}`}
    >
      <div className="relative flex items-center justify-center w-6 h-6">
        {icon}
        {badge && badge > 0 ? (
          <span className="absolute -top-2 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center leading-none shadow-md">
            {badge > 99 ? '99+' : badge}
          </span>
        ) : null}
      </div>
      <span className="text-[11px] font-semibold leading-tight text-center tracking-[0.01em] line-clamp-2">
        {label}
      </span>
      {sublabel ? (
        <span className="text-[9.5px] font-medium text-slate-400 leading-none truncate max-w-full">
          {sublabel}
        </span>
      ) : null}
    </button>
  );
};

export const LiveControlSheet: React.FC<LiveControlSheetProps> = ({
  isOpen,
  onClose,
  isTeacher,
  microphoneEnabled,
  cameraEnabled,
  cameraFacingMode,
  canSwitchCamera,
  isSwitchingCamera,
  screenShareEnabled,
  hasRemoteScreenShare,
  viewingSharedScreen,
  videoQuality,
  connectionState,
  isHandRaised,
  unreadChatCount,
  pendingQuestionsCount,
  participantCount,
  captionsEnabled,
  isFullscreen,
  isRecording,
  onToggleMic,
  onToggleCamera,
  onSwitchCamera,
  onOpenAudioOutput,
  onCycleVideoQuality,
  onToggleHand,
  onOpenReactions,
  onOpenChat,
  onOpenParticipants,
  onOpenQA,
  onOpenPolls,
  onToggleScreenShare,
  onToggleViewSharedScreen,
  onOpenResources,
  onOpenMaterials,
  onToggleCaptions,
  onOpenSettings,
  onOpenConnectionInfo,
  onToggleFullscreen,
  onToggleRecording,
  onLeaveClass,
  onEndClass,
  isPaused,
  entryLocked,
  reactionsEnabled = true,
  questionsEnabled = true,
  onTogglePauseClass,
  onToggleEntryLock,
  onToggleReactionsEnabled,
  onToggleQuestionsEnabled,
}) => {
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);

  const handlePointerDown = (e: React.PointerEvent) => {
    dragStartYRef.current = e.clientY;
    isDraggingRef.current = true;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current || dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(delta);
    } else {
      // Slight rubber-band upward resistance
      setDragOffsetY(delta * 0.15);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const finalOffset = dragOffsetY;
    isDraggingRef.current = false;
    dragStartYRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (finalOffset > 70) {
      setDragOffsetY(0);
      onClose();
    } else {
      setDragOffsetY(0);
    }
  };

  const runAndClose = (fn: () => void) => {
    fn();
    onClose();
  };

  const connColor =
    connectionState === 'EXCELLENT'
      ? 'text-emerald-300'
      : connectionState === 'GOOD'
      ? 'text-sky-300'
      : connectionState === 'POOR' || connectionState === 'RECONNECTING'
      ? 'text-amber-300'
      : 'text-rose-300';

  const sheetTransform = isOpen
    ? `translate3d(0, ${Math.max(-24, dragOffsetY)}px, 0)`
    : 'translate3d(0, 105%, 0)';

  return (
    <div
      className={`fixed inset-0 z-[70] flex items-end justify-center transition-opacity duration-200 ${
        isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-hidden={!isOpen}
    >
      {/* Tap-outside backdrop */}
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onClose}
      />

      {/* Bottom Sheet Panel */}
      <div
        role="dialog"
        aria-label="Classroom controls"
        className="relative w-full max-w-2xl bg-[#0a1120]/90 backdrop-blur-2xl border-t border-x border-white/12 rounded-t-[28px] shadow-[0_-18px_60px_rgba(0,0,0,0.75)] pb-safe max-h-[82dvh] flex flex-col will-change-transform"
        style={{
          transform: sheetTransform,
          transition: isDraggingRef.current
            ? 'none'
            : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Drag Handle Area (touch-action: none prevents browser pull-to-refresh) */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ touchAction: 'none' }}
          className="flex flex-col items-center pt-2.5 pb-2 px-4 cursor-grab active:cursor-grabbing select-none shrink-0"
        >
          <div className="w-11 h-1.5 rounded-full bg-white/25 mb-2.5" />
          <div className="w-full flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white tracking-tight">Classroom Controls</h3>
              <p className="text-[11px] text-slate-400">Swipe down or tap outside to return to video</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close controls panel"
              className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-slate-200 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Horizontal Swipeable Quick Action Bar */}
        <div
          className="px-4 pb-3 flex items-center gap-2 overflow-x-auto scrollbar-none snap-x snap-mandatory shrink-0 border-b border-white/[0.07]"
          style={{ touchAction: 'pan-x' }}
        >
          <button
            type="button"
            onClick={onToggleMic}
            className={`snap-start shrink-0 h-11 px-3.5 rounded-full text-xs font-semibold flex items-center gap-2 border transition-colors ${
              microphoneEnabled
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-100'
                : 'bg-rose-500/20 border-rose-400/40 text-rose-100'
            }`}
          >
            {microphoneEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {microphoneEnabled ? 'Mic On' : 'Mic Off'}
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            className={`snap-start shrink-0 h-11 px-3.5 rounded-full text-xs font-semibold flex items-center gap-2 border transition-colors ${
              cameraEnabled
                ? 'bg-blue-500/20 border-blue-400/40 text-blue-100'
                : 'bg-rose-500/20 border-rose-400/40 text-rose-100'
            }`}
          >
            {cameraEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
            {cameraEnabled ? 'Cam On' : 'Cam Off'}
          </button>

          <button
            type="button"
            onClick={onToggleHand}
            className={`snap-start shrink-0 h-11 px-3.5 rounded-full text-xs font-semibold flex items-center gap-2 border transition-colors ${
              isHandRaised
                ? 'bg-amber-500/25 border-amber-400/50 text-amber-100'
                : 'bg-white/[0.06] border-white/10 text-slate-200'
            }`}
          >
            <Hand className="w-4 h-4" />
            {isHandRaised ? 'Lower Hand' : 'Raise Hand'}
          </button>

          <button
            type="button"
            onClick={() => runAndClose(onOpenReactions)}
            className="snap-start shrink-0 h-11 px-3.5 rounded-full text-xs font-semibold flex items-center gap-2 border bg-white/[0.06] border-white/10 text-slate-200"
          >
            <SmilePlus className="w-4 h-4" />
            React
          </button>

          <button
            type="button"
            onClick={() => runAndClose(onOpenChat)}
            className="snap-start shrink-0 h-11 px-3.5 rounded-full text-xs font-semibold flex items-center gap-2 border bg-white/[0.06] border-white/10 text-slate-200"
          >
            <MessageSquare className="w-4 h-4" />
            Chat{unreadChatCount > 0 ? ` (${unreadChatCount})` : ''}
          </button>

          {isTeacher && onToggleRecording ? (
            <button
              type="button"
              onClick={onToggleRecording}
              className={`snap-start shrink-0 h-11 px-3.5 rounded-full text-xs font-semibold flex items-center gap-2 border transition-colors ${
                isRecording
                  ? 'bg-rose-600/35 border-rose-400/60 text-rose-100'
                  : 'bg-white/[0.06] border-white/10 text-slate-200'
              }`}
            >
              {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Circle className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />}
              {isRecording ? 'Stop Rec' : 'Record'}
            </button>
          ) : null}
        </div>

        {/* Scrollable Grouped Controls Grid */}
        <div
          className="flex-1 overflow-y-auto px-4 py-4 space-y-5 overscroll-contain"
          style={{ touchAction: 'pan-y' }}
        >
          {/* Group 1: Media Controls */}
          <section>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 mb-2.5 px-1">
              Media Controls
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              <ControlTile
                icon={microphoneEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
                label={microphoneEnabled ? 'Mute Mic' : 'Unmute Mic'}
                active={microphoneEnabled}
                danger={!microphoneEnabled}
                onClick={onToggleMic}
              />
              <ControlTile
                icon={cameraEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                label={cameraEnabled ? 'Camera Off' : 'Camera On'}
                active={cameraEnabled}
                danger={!cameraEnabled}
                onClick={onToggleCamera}
              />
              <ControlTile
                icon={<SwitchCamera className={`w-5 h-5 ${isSwitchingCamera ? 'animate-spin' : ''}`} />}
                label="Switch Cam"
                sublabel={cameraFacingMode === 'environment' ? 'Rear' : 'Front'}
                disabled={isSwitchingCamera || !canSwitchCamera}
                onClick={onSwitchCamera}
              />
              <ControlTile
                icon={<Volume2 className="w-5 h-5" />}
                label="Audio Out"
                onClick={() => runAndClose(onOpenAudioOutput)}
              />
              <ControlTile
                icon={<SlidersHorizontal className="w-5 h-5" />}
                label="Quality"
                sublabel={VIDEO_QUALITY_PRESETS[videoQuality].shortLabel}
                onClick={onCycleVideoQuality}
              />
            </div>
          </section>

          {/* Group 2: Classroom Interaction */}
          <section>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 mb-2.5 px-1">
              Classroom Interaction
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              <ControlTile
                icon={<Hand className="w-5 h-5" />}
                label={isHandRaised ? 'Lower Hand' : 'Raise Hand'}
                accent={isHandRaised}
                onClick={onToggleHand}
              />
              <ControlTile
                icon={<SmilePlus className="w-5 h-5" />}
                label="Reactions"
                onClick={() => runAndClose(onOpenReactions)}
              />
              <ControlTile
                icon={<MessageSquare className="w-5 h-5" />}
                label="Chat"
                badge={unreadChatCount}
                onClick={() => runAndClose(onOpenChat)}
              />
              <ControlTile
                icon={<Users className="w-5 h-5" />}
                label="People"
                sublabel={`${participantCount}`}
                onClick={() => runAndClose(onOpenParticipants)}
              />
              <ControlTile
                icon={<HelpCircle className="w-5 h-5" />}
                label="Q&A"
                badge={isTeacher ? pendingQuestionsCount : 0}
                onClick={() => runAndClose(onOpenQA)}
              />
              <ControlTile
                icon={<BarChart2 className="w-5 h-5" />}
                label="Polls"
                onClick={() => runAndClose(onOpenPolls)}
              />
            </div>
          </section>

          {/* Group 3: Presentation & Notes (teacher-only screen share hidden from students) */}
          <section>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 mb-2.5 px-1">
              {isTeacher ? 'Teaching & Resources' : 'Notes & Resources'}
            </p>
            <div className={`grid grid-cols-2 ${isTeacher ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2`}>
              {isTeacher ? (
                <ControlTile
                  icon={screenShareEnabled ? <MonitorOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
                  label={screenShareEnabled ? 'Stop Share' : 'Share Screen'}
                  active={screenShareEnabled}
                  onClick={() => runAndClose(onToggleScreenShare)}
                />
              ) : null}
              {hasRemoteScreenShare || screenShareEnabled ? (
                <ControlTile
                  icon={<Eye className="w-5 h-5" />}
                  label={viewingSharedScreen ? 'Hide Screen' : 'View Screen'}
                  active={viewingSharedScreen}
                  sublabel="Active"
                  onClick={() => runAndClose(onToggleViewSharedScreen)}
                />
              ) : null}
              <ControlTile
                icon={<FolderDown className="w-5 h-5" />}
                label="Class Resources"
                onClick={() => runAndClose(onOpenResources)}
              />
              <ControlTile
                icon={<BookOpen className="w-5 h-5" />}
                label="Class Notes"
                onClick={() => runAndClose(onOpenMaterials)}
              />
            </div>
          </section>

          {/* Teacher-Only Live Controls */}
          {isTeacher ? (
            <section>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-amber-300/90 mb-2.5 px-1">
                Teacher Controls
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {onTogglePauseClass ? (
                  <ControlTile
                    icon={isPaused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                    label={isPaused ? 'Resume Class' : 'Pause Class'}
                    accent={Boolean(isPaused)}
                    onClick={onTogglePauseClass}
                  />
                ) : null}
                {onToggleEntryLock ? (
                  <ControlTile
                    icon={entryLocked ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
                    label={entryLocked ? 'Unlock Entry' : 'Lock Entry'}
                    danger={Boolean(entryLocked)}
                    onClick={onToggleEntryLock}
                  />
                ) : null}
                {onToggleReactionsEnabled ? (
                  <ControlTile
                    icon={<SmilePlus className="w-5 h-5" />}
                    label={reactionsEnabled ? 'Pause Reacts' : 'Enable Reacts'}
                    active={reactionsEnabled}
                    danger={!reactionsEnabled}
                    onClick={onToggleReactionsEnabled}
                  />
                ) : null}
                {onToggleQuestionsEnabled ? (
                  <ControlTile
                    icon={<HelpCircle className="w-5 h-5" />}
                    label={questionsEnabled ? 'Pause Doubts' : 'Enable Doubts'}
                    active={questionsEnabled}
                    danger={!questionsEnabled}
                    onClick={onToggleQuestionsEnabled}
                  />
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Group 4: Classroom Options */}
          <section>
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 mb-2.5 px-1">
              Classroom Options
            </p>
            <div className={`grid grid-cols-2 ${isTeacher ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-2`}>
              <ControlTile
                icon={<Captions className="w-5 h-5" />}
                label="Captions"
                active={captionsEnabled}
                sublabel={captionsEnabled ? 'On' : 'Off'}
                onClick={onToggleCaptions}
              />
              <ControlTile
                icon={<Settings className="w-5 h-5" />}
                label="Settings"
                onClick={() => runAndClose(onOpenSettings)}
              />
              <ControlTile
                icon={<Wifi className={`w-5 h-5 ${connColor}`} />}
                label="Connection"
                sublabel={connectionState}
                onClick={() => runAndClose(onOpenConnectionInfo)}
              />
              <ControlTile
                icon={isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
                label={isFullscreen ? 'Exit Full' : 'Fullscreen'}
                active={isFullscreen}
                onClick={() => runAndClose(onToggleFullscreen)}
              />
              {isTeacher && onToggleRecording ? (
                <ControlTile
                  icon={
                    isRecording ? (
                      <Square className="w-5 h-5 fill-current" />
                    ) : (
                      <Circle className="w-5 h-5 fill-rose-500 text-rose-500" />
                    )
                  }
                  label={isRecording ? 'Stop Rec' : 'Record'}
                  danger={isRecording}
                  onClick={onToggleRecording}
                />
              ) : null}
            </div>
          </section>

          {/* Group 5: Exit Controls */}
          <section className="pt-1 pb-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 mb-2.5 px-1">
              Exit Controls
            </p>
            <div className={`grid ${isTeacher ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
              <button
                type="button"
                onClick={() => runAndClose(onLeaveClass)}
                className="min-h-[52px] px-4 rounded-2xl border border-white/15 bg-white/[0.08] hover:bg-white/[0.14] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
              >
                <LogOut className="w-4 h-4 text-amber-300" />
                Leave Class
              </button>
              {isTeacher && onEndClass ? (
                <button
                  type="button"
                  onClick={() => runAndClose(onEndClass)}
                  className="min-h-[52px] px-4 rounded-2xl border border-rose-500/50 bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <PhoneOff className="w-4 h-4" />
                  End Class
                </button>
              ) : null}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
