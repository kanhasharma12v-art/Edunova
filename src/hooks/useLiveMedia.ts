import { useState, useEffect, useRef, useCallback } from 'react';
import {
  DEFAULT_ICE_SERVERS,
  VIDEO_QUALITY_PRESETS,
  WebRTCRoomSignaling,
  acquireAudioTrack,
  acquireVideoTrack,
  checkMediaDevices,
  createAudioMeter,
  formatMediaError,
  getLocalDisplayMedia,
  getLocalUserMedia,
  type IncomingSignal,
  type LiveSignalType,
  type MediaDeviceCheckResult,
  type SignalingPeerInfo,
} from '../lib/webrtc';
import {
  ConnectionQuality,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  VideoQuality,
  type LocalVideoTrack,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import type { LiveConnectionState, LiveConnectionStats, VideoQualityPreset } from '../types';

export interface RemotePeerStream {
  userId: string;
  userName: string;
  role: string;
  stream: MediaStream | null;
  isMuted: boolean;
  hasVideo: boolean;
  isScreenSharing: boolean;
  connectionState?: RTCPeerConnectionState;
}

export interface UseLiveMediaOptions {
  isOpen: boolean;
  roomId: string;
  userId: string;
  userName: string;
  role: 'teacher' | 'student';
  initialAudioEnabled: boolean;
  initialVideoEnabled: boolean;
  sessionToken?: string | null;
  useRoomAudioRenderer?: boolean;
  onSignalEvent?: (signal: IncomingSignal) => void;
  onMediaStateChange?: (state: {
    isMuted: boolean;
    hasVideo: boolean;
    isScreenSharing: boolean;
    facingMode: 'user' | 'environment';
    connectionState: LiveConnectionState;
  }) => void;
}

export interface UseLiveMediaReturn {
  microphoneEnabled: boolean;
  cameraEnabled: boolean;
  cameraFacingMode: 'user' | 'environment';
  mirrorLocalVideo: boolean;
  screenShareEnabled: boolean;
  audioOutputDevice: string;
  selectedAudioInputId: string;
  selectedVideoInputId: string;
  videoQuality: VideoQualityPreset;
  connectionState: LiveConnectionState;
  connectionStats: LiveConnectionStats;
  transportMode: 'livekit' | 'webrtc_p2p';
  livekitRoom: Room | null;
  builtInTurn: boolean;
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  remotePeers: RemotePeerStream[];
  activeSpeakerId: string | null;
  localAudioLevel: number;
  devices: MediaDeviceCheckResult;
  mediaError: string | null;
  isInitializing: boolean;
  isSwitchingCamera: boolean;
  captionsEnabled: boolean;
  captionsText: string;
  captionsSupported: boolean;
  canSwitchCamera: boolean;
  toggleMicrophone: () => Promise<void>;
  forceMute: () => void;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
  setVideoQualityPreset: (preset: VideoQualityPreset) => Promise<void>;
  setAudioOutput: (deviceId: string) => void;
  setAudioInput: (deviceId: string) => Promise<void>;
  setVideoInput: (deviceId: string) => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  toggleCaptions: () => void;
  toggleMirrorLocalVideo: () => void;
  sendSignal: (
    type: LiveSignalType,
    payload: any,
    targetUserId?: string,
    opts?: { unreliable?: boolean; livekitOnly?: boolean }
  ) => Promise<{ ok: boolean; status?: number; error?: string }>;
  clearMediaError: () => void;
  retryMedia: () => Promise<void>;
  unlockAudio: () => Promise<void>;
  setRemoteAudioOutput: (muted: boolean, volume: number) => void;
  audioPlaybackBlocked: boolean;
  hasRemoteAudioTrack: boolean;
  teacherAudioLive: boolean;
  canPublishAudio: boolean;
  cleanupAll: () => void;
}

const DEFAULT_DEVICES: MediaDeviceCheckResult = {
  hasCamera: false,
  hasMicrophone: false,
  videoInputs: [],
  audioInputs: [],
  audioOutputs: [],
  supportsAudioOutputSelection: false,
};

const DEFAULT_STATS: LiveConnectionStats = {
  state: 'GOOD',
  rttMs: null,
  packetLossPct: null,
  bitrateKbps: null,
  resolution: null,
  activePeers: 0,
  engine: 'WebRTC P2P Mesh',
};

function isLiveTrack(track: MediaStreamTrack | null | undefined): track is MediaStreamTrack {
  return Boolean(track && track.readyState === 'live');
}

function getSpeechRecognitionCtor(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

function isLikelyMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function useLiveMedia(options: UseLiveMediaOptions): UseLiveMediaReturn {
  const {
    isOpen,
    roomId,
    userId,
    userName,
    role,
    initialAudioEnabled,
    initialVideoEnabled,
    sessionToken,
    useRoomAudioRenderer = false,
    onSignalEvent,
    onMediaStateChange,
  } = options;

  // Callback refs to keep effects stable
  const onSignalEventRef = useRef(onSignalEvent);
  const onMediaStateChangeRef = useRef(onMediaStateChange);
  const sessionTokenRef = useRef(sessionToken || '');
  const roleRef = useRef(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);
  useEffect(() => {
    sessionTokenRef.current = sessionToken || '';
  }, [sessionToken]);
  useEffect(() => {
    onSignalEventRef.current = onSignalEvent;
  }, [onSignalEvent]);
  useEffect(() => {
    onMediaStateChangeRef.current = onMediaStateChange;
  }, [onMediaStateChange]);

  // UI state
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user');
  const [mirrorLocalVideo, setMirrorLocalVideo] = useState(true);
  const [screenShareEnabled, setScreenShareEnabled] = useState(false);
  const [audioOutputDevice, setAudioOutputDevice] = useState<string>('default');
  const [selectedAudioInputId, setSelectedAudioInputId] = useState<string>('');
  const [selectedVideoInputId, setSelectedVideoInputId] = useState<string>('');
  const [videoQuality, setVideoQuality] = useState<VideoQualityPreset>(() => {
    try {
      const saved = localStorage.getItem('edunova_player_quality_v1');
      if (saved === '720p' || saved === '480p' || saved === '360p' || saved === 'auto' || saved === 'audio-board') {
        return saved as VideoQualityPreset;
      }
    } catch {}
    return 'auto';
  });
  const [connectionState, setConnectionState] = useState<LiveConnectionState>('GOOD');
  const [connectionStats, setConnectionStats] = useState<LiveConnectionStats>(DEFAULT_STATS);
  const [transportMode, setTransportMode] = useState<'livekit' | 'webrtc_p2p'>('webrtc_p2p');
  const [livekitRoom, setLivekitRoom] = useState<Room | null>(null);
  const [builtInTurn, setBuiltInTurn] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerStream[]>([]);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [localAudioLevel, setLocalAudioLevel] = useState<number>(0);
  const [devices, setDevices] = useState<MediaDeviceCheckResult>(DEFAULT_DEVICES);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(false);
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [hasRemoteAudioTrack, setHasRemoteAudioTrack] = useState(false);
  const [teacherAudioLive, setTeacherAudioLive] = useState(false);
  const [canPublishAudio, setCanPublishAudio] = useState(role !== 'student');
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionsText, setCaptionsText] = useState('');
  const captionsSupported = Boolean(getSpeechRecognitionCtor());

  // Core mutable refs (never suffer from stale closures)
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const meterTrackKeyRef = useRef<string>('');
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remotePeersMapRef = useRef<Map<string, RemotePeerStream>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceRestartTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const iceRestartAttemptsRef = useRef<Map<string, number>>(new Map());
  const prevStatsRef = useRef<Map<string, { bytesReceived: number; packetsReceived: number; packetsLost: number; timestamp: number }>>(new Map());
  const qualityWindowRef = useRef<Array<{ rttMs: number | null; lossPct: number | null; jitterMs: number | null }>>([]);
  const degradedStreakRef = useRef<number>(0);
  const audioMeterRef = useRef<{ stop: () => void } | null>(null);
  const signalingRef = useRef<WebRTCRoomSignaling | null>(null);
  const speechRecRef = useRef<any>(null);
  const statsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const adaptiveAppliedRef = useRef<'high' | 'low'>('high');
  const activeSignalStatusRef = useRef<'connected' | 'reconnecting' | 'disconnected'>('connected');
  const livekitRoomRef = useRef<Room | null>(null);
  const lkAudioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const lkAudioCleanupsRef = useRef<Map<string, () => void>>(new Map());
  const lkAudioContainerRef = useRef<HTMLDivElement | null>(null);
  const remoteAudioMutedRef = useRef<boolean>(false);
  const remoteAudioVolumeRef = useRef<number>(1);
  const audioOutputDeviceRef = useRef<string>('default');
  const transportModeRef = useRef<'livekit' | 'webrtc_p2p'>('webrtc_p2p');
  const sessionRunIdRef = useRef<number>(0);
  const canPublishAudioRef = useRef<boolean>(role !== 'student');
  const mountedRef = useRef(true);

  // Mirror state in refs for async methods
  const micEnabledRef = useRef(false);
  const camEnabledRef = useRef(false);
  const screenEnabledRef = useRef(false);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const qualityRef = useRef<VideoQualityPreset>('auto');
  const selectedAudioIdRef = useRef<string>('');
  const selectedVideoIdRef = useRef<string>('');
  const connStateRef = useRef<LiveConnectionState>('GOOD');
  const captionsEnabledRef = useRef(false);

  // Mutex locks against concurrent hardware toggles
  const micLockRef = useRef(false);
  const camLockRef = useRef(false);
  const switchLockRef = useRef(false);
  const screenLockRef = useRef(false);

  const emitMediaState = useCallback(() => {
    const state = {
      isMuted: !micEnabledRef.current,
      hasVideo: camEnabledRef.current,
      isScreenSharing: screenEnabledRef.current,
      facingMode: facingModeRef.current,
      connectionState: connStateRef.current,
    };
    onMediaStateChangeRef.current?.(state);
    // LiveKit SFU natively broadcasts TrackMuted/TrackUnmuted/Subscribed to all viewers O(1);
    // avoid spamming HTTP /api/live/signal/send on every mute toggle when on LiveKit.
    if (transportModeRef.current !== 'livekit') {
      signalingRef.current?.sendSignal('stream_state', {
        isMuted: state.isMuted,
        hasVideo: state.hasVideo,
        isScreenSharing: state.isScreenSharing,
        facingMode: state.facingMode,
      });
    }
  }, []);

  const syncRemotePeersState = useCallback(() => {
    if (!mountedRef.current) return;
    setRemotePeers(Array.from(remotePeersMapRef.current.values()));
  }, []);

  const ensureLkAudioContainer = useCallback(() => {
    if (typeof document === 'undefined') return null;
    if (lkAudioContainerRef.current && document.body.contains(lkAudioContainerRef.current)) {
      return lkAudioContainerRef.current;
    }
    const div = document.createElement('div');
    div.setAttribute('data-edunova-lk-audio', 'true');
    // Off-screen but NOT display:none so mobile Safari / Chrome / iframes never throttle audio
    div.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
    div.setAttribute('aria-hidden', 'true');
    document.body.appendChild(div);
    lkAudioContainerRef.current = div;
    return div;
  }, []);

  const detachLkAudioTrack = useCallback((trackSid: string, track?: RemoteTrack) => {
    const cleanup = lkAudioCleanupsRef.current.get(trackSid);
    if (cleanup) {
      try {
        cleanup();
      } catch {
        // ignore
      }
      lkAudioCleanupsRef.current.delete(trackSid);
    }
    const existing = lkAudioElementsRef.current.get(trackSid);
    if (existing) {
      try {
        track?.detach(existing);
      } catch {
        // ignore
      }
      try {
        existing.pause();
        existing.srcObject = null;
        existing.remove();
      } catch {
        // ignore
      }
      lkAudioElementsRef.current.delete(trackSid);
    }
  }, []);

  const clearAllLkAudioElements = useCallback(() => {
    lkAudioCleanupsRef.current.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
    lkAudioCleanupsRef.current.clear();
    lkAudioElementsRef.current.forEach((el) => {
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch {
        // ignore
      }
    });
    lkAudioElementsRef.current.clear();
    if (lkAudioContainerRef.current) {
      try {
        lkAudioContainerRef.current.remove();
      } catch {
        // ignore
      }
      lkAudioContainerRef.current = null;
    }
  }, []);

  const attachLkAudioTrack = useCallback(
    (track: RemoteTrack, trackSid: string, roomOverride?: Room | null) => {
      if (track.kind !== Track.Kind.Audio) return;
      const container = ensureLkAudioContainer();
      if (!container) return;
      const mst = track.mediaStreamTrack;
      let el = lkAudioElementsRef.current.get(trackSid);
      const isNewEl = !el;
      if (!el) {
        el = document.createElement('audio');
        el.autoplay = true;
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
        el.setAttribute('data-lk-track-sid', trackSid);
        container.appendChild(el);
        lkAudioElementsRef.current.set(trackSid, el);
      }

      const currentStream = el.srcObject as MediaStream | null;
      const currentAudioTrack = currentStream?.getAudioTracks?.()?.[0] || null;
      const needsReattach =
        isNewEl ||
        !currentAudioTrack ||
        currentAudioTrack.readyState === 'ended' ||
        (mst && currentAudioTrack.id !== mst.id);

      if (needsReattach) {
        try {
          track.attach(el);
        } catch {
          // ignore and bind MediaStream directly below
        }
        if (mst && (!el.srcObject || (el.srcObject as MediaStream).getAudioTracks().length === 0)) {
          el.srcObject = new MediaStream([mst]);
        }
      }

      const sinkId = audioOutputDeviceRef.current;
      if (sinkId && sinkId !== 'default' && typeof (el as any).setSinkId === 'function') {
        void (el as any).setSinkId(sinkId).catch(() => {});
      }

      el.muted = remoteAudioMutedRef.current;
      el.volume = Math.max(0, Math.min(1, remoteAudioVolumeRef.current));

      const tryPlay = () => {
        if (!el || el.muted || !el.srcObject) return;
        const lk = roomOverride || livekitRoomRef.current;
        el.play()
          .then(() => {
            if (mountedRef.current) {
              setAudioPlaybackBlocked(Boolean(lk && lk.canPlaybackAudio === false));
            }
          })
          .catch((err: any) => {
            console.warn('[LiveKit][AudioPlayBlocked]', {
              trackSid,
              name: err?.name,
              message: err?.message,
              canPlaybackAudio: lk?.canPlaybackAudio,
            });
            if (mountedRef.current && err?.name === 'NotAllowedError') {
              setAudioPlaybackBlocked(true);
            }
          });
      };

      const prevCleanup = lkAudioCleanupsRef.current.get(trackSid);
      if (needsReattach && prevCleanup) {
        try {
          prevCleanup();
        } catch {
          // ignore
        }
        lkAudioCleanupsRef.current.delete(trackSid);
      }

      if (!lkAudioCleanupsRef.current.has(trackSid) && mst) {
        const onUnmute = () => tryPlay();
        mst.addEventListener('unmute', onUnmute);
        el.addEventListener('canplay', onUnmute);
        lkAudioCleanupsRef.current.set(trackSid, () => {
          mst.removeEventListener('unmute', onUnmute);
          el?.removeEventListener('canplay', onUnmute);
        });
      }

      tryPlay();
    },
    [ensureLkAudioContainer]
  );

  const syncLiveKitParticipants = useCallback(
    (room: Room) => {
      if (!mountedRef.current) return;
      const nextPeers: RemotePeerStream[] = [];
      const activeAudioTrackSids = new Set<string>();
      let foundAnyAudioTrack = false;
      let foundLiveTeacherAudio = false;

      room.remoteParticipants.forEach((p: RemoteParticipant) => {
        let metaRole = 'student';
        try {
          const parsed = JSON.parse(p.metadata || '{}');
          if (parsed?.role === 'teacher' || parsed?.role === 'admin') metaRole = 'teacher';
        } catch {
          // ignore invalid metadata
        }
        const tracks: MediaStreamTrack[] = [];
        let isMuted = true;
        let hasCameraVideo = false;
        let isScreenSharing = false;

        const micPub = p.getTrackPublication(Track.Source.Microphone);
        isMuted = micPub ? Boolean(micPub.isMuted) : true;

        // Attach EVERY subscribed remote audio track regardless of source or metadata timing
        p.audioTrackPublications.forEach((pub) => {
          if (pub.track && pub.track.kind === Track.Kind.Audio) {
            const aTrack = pub.track.mediaStreamTrack;
            if (aTrack && aTrack.readyState !== 'ended') {
              tracks.push(aTrack);
              activeAudioTrackSids.add(pub.trackSid);
              foundAnyAudioTrack = true;
              if (!useRoomAudioRenderer) {
                attachLkAudioTrack(pub.track as RemoteTrack, pub.trackSid, room);
              }
              if (!pub.isMuted && (metaRole === 'teacher' || room.remoteParticipants.size === 1)) {
                foundLiveTeacherAudio = true;
              }
            }
          }
        });

        const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
        const camPub = p.getTrackPublication(Track.Source.Camera);

        if (screenPub?.track?.mediaStreamTrack && !screenPub.isMuted) {
          tracks.push(screenPub.track.mediaStreamTrack);
          isScreenSharing = true;
          hasCameraVideo = true;
        } else if (camPub?.track?.mediaStreamTrack && !camPub.isMuted) {
          tracks.push(camPub.track.mediaStreamTrack);
          hasCameraVideo = true;
        }

        const existingPeer = remotePeersMapRef.current.get(p.identity);
        const prevTrackIds = existingPeer?.stream
          ? existingPeer.stream.getTracks().map((t) => t.id).sort().join(',')
          : '';
        const nextTrackIds = tracks.map((t) => t.id).sort().join(',');
        const stream =
          tracks.length === 0
            ? null
            : existingPeer?.stream && prevTrackIds === nextTrackIds
            ? existingPeer.stream
            : new MediaStream(tracks);
        const peerObj: RemotePeerStream = {
          userId: p.identity,
          userName: p.name || p.identity,
          role: metaRole,
          stream,
          isMuted,
          hasVideo: hasCameraVideo,
          isScreenSharing,
          connectionState: 'connected',
        };
        nextPeers.push(peerObj);
        remotePeersMapRef.current.set(p.identity, peerObj);
      });

      // Prune detached audio elements whose tracks are gone
      Array.from(lkAudioElementsRef.current.keys()).forEach((sid) => {
        if (!activeAudioTrackSids.has(sid)) detachLkAudioTrack(sid);
      });

      // Prune participants that left LiveKit
      const activeIds = new Set(nextPeers.map((p) => p.userId));
      Array.from(remotePeersMapRef.current.keys()).forEach((id) => {
        if (!activeIds.has(id)) remotePeersMapRef.current.delete(id);
      });
      setHasRemoteAudioTrack(foundAnyAudioTrack);
      setTeacherAudioLive(foundLiveTeacherAudio);
      if (roleRef.current === 'student' && foundAnyAudioTrack && room.canPlaybackAudio === false) {
        setAudioPlaybackBlocked(true);
      }
      setRemotePeers(nextPeers);
    },
    [attachLkAudioTrack, detachLkAudioTrack, useRoomAudioRenderer]
  );

  const rebuildLocalStreamState = useCallback(() => {
    const tracks: MediaStreamTrack[] = [];
    if (isLiveTrack(audioTrackRef.current)) tracks.push(audioTrackRef.current);
    if (isLiveTrack(cameraTrackRef.current)) tracks.push(cameraTrackRef.current);
    const prevStream = localStreamRef.current;
    const prevIds = prevStream ? prevStream.getTracks().map((t) => t.id).sort().join(',') : '';
    const nextIds = tracks.map((t) => t.id).sort().join(',');
    if (prevStream && prevIds === nextIds) {
      return prevStream;
    }
    const stream = new MediaStream(tracks);
    localStreamRef.current = stream;
    if (mountedRef.current) {
      setLocalStream(stream);
    }
    return stream;
  }, []);

  const restartAudioMeter = useCallback(() => {
    const track = audioTrackRef.current;
    const shouldRun = Boolean(isLiveTrack(track) && track.enabled && micEnabledRef.current);
    const nextKey = shouldRun && track ? `${track.id}:on` : 'off';
    if (meterTrackKeyRef.current === nextKey && (nextKey === 'off' || audioMeterRef.current)) {
      return;
    }
    meterTrackKeyRef.current = nextKey;

    if (audioMeterRef.current) {
      audioMeterRef.current.stop();
      audioMeterRef.current = null;
    }
    if (!shouldRun || !track) {
      if (mountedRef.current) setLocalAudioLevel(0);
      setActiveSpeakerId((prev) => (prev === userId ? null : prev));
      return;
    }
    const meterStream = new MediaStream([track]);
    audioMeterRef.current = createAudioMeter(meterStream, (vol) => {
      if (!mountedRef.current) return;
      setLocalAudioLevel(vol);
      if (vol > 12) {
        setActiveSpeakerId(userId);
      } else {
        setActiveSpeakerId((prev) => (prev === userId ? null : prev));
      }
    });
  }, [userId]);

  const syncLiveKitLocalTracks = useCallback(
    (room: Room) => {
      const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const screenPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);

      const nextAudioTrack = micPub?.track?.mediaStreamTrack || null;
      const nextCamTrack = camPub?.track?.mediaStreamTrack || null;
      audioTrackRef.current = nextAudioTrack;
      cameraTrackRef.current = nextCamTrack;

      if (nextAudioTrack) {
        const audioSettings = nextAudioTrack.getSettings?.();
        if (audioSettings?.deviceId && !selectedAudioIdRef.current) {
          selectedAudioIdRef.current = audioSettings.deviceId;
          if (mountedRef.current) setSelectedAudioInputId(audioSettings.deviceId);
        }
        nextAudioTrack.onended = () => {
          if (!mountedRef.current || livekitRoomRef.current !== room) return;
          micEnabledRef.current = false;
          setMicrophoneEnabled(false);
          restartAudioMeter();
          emitMediaState();
        };
      }

      const micOn = Boolean(micPub && !micPub.isMuted && isLiveTrack(nextAudioTrack));
      const camOn = Boolean(camPub && !camPub.isMuted && isLiveTrack(nextCamTrack));
      const screenOn = Boolean(screenPub && !screenPub.isMuted && screenPub.track?.mediaStreamTrack);

      micEnabledRef.current = micOn;
      camEnabledRef.current = camOn;
      screenEnabledRef.current = screenOn;

      if (screenOn && screenPub?.track?.mediaStreamTrack) {
        const prevS = screenStreamRef.current;
        const prevSid = prevS?.getVideoTracks()?.[0]?.id || '';
        const nextSid = screenPub.track.mediaStreamTrack.id;
        if (prevSid !== nextSid) {
          const sStream = new MediaStream([screenPub.track.mediaStreamTrack]);
          screenStreamRef.current = sStream;
          if (mountedRef.current) setScreenStream(sStream);
        }
      } else if (screenStreamRef.current) {
        screenStreamRef.current = null;
        if (mountedRef.current) setScreenStream(null);
      }

      if (mountedRef.current) {
        setMicrophoneEnabled(micOn);
        setCameraEnabled(camOn);
        setScreenShareEnabled(screenOn);
      }
      rebuildLocalStreamState();
      restartAudioMeter();
      emitMediaState();
    },
    [emitMediaState, rebuildLocalStreamState, restartAudioMeter]
  );

  // Guaranteed multi-fallback LiveKit microphone capture & publish helper
  const enableLiveKitMicrophone = useCallback(
    async (room: Room, preferredDeviceId?: string): Promise<boolean> => {
      const publishOpts = {
        audioPreset: { maxBitrate: 64_000 },
        dtx: false,
        red: true,
      };
      const baseCaptureOpts = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: { ideal: 1 },
      };

      const attempts: Array<() => Promise<any>> = [];
      if (preferredDeviceId) {
        attempts.push(() =>
          room.localParticipant.setMicrophoneEnabled(
            true,
            { ...baseCaptureOpts, deviceId: preferredDeviceId },
            publishOpts
          )
        );
      }
      attempts.push(() =>
        room.localParticipant.setMicrophoneEnabled(true, baseCaptureOpts, publishOpts)
      );
      attempts.push(() => room.localParticipant.setMicrophoneEnabled(true));

      let lastErr: any = null;
      for (const run of attempts) {
        try {
          await run();
          let pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
          if (pub && pub.isMuted && typeof pub.unmute === 'function') {
            await pub.unmute().catch(() => {});
          }
          pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
          const track = pub?.track?.mediaStreamTrack;
          if (isLiveTrack(track)) {
            track.enabled = true;
            console.log('[LiveKit][MicPublished]', {
              trackSid: pub?.trackSid,
              isMuted: pub?.isMuted,
              readyState: track.readyState,
              label: track.label,
              settings: track.getSettings?.(),
            });
            syncLiveKitLocalTracks(room);
            return true;
          }
        } catch (err: any) {
          console.error('[LiveKit][MediaDevicesError][setMicrophoneEnabled]', {
            name: err?.name,
            message: err?.message,
          });
          lastErr = err;
        }
      }
      if (lastErr) throw lastErr;
      throw new Error('Microphone track could not be published. Check permissions and retry.');
    },
    [syncLiveKitLocalTracks]
  );

  const refreshDevices = useCallback(async () => {
    const result = await checkMediaDevices();
    if (mountedRef.current) {
      setDevices(result);
    }
    return result;
  }, []);

  // Replace or add a track across all active RTCPeerConnections
  const replaceTrackOnPeers = useCallback(
    async (kind: 'audio' | 'video', track: MediaStreamTrack | null) => {
      const stream = localStreamRef.current || new MediaStream();
      const entries = Array.from(peerConnectionsRef.current.entries());
      await Promise.all(
        entries.map(async ([peerId, pc]) => {
          if (pc.connectionState === 'closed') return;
          try {
            const sender = pc.getSenders().find((s) => s.track?.kind === kind);
            if (sender) {
              await sender.replaceTrack(track);
            } else if (track) {
              // No existing sender of this kind yet: find matching transceiver or addTrack
              const transceiver = pc.getTransceivers().find(
                (t) => t.receiver.track?.kind === kind && t.sender.track === null
              );
              if (transceiver) {
                await transceiver.sender.replaceTrack(track);
                if (transceiver.direction === 'recvonly') {
                  transceiver.direction = 'sendrecv';
                }
              } else {
                pc.addTrack(track, stream);
              }
              // Trigger renegotiation if stable and we can offer
              if (pc.signalingState === 'stable' && signalingRef.current) {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                await signalingRef.current.sendSignal('offer', offer, peerId);
              }
            }
          } catch (err) {
            console.warn(`replaceTrack(${kind}) notice for peer ${peerId}:`, err);
          }
        })
      );
    },
    []
  );

  // Close and remove a single peer connection
  const closePeerConnection = useCallback(
    (peerId: string) => {
      const pc = peerConnectionsRef.current.get(peerId);
      if (pc) {
        try {
          pc.onicecandidate = null;
          pc.ontrack = null;
          pc.onconnectionstatechange = null;
          pc.close();
        } catch {
          // ignore
        }
        peerConnectionsRef.current.delete(peerId);
      }
      const restartTimer = iceRestartTimersRef.current.get(peerId);
      if (restartTimer) {
        clearTimeout(restartTimer);
        iceRestartTimersRef.current.delete(peerId);
      }
      iceRestartAttemptsRef.current.delete(peerId);
      pendingCandidatesRef.current.delete(peerId);
      prevStatsRef.current.delete(peerId);
      remotePeersMapRef.current.delete(peerId);
      syncRemotePeersState();
    },
    [syncRemotePeersState]
  );

  // Create or fetch RTCPeerConnection for a given remote peer
  const ensurePeerConnection = useCallback(
    (peerId: string, peerMeta?: { userName?: string; role?: string }) => {
      let pc = peerConnectionsRef.current.get(peerId);
      if (pc && pc.connectionState !== 'closed') return pc;

      pc = new RTCPeerConnection({
        iceServers: DEFAULT_ICE_SERVERS,
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
      peerConnectionsRef.current.set(peerId, pc);

      // Ensure remote peer record exists
      const existing = remotePeersMapRef.current.get(peerId);
      remotePeersMapRef.current.set(peerId, {
        userId: peerId,
        userName: peerMeta?.userName || existing?.userName || 'Participant',
        role: peerMeta?.role || existing?.role || 'student',
        stream: existing?.stream || null,
        isMuted: existing?.isMuted ?? true,
        hasVideo: existing?.hasVideo ?? false,
        isScreenSharing: existing?.isScreenSharing ?? false,
      });

      // Attach current local tracks (screen track takes precedence over camera track)
      const attachStream = new MediaStream();
      const activeAudio = isLiveTrack(audioTrackRef.current) ? audioTrackRef.current : null;
      const activeScreenVideo =
        screenEnabledRef.current && screenStreamRef.current
          ? screenStreamRef.current.getVideoTracks().find(isLiveTrack) || null
          : null;
      const activeVideo = activeScreenVideo || (isLiveTrack(cameraTrackRef.current) ? cameraTrackRef.current : null);

      if (activeAudio) {
        attachStream.addTrack(activeAudio);
        pc.addTrack(activeAudio, attachStream);
      }
      if (activeVideo) {
        try {
          activeVideo.contentHint = activeScreenVideo ? 'detail' : 'motion';
        } catch {}
        attachStream.addTrack(activeVideo);
        let videoSender: RTCRtpSender | null = null;
        try {
          if (typeof pc.addTransceiver === 'function' && !activeScreenVideo) {
            // True 3-layer WebRTC simulcast ABR for smooth adaptation on slow student networks
            const transceiver = pc.addTransceiver(activeVideo, {
              direction: 'sendrecv',
              streams: [attachStream],
              sendEncodings: [
                { rid: 'low', maxBitrate: 150_000, scaleResolutionDownBy: 4, maxFramerate: 15 },
                { rid: 'mid', maxBitrate: 500_000, scaleResolutionDownBy: 2, maxFramerate: 24 },
                { rid: 'high', maxBitrate: 1_500_000, scaleResolutionDownBy: 1, maxFramerate: 30 },
              ],
            });
            videoSender = transceiver.sender;
          } else {
            videoSender = pc.addTrack(activeVideo, attachStream);
          }
        } catch {
          videoSender = pc.addTrack(activeVideo, attachStream);
        }
        if (videoSender) {
          try {
            const params = videoSender.getParameters();
            if (params) {
              (params as any).degradationPreference = activeScreenVideo
                ? 'maintain-resolution'
                : 'maintain-framerate';
              void videoSender.setParameters(params).catch(() => {});
            }
          } catch {}
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && signalingRef.current) {
          signalingRef.current.sendSignal('candidate', event.candidate.toJSON(), peerId);
        }
      };

      pc.ontrack = (event) => {
        // Low-latency jitter buffer & playout delay tuning for razor-tight A/V lip sync
        try {
          const receiver = event.receiver as any;
          if (receiver) {
            const isAudio = event.track.kind === 'audio';
            if ('playoutDelayHint' in receiver) {
              receiver.playoutDelayHint = isAudio ? 0.04 : 0.08;
            }
            if ('jitterBufferTarget' in receiver) {
              receiver.jitterBufferTarget = isAudio ? 40 : 80;
            }
          }
        } catch {}
        const current = remotePeersMapRef.current.get(peerId) || {
          userId: peerId,
          userName: peerMeta?.userName || 'Participant',
          role: peerMeta?.role || 'student',
          stream: null,
          isMuted: false,
          hasVideo: false,
          isScreenSharing: false,
        };
        let remoteStream = event.streams?.[0] || current.stream;
        if (!remoteStream) {
          remoteStream = new MediaStream([event.track]);
        } else if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
          remoteStream.addTrack(event.track);
        }
        remotePeersMapRef.current.set(peerId, {
          ...current,
          stream: remoteStream,
          hasVideo:
            current.hasVideo ||
            (event.track.kind === 'video' && event.track.readyState === 'live'),
        });
        syncRemotePeersState();
      };

      pc.onconnectionstatechange = () => {
        if (!pc) return;
        const st = pc.connectionState;
        const existingPeer = remotePeersMapRef.current.get(peerId);
        if (existingPeer) {
          remotePeersMapRef.current.set(peerId, {
            ...existingPeer,
            connectionState: st,
          });
          syncRemotePeersState();
        }
        if (st === 'connected') {
          const t = iceRestartTimersRef.current.get(peerId);
          if (t) {
            clearTimeout(t);
            iceRestartTimersRef.current.delete(peerId);
          }
          iceRestartAttemptsRef.current.delete(peerId);
          return;
        }
        if (st === 'failed' || st === 'disconnected') {
          if (st === 'failed' && activeSignalStatusRef.current === 'connected') {
            connStateRef.current = 'RECONNECTING';
            if (mountedRef.current) setConnectionState('RECONNECTING');
          }
          // Automatic ICE restart (max 3 attempts per peer with backoff)
          const attempts = iceRestartAttemptsRef.current.get(peerId) || 0;
          if (attempts < 3 && !iceRestartTimersRef.current.has(peerId)) {
            const delayMs = st === 'failed' ? 600 + attempts * 800 : 2500;
            const timer = setTimeout(async () => {
              iceRestartTimersRef.current.delete(peerId);
              const livePc = peerConnectionsRef.current.get(peerId);
              if (!livePc || livePc.connectionState === 'closed' || livePc.connectionState === 'connected') return;
              iceRestartAttemptsRef.current.set(peerId, attempts + 1);
              try {
                if (typeof livePc.restartIce === 'function') {
                  livePc.restartIce();
                }
                if (userId < peerId && livePc.signalingState === 'stable') {
                  const offer = await livePc.createOffer({ iceRestart: true });
                  await livePc.setLocalDescription(offer);
                  await signalingRef.current?.sendSignal('offer', offer, peerId);
                }
              } catch {
                // ignore transient restart errors
              }
            }, delayMs);
            iceRestartTimersRef.current.set(peerId, timer);
          }
        }
      };

      syncRemotePeersState();
      return pc;
    },
    [syncRemotePeersState]
  );

  const flushPendingCandidates = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.get(peerId);
    if (!queued || queued.length === 0) return;
    pendingCandidatesRef.current.delete(peerId);
    for (const c of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // ignore stale candidates
      }
    }
  }, []);

  const initiateOffer = useCallback(
    async (peerId: string, peerMeta?: { userName?: string; role?: string }) => {
      const pc = ensurePeerConnection(peerId, peerMeta);
      if (pc.signalingState !== 'stable') return;
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await pc.setLocalDescription(offer);
        await signalingRef.current?.sendSignal('offer', offer, peerId);
      } catch (err) {
        console.warn(`Failed to create offer for ${peerId}:`, err);
      }
    },
    [ensurePeerConnection]
  );

  // Stop speech recognition captions safely
  const stopCaptions = useCallback(() => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    captionsEnabledRef.current = false;
    if (mountedRef.current) {
      setCaptionsEnabled(false);
    }
  }, []);

  const cleanupAll = useCallback(() => {
    stopCaptions();

    if (statsIntervalRef.current) {
      clearInterval(statsIntervalRef.current);
      statsIntervalRef.current = null;
    }

    if (audioMeterRef.current) {
      audioMeterRef.current.stop();
      audioMeterRef.current = null;
    }

    if (signalingRef.current) {
      signalingRef.current.stop();
      signalingRef.current = null;
    }

    if (livekitRoomRef.current) {
      const lk = livekitRoomRef.current;
      livekitRoomRef.current = null;
      if (mountedRef.current) setLivekitRoom(null);
      try {
        lk.removeAllListeners();
        void lk.disconnect();
      } catch {
        // ignore
      }
    }
    clearAllLkAudioElements();
    transportModeRef.current = 'webrtc_p2p';

    peerConnectionsRef.current.forEach((pc) => {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        // ignore
      }
    });
    peerConnectionsRef.current.clear();
    iceRestartTimersRef.current.forEach((t) => clearTimeout(t));
    iceRestartTimersRef.current.clear();
    iceRestartAttemptsRef.current.clear();
    pendingCandidatesRef.current.clear();
    prevStatsRef.current.clear();
    remotePeersMapRef.current.clear();

    if (audioTrackRef.current) {
      try {
        audioTrackRef.current.stop();
      } catch {
        // ignore
      }
      audioTrackRef.current = null;
    }
    if (cameraTrackRef.current) {
      try {
        cameraTrackRef.current.stop();
      } catch {
        // ignore
      }
      cameraTrackRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      screenStreamRef.current = null;
    }

    micEnabledRef.current = false;
    camEnabledRef.current = false;
    screenEnabledRef.current = false;
    meterTrackKeyRef.current = 'off';

    if (mountedRef.current) {
      setLocalStream(null);
      setScreenStream(null);
      setRemotePeers([]);
      setHasRemoteAudioTrack(false);
      setTeacherAudioLive(false);
      setMicrophoneEnabled(false);
      setCameraEnabled(false);
      setScreenShareEnabled(false);
      setLocalAudioLevel(0);
      setActiveSpeakerId(null);
      setCaptionsText('');
      setTransportMode('webrtc_p2p');
      setBuiltInTurn(false);
    }
  }, [clearAllLkAudioElements, stopCaptions]);

  // Apply adaptive quality helper
  const applyQualityConstraints = useCallback(async (preset: VideoQualityPreset) => {
    const track = cameraTrackRef.current;
    if (!isLiveTrack(track)) return;
    const cfg = VIDEO_QUALITY_PRESETS[preset];
    try {
      await track.applyConstraints({
        width: { ideal: cfg.width },
        height: { ideal: cfg.height },
        frameRate: { ideal: cfg.frameRate, max: 30 },
      });
    } catch (err) {
      console.warn('applyConstraints notice:', err);
    }
  }, []);

  // Poll RTCPeerConnection.getStats() for real connection quality telemetry
  const sampleStats = useCallback(async () => {
    if (!mountedRef.current || transportModeRef.current === 'livekit') return;
    const pcs = Array.from(peerConnectionsRef.current.entries());

    if (activeSignalStatusRef.current === 'disconnected') {
      connStateRef.current = 'DISCONNECTED';
      setConnectionState('DISCONNECTED');
      setConnectionStats((prev) => ({ ...prev, state: 'DISCONNECTED', activePeers: pcs.length }));
      return;
    }
    if (activeSignalStatusRef.current === 'reconnecting') {
      connStateRef.current = 'RECONNECTING';
      setConnectionState('RECONNECTING');
      setConnectionStats((prev) => ({ ...prev, state: 'RECONNECTING', activePeers: pcs.length }));
      return;
    }

    if (pcs.length === 0) {
      qualityWindowRef.current = [];
      degradedStreakRef.current = 0;
      connStateRef.current = 'EXCELLENT';
      setConnectionState('EXCELLENT');
      setConnectionStats({
        state: 'EXCELLENT',
        rttMs: null,
        packetLossPct: 0,
        jitterMs: null,
        bitrateKbps: null,
        resolution: isLiveTrack(cameraTrackRef.current)
          ? (() => {
              const s = cameraTrackRef.current.getSettings();
              return s.width && s.height ? `${s.width}x${s.height}` : null;
            })()
          : null,
        activePeers: 0,
        engine: 'WebRTC P2P Mesh',
      });
      return;
    }

    let maxRttMs: number | null = null;
    let maxJitterMs: number | null = null;
    let deltaLost = 0;
    let deltaReceived = 0;
    let totalBitrateKbps = 0;
    let hasBitrate = false;
    let resolution: string | null = null;
    let anyReconnecting = false;

    await Promise.all(
      pcs.map(async ([peerId, pc]) => {
        if (pc.connectionState === 'connecting' || pc.connectionState === 'disconnected') {
          anyReconnecting = true;
        }
        try {
          const report = await pc.getStats();
          let bytesNow = 0;
          let pktsRecvNow = 0;
          let pktsLostNow = 0;
          let tsNow = 0;

          report.forEach((stat: any) => {
            if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && typeof stat.currentRoundTripTime === 'number') {
              const rtt = Math.round(stat.currentRoundTripTime * 1000);
              maxRttMs = maxRttMs === null ? rtt : Math.max(maxRttMs, rtt);
            }
            if (stat.type === 'inbound-rtp' && !stat.isRemote) {
              if (typeof stat.packetsLost === 'number') pktsLostNow += Math.max(0, stat.packetsLost);
              if (typeof stat.packetsReceived === 'number') pktsRecvNow += Math.max(0, stat.packetsReceived);
              if (typeof stat.jitter === 'number' && Number.isFinite(stat.jitter)) {
                const jMs = Math.round(stat.jitter * 1000);
                maxJitterMs = maxJitterMs === null ? jMs : Math.max(maxJitterMs, jMs);
              }
              if (typeof stat.bytesReceived === 'number') {
                bytesNow += stat.bytesReceived;
                tsNow = Math.max(tsNow, stat.timestamp || Date.now());
              }
              if (stat.kind === 'video' && stat.frameWidth && stat.frameHeight) {
                resolution = `${stat.frameWidth}x${stat.frameHeight}`;
              }
            }
          });

          const prev = prevStatsRef.current.get(peerId);
          if (prev && tsNow > prev.timestamp) {
            const dtSec = (tsNow - prev.timestamp) / 1000;
            if (dtSec > 0) {
              if (bytesNow >= prev.bytesReceived) {
                totalBitrateKbps += Math.round(((bytesNow - prev.bytesReceived) * 8) / 1000 / dtSec);
                hasBitrate = true;
              }
              deltaReceived += Math.max(0, pktsRecvNow - prev.packetsReceived);
              deltaLost += Math.max(0, pktsLostNow - prev.packetsLost);
            }
          }
          prevStatsRef.current.set(peerId, {
            bytesReceived: bytesNow,
            packetsReceived: pktsRecvNow,
            packetsLost: pktsLostNow,
            timestamp: tsNow || Date.now(),
          });
        } catch {
          // ignore transient getStats errors
        }
      })
    );

    const rawLossPct =
      deltaReceived + deltaLost > 0
        ? Math.round((deltaLost / (deltaReceived + deltaLost)) * 1000) / 10
        : null;

    // Rolling window smoothing (last 3 samples) prevents false Poor alerts on single spikes
    const win = qualityWindowRef.current;
    win.push({ rttMs: maxRttMs, lossPct: rawLossPct, jitterMs: maxJitterMs });
    if (win.length > 3) win.shift();
    const avgOf = (vals: Array<number | null>): number | null => {
      const nums = vals.filter((v): v is number => v !== null && Number.isFinite(v));
      if (nums.length === 0) return null;
      return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
    };
    const smoothRtt = avgOf(win.map((w) => w.rttMs));
    const smoothLoss = avgOf(win.map((w) => w.lossPct));
    const smoothJitter = avgOf(win.map((w) => w.jitterMs));

    const isSamplePoor =
      (smoothRtt !== null && smoothRtt >= 350) ||
      (smoothLoss !== null && smoothLoss >= 6) ||
      (smoothJitter !== null && smoothJitter >= 60);
    if (isSamplePoor) {
      degradedStreakRef.current += 1;
    } else {
      degradedStreakRef.current = 0;
    }

    let nextState: LiveConnectionState = 'GOOD';
    if (anyReconnecting && maxRttMs === null) {
      nextState = 'RECONNECTING';
    } else if (isSamplePoor && degradedStreakRef.current >= 2) {
      nextState = 'POOR';
    } else if (
      (smoothRtt !== null && smoothRtt >= 200) ||
      (smoothLoss !== null && smoothLoss >= 3) ||
      (smoothJitter !== null && smoothJitter >= 35) ||
      isSamplePoor
    ) {
      nextState = 'MODERATE';
    } else if (
      (smoothRtt === null || smoothRtt < 100) &&
      (smoothLoss === null || smoothLoss < 1) &&
      (smoothJitter === null || smoothJitter < 20)
    ) {
      nextState = 'EXCELLENT';
    } else {
      nextState = 'GOOD';
    }

    if (!resolution && isLiveTrack(cameraTrackRef.current)) {
      const s = cameraTrackRef.current.getSettings();
      if (s.width && s.height) resolution = `${s.width}x${s.height}`;
    }

    connStateRef.current = nextState;
    if (mountedRef.current) {
      setConnectionState(nextState);
      setConnectionStats({
        state: nextState,
        rttMs: smoothRtt !== null ? Math.round(smoothRtt) : maxRttMs,
        packetLossPct: smoothLoss ?? 0,
        jitterMs: smoothJitter !== null ? Math.round(smoothJitter) : maxJitterMs,
        bitrateKbps: hasBitrate ? Math.max(0, totalBitrateKbps) : null,
        resolution,
        activePeers: pcs.length,
        engine: 'WebRTC P2P Mesh',
      });
    }

    // Audio-first adaptive video scaling when set to Auto (never drops audio!)
    if (qualityRef.current === 'auto') {
      if (nextState === 'POOR' && adaptiveAppliedRef.current !== 'low') {
        adaptiveAppliedRef.current = 'low';
        await applyQualityConstraints('360p');
      } else if (nextState === 'EXCELLENT' && adaptiveAppliedRef.current === 'low') {
        adaptiveAppliedRef.current = 'high';
        await applyQualityConstraints('720p');
      }
    }
  }, [applyQualityConstraints]);

  // Acquire initial local media (safe to call again on retry; strictly NO-OP for students!)
  const initializeLocalMedia = useCallback(
    async (wantAudio: boolean, wantVideo: boolean) => {
      if (roleRef.current === 'student') {
        if (mountedRef.current) {
          setIsInitializing(false);
          setMediaError(null);
        }
        return;
      }
      if (mountedRef.current) {
        setIsInitializing(true);
        setMediaError(null);
      }
      try {
        if (wantAudio || wantVideo) {
          const stream = await getLocalUserMedia({
            audio: wantAudio,
            video: wantVideo,
            facingMode: facingModeRef.current,
            quality: qualityRef.current,
            audioDeviceId: selectedAudioIdRef.current || undefined,
            videoDeviceId: selectedVideoIdRef.current || undefined,
          });
          if (!mountedRef.current) {
            stream?.getTracks().forEach((t) => t.stop());
            return;
          }
          if (stream) {
            const aTrack = stream.getAudioTracks()[0] || null;
            const vTrack = stream.getVideoTracks()[0] || null;
            if (aTrack) {
              if (audioTrackRef.current && audioTrackRef.current.id !== aTrack.id) {
                audioTrackRef.current.stop();
              }
              aTrack.enabled = wantAudio;
              audioTrackRef.current = aTrack;
              selectedAudioIdRef.current = aTrack.getSettings().deviceId || selectedAudioIdRef.current;
              if (mountedRef.current) setSelectedAudioInputId(selectedAudioIdRef.current);
              aTrack.onended = () => {
                if (!mountedRef.current) return;
                micEnabledRef.current = false;
                setMicrophoneEnabled(false);
                restartAudioMeter();
                emitMediaState();
              };
            }
            if (vTrack) {
              if (cameraTrackRef.current && cameraTrackRef.current.id !== vTrack.id) {
                cameraTrackRef.current.stop();
              }
              vTrack.enabled = wantVideo;
              cameraTrackRef.current = vTrack;
              selectedVideoIdRef.current = vTrack.getSettings().deviceId || selectedVideoIdRef.current;
              if (mountedRef.current) setSelectedVideoInputId(selectedVideoIdRef.current);
              vTrack.onended = () => {
                if (!mountedRef.current) return;
                camEnabledRef.current = false;
                setCameraEnabled(false);
                emitMediaState();
              };
            }

            micEnabledRef.current = Boolean(isLiveTrack(aTrack) && aTrack.enabled);
            camEnabledRef.current = Boolean(isLiveTrack(vTrack) && vTrack.enabled);
            setMicrophoneEnabled(micEnabledRef.current);
            setCameraEnabled(camEnabledRef.current);
            rebuildLocalStreamState();
            restartAudioMeter();

            if (wantAudio && !aTrack) {
              setMediaError('Microphone could not be accessed. You can continue listening or tap Retry.');
            } else if (wantVideo && !vTrack) {
              setMediaError('Camera could not be accessed. Audio is active — check camera permissions to enable video.');
            }
          }
        } else {
          micEnabledRef.current = false;
          camEnabledRef.current = false;
          setMicrophoneEnabled(false);
          setCameraEnabled(false);
          rebuildLocalStreamState();
        }
      } catch (err: any) {
        if (!mountedRef.current) return;
        micEnabledRef.current = false;
        camEnabledRef.current = false;
        setMicrophoneEnabled(false);
        setCameraEnabled(false);
        setMediaError(formatMediaError(err, 'media'));
      } finally {
        await refreshDevices();
        if (mountedRef.current) {
          setIsInitializing(false);
        }
        emitMediaState();
      }
    },
    [emitMediaState, rebuildLocalStreamState, refreshDevices, restartAudioMeter]
  );

  // Main lifecycle effect when classroom opens/closes
  useEffect(() => {
    mountedRef.current = true;
    if (!isOpen) return;
    let cancelled = false;
    const runId = ++sessionRunIdRef.current;
    const isStale = () => cancelled || sessionRunIdRef.current !== runId || !mountedRef.current;

    const handleIncomingSignal = async (signal: IncomingSignal) => {
      if (!mountedRef.current) return;
      const fromId = signal.fromUserId;
      if (fromId === userId) return;

      // When LiveKit SFU handles media transport, skip P2P WebRTC offer/answer/ICE signals
      if (transportModeRef.current === 'livekit') {
        if (
          signal.type !== 'offer' &&
          signal.type !== 'answer' &&
          signal.type !== 'candidate'
        ) {
          onSignalEventRef.current?.(signal);
        }
        return;
      }

      if (signal.type === 'peer_joined') {
        const incomingRole = signal.payload?.role || 'student';
        // Star topology optimization: in rooms > 6 participants, students connect only to teachers
        const totalKnownPeers = remotePeersMapRef.current.size + 1;
        if (role === 'student' && incomingRole === 'student' && totalKnownPeers > 6) {
          const existing = remotePeersMapRef.current.get(fromId);
          remotePeersMapRef.current.set(fromId, {
            userId: fromId,
            userName: signal.fromUserName || existing?.userName || 'Participant',
            role: incomingRole,
            stream: existing?.stream || null,
            isMuted: existing?.isMuted ?? true,
            hasVideo: existing?.hasVideo ?? false,
            isScreenSharing: existing?.isScreenSharing ?? false,
          });
          syncRemotePeersState();
        } else {
          ensurePeerConnection(fromId, {
            userName: signal.fromUserName,
            role: incomingRole,
          });
          // Glare-free deterministic offer initiation
          if (userId < fromId) {
            await initiateOffer(fromId, {
              userName: signal.fromUserName,
              role: incomingRole,
            });
          }
        }
      } else if (signal.type === 'peer_left') {
        closePeerConnection(fromId);
      } else if (signal.type === 'stream_state') {
        const current = remotePeersMapRef.current.get(fromId);
        if (current) {
          remotePeersMapRef.current.set(fromId, {
            ...current,
            isMuted: Boolean(signal.payload?.isMuted),
            hasVideo: Boolean(signal.payload?.hasVideo),
            isScreenSharing: Boolean(signal.payload?.isScreenSharing),
          });
          syncRemotePeersState();
        }
      } else if (signal.type === 'offer') {
        const pc = ensurePeerConnection(fromId, { userName: signal.fromUserName });
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          await flushPendingCandidates(fromId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await signalingRef.current?.sendSignal('answer', answer, fromId);
        } catch (err) {
          console.warn('Error handling WebRTC offer:', err);
        }
      } else if (signal.type === 'answer') {
        const pc = peerConnectionsRef.current.get(fromId);
        if (pc && pc.signalingState === 'have-local-offer') {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
            await flushPendingCandidates(fromId, pc);
          } catch (err) {
            console.warn('Error handling WebRTC answer:', err);
          }
        }
      } else if (signal.type === 'candidate') {
        const pc = peerConnectionsRef.current.get(fromId);
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(signal.payload));
          } catch {
            // ignore
          }
        } else {
          const list = pendingCandidatesRef.current.get(fromId) || [];
          list.push(signal.payload);
          pendingCandidatesRef.current.set(fromId, list.slice(-40));
        }
      }

      // Forward classroom events (reactions, remove_participant)
      onSignalEventRef.current?.(signal);
    };

    const handleActivePeers = (peers: SignalingPeerInfo[]) => {
      if (!mountedRef.current) return;
      if (transportModeRef.current === 'livekit') {
        return;
      }
      const activeIds = new Set(peers.map((p) => p.userId));

      // Remove stale peers that dropped off the server
      Array.from(peerConnectionsRef.current.keys()).forEach((peerId) => {
        if (!activeIds.has(peerId)) {
          closePeerConnection(peerId);
        }
      });

      const isLargeRoom = peers.length > 6;
      peers.forEach((p) => {
        if (p.userId === userId) return;
        const peerRole = p.role || 'student';
        const existing = remotePeersMapRef.current.get(p.userId);
        remotePeersMapRef.current.set(p.userId, {
          userId: p.userId,
          userName: p.userName || existing?.userName || 'Participant',
          role: peerRole,
          stream: existing?.stream || null,
          isMuted: p.isMuted ?? existing?.isMuted ?? true,
          hasVideo: p.hasVideo ?? existing?.hasVideo ?? false,
          isScreenSharing: p.isScreenSharing ?? existing?.isScreenSharing ?? false,
          connectionState: peerConnectionsRef.current.get(p.userId)?.connectionState || existing?.connectionState,
        });

        // Star topology: in rooms > 6, students only hold direct WebRTC connections to teachers
        const skipStudentToStudent = isLargeRoom && role === 'student' && peerRole === 'student';
        if (skipStudentToStudent) {
          const existingPc = peerConnectionsRef.current.get(p.userId);
          if (existingPc) {
            try {
              existingPc.onicecandidate = null;
              existingPc.ontrack = null;
              existingPc.onconnectionstatechange = null;
              existingPc.close();
            } catch {
              // ignore
            }
            peerConnectionsRef.current.delete(p.userId);
            pendingCandidatesRef.current.delete(p.userId);
          }
          return;
        }

        if (!peerConnectionsRef.current.has(p.userId) && userId < p.userId) {
          initiateOffer(p.userId, { userName: p.userName, role: peerRole });
        }
      });

      syncRemotePeersState();
    };

    const sig = new WebRTCRoomSignaling(
      roomId,
      userId,
      userName,
      role,
      handleIncomingSignal,
      handleActivePeers,
      (status) => {
        activeSignalStatusRef.current = status;
        if (!mountedRef.current) return;
        // CRITICAL: Never let auxiliary chat/reaction polling turn a healthy LiveKit stream red!
        if (transportModeRef.current === 'livekit' && livekitRoomRef.current) {
          return;
        }
        if (status === 'disconnected') {
          connStateRef.current = 'DISCONNECTED';
          setConnectionState('DISCONNECTED');
        } else if (status === 'reconnecting') {
          connStateRef.current = 'RECONNECTING';
          setConnectionState('RECONNECTING');
        }
      }
    );
    signalingRef.current = sig;

    (async () => {
      // Check server for real LiveKit SFU token (built-in TURN/TLS — no manual TURN needed!)
      let connectedViaLiveKit = false;
      try {
        let sessionTok = sessionTokenRef.current || '';
        if (!sessionTok) {
          try {
            sessionTok = localStorage.getItem('edunova_session_token') || '';
          } catch {
            sessionTok = '';
          }
        }
        const tokenRes = await fetch('/api/live/token', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...(sessionTok ? { Authorization: `Bearer ${sessionTok}` } : {}),
          },
          body: JSON.stringify({ roomId, userId, userName, role }),
        });
        const tokenData = await tokenRes.json().catch(() => null);
        if (isStale()) return;

        if (tokenRes.ok && tokenData) {
          const allowedPub = roleRef.current !== 'student' && tokenData?.permissions?.canPublishAudio !== false;
          canPublishAudioRef.current = allowedPub;
          setCanPublishAudio(allowedPub);
        }

        if (
          tokenRes.ok &&
          tokenData?.provider === 'livekit' &&
          tokenData?.livekitUrl &&
          tokenData?.token
        ) {
          setIsInitializing(true);
          const room = new Room({
            adaptiveStream: true,
            dynacast: true,
            stopLocalTrackOnUnpublish: true,
            audioCaptureDefaults: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: { ideal: 1 },
            },
            videoCaptureDefaults: {
              facingMode: facingModeRef.current,
              resolution: VideoPresets.h720.resolution,
            },
            publishDefaults: {
              simulcast: true,
              videoCodec: 'vp8',
              dtx: true,
              red: true,
              degradationPreference: 'maintain-framerate',
              audioPreset: { maxBitrate: 64_000 },
              videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360, VideoPresets.h720],
            },
          });

          const mapLkQuality = (q: ConnectionQuality): LiveConnectionState => {
            if (q === ConnectionQuality.Excellent) return 'EXCELLENT';
            if (q === ConnectionQuality.Good) return 'GOOD';
            if (q === ConnectionQuality.Poor) return 'POOR';
            if (q === ConnectionQuality.Lost) return 'RECONNECTING';
            return 'MODERATE';
          };

          room.on(RoomEvent.ParticipantConnected, () => syncLiveKitParticipants(room));
          room.on(RoomEvent.ParticipantDisconnected, () => syncLiveKitParticipants(room));
          room.on(RoomEvent.TrackPublished, (publication: RemoteTrackPublication) => {
            if (
              publication.kind === Track.Kind.Audio &&
              !publication.isSubscribed &&
              typeof publication.setSubscribed === 'function'
            ) {
              try {
                publication.setSubscribed(true);
              } catch {
                // ignore
              }
            }
            syncLiveKitParticipants(room);
          });
          room.on(
            RoomEvent.TrackSubscribed,
            (track: RemoteTrack, publication: RemoteTrackPublication, participant: RemoteParticipant) => {
              console.log('[LiveKit][TrackSubscribed]', {
                participant: participant?.identity,
                role: participant?.metadata,
                kind: track.kind,
                source: publication.source,
                trackSid: publication.trackSid,
                isMuted: publication.isMuted,
                readyState: track.mediaStreamTrack?.readyState,
                canPlaybackAudio: room.canPlaybackAudio,
              });
              // Low-latency playout & jitter buffer tuning on subscribed LiveKit media receivers
              try {
                const receiver = (track as any).receiver;
                if (receiver) {
                  const isAudio = track.kind === Track.Kind.Audio;
                  if ('playoutDelayHint' in receiver) {
                    receiver.playoutDelayHint = isAudio ? 0.04 : 0.08;
                  }
                  if ('jitterBufferTarget' in receiver) {
                    receiver.jitterBufferTarget = isAudio ? 40 : 80;
                  }
                }
              } catch {}
              if (track.kind === Track.Kind.Audio && !useRoomAudioRenderer) {
                attachLkAudioTrack(track, publication.trackSid, room);
              }
              syncLiveKitParticipants(room);
            }
          );
          room.on(
            RoomEvent.TrackSubscriptionFailed,
            (trackSid: string, participant: RemoteParticipant, reason?: any) => {
              console.error('[LiveKit][TrackSubscriptionFailed]', {
                trackSid,
                participant: participant?.identity,
                reason,
              });
            }
          );
          room.on(
            RoomEvent.TrackUnsubscribed,
            (track: RemoteTrack, publication: RemoteTrackPublication) => {
              if (track.kind === Track.Kind.Audio) {
                detachLkAudioTrack(publication.trackSid, track);
              }
              syncLiveKitParticipants(room);
            }
          );
          room.on(RoomEvent.TrackMuted, (_pub, participant) => {
            syncLiveKitParticipants(room);
            if (participant === room.localParticipant) {
              syncLiveKitLocalTracks(room);
            }
          });
          room.on(RoomEvent.TrackUnmuted, (_pub, participant) => {
            syncLiveKitParticipants(room);
            if (participant === room.localParticipant) {
              syncLiveKitLocalTracks(room);
            }
          });
          room.on(RoomEvent.LocalTrackPublished, (publication) => {
            console.log('[LiveKit][LocalTrackPublished]', {
              kind: publication.kind,
              source: publication.source,
              trackSid: publication.trackSid,
              isMuted: publication.isMuted,
            });
            syncLiveKitLocalTracks(room);
          });
          room.on(RoomEvent.LocalTrackUnpublished, () => syncLiveKitLocalTracks(room));
          room.on(RoomEvent.MediaDevicesError, (err: Error) => {
            console.error('[LiveKit][MediaDevicesError]', {
              name: err?.name,
              message: err?.message,
              error: err,
            });
            if (isStale()) return;
            setMediaError(formatMediaError(err, 'microphone'));
          });
          room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
            if (isStale()) return;
            setActiveSpeakerId(speakers[0]?.identity || null);
          });
          room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
            if (isStale() || participant !== room.localParticipant) return;
            const rawMapped = mapLkQuality(quality);
            // Debounce transient Poor reports from LiveKit SFU
            if (rawMapped === 'POOR') {
              degradedStreakRef.current += 1;
            } else {
              degradedStreakRef.current = 0;
            }
            const effective = rawMapped === 'POOR' && degradedStreakRef.current < 2 ? 'MODERATE' : rawMapped;
            connStateRef.current = effective;
            setConnectionState(effective);
            setConnectionStats((prev) => ({ ...prev, state: effective }));
            // Dynamic subscriber simulcast ABR: step down video layer on slow networks when quality is Auto
            if (qualityRef.current === 'auto') {
              const targetLayer =
                effective === 'POOR' || effective === 'RECONNECTING'
                  ? VideoQuality.LOW
                  : effective === 'MODERATE'
                  ? VideoQuality.MEDIUM
                  : VideoQuality.HIGH;
              try {
                room.remoteParticipants.forEach((rp) => {
                  rp.videoTrackPublications.forEach((pub) => {
                    if (pub.isSubscribed && typeof pub.setVideoQuality === 'function') {
                      pub.setVideoQuality(targetLayer);
                    }
                  });
                });
              } catch {}
            }
          });
          room.on(RoomEvent.Reconnecting, () => {
            if (isStale()) return;
            connStateRef.current = 'RECONNECTING';
            setConnectionState('RECONNECTING');
            setConnectionStats((prev) => ({ ...prev, state: 'RECONNECTING' }));
          });
          room.on(RoomEvent.Reconnected, () => {
            if (isStale()) return;
            connStateRef.current = 'EXCELLENT';
            setConnectionState('EXCELLENT');
            setConnectionStats((prev) => ({ ...prev, state: 'EXCELLENT' }));
            syncLiveKitParticipants(room);
            syncLiveKitLocalTracks(room);
            if (roleRef.current !== 'student' && micEnabledRef.current && !isLiveTrack(audioTrackRef.current)) {
              void enableLiveKitMicrophone(room, selectedAudioIdRef.current || undefined).catch(() => {});
            }
          });
          room.on(RoomEvent.Disconnected, () => {
            if (isStale()) return;
            livekitRoomRef.current = null;
            setLivekitRoom(null);
            connStateRef.current = 'DISCONNECTED';
            setConnectionState('DISCONNECTED');
            setConnectionStats((prev) => ({ ...prev, state: 'DISCONNECTED', activePeers: 0 }));
          });
          room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
            console.log('[LiveKit][AudioPlaybackStatusChanged]', {
              canPlaybackAudio: room.canPlaybackAudio,
            });
            if (isStale()) return;
            setAudioPlaybackBlocked(!room.canPlaybackAudio);
          });
          room.on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant) => {
            if (isStale()) return;
            try {
              const decoded = JSON.parse(new TextDecoder().decode(payload));
              if (!decoded || typeof decoded.type !== 'string') return;
              if (decoded.fromId && decoded.fromId === userId) return;
              if (decoded.targetUserId && decoded.targetUserId !== userId) return;
              onSignalEventRef.current?.({
                id: decoded.id || `lk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                roomId: decoded.roomId || roomId,
                type: decoded.type,
                fromUserId: decoded.fromId || participant?.identity || '',
                fromUserName: decoded.fromName || participant?.name || '',
                targetUserId: decoded.targetUserId,
                payload: decoded.payload ?? {},
                timestamp: decoded.ts || Date.now(),
              });
            } catch {
              // ignore malformed data packets
            }
          });

          await room.connect(tokenData.livekitUrl, tokenData.token, {
            rtcConfig: {
              bundlePolicy: 'max-bundle',
              rtcpMuxPolicy: 'require',
              iceCandidatePoolSize: 10,
            },
          });
          if (isStale()) {
            room.removeAllListeners();
            void room.disconnect();
            return;
          }

          livekitRoomRef.current = room;
          setLivekitRoom(room);
          transportModeRef.current = 'livekit';
          setTransportMode('livekit');
          setBuiltInTurn(Boolean(tokenData.builtInTurn ?? true));
          connectedViaLiveKit = true;

          // Attempt immediate audio unlock for LiveKit SFU subscribers
          if (typeof room.startAudio === 'function') {
            room.startAudio()
              .then(() => {
                if (!isStale()) setAudioPlaybackBlocked(!room.canPlaybackAudio);
              })
              .catch(() => {
                if (!isStale()) setAudioPlaybackBlocked(true);
              });
          } else {
            setAudioPlaybackBlocked(!room.canPlaybackAudio);
          }

          // Strictly only teacher/admin can publish audio/video (server token also enforces canPublish: false for students)
          const canPublishLocal = roleRef.current !== 'student' && tokenData?.permissions?.canPublishAudio !== false;
          if (roleRef.current !== 'student' && tokenData?.permissions?.canPublishAudio === false) {
            setMediaError('Audio publishing denied by your session. Please sign in again as Teacher to broadcast voice.');
          } else if (canPublishLocal && initialAudioEnabled) {
            try {
              await enableLiveKitMicrophone(room, selectedAudioIdRef.current || undefined);
            } catch (err: any) {
              if (!isStale()) setMediaError(formatMediaError(err, 'microphone'));
            }
          }
          if (isStale()) return;
          if (canPublishLocal && initialVideoEnabled && tokenData?.permissions?.canPublishVideo !== false) {
            try {
              await room.localParticipant.setCameraEnabled(true);
            } catch (err: any) {
              if (!isStale()) setMediaError(formatMediaError(err, 'camera'));
            }
          }
          if (isStale()) return;

          if (roleRef.current !== 'student') {
            await refreshDevices();
          }
          if (isStale()) return;
          syncLiveKitLocalTracks(room);
          syncLiveKitParticipants(room);
          setConnectionState('EXCELLENT');
          connStateRef.current = 'EXCELLENT';
          setConnectionStats({
            state: 'EXCELLENT',
            rttMs: null,
            packetLossPct: 0,
            bitrateKbps: null,
            resolution: null,
            activePeers: room.remoteParticipants.size,
            engine: 'LiveKit SFU (Built-in TURN)',
          });
          setIsInitializing(false);

          // Start lightweight signaling purely for classroom events (chat, reactions, hand raise, polls/doubts)
          sig.start();
          statsIntervalRef.current = setInterval(async () => {
            if (!mountedRef.current || !livekitRoomRef.current) return;
            const r = livekitRoomRef.current;
            const camTrack = cameraTrackRef.current;
            let res: string | null = null;
            if (isLiveTrack(camTrack)) {
              const s = camTrack.getSettings();
              if (s.width && s.height) res = `${s.width}x${s.height}`;
            }
            let rttMs: number | null = null;
            let jitterMs: number | null = null;
            let bitrateKbps: number | null = null;
            let lossPct: number | null = null;
            try {
              const subPc: RTCPeerConnection | undefined = (r as any).engine?.pcManager?.subscriber?.pc;
              const pubPc: RTCPeerConnection | undefined = (r as any).engine?.pcManager?.publisher?.pc;
              const targetPc = roleRef.current === 'student' ? subPc || pubPc : pubPc || subPc;
              if (targetPc && typeof targetPc.getStats === 'function') {
                const report = await targetPc.getStats();
                let bytesNow = 0;
                let pktsRecv = 0;
                let pktsLost = 0;
                let tsNow = 0;
                const isPublisher = roleRef.current !== 'student';
                report.forEach((stat: any) => {
                  if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && typeof stat.currentRoundTripTime === 'number') {
                    const v = Math.round(stat.currentRoundTripTime * 1000);
                    rttMs = rttMs === null ? v : Math.max(rttMs, v);
                  }
                  if (isPublisher && stat.type === 'remote-inbound-rtp') {
                    if (typeof stat.roundTripTime === 'number' && Number.isFinite(stat.roundTripTime)) {
                      const v = Math.round(stat.roundTripTime * 1000);
                      rttMs = rttMs === null ? v : Math.max(rttMs, v);
                    }
                    if (typeof stat.packetsLost === 'number') pktsLost += Math.max(0, stat.packetsLost);
                    if (typeof stat.jitter === 'number' && Number.isFinite(stat.jitter)) {
                      const j = Math.round(stat.jitter * 1000);
                      jitterMs = jitterMs === null ? j : Math.max(jitterMs, j);
                    }
                  }
                  if (isPublisher && stat.type === 'outbound-rtp' && !stat.isRemote) {
                    if (typeof stat.packetsSent === 'number') pktsRecv += Math.max(0, stat.packetsSent);
                    if (typeof stat.bytesSent === 'number') {
                      bytesNow += stat.bytesSent;
                      tsNow = Math.max(tsNow, stat.timestamp || Date.now());
                    }
                    if (stat.kind === 'video' && stat.frameWidth && stat.frameHeight) {
                      res = `${stat.frameWidth}x${stat.frameHeight}`;
                    }
                  }
                  if (!isPublisher && stat.type === 'inbound-rtp' && !stat.isRemote) {
                    if (typeof stat.packetsLost === 'number') pktsLost += Math.max(0, stat.packetsLost);
                    if (typeof stat.packetsReceived === 'number') pktsRecv += Math.max(0, stat.packetsReceived);
                    if (typeof stat.jitter === 'number' && Number.isFinite(stat.jitter)) {
                      const j = Math.round(stat.jitter * 1000);
                      jitterMs = jitterMs === null ? j : Math.max(jitterMs, j);
                    }
                    if (typeof stat.bytesReceived === 'number') {
                      bytesNow += stat.bytesReceived;
                      tsNow = Math.max(tsNow, stat.timestamp || Date.now());
                    }
                    if (stat.kind === 'video' && stat.frameWidth && stat.frameHeight) {
                      res = `${stat.frameWidth}x${stat.frameHeight}`;
                    }
                  }
                });
                const prev = prevStatsRef.current.get('__livekit__');
                if (prev && tsNow > prev.timestamp) {
                  const dtSec = (tsNow - prev.timestamp) / 1000;
                  if (dtSec > 0 && bytesNow >= prev.bytesReceived) {
                    bitrateKbps = Math.round(((bytesNow - prev.bytesReceived) * 8) / 1000 / dtSec);
                  }
                  const dRecv = Math.max(0, pktsRecv - prev.packetsReceived);
                  const dLost = Math.max(0, pktsLost - prev.packetsLost);
                  if (dRecv + dLost > 0) {
                    lossPct = Math.round((dLost / (dRecv + dLost)) * 1000) / 10;
                  }
                }
                prevStatsRef.current.set('__livekit__', {
                  bytesReceived: bytesNow,
                  packetsReceived: pktsRecv,
                  packetsLost: pktsLost,
                  timestamp: tsNow || Date.now(),
                });
              }
            } catch {
              // ignore transient stats error
            }
            if (!mountedRef.current) return;
            setConnectionStats((prev) => ({
              ...prev,
              state: connStateRef.current,
              rttMs: rttMs ?? prev.rttMs,
              jitterMs: jitterMs ?? prev.jitterMs,
              packetLossPct: lossPct ?? prev.packetLossPct,
              bitrateKbps: bitrateKbps ?? prev.bitrateKbps,
              activePeers: r.remoteParticipants.size,
              resolution: res || prev.resolution,
              engine: 'LiveKit SFU (Built-in TURN)',
            }));
          }, 3000);
        }
      } catch (lkErr) {
        console.warn('LiveKit connection unavailable, falling back to WebRTC engine:', lkErr);
        if (livekitRoomRef.current) {
          try {
            void livekitRoomRef.current.disconnect();
          } catch {
            // ignore
          }
          livekitRoomRef.current = null;
        }
        setLivekitRoom(null);
        transportModeRef.current = 'webrtc_p2p';
        if (mountedRef.current) {
          setTransportMode('webrtc_p2p');
          setBuiltInTurn(false);
          setIsInitializing(false);
        }
      }

      if (!connectedViaLiveKit && !isStale()) {
        await initializeLocalMedia(initialAudioEnabled, initialVideoEnabled);
        if (!isStale()) {
          sig.start();
          sampleStats();
          statsIntervalRef.current = setInterval(sampleStats, 3000);
        }
      }
    })();

    const handleDeviceChange = () => {
      refreshDevices();
    };
    const handleFirstUserGestureAudioUnlock = () => {
      const lk = livekitRoomRef.current;
      if (lk && roleRef.current === 'student') {
        if (typeof lk.startAudio === 'function') {
          lk.startAudio()
            .then(() => {
              if (mountedRef.current) setAudioPlaybackBlocked(!lk.canPlaybackAudio);
            })
            .catch(() => {});
        }
        lkAudioElementsRef.current.forEach((el) => {
          if (!el.muted && el.srcObject && el.paused) {
            el.play().catch(() => {});
          }
        });
      }
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);
    window.addEventListener('pointerdown', handleFirstUserGestureAudioUnlock, { passive: true });
    window.addEventListener('touchstart', handleFirstUserGestureAudioUnlock, { passive: true });
    window.addEventListener('keydown', handleFirstUserGestureAudioUnlock, { passive: true });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      window.removeEventListener('pointerdown', handleFirstUserGestureAudioUnlock);
      window.removeEventListener('touchstart', handleFirstUserGestureAudioUnlock);
      window.removeEventListener('keydown', handleFirstUserGestureAudioUnlock);
      cleanupAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, roomId, userId]);

  // 1. Reliable Microphone Toggle (mutex-locked, strictly disabled for students!)
  const toggleMicrophone = useCallback(async () => {
    if (roleRef.current === 'student') return;
    if (micLockRef.current) return;
    micLockRef.current = true;
    try {
      setMediaError(null);
      const lk = livekitRoomRef.current;
      if (lk) {
        const nextOn = !micEnabledRef.current;
        if (nextOn) {
          if (!canPublishAudioRef.current) {
            setMediaError('Audio publishing denied by your session. Please sign in again as Teacher.');
            return;
          }
          await enableLiveKitMicrophone(lk, selectedAudioIdRef.current || undefined);
        } else {
          await lk.localParticipant.setMicrophoneEnabled(false);
          syncLiveKitLocalTracks(lk);
        }
        return;
      }
      const track = audioTrackRef.current;

      if (micEnabledRef.current && isLiveTrack(track)) {
        track.enabled = false;
        micEnabledRef.current = false;
        setMicrophoneEnabled(false);
        restartAudioMeter();
        emitMediaState();
        return;
      }

      // Turning ON
      if (isLiveTrack(track)) {
        track.enabled = true;
        micEnabledRef.current = true;
        setMicrophoneEnabled(true);
        await replaceTrackOnPeers('audio', track);
        restartAudioMeter();
        emitMediaState();
      } else {
        const newTrack = await acquireAudioTrack(selectedAudioIdRef.current || undefined);
        newTrack.enabled = true;
        audioTrackRef.current = newTrack;
        selectedAudioIdRef.current = newTrack.getSettings().deviceId || selectedAudioIdRef.current;
        setSelectedAudioInputId(selectedAudioIdRef.current);
        newTrack.onended = () => {
          if (!mountedRef.current) return;
          micEnabledRef.current = false;
          setMicrophoneEnabled(false);
          restartAudioMeter();
          emitMediaState();
        };
        micEnabledRef.current = true;
        setMicrophoneEnabled(true);
        rebuildLocalStreamState();
        await replaceTrackOnPeers('audio', newTrack);
        restartAudioMeter();
        await refreshDevices();
        emitMediaState();
      }
    } catch (err: any) {
      micEnabledRef.current = false;
      setMicrophoneEnabled(false);
      setMediaError(formatMediaError(err, 'microphone'));
    } finally {
      micLockRef.current = false;
    }
  }, [emitMediaState, enableLiveKitMicrophone, rebuildLocalStreamState, refreshDevices, replaceTrackOnPeers, restartAudioMeter, syncLiveKitLocalTracks]);

  // Force mute (used when teacher requests Mute / Mute All)
  const forceMute = useCallback(() => {
    const lk = livekitRoomRef.current;
    if (lk) {
      void lk.localParticipant.setMicrophoneEnabled(false).then(() => syncLiveKitLocalTracks(lk));
      return;
    }
    const track = audioTrackRef.current;
    if (isLiveTrack(track)) {
      track.enabled = false;
    }
    micEnabledRef.current = false;
    setMicrophoneEnabled(false);
    restartAudioMeter();
    emitMediaState();
  }, [emitMediaState, restartAudioMeter, syncLiveKitLocalTracks]);

  // 2. Reliable Camera Toggle (mutex-locked, strictly disabled for students!)
  const toggleCamera = useCallback(async () => {
    if (roleRef.current === 'student') return;
    if (camLockRef.current) return;
    camLockRef.current = true;
    try {
      setMediaError(null);
      const lk = livekitRoomRef.current;
      if (lk) {
        const nextOn = !camEnabledRef.current;
        await lk.localParticipant.setCameraEnabled(nextOn);
        syncLiveKitLocalTracks(lk);
        return;
      }
      const track = cameraTrackRef.current;

      if (camEnabledRef.current && isLiveTrack(track)) {
        track.enabled = false;
        camEnabledRef.current = false;
        setCameraEnabled(false);
        emitMediaState();
        return;
      }

      if (isLiveTrack(track)) {
        track.enabled = true;
        camEnabledRef.current = true;
        setCameraEnabled(true);
        if (!screenEnabledRef.current) {
          await replaceTrackOnPeers('video', track);
        }
        emitMediaState();
      } else {
        const newTrack = await acquireVideoTrack({
          facingMode: facingModeRef.current,
          deviceId: selectedVideoIdRef.current || undefined,
          quality: qualityRef.current,
        });
        newTrack.enabled = true;
        cameraTrackRef.current = newTrack;
        selectedVideoIdRef.current = newTrack.getSettings().deviceId || selectedVideoIdRef.current;
        setSelectedVideoInputId(selectedVideoIdRef.current);
        newTrack.onended = () => {
          if (!mountedRef.current) return;
          camEnabledRef.current = false;
          setCameraEnabled(false);
          emitMediaState();
        };
        camEnabledRef.current = true;
        setCameraEnabled(true);
        rebuildLocalStreamState();
        if (!screenEnabledRef.current) {
          await replaceTrackOnPeers('video', newTrack);
        }
        await refreshDevices();
        emitMediaState();
      }
    } catch (err: any) {
      camEnabledRef.current = false;
      setCameraEnabled(false);
      setMediaError(formatMediaError(err, 'camera'));
    } finally {
      camLockRef.current = false;
    }
  }, [emitMediaState, rebuildLocalStreamState, refreshDevices, replaceTrackOnPeers]);

  // 3. Safe Switch Front / Rear Camera (strictly disabled for students!)
  const switchCamera = useCallback(async () => {
    if (roleRef.current === 'student') return;
    if (switchLockRef.current) return;
    switchLockRef.current = true;
    setIsSwitchingCamera(true);
    setMediaError(null);

    const oldTrack = cameraTrackRef.current;
    const oldFacing = facingModeRef.current;
    const nextFacing: 'user' | 'environment' = oldFacing === 'user' ? 'environment' : 'user';

    try {
      const lk = livekitRoomRef.current;
      if (lk) {
        const camPub = lk.localParticipant.getTrackPublication(Track.Source.Camera);
        const lkTrack = camPub?.track as LocalVideoTrack | undefined;
        if (lkTrack && typeof lkTrack.restartTrack === 'function') {
          await lkTrack.restartTrack({ facingMode: nextFacing });
        } else {
          await lk.localParticipant.setCameraEnabled(true, { facingMode: nextFacing });
        }
        facingModeRef.current = nextFacing;
        setCameraFacingMode(nextFacing);
        setMirrorLocalVideo(nextFacing === 'user');
        syncLiveKitLocalTracks(lk);
        return;
      }
      const latestDevices = await refreshDevices();
      const videoInputs = latestDevices.videoInputs;

      if (videoInputs.length < 2 && !isLikelyMobileDevice()) {
        setMediaError('Only one camera was detected on this device.');
        return;
      }

      let newTrack: MediaStreamTrack | null = null;
      let nextDeviceId = '';

      // Prefer explicit deviceId cycling when multiple labeled cameras exist
      if (videoInputs.length >= 2) {
        const currentId = oldTrack?.getSettings()?.deviceId || selectedVideoIdRef.current;
        const currentIndex = videoInputs.findIndex((d) => d.deviceId === currentId);
        const nextDevice = videoInputs[(currentIndex + 1) % videoInputs.length];
        if (nextDevice?.deviceId) {
          try {
            newTrack = await acquireVideoTrack({
              deviceId: nextDevice.deviceId,
              quality: qualityRef.current,
            });
            nextDeviceId = nextDevice.deviceId;
          } catch {
            newTrack = null;
          }
        }
      }

      // Fallback to facingMode switch (crucial on mobile browsers before labels populate)
      if (!newTrack) {
        try {
          newTrack = await acquireVideoTrack({
            facingMode: nextFacing,
            quality: qualityRef.current,
            strictFacingMode: true,
          });
        } catch {
          newTrack = await acquireVideoTrack({
            facingMode: nextFacing,
            quality: qualityRef.current,
          });
        }
        nextDeviceId = newTrack.getSettings().deviceId || '';
      }

      // Check that track was actually acquired before touching old track
      const settings = newTrack.getSettings();
      const detectedFacing: 'user' | 'environment' =
        settings.facingMode === 'environment'
          ? 'environment'
          : settings.facingMode === 'user'
          ? 'user'
          : nextFacing;

      newTrack.enabled = true;
      newTrack.onended = () => {
        if (!mountedRef.current) return;
        camEnabledRef.current = false;
        setCameraEnabled(false);
        emitMediaState();
      };

      // Replace track on peer connections BEFORE stopping old track
      if (!screenEnabledRef.current) {
        await replaceTrackOnPeers('video', newTrack);
      }

      cameraTrackRef.current = newTrack;
      facingModeRef.current = detectedFacing;
      selectedVideoIdRef.current = nextDeviceId;
      camEnabledRef.current = true;

      if (oldTrack && oldTrack.id !== newTrack.id) {
        try {
          oldTrack.stop();
        } catch {
          // ignore
        }
      }

      rebuildLocalStreamState();
      setCameraFacingMode(detectedFacing);
      setMirrorLocalVideo(detectedFacing === 'user');
      setSelectedVideoInputId(nextDeviceId);
      setCameraEnabled(true);
      emitMediaState();
    } catch (err: any) {
      // Keep old camera intact on failure
      setMediaError(formatMediaError(err, 'camera'));
    } finally {
      setIsSwitchingCamera(false);
      switchLockRef.current = false;
    }
  }, [emitMediaState, rebuildLocalStreamState, refreshDevices, replaceTrackOnPeers]);

  // 4. Video Quality Preset
  const setVideoQualityPreset = useCallback(
    async (preset: VideoQualityPreset) => {
      qualityRef.current = preset;
      setVideoQuality(preset);
      try {
        if (preset !== 'audio-board') {
          localStorage.setItem('edunova_player_quality_v1', preset);
        }
      } catch {}
      adaptiveAppliedRef.current = preset === '360p' ? 'low' : 'high';
      await applyQualityConstraints(preset);
    },
    [applyQualityConstraints]
  );

  // 5. Audio Output Device selection
  const setAudioOutput = useCallback((deviceId: string) => {
    audioOutputDeviceRef.current = deviceId || 'default';
    setAudioOutputDevice(deviceId);
    const lk = livekitRoomRef.current;
    if (lk && deviceId) {
      void lk.switchActiveDevice('audiooutput', deviceId).catch(() => {});
    }
    lkAudioElementsRef.current.forEach((el) => {
      if (deviceId && deviceId !== 'default' && typeof (el as any).setSinkId === 'function') {
        void (el as any).setSinkId(deviceId).catch(() => {});
      }
    });
  }, []);

  // 6. Specific Audio Input selection
  const setAudioInput = useCallback(
    async (deviceId: string) => {
      if (micLockRef.current) return;
      micLockRef.current = true;
      const lk = livekitRoomRef.current;
      if (lk) {
        try {
          setMediaError(null);
          await lk.switchActiveDevice('audioinput', deviceId);
          selectedAudioIdRef.current = deviceId;
          setSelectedAudioInputId(deviceId);
          syncLiveKitLocalTracks(lk);
          if (micEnabledRef.current && canPublishAudioRef.current && !isLiveTrack(audioTrackRef.current)) {
            await enableLiveKitMicrophone(lk, deviceId);
          }
        } catch (err: any) {
          if (micEnabledRef.current && canPublishAudioRef.current) {
            try {
              await enableLiveKitMicrophone(lk, deviceId);
              selectedAudioIdRef.current = deviceId;
              setSelectedAudioInputId(deviceId);
            } catch (fallbackErr: any) {
              setMediaError(formatMediaError(fallbackErr || err, 'microphone'));
            }
          } else {
            setMediaError(formatMediaError(err, 'microphone'));
          }
        } finally {
          micLockRef.current = false;
        }
        return;
      }
      const oldTrack = audioTrackRef.current;
      try {
        setMediaError(null);
        const newTrack = await acquireAudioTrack(deviceId);
        newTrack.enabled = micEnabledRef.current;
        newTrack.onended = () => {
          if (!mountedRef.current) return;
          micEnabledRef.current = false;
          setMicrophoneEnabled(false);
          restartAudioMeter();
          emitMediaState();
        };
        await replaceTrackOnPeers('audio', newTrack);
        audioTrackRef.current = newTrack;
        selectedAudioIdRef.current = deviceId;
        setSelectedAudioInputId(deviceId);
        if (oldTrack && oldTrack.id !== newTrack.id) oldTrack.stop();
        rebuildLocalStreamState();
        restartAudioMeter();
      } catch (err: any) {
        setMediaError(formatMediaError(err, 'microphone'));
      } finally {
        micLockRef.current = false;
      }
    },
    [emitMediaState, enableLiveKitMicrophone, rebuildLocalStreamState, replaceTrackOnPeers, restartAudioMeter, syncLiveKitLocalTracks]
  );

  // 7. Specific Video Input selection
  const setVideoInput = useCallback(
    async (deviceId: string) => {
      if (camLockRef.current) return;
      camLockRef.current = true;
      const lk = livekitRoomRef.current;
      if (lk) {
        try {
          setMediaError(null);
          await lk.switchActiveDevice('videoinput', deviceId);
          selectedVideoIdRef.current = deviceId;
          setSelectedVideoInputId(deviceId);
          syncLiveKitLocalTracks(lk);
        } catch (err: any) {
          setMediaError(formatMediaError(err, 'camera'));
        } finally {
          camLockRef.current = false;
        }
        return;
      }
      const oldTrack = cameraTrackRef.current;
      try {
        setMediaError(null);
        const newTrack = await acquireVideoTrack({
          deviceId,
          quality: qualityRef.current,
        });
        const facing = newTrack.getSettings().facingMode === 'environment' ? 'environment' : 'user';
        newTrack.enabled = true;
        newTrack.onended = () => {
          if (!mountedRef.current) return;
          camEnabledRef.current = false;
          setCameraEnabled(false);
          emitMediaState();
        };
        if (!screenEnabledRef.current) {
          await replaceTrackOnPeers('video', newTrack);
        }
        cameraTrackRef.current = newTrack;
        selectedVideoIdRef.current = deviceId;
        facingModeRef.current = facing;
        camEnabledRef.current = true;
        if (oldTrack && oldTrack.id !== newTrack.id) oldTrack.stop();
        rebuildLocalStreamState();
        setSelectedVideoInputId(deviceId);
        setCameraFacingMode(facing);
        setMirrorLocalVideo(facing === 'user');
        setCameraEnabled(true);
        emitMediaState();
      } catch (err: any) {
        setMediaError(formatMediaError(err, 'camera'));
      } finally {
        camLockRef.current = false;
      }
    },
    [emitMediaState, rebuildLocalStreamState, replaceTrackOnPeers, syncLiveKitLocalTracks]
  );

  // 8. Screen Sharing (real getDisplayMedia + clean restore of camera track)
  const stopScreenShareInternal = useCallback(async () => {
    const lk = livekitRoomRef.current;
    if (lk) {
      await lk.localParticipant.setScreenShareEnabled(false).catch(() => {});
      syncLiveKitLocalTracks(lk);
      return;
    }
    const sStream = screenStreamRef.current;
    if (sStream) {
      sStream.getTracks().forEach((t) => {
        try {
          t.onended = null;
          t.stop();
        } catch {
          // ignore
        }
      });
      screenStreamRef.current = null;
    }
    screenEnabledRef.current = false;
    if (mountedRef.current) {
      setScreenStream(null);
      setScreenShareEnabled(false);
    }
    const camTrack = isLiveTrack(cameraTrackRef.current) && camEnabledRef.current ? cameraTrackRef.current : null;
    await replaceTrackOnPeers('video', camTrack);
    emitMediaState();
  }, [emitMediaState, replaceTrackOnPeers, syncLiveKitLocalTracks]);

  const toggleScreenShare = useCallback(async () => {
    if (roleRef.current === 'student') return;
    if (screenLockRef.current) return;
    screenLockRef.current = true;
    try {
      setMediaError(null);
      const lk = livekitRoomRef.current;
      if (lk) {
        const nextOn = !screenEnabledRef.current;
        await lk.localParticipant.setScreenShareEnabled(nextOn, { audio: true });
        syncLiveKitLocalTracks(lk);
        return;
      }
      if (screenEnabledRef.current) {
        await stopScreenShareInternal();
        return;
      }
      const displayStream = await getLocalDisplayMedia();
      const videoTrack = displayStream.getVideoTracks()[0];
      if (!videoTrack) {
        displayStream.getTracks().forEach((t) => t.stop());
        throw new Error('No screen video track was returned.');
      }

      videoTrack.onended = () => {
        stopScreenShareInternal();
      };

      screenStreamRef.current = displayStream;
      screenEnabledRef.current = true;
      setScreenStream(displayStream);
      setScreenShareEnabled(true);
      await replaceTrackOnPeers('video', videoTrack);
      emitMediaState();
    } catch (err: any) {
      // User cancelling picker is normal; only show gentle message for actual errors/denials
      if (err?.name !== 'NotAllowedError') {
        setMediaError(formatMediaError(err, 'screen'));
      }
    } finally {
      screenLockRef.current = false;
    }
  }, [emitMediaState, replaceTrackOnPeers, stopScreenShareInternal, syncLiveKitLocalTracks]);

  // 9. Live Captions (Web Speech API where supported)
  const toggleCaptions = useCallback(() => {
    if (captionsEnabledRef.current) {
      stopCaptions();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMediaError('Live captions are not supported in this browser. Try Chrome, Edge, or Safari.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (event: any) => {
        let transcript = '';
        for (let i = Math.max(0, event.results.length - 3); i < event.results.length; i++) {
          transcript += event.results[i][0]?.transcript || '';
        }
        if (mountedRef.current) {
          setCaptionsText(transcript.trim());
        }
      };
      rec.onerror = (event: any) => {
        if (event?.error === 'not-allowed') {
          setMediaError('Microphone permission is required for live captions.');
          stopCaptions();
        }
      };
      rec.onend = () => {
        if (captionsEnabledRef.current && mountedRef.current) {
          try {
            rec.start();
          } catch {
            // ignore restart race
          }
        }
      };
      rec.start();
      speechRecRef.current = rec;
      captionsEnabledRef.current = true;
      setCaptionsEnabled(true);
    } catch {
      setMediaError('Could not start live captions on this device.');
    }
  }, [stopCaptions]);

  const toggleMirrorLocalVideo = useCallback(() => {
    setMirrorLocalVideo((prev) => !prev);
  }, []);

  const sendSignal = useCallback(
    async (
      type: LiveSignalType,
      payload: any,
      targetUserId?: string,
      opts?: { unreliable?: boolean; livekitOnly?: boolean }
    ) => {
      const lk = livekitRoomRef.current;
      let lkSent = false;
      if (lk && lk.state === 'connected') {
        try {
          const encoded = new TextEncoder().encode(
            JSON.stringify({
              id: `lk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type,
              fromId: userId,
              fromName: userName,
              targetUserId,
              payload,
              ts: Date.now(),
            })
          );
          await lk.localParticipant.publishData(encoded, { reliable: !opts?.unreliable });
          lkSent = true;
        } catch {
          // Fall through to HTTP signaling if allowed
        }
      }
      if (opts?.livekitOnly || type === 'wb_presence') {
        return lkSent ? { ok: true } : { ok: false, error: 'LiveKit DataChannel unavailable' };
      }
      if (!signalingRef.current) {
        return lkSent ? { ok: true } : { ok: false, error: 'Not connected to classroom signaling.' };
      }
      const res = await signalingRef.current.sendSignal(type, payload, targetUserId);
      return res?.ok ? res : lkSent ? { ok: true } : res;
    },
    [userId, userName]
  );

  const clearMediaError = useCallback(() => setMediaError(null), []);

  const retryMedia = useCallback(async () => {
    if (roleRef.current === 'student') return;
    setMediaError(null);
    const lk = livekitRoomRef.current;
    if (lk) {
      if (!canPublishAudioRef.current) {
        setMediaError('Audio publishing denied by your session. Please sign in again as Teacher.');
        return;
      }
      try {
        await enableLiveKitMicrophone(lk, selectedAudioIdRef.current || undefined);
        if (initialVideoEnabled || camEnabledRef.current) {
          await lk.localParticipant.setCameraEnabled(true).catch((err: any) => {
            setMediaError(formatMediaError(err, 'camera'));
          });
        }
        syncLiveKitLocalTracks(lk);
        return;
      } catch (err: any) {
        setMediaError(formatMediaError(err, 'microphone'));
        return;
      }
    }
    await initializeLocalMedia(true, initialVideoEnabled || camEnabledRef.current);
  }, [enableLiveKitMicrophone, initialVideoEnabled, initializeLocalMedia, syncLiveKitLocalTracks]);

  const setRemoteAudioOutput = useCallback((muted: boolean, volume: number) => {
    const safeVol = Math.max(0, Math.min(1, volume));
    remoteAudioMutedRef.current = muted;
    remoteAudioVolumeRef.current = safeVol;
    lkAudioElementsRef.current.forEach((el) => {
      el.muted = muted;
      el.volume = safeVol;
      if (!muted && el.paused && el.srcObject) {
        el.play()
          .then(() => {
            if (mountedRef.current) setAudioPlaybackBlocked(false);
          })
          .catch(() => {});
      }
    });
  }, []);

  const unlockAudio = useCallback(async () => {
    const lk = livekitRoomRef.current;
    let blocked = false;
    if (lk && typeof lk.startAudio === 'function') {
      try {
        await lk.startAudio();
        blocked = !lk.canPlaybackAudio;
      } catch {
        blocked = true;
      }
    }
    const playPromises: Promise<void>[] = [];
    lkAudioElementsRef.current.forEach((el) => {
      el.muted = remoteAudioMutedRef.current;
      el.volume = Math.max(0, Math.min(1, remoteAudioVolumeRef.current));
      if (!el.muted) {
        playPromises.push(
          el.play().catch((err: any) => {
            if (err?.name === 'NotAllowedError') blocked = true;
          })
        );
      }
    });
    if (playPromises.length > 0) {
      await Promise.allSettled(playPromises);
    }
    if (mountedRef.current) setAudioPlaybackBlocked(blocked);
  }, []);

  const canSwitchCamera = devices.videoInputs.length >= 2 || isLikelyMobileDevice();

  return {
    microphoneEnabled,
    cameraEnabled,
    cameraFacingMode,
    mirrorLocalVideo,
    screenShareEnabled,
    audioOutputDevice,
    selectedAudioInputId,
    selectedVideoInputId,
    videoQuality,
    connectionState,
    connectionStats,
    transportMode,
    livekitRoom,
    builtInTurn,
    localStream,
    screenStream,
    remotePeers,
    activeSpeakerId,
    localAudioLevel,
    devices,
    mediaError,
    isInitializing,
    isSwitchingCamera,
    captionsEnabled,
    captionsText,
    captionsSupported,
    canSwitchCamera,
    toggleMicrophone,
    forceMute,
    toggleCamera,
    switchCamera,
    setVideoQualityPreset,
    setAudioOutput,
    setAudioInput,
    setVideoInput,
    toggleScreenShare,
    toggleCaptions,
    toggleMirrorLocalVideo,
    sendSignal,
    clearMediaError,
    retryMedia,
    unlockAudio,
    setRemoteAudioOutput,
    audioPlaybackBlocked,
    hasRemoteAudioTrack,
    teacherAudioLive,
    canPublishAudio,
    cleanupAll,
  };
}
