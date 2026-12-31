import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Wifi,
  Sparkles,
  ShieldCheck,
  Clock,
  Calendar,
  User,
  Radio,
  ArrowRight,
  AlertCircle,
  Play,
  RotateCcw,
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { LiveClass } from '../types';
import { useAuth } from '../context/AuthContext';
import {
  getLocalUserMedia,
  createAudioMeter,
  playSpeakerTestTone,
  checkMediaDevices,
} from '../lib/webrtc';
import {
  enterLiveFullscreenAndLandscape,
  exitLiveFullscreenAndLandscape,
} from '../lib/liveFullscreen';

interface LiveWaitingRoomModalProps {
  isOpen: boolean;
  liveClass: LiveClass;
  onClose: () => void;
  onEnterClassroom: (initialState: { audioEnabled: boolean; videoEnabled: boolean }) => void;
}

export const LiveWaitingRoomModal: React.FC<LiveWaitingRoomModalProps> = ({
  isOpen,
  liveClass,
  onClose,
  onEnterClassroom,
}) => {
  const { userProfile, currentUser, role, sessionToken } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';

  // Local live class dynamic state
  const [currentClassState, setCurrentClassState] = useState<LiveClass>(liveClass);

  // Device settings
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [speakerTesting, setSpeakerTesting] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [startingClass, setStartingClass] = useState(false);

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const audioMeterRef = useRef<{ stop: () => void } | null>(null);

  // 1. Real-time class status listener
  useEffect(() => {
    if (!isOpen || !liveClass.id) return;
    const unsub = onSnapshot(doc(db, 'liveClasses', liveClass.id), (docSnap) => {
      if (docSnap.exists()) {
        setCurrentClassState({ id: docSnap.id, ...(docSnap.data() as any) });
      }
    });
    return () => unsub();
  }, [isOpen, liveClass.id]);

  // 2. Camera & Mic initialization
  useEffect(() => {
    if (!isOpen) return;

    let activeStream: MediaStream | null = null;
    let isCancelled = false;

    async function initMedia() {
      try {
        setDeviceError(null);
        const stream = await getLocalUserMedia({ video: videoEnabled, audio: audioEnabled });
        if (isCancelled) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }

        activeStream = stream;
        setMediaStream(stream);

        if (videoPreviewRef.current && stream) {
          videoPreviewRef.current.srcObject = stream;
        }

        // Start mic meter if audio stream present
        if (stream && stream.getAudioTracks().length > 0) {
          audioMeterRef.current = createAudioMeter(stream, (vol) => {
            setAudioLevel(vol);
          });
        }
      } catch (err: any) {
        console.warn('Waiting room media init notice:', err);
        setDeviceError(
          err.message || 'Camera or microphone access was restricted. You can still enter in audio/view mode.'
        );
      }
    }

    initMedia();

    return () => {
      isCancelled = true;
      if (audioMeterRef.current) {
        audioMeterRef.current.stop();
        audioMeterRef.current = null;
      }
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [isOpen]);

  // Toggle Video track
  const toggleVideo = () => {
    if (mediaStream) {
      const videoTrack = mediaStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoEnabled;
        setVideoEnabled(!videoEnabled);
      } else if (!videoEnabled) {
        // Re-request stream with video
        getLocalUserMedia({ video: true, audio: audioEnabled })
          .then((s) => {
            if (videoPreviewRef.current && s) {
              videoPreviewRef.current.srcObject = s;
            }
            setMediaStream(s);
            setVideoEnabled(true);
          })
          .catch((e) => setDeviceError(e.message));
      }
    } else {
      setVideoEnabled(!videoEnabled);
    }
  };

  // Toggle Audio track
  const toggleAudio = () => {
    if (mediaStream) {
      const audioTrack = mediaStream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioEnabled;
        setAudioEnabled(!audioEnabled);
      }
    } else {
      setAudioEnabled(!audioEnabled);
    }
  };

  // Test Speaker Tone
  const handleTestSpeaker = () => {
    setSpeakerTesting(true);
    playSpeakerTestTone();
    setTimeout(() => {
      setSpeakerTesting(false);
    }, 1200);
  };

  // Clean and enter classroom
  const handleEnter = () => {
    // Enter fullscreen + landscape synchronously during user gesture
    void enterLiveFullscreenAndLandscape();
    // Release preview stream so classroom can acquire or inherit it
    if (audioMeterRef.current) {
      audioMeterRef.current.stop();
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
    }
    onEnterClassroom({ audioEnabled, videoEnabled });
  };

  // Teacher starts live class
  const handleTeacherStart = async () => {
    // Trigger fullscreen + landscape BEFORE any await so mobile browsers preserve the tap gesture
    void enterLiveFullscreenAndLandscape();
    try {
      setStartingClass(true);
      const nowIso = new Date().toISOString();
      const updatedPayload: Record<string, any> = {};
      for (const [k, v] of Object.entries({
        ...currentClassState,
        status: 'LIVE',
        actualStartedAt: nowIso,
        updatedAt: nowIso,
      })) {
        if (v !== undefined) updatedPayload[k] = v;
      }

      const token =
        sessionToken ||
        (() => {
          try {
            return localStorage.getItem('edunova_session_token') || '';
          } catch {
            return '';
          }
        })();
      const startRes = await fetch(`/api/classes/${encodeURIComponent(liveClass.id)}/start`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          role: role || 'teacher',
          userId: currentUser?.uid || userProfile?.id || '',
          userName: userProfile?.displayName || currentClassState.teacherName || 'Teacher',
          title: currentClassState.title,
          subjectName: currentClassState.subjectName,
          subjectId: currentClassState.subjectId,
          ...(currentClassState.subjectFolderId ? { subjectFolderId: currentClassState.subjectFolderId } : {}),
          ...(currentClassState.chapterFolderId ? { chapterFolderId: currentClassState.chapterFolderId } : {}),
          ...(currentClassState.chapterTitle ? { chapterTitle: currentClassState.chapterTitle } : {}),
          classLevel: currentClassState.classLevel,
          batchId: currentClassState.batchId,
          expectedDurationMinutes: currentClassState.expectedDurationMinutes,
          scheduledDate: currentClassState.scheduledDate,
          scheduledStartAt: currentClassState.scheduledStartAt,
        }),
      });
      if (!startRes.ok && !auth.currentUser) {
        const startErr = await startRes.json().catch(() => ({}));
        throw new Error(startErr?.error || 'Could not start live class.');
      }

      if (auth.currentUser) {
        await setDoc(doc(db, 'liveClasses', liveClass.id), updatedPayload, { merge: true }).catch(() => {});
      }

      handleEnter();
    } catch (err: any) {
      console.error('Failed to start class:', err);
      void exitLiveFullscreenAndLandscape();
      setDeviceError('Could not start live class: ' + (err.message || 'Permission denied'));
    } finally {
      setStartingClass(false);
    }
  };

  if (!isOpen) return null;

  const isLive = currentClassState.status === 'LIVE';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/88 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600/10 dark:bg-indigo-400/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Radio className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold tracking-wider uppercase text-indigo-600 dark:text-indigo-400">
                  EduNova Waiting Room
                </span>
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                    isLive
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {isLive ? 'Live Now' : 'Scheduled'}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate max-w-md">
                {currentClassState.title}
              </h2>
            </div>
          </div>
          <button
            onClick={() => {
              if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
              onClose();
            }}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Grid: Video Device Test + Class Details */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left Column: Camera Preview & Audio Controls (7 cols) */}
          <div className="md:col-span-7 flex flex-col gap-4">
            <div className="relative aspect-video bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 shadow-inner flex items-center justify-center group">
              <video
                ref={videoPreviewRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover transform -scale-x-100 transition-opacity duration-300 ${
                  videoEnabled ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {(!videoEnabled || !mediaStream) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-400 bg-slate-950/90">
                  <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center text-slate-500">
                    <User className="w-8 h-8" />
                  </div>
                  <p className="text-xs font-semibold">Camera is Turned Off</p>
                </div>
              )}

              {/* Floating Camera / Mic Toggle Overlay */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-slate-900/92 px-4 py-2 rounded-full border border-slate-700/60 shadow-lg">
                <button
                  type="button"
                  onClick={toggleAudio}
                  className={`p-2.5 rounded-full transition-all cursor-pointer ${
                    audioEnabled
                      ? 'bg-slate-800 text-white hover:bg-slate-700'
                      : 'bg-rose-500 text-white hover:bg-rose-600'
                  }`}
                  title={audioEnabled ? 'Mute Microphone' : 'Unmute Microphone'}
                >
                  {audioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={toggleVideo}
                  className={`p-2.5 rounded-full transition-all cursor-pointer ${
                    videoEnabled
                      ? 'bg-slate-800 text-white hover:bg-slate-700'
                      : 'bg-rose-500 text-white hover:bg-rose-600'
                  }`}
                  title={videoEnabled ? 'Turn Off Camera' : 'Turn On Camera'}
                >
                  {videoEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                </button>

                <div className="h-4 w-px bg-slate-700" />

                {/* Speaker Test Button */}
                <button
                  type="button"
                  onClick={handleTestSpeaker}
                  className={`p-2.5 rounded-full transition-all cursor-pointer ${
                    speakerTesting
                      ? 'bg-indigo-600 text-white animate-pulse'
                      : 'bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700'
                  }`}
                  title="Test Speakers"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Microphone Volume Meter */}
            <div className="bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex items-center gap-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                <Mic className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Microphone Level:</span>
              </div>
              <div className="flex-1 bg-slate-200 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-500 rounded-full transition-all duration-75"
                  style={{ width: `${Math.min(100, audioLevel)}%` }}
                />
              </div>
              <span className="text-[11px] font-mono text-slate-400 min-w-8 text-right">
                {Math.round(audioLevel)}%
              </span>
            </div>

            {deviceError && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs border border-amber-200 dark:border-amber-800/60">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{deviceError}</span>
              </div>
            )}
          </div>

          {/* Right Column: Class Metadata & Entry Button (5 cols) */}
          <div className="md:col-span-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">
                    {currentClassState.subjectName}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 font-bold text-slate-700 dark:text-slate-300 shadow-xs border border-slate-200/50 dark:border-slate-800">
                    {currentClassState.classLevel}
                  </span>
                </div>

                <h3 className="font-bold text-slate-900 dark:text-white text-base">
                  {currentClassState.title}
                </h3>

                {currentClassState.chapterTitle && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Chapter: <span className="font-semibold text-slate-700 dark:text-slate-300">{currentClassState.chapterTitle}</span>
                  </p>
                )}

                <div className="pt-2 border-t border-indigo-100 dark:border-indigo-900/40 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{currentClassState.scheduledDate}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{currentClassState.expectedDurationMinutes} min</span>
                  </div>
                  <div className="flex items-center gap-1.5 col-span-2">
                    <User className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Instructor: <strong>{currentClassState.teacherName}</strong></span>
                  </div>
                </div>
              </div>

              {/* Status Notice */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-xs space-y-2">
                <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>EduNova Academic Protocol</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isLive
                    ? 'The instructor is currently conducting the session. Real-time Q&A, chat, and live notes are active.'
                    : 'The classroom is currently preparing. When your teacher clicks "Start Class", this screen will automatically notify you.'}
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2">
              {isTeacher ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={isLive ? handleEnter : handleTeacherStart}
                    disabled={startingClass}
                    className="w-full py-3.5 px-6 rounded-2xl font-bold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                  >
                    <Radio className="w-5 h-5 animate-pulse" />
                    <span>
                      {startingClass
                        ? 'Broadcasting Session...'
                        : isLive
                        ? 'Enter Classroom as Instructor'
                        : 'Start Live Class Now'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <p className="text-[11px] text-center text-slate-400">
                    Authorized Teacher / Admin privileges active.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleEnter}
                    disabled={!isLive}
                    className={`w-full py-3.5 px-6 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      isLive
                        ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-lg shadow-rose-500/25 animate-pulse'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Radio className="w-4 h-4" />
                    <span>{isLive ? 'Join Live Class' : 'Waiting for Teacher...'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <p className="text-[11px] text-center text-slate-400">
                    {isLive
                      ? 'Attendance will be logged automatically upon entry.'
                      : 'You will enter automatically when the teacher begins.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
