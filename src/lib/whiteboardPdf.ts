import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let workerConfigured = false;

function ensurePdfWorker() {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export interface RenderedPdfPage {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
  isPortrait: boolean;
}

/**
 * Renders every page of a PDF file into a crisp 16:9 landscape JPEG frame.
 * Vertical/portrait pages are automatically centered inside dark (#0b1220)
 * letterbox bars so they look sharp on landscape live class boards, replays,
 * and PNG exports without cropping any text.
 */
export async function renderPdfPagesToLandscapeFrames(
  file: File,
  options: {
    maxPages?: number;
    frameWidth?: number;
    frameHeight?: number;
    jpegQuality?: number;
    onProgress?: (current: number, total: number) => void;
  } = {}
): Promise<{ pages: RenderedPdfPage[]; totalPdfPages: number; truncated: boolean }> {
  ensurePdfWorker();

  const maxPages = Math.max(1, options.maxPages ?? 20);
  const frameWidth = options.frameWidth ?? 1280;
  const frameHeight = options.frameHeight ?? 720;
  const jpegQuality = options.jpegQuality ?? 0.84;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;

  const totalPdfPages = pdf.numPages;
  const pagesToRender = Math.min(totalPdfPages, maxPages);
  const rendered: RenderedPdfPage[] = [];

  for (let pageNum = 1; pageNum <= pagesToRender; pageNum++) {
    options.onProgress?.(pageNum, pagesToRender);
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const isPortrait = baseViewport.height > baseViewport.width;

    // Render PDF page at high sharpness matching the target landscape frame
    const scaleX = (frameWidth * 0.98) / baseViewport.width;
    const scaleY = (frameHeight * 0.98) / baseViewport.height;
    const fitScale = Math.min(scaleX, scaleY);
    const renderViewport = page.getViewport({ scale: Math.max(0.5, Math.min(2.5, fitScale * 1.25)) });

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = Math.round(renderViewport.width);
    pageCanvas.height = Math.round(renderViewport.height);
    const pageCtx = pageCanvas.getContext('2d');
    if (!pageCtx) continue;

    pageCtx.fillStyle = '#ffffff';
    pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

    await page.render({
      canvasContext: pageCtx,
      viewport: renderViewport,
      canvas: pageCanvas,
    } as any).promise;

    // Composite into clean centered 16:9 landscape frame
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = frameWidth;
    frameCanvas.height = frameHeight;
    const fCtx = frameCanvas.getContext('2d');
    if (!fCtx) continue;

    // Dark slate background gives clean letterbox bars if the PDF page is vertical
    fCtx.fillStyle = isPortrait ? '#0b1220' : '#f8fafc';
    fCtx.fillRect(0, 0, frameWidth, frameHeight);

    const drawScale = Math.min(
      (frameWidth - (isPortrait ? 32 : 8)) / pageCanvas.width,
      (frameHeight - (isPortrait ? 20 : 8)) / pageCanvas.height
    );
    const drawW = pageCanvas.width * drawScale;
    const drawH = pageCanvas.height * drawScale;
    const drawX = (frameWidth - drawW) / 2;
    const drawY = (frameHeight - drawH) / 2;

    if (isPortrait) {
      fCtx.save();
      fCtx.shadowColor = 'rgba(0,0,0,0.45)';
      fCtx.shadowBlur = 24;
      fCtx.fillStyle = '#ffffff';
      fCtx.fillRect(drawX, drawY, drawW, drawH);
      fCtx.restore();
    }

    fCtx.drawImage(pageCanvas, drawX, drawY, drawW, drawH);

    const dataUrl = frameCanvas.toDataURL('image/jpeg', jpegQuality);
    rendered.push({
      pageNumber: pageNum,
      dataUrl,
      width: frameWidth,
      height: frameHeight,
      isPortrait,
    });
  }

  try {
    await loadingTask.destroy();
  } catch {
    // ignore cleanup error
  }

  return {
    pages: rendered,
    totalPdfPages,
    truncated: totalPdfPages > maxPages,
  };
}

/**
 * Fits an uploaded image inside a clean landscape bounding box without distortion.
 * Vertical images keep their portrait aspect ratio centered inside a dark frame option.
 */
export function computeImageFitBox(
  naturalWidth: number,
  naturalHeight: number,
  boardWidth: number,
  boardHeight: number
): { x1: number; y1: number; x2: number; y2: number; isPortrait: boolean } {
  const safeW = Math.max(320, boardWidth);
  const safeH = Math.max(200, boardHeight);
  const targetW = safeW * 0.78;
  const targetH = safeH * 0.76;

  if (naturalWidth <= 0 || naturalHeight <= 0) {
    const x1 = (safeW - targetW) / 2;
    const y1 = (safeH - targetH) / 2;
    return { x1, y1, x2: x1 + targetW, y2: y1 + targetH, isPortrait: false };
  }

  const isPortrait = naturalHeight > naturalWidth;
  // Use a landscape 16:9 box for portrait images with frameBg letterboxing, or exact fit for landscape
  const boxRatio = isPortrait ? 16 / 9 : naturalWidth / naturalHeight;
  let w = targetW;
  let h = w / boxRatio;
  if (h > targetH) {
    h = targetH;
    w = h * boxRatio;
  }
  const x1 = Math.round((safeW - w) / 2);
  const y1 = Math.round((safeH - h) / 2);
  return {
    x1,
    y1,
    x2: Math.round(x1 + w),
    y2: Math.round(y1 + h),
    isPortrait,
  };
}
