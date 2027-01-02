import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Heart,
  Layers,
  MessageSquareText,
  Mic,
  MousePointer2,
  Play,
  Radio,
  RotateCw,
  Send,
  Sparkles,
  Timer,
  Users,
  Video,
} from 'lucide-react';
import { EduNovaLogo } from '../EduNovaLogo';
import flyImg from '../../assets/images/edunova_promo_fly.jpg';
import crashImg from '../../assets/images/edunova_promo_crash.jpg';
import heroImg from '../../assets/images/edunova_promo_hero.jpg';
import tutorBotImg from '../../assets/images/edunova_tutor_bot_3d_1797853635708.jpg';

const REFERENCE_HOME_URL = '/assets/aistudio/file_0000000015609208850a907d646145cb_10e5d2bf.png';

export interface PromoSceneMeta {
  id: string;
  label: string;
  startSec: number;
  endSec: number;
  subtitle: string;
  speech: string;
  sfx: 'whoosh' | 'bonk' | 'reveal' | 'tap' | 'chime' | 'flip' | 'outro';
}

export const PROMO_TOTAL_SECONDS = 60;

export const PROMO_SCENES: PromoSceneMeta[] = [
  {
    id: 'airplane',
    label: 'Paper Airplane',
    startSec: 0,
    endSec: 5,
    subtitle: 'Full speed ahead... wait, wall ahead! 😲',
    speech: 'अरे वाह! कितनी मस्त उड़ान है! ...अरे! सामने दीवार है!',
    sfx: 'whoosh',
  },
  {
    id: 'collision',
    label: 'Oops! Crash',
    startSec: 5,
    endSec: 9,
    subtitle: '“Oh shit! यार, मैं पढ़ क्यों नहीं पा रहा हूँ? मैंने EduNova से पढ़ाई नहीं की ना, इसलिए मेरा ये हाल हो गया!”',
    speech: 'ओह शिट! यार, मैं पढ़ क्यों नहीं पा रहा हूँ? मैंने EduNova से पढ़ाई नहीं की ना, इसलिए मेरा ये हाल हो गया!',
    sfx: 'bonk',
  },
  {
    id: 'intro',
    label: 'Meet EduNova',
    startSec: 9,
    endSec: 15,
    subtitle: '“अगर आप भी मेरी तरह गिरना नहीं चाहते, तो अभी से पढ़ो EduNova के साथ!”',
    speech: 'अगर आप भी मेरी तरह गिरना नहीं चाहते, तो अभी से पढ़ो EduNova के साथ!',
    sfx: 'reveal',
  },
  {
    id: 'home',
    label: 'Home Page',
    startSec: 15,
    endSec: 20,
    subtitle: '“चलिए, चलते हैं EduNova के Home Page पर!”',
    speech: 'चलिए, चलते हैं EduNova के होम पेज पर!',
    sfx: 'tap',
  },
  {
    id: 'ai',
    label: 'AI Tutor',
    startSec: 20,
    endSec: 26,
    subtitle: '“यहाँ मिलेगा आपका अपना AI Tutor, जो आपकी पढ़ाई में मदद करेगा!”',
    speech: 'यहाँ मिलेगा आपका अपना AI Tutor, जो आपकी पढ़ाई में मदद करेगा!',
    sfx: 'chime',
  },
  {
    id: 'live',
    label: 'Live Classes',
    startSec: 26,
    endSec: 31,
    subtitle: '“Live Classes में अपने teachers के साथ पढ़ाई करो!”',
    speech: 'Live Classes में अपने टीचर्स के साथ पढ़ाई करो!',
    sfx: 'tap',
  },
  {
    id: 'quizzes',
    label: 'Tests & Quizzes',
    startSec: 31,
    endSec: 36,
    subtitle: '“Tests और Quizzes देकर अपनी preparation check करो!”',
    speech: 'Tests और Quizzes देकर अपनी तैयारी चेक करो!',
    sfx: 'chime',
  },
  {
    id: 'notes',
    label: 'Notes & NDPP',
    startSec: 36,
    endSec: 42,
    subtitle: '“Subject-wise Notes, PDFs और NDPP से अपनी पढ़ाई को और आसान बनाओ!”',
    speech: 'Subject-wise Notes, PDFs और NDPP से अपनी पढ़ाई को और आसान बनाओ!',
    sfx: 'tap',
  },
  {
    id: 'flashcards',
    label: 'Flashcards',
    startSec: 42,
    endSec: 46,
    subtitle: '“Flashcards से करो fast revision!”',
    speech: 'Flashcards से करो फास्ट रिवीज़न!',
    sfx: 'flip',
  },
  {
    id: 'community',
    label: 'Doubts & Community',
    startSec: 46,
    endSec: 51,
    subtitle: '“अपने doubts पूछो और Community के साथ मिलकर सीखो!”',
    speech: 'अपने doubts पूछो और Community के साथ मिलकर सीखो!',
    sfx: 'tap',
  },
  {
    id: 'montage',
    label: 'All Features',
    startSec: 51,
    endSec: 56,
    subtitle: '“Live Classes, AI Tutor, Tests, Subject-wise Notes, NDPP, Flashcards, Quizzes, Community और भी बहुत कुछ!”',
    speech: 'Live Classes, AI Tutor, Tests, Notes, NDPP, Flashcards, Quizzes, Community और भी बहुत कुछ!',
    sfx: 'reveal',
  },
  {
    id: 'outro',
    label: 'Start Learning',
    startSec: 56,
    endSec: 60,
    subtitle: '“आपको पढ़ाई के लिए जो भी चाहिए, वो सब कुछ मिलेगा EduNova पर! तो अभी पढ़ो EduNova के साथ!”',
    speech: 'आपको पढ़ाई के लिए जो भी चाहिए, वो सब कुछ मिलेगा EduNova पर! तो अभी पढ़ो EduNova के साथ!',
    sfx: 'outro',
  },
];

interface SceneProps {
  /** Normalized progress within the active scene: 0..1 */
  p: number;
  onEnterApp?: () => void;
}

/** Scene 1: Funny paper airplane flying left-to-right + surprise wall */
export const SceneAirplane: React.FC<SceneProps> = ({ p }) => {
  const slideX = -18 + Math.min(1, p * 1.15) * 20;
  const floatY = Math.sin(p * Math.PI * 3) * 8;
  const showWall = p > 0.62;
  const wallX = Math.max(0, (1 - (p - 0.62) / 0.25) * 100);

  return (
    <div className="relative w-full h-full overflow-hidden bg-gradient-to-b from-[#4f46e5] via-[#60a5fa] to-[#ede9fe]">
      <img
        src={flyImg}
        alt="Student flying on a brown paper airplane"
        className="w-full h-full object-cover transition-transform duration-75"
        style={{
          transform: `translate(${slideX * 0.45}%, ${floatY * 0.6}px) scale(${1.04 + p * 0.08})`,
        }}
      />

      {/* Dynamic white wind speed streaks */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {[18, 34, 52, 68, 82].map((top, i) => (
          <span
            key={top}
            className="absolute h-[2px] rounded-full bg-white/75"
            style={{
              top: `${top}%`,
              width: `${18 + (i % 3) * 12}%`,
              left: `${((p * 240 + i * 35) % 130) - 25}%`,
              opacity: 0.45 + (i % 2) * 0.3,
            }}
          />
        ))}
      </div>

      {/* Surprise cartoon wall entering on the right */}
      {showWall && (
        <div
          className="absolute top-0 bottom-0 right-0 w-16 sm:w-20 bg-gradient-to-l from-[#7c73d6] via-[#a5b4fc] to-[#e0e7ff] border-l-4 border-white/85 shadow-[-14px_0_32px_rgba(30,27,75,0.45)] flex items-center justify-center"
          style={{ transform: `translateX(${Math.max(0, wallX)}%)` }}
        >
          <span className="rotate-90 text-xs font-black tracking-[0.26em] text-[#28139e] uppercase whitespace-nowrap">
            OOPS!
          </span>
        </div>
      )}

      {/* Funny exclamation badge */}
      {p > 0.7 && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-[#ffd426] text-[#1a104f] font-black text-sm shadow-xl animate-bounce">
          WAIT... WALL!! 😱
        </div>
      )}
    </div>
  );
};

/** Scene 2: Harmless funny cartoon collision + dust puff + confused student */
export const SceneCollision: React.FC<SceneProps> = ({ p }) => {
  const shakeX = p < 0.28 ? Math.sin(p * 110) * 10 * (1 - p / 0.28) : 0;
  const shakeY = p < 0.28 ? Math.cos(p * 95) * 7 * (1 - p / 0.28) : 0;

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#d8d4ff]"
      style={{ transform: `translate(${shakeX}px, ${shakeY}px)` }}
    >
      <img
        src={crashImg}
        alt="Funny cartoon paper airplane wall bump"
        className="w-full h-full object-cover"
        style={{ transform: `scale(${1.05 + (1 - Math.min(1, p * 2)) * 0.08})` }}
      />

      {/* Comic-style impact starburst */}
      {p < 0.42 && (
        <div
          className="absolute top-[30%] right-[12%] px-4 py-2 rounded-2xl bg-[#ffd426] border-2 border-[#1a104f] text-[#1a104f] font-black text-xl tracking-tight shadow-2xl rotate-[-8deg]"
          style={{
            opacity: p < 0.32 ? 1 : 1 - (p - 0.32) / 0.1,
            transform: `scale(${0.7 + Math.min(0.45, p * 2.5)}) rotate(-8deg)`,
          }}
        >
          BONK! 💥
        </div>
      )}

      {/* Funny thought bubble */}
      {p > 0.36 && (
        <div className="absolute top-[16%] left-5 right-5 bg-white/95 border-2 border-violet-300 rounded-3xl px-4 py-3 shadow-xl text-center">
          <p className="text-xs font-extrabold text-[#371cd4] uppercase tracking-wider mb-0.5">
            Student Moment 😅
          </p>
          <p className="text-sm font-black text-slate-900 leading-snug">
            “Yaar, padh kyun nahi paa raha hoon?!”
          </p>
        </div>
      )}
    </div>
  );
};

/** Scene 3: Confident student + glowing EduNova 3D logo reveal */
export const SceneIntro: React.FC<SceneProps> = ({ p }) => {
  return (
    <div className="relative w-full h-full overflow-hidden bg-[#180c63]">
      <img
        src={heroImg}
        alt="Confident student holding glowing smartphone"
        className="w-full h-full object-cover"
        style={{ transform: `scale(${1.0 + p * 0.08})` }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#17095e]/90 via-transparent to-[#0d0538]/92" />

      {/* Radiant logo reveal overlay at top */}
      <div
        className="absolute top-12 left-0 right-0 flex flex-col items-center text-center px-5"
        style={{
          opacity: Math.min(1, p * 2.6),
          transform: `translateY(${(1 - Math.min(1, p * 2)) * 22}px)`,
        }}
      >
        <div className="relative w-20 h-20 rounded-[24px] bg-white shadow-[0_20px_50px_rgba(99,22,245,0.65)] flex items-center justify-center mb-3">
          <EduNovaLogo className="w-14 h-14" />
          <span className="absolute -inset-2 rounded-[30px] border border-violet-300/50 animate-ping" />
        </div>
        <h2 className="text-3xl font-black tracking-tight text-white drop-shadow-lg">
          Edu<span className="text-[#ffd426]">Nova</span>
        </h2>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-violet-200 mt-1">
          Learn • Practice • Excel
        </p>
        <span className="mt-3 px-4 py-1.5 rounded-full bg-white/16 border border-white/30 backdrop-blur-md text-xs font-extrabold text-white">
          Study Smarter with EduNova
        </span>
      </div>
    </div>
  );
};

/** Scene 4: Exact uploaded EduNova Home Page reference screenshot inside animated 3D phone */
export const SceneHome: React.FC<SceneProps> = ({ p }) => {
  return (
    <div className="relative w-full h-full overflow-hidden bg-gradient-to-br from-[#210e9a] via-[#4318d1] to-[#7c1ef5] flex flex-col items-center justify-center px-5 pt-10 pb-24">
      <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#ffd426] mb-3">
        Everything In One App
      </p>
      <div
        className="relative w-[228px] sm:w-[244px] aspect-[9/19.2] rounded-[34px] p-2 bg-[#110a38] shadow-[0_28px_70px_-10px_rgba(0,0,0,0.65),0_0_0_2px_rgba(196,181,253,0.45)] overflow-hidden"
        style={{
          transform: `scale(${0.86 + Math.min(0.18, p * 0.25)}) perspective(900px) rotateY(${(0.5 - p) * 10}deg)`,
        }}
      >
        <div className="w-full h-full rounded-[26px] overflow-hidden bg-[#f4f2ff]">
          <img
            src={REFERENCE_HOME_URL}
            alt="EduNova Home Page interface"
            className="w-full h-full object-cover object-top"
          />
        </div>
        {/* Animated cursor moving toward AI Tutor button */}
        {p > 0.55 && (
          <div
            className="absolute bottom-14 right-6 text-[#ffd426] drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] animate-bounce"
          >
            <MousePointer2 className="w-7 h-7 fill-[#ffd426] text-[#1a104f]" />
          </div>
        )}
      </div>
    </div>
  );
};

/** Scene 5: AI Tutor Demonstration with animated typing & parabola diagram */
export const SceneAITutor: React.FC<SceneProps> = ({ p }) => {
  const showUserMsg = p > 0.14;
  const showTyping = p > 0.28 && p < 0.48;
  const showAnswer = p >= 0.48;

  return (
    <div className="relative w-full h-full bg-[#f4f2ff] flex flex-col overflow-hidden pb-24">
      <div className="hero-edunova text-white px-4 pt-12 pb-4 rounded-b-[28px] flex items-center gap-3 shadow-lg">
        <div className="w-8 h-8 rounded-full bg-white/18 flex items-center justify-center">
          <ArrowLeft className="w-4 h-4" />
        </div>
        <div className="w-10 h-10 rounded-full overflow-hidden ring-2 ring-[#ffd426] bg-white shrink-0">
          <img src={tutorBotImg} alt="AI Tutor robot" className="w-full h-full object-cover" />
        </div>
        <div>
          <p className="font-extrabold text-sm leading-tight">EduNova AI Tutor</p>
          <p className="text-[11px] text-violet-100">Instant Tables, Tricks &amp; Steps</p>
        </div>
      </div>

      <div className="flex-1 p-4 space-y-3 overflow-hidden">
        {showUserMsg && (
          <div className="flex justify-end">
            <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-[#5b18e8] text-white px-3.5 py-2.5 text-xs font-bold shadow-md">
              Explain Quadratic Equations.
            </div>
          </div>
        )}

        {showTyping && (
          <div className="inline-flex items-center gap-1.5 bg-white border border-violet-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="w-2 h-2 rounded-full bg-[#6d1cf5] animate-bounce"
                style={{ animationDelay: `${i * 0.14}s` }}
              />
            ))}
          </div>
        )}

        {showAnswer && (
          <div className="bg-white border border-violet-200/80 rounded-2xl rounded-tl-sm p-3.5 shadow-md space-y-2.5 animate-slide-up">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#5b18e8]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Simple Explanation</span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              Standard form: <strong className="text-[#371cd4]">ax² + bx + c = 0</strong> (a ≠ 0).
              Its graph is a smooth U-shaped parabola!
            </p>
            {/* Clean mini SVG parabola diagram */}
            <svg viewBox="0 0 220 96" className="w-full h-24 rounded-xl bg-[#f4f1ff] p-1">
              <line x1="16" y1="74" x2="204" y2="74" stroke="#94a3b8" strokeWidth="1.2" />
              <line x1="110" y1="10" x2="110" y2="88" stroke="#94a3b8" strokeWidth="1.2" />
              <path
                d="M 46 14 Q 110 118 174 14"
                fill="none"
                stroke="#6d1cf5"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <circle cx="76" cy="74" r="4" fill="#ffd426" stroke="#1a104f" strokeWidth="1.2" />
              <circle cx="144" cy="74" r="4" fill="#ffd426" stroke="#1a104f" strokeWidth="1.2" />
              <text x="116" y="22" fontSize="9" fill="#371cd4" fontWeight="700">y = ax² + bx + c</text>
            </svg>
          </div>
        )}
      </div>

      {/* Bottom Input Bar */}
      <div className="mx-3 mb-2 bg-white rounded-full border border-violet-200 px-3.5 py-2 flex items-center gap-2 shadow-sm">
        <span className="flex-1 text-[11px] text-slate-400">Ask any question...</span>
        <Mic className="w-4 h-4 text-violet-500" />
        <div className="w-7 h-7 rounded-full btn-edunova flex items-center justify-center">
          <Send className="w-3.5 h-3.5" />
        </div>
      </div>
    </div>
  );
};

/** Scene 6: Live Classes Classroom with whiteboard & LIVE badge */
export const SceneLiveClasses: React.FC<SceneProps> = ({ p }) => {
  return (
    <div className="relative w-full h-full bg-[#0e0a2b] text-white flex flex-col px-4 pt-12 pb-24 gap-3 overflow-hidden">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-600 text-[10px] font-black">
            <Radio className="w-3 h-3 animate-pulse" /> LIVE
          </span>
          <span className="text-xs font-extrabold">Mathematics • Quadratic Eq.</span>
        </div>
        <span className="text-[11px] font-bold text-violet-200 inline-flex items-center gap-1">
          <Users className="w-3.5 h-3.5" /> Interactive
        </span>
      </div>

      {/* Digital Whiteboard */}
      <div className="rounded-3xl bg-white text-slate-900 p-4 shadow-2xl space-y-3 border-2 border-violet-400/50">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-extrabold text-[#5b18e8] uppercase">Live Whiteboard</span>
          <Video className="w-4 h-4 text-rose-500" />
        </div>
        <div className="rounded-2xl bg-[#f5f3ff] p-4 font-mono text-center space-y-2 border border-violet-200">
          <p className="text-xs text-slate-500">Quadratic Formula</p>
          <p className="text-lg font-black text-[#371cd4]">x = (-b ± √D) / 2a</p>
          {p > 0.35 && (
            <p className="text-xs font-bold text-emerald-700 animate-slide-up">
              D = b² − 4ac (Discriminant)
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <button className="flex-1 h-9 rounded-xl btn-edunova text-xs font-bold inline-flex items-center justify-center gap-1.5">
            <Play className="w-3.5 h-3.5 fill-white" /> Join Live
          </button>
          <div className="h-9 px-3 rounded-xl bg-amber-100 text-amber-800 text-xs font-extrabold inline-flex items-center gap-1">
            <MessageSquareText className="w-3.5 h-3.5" /> Live Q&amp;A
          </div>
        </div>
      </div>

      {/* Live Chat bubbles */}
      <div className="space-y-2">
        <div className="rounded-2xl bg-white/12 px-3 py-2 text-xs">
          <span className="font-extrabold text-[#ffd426]">Faculty:</span> Step 1: Identify a, b, c first!
        </div>
        {p > 0.45 && (
          <div className="rounded-2xl bg-white/12 px-3 py-2 text-xs animate-slide-up">
            <span className="font-extrabold text-sky-300">Aarav:</span> Crystal clear sir! 🔥
          </div>
        )}
      </div>
    </div>
  );
};

/** Scene 7: Quizzes & Tests with animated selection & success burst */
export const SceneQuizzes: React.FC<SceneProps> = ({ p }) => {
  const picked = p > 0.42;
  return (
    <div className="relative w-full h-full bg-[#f4f2ff] flex flex-col px-4 pt-12 pb-24 gap-3.5 overflow-hidden">
      <div className="hero-edunova text-white rounded-3xl p-4 flex items-center justify-between">
        <div>
          <p className="text-[11px] font-bold text-violet-100">Chapter Quiz • Q3/10</p>
          <h3 className="text-base font-extrabold">Quizzes &amp; Tests</h3>
        </div>
        <div className="px-3 py-1 rounded-full bg-white/20 text-xs font-black inline-flex items-center gap-1 tabular-nums">
          <Timer className="w-3.5 h-3.5 text-[#ffd426]" /> 04:12
        </div>
      </div>

      <div className="bg-white rounded-3xl p-4 shadow-lg border border-violet-200/70 space-y-3">
        <p className="text-sm font-extrabold text-slate-900">
          For ax² + bx + c = 0, if D = 0, the roots are:
        </p>
        <div className="space-y-2">
          {[
            { k: 'A', t: 'Distinct & Imaginary' },
            { k: 'B', t: 'Real & Equal', ok: true },
            { k: 'C', t: 'Always Negative' },
            { k: 'D', t: 'Undefined' },
          ].map((opt) => {
            const active = picked && opt.ok;
            return (
              <div
                key={opt.k}
                className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between border text-xs font-bold transition-all ${
                  active
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-800 scale-[1.02] shadow-sm'
                    : 'bg-[#f8f7ff] border-violet-100 text-slate-700'
                }`}
              >
                <span>
                  {opt.k}. {opt.t}
                </span>
                {active && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
              </div>
            );
          })}
        </div>
        {picked && (
          <div className="rounded-2xl bg-emerald-600 text-white px-4 py-2 text-center text-xs font-extrabold animate-slide-up">
            Correct Answer! +4 Marks 🎉
          </div>
        )}
      </div>
    </div>
  );
};

/** Scene 8: Notes & PDFs + NDPP Navigation Flow */
export const SceneNotes: React.FC<SceneProps> = ({ p }) => {
  return (
    <div className="relative w-full h-full bg-[#f4f2ff] flex flex-col px-4 pt-12 pb-24 gap-3 overflow-hidden">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-extrabold text-slate-900">Notes &amp; PDFs</h3>
        <span className="px-2.5 py-1 rounded-full bg-[#efeaff] text-[#5b18e8] text-[10px] font-extrabold">
          Class → Chapter → PDF
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {[
          { name: 'Mathematics', bg: 'bg-[#efeaff]', c: 'text-[#6d1cf5]' },
          { name: 'Physics', bg: 'bg-[#e6f1ff]', c: 'text-[#2563eb]' },
          { name: 'Chemistry', bg: 'bg-[#e5f8ee]', c: 'text-[#059669]' },
          { name: 'Biology', bg: 'bg-[#fff0e1]', c: 'text-[#ea580c]' },
        ].map((sub) => (
          <div key={sub.name} className={`${sub.bg} rounded-2xl p-3 flex items-center gap-2 font-extrabold text-xs ${sub.c}`}>
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>{sub.name}</span>
          </div>
        ))}
      </div>

      {/* Chemistry Chapter Note & NDPP Card */}
      <div className="bg-white rounded-3xl p-4 shadow-lg border border-violet-200/70 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-emerald-600 uppercase">Chemistry • Ch. 4</p>
            <h4 className="text-sm font-extrabold text-slate-900">Chemical Bonding Notes</h4>
          </div>
          <FileText className="w-5 h-5 text-[#6d1cf5]" />
        </div>

        <div className="rounded-2xl bg-[#f4f1ff] p-3 text-xs text-slate-700 space-y-1">
          <p className="font-bold text-[#371cd4]">• Ionic vs Covalent vs Coordinate</p>
          <p className="font-bold text-[#371cd4]">• VSEPR Shape Summary Table</p>
          <p className="font-bold text-[#371cd4]">• Hybridization Memory Trick</p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs font-extrabold text-[#5b18e8]">NDPP Sheet #04</span>
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl btn-edunova text-[11px] font-bold">
            <Download className="w-3.5 h-3.5" /> {p > 0.65 ? 'Saved!' : 'PDF Ready'}
          </span>
        </div>
      </div>
    </div>
  );
};

/** Scene 9: 3D Flipping Flashcard */
export const SceneFlashcards: React.FC<SceneProps> = ({ p }) => {
  const flipped = p > 0.38;
  return (
    <div className="relative w-full h-full bg-gradient-to-br from-[#28139e] via-[#531be4] to-[#7c1ef5] text-white flex flex-col items-center justify-center px-5 pb-24 gap-4">
      <div className="text-center space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#ffd426]">
          Fast Revision
        </p>
        <h3 className="text-2xl font-extrabold">Flashcards</h3>
      </div>

      <div className="perspective-1000 w-full max-w-[270px] h-52">
        <div
          className="relative w-full h-full transform-style-3d transition-transform duration-700"
          style={{ transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
        >
          {/* Front */}
          <div className="backface-hidden absolute inset-0 rounded-3xl bg-white text-slate-900 p-6 shadow-2xl flex flex-col items-center justify-center text-center gap-3">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#6d1cf5]">
              Question
            </span>
            <p className="text-lg font-extrabold leading-snug">
              What is a Quadratic Equation?
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400">
              <RotateCw className="w-3.5 h-3.5" /> Tap to flip
            </span>
          </div>

          {/* Back */}
          <div className="backface-hidden rotate-y-180 absolute inset-0 rounded-3xl bg-[#ffd426] text-[#1a104f] p-6 shadow-2xl flex flex-col items-center justify-center text-center gap-3">
            <span className="text-[10px] font-black uppercase tracking-wider">
              Answer
            </span>
            <p className="text-base font-black leading-snug">
              An equation of the form ax² + bx + c = 0, where a ≠ 0.
            </p>
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#1a104f] text-white text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Marked Learned
            </span>
          </div>
        </div>
      </div>

      <div className="w-full max-w-[240px] flex items-center justify-between text-xs font-bold text-violet-100">
        <span>← Prev</span>
        <span>Card 4 / 12</span>
        <span>Next →</span>
      </div>
    </div>
  );
};

/** Scene 10: Doubts & Community */
export const SceneCommunity: React.FC<SceneProps> = () => {
  return (
    <div className="relative w-full h-full bg-[#f4f2ff] flex flex-col px-4 pt-12 pb-24 gap-3 overflow-hidden">
      <h3 className="text-lg font-extrabold text-slate-900">Doubts &amp; Community</h3>

      <div className="bg-white rounded-3xl p-4 shadow-md border border-violet-200/70 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-[#5b18e8]">Ask a Doubt</span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-extrabold">
            Solved ✓
          </span>
        </div>
        <p className="text-xs font-bold text-slate-800">
          Why does CO₂ have zero dipole moment?
        </p>
        <p className="text-[11px] text-slate-500">
          Faculty reply: Linear geometry cancels both equal bond dipoles!
        </p>
      </div>

      <div className="bg-white rounded-3xl p-4 shadow-md border border-violet-200/70 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[#efeaff] text-[#6d1cf5] flex items-center justify-center">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-extrabold text-slate-900">Study Group • PCM</p>
            <p className="text-[10px] text-slate-500">Peer discussion feed</p>
          </div>
        </div>
        <p className="text-xs text-slate-700 font-medium">
          “Shared my IUPAC special suffixes revision sheet for quick test prep!”
        </p>
        <div className="flex items-center gap-3 text-[11px] font-bold text-[#5b18e8]">
          <span className="inline-flex items-center gap-1">
            <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" /> Helpful
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquareText className="w-3.5 h-3.5" /> Join Group
          </span>
        </div>
      </div>
    </div>
  );
};

/** Scene 11: Energetic Feature Montage */
export const SceneMontage: React.FC<SceneProps> = ({ p }) => {
  const items = [
    { t: 'Live Classes', i: Play },
    { t: 'AI Tutor', i: Sparkles },
    { t: 'Tests', i: ClipboardCheck },
    { t: 'Notes & PDFs', i: FileText },
    { t: 'NDPP', i: Layers },
    { t: 'Flashcards', i: RotateCw },
    { t: 'Quizzes', i: CheckCircle2 },
    { t: 'Doubts', i: MessageSquareText },
    { t: 'Community', i: Users },
    { t: 'Progress', i: BarChart3 },
  ];

  return (
    <div className="relative w-full h-full hero-edunova text-white flex flex-col items-center justify-center px-4 pb-24 gap-4 overflow-hidden">
      <div className="w-16 h-16 rounded-2xl bg-white flex items-center justify-center shadow-2xl">
        <EduNovaLogo className="w-12 h-12" />
      </div>

      <div className="grid grid-cols-2 gap-2.5 w-full max-w-[300px]">
        {items.map((item, idx) => {
          const Icon = item.i;
          const visible = p * items.length * 1.35 >= idx;
          return (
            <div
              key={item.t}
              className="rounded-2xl bg-white/14 backdrop-blur-md border border-white/25 px-3 py-2 flex items-center gap-2 transition-all duration-300"
              style={{
                opacity: visible ? 1 : 0.15,
                transform: visible ? 'scale(1)' : 'scale(0.85)',
              }}
            >
              <Icon className="w-4 h-4 text-[#ffd426] shrink-0" />
              <span className="text-xs font-extrabold truncate">{item.t}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Scene 12: Final Brand Outro with student & CTA */
export const SceneOutro: React.FC<SceneProps> = ({ onEnterApp }) => {
  return (
    <div className="relative w-full h-full overflow-hidden bg-[#14084f] text-white">
      <img
        src={heroImg}
        alt="EduNova brand outro student"
        className="w-full h-full object-cover opacity-55"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#17095e]/88 via-[#2d14b8]/65 to-[#0b042c]/95 flex flex-col items-center justify-center text-center px-6 pb-20 gap-3.5">
        <div className="w-24 h-24 rounded-[28px] bg-white shadow-[0_24px_60px_rgba(109,28,245,0.75)] flex items-center justify-center animate-float-gentle">
          <EduNovaLogo className="w-16 h-16" />
        </div>
        <h2 className="text-4xl font-black tracking-tight">
          Edu<span className="text-[#ffd426]">Nova</span>
        </h2>
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-violet-200">
          Learn • Practice • Excel
        </p>
        <p className="text-sm font-bold text-white/95 max-w-[260px] leading-snug">
          Everything You Need to Study.
        </p>
        {onEnterApp && (
          <button
            type="button"
            onClick={onEnterApp}
            className="mt-2 h-12 px-7 rounded-full bg-[#ffd426] hover:bg-amber-300 text-[#1a104f] font-black text-sm inline-flex items-center gap-2 shadow-[0_14px_34px_rgba(255,212,38,0.45)] cursor-pointer active:scale-95 transition"
          >
            <span>Start Learning Now!</span>
            <ArrowRight className="w-4 h-4 stroke-[2.6]" />
          </button>
        )}
      </div>
    </div>
  );
};
