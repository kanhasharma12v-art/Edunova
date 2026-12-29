// Converts LaTeX, Markdown, and computer/ASCII math notation into clean human textbook language & symbols.

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '−': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
  x: 'ˣ',
  y: 'ʸ',
  a: 'ᵃ',
  b: 'ᵇ',
  c: 'ᶜ',
  d: 'ᵈ',
  e: 'ᵉ',
  k: 'ᵏ',
  m: 'ᵐ',
  o: 'ᵒ',
  p: 'ᵖ',
  r: 'ʳ',
  s: 'ˢ',
  t: 'ᵗ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '−': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
};

const SIMPLE_FRACTIONS: Record<string, string> = {
  '1/2': '½',
  '1/3': '⅓',
  '2/3': '⅔',
  '1/4': '¼',
  '3/4': '¾',
  '1/5': '⅕',
  '2/5': '⅖',
  '3/5': '⅗',
  '4/5': '⅘',
  '1/6': '⅙',
  '5/6': '⅚',
  '1/8': '⅛',
  '3/8': '⅜',
  '5/8': '⅝',
  '7/8': '⅞',
};

const LATEX_SYMBOLS: [string, string][] = [
  // Multi-letter commands first so shorter prefixes never collide
  ['\\Longleftrightarrow', '⇔'],
  ['\\Leftrightarrow', '⇔'],
  ['\\leftrightarrow', '↔'],
  ['\\longrightarrow', '→'],
  ['\\longleftarrow', '←'],
  ['\\Longrightarrow', '⇒'],
  ['\\Longleftarrow', '⇐'],
  ['\\Rightarrow', '⇒'],
  ['\\Leftarrow', '⇐'],
  ['\\rightarrow', '→'],
  ['\\leftarrow', '←'],
  ['\\implies', '⇒'],
  ['\\uparrow', '↑'],
  ['\\downarrow', '↓'],
  ['\\varepsilon', 'ε'],
  ['\\vartheta', 'θ'],
  ['\\varphi', 'φ'],
  ['\\varrho', 'ρ'],
  ['\\varsigma', 'ς'],
  ['\\therefore', '∴'],
  ['\\because', '∵'],
  ['\\parallel', '∥'],
  ['\\triangle', '△'],
  ['\\subseteq', '⊆'],
  ['\\supseteq', '⊇'],
  ['\\emptyset', '∅'],
  ['\\varnothing', '∅'],
  ['\\partial', '∂'],
  ['\\epsilon', 'ε'],
  ['\\upsilon', 'υ'],
  ['\\Upsilon', 'Υ'],
  ['\\Lambda', 'Λ'],
  ['\\lambda', 'λ'],
  ['\\propto', '∝'],
  ['\\approx', '≈'],
  ['\\degree', '°'],
  ['\\forall', '∀'],
  ['\\exists', '∃'],
  ['\\subset', '⊂'],
  ['\\supset', '⊃'],
  ['\\notin', '∉'],
  ['\\infty', '∞'],
  ['\\equiv', '≡'],
  ['\\nabla', '∇'],
  ['\\angle', '∠'],
  ['\\times', '×'],
  ['\\alpha', 'α'],
  ['\\gamma', 'γ'],
  ['\\Gamma', 'Γ'],
  ['\\delta', 'δ'],
  ['\\Delta', 'Δ'],
  ['\\theta', 'θ'],
  ['\\Theta', 'Θ'],
  ['\\kappa', 'κ'],
  ['\\sigma', 'σ'],
  ['\\Sigma', 'Σ'],
  ['\\omega', 'ω'],
  ['\\Omega', 'Ω'],
  ['\\qquad', '  '],
  ['\\quad', ' '],
  ['\\cdot', '·'],
  ['\\beta', 'β'],
  ['\\zeta', 'ζ'],
  ['\\iota', 'ι'],
  ['\\cong', '≅'],
  ['\\perp', '⊥'],
  ['\\prod', '∏'],
  ['\\oint', '∮'],
  ['\\left', ''],
  ['\\right', ''],
  ['\\div', '÷'],
  ['\\neq', '≠'],
  ['\\leq', '≤'],
  ['\\geq', '≥'],
  ['\\sum', '∑'],
  ['\\int', '∫'],
  ['\\cup', '∪'],
  ['\\cap', '∩'],
  ['\\eta', 'η'],
  ['\\phi', 'φ'],
  ['\\Phi', 'Φ'],
  ['\\chi', 'χ'],
  ['\\psi', 'ψ'],
  ['\\Psi', 'Ψ'],
  ['\\rho', 'ρ'],
  ['\\tau', 'τ'],
  ['\\circ', '°'],
  ['\\sim', '∼'],
  ['\\iff', '⇔'],
  ['\\sin', 'sin'],
  ['\\cos', 'cos'],
  ['\\tan', 'tan'],
  ['\\cot', 'cot'],
  ['\\sec', 'sec'],
  ['\\csc', 'csc'],
  ['\\log', 'log'],
  ['\\lim', 'lim'],
  ['\\max', 'max'],
  ['\\min', 'min'],
  ['\\exp', 'exp'],
  ['\\deg', '°'],
  ['\\pm', '±'],
  ['\\mp', '∓'],
  ['\\ne', '≠'],
  ['\\le', '≤'],
  ['\\ge', '≥'],
  ['\\ll', '≪'],
  ['\\gg', '≫'],
  ['\\to', '→'],
  ['\\in', '∈'],
  ['\\pi', 'π'],
  ['\\Pi', 'Π'],
  ['\\mu', 'μ'],
  ['\\nu', 'ν'],
  ['\\xi', 'ξ'],
  ['\\Xi', 'Ξ'],
  ['\\ln', 'ln'],
  ['\\,', ' '],
  ['\\;', ' '],
  ['\\:', ' '],
  ['\\!', ''],
  ['\\%', '%'],
];

function toSuperscript(str: string): string | null {
  const clean = str.trim();
  if (!clean) return null;
  let out = '';
  for (const ch of clean) {
    const mapped = SUPERSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

function toSubscript(str: string): string | null {
  const clean = str.trim();
  if (!clean) return null;
  let out = '';
  for (const ch of clean) {
    const mapped = SUBSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

/** Extract a balanced {...} argument starting at index `start` (must point to `{`). */
function readBraceGroup(src: string, start: number): { content: string; end: number } | null {
  if (src[start] !== '{') return null;
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(start + 1, i), end: i + 1 };
      }
    }
  }
  return null;
}

function replaceLatexMacro1(src: string, macro: string, transform: (arg: string) => string): string {
  let result = '';
  let i = 0;
  while (i < src.length) {
    const idx = src.indexOf(macro, i);
    if (idx === -1) {
      result += src.slice(i);
      break;
    }
    const after = idx + macro.length;
    // Ensure macro boundary (not a prefix of a longer command)
    if (/[a-zA-Z]/.test(src[after] || '')) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    let cursor = after;
    while (cursor < src.length && src[cursor] === ' ') cursor++;
    const g = readBraceGroup(src, cursor);
    if (!g) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    result += src.slice(i, idx) + transform(g.content);
    i = g.end;
  }
  return result;
}

function replaceLatexFrac(src: string, macro: string): string {
  let result = '';
  let i = 0;
  while (i < src.length) {
    const idx = src.indexOf(macro, i);
    if (idx === -1) {
      result += src.slice(i);
      break;
    }
    const after = idx + macro.length;
    if (/[a-zA-Z]/.test(src[after] || '')) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    let cursor = after;
    while (cursor < src.length && src[cursor] === ' ') cursor++;
    const numGroup = readBraceGroup(src, cursor);
    if (!numGroup) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    cursor = numGroup.end;
    while (cursor < src.length && src[cursor] === ' ') cursor++;
    const denGroup = readBraceGroup(src, cursor);
    if (!denGroup) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    const num = convertLatexFragment(numGroup.content.trim());
    const den = convertLatexFragment(denGroup.content.trim());
    const simpleKey = `${num}/${den}`;
    let formatted: string;
    if (SIMPLE_FRACTIONS[simpleKey]) {
      formatted = SIMPLE_FRACTIONS[simpleKey];
    } else {
      const wrapNum = /[+\-−\s]/.test(num) ? `(${num})` : num;
      const wrapDen = /[+\-−\s×·/]/.test(den) ? `(${den})` : den;
      formatted = `${wrapNum}/${wrapDen}`;
    }
    result += src.slice(i, idx) + formatted;
    i = denGroup.end;
  }
  return result;
}

function replaceLatexSqrt(src: string): string {
  let result = '';
  let i = 0;
  const macro = '\\sqrt';
  while (i < src.length) {
    const idx = src.indexOf(macro, i);
    if (idx === -1) {
      result += src.slice(i);
      break;
    }
    const after = idx + macro.length;
    if (/[a-zA-Z]/.test(src[after] || '')) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    let cursor = after;
    while (cursor < src.length && src[cursor] === ' ') cursor++;
    let rootIndex = '';
    if (src[cursor] === '[') {
      const closeBracket = src.indexOf(']', cursor + 1);
      if (closeBracket !== -1) {
        rootIndex = src.slice(cursor + 1, closeBracket).trim();
        cursor = closeBracket + 1;
        while (cursor < src.length && src[cursor] === ' ') cursor++;
      }
    }
    const g = readBraceGroup(src, cursor);
    if (!g) {
      result += src.slice(i, after);
      i = after;
      continue;
    }
    const inner = convertLatexFragment(g.content.trim());
    const isSimple = /^[a-zA-Z0-9.πθ]+$/.test(inner);
    const body = isSimple ? inner : `(${inner})`;
    let prefix = '√';
    if (rootIndex === '3') prefix = '∛';
    else if (rootIndex === '4') prefix = '∜';
    else if (rootIndex) {
      const sup = toSuperscript(rootIndex);
      prefix = `${sup || `${rootIndex}-`}√`;
    }
    result += src.slice(i, idx) + `${prefix}${body}`;
    i = g.end;
  }
  return result;
}

function convertLatexFragment(raw: string): string {
  let s = raw;

  // Replace environment tags cleanly
  s = s.replace(/\\begin\{[a-zA-Z*]+\}/g, '\n');
  s = s.replace(/\\end\{[a-zA-Z*]+\}/g, '\n');
  // Line breaks inside LaTeX math (\\)
  s = s.replace(/\\\\\s*/g, '\n');

  // Unwrap styling/text commands (run twice for nested cases)
  const unwrapMacros = [
    '\\text',
    '\\textbf',
    '\\textit',
    '\\textrm',
    '\\mathrm',
    '\\mathbf',
    '\\mathit',
    '\\mathcal',
    '\\operatorname',
    '\\boxed',
    '\\cancel',
    '\\underline',
    '\\overline',
  ];
  for (let pass = 0; pass < 3; pass++) {
    for (const m of unwrapMacros) {
      s = replaceLatexMacro1(s, m, (arg) => arg);
    }
    s = replaceLatexMacro1(s, '\\vec', (arg) => `${arg}\u20d7`);
    s = replaceLatexMacro1(s, '\\bar', (arg) => `${arg}\u0304`);
    s = replaceLatexMacro1(s, '\\hat', (arg) => `${arg}\u0302`);
    s = replaceLatexFrac(s, '\\dfrac');
    s = replaceLatexFrac(s, '\\tfrac');
    s = replaceLatexFrac(s, '\\frac');
    s = replaceLatexSqrt(s);
  }

  // Degree notation: ^{\circ} or ^\circ
  s = s.replace(/\^\{\s*\\circ\s*\}|\^\s*\\circ\b/g, '°');

  // Replace named LaTeX symbols
  for (const [cmd, glyph] of LATEX_SYMBOLS) {
    if (cmd.startsWith('\\') && /^\\[a-zA-Z]+$/.test(cmd)) {
      const re = new RegExp(`${cmd.replace('\\', '\\\\')}(?![a-zA-Z])`, 'g');
      s = s.replace(re, glyph);
    } else {
      s = s.split(cmd).join(glyph);
    }
  }

  // Convert superscripts: ^{...} and ^x
  s = s.replace(/\^\{([^{}]+)\}/g, (_match, exp) => {
    const sup = toSuperscript(exp);
    return sup ?? `^(${exp})`;
  });
  s = s.replace(/\^(-?\d+|[nxyi+-])(?![a-zA-Z0-9])/g, (_match, exp) => {
    const sup = toSuperscript(exp);
    return sup ?? `^${exp}`;
  });

  // Convert subscripts: _{...} and _0 / _2 etc. (also supports chemical formulas like H_2O, H_2SO_4, C_6H_12O_6)
  s = s.replace(/_\{([^{}]+)\}/g, (_match, sub) => {
    const mapped = toSubscript(sub);
    return mapped ?? `(${sub})`;
  });
  s = s.replace(/([A-Z][a-z]?)_(\d+)(?![a-z_])/g, (_match, el, digits) => {
    const mapped = toSubscript(digits);
    return mapped ? `${el}${mapped}` : `${el}_${digits}`;
  });
  s = s.replace(/([A-Za-zθωλμ])_(\d+)(?![A-Za-z0-9_])/g, (_match, base, digits) => {
    const mapped = toSubscript(digits);
    return mapped ? `${base}${mapped}` : `${base}_${digits}`;
  });
  s = s.replace(/([A-Za-z])_([ijkmn0123456789])(?![A-Za-z0-9_])/g, (_match, base, ch) => {
    const mapped = toSubscript(ch);
    return mapped ? `${base}${mapped}` : `${base}_${ch}`;
  });

  // Clean remaining lone LaTeX backslashes before spaces/braces
  s = s.replace(/\\\{/g, '{').replace(/\\\}/g, '}');
  s = s.replace(/\\([a-zA-Z]+)/g, '$1');

  // Remove redundant alignment ampersands in aligned math
  s = s.replace(/\s*&\s*=\s*/g, ' = ');

  return s;
}

function normalizeAcademicSymbols(
  input: string | null | undefined,
  options: { preserveRichMarkdown: boolean }
): string {
  if (!input || typeof input !== 'string') return '';

  let s = input.replace(/\r\n/g, '\n');

  // 1. Strip markdown code fences (keep inner human content)
  s = s.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1');

  // 2. Unwrap LaTeX display/inline blocks: $$...$$, \[...\], \(...\)
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner) => `\n${convertLatexFragment(inner).trim()}\n`);
  s = s.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `\n${convertLatexFragment(inner).trim()}\n`);
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => convertLatexFragment(inner).trim());

  // 3. Unwrap inline $...$ math (avoid stripping currency like "$5 and $10")
  s = s.replace(/\$([^$\n]{1,180})\$/g, (match, inner) => {
    const trimmed = inner.trim();
    if (!trimmed) return match;
    const looksLikeMath =
      /[\\^_{}=×÷±<>≈≠≤≥√]/.test(trimmed) ||
      /^[a-zA-Z0-9+\-*/().\s,]+$/.test(trimmed);
    if (!looksLikeMath) return match;
    if (/^\d[\d.,]*\s+(to|and|or|per)\b/i.test(trimmed)) return match;
    return convertLatexFragment(trimmed);
  });

  // 4. Also convert any stray bare LaTeX commands outside math delimiters
  if (/\\[a-zA-Z]+|\^\{|_\{|\^[0-9-]/.test(s)) {
    s = convertLatexFragment(s);
  } else {
    s = s.replace(/\^(-?\d+)(?![a-zA-Z0-9])/g, (_m, exp) => toSuperscript(exp) ?? `^${exp}`);
    s = s.replace(/([A-Z][a-z]?)_(\d+)(?![a-z_])/g, (_m, el, d) => {
      const mapped = toSubscript(d);
      return mapped ? `${el}${mapped}` : `${el}_${d}`;
    });
    s = s.replace(/([A-Za-z])_(\d+)(?![A-Za-z0-9_])/g, (_m, base, d) => {
      const mapped = toSubscript(d);
      return mapped ? `${base}${mapped}` : `${base}_${d}`;
    });
  }

  // 5. Convert remaining common superscript words/powers: x^2, s^2, m/s^2, 10^8
  s = s.replace(/([a-zA-Z0-9)])\^(-?\d+|[nxy])/g, (_m, base, exp) => {
    const sup = toSuperscript(exp);
    return sup ? `${base}${sup}` : `${base}^${exp}`;
  });

  if (!options.preserveRichMarkdown) {
    // 6. Convert Markdown headings (#, ##, ###) to clean plain headings
    s = s.replace(/^[ \t]*#{1,6}[ \t]+(.+?)[ \t]*$/gm, '$1');

    // 7. Convert Markdown horizontal rules to clean subtle line
    s = s.replace(/^[ \t]*[-*_]{3,}[ \t]*$/gm, '');

    // 8. Convert Markdown bullet prefixes (* item / - item) to human bullets (• item)
    s = s.replace(/^([ \t]*)[*-][ \t]+/gm, '$1• ');

    // 9. Strip inline backticks (`code`)
    s = s.replace(/`([^`\n]+)`/g, '$1');

    // 10. Strip bold/italic markdown markers (**bold**, __bold__, *italic*)
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '$1');
    s = s.replace(/__([^_\n]+)__/g, '$1');
    s = s.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '$1');
  } else {
    // Strip inline backticks while preserving Markdown tables, headings (#), bullets, and **bold**
    s = s.replace(/`([^`\n]+)`/g, '$1');
    // Convert leading "* " bullets to "- " so * doesn't collide with bold/italic heuristics
    s = s.replace(/^([ \t]*)\*[ \t]+/gm, '$1- ');
  }

  // 11. Convert ASCII comparison/arrow/math symbols to human textbook symbols
  // Protect Markdown table separator lines (| :--- | :---: | --- |) before replacing "--" / "<->"
  const lines = s.split('\n').map((line) => {
    const trimmedLine = line.trim();
    const isTableSeparator =
      trimmedLine.startsWith('|') && /^\|[\s:|-]+\|?$/.test(trimmedLine) && trimmedLine.includes('-');
    if (isTableSeparator) {
      return line;
    }
    let out = line;
    out = out.replace(/<->/g, '↔');
    out = out.replace(/<=>/g, '⇔');
    out = out.replace(/-->/g, '→');
    out = out.replace(/->/g, '→');
    out = out.replace(/=>/g, '⇒');
    out = out.replace(/<=/g, '≤');
    out = out.replace(/>=/g, '≥');
    out = out.replace(/!=/g, '≠');
    out = out.replace(/\+\/-/g, '±');
    out = out.replace(/\+-/g, '±');
    out = out.replace(/(\d|\))\s*\*\s*(\d|\(|[a-zA-Z√πθ])/g, '$1 × $2');
    out = out.replace(/\b([a-zA-Z])\s*\*\s*([a-zA-Z0-9(])/g, '$1 × $2');
    out = out.replace(/(^|[\s(=|])(1\/2|1\/3|2\/3|1\/4|3\/4)(?=[\s),.|]|$)/g, (_m, lead, frac) => {
      return `${lead}${SIMPLE_FRACTIONS[frac] || frac}`;
    });
    return out;
  });
  s = lines.join('\n');

  // 13. Clean up accidental spaces before punctuation & excessive blank lines
  s = s.replace(/[ \t]+\n/g, '\n');
  s = s.replace(/\n{3,}/g, '\n\n');
  s = s.replace(/[ \t]{2,}/g, (match) => (match.length > 4 ? '  ' : match));

  return s.trim();
}

export function humanizeAIText(input: string | null | undefined): string {
  return normalizeAcademicSymbols(input, { preserveRichMarkdown: false });
}

export function humanizeAIRichText(input: string | null | undefined): string {
  return normalizeAcademicSymbols(input, { preserveRichMarkdown: true });
}
