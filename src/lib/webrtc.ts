// EduNova Live Classroom - WebRTC & Media Engine
// Provides genuine camera/mic capture, safe front/rear camera switching, audio level metering,
// audio output device routing (setSinkId), screen sharing, binary MediaRecorder recording,
// real peer-to-peer RTCPeerConnection signaling, and human-readable media error handling.

import type { VideoQualityPreset } from '../types';

export type LiveSignalType =
  | 'offer'
  | 'answer'
  | 'candidate'
  | 'peer_joined'
  | 'peer_left'
  | 'stream_state'
  | 'reaction'
  | 'remove_participant'
  | 'hand_raise'
  | 'hand_response'
  | 'question_presented'
  | 'question_created'
  | 'question_updated'
  | 'reactions_cleared'
  | 'chat_message'
  | 'class_state_changed'
  | 'poll_updated'
  | 'poll_deleted'
  | 'poll_voted'
  | 'wb_presence'
  | 'wb_sync';

export interface MediaDeviceCheckResult {
  hasCamera: boolean;
  hasMicrophone: boolean;
  cameraLabel?: string;
  microphoneLabel?: string;
  videoInputs: MediaDeviceInfo[];
  audioInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  supportsAudioOutputSelection: boolean;
}

export interface VideoQualityConfig {
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  frameRate: number;
}

export const VIDEO_QUALITY_PRESETS: Record<VideoQualityPreset, VideoQualityConfig> = {
  auto: { label: 'Auto (Adaptive)', shortLabel: 'Auto', width: 1280, height: 720, frameRate: 30 },
  'audio-board': { label: 'Audio + Board', shortLabel: 'Board', width: 320, height: 180, frameRate: 10 },
  '720p': { label: 'HD (720p)', shortLabel: '720p', width: 1280, height: 720, frameRate: 30 },
  '480p': { label: 'Standard (480p)', shortLabel: '480p', width: 854, height: 480, frameRate: 24 },
  '360p': { label: 'Data Saver (360p)', shortLabel: '360p', width: 640, height: 360, frameRate: 20 },
  '240p': { label: 'Ultra Low (240p)', shortLabel: '240p', width: 426, height: 240, frameRate: 15 },
};

// Map raw DOMException / browser media errors into actionable human messages
export function formatMediaError(err: any, deviceType: 'microphone' | 'camera' | 'screen' | 'media'): string {
  const name = err?.name || '';
  const target =
    deviceType === 'microphone'
      ? 'Microphone'
      : deviceType === 'camera'
      ? 'Camera'
      : deviceType === 'screen'
      ? 'Screen sharing'
      : 'Camera / Microphone';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (deviceType === 'screen') return 'Screen sharing permission was cancelled or denied.';
    return `${target} permission was denied. Enable access in your browser site settings and tap Retry.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${target.toLowerCase()} device was found on this device.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${target} is already in use by another app or tab. Close it and tap Retry.`;
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return `The selected ${target.toLowerCase()} does not support the requested quality or facing mode.`;
  }
  if (name === 'AbortError') {
    return `${target} startup was interrupted. Please try again.`;
  }
  if (name === 'SecurityError') {
    return `${target} requires a secure (HTTPS) connection.`;
  }
  return err?.message || `Unable to access ${target.toLowerCase()}. Please check permissions and retry.`;
}

// Check if browser supports setSinkId for audio output routing
export function supportsSetSinkId(): boolean {
  if (typeof HTMLMediaElement === 'undefined') return false;
  return typeof (HTMLMediaElement.prototype as any).setSinkId === 'function';
}

// Apply audio output device to a video/audio element
export async function applyAudioOutputDevice(
  element: HTMLMediaElement | null,
  deviceId: string
): Promise<boolean> {
  if (!element || !supportsSetSinkId()) return false;
  try {
    await (element as any).setSinkId(deviceId);
    return true;
  } catch (err) {
    console.warn('setSinkId failed:', err);
    return false;
  }
}

// 1. Check Available Media Devices (input + output)
export async function checkMediaDevices(): Promise<MediaDeviceCheckResult> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return {
      hasCamera: false,
      hasMicrophone: false,
      videoInputs: [],
      audioInputs: [],
      audioOutputs: [],
      supportsAudioOutputSelection: false,
    };
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter((d) => d.kind === 'videoinput');
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');

    return {
      hasCamera: videoInputs.length > 0,
      hasMicrophone: audioInputs.length > 0,
      cameraLabel: videoInputs[0]?.label || undefined,
      microphoneLabel: audioInputs[0]?.label || undefined,
      videoInputs,
      audioInputs,
      audioOutputs,
      supportsAudioOutputSelection: supportsSetSinkId() && audioOutputs.length > 0,
    };
  } catch (err) {
    console.warn('Error enumerating devices:', err);
    return {
      hasCamera: false,
      hasMicrophone: false,
      videoInputs: [],
      audioInputs: [],
      audioOutputs: [],
      supportsAudioOutputSelection: false,
    };
  }
}

export function buildVideoConstraints(options: {
  facingMode?: 'user' | 'environment';
  deviceId?: string;
  quality?: VideoQualityPreset;
}): MediaTrackConstraints {
  const q = VIDEO_QUALITY_PRESETS[options.quality || 'auto'];
  const constraints: MediaTrackConstraints = {
    width: { ideal: q.width },
    height: { ideal: q.height },
    frameRate: { ideal: q.frameRate, max: 30 },
  };
  if (options.deviceId) {
    constraints.deviceId = { exact: options.deviceId };
  } else {
    constraints.facingMode = { ideal: options.facingMode || 'user' };
  }
  return constraints;
}

export function buildAudioConstraints(deviceId?: string): MediaTrackConstraints {
  const constraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: { ideal: 1 },
  };
  if (deviceId) {
    constraints.deviceId = { exact: deviceId };
  }
  return constraints;
}

// 2. Request Local Audio-only or Video-only Track (used for safe re-acquisition & switching)
export async function acquireAudioTrack(deviceId?: string): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Microphone access is not supported in this browser.');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(deviceId),
      video: false,
    });
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error('No audio track returned by microphone.');
    return track;
  } catch (err) {
    // Fallback without strict deviceId if device was unplugged
    if (deviceId) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(),
          video: false,
        });
        const track = stream.getAudioTracks()[0];
        if (!track) throw new Error('No audio track returned by microphone.');
        return track;
      } catch {
        // Fall through to bare { audio: true } fallback below
      }
    }
    // Final fallback for mobile/WebView browsers that reject specific audio constraints
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('No audio track returned by microphone.');
      return track;
    } catch {
      throw err;
    }
  }
}

export async function acquireVideoTrack(options: {
  facingMode?: 'user' | 'environment';
  deviceId?: string;
  quality?: VideoQualityPreset;
  strictFacingMode?: boolean;
}): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Camera access is not supported in this browser.');
  }
  const q = VIDEO_QUALITY_PRESETS[options.quality || 'auto'];
  const constraints: MediaTrackConstraints = {
    width: { ideal: q.width },
    height: { ideal: q.height },
    frameRate: { ideal: q.frameRate, max: 30 },
  };
  if (options.deviceId) {
    constraints.deviceId = { exact: options.deviceId };
  } else if (options.facingMode) {
    constraints.facingMode = options.strictFacingMode
      ? { exact: options.facingMode }
      : { ideal: options.facingMode };
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: constraints,
    audio: false,
  });
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error('No video track returned by camera.');
  return track;
}

// 3. Request Local Camera & Mic Stream
export async function getLocalUserMedia(options: {
  video: boolean;
  audio: boolean;
  facingMode?: 'user' | 'environment';
  quality?: VideoQualityPreset;
  audioDeviceId?: string;
  videoDeviceId?: string;
}): Promise<MediaStream | null> {
  if (!options.video && !options.audio) return new MediaStream();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('WebRTC mediaDevices is not supported in this browser.');
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: options.video
        ? buildVideoConstraints({
            facingMode: options.facingMode || 'user',
            deviceId: options.videoDeviceId,
            quality: options.quality || 'auto',
          })
        : false,
      audio: options.audio ? buildAudioConstraints(options.audioDeviceId) : false,
    });
    return stream;
  } catch (err: any) {
    console.warn('getUserMedia error:', err);
    // Graceful partial capture: if both requested and camera failed, still capture mic
    if (options.video && options.audio) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(options.audioDeviceId),
          video: false,
        });
      } catch {
        // Or try video-only if mic failed
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraints({
              facingMode: options.facingMode || 'user',
              quality: options.quality || 'auto',
            }),
            audio: false,
          });
        } catch {
          throw err;
        }
      }
    }
    throw err;
  }
}

// 4. Request Screen Sharing Stream
export async function getLocalDisplayMedia(): Promise<MediaStream> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    throw new Error('Screen sharing is not supported by your browser or device.');
  }
  return await navigator.mediaDevices.getDisplayMedia({
    video: {
      cursor: 'always',
      frameRate: { ideal: 15, max: 30 },
    } as any,
    audio: true,
  });
}

// 5. Microphone Audio Meter (using Web Audio API RMS speech amplitude)
export function createAudioMeter(
  stream: MediaStream,
  onVolumeChange: (volumePercent: number) => void
): { stop: () => void } {
  try {
    const audioTracks = stream ? stream.getAudioTracks().filter((t) => t.readyState === 'live') : [];
    if (audioTracks.length === 0) return { stop: () => {} };
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return { stop: () => {} };

    const audioContext = new AudioContextClass();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
    const resumeOnGesture = () => {
      if (audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
    window.addEventListener('keydown', resumeOnGesture, { passive: true });

    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.45;

    const source = audioContext.createMediaStreamSource(new MediaStream(audioTracks));
    source.connect(analyser);

    const timeData = new Uint8Array(analyser.fftSize);
    let isRunning = true;
    let animFrameId: number;

    const checkVolume = () => {
      if (!isRunning) return;
      if (audioContext.state === 'running') {
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        // Scale human speech RMS (typically 0.02 - 0.25) cleanly onto 0 - 100
        const volumePercent = Math.min(100, Math.round(rms * 360));
        onVolumeChange(volumePercent);
      } else {
        onVolumeChange(0);
      }

      animFrameId = requestAnimationFrame(checkVolume);
    };

    animFrameId = requestAnimationFrame(checkVolume);

    return {
      stop: () => {
        isRunning = false;
        cancelAnimationFrame(animFrameId);
        window.removeEventListener('pointerdown', resumeOnGesture);
        window.removeEventListener('keydown', resumeOnGesture);
        try {
          source.disconnect();
          analyser.disconnect();
          audioContext.close().catch(() => {});
        } catch {
          // ignore
        }
      },
    };
  } catch (e) {
    console.warn('Audio meter init notice:', e);
    return { stop: () => {} };
  }
}

// 6. Play Speaker Test Tone (optionally routed to a selected audio output device)
export async function playSpeakerTestTone(sinkId?: string): Promise<void> {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    if (sinkId && typeof (ctx as any).setSinkId === 'function') {
      try {
        await (ctx as any).setSinkId(sinkId);
      } catch {
        // fallback to default output
      }
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5 chime
    osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.16); // E5 chime
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.75);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.75);
    setTimeout(() => ctx.close().catch(() => {}), 900);
  } catch (err) {
    console.warn('Speaker test tone notice:', err);
  }
}

// 7. MediaRecorder Classroom Video Recording
export class ClassroomRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private isRecording = false;
  private mimeType = 'video/webm';

  public start(stream: MediaStream): boolean {
    try {
      this.recordedChunks = [];
      const liveAudioCount = stream.getAudioTracks().filter((t) => t.readyState === 'live').length;
      if (liveAudioCount === 0) {
        console.warn('ClassroomRecorder: starting without a live audio track.');
      }
      const candidates = liveAudioCount > 0
        ? [
            'video/webm;codecs=vp8,opus',
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=h264,opus',
            'video/webm',
            'video/mp4',
          ]
        : [
            'video/webm;codecs=vp8',
            'video/webm;codecs=vp9',
            'video/webm',
            'video/mp4',
          ];
      const supported = candidates.find(
        (c) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)
      );
      this.mimeType = supported || '';

      const options: MediaRecorderOptions = supported
        ? { mimeType: supported, videoBitsPerSecond: 2_200_000, audioBitsPerSecond: 128_000 }
        : { videoBitsPerSecond: 2_200_000, audioBitsPerSecond: 128_000 };
      this.mediaRecorder = new MediaRecorder(stream, options);

      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this.recordedChunks.push(event.data);
        }
      };

      this.mediaRecorder.start(1000);
      this.isRecording = true;
      return true;
    } catch (err) {
      console.error('Failed to start ClassroomRecorder:', err);
      return false;
    }
  }

  public stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || !this.isRecording) {
        resolve(null);
        return;
      }

      const mr = this.mediaRecorder;
      let settled = false;
      const finalize = () => {
        if (settled) return;
        settled = true;
        const type = (mr.mimeType || this.mimeType || 'video/webm').split(';')[0];
        const chunks = this.recordedChunks;
        this.isRecording = false;
        this.mediaRecorder = null;
        this.recordedChunks = [];
        if (chunks.length === 0) {
          resolve(null);
          return;
        }
        resolve(new Blob(chunks, { type }));
      };

      mr.onstop = finalize;
      mr.onerror = finalize;

      // Safety timeout long enough for mobile encoders to flush the final audio/video chunk
      const safetyTimer = setTimeout(finalize, 3600);
      const safeFinalize = () => {
        clearTimeout(safetyTimer);
        finalize();
      };
      mr.onstop = safeFinalize;
      mr.onerror = safeFinalize;

      try {
        if (mr.state === 'recording' && typeof mr.requestData === 'function') {
          mr.requestData();
        }
      } catch {
        // ignore
      }

      try {
        if (mr.state !== 'inactive') {
          mr.stop();
        } else {
          safeFinalize();
        }
      } catch {
        safeFinalize();
      }
    });
  }

  public getStatus(): boolean {
    return this.isRecording;
  }
}

export interface SignalingPeerInfo {
  userId: string;
  userName: string;
  role: string;
  isMuted?: boolean;
  hasVideo?: boolean;
  isScreenSharing?: boolean;
}

export interface IncomingSignal {
  id: string;
  roomId: string;
  fromUserId: string;
  fromUserName: string;
  targetUserId?: string;
  type: LiveSignalType;
  payload: any;
  timestamp: number;
}

// 8. WebRTC Peer Signaling Client (with reconnection status & deduplication)
export class WebRTCRoomSignaling {
  private roomId: string;
  private userId: string;
  private userName: string;
  private role: string;
  private polling = false;
  private pollTimer: any = null;
  private lastSignalTimestamp = 0;
  private seenIds = new Set<string>();
  private consecutiveFailures = 0;
  private onSignalCallback: (signal: IncomingSignal) => void;
  private onPeersCallback: (peers: SignalingPeerInfo[]) => void;
  private onConnectivityChange?: (status: 'connected' | 'reconnecting' | 'disconnected') => void;

  constructor(
    roomId: string,
    userId: string,
    userName: string,
    role: string,
    onSignal: (signal: IncomingSignal) => void,
    onPeers: (peers: SignalingPeerInfo[]) => void,
    onConnectivityChange?: (status: 'connected' | 'reconnecting' | 'disconnected') => void
  ) {
    this.roomId = roomId;
    this.userId = userId;
    this.userName = userName;
    this.role = role;
    this.onSignalCallback = onSignal;
    this.onPeersCallback = onPeers;
    this.onConnectivityChange = onConnectivityChange;
  }

  public start(): void {
    if (this.polling) return;
    this.polling = true;
    this.lastSignalTimestamp = Date.now() - 8000;
    this.consecutiveFailures = 0;

    // Initial join announcement
    this.sendSignal('peer_joined', { role: this.role, joinedAt: Date.now() });

    const runPoll = async () => {
      if (!this.polling) return;
      try {
        const res = await fetch(
          `/api/live/signal/poll?roomId=${encodeURIComponent(this.roomId)}&userId=${encodeURIComponent(
            this.userId
          )}&since=${this.lastSignalTimestamp}`
        );
        if (!res.ok) throw new Error(`Poll HTTP ${res.status}`);
        const data = await res.json();

        if (this.consecutiveFailures > 0) {
          this.consecutiveFailures = 0;
          this.onConnectivityChange?.('connected');
        } else {
          this.onConnectivityChange?.('connected');
        }

        if (Array.isArray(data.activePeers)) {
          this.onPeersCallback(data.activePeers);
        }

        if (Array.isArray(data.signals) && data.signals.length > 0) {
          for (const s of data.signals as IncomingSignal[]) {
            if (this.seenIds.has(s.id)) continue;
            this.seenIds.add(s.id);
            if (this.seenIds.size > 500) {
              const first = this.seenIds.values().next().value;
              if (first) this.seenIds.delete(first);
            }
            if (s.timestamp > this.lastSignalTimestamp) {
              this.lastSignalTimestamp = s.timestamp;
            }
            this.onSignalCallback(s);
          }
        }
      } catch {
        this.consecutiveFailures += 1;
        if (this.consecutiveFailures >= 6) {
          this.onConnectivityChange?.('disconnected');
        } else if (this.consecutiveFailures >= 2) {
          this.onConnectivityChange?.('reconnecting');
        }
      } finally {
        if (this.polling) {
          const delay = this.consecutiveFailures > 0 ? Math.min(4000, 1200 * this.consecutiveFailures) : 1100;
          this.pollTimer = setTimeout(runPoll, delay);
        }
      }
    };

    runPoll();
  }

  public async sendSignal(
    type: LiveSignalType,
    payload: any,
    targetUserId?: string
  ): Promise<{ ok: boolean; status?: number; error?: string }> {
    try {
      let token = '';
      try {
        token = localStorage.getItem('edunova_session_token') || '';
      } catch {
        token = '';
      }
      const res = await fetch('/api/live/signal/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          roomId: this.roomId,
          fromUserId: this.userId,
          fromUserName: this.userName,
          targetUserId,
          type,
          payload,
          role: this.role,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { ok: false, status: res.status, error: err?.error || 'Signal failed' };
      }
      return { ok: true, status: res.status };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Network error' };
    }
  }

  public stop(): void {
    if (!this.polling) return;
    this.polling = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.sendSignal('peer_left', {});
  }
}

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
