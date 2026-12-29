export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string };

export type StudyBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: Array<{ indexLabel: string; text: string }> }
  | { type: 'highlight'; label?: string; text: string }
  | { type: 'paragraph'; text: string };

export function parseInlineSegments(text: string): InlineSegment[] {
  if (!text) return [];
  const segments: InlineSegment[] = [];
  const regex = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|(?<!\w)\*[^*\n]+?\*(?!\w))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      segments.push({ type: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      segments.push({ type: 'italic', text: token.slice(1, -1) });
    } else {
      segments.push({ type: 'text', text: token });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', text }];
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  if (cells.length < 2) return false;
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s+/g, '')));
}

function looksLikeTableRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length >= 2;
}

function isHorizontalRule(line: string): boolean {
  return /^[ \t]*([-*_]){3,}[ \t]*$/.test(line);
}

export function parseStudyBlocks(raw: string): StudyBlock[] {
  if (!raw || typeof raw !== 'string') return [];
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: StudyBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || isHorizontalRule(trimmed)) {
      i++;
      continue;
    }

    // 1. Markdown table detection (Header + Separator + 1..N Rows)
    if (
      i + 1 < lines.length &&
      looksLikeTableRow(line) &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const colCount = headers.length;
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim() || !looksLikeTableRow(rowLine)) break;
        if (isTableSeparatorLine(rowLine)) {
          i++;
          continue;
        }
        const rawCells = splitTableRow(rowLine);
        const normalizedRow = Array.from({ length: colCount }, (_v, idx) => rawCells[idx] ?? '');
        rows.push(normalizedRow);
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // 2. Headings (#, ##, ###, ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i++;
      continue;
    }

    // 3. Highlighted Final Answer / Quick Formula / Recall block
    const cleanForHighlightCheck = trimmed.replace(/\*\*/g, '');
    if (/^(Final Answer|Answer|Quick Rule|Golden Rule|Memory Trick|The Memory Trick)\s*:/i.test(cleanForHighlightCheck)) {
      blocks.push({ type: 'highlight', text: trimmed });
      i++;
      continue;
    }

    // 4. Unordered list (- item, * item, • item)
    if (/^([•*-])\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const curTrimmed = lines[i].trim();
        const m = curTrimmed.match(/^(?:[•*-])\s+(.+)$/);
        if (!m) break;
        items.push(m[1].trim());
        i++;
      }
      if (items.length > 0) {
        blocks.push({ type: 'ul', items });
        continue;
      }
    }

    // 5. Ordered list (1. item or 1) item)
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: Array<{ indexLabel: string; text: string }> = [];
      while (i < lines.length) {
        const curTrimmed = lines[i].trim();
        const m = curTrimmed.match(/^(\d+[.)])\s+(.+)$/);
        if (!m) break;
        items.push({ indexLabel: m[1].replace(/[.)]$/, ''), text: m[2].trim() });
        i++;
      }
      if (items.length > 0) {
        blocks.push({ type: 'ol', items });
        continue;
      }
    }

    // 6. Paragraph (collect adjacent plain prose lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const nextLine = lines[i];
      const nextTrimmed = nextLine.trim();
      if (
        !nextTrimmed ||
        isHorizontalRule(nextTrimmed) ||
        /^(#{1,4})\s+/.test(nextTrimmed) ||
        /^([•*-])\s+/.test(nextTrimmed) ||
        /^\d+[.)]\s+/.test(nextTrimmed) ||
        (i + 1 < lines.length && looksLikeTableRow(nextLine) && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      const nextHighlight = nextTrimmed.replace(/\*\*/g, '');
      if (/^(Final Answer|Answer|Quick Rule|Golden Rule|Memory Trick|The Memory Trick)\s*:/i.test(nextHighlight)) {
        break;
      }
      paraLines.push(nextTrimmed);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

export function tableBlockToCsv(headers: string[], rows: string[][]): string {
  const escape = (cell: string) => {
    const plain = cell.replace(/\*\*/g, '');
    if (/[,"\n]/.test(plain)) {
      return `"${plain.replace(/"/g, '""')}"`;
    }
    return plain;
  };
  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}
