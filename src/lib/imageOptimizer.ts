/**
 * Converts raster image files (JPEG/PNG/BMP) to WebP format on the client via Canvas
 * before uploading, reducing bandwidth and storage size while preserving crispness.
 */
export async function convertImageFileToWebP(
  file: File,
  options: { quality?: number; maxDimension?: number } = {}
): Promise<{ file: File; dataUrl: string; converted: boolean; originalBytes: number; outputBytes: number }> {
  const quality = options.quality ?? 0.82;
  const maxDimension = options.maxDimension ?? 1920;
  const originalBytes = file.size;

  const isConvertible =
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    file.type === 'image/png' ||
    file.type === 'image/bmp';

  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Failed to read image'));
      reader.readAsDataURL(blob);
    });

  if (!isConvertible || typeof document === 'undefined') {
    const dataUrl = await readAsDataUrl(file);
    return { file, dataUrl, converted: false, originalBytes, outputBytes: originalBytes };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      let targetW = img.naturalWidth || img.width;
      let targetH = img.naturalHeight || img.height;
      if (targetW > maxDimension || targetH > maxDimension) {
        const scale = Math.min(maxDimension / targetW, maxDimension / targetH);
        targetW = Math.max(1, Math.round(targetW * scale));
        targetH = Math.max(1, Math.round(targetH * scale));
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const webpBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/webp', quality)
      );

      if (!webpBlob || webpBlob.type !== 'image/webp' || webpBlob.size >= originalBytes * 1.05) {
        const dataUrl = await readAsDataUrl(file);
        return { file, dataUrl, converted: false, originalBytes, outputBytes: originalBytes };
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      const webpFile = new File([webpBlob], `${baseName}.webp`, { type: 'image/webp', lastModified: Date.now() });
      const dataUrl = await readAsDataUrl(webpBlob);
      return {
        file: webpFile,
        dataUrl,
        converted: true,
        originalBytes,
        outputBytes: webpBlob.size,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    const dataUrl = await readAsDataUrl(file);
    return { file, dataUrl, converted: false, originalBytes, outputBytes: originalBytes };
  }
}
