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
  type LocalVideoTrack,
  type RemoteParticipant,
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
    targetUserId?: string
  ) => Promise<{ ok: boolean; status?: number; error?: string }>;
  clearMediaError: () => void;
  retryMedia: () => Promise<void>;
  unlockAudio: () => Promise<void>;
  audioPlaybackBlocked: boolean;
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
    onSignalEvent,
    onMediaStateChange,
  } = options;

  // Callback refs to keep effects stable
  const onSignalEventRef = useRef(onSignalEvent);
  const onMediaStateChangeRef = useRef(onMediaStateChange);
  const roleRef = useRef(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);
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
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionsText, setCaptionsText] = useState('');
  const captionsSupported = Boolean(getSpeechRecognitionCtor());

  // Core mutable refs (never suffer from stale closures)
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remotePeersMapRef = useRef<Map<string, RemotePeerStream>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceRestartTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const iceRestartAttemptsRef = useRef<Map<string, number>>(new Map());
  const prevStatsRef = useRef<Map<string, { bytesReceived: number; timestamp: number }>>(new Map());
  const audioMeterRef = useRef<{ stop: () => void } | null>(null);
  const signalingRef = useRef<WebRTCRoomSignaling | null>(null);
  const speechRecRef = useRef<any>(null);
  const statsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const adaptiveAppliedRef = useRef<'high' | 'low'>('high');
  const activeSignalStatusRef = useRef<'connected' | 'reconnecting' | 'disconnected'>('connected');
  const livekitRoomRef = useRef<Room | null>(null);
  const transportModeRef = useRef<'livekit' | 'webrtc_p2p'>('webrtc_p2p');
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
    signalingRef.current?.sendSignal('stream_state', {
      isMuted: state.isMuted,
      hasVideo: state.hasVideo,
      isScreenSharing: state.isScreenSharing,
      facingMode: state.facingMode,
    });
  }, []);

  const syncRemotePeersState = useCallback(() => {
    if (!mountedRef.current) return;
    setRemotePeers(Array.from(remotePeersMapRef.current.values()));
  }, []);

  const syncLiveKitParticipants = useCallback((room: Room) => {
    if (!mountedRef.current) return;
    const nextPeers: RemotePeerStream[] = [];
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
      if (micPub?.track?.mediaStreamTrack && !micPub.isMuted) {
        tracks.push(micPub.track.mediaStreamTrack);
        isMuted = false;
      }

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

      const screenAudioPub = p.getTrackPublication(Track.Source.ScreenShareAudio);
      if (screenAudioPub?.track?.mediaStreamTrack && !screenAudioPub.isMuted) {
        tracks.push(screenAudioPub.track.mediaStreamTrack);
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

    // Prune participants that left LiveKit
    const activeIds = new Set(nextPeers.map((p) => p.userId));
    Array.from(remotePeersMapRef.current.keys()).forEach((id) => {
      if (!activeIds.has(id)) remotePeersMapRef.current.delete(id);
    });
    setRemotePeers(nextPeers);
  }, []);

  const rebuildLocalStreamState = useCallback(() => {
    const tracks: MediaStreamTrack[] = [];
    if (isLiveTrack(audioTrackRef.current)) tracks.push(audioTrackRef.current);
    if (isLiveTrack(cameraTrackRef.current)) tracks.push(cameraTrackRef.current);
    const stream = new MediaStream(tracks);
    localStreamRef.current = stream;
    if (mountedRef.current) {
      setLocalStream(stream);
    }
    return stream;
  }, []);

  const restartAudioMeter = useCallback(() => {
    if (audioMeterRef.current) {
      audioMeterRef.current.stop();
      audioMeterRef.current = null;
    }
    const track = audioTrackRef.current;
    if (!isLiveTrack(track) || !track.enabled || !micEnabledRef.current) {
      if (mountedRef.current) setLocalAudioLevel(0);
      setActiveSpeakerId((prev) => (prev === userId ? null : prev));
      return;
    }
    const meterStream = new MediaStream([track]);
    audioMeterRef.current = createAudioMeter(meterStream, (vol) => {
      if (!mountedRef.current) return;
      setLocalAudioLevel(vol);
      if (vol > 18) {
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

      audioTrackRef.current = micPub?.track?.mediaStreamTrack || null;
      cameraTrackRef.current = camPub?.track?.mediaStreamTrack || null;

      const micOn = Boolean(micPub && !micPub.isMuted && isLiveTrack(audioTrackRef.current));
      const camOn = Boolean(camPub && !camPub.isMuted && isLiveTrack(cameraTrackRef.current));
      const screenOn = Boolean(screenPub && !screenPub.isMuted && screenPub.track?.mediaStreamTrack);

      micEnabledRef.current = micOn;
      camEnabledRef.current = camOn;
      screenEnabledRef.current = screenOn;

      if (screenOn && screenPub?.track?.mediaStreamTrack) {
        const sStream = new MediaStream([screenPub.track.mediaStreamTrack]);
        screenStreamRef.current = sStream;
        if (mountedRef.current) setScreenStream(sStream);
      } else {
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
        iceCandidatePoolSize: 4,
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
        attachStream.addTrack(activeVideo);
        pc.addTrack(activeVideo, attachStream);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && signalingRef.current) {
          signalingRef.current.sendSignal('candidate', event.candidate.toJSON(), peerId);
        }
      };

      pc.ontrack = (event) => {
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
      try {
        lk.removeAllListeners();
        void lk.disconnect();
      } catch {
        // ignore
      }
    }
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

    if (mountedRef.current) {
      setLocalStream(null);
      setScreenStream(null);
      setRemotePeers([]);
      setMicrophoneEnabled(false);
      setCameraEnabled(false);
      setScreenShareEnabled(false);
      setLocalAudioLevel(0);
      setActiveSpeakerId(null);
      setCaptionsText('');
      setTransportMode('webrtc_p2p');
      setBuiltInTurn(false);
    }
  }, [stopCaptions]);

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
    if (!mountedRef.current) return;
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
      connStateRef.current = 'EXCELLENT';
      setConnectionState('EXCELLENT');
      setConnectionStats({
        state: 'EXCELLENT',
        rttMs: null,
        packetLossPct: null,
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
    let totalLost = 0;
    let totalReceived = 0;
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
          let tsNow = 0;

          report.forEach((stat: any) => {
            if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && typeof stat.currentRoundTripTime === 'number') {
              const rtt = Math.round(stat.currentRoundTripTime * 1000);
              maxRttMs = maxRttMs === null ? rtt : Math.max(maxRttMs, rtt);
            }
            if (stat.type === 'inbound-rtp' && !stat.isRemote) {
              if (typeof stat.packetsLost === 'number') totalLost += Math.max(0, stat.packetsLost);
              if (typeof stat.packetsReceived === 'number') totalReceived += Math.max(0, stat.packetsReceived);
              if (typeof stat.bytesReceived === 'number') {
                bytesNow += stat.bytesReceived;
                tsNow = Math.max(tsNow, stat.timestamp || Date.now());
              }
              if (stat.kind === 'video' && stat.frameWidth && stat.frameHeight) {
                resolution = `${stat.frameWidth}x${stat.frameHeight}`;
              }
            }
          });

          if (bytesNow > 0 && tsNow > 0) {
            const prev = prevStatsRef.current.get(peerId);
            if (prev && tsNow > prev.timestamp) {
              const dtSec = (tsNow - prev.timestamp) / 1000;
              if (dtSec > 0) {
                totalBitrateKbps += Math.round(((bytesNow - prev.bytesReceived) * 8) / 1000 / dtSec);
                hasBitrate = true;
              }
            }
            prevStatsRef.current.set(peerId, { bytesReceived: bytesNow, timestamp: tsNow });
          }
        } catch {
          // ignore transient getStats errors
        }
      })
    );

    const lossPct =
      totalReceived + totalLost > 0
        ? Math.round((totalLost / (totalReceived + totalLost)) * 1000) / 10
        : null;

    let nextState: LiveConnectionState = 'GOOD';
    if (anyReconnecting && maxRttMs === null) {
      nextState = 'RECONNECTING';
    } else if ((maxRttMs !== null && maxRttMs > 320) || (lossPct !== null && lossPct > 6)) {
      nextState = 'POOR';
    } else if ((maxRttMs !== null && maxRttMs < 110) && (lossPct === null || lossPct < 1.5)) {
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
        rttMs: maxRttMs,
        packetLossPct: lossPct,
        bitrateKbps: hasBitrate ? Math.max(0, totalBitrateKbps) : null,
        resolution,
        activePeers: pcs.length,
        engine: 'WebRTC P2P Mesh',
      });
    }

    // Adaptive quality when set to Auto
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

      // Forward classroom events (reactions, mute_request, mute_all, remove_participant, hand_raise, hand_response)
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
        let sessionTok = '';
        try {
          sessionTok = localStorage.getItem('edunova_session_token') || '';
        } catch {
          sessionTok = '';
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
        if (
          mountedRef.current &&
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
            videoCaptureDefaults: {
              facingMode: facingModeRef.current,
              resolution: VideoPresets.h720.resolution,
            },
            publishDefaults: {
              simulcast: true,
              dtx: true,
              red: true,
              videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360, VideoPresets.h720],
            },
          });

          const mapLkQuality = (q: ConnectionQuality): LiveConnectionState => {
            if (q === ConnectionQuality.Excellent) return 'EXCELLENT';
            if (q === ConnectionQuality.Good) return 'GOOD';
            if (q === ConnectionQuality.Poor) return 'POOR';
            return 'RECONNECTING';
          };

          room.on(RoomEvent.ParticipantConnected, () => syncLiveKitParticipants(room));
          room.on(RoomEvent.ParticipantDisconnected, () => syncLiveKitParticipants(room));
          room.on(RoomEvent.TrackSubscribed, () => syncLiveKitParticipants(room));
          room.on(RoomEvent.TrackUnsubscribed, () => syncLiveKitParticipants(room));
          room.on(RoomEvent.TrackMuted, () => {
            syncLiveKitParticipants(room);
            syncLiveKitLocalTracks(room);
          });
          room.on(RoomEvent.TrackUnmuted, () => {
            syncLiveKitParticipants(room);
            syncLiveKitLocalTracks(room);
          });
          room.on(RoomEvent.LocalTrackPublished, () => syncLiveKitLocalTracks(room));
          room.on(RoomEvent.LocalTrackUnpublished, () => syncLiveKitLocalTracks(room));
          room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
            if (!mountedRef.current) return;
            setActiveSpeakerId(speakers[0]?.identity || null);
          });
          room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
            if (!mountedRef.current || participant !== room.localParticipant) return;
            const mapped = mapLkQuality(quality);
            connStateRef.current = mapped;
            setConnectionState(mapped);
            setConnectionStats((prev) => ({ ...prev, state: mapped }));
          });
          room.on(RoomEvent.Reconnecting, () => {
            if (!mountedRef.current) return;
            connStateRef.current = 'RECONNECTING';
            setConnectionState('RECONNECTING');
            setConnectionStats((prev) => ({ ...prev, state: 'RECONNECTING' }));
          });
          room.on(RoomEvent.Reconnected, () => {
            if (!mountedRef.current) return;
            connStateRef.current = 'EXCELLENT';
            setConnectionState('EXCELLENT');
            setConnectionStats((prev) => ({ ...prev, state: 'EXCELLENT' }));
            syncLiveKitParticipants(room);
          });
          room.on(RoomEvent.Disconnected, () => {
            if (!mountedRef.current) return;
            connStateRef.current = 'DISCONNECTED';
            setConnectionState('DISCONNECTED');
          });
          room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
            if (!mountedRef.current) return;
            setAudioPlaybackBlocked(!room.canPlaybackAudio);
          });

          await room.connect(tokenData.livekitUrl, tokenData.token);
          if (!mountedRef.current) {
            void room.disconnect();
            return;
          }

          livekitRoomRef.current = room;
          transportModeRef.current = 'livekit';
          setTransportMode('livekit');
          setBuiltInTurn(Boolean(tokenData.builtInTurn ?? true));
          connectedViaLiveKit = true;

          // Attempt immediate audio unlock for LiveKit SFU subscribers
          if (typeof room.startAudio === 'function') {
            room.startAudio()
              .then(() => {
                if (mountedRef.current) setAudioPlaybackBlocked(!room.canPlaybackAudio);
              })
              .catch(() => {
                if (mountedRef.current) setAudioPlaybackBlocked(true);
              });
          } else {
            setAudioPlaybackBlocked(!room.canPlaybackAudio);
          }

          // Strictly only teacher/admin can publish audio/video (server token also enforces canPublish: false for students)
          const canPublishLocal = roleRef.current !== 'student' && tokenData?.permissions?.canPublishAudio !== false;
          if (canPublishLocal && initialAudioEnabled) {
            try {
              await room.localParticipant.setMicrophoneEnabled(true);
            } catch (err: any) {
              setMediaError(formatMediaError(err, 'microphone'));
            }
          }
          if (canPublishLocal && initialVideoEnabled && tokenData?.permissions?.canPublishVideo !== false) {
            try {
              await room.localParticipant.setCameraEnabled(true);
            } catch (err: any) {
              setMediaError(formatMediaError(err, 'camera'));
            }
          }

          if (roleRef.current !== 'student') {
            await refreshDevices();
          }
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
          statsIntervalRef.current = setInterval(() => {
            if (!mountedRef.current || !livekitRoomRef.current) return;
            const r = livekitRoomRef.current;
            const camTrack = cameraTrackRef.current;
            let res: string | null = null;
            if (isLiveTrack(camTrack)) {
              const s = camTrack.getSettings();
              if (s.width && s.height) res = `${s.width}x${s.height}`;
            }
            setConnectionStats((prev) => ({
              ...prev,
              state: connStateRef.current,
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
        transportModeRef.current = 'webrtc_p2p';
        if (mountedRef.current) {
          setTransportMode('webrtc_p2p');
          setBuiltInTurn(false);
          setIsInitializing(false);
        }
      }

      if (!connectedViaLiveKit && mountedRef.current) {
        await initializeLocalMedia(initialAudioEnabled, initialVideoEnabled);
        if (mountedRef.current) {
          sig.start();
          sampleStats();
          statsIntervalRef.current = setInterval(sampleStats, 3000);
        }
      }
    })();

    const handleDeviceChange = () => {
      refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      mountedRef.current = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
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
        await lk.localParticipant.setMicrophoneEnabled(nextOn);
        syncLiveKitLocalTracks(lk);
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
  }, [emitMediaState, rebuildLocalStreamState, refreshDevices, replaceTrackOnPeers, restartAudioMeter]);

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
    setAudioOutputDevice(deviceId);
    const lk = livekitRoomRef.current;
    if (lk && deviceId) {
      void lk.switchActiveDevice('audiooutput', deviceId).catch(() => {});
    }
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
        } catch (err: any) {
          setMediaError(formatMediaError(err, 'microphone'));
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
    [emitMediaState, rebuildLocalStreamState, replaceTrackOnPeers, restartAudioMeter]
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
    [emitMediaState, rebuildLocalStreamState, replaceTrackOnPeers]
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
  }, [emitMediaState, replaceTrackOnPeers, stopScreenShareInternal]);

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
    async (type: LiveSignalType, payload: any, targetUserId?: string) => {
      if (!signalingRef.current) return { ok: false, error: 'Not connected to classroom signaling.' };
      return await signalingRef.current.sendSignal(type, payload, targetUserId);
    },
    []
  );

  const clearMediaError = useCallback(() => setMediaError(null), []);

  const retryMedia = useCallback(async () => {
    if (roleRef.current === 'student') return;
    await initializeLocalMedia(true, initialVideoEnabled || camEnabledRef.current);
  }, [initialVideoEnabled, initializeLocalMedia]);

  const unlockAudio = useCallback(async () => {
    const lk = livekitRoomRef.current;
    if (lk && typeof lk.startAudio === 'function') {
      try {
        await lk.startAudio();
        if (mountedRef.current) setAudioPlaybackBlocked(!lk.canPlaybackAudio);
      } catch {
        if (mountedRef.current) setAudioPlaybackBlocked(true);
      }
    } else if (mountedRef.current) {
      setAudioPlaybackBlocked(false);
    }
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
    audioPlaybackBlocked,
    cleanupAll,
  };
}
