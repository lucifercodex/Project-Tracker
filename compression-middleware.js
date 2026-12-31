'use strict';

const zlib = require('zlib');

const COMPRESSIBLE_MIME_RE = /^(?:text\/|application\/(?:json|javascript|ecmascript|xml|x-javascript|manifest\+json)|image\/svg\+xml)/i;

function acceptsBrotli(req) {
  if (!req || !req.headers) return false;
  if (req.headers['x-no-compression']) return false;
  const accept = String(req.headers['accept-encoding'] || '').toLowerCase();
  return /\bbr\b/.test(accept);
}

/**
 * Native Node zlib Brotli (`br`) compression middleware with strict stream
 * cleanup on socket close/aborted so premature disconnects never leak memory.
 */
function createBrotliMiddleware({ threshold = 1024, quality = 4 } = {}) {
  return function brotliMiddleware(req, res, next) {
    if (!acceptsBrotli(req) || req.method === 'HEAD') return next();
    const existingVary = res.getHeader('Vary');
    if (!existingVary) res.setHeader('Vary', 'Accept-Encoding');
    else if (!String(existingVary).toLowerCase().includes('accept-encoding')) {
      res.setHeader('Vary', `${existingVary}, Accept-Encoding`);
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    let decided = false;
    let brotliStream = null;
    let bufferedChunks = [];
    let bufferedSize = 0;

    function destroyBrotli() {
      if (brotliStream) {
        try { brotliStream.destroy(); } catch (_) {}
        brotliStream = null;
      }
      bufferedChunks = [];
    }
    res.once('close', destroyBrotli);

    function shouldCompressResponse() {
      if (res.headersSent) {
        if (res.getHeader('Content-Encoding')) return false;
      }
      if (res.statusCode === 204 || res.statusCode === 304) return false;
      const encoding = res.getHeader('Content-Encoding');
      if (encoding && encoding !== 'identity') return false;
      const contentType = String(res.getHeader('Content-Type') || '');
      if (!contentType || !COMPRESSIBLE_MIME_RE.test(contentType)) return false;
      const cl = Number(res.getHeader('Content-Length'));
      if (Number.isFinite(cl) && cl > 0 && cl < threshold) return false;
      return true;
    }

    function startBrotli() {
      decided = true;
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', 'br');
      brotliStream = zlib.createBrotliCompress({
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: quality
        }
      });
      brotliStream.on('data', chunk => {
        origWrite(chunk);
      });
      brotliStream.on('end', () => {
        origEnd();
      });
      brotliStream.on('error', () => {
        destroyBrotli();
        origEnd();
      });
      for (const chunk of bufferedChunks) {
        brotliStream.write(chunk);
      }
      bufferedChunks = [];
    }

    function passthrough() {
      decided = true;
      for (const chunk of bufferedChunks) {
        origWrite(chunk);
      }
      bufferedChunks = [];
    }

    res.write = function wrappedWrite(chunk, encoding, callback) {
      const cb = typeof encoding === 'function' ? encoding : callback;
      if (decided) {
        if (brotliStream) return brotliStream.write(chunk, typeof encoding === 'string' ? encoding : undefined, cb);
        return origWrite(chunk, encoding, callback);
      }
      if (!shouldCompressResponse()) {
        passthrough();
        return origWrite(chunk, encoding, callback);
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || '', typeof encoding === 'string' ? encoding : 'utf8');
      bufferedChunks.push(buf);
      bufferedSize += buf.length;
      if (bufferedSize >= threshold) {
        startBrotli();
      }
      if (typeof cb === 'function') cb();
      return true;
    };

    res.end = function wrappedEnd(chunk, encoding, callback) {
      const cb = typeof encoding === 'function' ? encoding : callback;
      if (chunk !== undefined && chunk !== null && chunk !== '') {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8');
        if (decided) {
          if (brotliStream) return brotliStream.end(buf, cb);
          return origEnd(buf, cb);
        }
        bufferedChunks.push(buf);
        bufferedSize += buf.length;
      }
      if (decided) {
        if (brotliStream) return brotliStream.end(cb);
        return origEnd(cb);
      }
      if (bufferedSize >= threshold && shouldCompressResponse()) {
        if (typeof cb === 'function') res.once('finish', cb);
        startBrotli();
        return brotliStream.end();
      }
      passthrough();
      return origEnd(cb);
    };

    next();
  };
}

module.exports = { createBrotliMiddleware, acceptsBrotli };
