const SAFE_IMAGE_DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Validates user- or server-supplied URLs before rendering them inside `<a href>`
 * so `javascript:`, `vbscript:`, or executable `data:` links can never run.
 */
export function getSafeHref(raw?: string | null): string {
  if (typeof raw !== 'string') return '#';
  const trimmed = raw.trim();
  if (!trimmed) return '#';

  // Reject control characters that could smuggle schemes
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return '#';

  // Allow safe same-origin relative paths (block protocol-relative //evil.com)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Allow object/blob URLs generated in-browser for downloads/previews
  if (trimmed.startsWith('blob:')) {
    return trimmed;
  }

  // Allow strictly safe raster image data URLs only (never SVG or HTML)
  if (trimmed.toLowerCase().startsWith('data:')) {
    return SAFE_IMAGE_DATA_URL.test(trimmed) ? trimmed : '#';
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return '#';
  }

  return '#';
}
