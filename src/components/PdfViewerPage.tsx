import React, { useEffect, useRef, useState, useCallback } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import {
  ArrowLeft,
  ZoomIn,
  ZoomOut,
  Download,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Loader2,
  FileText,
  AlertCircle,
  Columns2,
  BookOpen,
  HardDriveDownload,
  Check,
  Trash2,
} from 'lucide-react';
import {
  getOfflineBlobUrl,
  isCacheApiSupported,
  isSavedOffline,
  removeOfflineItem,
  saveItemOffline,
} from '../lib/offlineVault';
import * as pdfjsLib from 'pdfjs-dist';
// @ts-ignore - Vite resolves worker asset URL cleanly at build time
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

interface PdfViewerPageProps {
  url: string;
  title: string;
  subtitle?: string;
  fileName?: string;
  onClose: () => void;
}

export const PdfViewerPage: React.FC<PdfViewerPageProps> = ({
  url,
  title,
  subtitle,
  fileName,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<any>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageInput, setPageInput] = useState<string>('1');
  const [scale, setScale] = useState<number>(1.2);
  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [rendering, setRendering] = useState<boolean>(false);
  const [useFallbackIframe, setUseFallbackIframe] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'single' | 'scroll'>('single');
  const [savedOffline, setSavedOffline] = useState<boolean>(() => isSavedOffline('pdf', url));
  const [savingOffline, setSavingOffline] = useState<boolean>(false);
  const [offlineProgress, setOfflineProgress] = useState<number>(0);
  const [effectiveUrl, setEffectiveUrl] = useState<string>(url);
  const offlineBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setSavedOffline(isSavedOffline('pdf', url));
    setEffectiveUrl(url);
  }, [url]);

  useEffect(() => {
    return () => {
      if (offlineBlobUrlRef.current) {
        URL.revokeObjectURL(offlineBlobUrlRef.current);
        offlineBlobUrlRef.current = null;
      }
    };
  }, []);

  const handleToggleOffline = async () => {
    if (!url || savingOffline) return;
    if (savedOffline) {
      await removeOfflineItem('pdf', url);
      setSavedOffline(false);
      return;
    }
    setSavingOffline(true);
    setOfflineProgress(0);
    try {
      await saveItemOffline(
        {
          kind: 'pdf',
          url,
          title,
          subtitle,
          fileName,
        },
        (pct) => setOfflineProgress(pct)
      );
      setSavedOffline(true);
    } catch (err) {
      console.warn('Offline PDF save failed:', err);
    } finally {
      setSavingOffline(false);
    }
  };

  // Lock body scroll while full-page PDF viewer is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Load PDF document (prefers cached offline copy when available)
  useEffect(() => {
    let cancelled = false;
    let activeTask: any = null;
    setLoading(true);
    setErrorMsg(null);
    setUseFallbackIframe(false);
    setCurrentPage(1);
    setPageInput('1');

    (async () => {
      let targetUrl = url;
      if (isSavedOffline('pdf', url)) {
        const cached = await getOfflineBlobUrl(url);
        if (cached && !cancelled) {
          if (offlineBlobUrlRef.current) URL.revokeObjectURL(offlineBlobUrlRef.current);
          offlineBlobUrlRef.current = cached;
          targetUrl = cached;
          setEffectiveUrl(cached);
        }
      }
      if (cancelled) return;

      activeTask = pdfjsLib.getDocument({
        url: targetUrl,
        withCredentials: false,
      });

      activeTask.promise
        .then((doc: any) => {
          if (cancelled) {
            void doc?.destroy?.().catch(() => {});
            return;
          }
          setPdfDoc(doc);
          setNumPages(doc.numPages);
          setLoading(false);
        })
        .catch((err: any) => {
          if (cancelled) return;
          console.warn('pdf.js canvas viewer failed, switching to embedded viewer:', err);
          setErrorMsg(null);
          setUseFallbackIframe(true);
          setLoading(false);
        });
    })();

    return () => {
      cancelled = true;
      activeTask?.destroy?.().catch(() => {});
    };
  }, [url]);

  const renderSinglePage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current || useFallbackIframe || viewMode !== 'single') return;

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore cancel error
      }
      renderTaskRef.current = null;
    }

    setRendering(true);
    try {
      const page = await pdfDoc.getPage(currentPage);
      const baseViewport = page.getViewport({ scale: 1 });
      let effectiveScale = scale;
      if (fitWidth && containerRef.current) {
        const availableWidth = Math.max(320, containerRef.current.clientWidth - 48);
        effectiveScale = Math.min(2.4, Math.max(0.6, availableWidth / baseViewport.width));
      }
      const viewport = page.getViewport({ scale: effectiveScale });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewport.width, viewport.height);

      const task = page.render({ canvasContext: ctx, viewport, canvas } as any);
      renderTaskRef.current = task;
      await task.promise;
    } catch (err: any) {
      if (err?.name !== 'RenderingCancelledException') {
        console.warn('PDF page render error:', err);
        setUseFallbackIframe(true);
      }
    } finally {
      setRendering(false);
    }
  }, [pdfDoc, currentPage, scale, fitWidth, useFallbackIframe, viewMode]);

  useEffect(() => {
    renderSinglePage();
  }, [renderSinglePage]);

  // Re-render on window resize when fitWidth is enabled
  useEffect(() => {
    if (!fitWidth) return;
    let timer: number | undefined;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => renderSinglePage(), 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(timer);
    };
  }, [fitWidth, renderSinglePage]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setCurrentPage((p) => {
          const next = Math.min(numPages || 1, p + 1);
          setPageInput(String(next));
          return next;
        });
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setCurrentPage((p) => {
          const next = Math.max(1, p - 1);
          setPageInput(String(next));
          return next;
        });
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setFitWidth(false);
        setScale((s) => Math.min(2.6, Number((s + 0.15).toFixed(2))));
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        setFitWidth(false);
        setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [numPages, onClose]);

  const goToPage = (pageNum: number) => {
    const clamped = Math.max(1, Math.min(numPages || 1, pageNum));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
  };

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (Number.isFinite(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  const downloadName = fileName || `${title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950 text-white flex flex-col">
      {/* Top Toolbar */}
      <header className="h-14 sm:h-16 px-3 sm:px-5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-bold text-white truncate flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="truncate">{title}</span>
            </h1>
            {subtitle && (
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">{subtitle}</p>
            )}
          </div>
        </div>

        {/* Center Page Controls (desktop/tablet) */}
        {!useFallbackIframe && numPages > 0 && viewMode === 'single' && (
          <div className="hidden md:flex items-center gap-1.5 bg-slate-800/80 px-2 py-1 rounded-xl border border-slate-700/70">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
              className="p-1.5 rounded-lg hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <form onSubmit={handlePageJumpSubmit} className="flex items-center gap-1.5 text-xs">
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => {
                  const parsed = parseInt(pageInput, 10);
                  if (Number.isFinite(parsed)) goToPage(parsed);
                  else setPageInput(String(currentPage));
                }}
                className="w-11 h-7 rounded-lg bg-slate-950 border border-slate-700 text-center font-bold text-white tabular-nums focus:outline-none focus:ring-1 focus:ring-sky-400"
              />
              <span className="text-slate-400 tabular-nums">/ {numPages}</span>
            </form>
            <button
              type="button"
              disabled={currentPage >= numPages}
              onClick={() => goToPage(currentPage + 1)}
              className="p-1.5 rounded-lg hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Right Zoom + Mode + Download */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!useFallbackIframe && numPages > 0 && (
            <>
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'single' ? 'scroll' : 'single'))}
                className="hidden sm:inline-flex items-center gap-1 h-9 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                title="Switch single page / continuous scroll"
              >
                {viewMode === 'single' ? <Columns2 className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                <span className="hidden lg:inline">{viewMode === 'single' ? 'Scroll All' : 'Single Page'}</span>
              </button>
              <div className="hidden sm:flex items-center gap-1 bg-slate-800/80 rounded-xl px-1.5 py-1 border border-slate-700/70">
                <button
                  type="button"
                  onClick={() => {
                    setFitWidth(false);
                    setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))));
                  }}
                  className="p-1.5 rounded-lg hover:bg-slate-700 cursor-pointer"
                  title="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold tabular-nums w-11 text-center text-slate-200">
                  {fitWidth ? 'Fit' : `${Math.round(scale * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFitWidth(false);
                    setScale((s) => Math.min(2.6, Number((s + 0.15).toFixed(2))));
                  }}
                  className="p-1.5 rounded-lg hover:bg-slate-700 cursor-pointer"
                  title="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFitWidth(true)}
                  className={`p-1.5 rounded-lg cursor-pointer ${fitWidth ? 'bg-sky-600 text-white' : 'hover:bg-slate-700 text-slate-300'}`}
                  title="Fit to width"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}

          {isCacheApiSupported() && (
            <button
              type="button"
              onClick={handleToggleOffline}
              disabled={savingOffline}
              title={savedOffline ? 'Saved for offline reading (click to remove)' : 'Save PDF for offline reading'}
              className={`h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer ${
                savedOffline
                  ? 'bg-emerald-600/90 hover:bg-rose-600 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
              }`}
            >
              {savingOffline ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span className="tabular-nums">{offlineProgress}%</span>
                </>
              ) : savedOffline ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Saved</span>
                  <Trash2 className="w-3 h-3 opacity-80 hidden md:inline" />
                </>
              ) : (
                <>
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Save Offline</span>
                </>
              )}
            </button>
          )}

          <a
            href={getSafeHref(url)}
            download={downloadName}
            className="h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download</span>
          </a>
        </div>
      </header>

      {/* Main Viewport */}
      <main
        ref={containerRef}
        className="flex-1 overflow-auto bg-slate-950 flex flex-col items-center p-3 sm:p-6"
      >
        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-300">
            <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
            <p className="text-sm font-medium">Loading PDF document...</p>
          </div>
        ) : errorMsg ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center max-w-md">
            <AlertCircle className="w-10 h-10 text-rose-400" />
            <p className="text-sm font-semibold text-white">{errorMsg}</p>
            <a
              href={getSafeHref(url)}
              download={downloadName}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white"
            >
              Download PDF Instead
            </a>
          </div>
        ) : useFallbackIframe ? (
          <div className="w-full h-full flex-1 flex flex-col rounded-2xl overflow-hidden bg-white shadow-2xl border border-slate-800">
            <iframe
              src={effectiveUrl}
              title={title}
              className="w-full h-full flex-1 min-h-[75vh] bg-white"
            />
          </div>
        ) : viewMode === 'single' ? (
          <div className="relative flex flex-col items-center gap-3">
            {rendering && (
              <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-slate-900/80 text-[11px] font-medium text-sky-300 flex items-center gap-1.5 z-10">
                <Loader2 className="w-3 h-3 animate-spin" />
                Rendering...
              </div>
            )}
            <canvas
              ref={canvasRef}
              className="rounded-lg shadow-2xl bg-white max-w-full"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5 w-full">
            {pdfDoc &&
              Array.from({ length: numPages }, (_, idx) => (
                <ContinuousPdfPage
                  key={idx + 1}
                  pdfDoc={pdfDoc}
                  pageNumber={idx + 1}
                  scale={scale}
                  fitWidth={fitWidth}
                  containerRef={containerRef}
                />
              ))}
          </div>
        )}
      </main>

      {/* Mobile Bottom Page Controls */}
      {!useFallbackIframe && numPages > 0 && viewMode === 'single' && (
        <footer className="md:hidden h-14 px-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => goToPage(currentPage - 1)}
            className="h-9 px-3 rounded-xl bg-slate-800 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" /> Prev
          </button>
          <span className="text-xs font-bold tabular-nums text-slate-200">
            Page {currentPage} of {numPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= numPages}
            onClick={() => goToPage(currentPage + 1)}
            className="h-9 px-3 rounded-xl bg-slate-800 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </footer>
      )}
    </div>
  );
};

interface ContinuousPdfPageProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  fitWidth: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

const ContinuousPdfPage: React.FC<ContinuousPdfPageProps> = ({
  pdfDoc,
  pageNumber,
  scale,
  fitWidth,
  containerRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let task: any = null;
    pdfDoc.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const baseViewport = page.getViewport({ scale: 1 });
      let effectiveScale = scale;
      if (fitWidth && containerRef.current) {
        const availableWidth = Math.max(300, containerRef.current.clientWidth - 48);
        effectiveScale = Math.min(2.2, Math.max(0.55, availableWidth / baseViewport.width));
      }
      const viewport = page.getViewport({ scale: effectiveScale });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      task = page.render({ canvasContext: ctx, viewport, canvas } as any);
      task.promise.catch(() => {});
    });

    return () => {
      cancelled = true;
      if (task) {
        try {
          task.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, fitWidth, containerRef]);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <canvas ref={canvasRef} className="rounded-lg shadow-xl bg-white max-w-full" />
      <span className="text-[11px] text-slate-400 tabular-nums">Page {pageNumber}</span>
    </div>
  );
};
