import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Calculator,
  LineChart,
  Table2,
  Sticker,
  Keyboard,
  Delete,
  Plus,
  Check,
} from 'lucide-react';
import { mapRotatedDelta } from './WhiteboardTeachingOverlays';

/* ─────────────────────────── Safe Math Expression Evaluator ─────────────────────────── */
function safeEvalMathExpr(raw: string, xVal: number): number | null {
  try {
    const cleaned = raw
      .toLowerCase()
      .replace(/π/g, `(${Math.PI})`)
      .replace(/\bpi\b/g, `(${Math.PI})`)
      .replace(/\be\b/g, `(${Math.E})`)
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-')
      .replace(/²/g, '^2')
      .replace(/³/g, '^3')
      .replace(/\s+/g, '');
    if (!cleaned || /[^0-9x+\-*/^().,a-z]/.test(cleaned)) return null;

    // Insert implicit multiplication like 2x -> 2*x, 2(x) -> 2*(x), x( -> x*(, )( -> )*(
    const normalized = cleaned
      .replace(/(\d)(x|\(|sin|cos|tan|abs|sqrt|log|ln|exp)/g, '$1*$2')
      .replace(/(x|\))(\d|\(|x)/g, '$1*$2');

    const tokens = normalized.match(/(\d+\.?\d*|\.\d+|sin|cos|tan|abs|sqrt|log|ln|exp|x|[+\-*/^()])/g);
    if (!tokens || tokens.length === 0) return null;

    let idx = 0;
    const peek = () => tokens[idx];
    const consume = () => tokens[idx++];

    const parseExpr = (): number => {
      let left = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parsePow();
      while (peek() === '*' || peek() === '/') {
        const op = consume();
        const right = parsePow();
        left = op === '*' ? left * right : left / right;
      }
      return left;
    };

    const parsePow = (): number => {
      const base = parseUnary();
      if (peek() === '^') {
        consume();
        return Math.pow(base, parsePow());
      }
      return base;
    };

    const parseUnary = (): number => {
      if (peek() === '+') {
        consume();
        return parseUnary();
      }
      if (peek() === '-') {
        consume();
        return -parseUnary();
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) return NaN;
      if (tok === '(') {
        consume();
        const v = parseExpr();
        if (peek() === ')') consume();
        return v;
      }
      if (tok === 'x') {
        consume();
        return xVal;
      }
      if (/^(sin|cos|tan|abs|sqrt|log|ln|exp)$/.test(tok)) {
        consume();
        const arg = peek() === '(' ? parsePrimary() : parseUnary();
        switch (tok) {
          case 'sin': return Math.sin(arg);
          case 'cos': return Math.cos(arg);
          case 'tan': return Math.tan(arg);
          case 'abs': return Math.abs(arg);
          case 'sqrt': return Math.sqrt(arg);
          case 'log': return Math.log10(arg);
          case 'ln': return Math.log(arg);
          case 'exp': return Math.exp(arg);
        }
      }
      consume();
      const num = parseFloat(tok);
      return Number.isFinite(num) ? num : NaN;
    };

    const val = parseExpr();
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

/* ─────────────────────────── SVG Data-URI Helper ─────────────────────────── */
function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/* ─────────────────────────── 1. Upgraded Multi-Mode Floating Calculator ─────────────────────────── */
type CalcTab = 'basic' | 'sci' | 'frac' | 'graph' | 'solve' | 'matrix' | 'unit';

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export interface CalculatorSyncState {
  tab: CalcTab;
  expr: string;
  display: string;
  angleMode: 'DEG' | 'RAD';
  resultText: string;
  xPct: number; // 0..100
  yPct: number; // 0..100
}

interface FloatingCalculatorWidgetProps {
  onClose: () => void;
  onInsertResult?: (text: string) => void;
  forceRotated?: boolean;
  readOnly?: boolean;
  state?: CalculatorSyncState | null;
  onSyncChange?: (state: CalculatorSyncState) => void;
}

export const FloatingCalculatorWidget: React.FC<FloatingCalculatorWidgetProps> = ({
  onClose,
  onInsertResult,
  forceRotated,
  readOnly = false,
  state,
  onSyncChange,
}) => {
  const [tab, setTab] = useState<CalcTab>('basic');
  const [expr, setExpr] = useState('');
  const [display, setDisplay] = useState('0');
  const [angleMode, setAngleMode] = useState<'DEG' | 'RAD'>('DEG');
  const [memory, setMemory] = useState<number>(0);
  const [history, setHistory] = useState<Array<{ q: string; a: string }>>([]);
  const [showHist, setShowHist] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState({ x: 12, y: 52 });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Fraction tab state
  const [fN1, setFN1] = useState('1');
  const [fD1, setFD1] = useState('2');
  const [fOp, setFOp] = useState<'+' | '-' | '*' | '/'>('+');
  const [fN2, setFN2] = useState('1');
  const [fD2, setFD2] = useState('3');

  // Graph tab state
  const [graphExpr, setGraphExpr] = useState('sin(x)');

  // Solver tab state (ax² + bx + c = 0)
  const [sA, setSA] = useState('1');
  const [sB, setSB] = useState('-5');
  const [sC, setSC] = useState('6');

  // Matrix 2x2 state
  const [mA, setMA] = useState([1, 2, 3, 4]);
  const [mB, setMB] = useState([5, 6, 7, 8]);

  // Unit converter state
  const [uCat, setUCat] = useState<'length' | 'mass' | 'temp' | 'speed'>('length');
  const [uVal, setUVal] = useState('100');
  const [uFrom, setUFrom] = useState('cm');
  const [uTo, setUTo] = useState('m');

  const clampPosToParent = (nextX: number, nextY: number) => {
    const el = rootRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) {
      return { x: Math.max(8, nextX), y: Math.max(48, nextY) };
    }
    const pW = forceRotated ? parent.clientHeight : parent.clientWidth;
    const pH = forceRotated ? parent.clientWidth : parent.clientHeight;
    const w = el.offsetWidth || 268;
    const h = el.offsetHeight || 280;
    const maxX = Math.max(8, pW - w - 8);
    const maxY = Math.max(48, pH - h - 56);
    return {
      x: Math.max(8, Math.min(maxX, nextX)),
      y: Math.max(48, Math.min(maxY, nextY)),
    };
  };

  // Clamp initial position safely on small phones / landscape screens
  useEffect(() => {
    if (readOnly) return;
    const id = window.requestAnimationFrame(() => {
      setPos((cur) => clampPosToParent(cur.x, cur.y));
    });
    const onResize = () => setPos((cur) => clampPosToParent(cur.x, cur.y));
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, forceRotated, tab]);

  const evalWithAngle = (raw: string): number | null => {
    let mod = raw;
    if (angleMode === 'DEG') {
      mod = mod
        .replace(/sin\(([^)]+)\)/gi, (_, a) => `sin((${a})*${Math.PI / 180})`)
        .replace(/cos\(([^)]+)\)/gi, (_, a) => `cos((${a})*${Math.PI / 180})`)
        .replace(/tan\(([^)]+)\)/gi, (_, a) => `tan((${a})*${Math.PI / 180})`);
    }
    return safeEvalMathExpr(mod, 0);
  };

  const evaluate = () => {
    const src = expr || display;
    const res = evalWithAngle(src);
    if (res === null || !Number.isFinite(res)) {
      setDisplay('Error');
      return;
    }
    const formatted = Math.abs(res) < 1e-10 ? '0' : String(Number(res.toFixed(8)));
    setHistory((h) => [{ q: src, a: formatted }, ...h].slice(0, 10));
    setDisplay(formatted);
    setExpr(formatted);
  };

  const press = (val: string) => {
    if (val === 'C') { setExpr(''); setDisplay('0'); return; }
    if (val === 'DEL') {
      const next = expr.slice(0, -1);
      setExpr(next); setDisplay(next || '0'); return;
    }
    if (val === '=') { evaluate(); return; }
    if (val === '√') {
      const cur = evalWithAngle(expr || display);
      if (cur !== null && cur >= 0) {
        const out = String(Number(Math.sqrt(cur).toFixed(8)));
        setExpr(out); setDisplay(out);
      } else setDisplay('Error');
      return;
    }
    if (val === 'x²') {
      const cur = evalWithAngle(expr || display);
      if (cur !== null) {
        const out = String(Number((cur * cur).toFixed(8)));
        setExpr(out); setDisplay(out);
      }
      return;
    }
    if (val === 'n!') {
      const cur = Math.round(evalWithAngle(expr || display) ?? -1);
      if (cur >= 0 && cur <= 20) {
        let f = 1;
        for (let i = 2; i <= cur; i++) f *= i;
        setExpr(String(f)); setDisplay(String(f));
      } else setDisplay('Error');
      return;
    }
    if (val === 'MC') { setMemory(0); return; }
    if (val === 'MR') { setExpr(String(memory)); setDisplay(String(memory)); return; }
    if (val === 'M+') { setMemory((m) => m + (evalWithAngle(display) ?? 0)); return; }
    if (val === 'M-') { setMemory((m) => m - (evalWithAngle(display) ?? 0)); return; }
    const next = (expr === '0' && /\d/.test(val) ? '' : expr) + val;
    setExpr(next);
    setDisplay(next);
  };

  const handleCopy = (text: string) => {
    try {
      navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore
    }
  };

  // Compute Fraction result
  const fracRes = (() => {
    const n1 = Number(fN1) || 0, d1 = Number(fD1) || 1;
    const n2 = Number(fN2) || 0, d2 = Number(fD2) || 1;
    if (d1 === 0 || d2 === 0 || (fOp === '/' && n2 === 0)) return 'Error';
    let rn = 0, rd = 1;
    if (fOp === '+') { rn = n1 * d2 + n2 * d1; rd = d1 * d2; }
    else if (fOp === '-') { rn = n1 * d2 - n2 * d1; rd = d1 * d2; }
    else if (fOp === '*') { rn = n1 * n2; rd = d1 * d2; }
    else { rn = n1 * d2; rd = d1 * n2; }
    const g = gcd(rn, rd);
    const sn = (rd < 0 ? -rn : rn) / g;
    const sd = Math.abs(rd) / g;
    return `${sn}/${sd}  (${(sn / sd).toFixed(4)})`;
  })();

  // Compute Solver result
  const solveRes = (() => {
    const a = Number(sA) || 0, b = Number(sB) || 0, c = Number(sC) || 0;
    if (a === 0) {
      if (b === 0) return c === 0 ? 'Infinite solutions' : 'No solution';
      return `x = ${(-c / b).toFixed(4)}`;
    }
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const x1 = (-b + Math.sqrt(disc)) / (2 * a);
      const x2 = (-b - Math.sqrt(disc)) / (2 * a);
      return `Δ=${disc.toFixed(2)} · x₁=${x1.toFixed(3)}, x₂=${x2.toFixed(3)}`;
    }
    const real = (-b / (2 * a)).toFixed(3);
    const imag = (Math.sqrt(-disc) / (2 * a)).toFixed(3);
    return `Complex: ${real} ± ${imag}i`;
  })();

  // Compute Matrix 2x2
  const detA = mA[0] * mA[3] - mA[1] * mA[2];
  const matSum = mA.map((v, i) => v + mB[i]);
  const matMul = [
    mA[0] * mB[0] + mA[1] * mB[2],
    mA[0] * mB[1] + mA[1] * mB[3],
    mA[2] * mB[0] + mA[3] * mB[2],
    mA[2] * mB[1] + mA[3] * mB[3],
  ];

  // Unit conversion factors to base
  const unitFactors: Record<string, Record<string, number>> = {
    length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, mi: 1609.34 },
    mass: { mg: 0.001, g: 1, kg: 1000, lb: 453.592, oz: 28.3495 },
    speed: { 'm/s': 1, 'km/h': 0.277778, mph: 0.44704 },
  };
  const convertedUnit = (() => {
    const v = Number(uVal);
    if (!Number.isFinite(v)) return '—';
    if (uCat === 'temp') {
      let c = v;
      if (uFrom === '°F') c = (v - 32) * (5 / 9);
      if (uFrom === 'K') c = v - 273.15;
      if (uTo === '°C') return `${c.toFixed(2)} °C`;
      if (uTo === '°F') return `${(c * 9 / 5 + 32).toFixed(2)} °F`;
      return `${(c + 273.15).toFixed(2)} K`;
    }
    const map = unitFactors[uCat];
    const base = v * (map[uFrom] ?? 1);
    return `${(base / (map[uTo] ?? 1)).toFixed(4)} ${uTo}`;
  })();

  const basicKeys = [
    'C', 'DEL', '(', ')',
    '√', 'x²', 'π', '÷',
    '7', '8', '9', '×',
    '4', '5', '6', '−',
    '1', '2', '3', '+',
    '0', '.', '%', '=',
  ];
  const sciKeys = [
    'sin(', 'cos(', 'tan(', 'log(',
    'ln(', 'sqrt(', 'exp(', 'abs(',
    '^', 'n!', 'π', 'e',
    'MC', 'MR', 'M+', 'M-',
  ];

  const miniGraphPath = (() => {
    const pts: string[] = [];
    for (let i = 0; i <= 80; i++) {
      const x = -5 + (10 * i) / 80;
      const y = safeEvalMathExpr(graphExpr, x);
      if (y === null || !Number.isFinite(y) || Math.abs(y) > 8) continue;
      const sx = ((x + 5) / 10) * 240;
      const sy = ((5 - y) / 10) * 120;
      pts.push(`${pts.length === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    return pts.join(' ');
  })();

  const resultForBoard =
    tab === 'frac' ? `${fN1}/${fD1} ${fOp} ${fN2}/${fD2} = ${fracRes}` :
    tab === 'solve' ? `${sA}x² + ${sB}x + ${sC} = 0 ⇒ ${solveRes}` :
    tab === 'matrix' ? `det(A)=${detA}, A×B=[[${matMul[0]},${matMul[1]}],[${matMul[2]},${matMul[3]}]]` :
    tab === 'unit' ? `${uVal} ${uFrom} = ${convertedUnit}` :
    tab === 'graph' ? `y = ${graphExpr}` :
    expr ? `${expr} = ${display}` : display;

  // Broadcast teacher's live calculator display & normalized position to students
  useEffect(() => {
    if (readOnly || !onSyncChange) return;
    const parent = rootRef.current?.parentElement;
    const pW = Math.max(1, forceRotated ? parent?.clientHeight || window.innerHeight : parent?.clientWidth || window.innerWidth);
    const pH = Math.max(1, forceRotated ? parent?.clientWidth || window.innerWidth : parent?.clientHeight || window.innerHeight);
    onSyncChange({
      tab,
      expr,
      display,
      angleMode,
      resultText: resultForBoard,
      xPct: Math.max(2, Math.min(85, Math.round((pos.x / pW) * 100))),
      yPct: Math.max(8, Math.min(80, Math.round((pos.y / pH) * 100))),
    });
  }, [readOnly, onSyncChange, tab, expr, display, angleMode, resultForBoard, pos.x, pos.y, forceRotated]);

  // Full 1:1 compact read-only replica shown to students when teacher opens Calculator
  if (readOnly && state) {
    return (
      <div
        style={{
          position: 'absolute',
          left: `clamp(8px, ${state.xPct ?? 4}%, calc(100% - 252px))`,
          top: `clamp(50px, ${state.yPct ?? 14}%, calc(100% - 76px))`,
          maxHeight: 'calc(100% - 76px)',
        }}
        className="pointer-events-none z-30 w-[min(244px,calc(100vw-20px))] flex flex-col rounded-2xl bg-slate-900/[0.96] backdrop-blur-xl border border-cyan-400/45 shadow-2xl p-2 text-white select-none overflow-hidden"
      >
        <div className="flex shrink-0 items-center justify-between gap-1.5 pb-1 border-b border-white/10">
          <span className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-cyan-300">
            <Calculator className="w-3 h-3" /> Calc (Live)
          </span>
          <span className="px-1.5 py-0.5 rounded bg-indigo-500/30 border border-indigo-400/40 text-[8px] font-bold text-indigo-200">
            {state.angleMode || 'DEG'}
          </span>
        </div>
        <div className="grid shrink-0 grid-cols-7 gap-0.5 my-1 p-0.5 rounded-xl bg-slate-950 border border-white/10">
          {([
            ['basic', 'Std'],
            ['sci', 'Sci'],
            ['frac', 'a/b'],
            ['graph', 'f(x)'],
            ['solve', 'Sol'],
            ['matrix', 'Mat'],
            ['unit', 'Unit'],
          ] as const).map(([id, label]) => (
            <span
              key={id}
              className={`py-0.5 rounded-lg text-[8px] font-bold text-center ${
                state.tab === id ? 'bg-blue-600 text-white' : 'text-slate-500'
              }`}
            >
              {label}
            </span>
          ))}
        </div>
        <div className="px-2 py-1 rounded-xl bg-slate-950 border border-white/10 text-right font-mono overflow-hidden mb-1">
          {state.expr && state.expr !== state.display && (
            <div className="text-[9px] text-slate-400 truncate">{state.expr}</div>
          )}
          <div className="text-base font-black text-white truncate tabular-nums">
            {state.tab === 'basic' || state.tab === 'sci'
              ? state.display || '0'
              : state.resultText || state.display || '0'}
          </div>
        </div>
        {(state.tab === 'basic' || state.tab === 'sci') ? (
          <div className="grid grid-cols-4 gap-0.5">
            {basicKeys.slice(0, 24).map((k) => {
              const isEq = k === '=';
              const isOp = ['÷', '×', '−', '+', '√', 'x²', 'π'].includes(k);
              const isClr = k === 'C' || k === 'DEL';
              return (
                <span
                  key={k}
                  className={`h-5.5 rounded-md text-[9.5px] font-bold flex items-center justify-center ${
                    isEq ? 'bg-blue-600 text-white' :
                    isClr ? 'bg-rose-500/20 text-rose-200' :
                    isOp ? 'bg-indigo-500/25 text-indigo-200' :
                    'bg-white/10 text-white/90'
                  }`}
                >
                  {k === 'DEL' ? <Delete className="w-2.5 h-2.5" /> : k}
                </span>
              );
            })}
          </div>
        ) : (
          <div className="p-2 rounded-xl bg-slate-950 border border-white/10 text-center font-mono text-[10px] text-emerald-300 font-bold break-words">
            {state.resultText || state.display || '0'}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      style={{
        position: 'absolute',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        maxHeight: 'calc(100% - 76px)',
        touchAction: 'none',
      }}
      className="z-35 w-[min(268px,calc(100vw-16px))] flex flex-col rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-2 text-white select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (tab === 'basic' || tab === 'sci') {
          if (e.key === 'Enter') { e.preventDefault(); evaluate(); }
          else if (e.key === 'Backspace') press('DEL');
          else if (e.key === 'Escape') press('C');
          else if (/^[0-9+\-*/().]$/.test(e.key)) press(e.key);
        }
      }}
    >
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-1.5 pb-1 border-b border-white/10 cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          e.stopPropagation();
          const { dx, dy } = mapRotatedDelta(
            e.clientX - dragRef.current.startX,
            e.clientY - dragRef.current.startY,
            forceRotated
          );
          setPos(clampPosToParent(dragRef.current.origX + dx, dragRef.current.origY + dy));
        }}
        onPointerUp={() => { dragRef.current = null; }}
      >
        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-sky-300">
          <Calculator className="w-3.5 h-3.5" /> Calc
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAngleMode((m) => (m === 'DEG' ? 'RAD' : 'DEG'))}
            className="px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-[9px] font-bold text-indigo-200 cursor-pointer"
          >
            {angleMode}
          </button>
          <button
            type="button"
            onClick={() => setShowHist((v) => !v)}
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[9px] font-bold cursor-pointer"
          >
            Hist
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
            className="w-5 h-5 rounded-full bg-white/10 hover:bg-rose-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Mode tabs */}
      <div className="grid shrink-0 grid-cols-7 gap-0.5 my-1.5 p-0.5 rounded-xl bg-slate-950 border border-white/10">
        {([
          ['basic', 'Std'],
          ['sci', 'Sci'],
          ['frac', 'a/b'],
          ['graph', 'f(x)'],
          ['solve', 'Sol'],
          ['matrix', 'Mat'],
          ['unit', 'Unit'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-0.5 rounded-lg text-[8.5px] font-bold cursor-pointer ${
              tab === id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable body ensures every button fits on small portrait & landscape phones */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-0.5">
        {showHist && (
          <div className="mb-1.5 max-h-20 overflow-y-auto rounded-xl bg-slate-950 border border-white/10 p-1.5 space-y-0.5">
            {history.length === 0 ? (
              <p className="text-[10px] text-slate-500 text-center py-1">No history yet</p>
            ) : history.map((h, i) => (
              <button key={i} type="button" onClick={() => { setExpr(h.a); setDisplay(h.a); setShowHist(false); }} className="w-full text-right text-[10px] font-mono hover:bg-white/10 rounded px-1 py-0.5 cursor-pointer">
                <span className="text-slate-400">{h.q} = </span><span className="text-sky-300 font-bold">{h.a}</span>
              </button>
            ))}
          </div>
        )}

        {(tab === 'basic' || tab === 'sci') && (
          <>
            <div className="mb-1.5 px-2 py-1 rounded-xl bg-slate-950 border border-white/10 text-right font-mono overflow-x-auto">
              <div className="flex items-center justify-between text-[9px] text-slate-400 min-h-[11px]">
                <span>{memory !== 0 ? `M=${memory}` : ''}</span>
                <span className="truncate">{expr || ' '}</span>
              </div>
              <div className="text-base font-black text-white truncate tabular-nums">{display}</div>
            </div>
            {tab === 'sci' && (
              <div className="grid grid-cols-4 gap-1 mb-1">
                {sciKeys.map((k) => (
                  <button key={k} type="button" onClick={() => press(k)} className="h-6 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/40 text-indigo-100 text-[9.5px] font-bold cursor-pointer">
                    {k}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-4 gap-1">
              {basicKeys.map((k) => {
                const isEq = k === '=';
                const isOp = ['÷', '×', '−', '+', '√', 'x²', 'π'].includes(k);
                const isClr = k === 'C' || k === 'DEL';
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => (k === '%' ? press('/100') : press(k))}
                    className={`h-7 sm:h-7.5 rounded-lg text-[11px] font-bold flex items-center justify-center cursor-pointer transition ${
                      isEq ? 'bg-blue-600 hover:bg-blue-500 text-white' :
                      isClr ? 'bg-rose-500/20 hover:bg-rose-500/40 text-rose-200' :
                      isOp ? 'bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-200' :
                      'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {k === 'DEL' ? <Delete className="w-3.5 h-3.5" /> : k}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {tab === 'frac' && (
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-center gap-2">
              <div className="flex flex-col items-center gap-1 w-14">
                <input value={fN1} onChange={(e) => setFN1(e.target.value)} className="w-full h-6.5 text-center rounded bg-slate-950 border border-white/15" />
                <div className="w-full h-0.5 bg-white/60" />
                <input value={fD1} onChange={(e) => setFD1(e.target.value)} className="w-full h-6.5 text-center rounded bg-slate-950 border border-white/15" />
              </div>
              <select value={fOp} onChange={(e) => setFOp(e.target.value as any)} className="h-7 px-1 rounded bg-slate-950 border border-white/15 text-white font-bold">
                <option value="+">+</option><option value="-">−</option><option value="*">×</option><option value="/">÷</option>
              </select>
              <div className="flex flex-col items-center gap-1 w-14">
                <input value={fN2} onChange={(e) => setFN2(e.target.value)} className="w-full h-6.5 text-center rounded bg-slate-950 border border-white/15" />
                <div className="w-full h-0.5 bg-white/60" />
                <input value={fD2} onChange={(e) => setFD2(e.target.value)} className="w-full h-6.5 text-center rounded bg-slate-950 border border-white/15" />
              </div>
            </div>
            <div className="p-1.5 rounded-xl bg-slate-950 border border-white/10 text-center font-mono font-bold text-emerald-300">{fracRes}</div>
          </div>
        )}

        {tab === 'graph' && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-mono text-slate-300">y =</span>
              <input value={graphExpr} onChange={(e) => setGraphExpr(e.target.value)} className="flex-1 h-7 px-2 rounded bg-slate-950 border border-white/15 text-xs font-mono text-white" />
            </div>
            <svg viewBox="0 0 240 120" className="w-full h-24 rounded-xl bg-slate-950 border border-white/10">
              <line x1="0" y1="60" x2="240" y2="60" stroke="#475569" strokeWidth="1" />
              <line x1="120" y1="0" x2="120" y2="120" stroke="#475569" strokeWidth="1" />
              <path d={miniGraphPath} fill="none" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </div>
        )}

        {tab === 'solve' && (
          <div className="space-y-1.5 text-[11px]">
            <p className="text-slate-400">Quadratic / Linear: ax² + bx + c = 0</p>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="space-y-0.5"><span className="text-slate-400">a</span><input value={sA} onChange={(e) => setSA(e.target.value)} className="w-full h-6.5 px-1.5 rounded bg-slate-950 border border-white/15" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">b</span><input value={sB} onChange={(e) => setSB(e.target.value)} className="w-full h-6.5 px-1.5 rounded bg-slate-950 border border-white/15" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">c</span><input value={sC} onChange={(e) => setSC(e.target.value)} className="w-full h-6.5 px-1.5 rounded bg-slate-950 border border-white/15" /></label>
            </div>
            <div className="p-1.5 rounded-xl bg-slate-950 border border-white/10 font-mono text-sky-300 text-center">{solveRes}</div>
          </div>
        )}

        {tab === 'matrix' && (
          <div className="space-y-1.5 text-[10px]">
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <div className="text-slate-400 mb-0.5 font-bold">Matrix A</div>
                <div className="grid grid-cols-2 gap-1">
                  {mA.map((v, i) => (
                    <input key={i} type="number" value={v} onChange={(e) => setMA((prev) => prev.map((x, j) => (j === i ? Number(e.target.value) : x)))} className="h-6 text-center rounded bg-slate-950 border border-white/15" />
                  ))}
                </div>
              </div>
              <div>
                <div className="text-slate-400 mb-0.5 font-bold">Matrix B</div>
                <div className="grid grid-cols-2 gap-1">
                  {mB.map((v, i) => (
                    <input key={i} type="number" value={v} onChange={(e) => setMB((prev) => prev.map((x, j) => (j === i ? Number(e.target.value) : x)))} className="h-6 text-center rounded bg-slate-950 border border-white/15" />
                  ))}
                </div>
              </div>
            </div>
            <div className="p-1.5 rounded-xl bg-slate-950 border border-white/10 font-mono space-y-0.5 text-slate-200">
              <div>det(A) = <span className="text-sky-300 font-bold">{detA}</span></div>
              <div>A + B = [[{matSum[0]}, {matSum[1]}], [{matSum[2]}, {matSum[3]}]]</div>
              <div>A × B = [[{matMul[0]}, {matMul[1]}], [{matMul[2]}, {matMul[3]}]]</div>
            </div>
          </div>
        )}

        {tab === 'unit' && (
          <div className="space-y-1.5 text-[11px]">
            <div className="grid grid-cols-4 gap-1">
              {(['length', 'mass', 'temp', 'speed'] as const).map((c) => (
                <button key={c} type="button" onClick={() => {
                  setUCat(c);
                  if (c === 'length') { setUFrom('cm'); setUTo('m'); }
                  else if (c === 'mass') { setUFrom('g'); setUTo('kg'); }
                  else if (c === 'temp') { setUFrom('°C'); setUTo('°F'); }
                  else { setUFrom('m/s'); setUTo('km/h'); }
                }} className={`py-1 rounded border capitalize font-bold cursor-pointer ${uCat === c ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 text-slate-300'}`}>{c}</button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <input value={uVal} onChange={(e) => setUVal(e.target.value)} className="w-16 h-6.5 px-1.5 rounded bg-slate-950 border border-white/15 text-xs" />
              <select value={uFrom} onChange={(e) => setUFrom(e.target.value)} className="flex-1 h-6.5 px-1 rounded bg-slate-950 border border-white/15 text-white">
                {(uCat === 'temp' ? ['°C', '°F', 'K'] : Object.keys(unitFactors[uCat])).map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
              <span>→</span>
              <select value={uTo} onChange={(e) => setUTo(e.target.value)} className="flex-1 h-6.5 px-1 rounded bg-slate-950 border border-white/15 text-white">
                {(uCat === 'temp' ? ['°C', '°F', 'K'] : Object.keys(unitFactors[uCat])).map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div className="p-1.5 rounded-xl bg-slate-950 border border-white/10 font-mono font-bold text-emerald-300 text-center">{convertedUnit}</div>
          </div>
        )}
      </div>

      {/* Copy + Stamp on Board */}
      <div className="mt-1.5 shrink-0 flex gap-1.5">
        <button
          type="button"
          onClick={() => handleCopy(resultForBoard)}
          className="flex-1 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : null}
          {copied ? 'Copied' : 'Copy'}
        </button>
        {onInsertResult && (
          <button
            type="button"
            onClick={() => onInsertResult(resultForBoard)}
            className="flex-1 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Stamp
          </button>
        )}
      </div>
    </div>
  );
};


/* ─────────────────────────── 2. Math Function Graph Plotter Modal ─────────────────────────── */
interface FunctionPlotterModalProps {
  defaultColor: string;
  onInsertSvgImage: (dataUrl: string, label: string) => void;
  onClose: () => void;
}

const PRESET_FUNCS = ['sin(x)', 'cos(x)', 'x^2', 'x^3', '2x+1', 'abs(x)', 'sqrt(x)', '1/x'];

export const FunctionPlotterModal: React.FC<FunctionPlotterModalProps> = ({
  defaultColor,
  onInsertSvgImage,
  onClose,
}) => {
  const [formula, setFormula] = useState('sin(x)');
  const [xRange, setXRange] = useState(6);
  const [lineColor, setLineColor] = useState(defaultColor === '#ffffff' ? '#2563eb' : defaultColor);

  const buildGraphSvg = (expr: string, maxR: number, color: string) => {
    const W = 520;
    const H = 360;
    const pad = 36;
    const plotW = W - pad * 2;
    const plotH = H - pad * 2;
    const yMax = Math.max(2, maxR);
    const toSx = (x: number) => pad + ((x + maxR) / (2 * maxR)) * plotW;
    const toSy = (y: number) => pad + ((yMax - y) / (2 * yMax)) * plotH;

    let grid = '';
    for (let i = -maxR; i <= maxR; i++) {
      const gx = toSx(i);
      const gy = toSy(i);
      grid += `<line x1="${gx}" y1="${pad}" x2="${gx}" y2="${H - pad}" stroke="#cbd5e1" stroke-width="0.7" stroke-dasharray="3,3" />`;
      if (i >= -yMax && i <= yMax) {
        grid += `<line x1="${pad}" y1="${gy}" x2="${W - pad}" y2="${gy}" stroke="#cbd5e1" stroke-width="0.7" stroke-dasharray="3,3" />`;
      }
    }

    const segments: string[] = [];
    let current: string[] = [];
    const steps = 240;
    for (let s = 0; s <= steps; s++) {
      const x = -maxR + (2 * maxR * s) / steps;
      const y = safeEvalMathExpr(expr, x);
      if (y === null || !Number.isFinite(y) || Math.abs(y) > yMax * 1.4) {
        if (current.length > 1) segments.push(current.join(' '));
        current = [];
        continue;
      }
      const sx = toSx(x).toFixed(1);
      const sy = toSy(y).toFixed(1);
      current.push(`${current.length === 0 ? 'M' : 'L'}${sx},${sy}`);
    }
    if (current.length > 1) segments.push(current.join(' '));

    const pathMarkup = segments
      .map((d) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />`)
      .join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="14" fill="rgba(255,255,255,0.96)" stroke="#cbd5e1" stroke-width="1.5"/>
      ${grid}
      <line x1="${pad}" y1="${toSy(0)}" x2="${W - pad}" y2="${toSy(0)}" stroke="#0f172a" stroke-width="2" />
      <line x1="${toSx(0)}" y1="${pad}" x2="${toSx(0)}" y2="${H - pad}" stroke="#0f172a" stroke-width="2" />
      <text x="${W - pad + 8}" y="${toSy(0) + 4}" font-size="13" font-weight="700" fill="#0f172a">X</text>
      <text x="${toSx(0) + 6}" y="${pad - 6}" font-size="13" font-weight="700" fill="#0f172a">Y</text>
      <text x="${pad + 8}" y="24" font-size="14" font-weight="800" fill="${color}">y = ${expr}</text>
      ${pathMarkup}
    </svg>`;
  };

  const previewSvg = buildGraphSvg(formula, xRange, lineColor);
  const previewUrl = svgToDataUrl(previewSvg);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
      data-no-autohide
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-4 text-white space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <LineChart className="w-4 h-4 text-cyan-400" /> Function Graph Plotter
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono font-bold text-slate-300">y =</span>
          <input
            type="text"
            value={formula}
            onChange={(e) => setFormula(e.target.value)}
            placeholder="e.g. sin(x) or x^2 - 2"
            className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {PRESET_FUNCS.map((fn) => (
            <button
              key={fn}
              type="button"
              onClick={() => setFormula(fn)}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold cursor-pointer border ${
                formula === fn
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                  : 'bg-white/5 border-white/10 hover:bg-white/15 text-slate-200'
              }`}
            >
              {fn}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-[11px]">
          <label className="flex items-center gap-2 flex-1">
            <span className="text-slate-400 font-semibold">Range ±{xRange}</span>
            <input
              type="range"
              min={3}
              max={12}
              value={xRange}
              onChange={(e) => setXRange(Number(e.target.value))}
              className="flex-1 accent-cyan-400"
            />
          </label>
          <div className="flex items-center gap-1">
            {['#2563eb', '#dc2626', '#059669', '#7c3aed', '#0f172a'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setLineColor(c)}
                className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                  lineColor === c ? 'border-white scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        <div className="rounded-xl overflow-hidden border border-white/10 bg-white">
          <img src={previewUrl} alt={`Plot of ${formula}`} loading="lazy" decoding="async" className="w-full h-44 object-contain" />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onInsertSvgImage(previewUrl, `y = ${formula}`);
              onClose();
            }}
            className="px-4 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Stamp Graph
          </button>
        </div>
      </div>
    </div>
  );
};

/* ─────────────────────────── 3. Table & Number Line Generator Modal ─────────────────────────── */
interface TableAndNumberLineModalProps {
  onInsertSvgImage: (dataUrl: string, label: string) => void;
  onClose: () => void;
}

export const TableAndNumberLineModal: React.FC<TableAndNumberLineModalProps> = ({
  onInsertSvgImage,
  onClose,
}) => {
  const [tab, setTab] = useState<'table' | 'numberline'>('table');
  const [rows, setRows] = useState(4);
  const [cols, setCols] = useState(3);
  const [headerFill, setHeaderFill] = useState(true);
  const [minVal, setMinVal] = useState(-5);
  const [maxVal, setMaxVal] = useState(5);
  const [step, setStep] = useState(1);

  const buildTableSvg = () => {
    const cellW = 130;
    const cellH = 44;
    const W = cols * cellW + 4;
    const H = rows * cellH + 4;
    let body = '';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = 2 + c * cellW;
        const y = 2 + r * cellH;
        const bg = r === 0 && headerFill ? '#dbeafe' : '#ffffff';
        body += `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="${bg}" stroke="#334155" stroke-width="1.6"/>`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
  };

  const buildNumberLineSvg = () => {
    const W = 560;
    const H = 110;
    const pad = 42;
    const span = Math.max(1, maxVal - minVal);
    const safeStep = Math.max(0.5, step || 1);
    let ticks = '';
    for (let v = minVal; v <= maxVal + 0.0001; v += safeStep) {
      const tx = pad + ((v - minVal) / span) * (W - pad * 2);
      const label = Number.isInteger(Number(v.toFixed(2))) ? String(Math.round(v)) : v.toFixed(1);
      ticks += `<line x1="${tx.toFixed(1)}" y1="42" x2="${tx.toFixed(1)}" y2="62" stroke="#0f172a" stroke-width="2"/>`;
      ticks += `<text x="${tx.toFixed(1)}" y="84" text-anchor="middle" font-size="14" font-weight="700" fill="${Math.abs(v) < 0.01 ? '#2563eb' : '#0f172a'}">${label}</text>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="12" fill="rgba(255,255,255,0.94)" stroke="#cbd5e1" stroke-width="1.2"/>
      <line x1="20" y1="52" x2="${W - 20}" y2="52" stroke="#0f172a" stroke-width="3" />
      <polygon points="14,52 26,44 26,60" fill="#0f172a"/>
      <polygon points="${W - 14},52 ${W - 26},44 ${W - 26},60" fill="#0f172a"/>
      ${ticks}
    </svg>`;
  };

  const previewUrl = svgToDataUrl(tab === 'table' ? buildTableSvg() : buildNumberLineSvg());

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
      data-no-autohide
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-4 text-white space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('table')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                tab === 'table' ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-300'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setTab('numberline')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                tab === 'numberline' ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-300'
              }`}
            >
              Number Line
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'table' ? (
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Rows</span>
              <input
                type="number"
                min={2}
                max={10}
                value={rows}
                onChange={(e) => setRows(Math.max(2, Math.min(10, Number(e.target.value) || 2)))}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Cols</span>
              <input
                type="number"
                min={2}
                max={8}
                value={cols}
                onChange={(e) => setCols(Math.max(2, Math.min(8, Number(e.target.value) || 2)))}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 font-bold"
              />
            </label>
            <label className="flex items-end pb-1 gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={headerFill}
                onChange={(e) => setHeaderFill(e.target.checked)}
                className="accent-blue-500"
              />
              <span className="text-[11px] font-semibold">Header tint</span>
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Min</span>
              <input
                type="number"
                value={minVal}
                onChange={(e) => setMinVal(Number(e.target.value) || 0)}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Max</span>
              <input
                type="number"
                value={maxVal}
                onChange={(e) => setMaxVal(Math.max(minVal + 1, Number(e.target.value) || minVal + 1))}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Step</span>
              <input
                type="number"
                min={0.5}
                step={0.5}
                value={step}
                onChange={(e) => setStep(Math.max(0.5, Number(e.target.value) || 1))}
                className="w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 font-bold"
              />
            </label>
          </div>
        )}

        <div className="rounded-xl bg-white p-2 overflow-hidden flex items-center justify-center min-h-[120px]">
          <img src={previewUrl} alt="Stamp preview" loading="lazy" decoding="async" className="max-h-36 object-contain" />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onInsertSvgImage(previewUrl, tab === 'table' ? `Table ${rows}x${cols}` : `Number line ${minVal}..${maxVal}`);
              onClose();
            }}
            className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold cursor-pointer"
          >
            Insert on Board
          </button>
        </div>
      </div>
    </div>
  );
};

/* ─────────────────────────── 4. Stickers, Callout Badges & Diagrams Picker ─────────────────────────── */
interface StickerAndDiagramPickerProps {
  onInsertSvgImage: (dataUrl: string, label: string) => void;
  onClose: () => void;
}

const CALLOUT_BADGES = [
  { label: 'IMPORTANT ★', bg: '#fee2e2', border: '#dc2626', color: '#991b1b' },
  { label: 'EXAM TIP', bg: '#fef3c7', border: '#d97706', color: '#92400e' },
  { label: 'FORMULA', bg: '#dbeafe', border: '#2563eb', color: '#1e3a8a' },
  { label: 'KEY POINT', bg: '#dcfce7', border: '#16a34a', color: '#166534' },
  { label: 'DOUBT ?', bg: '#f3e8ff', border: '#7c3aed', color: '#5b21b6' },
  { label: '✓ VERIFIED', bg: '#ccfbf1', border: '#0d9488', color: '#115e59' },
  { label: 'HOMEWORK', bg: '#ffe4e6', border: '#e11d48', color: '#9f1239' },
  { label: 'Q.', bg: '#0f172a', border: '#0f172a', color: '#ffffff' },
  { label: 'Ans.', bg: '#059669', border: '#047857', color: '#ffffff' },
  { label: 'PYQ ★', bg: '#fef9c3', border: '#ca8a04', color: '#713f12' },
];

const DIAGRAM_STAMPS = [
  {
    label: '2-Set Venn',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="230" viewBox="0 0 380 230">
      <circle cx="145" cy="115" r="88" fill="rgba(59,130,246,0.18)" stroke="#2563eb" stroke-width="3"/>
      <circle cx="235" cy="115" r="88" fill="rgba(239,68,68,0.16)" stroke="#dc2626" stroke-width="3"/>
      <text x="105" y="42" font-size="16" font-weight="800" fill="#1d4ed8">A</text>
      <text x="265" y="42" font-size="16" font-weight="800" fill="#b91c1c">B</text>
      <text x="190" y="120" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">A ∩ B</text>
    </svg>`,
  },
  {
    label: '3-Set Venn',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="310" viewBox="0 0 360 310">
      <circle cx="140" cy="120" r="80" fill="rgba(59,130,246,0.15)" stroke="#2563eb" stroke-width="2.5"/>
      <circle cx="220" cy="120" r="80" fill="rgba(16,185,129,0.15)" stroke="#059669" stroke-width="2.5"/>
      <circle cx="180" cy="195" r="80" fill="rgba(245,158,11,0.15)" stroke="#d97706" stroke-width="2.5"/>
      <text x="95" y="65" font-size="15" font-weight="800" fill="#1d4ed8">A</text>
      <text x="255" y="65" font-size="15" font-weight="800" fill="#047857">B</text>
      <text x="175" y="290" font-size="15" font-weight="800" fill="#b45309">C</text>
    </svg>`,
  },
  {
    label: 'Flowchart',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="110" viewBox="0 0 460 110">
      <rect x="8" y="25" width="120" height="60" rx="12" fill="#dbeafe" stroke="#2563eb" stroke-width="2.5"/>
      <text x="68" y="60" text-anchor="middle" font-size="13" font-weight="700" fill="#1e3a8a">Step 1</text>
      <line x1="128" y1="55" x2="168" y2="55" stroke="#334155" stroke-width="2.5"/>
      <polygon points="168,55 158,48 158,62" fill="#334155"/>
      <rect x="170" y="25" width="120" height="60" rx="12" fill="#fef3c7" stroke="#d97706" stroke-width="2.5"/>
      <text x="230" y="60" text-anchor="middle" font-size="13" font-weight="700" fill="#92400e">Step 2</text>
      <line x1="290" y1="55" x2="330" y2="55" stroke="#334155" stroke-width="2.5"/>
      <polygon points="330,55 320,48 320,62" fill="#334155"/>
      <rect x="332" y="25" width="120" height="60" rx="12" fill="#dcfce7" stroke="#16a34a" stroke-width="2.5"/>
      <text x="392" y="60" text-anchor="middle" font-size="13" font-weight="700" fill="#166534">Result</text>
    </svg>`,
  },
  {
    label: 'Mind Map',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="270" viewBox="0 0 460 270">
      <line x1="230" y1="135" x2="88" y2="62" stroke="#64748b" stroke-width="2.5"/>
      <line x1="230" y1="135" x2="372" y2="62" stroke="#64748b" stroke-width="2.5"/>
      <line x1="230" y1="135" x2="88" y2="208" stroke="#64748b" stroke-width="2.5"/>
      <line x1="230" y1="135" x2="372" y2="208" stroke="#64748b" stroke-width="2.5"/>
      <ellipse cx="230" cy="135" rx="68" ry="38" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <text x="230" y="140" text-anchor="middle" font-size="14" font-weight="800" fill="#fff">MAIN IDEA</text>
      <rect x="26" y="34" width="110" height="44" rx="12" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
      <text x="81" y="61" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a">Concept 1</text>
      <rect x="324" y="34" width="110" height="44" rx="12" fill="#dcfce7" stroke="#16a34a" stroke-width="2"/>
      <text x="379" y="61" text-anchor="middle" font-size="12" font-weight="700" fill="#166534">Concept 2</text>
      <rect x="26" y="186" width="110" height="44" rx="12" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
      <text x="81" y="213" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">Example</text>
      <rect x="324" y="186" width="110" height="44" rx="12" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2"/>
      <text x="379" y="213" text-anchor="middle" font-size="12" font-weight="700" fill="#5b21b6">Formula</text>
    </svg>`,
  },
];

export const StickerAndDiagramPicker: React.FC<StickerAndDiagramPickerProps> = ({
  onInsertSvgImage,
  onClose,
}) => {
  const stampBadge = (badge: typeof CALLOUT_BADGES[number]) => {
    const W = Math.max(88, badge.label.length * 14 + 34);
    const H = 46;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="12" fill="${badge.bg}" stroke="${badge.border}" stroke-width="2.5"/>
      <text x="${W / 2}" y="29" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="900" fill="${badge.color}">${badge.label}</text>
    </svg>`;
    onInsertSvgImage(svgToDataUrl(svg), badge.label);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
      data-no-autohide
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-4 text-white space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <Sticker className="w-4 h-4 text-amber-400" /> Callout Badges & Diagrams
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Quick Badges
          </span>
          <div className="flex flex-wrap gap-1.5">
            {CALLOUT_BADGES.map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={() => stampBadge(b)}
                style={{ backgroundColor: b.bg, borderColor: b.border, color: b.color }}
                className="px-2.5 py-1 rounded-xl border-2 text-[11px] font-black hover:scale-105 transition cursor-pointer"
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Diagram Templates
          </span>
          <div className="grid grid-cols-2 gap-2">
            {DIAGRAM_STAMPS.map((d) => {
              const url = svgToDataUrl(d.svg);
              return (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => {
                    onInsertSvgImage(url, d.label);
                    onClose();
                  }}
                  className="p-2 rounded-xl bg-white hover:ring-2 hover:ring-blue-400 text-slate-900 flex flex-col items-center gap-1 cursor-pointer"
                >
                  <img src={url} alt={d.label} loading="lazy" decoding="async" className="h-16 object-contain" />
                  <span className="text-[10px] font-extrabold">{d.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ─────────────────────────── 5. Keyboard Shortcuts Modal ─────────────────────────── */
interface KeyboardShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUTS = [
  ['P', 'Pen tool'],
  ['H', 'Highlighter'],
  ['E', 'Eraser'],
  ['V / S', 'Select / Move tool'],
  ['L', 'Laser Pointer'],
  ['T', 'Text box'],
  ['G', 'Toggle Grid Snap'],
  ['M', 'Cycle Mirror / Symmetry'],
  ['F', 'Toggle Focus Zen Mode'],
  ['Ctrl + Z / Y', 'Undo / Redo'],
  ['Ctrl + C / V', 'Copy / Paste selected'],
  ['Delete', 'Delete selected item'],
  ['← / →', 'Prev / Next page'],
  ['[ / ]', 'Decrease / Increase brush size'],
  ['Scroll Wheel', 'Zoom in / out smoothly'],
  ['Hold Pen End', 'Auto-snap freehand to shape'],
  ['?', 'Open this shortcuts sheet'],
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({ onClose }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
    data-no-autohide
    onPointerDown={(e) => e.stopPropagation()}
  >
    <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-4 text-white space-y-2.5">
      <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
        <h3 className="text-sm font-bold flex items-center gap-1.5">
          <Keyboard className="w-4 h-4 text-emerald-400" /> Keyboard Shortcuts
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-1 max-h-[60vh] overflow-y-auto pr-1">
        {SHORTCUTS.map(([key, desc]) => (
          <div key={key} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
            <span className="text-slate-300">{desc}</span>
            <kbd className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 font-mono text-[10px] font-bold text-sky-200">
              {key}
            </kbd>
          </div>
        ))}
      </div>
    </div>
  </div>
);
