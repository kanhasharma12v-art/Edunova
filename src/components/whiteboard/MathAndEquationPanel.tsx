import React, { useMemo, useState } from 'react';
import { Sigma, Search, Atom, FlaskConical, Leaf, Zap, Plus } from 'lucide-react';

type MathTab = 'equation' | 'symbols' | 'physics' | 'chemistry' | 'biology';

const MATH_SYMBOL_GROUPS: Array<{ title: string; items: string[] }> = [
  { title: 'Basic Ops', items: ['+', '−', '×', '÷', '±', '∓', '=', '≠', '≈', '≡', '<', '>', '≤', '≥', '∞', '∝'] },
  { title: 'Powers & Roots', items: ['x²', 'x³', 'xⁿ', '√', '∛', '∜', 'a/b', '|x|', '⌊x⌋', '⌈x⌉', '!', '%'] },
  { title: 'Calculus & Limits', items: ['∫', '∬', '∮', 'd/dx', '∂', '∇', 'Δ', '∑', '∏', 'lim', '→', 'dx'] },
  { title: 'Trig & Logs', items: ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sin⁻¹', 'sinh', 'log', 'ln', 'eˣ'] },
  { title: 'Sets & Logic', items: ['∈', '∉', '⊂', '⊆', '∪', '∩', '∅', '∀', '∃', '⇒', '⇔', '¬', '∧', '∨', '∴', '∵'] },
  { title: 'Vectors & Matrices', items: ['→v', '‖v‖', '·', '×', 'det', 'ᵀ', '⁻¹', '⟨u,v⟩', 'ℝ', 'ℤ', 'ℕ', 'ℂ'] },
  { title: 'Greek Letters', items: ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'ν', 'π', 'ρ', 'σ', 'τ', 'φ', 'ψ', 'ω', 'Ω', 'Σ', 'Π', 'Φ'] },
];

const EQUATION_TEMPLATES: Array<{ label: string; value: string }> = [
  { label: 'Quadratic', value: 'x = (−b ± √(b² − 4ac)) / 2a' },
  { label: 'Fraction', value: '(a + b) / (c + d)' },
  { label: 'Integral', value: '∫ₐᵇ f(x) dx = F(b) − F(a)' },
  { label: 'Limit', value: 'lim(x→0) (sin x)/x = 1' },
  { label: 'Summation', value: '∑(i=1 to n) i = n(n+1)/2' },
  { label: 'Matrix 2×2', value: 'det [[a, b], [c, d]] = ad − bc' },
  { label: 'Trig Identity', value: 'sin²θ + cos²θ = 1' },
  { label: 'Binomial', value: '(a + b)ⁿ = ∑ ⁿCᵣ aⁿ⁻ʳ bʳ' },
  { label: 'Taylor Series', value: 'eˣ = 1 + x + x²/2! + x³/3! + ...' },
  { label: 'Pythagoras', value: 'a² + b² = c²' },
  { label: 'Slope', value: 'm = (y₂ − y₁) / (x₂ − x₁)' },
  { label: 'Complex', value: 'z = r(cos θ + i sin θ) = re^(iθ)' },
];

const PHYSICS_FORMULAS: Array<{ title: string; expr: string }> = [
  { title: "Newton's 2nd Law", expr: 'F = m · a' },
  { title: 'Kinematics', expr: 'v = u + at  |  s = ut + ½at²  |  v² − u² = 2as' },
  { title: 'Ohm’s Law', expr: 'V = I · R   |   P = V·I = I²R' },
  { title: 'Gravitation', expr: 'F = G · (m₁m₂) / r²' },
  { title: 'Kinetic & Potential', expr: 'KE = ½mv²   |   PE = mgh' },
  { title: 'Lens / Mirror Formula', expr: '1/f = 1/v − 1/u   |   m = v/u' },
  { title: 'Snell’s Law', expr: 'n₁ sin θ₁ = n₂ sin θ₂' },
  { title: 'Wave Equation', expr: 'v = f · λ   |   E = hf' },
  { title: 'Ideal Gas Law', expr: 'PV = nRT' },
  { title: 'Coulomb’s Law', expr: 'F = k · |q₁q₂| / r²' },
];

const PERIODIC_ELEMENTS: Array<{ z: number; sym: string; name: string; mass: string; color: string }> = [
  { z: 1, sym: 'H', name: 'Hydrogen', mass: '1.008', color: '#38bdf8' },
  { z: 2, sym: 'He', name: 'Helium', mass: '4.002', color: '#a78bfa' },
  { z: 3, sym: 'Li', name: 'Lithium', mass: '6.94', color: '#fb7185' },
  { z: 4, sym: 'Be', name: 'Beryllium', mass: '9.01', color: '#fb923c' },
  { z: 5, sym: 'B', name: 'Boron', mass: '10.81', color: '#2dd4bf' },
  { z: 6, sym: 'C', name: 'Carbon', mass: '12.01', color: '#94a3b8' },
  { z: 7, sym: 'N', name: 'Nitrogen', mass: '14.01', color: '#60a5fa' },
  { z: 8, sym: 'O', name: 'Oxygen', mass: '16.00', color: '#f87171' },
  { z: 9, sym: 'F', name: 'Fluorine', mass: '19.00', color: '#4ade80' },
  { z: 10, sym: 'Ne', name: 'Neon', mass: '20.18', color: '#c084fc' },
  { z: 11, sym: 'Na', name: 'Sodium', mass: '22.99', color: '#fb7185' },
  { z: 12, sym: 'Mg', name: 'Magnesium', mass: '24.31', color: '#fb923c' },
  { z: 13, sym: 'Al', name: 'Aluminium', mass: '26.98', color: '#2dd4bf' },
  { z: 14, sym: 'Si', name: 'Silicon', mass: '28.09', color: '#2dd4bf' },
  { z: 15, sym: 'P', name: 'Phosphorus', mass: '30.97', color: '#fbbf24' },
  { z: 16, sym: 'S', name: 'Sulfur', mass: '32.06', color: '#facc15' },
  { z: 17, sym: 'Cl', name: 'Chlorine', mass: '35.45', color: '#4ade80' },
  { z: 18, sym: 'Ar', name: 'Argon', mass: '39.95', color: '#c084fc' },
  { z: 19, sym: 'K', name: 'Potassium', mass: '39.10', color: '#fb7185' },
  { z: 20, sym: 'Ca', name: 'Calcium', mass: '40.08', color: '#fb923c' },
  { z: 26, sym: 'Fe', name: 'Iron', mass: '55.85', color: '#f59e0b' },
  { z: 29, sym: 'Cu', name: 'Copper', mass: '63.55', color: '#d97706' },
  { z: 30, sym: 'Zn', name: 'Zinc', mass: '65.38', color: '#94a3b8' },
  { z: 47, sym: 'Ag', name: 'Silver', mass: '107.87', color: '#cbd5e1' },
  { z: 79, sym: 'Au', name: 'Gold', mass: '196.97', color: '#eab308' },
];

const BALANCED_REACTIONS: Array<{ label: string; eq: string }> = [
  { label: 'Water Synthesis', eq: '2H₂ + O₂ → 2H₂O' },
  { label: 'Methane Combustion', eq: 'CH₄ + 2O₂ → CO₂ + 2H₂O' },
  { label: 'Photosynthesis', eq: '6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂' },
  { label: 'Neutralization', eq: 'HCl + NaOH → NaCl + H₂O' },
  { label: 'Haber Process', eq: 'N₂ + 3H₂ ⇌ 2NH₃' },
  { label: 'Rusting', eq: '4Fe + 3O₂ → 2Fe₂O₃' },
];

function svgUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const SCIENCE_DIAGRAMS: Record<'physics' | 'chemistry' | 'biology', Array<{ name: string; svg: string }>> = {
  physics: [
    {
      name: 'Simple Circuit',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240" viewBox="0 0 420 240"><rect width="420" height="240" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><path d="M60 60 H180 M240 60 H360 V180 H230 M190 180 H60 Z" fill="none" stroke="#0f172a" stroke-width="3"/><path d="M180 60 l10 -14 l12 28 l12 -28 l12 28 l14 -14" fill="none" stroke="#dc2626" stroke-width="3"/><text x="210" y="34" text-anchor="middle" font-size="14" font-weight="700" fill="#dc2626">Resistor (R)</text><line x1="190" y1="158" x2="190" y2="202" stroke="#2563eb" stroke-width="3"/><line x1="204" y1="170" x2="204" y2="190" stroke="#2563eb" stroke-width="5"/><line x1="216" y1="158" x2="216" y2="202" stroke="#2563eb" stroke-width="3"/><line x1="230" y1="170" x2="230" y2="190" stroke="#2563eb" stroke-width="5"/><text x="210" y="222" text-anchor="middle" font-size="13" font-weight="700" fill="#2563eb">Battery (V)</text></svg>`,
    },
    {
      name: 'Convex Lens Rays',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="240" viewBox="0 0 440 240"><rect width="440" height="240" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><line x1="24" y1="120" x2="416" y2="120" stroke="#64748b" stroke-width="2" stroke-dasharray="5,4"/><path d="M220 30 Q246 120 220 210 Q194 120 220 30 Z" fill="#dbeafe" stroke="#2563eb" stroke-width="2.5"/><line x1="90" y1="120" x2="90" y2="68" stroke="#0f172a" stroke-width="3"/><polygon points="90,58 84,72 96,72" fill="#0f172a"/><path d="M90 62 H220 L360 170" fill="none" stroke="#dc2626" stroke-width="2.4"/><line x1="90" y1="62" x2="360" y2="178" stroke="#16a34a" stroke-width="2.4"/><circle cx="145" cy="120" r="3.5" fill="#0f172a"/><text x="140" y="138" font-size="12" font-weight="700">F</text><circle cx="295" cy="120" r="3.5" fill="#0f172a"/><text x="290" y="138" font-size="12" font-weight="700">F'</text></svg>`,
    },
    {
      name: 'Force Vector Body',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240" viewBox="0 0 360 240"><rect width="360" height="240" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><line x1="30" y1="168" x2="330" y2="168" stroke="#334155" stroke-width="3"/><rect x="135" y="108" width="90" height="60" rx="6" fill="#e0f2fe" stroke="#0284c7" stroke-width="2.5"/><text x="180" y="143" text-anchor="middle" font-size="16" font-weight="700" fill="#0f172a">m</text><line x1="225" y1="138" x2="305" y2="138" stroke="#16a34a" stroke-width="3"/><polygon points="315,138 301,131 301,145" fill="#16a34a"/><text x="275" y="126" font-size="13" font-weight="700" fill="#16a34a">F</text><line x1="180" y1="108" x2="180" y2="46" stroke="#2563eb" stroke-width="3"/><polygon points="180,36 173,50 187,50" fill="#2563eb"/><text x="192" y="54" font-size="13" font-weight="700" fill="#2563eb">N</text><line x1="180" y1="168" x2="180" y2="216" stroke="#dc2626" stroke-width="3"/><polygon points="180,226 173,212 187,212" fill="#dc2626"/><text x="192" y="216" font-size="13" font-weight="700" fill="#dc2626">mg</text></svg>`,
    },
  ],
  chemistry: [
    {
      name: 'Benzene Ring',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="220" viewBox="0 0 240 220"><rect width="240" height="220" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><polygon points="120,32 192,74 192,154 120,196 48,154 48,74" fill="none" stroke="#0f172a" stroke-width="3.5"/><circle cx="120" cy="114" r="46" fill="none" stroke="#7c3aed" stroke-width="2.5"/><text x="120" y="119" text-anchor="middle" font-size="15" font-weight="700" fill="#7c3aed">C₆H₆</text></svg>`,
    },
    {
      name: 'Water Molecule',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="200" viewBox="0 0 280 200"><rect width="280" height="200" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><line x1="140" y1="80" x2="72" y2="148" stroke="#475569" stroke-width="6"/><line x1="140" y1="80" x2="208" y2="148" stroke="#475569" stroke-width="6"/><circle cx="140" cy="80" r="28" fill="#ef4444" stroke="#991b1b" stroke-width="2.5"/><text x="140" y="86" text-anchor="middle" font-size="18" font-weight="800" fill="#fff">O</text><circle cx="72" cy="148" r="20" fill="#38bdf8" stroke="#0369a1" stroke-width="2.5"/><text x="72" y="154" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">H</text><circle cx="208" cy="148" r="20" fill="#38bdf8" stroke="#0369a1" stroke-width="2.5"/><text x="208" y="154" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">H</text><text x="140" y="152" text-anchor="middle" font-size="13" font-weight="700" fill="#334155">104.5°</text></svg>`,
    },
  ],
  biology: [
    {
      name: 'Animal Cell',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="260" viewBox="0 0 380 260"><rect width="380" height="260" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><ellipse cx="190" cy="130" rx="145" ry="96" fill="#fef3c7" stroke="#d97706" stroke-width="4"/><circle cx="170" cy="126" r="40" fill="#dbeafe" stroke="#2563eb" stroke-width="3"/><circle cx="170" cy="126" r="14" fill="#1d4ed8"/><text x="170" y="182" text-anchor="middle" font-size="11" font-weight="700" fill="#1e3a8a">Nucleus</text><ellipse cx="268" cy="96" rx="28" ry="14" fill="#fee2e2" stroke="#dc2626" stroke-width="2.5"/><text x="268" y="76" text-anchor="middle" font-size="10" font-weight="700" fill="#991b1b">Mitochondria</text><ellipse cx="262" cy="166" rx="22" ry="12" fill="#dcfce7" stroke="#16a34a" stroke-width="2"/><text x="262" y="192" text-anchor="middle" font-size="10" font-weight="700" fill="#166534">Vacuole</text><text x="190" y="246" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e">Cell Membrane &amp; Cytoplasm</text></svg>`,
    },
    {
      name: 'Plant Cell',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="260" viewBox="0 0 380 260"><rect width="380" height="260" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><rect x="46" y="34" width="288" height="192" rx="28" fill="#dcfce7" stroke="#15803d" stroke-width="8"/><rect x="60" y="48" width="260" height="164" rx="20" fill="#f0fdf4" stroke="#22c55e" stroke-width="2.5"/><ellipse cx="198" cy="130" rx="74" ry="48" fill="#e0f2fe" stroke="#0284c7" stroke-width="2.5"/><text x="198" y="135" text-anchor="middle" font-size="12" font-weight="700" fill="#075985">Large Vacuole</text><circle cx="102" cy="96" r="24" fill="#c7d2fe" stroke="#4f46e5" stroke-width="2.5"/><text x="102" y="134" text-anchor="middle" font-size="10" font-weight="700" fill="#3730a3">Nucleus</text><ellipse cx="272" cy="84" rx="18" ry="10" fill="#4ade80" stroke="#166534" stroke-width="2"/><text x="272" y="68" text-anchor="middle" font-size="10" font-weight="700" fill="#166534">Chloroplast</text><text x="190" y="246" text-anchor="middle" font-size="12" font-weight="700" fill="#166534">Cell Wall (Plant Cell)</text></svg>`,
    },
    {
      name: 'DNA Double Helix',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="200" viewBox="0 0 380 200"><rect width="380" height="200" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/><path d="M40 60 C100 160 150 20 210 140 C260 40 310 150 350 60" fill="none" stroke="#2563eb" stroke-width="5"/><path d="M40 140 C100 40 150 180 210 60 C260 160 310 50 350 140" fill="none" stroke="#dc2626" stroke-width="5"/><g stroke="#475569" stroke-width="2.5"><line x1="80" y1="88" x2="80" y2="112"/><line x1="125" y1="74" x2="125" y2="128"/><line x1="172" y1="72" x2="172" y2="126"/><line x1="230" y1="84" x2="230" y2="118"/><line x1="286" y1="78" x2="286" y2="124"/></g><text x="190" y="186" text-anchor="middle" font-size="12" font-weight="700" fill="#334155">DNA Double Helix (A–T, G–C)</text></svg>`,
    },
  ],
};

interface MathAndEquationPanelProps {
  onInsertText: (text: string) => void;
  onInsertImage: (dataUrl: string, label: string) => void;
}

export const MathAndEquationPanel: React.FC<MathAndEquationPanelProps> = ({
  onInsertText,
  onInsertImage,
}) => {
  const [tab, setTab] = useState<MathTab>('equation');
  const [equation, setEquation] = useState('x = (−b ± √(b² − 4ac)) / 2a');
  const [query, setQuery] = useState('');

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EQUATION_TEMPLATES;
    return EQUATION_TEMPLATES.filter((t) => t.label.toLowerCase().includes(q) || t.value.toLowerCase().includes(q));
  }, [query]);

  const tabItems: Array<{ id: MathTab; label: string; icon: React.ReactNode }> = [
    { id: 'equation', label: 'Eqn', icon: <Sigma className="w-3 h-3" /> },
    { id: 'symbols', label: 'Sym', icon: <Plus className="w-3 h-3" /> },
    { id: 'physics', label: 'Phys', icon: <Zap className="w-3 h-3" /> },
    { id: 'chemistry', label: 'Chem', icon: <FlaskConical className="w-3 h-3" /> },
    { id: 'biology', label: 'Bio', icon: <Leaf className="w-3 h-3" /> },
  ];

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
        {tabItems.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-1.5 rounded-lg text-[10px] font-bold flex flex-col items-center gap-0.5 cursor-pointer transition ${
              tab === t.id ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {tab === 'equation' && (
        <div className="space-y-2.5">
          <div className="rounded-xl bg-slate-950 border border-white/10 p-2.5">
            <p className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1">Live Preview</p>
            <div dir="ltr" className="min-h-[38px] text-base font-serif italic text-sky-200 break-words">
              {equation || 'Type or tap symbols below…'}
            </div>
          </div>

          <textarea
            dir="ltr"
            rows={2}
            value={equation}
            onChange={(e) => setEquation(e.target.value)}
            placeholder="Write equation or LaTeX-style expression..."
            className="w-full rounded-xl bg-slate-950 border border-white/15 p-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-400"
          />

          <div className="flex flex-wrap gap-1">
            {['√', '²', '³', 'π', 'θ', '∫', '∑', 'lim', '±', '≠', '≤', '≥', '∞', '→', 'α', 'β', 'Δ', '÷', '×', 'fraction'].map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setEquation((prev) => prev + (sym === 'fraction' ? ' (a/b) ' : sym))}
                className="px-2 py-1 rounded-lg bg-white/8 hover:bg-indigo-500/35 border border-white/10 text-[11px] font-bold cursor-pointer"
              >
                {sym === 'fraction' ? 'a/b' : sym}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!equation.trim()}
            onClick={() => onInsertText(equation.trim())}
            className="w-full h-9 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Insert Equation on Board
          </button>

          <div className="relative">
            <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search formula templates..."
              className="w-full h-7 pl-7 pr-2 rounded-lg bg-slate-950 border border-white/10 text-[11px] text-white"
            />
          </div>

          <div className="space-y-1">
            {filteredTemplates.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setEquation(tpl.value);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/8 cursor-pointer flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-indigo-300">{tpl.label}</div>
                  <div className="text-[11px] font-mono text-slate-200 truncate">{tpl.value}</div>
                </div>
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    onInsertText(tpl.value);
                  }}
                  className="px-1.5 py-0.5 rounded bg-indigo-600/40 hover:bg-indigo-500 text-[9px] font-bold shrink-0"
                >
                  Stamp
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'symbols' && (
        <div className="space-y-2.5">
          {MATH_SYMBOL_GROUPS.map((grp) => (
            <div key={grp.title}>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">{grp.title}</p>
              <div className="flex flex-wrap gap-1">
                {grp.items.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => onInsertText(sym)}
                    title={`Insert ${sym} on board`}
                    className="min-w-[32px] h-8 px-1.5 rounded-lg bg-white/[0.06] hover:bg-indigo-600 border border-white/10 text-xs font-bold cursor-pointer transition"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'physics' && (
        <div className="space-y-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Diagrams</p>
          <div className="grid grid-cols-1 gap-1.5">
            {SCIENCE_DIAGRAMS.physics.map((d) => (
              <button
                key={d.name}
                type="button"
                onClick={() => onInsertImage(svgUrl(d.svg), d.name)}
                className="px-2.5 py-2 rounded-xl bg-white/[0.05] hover:bg-amber-500/20 border border-white/10 flex items-center justify-between cursor-pointer text-left"
              >
                <span className="font-bold text-slate-100">{d.name}</span>
                <span className="text-[10px] text-amber-300 font-bold">Insert</span>
              </button>
            ))}
          </div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 pt-1">Formula Library</p>
          <div className="space-y-1">
            {PHYSICS_FORMULAS.map((f) => (
              <button
                key={f.title}
                type="button"
                onClick={() => onInsertText(`${f.title}: ${f.expr}`)}
                className="w-full text-left px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/8 cursor-pointer"
              >
                <div className="text-[10px] font-bold text-amber-300">{f.title}</div>
                <div className="text-[11px] font-mono text-slate-200">{f.expr}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'chemistry' && (
        <div className="space-y-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
            <Atom className="w-3 h-3" /> Periodic Table (tap to stamp)
          </p>
          <div className="grid grid-cols-5 gap-1">
            {PERIODIC_ELEMENTS.map((el) => (
              <button
                key={el.z}
                type="button"
                title={`${el.name} · Atomic Mass ${el.mass}`}
                onClick={() => onInsertText(`${el.z} ${el.sym} (${el.name}, ${el.mass}u)`)}
                className="p-1 rounded-lg bg-slate-950 hover:bg-white/10 border border-white/10 text-center cursor-pointer transition"
              >
                <div className="text-[8px] text-slate-400 leading-none">{el.z}</div>
                <div className="text-xs font-black leading-tight" style={{ color: el.color }}>{el.sym}</div>
                <div className="text-[7px] text-slate-500 truncate">{el.mass}</div>
              </button>
            ))}
          </div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 pt-1">Balanced Reactions</p>
          <div className="space-y-1">
            {BALANCED_REACTIONS.map((rx) => (
              <button
                key={rx.label}
                type="button"
                onClick={() => onInsertText(rx.eq)}
                className="w-full text-left px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-emerald-500/20 border border-white/8 cursor-pointer"
              >
                <div className="text-[10px] font-bold text-emerald-300">{rx.label}</div>
                <div className="text-[11px] font-mono text-slate-200">{rx.eq}</div>
              </button>
            ))}
          </div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 pt-1">Molecular Structures</p>
          <div className="grid grid-cols-2 gap-1.5">
            {SCIENCE_DIAGRAMS.chemistry.map((d) => (
              <button
                key={d.name}
                type="button"
                onClick={() => onInsertImage(svgUrl(d.svg), d.name)}
                className="px-2 py-2 rounded-xl bg-white/[0.05] hover:bg-emerald-500/20 border border-white/10 font-bold text-[11px] cursor-pointer"
              >
                {d.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'biology' && (
        <div className="space-y-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-lime-300">Labeled Diagrams</p>
          <div className="space-y-1.5">
            {SCIENCE_DIAGRAMS.biology.map((d) => (
              <button
                key={d.name}
                type="button"
                onClick={() => onInsertImage(svgUrl(d.svg), d.name)}
                className="w-full px-3 py-2.5 rounded-xl bg-white/[0.05] hover:bg-lime-500/20 border border-white/10 flex items-center justify-between cursor-pointer text-left"
              >
                <span className="font-bold text-slate-100">{d.name}</span>
                <span className="text-[10px] text-lime-300 font-bold">Insert SVG</span>
              </button>
            ))}
          </div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 pt-1">Quick Labels</p>
          <div className="flex flex-wrap gap-1">
            {['Nucleus', 'Mitochondria', 'Cell Wall', 'Chloroplast', 'Ribosome', 'Xylem', 'Phloem', 'DNA', 'RNA', 'ATP'].map((lbl) => (
              <button
                key={lbl}
                type="button"
                onClick={() => onInsertText(lbl)}
                className="px-2 py-1 rounded-lg bg-white/8 hover:bg-lime-600/40 border border-white/10 text-[10px] font-semibold cursor-pointer"
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
