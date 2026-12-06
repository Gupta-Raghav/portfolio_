import { createHash, timingSafeEqual } from 'node:crypto';
import { get, put, BlobNotFoundError } from '@vercel/blob';
import { invalidateByTag } from '@vercel/functions';

// Kindle display endpoint.
//   GET  /api/kindle?k=<KINDLE_DEVICE_KEY>   -> current 600x800 PNG (cached at the CDN, purged on upload)
//   POST /api/kindle  X-Upload-Key: <KINDLE_UPLOAD_KEY>, body = 600x800 PNG
// Storage is a dedicated private Blob store (KINDLE_READ_WRITE_TOKEN). Missing configuration fails closed.

const PATHNAME = 'kindle/current.png';
const TAG = 'kindle-current';
const MAX_BYTES = 2 * 1024 * 1024;
const W = 600, H = 800;

function keyMatches(given, expected) {
  if (typeof given !== 'string' || !expected || expected.length < 32) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function send(res, status, body = '') {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(body);
}

function isKindlePng(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 33 || sig.some((v, i) => buf[i] !== v)) return false;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return false;
  return buf.readUInt32BE(16) === W && buf.readUInt32BE(20) === H;
}

async function readBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const token = process.env.KINDLE_READ_WRITE_TOKEN;
  if (!token) return send(res, 503, 'not configured');

  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const k = new URL(req.url, 'http://x').searchParams.get('k');
      if (!keyMatches(k, process.env.KINDLE_DEVICE_KEY)) return send(res, 401, 'unauthorized');
      let result;
      try { result = await get(PATHNAME, { token, access: 'private', useCache: false }); }
      catch (error) { if (error instanceof BlobNotFoundError) return send(res, 404, 'no image yet'); throw error; }
      if (!result || result.statusCode !== 200) return send(res, 404, 'no image yet');
      const png = Buffer.from(await new Response(result.stream).arrayBuffer());
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Length', String(png.length));
      res.setHeader('ETag', result.blob.etag);
      // Browsers and other caches must not keep it; Vercel's CDN may, until an upload purges the tag.
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'max-age=31536000');
      res.setHeader('Vercel-Cache-Tag', TAG);
      return res.end(req.method === 'HEAD' ? undefined : png);
    }

    if (req.method === 'POST') {
      if (!keyMatches(req.headers['x-upload-key'], process.env.KINDLE_UPLOAD_KEY)) return send(res, 401, 'unauthorized');
      const declared = Number(req.headers['content-length'] || 0);
      if (declared > MAX_BYTES) return send(res, 413, 'too large');
      const body = await readBody(req);
      if (!body) return send(res, 413, 'too large');
      if (!isKindlePng(body)) return send(res, 400, `expected a ${W}x${H} PNG`);
      await put(PATHNAME, body, {
        token, access: 'private', contentType: 'image/png',
        addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60
      });
      await invalidateByTag(TAG);
      return send(res, 200, 'ok');
    }

    res.setHeader('Allow', 'GET, HEAD, POST');
    return send(res, 405, 'method not allowed');
  } catch {
    return send(res, 503, 'service unavailable');
  }
}
