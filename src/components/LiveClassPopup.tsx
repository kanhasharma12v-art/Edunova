import React from 'react';
import { Radio, X, ArrowRight } from 'lucide-react';
import { LiveClass } from '../types';

interface LiveClassPopupProps {
  liveClass: LiveClass;
  onJoin: (liveClass: LiveClass) => void;
  onDismiss: (classId: string) => void;
}

/**
 * Sleek floating real-time Live Class pop-up alert displayed automatically
 * whenever a teacher starts streaming a class matching the student's grade/stream.
 */
export const LiveClassPopup: React.FC<LiveClassPopupProps> = ({ liveClass, onJoin, onDismiss }) => {
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-6 sm:w-[370px] z-50 animate-slide-up"
    >
      <div className="relative overflow-hidden rounded-3xl hero-edunova text-white p-4 shadow-[0_24px_54px_-12px_rgba(37,16,163,0.72)] ring-1 ring-white/28">
        {/* Soft luminous sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-rose-500/25 blur-2xl"
        />

        <div className="relative z-10 flex items-start gap-3">
          {/* Pulsing LIVE badge circle */}
          <div className="w-11 h-11 rounded-2xl bg-rose-500/95 flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(244,63,94,0.65)]">
            <Radio className="w-5 h-5 text-white animate-pulse" />
          </div>

          <div className="flex-1 min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-[9.5px] font-black uppercase tracking-wider text-white">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                Live Now
              </span>
              {liveClass.subjectName && (
                <span className="text-[11px] font-bold text-[#ffd426] truncate">
                  {liveClass.subjectName}
                </span>
              )}
            </div>

            <h4 className="text-sm font-extrabold leading-snug text-white line-clamp-1">
              {liveClass.title}
            </h4>
            <p className="text-[11px] font-medium text-indigo-100/90 truncate">
              {liveClass.teacherName} • Join interactive class
            </p>
          </div>

          <button
            type="button"
            onClick={() => onDismiss(liveClass.id)}
            aria-label="Dismiss live class alert"
            className="w-7 h-7 rounded-full bg-white/14 hover:bg-white/26 flex items-center justify-center text-white/90 shrink-0 cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="relative z-10 flex items-center gap-2 mt-3.5">
          <button
            type="button"
            onClick={() => onJoin(liveClass)}
            className="flex-1 h-10 rounded-xl bg-white hover:bg-violet-50 text-[#28139e] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition active:scale-95"
          >
            <span>Join Live Class</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
