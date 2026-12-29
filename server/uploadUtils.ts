import path from 'path';

export interface BinaryUploadResolution {
  ok: boolean;
  ext: string;
  isPdf: boolean;
  error?: string;
}

const MATERIALS_MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'video/webm': '.webm',
  'video/mp4': '.mp4',
  'audio/webm': '.webm',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
};

const MEDIA_MIME_TO_EXT: Record<string, string> = {
  'video/webm': '.webm',
  'video/mp4': '.mp4',
  'video/x-matroska': '.mkv',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'audio/webm': '.webm',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
};

const ALLOWED_MATERIAL_EXTS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.webm',
  '.mp4',
  '.m4a',
  '.mp3',
]);

const ALLOWED_MEDIA_EXTS = new Set(['.webm', '.mp4', '.mkv', '.mov', '.ogv', '.m4a', '.mp3']);

export function resolveBinaryUploadSpec(params: {
  folder: string;
  mimeType: string;
  fileName?: string;
}): BinaryUploadResolution {
  const folder = String(params.folder || 'live_recordings').trim();
  const mimeType = String(params.mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const rawFileName = String(params.fileName || '').trim().toLowerCase();
  const fileExt = path.extname(rawFileName);
  const isPdfRequest = mimeType === 'application/pdf' || (folder === 'materials' && fileExt === '.pdf');

  if (isPdfRequest) {
    return { ok: true, ext: '.pdf', isPdf: true };
  }

  if (folder === 'materials') {
    if (MATERIALS_MIME_TO_EXT[mimeType]) {
      return { ok: true, ext: MATERIALS_MIME_TO_EXT[mimeType], isPdf: false };
    }
    if (mimeType === 'application/octet-stream' && ALLOWED_MATERIAL_EXTS.has(fileExt)) {
      return { ok: true, ext: fileExt, isPdf: false };
    }
    if (ALLOWED_MATERIAL_EXTS.has(fileExt) && !mimeType) {
      return { ok: true, ext: fileExt, isPdf: false };
    }
    return {
      ok: false,
      ext: '',
      isPdf: false,
      error: 'Unsupported study material file type.',
    };
  }

  const isAllowedMediaMime =
    mimeType.startsWith('video/') ||
    mimeType.startsWith('audio/') ||
    mimeType === 'application/octet-stream';

  if (!isAllowedMediaMime) {
    return {
      ok: false,
      ext: '',
      isPdf: false,
      error: 'Only video or audio files are allowed in this folder.',
    };
  }

  if (MEDIA_MIME_TO_EXT[mimeType]) {
    return { ok: true, ext: MEDIA_MIME_TO_EXT[mimeType], isPdf: false };
  }
  if (ALLOWED_MEDIA_EXTS.has(fileExt)) {
    return { ok: true, ext: fileExt, isPdf: false };
  }
  return {
    ok: true,
    ext: mimeType.includes('mp4') ? '.mp4' : '.webm',
    isPdf: false,
  };
}
