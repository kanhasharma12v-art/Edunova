import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Play,
  Square,
  RotateCcw,
  Upload,
  CheckCircle,
  FileText,
  AlertCircle,
  Loader2,
  Trash2,
  Plus,
  Sparkles,
  Camera,
  Layers,
  ChevronRight,
} from 'lucide-react';
import { Doubt, Solution } from '../types';
import { useAuth } from '../context/AuthContext';
import { uploadMedia } from '../lib/storage';

interface TeacherSolutionModalProps {
  doubt: Doubt | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitSolution: (solutionData: {
    doubtId: string;
    text: string;
    videoUrl: string | null;
  }) => Promise<void>;
  existingSolution?: Solution | null;
}

export const TeacherSolutionModal: React.FC<TeacherSolutionModalProps> = ({
  doubt,
  isOpen,
  onClose,
  onSubmitSolution,
  existingSolution,
}) => {
  const { userProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<'text' | 'video'>('text');
  const [solutionText, setSolutionText] = useState<string>(existingSolution?.text || '');
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(existingSolution?.videoUrl || null);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const videoLiveRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  const stopCamera = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoLiveRef.current) {
      videoLiveRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (existingSolution) {
      setSolutionText(existingSolution.text);
      setVideoPreviewUrl(existingSolution.videoUrl || null);
    } else {
      setSolutionText('');
      setVideoPreviewUrl(null);
      setVideoBlob(null);
    }
  }, [existingSolution, doubt]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
    }
    return () => {
      stopCamera();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isOpen, stopCamera]);

  const startCamera = async () => {
    try {
      setErrorMessage(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMessage('Direct camera capture is not supported in this browser. You can upload a video file or generate a video walkthrough.');
        return;
      }
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: true,
        });
      } catch (firstErr) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch {
          throw firstErr;
        }
      }
      mediaStreamRef.current = stream;
      if (videoLiveRef.current) {
        videoLiveRef.current.srcObject = stream;
        videoLiveRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch (err: any) {
      console.warn('Camera permission notice:', err);
      setErrorMessage('Camera or microphone permission was not granted. You can upload a video file or use simulated recording.');
    }
  };

  const pickSupportedRecorderMimeType = (): string | undefined => {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return undefined;
    }
    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
  };

  const generateDemoVideo = async () => {
    let interval: ReturnType<typeof setInterval> | null = null;
    try {
      setErrorMessage(null);
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const stream = canvas.captureStream(25);
      const preferredMime = pickSupportedRecorderMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      let frame = 0;
      interval = setInterval(() => {
        frame++;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 640, 360);

        ctx.fillStyle = '#10b981';
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText('EduNova Teacher Solution Studio', 30, 80);

        ctx.fillStyle = '#ffffff';
        ctx.font = '16px sans-serif';
        ctx.fillText(`Question: ${(doubt?.questionText || 'Academic Solution').slice(0, 45)}...`, 30, 140);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '14px sans-serif';
        ctx.fillText('Step-by-Step Video Walkthrough', 30, 190);

        ctx.fillStyle = '#38bdf8';
        ctx.font = '12px monospace';
        ctx.fillText(`Frame ${frame} · Recorded ${new Date().toLocaleTimeString()}`, 30, 240);
      }, 100);

      recorder.start();
      await new Promise((r) => setTimeout(r, 1200));
      recorder.stop();
      if (interval) {
        clearInterval(interval);
        interval = null;
      }

      await new Promise<void>((r) => {
        recorder.onstop = () => {
          const blobType = recorder.mimeType || preferredMime || 'video/webm';
          const blob = new Blob(chunks, { type: blobType });
          setVideoBlob(blob);
          const previewUrl = URL.createObjectURL(blob);
          setVideoPreviewUrl(previewUrl);
          r();
        };
      });
    } catch (err: any) {
      console.warn('Simulated video generation notice:', err);
      setErrorMessage('Video demo recording is not supported in this browser. You can upload a video file instead.');
    } finally {
      if (interval) clearInterval(interval);
    }
  };

  const startRecording = () => {
    if (!mediaStreamRef.current) return;
    recordedChunksRef.current = [];
    const preferredMime = pickSupportedRecorderMimeType();
    try {
      const recorder = preferredMime
        ? new MediaRecorder(mediaStreamRef.current, { mimeType: preferredMime })
        : new MediaRecorder(mediaStreamRef.current);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };
      recorder.onstop = () => {
        const blobType = recorder.mimeType || preferredMime || 'video/webm';
        const fullBlob = new Blob(recordedChunksRef.current, { type: blobType });
        setVideoBlob(fullBlob);
        const previewUrl = URL.createObjectURL(fullBlob);
        setVideoPreviewUrl(previewUrl);
        stopCamera();
      };
      recorder.start(500);
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err: any) {
      console.error('MediaRecorder start error:', err);
      setErrorMessage('Failed to initiate video recording.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const handleVideoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 60 * 1024 * 1024) {
        setErrorMessage('Video file exceeds 60MB limit. Please upload a shorter clip.');
        return;
      }
      setVideoBlob(file);
      setVideoPreviewUrl(URL.createObjectURL(file));
      setErrorMessage(null);
    }
  };

  const handleClearVideo = () => {
    setVideoBlob(null);
    setVideoPreviewUrl(null);
    stopCamera();
  };

  const insertStepTemplate = () => {
    const stepCount = (solutionText.match(/Step \d+/g) || []).length + 1;
    const template = `\n\n### Step ${stepCount}: \n- **Principle**: \n- **Calculation**: \n- **Key Result**: `;
    setSolutionText((prev) => prev + template);
  };

  const insertFormulaTemplate = () => {
    const template = `\n\n$$ \\text{Formula}: \\Delta V = I \\cdot R $$`;
    setSolutionText((prev) => prev + template);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doubt) return;
    if (!solutionText.trim() && !videoBlob && !videoPreviewUrl) {
      setErrorMessage('Please provide either a text explanation or a video solution.');
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      let finalVideoUrl: string | null =
        videoPreviewUrl && !videoPreviewUrl.startsWith('blob:') ? videoPreviewUrl : null;

      if (videoBlob) {
        const ext = videoBlob.type?.includes('mp4') ? 'mp4' : 'webm';
        const path = `teacher-videos/${userProfile?.id || 'teacher'}_${doubt.id}_${Date.now()}.${ext}`;
        try {
          finalVideoUrl = await uploadMedia(videoBlob, path, (progress) => {
            setUploadProgress(progress);
          });
        } catch (uploadErr: any) {
          console.error('Video upload failed:', uploadErr);
          setErrorMessage(
            uploadErr?.message || 'Video upload failed. Please retry or remove the video before publishing.'
          );
          return;
        }
      }

      await onSubmitSolution({
        doubtId: doubt.id,
        text: solutionText.trim(),
        videoUrl: finalVideoUrl,
      });
      onClose();
    } catch (err: any) {
      console.warn('Submit solution notice:', err);
      setErrorMessage(err?.message || 'Failed to publish solution. Please retry.');
    } finally {
      setIsSubmitting(false);
      setUploadProgress(0);
    }
  };

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (!isOpen || !doubt) return null;

  return (
    <div className="fixed inset-0 z-[70] edunova-canvas text-slate-900 dark:text-slate-100 overflow-y-auto animate-page-enter">
      {/* Sticky Dedicated Page Header */}
      <header className="sticky top-0 z-20 glass-bar pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Back"
              className="w-10 h-10 rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.24)] flex items-center justify-center text-slate-700 dark:text-violet-100 hover:text-[#5b18e8] transition cursor-pointer shrink-0 press-spring"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                Teacher Solution Studio
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-violet-200/70 truncate">
                Provide authoritative step-by-step and video answers
              </p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hidden sm:inline shrink-0">
            Faculty
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-16">
        <div className="glass-panel rounded-[26px] p-5 sm:p-7 space-y-5">

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Student Doubt Reference Card */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-indigo-700 dark:text-indigo-300">{doubt.studentName}'s Question</span>
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {doubt.subjectName} · {doubt.chapterTitle}
            </span>
          </div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">{doubt.questionText}</p>
          {doubt.questionImageUrl && (
            <div className="flex items-center gap-2 pt-1">
              <img
                src={doubt.questionImageUrl}
                alt="Student question"
                className="h-12 w-12 object-cover rounded-xl border border-slate-300 dark:border-slate-600"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Diagram attachment included</span>
            </div>
          )}
        </div>

        {/* Studio Sub-Tabs */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`flex-1 py-2 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'text' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>1. Text Explanation & Steps</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('video')}
            className={`flex-1 py-2 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'video' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Video className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>2. Video Solution {videoPreviewUrl ? '✓' : ''}</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* TAB 1: TEXT SOLUTION */}
          {activeTab === 'text' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Step-by-Step Educational Solution
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={insertStepTemplate}
                    className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2.5 py-1 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition cursor-pointer"
                  >
                    + Add Step
                  </button>
                  <button
                    type="button"
                    onClick={insertFormulaTemplate}
                    className="text-[11px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 px-2.5 py-1 rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/60 transition cursor-pointer"
                  >
                    + Formula
                  </button>
                </div>
              </div>

              <textarea
                rows={7}
                placeholder="Write the complete solution here with numbered steps, governing principles, and final numerical values..."
                value={solutionText}
                onChange={(e) => setSolutionText(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400 resize-none font-sans leading-relaxed"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveTab('video')}
                  className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 flex items-center gap-1 cursor-pointer"
                >
                  <span>Continue to Video Solution Studio</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: VIDEO STUDIO */}
          {activeTab === 'video' && (
            <div className="border border-slate-200 dark:border-slate-700 rounded-3xl p-5 bg-slate-50/50 dark:bg-slate-800/50 space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Video className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Video Recording & Attachment</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Record direct whiteboard or webcam walkthrough</p>
                </div>
                {videoPreviewUrl && (
                  <button
                    type="button"
                    onClick={handleClearVideo}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove Video</span>
                  </button>
                )}
              </div>

              {/* Video Preview or Live Viewfinder */}
              {videoPreviewUrl ? (
                <div className="space-y-3">
                  <div className="rounded-2xl overflow-hidden bg-black max-h-64 aspect-video mx-auto">
                    <video src={videoPreviewUrl} controls className="w-full h-full object-contain" />
                  </div>
                  <div className="flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-200 font-semibold bg-emerald-50 dark:bg-emerald-950/40 p-3 rounded-2xl border border-emerald-200 dark:border-emerald-900">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      Video ready for student streaming!
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        handleClearVideo();
                        startCamera();
                      }}
                      className="text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
                    >
                      Re-record
                    </button>
                  </div>
                </div>
              ) : cameraActive ? (
                <div className="space-y-3">
                  <div className="relative rounded-2xl overflow-hidden bg-black max-h-64 flex items-center justify-center">
                    <video ref={videoLiveRef} autoPlay muted playsInline className="w-full h-full object-cover max-h-64" />
                    {isRecording && (
                      <div className="absolute top-3 left-3 bg-rose-600 text-white text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1.5 shadow">
                        <span className="w-2 h-2 bg-white rounded-full animate-ping" />
                        <span>REC {formatSeconds(recordingSeconds)}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-center gap-3">
                    {!isRecording ? (
                      <>
                        <button
                          type="button"
                          onClick={startRecording}
                          className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow flex items-center gap-2 transition"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Start Recording</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl transition"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="px-6 py-2.5 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 transition"
                      >
                        <Square className="w-4 h-4 fill-current text-rose-500" />
                        <span>Stop & Save Video</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={startCamera}
                      className="flex flex-col items-center justify-center p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/20 transition group cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-md mb-2 group-hover:scale-105 transition">
                        <Video className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">Record with Webcam</span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Camera & Mic enabled</span>
                    </button>

                    <label className="flex flex-col items-center justify-center p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/20 cursor-pointer transition group">
                      <div className="w-10 h-10 rounded-full bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center shadow-md mb-2 group-hover:scale-105 transition">
                        <Upload className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">Upload Video File</span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">MP4, WEBM, MOV</span>
                      <input type="file" accept="video/*" onChange={handleVideoFileUpload} className="hidden" />
                    </label>
                  </div>

                  <div className="flex items-center justify-between p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Camera permission blocked?</span>
                    <button
                      type="button"
                      onClick={generateDemoVideo}
                      className="px-3 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      Simulate Video Walkthrough
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Upload Progress Bar if submitting media */}
          {isSubmitting && uploadProgress > 0 && uploadProgress < 100 && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
                <span>Saving video explanation to Cloud Storage...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-emerald-100 dark:bg-emerald-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (!solutionText.trim() && !videoPreviewUrl && !videoBlob)}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Publishing Solution...</span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Publish Solution</span>
                </>
              )}
            </button>
          </div>
        </form>
        </div>
      </main>
    </div>
  );
};
