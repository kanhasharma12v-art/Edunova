import { auth } from './firebase';

export interface UploadProgressCallback {
  (progress: number): void;
}

export interface UploadMediaOptions {
  folder?: 'videos' | 'materials' | 'whiteboard_images' | 'live_recordings' | 'images' | 'audio' | 'community';
  convertWebP?: boolean;
  retries?: number;
  signal?: AbortSignal;
  /** Only opt in for tiny local UI previews that do NOT get written permanently to Firestore/DB. */
  allowLocalPreviewFallback?: boolean;
}

async function getAuthToken(): Promise<string> {
  try {
    const sess = localStorage.getItem('edunova_session_token') || '';
    if (sess) return sess;
  } catch {
    // ignore storage errors
  }
  try {
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    // ignore token errors
  }
  return '';
}

async function uploadWithXhr(
  payload: string,
  onProgress?: UploadProgressCallback,
  signal?: AbortSignal
): Promise<{ status: number; ok: boolean; body: any }> {
  const token = await getAuthToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload/media', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.timeout = 120_000;

    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Upload cancelled.', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(92, Math.max(15, Math.round(15 + (evt.loaded / evt.total) * 77)));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let body: any = {};
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        body = {};
      }
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, body });
    };
    xhr.onerror = () => reject(new Error('Network error while uploading file. Please check your connection.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Please retry with a stronger connection.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'));
    xhr.send(payload);
  });
}

/**
 * Uploads a media file, PDF, document, or video recording Blob to persistent server storage
 * (`/api/upload/media` → Supabase Storage when configured, otherwise persistent disk `/uploads/`).
 * NEVER fakes success by silently saving raw multi-MB Base64 data URLs into the database.
 */
export async function uploadMedia(
  fileOrBlob: File | Blob,
  pathOrName: string,
  onProgress?: UploadProgressCallback,
  options?: UploadMediaOptions
): Promise<string> {
  if (!fileOrBlob) {
    throw new Error('No file selected for upload.');
  }

  onProgress?.(5);

  const isVideo =
    (typeof fileOrBlob.type === 'string' && fileOrBlob.type.includes('video')) ||
    pathOrName.includes('video') ||
    pathOrName.includes('recording');
  const isPdfOrDoc =
    (typeof fileOrBlob.type === 'string' &&
      (fileOrBlob.type.includes('pdf') || fileOrBlob.type.includes('word') || fileOrBlob.type.includes('presentation') || fileOrBlob.type.includes('text'))) ||
    /\.(pdf|doc|docx|ppt|pptx|txt|csv)$/i.test(pathOrName);

  const folder =
    options?.folder ||
    (pathOrName.includes('live_recording')
      ? 'live_recordings'
      : isVideo
      ? 'videos'
      : isPdfOrDoc
      ? 'materials'
      : pathOrName.includes('whiteboard')
      ? 'whiteboard_images'
      : pathOrName.includes('community')
      ? 'community'
      : 'images');

  const fileName =
    (fileOrBlob as File)?.name ||
    pathOrName.split('/').pop() ||
    `${Date.now()}.${isVideo ? 'webm' : isPdfOrDoc ? 'pdf' : 'jpg'}`;

  const base64Data = await blobToDataUrl(fileOrBlob);
  if (!base64Data) {
    throw new Error('Could not read file contents for upload.');
  }
  onProgress?.(15);

  const payload = JSON.stringify({
    fileBase64: base64Data,
    fileName,
    mimeType: fileOrBlob.type || (isVideo ? 'video/webm' : isPdfOrDoc ? 'application/pdf' : 'image/jpeg'),
    folder,
    convertWebP: options?.convertWebP,
  });

  const maxRetries = Math.max(0, Math.min(3, options?.retries ?? 2));
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await uploadWithXhr(payload, onProgress, options?.signal);
      if (resp.ok && resp.body?.url) {
        onProgress?.(100);
        return String(resp.body.url);
      }

      const serverMsg = String(resp.body?.error || `Upload failed (HTTP ${resp.status}).`);
      const retryable = resp.status === 502 || resp.status === 503 || resp.status === 504 || resp.status === 429;
      lastError = new Error(serverMsg);
      if (!retryable || attempt === maxRetries) {
        break;
      }
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }

  if (options?.allowLocalPreviewFallback && base64Data.length < 250_000) {
    onProgress?.(100);
    return base64Data;
  }

  throw lastError || new Error('File upload failed. Please try again.');
}

export function blobToDataUrl(blob: Blob | File | any): Promise<string> {
  return new Promise((resolve) => {
    if (!blob) {
      resolve('');
      return;
    }
    if (typeof blob === 'string') {
      resolve(blob);
      return;
    }
    if (!(blob instanceof Blob)) {
      resolve('');
      return;
    }
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          resolve('');
        }
      };
      reader.onerror = () => {
        console.warn('FileReader notice during media conversion');
        resolve('');
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      console.warn('Exception reading media blob:', err);
      resolve('');
    }
  });
}
