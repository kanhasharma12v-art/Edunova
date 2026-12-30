/**
 * Subject-aware Live Class poster resolver.
 * Priority:
 *   1. Teacher/Admin uploaded or custom `posterUrl`
 *   2. Matching subject poster artwork (crisp inline SVG data URI, zero network latency & works offline)
 *   3. Clean default EduNova Live Class poster
 */

export interface SubjectPosterTheme {
  key: string;
  label: string;
  from: string;
  via: string;
  to: string;
  accent: string;
  glyph: string;
}

const POSTER_THEMES: SubjectPosterTheme[] = [
  {
    key: 'physics',
    label: 'Physics',
    from: '#0f172a',
    via: '#1d4ed8',
    to: '#4338ca',
    accent: '#60a5fa',
    glyph: 'atom',
  },
  {
    key: 'chemistry',
    label: 'Chemistry',
    from: '#06281e',
    via: '#047857',
    to: '#0f766e',
    accent: '#34d399',
    glyph: 'flask',
  },
  {
    key: 'mathematics',
    label: 'Mathematics',
    from: '#271204',
    via: '#b45309',
    to: '#c2410c',
    accent: '#fbbf24',
    glyph: 'math',
  },
  {
    key: 'biology',
    label: 'Biology',
    from: '#2d0a1a',
    via: '#be123c',
    to: '#a21caf',
    accent: '#fb7185',
    glyph: 'dna',
  },
  {
    key: 'computer',
    label: 'Computer Science',
    from: '#1e1033',
    via: '#6d28d9',
    to: '#3730a3',
    accent: '#c084fc',
    glyph: 'code',
  },
  {
    key: 'english',
    label: 'English',
    from: '#172554',
    via: '#2563eb',
    to: '#0284c7',
    accent: '#7dd3fc',
    glyph: 'book',
  },
  {
    key: 'hindi',
    label: 'Hindi',
    from: '#3b0a14',
    via: '#c2410c',
    to: '#be123c',
    accent: '#fdba74',
    glyph: 'book',
  },
  {
    key: 'science',
    label: 'Science',
    from: '#082f49',
    via: '#0369a1',
    to: '#0f766e',
    accent: '#38bdf8',
    glyph: 'atom',
  },
  {
    key: 'social',
    label: 'Social Science',
    from: '#2a1a07',
    via: '#a16207',
    to: '#4d7c0f',
    accent: '#fde047',
    glyph: 'globe',
  },
];

const DEFAULT_THEME: SubjectPosterTheme = {
  key: 'default',
  label: 'Live Class',
  from: '#120a3a',
  via: '#4c1d95',
  to: '#2563eb',
  accent: '#a78bfa',
  glyph: 'live',
};

const SVG_CACHE = new Map<string, string>();

function normalizeSubjectKey(name?: string | null, id?: string | null): string {
  return `${id || ''} ${name || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function getSubjectPosterTheme(subjectName?: string | null, subjectId?: string | null): SubjectPosterTheme {
  const token = normalizeSubjectKey(subjectName, subjectId);
  if (!token) return DEFAULT_THEME;
  if (/\b(phy|physics)\b/.test(token)) return POSTER_THEMES[0];
  if (/\b(chem|chemistry)\b/.test(token)) return POSTER_THEMES[1];
  if (/\b(math|maths|mathematics|algebra|calculus|geometry)\b/.test(token)) return POSTER_THEMES[2];
  if (/\b(bio|biology|botany|zoology)\b/.test(token)) return POSTER_THEMES[3];
  if (/\b(computer|coding|cs|python|informatics|it)\b/.test(token)) return POSTER_THEMES[4];
  if (/\b(eng|english|literature|grammar)\b/.test(token)) return POSTER_THEMES[5];
  if (/\b(hin|hindi|sanskrit)\b/.test(token)) return POSTER_THEMES[6];
  if (/\b(sst|social|history|geography|civics|polity|economics)\b/.test(token)) return POSTER_THEMES[8];
  if (/\b(sci|science)\b/.test(token)) return POSTER_THEMES[7];
  return {
    ...DEFAULT_THEME,
    label: (subjectName || '').trim() || 'Live Class',
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderGlyph(glyph: string, accent: string): string {
  switch (glyph) {
    case 'atom':
      return `<g transform="translate(500,180)" fill="none" stroke="${accent}" stroke-width="4" opacity="0.9">
        <ellipse rx="74" ry="26" transform="rotate(-28)"/>
        <ellipse rx="74" ry="26" transform="rotate(28)"/>
        <ellipse rx="74" ry="26" transform="rotate(88)"/>
        <circle r="11" fill="${accent}" stroke="none"/>
      </g>`;
    case 'flask':
      return `<g transform="translate(465,112)" fill="none" stroke="${accent}" stroke-width="5" stroke-linejoin="round" opacity="0.92">
        <path d="M26 0 h26 M32 0 v46 l-28 52 a12 12 0 0 0 10 18 h50 a12 12 0 0 0 10 -18 l-28 -52 v-46"/>
        <path d="M18 82 h42" stroke-opacity="0.7"/>
        <circle cx="32" cy="96" r="5" fill="${accent}" stroke="none"/>
        <circle cx="50" cy="92" r="4" fill="${accent}" stroke="none"/>
        <circle cx="40" cy="64" r="3.5" fill="${accent}" stroke="none"/>
      </g>`;
    case 'math':
      return `<g transform="translate(432,126)" fill="${accent}" font-family="Georgia,serif" font-weight="700" opacity="0.9">
        <text x="0" y="54" font-size="68">&#x2211;</text>
        <text x="58" y="34" font-size="44">&#x03C0;</text>
        <text x="48" y="88" font-size="42">&#x221A;x</text>
        <text x="98" y="72" font-size="38">f(x)</text>
      </g>`;
    case 'dna':
      return `<g transform="translate(468,108)" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" opacity="0.92">
        <path d="M12 0 C 66 28, 66 56, 12 84 C -4 96, 12 114, 48 134"/>
        <path d="M56 0 C 2 28, 2 56, 56 84 C 72 96, 56 114, 20 134"/>
        <line x1="22" y1="22" x2="46" y2="22" stroke-opacity="0.75"/>
        <line x1="20" y1="42" x2="48" y2="42" stroke-opacity="0.75"/>
        <line x1="22" y1="62" x2="46" y2="62" stroke-opacity="0.75"/>
        <line x1="18" y1="106" x2="50" y2="106" stroke-opacity="0.75"/>
      </g>`;
    case 'code':
      return `<g transform="translate(438,142)" fill="none" stroke="${accent}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity="0.92">
        <polyline points="34,10 6,38 34,66"/>
        <polyline points="92,10 120,38 92,66"/>
        <line x1="72" y1="2" x2="54" y2="74"/>
      </g>`;
    case 'book':
      return `<g transform="translate(445,134)" fill="none" stroke="${accent}" stroke-width="5" stroke-linejoin="round" opacity="0.9">
        <path d="M56 14 C36 2, 16 2, 0 12 v72 C16 74, 36 74, 56 86"/>
        <path d="M56 14 C76 2, 96 2, 112 12 v72 C96 74, 76 74, 56 86"/>
        <line x1="56" y1="14" x2="56" y2="86"/>
      </g>`;
    case 'globe':
      return `<g transform="translate(500,178)" fill="none" stroke="${accent}" stroke-width="4.5" opacity="0.9">
        <circle r="56"/>
        <ellipse rx="24" ry="56"/>
        <line x1="-56" y1="0" x2="56" y2="0"/>
        <path d="M-46 -26 H46 M-46 26 H46" stroke-opacity="0.65"/>
      </g>`;
    default:
      return `<g transform="translate(500,178)" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" opacity="0.9">
        <circle r="14" fill="${accent}" stroke="none"/>
        <path d="M-32 -24 a40 40 0 0 0 0 48"/>
        <path d="M32 -24 a40 40 0 0 1 0 48"/>
        <path d="M-52 -38 a64 64 0 0 0 0 76" stroke-opacity="0.6"/>
        <path d="M52 -38 a64 64 0 0 1 0 76" stroke-opacity="0.6"/>
      </g>`;
  }
}

export function isValidPosterUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = String(url).trim();
  return trimmed.startsWith('/uploads/') || trimmed.startsWith('/assets/') || /^https?:\/\//i.test(trimmed);
}

export function getSubjectDefaultPosterDataUrl(
  subjectName?: string | null,
  subjectId?: string | null,
  classLevel?: string | null
): string {
  const theme = getSubjectPosterTheme(subjectName, subjectId);
  const label = ((subjectName || '').trim() || theme.label).slice(0, 26);
  const subLabel = (classLevel || 'Live Classroom').trim().slice(0, 22);
  const cacheKey = `${theme.key}|${label}|${subLabel}`;
  const cached = SVG_CACHE.get(cacheKey);
  if (cached) return cached;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${theme.from}"/>
        <stop offset="52%" stop-color="${theme.via}"/>
        <stop offset="100%" stop-color="${theme.to}"/>
      </linearGradient>
      <radialGradient id="glow" cx="78%" cy="48%" r="48%">
        <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="${theme.accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="640" height="360" fill="url(#bg)"/>
    <rect width="640" height="360" fill="url(#glow)"/>
    <g opacity="0.1" stroke="#ffffff" stroke-width="1">
      <path d="M0 72 H640 M0 144 H640 M0 216 H640 M0 288 H640 M96 0 V360 M192 0 V360 M288 0 V360 M384 0 V360 M480 0 V360 M576 0 V360"/>
    </g>
    ${renderGlyph(theme.glyph, theme.accent)}
    <rect x="38" y="42" width="128" height="30" rx="15" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.28)"/>
    <text x="102" y="62" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="13" font-weight="800" letter-spacing="1">EDUNOVA</text>
    <text x="38" y="218" fill="#ffffff" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="44" font-weight="900">${escapeXml(label)}</text>
    <text x="40" y="256" fill="rgba(255,255,255,0.82)" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="20" font-weight="700">${escapeXml(subLabel)} • Interactive Live Session</text>
    <rect x="40" y="284" width="84" height="5" rx="2.5" fill="${theme.accent}"/>
  </svg>`;

  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  SVG_CACHE.set(cacheKey, uri);
  return uri;
}

export function resolveLiveClassPoster(liveClass: {
  posterUrl?: string | null;
  subjectName?: string | null;
  subjectId?: string | null;
  classLevel?: string | null;
}): string {
  if (isValidPosterUrl(liveClass.posterUrl)) {
    return String(liveClass.posterUrl).trim();
  }
  return getSubjectDefaultPosterDataUrl(
    liveClass.subjectName,
    liveClass.subjectId,
    liveClass.classLevel
  );
}
