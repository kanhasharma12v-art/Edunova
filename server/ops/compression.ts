import zlib from 'zlib';
import type { NextFunction, Request, Response } from 'express';

const COMPRESSIBLE_CONTENT_TYPE = /^(text\/|application\/(json|javascript|xml|x-javascript|manifest\+json)|image\/svg\+xml)/i;
const MIN_COMPRESS_BYTES = 1024;

export function brotliCompressionMiddleware(req: Request, res: Response, next: NextFunction) {
  const accept = String(req.headers['accept-encoding'] || '');
  const supportsBr = /\bbr\b/i.test(accept);
  const supportsGzip = /\bgzip\b/i.test(accept);
  if ((!supportsBr && !supportsGzip) || req.method === 'HEAD') {
    return next();
  }

  // Skip real-time SSE or relay binary frames
  const urlPath = (req.originalUrl || req.path || '').split('?')[0];
  if (urlPath.includes('/live/relay/')) {
    return next();
  }

  res.vary('Accept-Encoding');

  const originalSend = res.send.bind(res);
  res.send = function compressedSend(body?: unknown): Response {
    if (res.headersSent || res.getHeader('Content-Encoding')) {
      return originalSend(body as any);
    }
    const contentType = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_CONTENT_TYPE.test(contentType)) {
      return originalSend(body as any);
    }

    let rawBuffer: Buffer | null = null;
    if (Buffer.isBuffer(body)) {
      rawBuffer = body;
    } else if (typeof body === 'string') {
      rawBuffer = Buffer.from(body, 'utf8');
    }

    if (!rawBuffer || rawBuffer.length < MIN_COMPRESS_BYTES) {
      return originalSend(body as any);
    }

    try {
      if (supportsBr) {
        const compressed = zlib.brotliCompressSync(rawBuffer, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: rawBuffer.length,
          },
        });
        if (compressed.length < rawBuffer.length) {
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Length', String(compressed.length));
          return originalSend(compressed);
        }
      } else if (supportsGzip) {
        const compressed = zlib.gzipSync(rawBuffer, { level: 5 });
        if (compressed.length < rawBuffer.length) {
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(compressed.length));
          return originalSend(compressed);
        }
      }
    } catch {
      // Fallback transparently to uncompressed body
    }

    return originalSend(body as any);
  };

  next();
}
