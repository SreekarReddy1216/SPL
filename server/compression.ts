import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const COMPRESSIBLE_CONTENT_TYPE =
  /^(application\/json|text\/|application\/javascript|application\/xml|image\/svg\+xml)/i;

/**
 * Lightweight zero-dependency gzip compression middleware for JSON, HTML, CSS & JS.
 * Automatically skips Server-Sent Events (/api/events), HEAD requests, and small payloads (< 1 KB).
 */
export function gzipCompressionMiddleware(minBytes = 1024) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'HEAD' || req.path === '/api/events') {
      next();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(acceptEncoding)) {
      next();
      return;
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const chunks: Buffer[] = [];
    let decided = false;
    let passthrough = false;

    const shouldCompress = (): boolean => {
      if (res.headersSent) return false;
      if (res.getHeader('Content-Encoding')) return false;
      const ct = String(res.getHeader('Content-Type') || '');
      if (ct.includes('text/event-stream')) return false;
      if (ct && !COMPRESSIBLE_CONTENT_TYPE.test(ct)) return false;
      return true;
    };

    res.write = ((chunk: any, encoding?: any, cb?: any): boolean => {
      if (passthrough) {
        return origWrite(chunk, encoding, cb);
      }
      if (!decided) {
        if (!shouldCompress()) {
          decided = true;
          passthrough = true;
          return origWrite(chunk, encoding, cb);
        }
      }
      if (chunk !== undefined && chunk !== null) {
        const buf = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
        chunks.push(buf);
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    }) as typeof res.write;

    res.end = ((chunk?: any, encoding?: any, cb?: any): Response => {
      if (typeof chunk === 'function') {
        cb = chunk;
        chunk = undefined;
      } else if (typeof encoding === 'function') {
        cb = encoding;
        encoding = undefined;
      }

      if (passthrough) {
        return origEnd(chunk, encoding, cb);
      }

      if (chunk !== undefined && chunk !== null) {
        const buf = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
        chunks.push(buf);
      }

      const raw = Buffer.concat(chunks);
      if (raw.length < minBytes || !shouldCompress()) {
        if (raw.length > 0 && !res.headersSent && !res.getHeader('Content-Length')) {
          res.setHeader('Content-Length', raw.length);
        }
        return origEnd(raw, cb);
      }

      try {
        const compressed = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_SPEED });
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', compressed.length);
        return origEnd(compressed, cb);
      } catch {
        return origEnd(raw, cb);
      }
    }) as typeof res.end;

    next();
  };
}
