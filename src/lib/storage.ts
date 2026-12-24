export interface UploadProgressCallback {
  (progress: number): void;
}

/**
 * Uploads a media file or video recording Blob via the backend `/api/upload/media` route
 * (ready to be swapped to Cloudflare R2, Cloudinary, ImageKit, or Supabase Storage).
 * Falls back to a local data URL if the upload endpoint is temporarily unavailable.
 */
export async function uploadMedia(
  fileOrBlob: File | Blob,
  pathOrName: string,
  onProgress?: UploadProgressCallback
): Promise<string> {
  if (onProgress) onProgress(10);

  if (!fileOrBlob) {
    if (onProgress) onProgress(100);
    return '';
  }

  try {
    const isVideo =
      (typeof fileOrBlob.type === 'string' && fileOrBlob.type.includes('video')) ||
      pathOrName.includes('video');
    const folder = isVideo ? 'teacher-videos' : 'question-images';
    const fileName = (fileOrBlob as File)?.name || `${Date.now()}.${isVideo ? 'webm' : 'jpg'}`;

    // 1. Convert to Base64 data URL
    const base64Data = await blobToDataUrl(fileOrBlob);
    if (onProgress) onProgress(35);

    if (base64Data) {
      // 2. Persist via server-side media upload endpoint
      try {
        const response = await fetch('/api/upload/media', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileBase64: base64Data,
            fileName,
            mimeType: fileOrBlob.type || (isVideo ? 'video/webm' : 'image/jpeg'),
            folder,
          }),
        });

        if (onProgress) onProgress(85);

        if (response.ok) {
          const data = await response.json();
          if (data?.url) {
            if (onProgress) onProgress(100);
            return data.url;
          }
        }
      } catch (fetchErr) {
        console.warn('Backend storage upload notice:', fetchErr);
      }
    }

    if (onProgress) onProgress(100);
    return base64Data || '';
  } catch (err) {
    console.warn('Storage pipeline caught notice:', err);
    if (onProgress) onProgress(100);
    return '';
  }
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
