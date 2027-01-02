export interface OfflineVaultItem {
  id: string;
  kind: 'pdf' | 'video';
  title: string;
  subtitle?: string;
  url: string;
  fileName?: string;
  mimeType: string;
  sizeBytes: number;
  savedAt: string;
}

const CACHE_NAME = 'edunova-offline-media-v1';
const INDEX_KEY = 'edunova_offline_items_v1';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function buildOfflineItemId(kind: 'pdf' | 'video', url: string): string {
  return `${kind}:${url.trim()}`;
}

export function listOfflineItems(): OfflineVaultItem[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.url === 'string')
      .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch {
    return [];
  }
}

function writeOfflineItems(items: OfflineVaultItem[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('edunova-offline-updated'));
  } catch {
    // ignore storage quota error
  }
}

export function isSavedOffline(kind: 'pdf' | 'video', url: string): boolean {
  if (!url) return false;
  const id = buildOfflineItemId(kind, url);
  return listOfflineItems().some((item) => item.id === id);
}

export function getOfflineItem(kind: 'pdf' | 'video', url: string): OfflineVaultItem | null {
  if (!url) return null;
  const id = buildOfflineItemId(kind, url);
  return listOfflineItems().find((item) => item.id === id) || null;
}

export function isCacheApiSupported(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

export function getTotalOfflineBytes(): number {
  return listOfflineItems().reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0);
}

export async function saveItemOffline(
  params: {
    kind: 'pdf' | 'video';
    url: string;
    title: string;
    subtitle?: string;
    fileName?: string;
  },
  onProgress?: (pct: number) => void
): Promise<OfflineVaultItem> {
  if (!isCacheApiSupported()) {
    throw new Error('Offline storage is not supported in this browser.');
  }
  const cleanUrl = params.url.trim();
  if (!cleanUrl) {
    throw new Error('Missing file URL.');
  }

  onProgress?.(5);
  const res = await fetch(cleanUrl, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Could not download file (${res.status}).`);
  }

  const contentType = res.headers.get('content-type') || (params.kind === 'pdf' ? 'application/pdf' : 'video/mp4');
  const totalHeader = Number(res.headers.get('content-length') || '0');
  let blob: Blob;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        if (totalHeader > 0) {
          onProgress?.(Math.min(96, Math.round((loaded / totalHeader) * 95)));
        } else {
          onProgress?.(Math.min(90, Math.round(20 + Math.log10(loaded + 1) * 10)));
        }
      }
    }
    blob = new Blob(chunks as BlobPart[], { type: contentType });
  } else {
    blob = await res.blob();
  }

  const cache = await caches.open(CACHE_NAME);
  const cacheResponse = new Response(blob, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(blob.size),
    },
  });
  await cache.put(cleanUrl, cacheResponse);

  const item: OfflineVaultItem = {
    id: buildOfflineItemId(params.kind, cleanUrl),
    kind: params.kind,
    title: params.title || params.fileName || (params.kind === 'pdf' ? 'Study PDF' : 'Class Replay'),
    subtitle: params.subtitle,
    url: cleanUrl,
    fileName: params.fileName,
    mimeType: contentType,
    sizeBytes: blob.size,
    savedAt: new Date().toISOString(),
  };

  const next = [item, ...listOfflineItems().filter((x) => x.id !== item.id)];
  writeOfflineItems(next);
  onProgress?.(100);
  return item;
}

export async function removeOfflineItem(kind: 'pdf' | 'video', url: string): Promise<void> {
  const cleanUrl = url.trim();
  const id = buildOfflineItemId(kind, cleanUrl);
  if (isCacheApiSupported() && cleanUrl) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.delete(cleanUrl);
    } catch {
      // ignore
    }
  }
  const next = listOfflineItems().filter((item) => item.id !== id);
  writeOfflineItems(next);
}

export async function clearAllOfflineItems(): Promise<void> {
  if (isCacheApiSupported()) {
    try {
      await caches.delete(CACHE_NAME);
    } catch {
      // ignore
    }
  }
  writeOfflineItems([]);
}

export async function getOfflineBlobUrl(url: string): Promise<string | null> {
  if (!isCacheApiSupported() || !url) return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(url.trim());
    if (!match) return null;
    const blob = await match.blob();
    if (!blob || blob.size === 0) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
