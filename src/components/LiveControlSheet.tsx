import React, { useRef, useState } from 'react';
import {
  SwitchCamera,
  SlidersHorizontal,
  Users,
  HelpCircle,
  BarChart2,
  Monitor,
  MonitorOff,
  Eye,
  FolderDown,
  Settings,
  Wifi,
  Maximize2,
  Minimize2,
  PhoneOff,
  Circle,
  Square,
  X,
  Pause,
  Play,
  Lock,
  Unlock,
  SmilePlus,
  Video,
  VideoOff,
} from 'lucide-react';
import type { LiveConnectionState, VideoQualityPreset } from '../types';
import { VIDEO_QUALITY_PRESETS } from '../lib/webrtc';

export interface LiveControlSheetProps {
  isOpen: boolean;
  onClose: () => void;
  isTeacher: boolean;
  canControlOwnCamera?: boolean;
  cameraEnabled: boolean;
  cameraFacingMode: 'user' | 'environment';
  canSwitchCamera: boolean;
  isSwitchingCamera: boolean;
  screenShareEnabled: boolean;
  hasRemoteScreenShare: boolean;
  viewingSharedScreen: boolean;
  videoQuality: VideoQualityPreset;
  connectionState: LiveConnectionState;
  pendingQuestionsCount: number;
  participantCount: number;
  isFullscreen: boolean;
  isRecording: boolean;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onCycleVideoQuality: () => void;
  onOpenParticipants: () => void;
  onOpenQA: () => void;
  onOpenPolls: () => void;
  onToggleScreenShare: () => void;
  onToggleViewSharedScreen: () => void;
  onOpenResources: () => void;
  onOpenSettings: () => void;
  onOpenConnectionInfo: () => void;
  onToggleFullscreen: () => void;
  onToggleRecording?: () => void;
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
      className={`relative flex flex-col items-center justify-center gap-1.5 min-h-[68px] px-2 py-2.5 rounded-2xl border transition-all duration-150 select-none active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none cursor-pointer ${toneClasses}`}
    >
      <div className="relative flex items-center justify-center w-5 h-5">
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
  canControlOwnCamera = false,
  cameraEnabled,
  cameraFacingMode,
  canSwitchCamera,
  isSwitchingCamera,
  screenShareEnabled,
  hasRemoteScreenShare,
  viewingSharedScreen,
  videoQuality,
  connectionState,
  pendingQuestionsCount,
  participantCount,
  isFullscreen,
  isRecording,
  onToggleCamera,
  onSwitchCamera,
  onCycleVideoQuality,
  onOpenParticipants,
  onOpenQA,
  onOpenPolls,
  onToggleScreenShare,
  onToggleViewSharedScreen,
  onOpenResources,
  onOpenSettings,
  onOpenConnectionInfo,
  onToggleFullscreen,
  onToggleRecording,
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
    setDragOffsetY(delta > 0 ? delta : delta * 0.15);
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
    setDragOffsetY(0);
    if (finalOffset > 70) onClose();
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
      <div className="absolute inset-0 bg-black/62" onClick={onClose} />

      <div
        role="dialog"
        aria-label="More classroom options"
        className="relative w-full max-w-xl bg-[#0a1120] border-t border-x border-white/12 rounded-t-[28px] shadow-[0_-18px_50px_rgba(0,0,0,0.75)] pb-safe max-h-[82dvh] flex flex-col will-change-transform"
        style={{
          transform: sheetTransform,
          transition: isDraggingRef.current ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ touchAction: 'none' }}
          className="flex flex-col items-center pt-2.5 pb-2 px-4 cursor-grab active:cursor-grabbing select-none shrink-0 border-b border-white/[0.07]"
        >
          <div className="w-11 h-1.5 rounded-full bg-white/25 mb-2" />
          <div className="w-full flex items-center justify-between">
            <h3 className="text-sm font-bold text-white tracking-tight">More Options</h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close options panel"
              className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-slate-200 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 overscroll-contain" style={{ touchAction: 'pan-y' }}>
          {/* Primary unique options */}
          <section>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              <ControlTile
                icon={<SlidersHorizontal className="w-5 h-5" />}
                label="Quality"
                sublabel={VIDEO_QUALITY_PRESETS[videoQuality].shortLabel}
                onClick={onCycleVideoQuality}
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

              {(isTeacher || canControlOwnCamera) ? (
                <>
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
                </>
              ) : null}

              {hasRemoteScreenShare || screenShareEnabled ? (
                <ControlTile
                  icon={<Eye className="w-5 h-5" />}
                  label={viewingSharedScreen ? 'Hide Screen' : 'View Screen'}
                  active={viewingSharedScreen}
                  onClick={() => runAndClose(onToggleViewSharedScreen)}
                />
              ) : null}

              <ControlTile
                icon={<FolderDown className="w-5 h-5" />}
                label="Resources"
                onClick={() => runAndClose(onOpenResources)}
              />
              <ControlTile
                icon={<BarChart2 className="w-5 h-5" />}
                label="Polls"
                onClick={() => runAndClose(onOpenPolls)}
              />
              <ControlTile
                icon={<HelpCircle className="w-5 h-5" />}
                label="Q&A"
                badge={isTeacher ? pendingQuestionsCount : 0}
                onClick={() => runAndClose(onOpenQA)}
              />
              <ControlTile
                icon={<Users className="w-5 h-5" />}
                label="People"
                sublabel={`${participantCount}`}
                onClick={() => runAndClose(onOpenParticipants)}
              />
            </div>
          </section>

          {/* Teacher-Only Live Controls */}
          {isTeacher ? (
            <section>
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-amber-300/90 mb-2 px-1">
                Host Controls
              </p>
              <div className="grid grid-cols-3 gap-2">
                <ControlTile
                  icon={screenShareEnabled ? <MonitorOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
                  label={screenShareEnabled ? 'Stop Share' : 'Share Screen'}
                  active={screenShareEnabled}
                  onClick={() => runAndClose(onToggleScreenShare)}
                />
                {onToggleRecording ? (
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
                {onTogglePauseClass ? (
                  <ControlTile
                    icon={isPaused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                    label={isPaused ? 'Resume' : 'Pause Class'}
                    accent={Boolean(isPaused)}
                    onClick={onTogglePauseClass}
                  />
                ) : null}
                {onToggleEntryLock ? (
                  <ControlTile
                    icon={entryLocked ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
                    label={entryLocked ? 'Unlock' : 'Lock Entry'}
                    danger={Boolean(entryLocked)}
                    onClick={onToggleEntryLock}
                  />
                ) : null}
                {onToggleReactionsEnabled ? (
                  <ControlTile
                    icon={<SmilePlus className="w-5 h-5" />}
                    label={reactionsEnabled ? 'Pause Reacts' : 'Allow Reacts'}
                    active={reactionsEnabled}
                    danger={!reactionsEnabled}
                    onClick={onToggleReactionsEnabled}
                  />
                ) : null}
                {onToggleQuestionsEnabled ? (
                  <ControlTile
                    icon={<HelpCircle className="w-5 h-5" />}
                    label={questionsEnabled ? 'Pause Doubts' : 'Allow Doubts'}
                    active={questionsEnabled}
                    danger={!questionsEnabled}
                    onClick={onToggleQuestionsEnabled}
                  />
                ) : null}
              </div>

              {onEndClass ? (
                <button
                  type="button"
                  onClick={() => runAndClose(onEndClass)}
                  className="mt-3 w-full min-h-[46px] px-4 rounded-2xl border border-rose-500/50 bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  End Class for Everyone
                </button>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
