import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Table2 } from 'lucide-react';
import { humanizeAIRichText } from '../lib/humanizeText';
import { parseInlineSegments, parseStudyBlocks, tableBlockToCsv } from '../lib/markdownBlocks';

interface RichStudyRendererProps {
  text: string;
  className?: string;
}

const renderInline = (text: string) => {
  const segments = parseInlineSegments(text);
  return segments.map((seg, idx) => {
    if (seg.type === 'bold') {
      return (
        <strong key={idx} className="font-bold text-slate-950 dark:text-white">
          {seg.text}
        </strong>
      );
    }
    if (seg.type === 'italic') {
      return (
        <em key={idx} className="italic">
          {seg.text}
        </em>
      );
    }
    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
  });
};

export const RichStudyRenderer: React.FC<RichStudyRendererProps> = ({ text, className = '' }) => {
  const [copiedTableIdx, setCopiedTableIdx] = useState<number | null>(null);

  const normalized = useMemo(() => humanizeAIRichText(text), [text]);
  const blocks = useMemo(() => parseStudyBlocks(normalized), [normalized]);

  const handleCopyCsv = (idx: number, headers: string[], rows: string[][]) => {
    try {
      const csv = tableBlockToCsv(headers, rows);
      navigator.clipboard.writeText(csv);
      setCopiedTableIdx(idx);
      setTimeout(() => setCopiedTableIdx((curr) => (curr === idx ? null : curr)), 1800);
    } catch {}
  };

  const handleDownloadCsv = (idx: number, headers: string[], rows: string[][]) => {
    try {
      const csv = tableBlockToCsv(headers, rows);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `edunova-revision-table-${idx + 1}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {}
  };

  if (blocks.length === 0) {
    return <div className={`whitespace-pre-wrap font-sans ${className}`}>{normalized}</div>;
  }

  return (
    <div className={`space-y-3.5 font-sans leading-relaxed ${className}`}>
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          const sizeClass =
            block.level <= 2
              ? 'text-base sm:text-lg font-extrabold text-slate-950 dark:text-white tracking-tight pt-1'
              : 'text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white tracking-tight pt-1';
          return (
            <h4 key={bIdx} className={sizeClass}>
              {renderInline(block.text)}
            </h4>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={bIdx}
              className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950/60 overflow-hidden my-1"
            >
              <div className="px-3.5 py-2 bg-slate-50/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  <Table2 className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                  <span>Revision Table · {block.rows.length} rows</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleCopyCsv(bIdx, block.headers, block.rows)}
                    className="px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition inline-flex items-center gap-1 cursor-pointer"
                    title="Copy table as CSV"
                  >
                    {copiedTableIdx === bIdx ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy CSV</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv(bIdx, block.headers, block.rows)}
                    className="px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition inline-flex items-center gap-1 cursor-pointer"
                    title="Download CSV"
                  >
                    <Download className="w-3 h-3" />
                    <span className="hidden sm:inline">CSV</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-[13px] tabular-nums">
                  <thead>
                    <tr className="bg-slate-100/70 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className="px-3.5 py-2.5 font-bold text-slate-900 dark:text-white whitespace-nowrap border-r last:border-r-0 border-slate-200/70 dark:border-slate-800/80"
                        >
                          {renderInline(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {block.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="odd:bg-white even:bg-slate-50/50 dark:odd:bg-slate-950/30 dark:even:bg-slate-900/40 hover:bg-blue-50/40 dark:hover:bg-sky-950/20 transition-colors"
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-3.5 py-2.5 text-slate-800 dark:text-slate-200 align-top border-r last:border-r-0 border-slate-200/60 dark:border-slate-800/60 min-w-[90px]"
                          >
                            {renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (block.type === 'highlight') {
          return (
            <div
              key={bIdx}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100 text-xs sm:text-sm font-medium"
            >
              {renderInline(block.text)}
            </div>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-1">
              {block.items.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-blue-600 dark:text-sky-400 font-bold select-none mt-[1px]">•</span>
                  <span className="flex-1">{renderInline(item)}</span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={bIdx} className="space-y-1.5 pl-1 tabular-nums">
              {block.items.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="font-bold text-blue-700 dark:text-sky-400 shrink-0 min-w-[1.25rem]">
                    {item.indexLabel}.
                  </span>
                  <span className="flex-1">{renderInline(item.text)}</span>
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={bIdx} className="whitespace-pre-line">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
};
