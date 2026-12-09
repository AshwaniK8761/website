// SEC-21 / B1-5: shape limits on every JSON write body, applied once in server.js after express.json().
//
// express.json() already caps the whole body (7 MB). This adds what that cap cannot see: how deep,
// how wide and how long the parts are. Ordinary fields (names, ids, reasons, messages …) get tight
// limits; the few fields that legitimately carry big payloads (uploads as data URLs, blog content,
// kv backups, project files) only inherit the overall 7 MB body cap.
//
// Answers 400 { code: 'input_too_large' | 'input_invalid', field } so the page can show the field.

export const LIMITS = Object.freeze({
  maxDepth: 12,
  maxNodes: 20_000, // every value counted once (objects, arrays, scalars)
  maxKeysPerObject: 200,
  maxArray: 500,
  maxString: 10_000, // ~10 KB of text: longer than any form field the site has
  maxKeyLength: 200,
  bigArray: 5_000, // inside a "big" field
});

// Top-level (or nested) keys whose subtree may hold large text. Everything under them is limited
// only by the 7 MB body cap and maxDepth/maxNodes.
export const BIG_FIELDS = new Set([
  'fileData', 'content', 'sections', 'coverImage', 'image', 'img', 'cover_image_url',
  'value', 'updates', 'meta', 'files', 'attachmentUrl', 'json', 'kv', 'experts', 'domains',
]);

class ShapeError extends Error {
  constructor(code, field, message) {
    super(message);
    this.code = code;
    this.field = field;
  }
}

/** Throws ShapeError when `value` breaks a limit. Exported for tests. */
export function checkShape(value) {
  let nodes = 0;
  const walk = (v, depth, path, big) => {
    if (++nodes > LIMITS.maxNodes) throw new ShapeError('input_too_large', path || 'body', 'The request has too many fields.');
    if (depth > LIMITS.maxDepth) throw new ShapeError('input_too_large', path, 'The request is nested too deeply.');
    if (typeof v === 'string') {
      if (!big && v.length > LIMITS.maxString) throw new ShapeError('input_too_large', path, `${path || 'A field'} is too long (max ${LIMITS.maxString} characters).`);
      return;
    }
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new ShapeError('input_invalid', path, `${path || 'A field'} must be a finite number.`);
      return;
    }
    if (v === null || typeof v === 'boolean') return;
    if (Array.isArray(v)) {
      const max = big ? LIMITS.bigArray : LIMITS.maxArray;
      if (v.length > max) throw new ShapeError('input_too_large', path, `${path || 'A list'} has too many items (max ${max}).`);
      v.forEach((item, i) => walk(item, depth + 1, `${path}[${i}]`, big));
      return;
    }
    if (typeof v === 'object') {
      const keys = Object.keys(v);
      if (keys.length > LIMITS.maxKeysPerObject && !big) throw new ShapeError('input_too_large', path || 'body', 'The request has too many fields.');
      for (const k of keys) {
        if (k.length > LIMITS.maxKeyLength) throw new ShapeError('input_invalid', path, 'A field name is too long.');
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw new ShapeError('input_invalid', path, 'Invalid field name.');
        walk(v[k], depth + 1, path ? `${path}.${k}` : k, big || BIG_FIELDS.has(k));
      }
      return;
    }
    throw new ShapeError('input_invalid', path, `${path || 'A field'} has an unsupported type.`);
  };
  walk(value, 0, '', false);
}

export function jsonShapeGuard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const body = req.body;
  if (body === undefined || body === null || typeof body !== 'object' || Buffer.isBuffer(body)) return next();
  try {
    checkShape(body);
    next();
  } catch (err) {
    if (!(err instanceof ShapeError)) return next(err);
    res.status(400).json({ success: false, code: err.code, field: err.field, error: err.message });
  }
}

/**
 * A link we are willing to store and later render: http(s) only, at most 2048 characters.
 * { sameSite: true } also accepts a site-relative path ("/uploads/x.webp", never "//host").
 */
export function isWebUrl(value, { sameSite = false } = {}) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!s || s.length > 2048) return false;
  if (sameSite && s.startsWith('/') && !s.startsWith('//') && !s.includes('\\')) return true;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && Boolean(u.hostname);
  } catch {
    return false;
  }
}
