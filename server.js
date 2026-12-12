// Express + Supabase Server for Mentaura Platform
// Run with: node server.js

import dotenv from 'dotenv';
dotenv.config();

import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import { supabase } from './server/supabaseClient.js';
import {
  COLUMNS,
  fetchExpertsListCached,
  isDemoMode,
  EXPERTS_LIST_CACHE_HEADER,
  PROJECT_REVIEW_PAGE_SIZE,
  withCamelAliases,
  isMissingFunction,
  legacyMoneyPathsAllowed,
  clampInt,
  clearMemo,
  fetchExpertsSlim,
  fetchExpertByKeySlim,
  fetchUnverifiedExpertsSlim,
  getWalletBalance,
  getWalletHistory,
  applyWalletTransaction,
  uploadAvatarFromDataUrl
} from './server/egressHelpers.js';
import { handleApiMiddleware } from './server/authHandler.js';
import { resolveCaller, parseOwnedStoragePath, adminEmailsConfigured, verifySessionToken } from './server/session.js';
import { safeKey, safeId, safeEmail, absentOrSafeKey, absentOrSafeEmail } from './server/filterSafe.js';
import { normalizeBookingStatus } from './server/bookingStatus.js';
import { handleDomainApiMiddleware } from './server/domainHandler.js';
import { handleBlogApiMiddleware } from './server/blogHandler.js';
import { jsonShapeGuard, isWebUrl } from './server/inputLimits.js';
import { registerNewsletterRoutes } from './server/newsletter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
// QA SEC-03: Express matched '/api/project-reviews/Activity' to the '/activity' route while the
// guard (which compares lower-case words) let it through. Paths are case-sensitive everywhere now.
app.set('case sensitive routing', true);
const PORT = process.env.PORT || 3000;

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('[server] Unhandled Rejection:', reason);
});

// M12: CORS only for this site's own origin, FRONTEND_URL (comma-separated) and the Vercel
// deployment URL; local development also allows localhost / 127.0.0.1. Others get no CORS
// headers, so browsers block cross-site reads of the API.
const CORS_ORIGINS = String(process.env.FRONTEND_URL || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
const CORS_DEV = !process.env.VERCEL && process.env.NODE_ENV !== 'production';
function corsAllowed(origin, host) {
  if (!origin) return true; // same-origin navigation, curl, server-to-server
  try { if (new URL(origin).host === host) return true; } catch { return false; }
  if (CORS_ORIGINS.includes(origin)) return true;
  if (process.env.VERCEL_URL && origin === `https://${process.env.VERCEL_URL}`) return true;
  return CORS_DEV && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
app.use(cors((req, cb) => cb(null, { origin: corsAllowed(req.headers.origin, req.headers.host) })));
// Body caps: Vercel functions accept at most 4.5 MB anyway; keep JSON small so a bad client
// cannot make an instance parse huge payloads (base64 blog covers are limited to 5 MB in the UI).
app.use(express.json({
  limit: '7mb',
  // Part C: the Razorpay webhook signature is computed over the exact bytes received.
  verify: (req, _res, buf) => { if (String(req.originalUrl || '').startsWith('/api/payment/webhook')) req.rawBody = Buffer.from(buf); }
}));
app.use(express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '5mb' }));
// KYC PDFs: 4 MB (Vercel accepts at most 4.5 MB per request body). QA EXP-003.
const MAX_KYC_PDF_BYTES = 4 * 1024 * 1024;

// Gracefully handle malformed JSON bodies
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ success: false, error: 'Malformed JSON payload' });
  }
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({ success: false, code: 'too_large', error: 'The request is too large.' });
  }
  next(err);
});
// SEC-21 / B1-5: depth, list, field-count and string-length limits on every JSON write body.
app.use(jsonShapeGuard);

/**
 * SEC-18: one way to answer a failed request. An intended 4xx (err.status 400–499 set by our own
 * code) keeps its message; anything else is logged with a short reference code and answered with a
 * generic message, so SQL or provider text never reaches the browser. Users can quote the code.
 */
function sendServerError(res, err, fallback = 'The request could not be completed. Please try again.') {
  const status = Number(err?.status || err?.statusCode);
  if (status >= 400 && status < 500 && typeof err?.message === 'string') {
    return res.status(status).json({ success: false, error: err.message.slice(0, 300) });
  }
  const ref = crypto.randomBytes(4).toString('hex');
  console.error(`[server-error ${ref}]`, err?.message || err);
  const message = typeof fallback === 'string' && !fallback.startsWith('[') ? fallback : 'The request could not be completed. Please try again.';
  if (res.headersSent) return;
  res.status(500).json({ success: false, error: `${message} (reference ${ref})`, ref });
}

// After any write request (POST/PUT/PATCH/DELETE) finishes, drop the short server-side read
// cache so the next read returns the freshly saved data (see server/egressHelpers.js).
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', () => clearMemo());
  next();
});

// Compressed profile photos → public "avatars" bucket (CDN cached). Only the URL is stored in
// the database — never the image itself. The browser compresses to WebP first.
app.post('/api/uploads/avatar', rateLimit('avatar', 12, 60000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const ownerId = [...caller.ids][0];
    if (!ownerId) return res.status(403).json({ success: false, error: 'Account unavailable.' });
    const { fileData, contentType } = req.body || {};
    const url = await uploadAvatarFromDataUrl({ ownerId, fileData, contentType });
    res.json({ success: true, url });
  } catch (err) {
    console.error('[uploads/avatar] failed:', err.message);
    sendServerError(res, err, 'Upload failed.');
  }
});

console.log('🚀 Starting Mentaura Server with Supabase...');

// ============================================================
// HEALTH CHECK
// ============================================================
// B2-12: 'shared' = Upstash answers (limits hold across all server instances); 'per_instance' = not
// configured; 'shared_unreachable' = configured but not answering (limits fall back to per instance).
async function upstashStatus() {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return 'per_instance';
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([['PING']]), signal: AbortSignal.timeout(1500)
    });
    if (!r.ok) return 'shared_unreachable';
    const [p] = await r.json();
    return p?.result === 'PONG' ? 'shared' : 'shared_unreachable';
  } catch { return 'shared_unreachable'; }
}
app.get('/api/health', async (req, res) => {
  try {
    const [db, money] = await Promise.all([
      supabase.from('users').select('id').limit(1),
      supabase.rpc('wallet_balance', { p_email: 'health@check.invalid', p_user_id: null }, { get: true })
    ]);
    if (db.error) throw db.error;
    // Money RPCs (migration 20261126_02) missing: production refuses payments, so report unhealthy.
    if (money.error && isMissingFunction(money.error)) {
      return res.status(legacyMoneyPathsAllowed() ? 200 : 503).json({ success: false, message: 'Database migration 20261126_02 is not installed: payments, refunds and payouts are disabled.', database: 'connected', money: 'migration_missing' });
    }
    // QA SEC-02 / ALL-001: names (never values) of settings that are missing but do not stop the API.
    const warnings = [];
    if (!adminEmailsConfigured()) warnings.push('ADMIN_EMAILS');
    if (!process.env.SESSION_SECRET) warnings.push('SESSION_SECRET');
    if (!process.env.SMTP_USER || !process.env.SMTP_PASSWORD) warnings.push('SMTP_USER/SMTP_PASSWORD');
    // B2-12: set is not enough — a wrong URL/token silently falls back to per-instance limits, so ping it.
    const rateLimits = await upstashStatus();
    if (rateLimits === 'per_instance') warnings.push('UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN');
    else if (rateLimits === 'shared_unreachable') warnings.push('UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN (set, but Upstash did not answer: check the URL and token)');
    if (!process.env.VERCEL_DEPLOY_HOOK_URL) warnings.push('VERCEL_DEPLOY_HOOK_URL'); // B2-7: new articles need a rebuild
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) warnings.push('RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET'); // Part C: wallet top-ups
    if (!process.env.RAZORPAY_WEBHOOK_SECRET) warnings.push('RAZORPAY_WEBHOOK_SECRET');
    if (!process.env.CRON_SECRET) warnings.push('CRON_SECRET'); // B2-8: daily cleanup of abandoned uploads
    // LEGAL-001: the public legal pages need the operator's name, address and Grievance Officer (IT Rules 2021).
    // Vercel passes the same project variables to the build and to this function, so a missing one shows here.
    for (const k of ['VITE_LEGAL_ENTITY', 'VITE_REGISTERED_ADDRESS', 'VITE_GRIEVANCE_OFFICER']) if (!String(process.env[k] || '').trim()) warnings.push(k);
    // QA step 6: names of the 8 Dec migrations that are not applied yet (the features degrade safely
    // without them, but consent is not stored / rules use the old whole-list save / sign-ups answer 503).
    const probes = await Promise.all([
      supabase.from('users').select('terms_accepted_at').limit(1),
      supabase.from('notification_rules').select('id').limit(1),
      supabase.from('newsletter_subscribers').select('id').limit(1),
      supabase.from('blogs_byline_backup_20261208').select('id').limit(1),
      supabase.from('kyc_bucket_config_before_13').select('id').limit(1),
      supabase.rpc('expert_earnings_summary', { p_email: '', p_ids: [] }),
      supabase.from('kv_settings_name_keyed_backup_20261208').select('key').limit(1),
      supabase.from('withdrawal_requests').select('id').limit(1),
      supabase.from('upload_intents').select('path').limit(1)
    ]);
    const pending = ['20261208_09_users_terms_consent', '20261208_10_notification_rules', '20261208_11_newsletter_subscribers', '20261208_12_blog_seed_bylines', '20261208_13_kyc_bucket_limits', '20261208_14_expert_earnings_summary', '20261208_15_kv_name_keys_to_email', '20261209_16_withdrawal_requests', '20261209_17_upload_intents']
      .filter((_, i) => probes[i].error && /42703|PGRST202|PGRST204|PGRST205|42883|42P01|terms_accepted_at|does not exist/.test(`${probes[i].error.code} ${probes[i].error.message}`));
    res.json({ success: true, message: 'Server is healthy', database: 'connected', money: money.error ? 'error' : 'ok', rate_limits: rateLimits, ...(warnings.length ? { missing_optional_settings: warnings } : {}), ...(pending.length ? { pending_migrations: pending } : {}) });
  } catch (err) {
    console.error('[health] database check failed:', err.message);
    res.status(503).json({ success: false, message: 'Database unreachable', database: 'unreachable' });
  }
});

// Rate limits for credential endpoints (per instance; see rateLimit()).
// Default for every API response: never stored by a browser or the CDN. Public read routes
// opt in to CDN caching by setting their own Cache-Control (experts list, domains, blogs, stats).
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
// B1-1 retest: a feature that is switched off (payments not configured, a migration not run yet)
// answers 503 but the server itself is fine. Tag those answers so the browser does not show the
// site-wide "Some features are temporarily unavailable" outage banner for them.
app.use('/api', (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode === 503 && body && (body.code === 'not_configured' || body.code === 'migration_missing') && !res.headersSent) {
      res.setHeader('X-Feature-Unavailable', '1');
    }
    return json(body);
  };
  next();
});
// Micro-cache (5 s, per server instance) for ANONYMOUS public reads. 30 visitors opening the same
// expert calendar in the same moment cost one database query instead of 30, and identical public
// reads stay far below the egress guard's per-URL cap. Signed-in requests (Authorization header)
// and ?fresh= are never served from it; any write on this instance (other than sign-in) clears it.
const microCache = new Map();
const MICRO_TTL_MS = 5000;
const MICRO_PATHS = [/^\/api\/availability(\?|$)/, /^\/api\/blogs(\/|\?|$)/, /^\/api\/project-reviews\/pricing(\?|$)/, /^\/api\/reviews(\/stats)?(\?|$)/, /^\/api\/domains(\/|\?|$)/];
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (!req.originalUrl.startsWith('/api/auth/')) microCache.clear();
    return next();
  }
  if (req.headers.authorization || req.query.fresh || !MICRO_PATHS.some((r) => r.test(req.originalUrl))) return next();
  const key = req.originalUrl;
  const hit = microCache.get(key);
  if (hit && Date.now() - hit.at < MICRO_TTL_MS) {
    if (hit.cc) res.setHeader('Cache-Control', hit.cc);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Micro-Cache', 'HIT');
    return res.status(200).end(hit.body);
  }
  // capture at res.end so routes using res.json() and handlers using res.end() are both covered
  const end = res.end.bind(res);
  res.end = (chunk, ...rest) => {
    try {
      const ct = String(res.getHeader('Content-Type') || '');
      if (res.statusCode === 200 && chunk && /json/.test(ct)) {
        const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        if (!/^\s*\{\s*"success"\s*:\s*false/.test(text)) {
          if (microCache.size >= 2000) microCache.delete(microCache.keys().next().value);
          microCache.set(key, { at: Date.now(), body: text, cc: res.getHeader('Cache-Control') });
        }
      }
    } catch { /* caching is best-effort */ }
    return end(chunk, ...rest);
  };
  next();
});
app.use(['/api/auth/login', '/api/auth/register'], rateLimit('auth', 20, 60_000));
app.use('/api/auth/forgot-password', rateLimit('auth-forgot', 5, 15 * 60_000));
// QA PERF-004: per-ACCOUNT lockout on top of the per-IP limit — after 10 wrong passwords for one
// e-mail within 15 minutes, sign-in for that e-mail is refused (429) until the window ends.
// Shared across instances through Upstash when configured, else per instance.
const LOGIN_FAIL_MAX = 10, LOGIN_FAIL_WINDOW_MS = 15 * 60_000;
const loginFails = new Map();
async function sharedGet(key) {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([['GET', `rl:${key}`], ['PTTL', `rl:${key}`]]), signal: AbortSignal.timeout(800)
    });
    if (!r.ok) return null;
    const [g, ttl] = await r.json();
    return { n: Number(g?.result) || 0, retryMs: Math.max(0, Number(ttl?.result) || 0) };
  } catch { return null; }
}
async function sharedDel(key) {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return;
  await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([['DEL', `rl:${key}`]]), signal: AbortSignal.timeout(800)
  });
}
app.use('/api/auth/login', async (req, res, next) => {
  if (req.method !== 'POST') return next();
  const email = String((req.body || {}).email || '').toLowerCase().trim().slice(0, 200);
  if (!email) return next();
  const loginIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const key = 'lf:' + crypto.createHash('sha256').update(JSON.stringify([email, loginIp])).digest('base64url').slice(0, 22);
  const now = Date.now();
  // The local counter is ALWAYS kept as well (QA PERF-004): when the shared store is slow or down,
  // the lockout still holds on this instance instead of reading a counter that was never written.
  const shared = await sharedGet(key);
  const lb = loginFails.get(key);
  const local = lb && now - lb.start < LOGIN_FAIL_WINDOW_MS ? { n: lb.n, retryMs: lb.start + LOGIN_FAIL_WINDOW_MS - now } : { n: 0, retryMs: 0 };
  const state = shared && shared.n >= local.n ? shared : local;
  if (state.n >= LOGIN_FAIL_MAX) {
    res.setHeader('Retry-After', String(Math.ceil((state.retryMs || LOGIN_FAIL_WINDOW_MS) / 1000)));
    return res.status(429).json({ success: false, code: 'account_locked', error: 'Too many failed sign-in attempts for this account. Please wait 15 minutes or reset your password.' });
  }
  res.on('finish', () => {
    if (res.statusCode === 200) {
      // A successful sign-in clears the failure count for this account.
      loginFails.delete(key);
      sharedDel(key).catch(() => {});
      return;
    }
    if (res.statusCode !== 401) return;
    let b = loginFails.get(key);
    if (!b || Date.now() - b.start >= LOGIN_FAIL_WINDOW_MS) { b = { start: Date.now(), n: 0 }; loginFails.set(key, b); }
    b.n += 1;
    if (loginFails.size > 50000) loginFails.clear();
    sharedCount(key, LOGIN_FAIL_WINDOW_MS).catch(() => {});
  });
  next();
});
app.use(['/api/auth/reset-password', '/api/auth/change-password'], rateLimit('auth-reset', 10, 15 * 60_000));

app.use('/api/auth', (req, res, next) => {
  req.url = `/api/auth${req.url === '/' ? '' : req.url}`;
  handleApiMiddleware(req, res, next);
});

app.use('/api/domains', async (req, res, next) => {
  // Express strips the mount path ("/api/domains/x" → "/x"), but the handler matches full paths,
  // so without this every /api/domains request fell through to a 404 (same fix as /api/auth above).
  req.url = req.originalUrl;
  // Create / rename / delete / reset are Admin-desk actions (PDF 9.x). Before, they had no check
  // at all: anyone could wipe or rename the domain list.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const caller = await getSessionCaller(req);
    if (!caller) return res.status(401).json({ success: false, error: 'Sign in again to continue.' });
    if (caller.role !== 'admin') return res.status(403).json({ success: false, error: 'Unauthorized: Admin access required' });
  }
  handleDomainApiMiddleware(req, res, next);
});

// Blogs & Articles on Supabase (PDF 5.4 / 9.12 / E12) — same handler as the dev server.
app.use(['/api/blogs', '/api/admin/blogs'], (req, res, next) => {
  req.url = req.originalUrl;
  handleBlogApiMiddleware(req, res, next);
});

// (GET /api/db removed: it returned the whole local db.json — including password hashes — in dev)

// ============================================================
// EXPERTS ENDPOINTS
// ============================================================

const publicExpertFields = new Set([...COLUMNS.EXPERT_PUBLIC.split(', '), 'img', 'image', 'avatar', 'featured_on_landing', 'hero_spotlight', 'hero_position', 'profile_image_url', 'years', 'projectRate', 'project_rate']);
function publicExpert(row) {
  return withCamelAliases(Object.fromEntries(Object.entries(row).filter(([key]) => publicExpertFields.has(key))));
}

// Get All Experts
app.get('/api/experts', async (req, res) => {
  try {
    // Slim list (no base64 documents), cached on the server. Same visibility as /api/experts/list:
    // admins get everyone; everyone else verified experts only, without phone numbers.
    // (Was: every expert incl. unverified + phone to anyone, and a db.json fallback.)
    const experts = (await fetchExpertsSlim()) || [];
    const caller = await getSessionCaller(req);
    if (caller && caller.role === 'admin') return res.json(experts);
    res.setHeader('Cache-Control', EXPERTS_LIST_CACHE_HEADER);
    res.json(experts.filter((e) => e && e.verified === true && e.rejected !== true).map(publicExpert));
  } catch (err) {
    console.error('[experts] list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load experts.' });
  }
});

// Expert list for all pages — cached 60 s on the server AND by the CDN (Vercel edge), so repeat
// visitors and bots don't trigger database queries. ?fresh=… (sent right after a save) skips both.
// Must stay ABOVE /api/experts/:id, otherwise Express would treat "list" as an expert id.
app.get('/api/experts/list', async (req, res) => {
  try {
    const fresh = Boolean(req.query.fresh);
    const experts = (await fetchExpertsListCached({ force: fresh })) || [];
    // ?all=1 → every expert (admin desks only, never CDN-cached). Public (CDN-cached) list:
    // verified experts only and without phone numbers (PDF 4.2: hidden until Admin approves).
    if (req.query.all) {
      const caller = await getSessionCaller(req);
      if (!caller || caller.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin only' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(experts);
    }
    res.setHeader('Cache-Control', fresh ? 'no-store' : EXPERTS_LIST_CACHE_HEADER);
    res.json(experts.filter((e) => e && e.verified === true && e.rejected !== true).map(publicExpert));
  } catch (err) {
    console.error('[api]', req.method, req.path, err.message);
    res.status(500).json({ success: false, error: 'The request could not be completed.' });
  }
});

// PDF 9.2 "Reset sample queue": in DEMO_MODE only, admin seeds 3 clearly labelled sample KYC
// applicants (idempotent upsert on fixed ids). Outside demo mode nothing fake is ever inserted.
app.post('/api/admin/demo/seed-applicants', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin only' });
    // QA ALL-005: outside DEMO_MODE the route does not exist (404), not merely forbidden.
    if (!isDemoMode()) return res.status(404).json({ success: false, code: 'not_found', error: 'Not found' });
    const fields = ['Finance & Taxation', 'Legal & Compliance', 'HR & Talent'];
    const rows = fields.map((field, i) => ({
      id: `demo-applicant-${i + 1}`, name: `[DEMO] Sample Applicant ${i + 1}`, email: `demo-applicant-${i + 1}@demo.invalid`,
      field, title: 'Demo applicant (sample data)', years_of_experience: 25 + i * 5, base_rate: 600, admin_markup: 150, rate: 750,
      project_rate: 1500, verified: false, rejected: false, bio: 'DEMO MODE sample applicant. Not a real person.'
    }));
    const { error } = await supabase.from('experts').upsert(rows, { onConflict: 'id' });
    if (error) throw error;
    await fetchExpertsListCached({ force: true }).catch(() => {});
    res.json({ success: true, count: rows.length });
  } catch (err) {
    console.error('[demo] seed applicants failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not seed sample applicants.' });
  }
});

// Get Single Expert
app.get('/api/experts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const expert = await fetchExpertByKeySlim(id); // slim, no base64 documents
    if (!expert) return res.status(404).json({ success: false, error: 'Expert not found' });
    // Owner or admin: full record. Everyone else: public fields of a verified expert only
    // (was: phone + KYC documents JSON of ANY expert to anyone).
    const caller = await getSessionCaller(req);
    if (callerOwns(caller, expert.email, expert.id) || (caller && expert.user_id && caller.ids.has(String(expert.user_id)))) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json(expert);
    }
    if (expert.verified !== true || expert.rejected === true) return res.status(404).json({ success: false, error: 'Expert not found' });
    const pub = publicExpert(expert);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
    res.json(pub);
  } catch (err) {
    console.error('[api]', req.method, req.path, err.message);
    res.status(500).json({ success: false, error: 'The request could not be completed.' });
  }
});

// Delete an expert profile (admin only; PDF section 12). Removes the experts row and its KYC
// document rows. The user account, bookings, reviews and wallet ledger stay for audit (to remove
// the account itself use DELETE /api/auth/users/:id). Refused while the expert has open sessions.
app.delete('/api/experts/:id', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin only' });
    const expert = await fetchExpertByKeySlim(String(req.params.id));
    if (!expert) return res.status(404).json({ success: false, error: 'Expert not found' });
    const { count: open } = await supabase.from('bookings').select('id', { count: 'exact', head: true })
      .eq('expert_id', expert.id).in('status', ['pending', 'accepted', 'confirmed', 'live']);
    if (open) return res.status(409).json({ success: false, code: 'open_sessions', error: `This expert still has ${open} open session(s).` });
    await supabase.from('expert_documents').delete().eq('expert_id', expert.id);
    const { error } = await supabase.from('experts').delete().eq('id', expert.id);
    if (error) throw error;
    try { await fetchExpertsListCached({ force: true }); } catch {} // refresh the cached list
    console.info('[experts] profile deleted by admin', { id: expert.id, by: caller.email });
    res.json({ success: true, deleted: expert.id });
  } catch (err) {
    console.error('[experts] delete failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not delete the expert.' });
  }
});

// Create Expert
// submitExpertVerification (PDF 4.3 / 21): the signed-in expert saves THEIR OWN profile so it is
// present in the audit data. Before, this inserted the raw browser object (camelCase fields)
// and always failed with 400. Now: owner or admin only, whitelisted fields, update of the
// existing row (rows are created by registration, never from the browser).
// SEC-21: one type/length rule for every expert profile field both profile routes accept. Mutates
// `update` (trims text) and returns an error message, or null when everything is acceptable.
function checkExpertProfileFields(update) {
  const text = { name: [2, 200], title: [2, 120], field: [1, 120], bio: [0, 4000], domain_id: [1, 100], initials: [1, 4] };
  for (const [k, [min, max]] of Object.entries(text)) {
    if (update[k] === undefined) continue;
    if (typeof update[k] !== 'string') return `${k} must be text`;
    update[k] = update[k].trim();
    if (update[k].length < min || update[k].length > max) return `${k} must be ${min}–${max} characters`;
  }
  if (update.phone !== undefined) {
    const digits = String(update.phone ?? '').replace(/\D/g, '');
    if (typeof update.phone !== 'string' && typeof update.phone !== 'number') return 'phone must be text';
    if (digits && !/^(?:91)?[6-9]\d{9}$/.test(digits)) return 'Enter a valid 10-digit Indian mobile number';
    update.phone = String(update.phone).trim().slice(0, 20);
  }
  if (update.skills !== undefined) {
    const list = Array.isArray(update.skills) ? update.skills : typeof update.skills === 'string' ? update.skills.split(',') : null;
    if (!list || list.length > 30 || list.some((s) => typeof s !== 'string' || s.trim().length > 60)) return 'skills must be at most 30 short items';
    update.skills = Array.isArray(update.skills) ? list.map((s) => s.trim()).filter(Boolean) : list.map((s) => s.trim()).filter(Boolean).join(', ');
  }
  if (update.img !== undefined && update.img !== null && update.img !== '' && !isWebUrl(update.img, { sameSite: true })) return 'img must be a web link';
  for (const k of ['verified', 'featured_on_landing', 'hero_spotlight']) {
    if (update[k] !== undefined && typeof update[k] !== 'boolean') return `${k} must be true or false`;
  }
  return null;
}

app.post('/api/experts', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const b = req.body || {};
    const id = String(b.id || b.expertId || '').trim();
    const { data: row } = id
      ? await supabase.from('experts').select('id, email').eq('id', id).maybeSingle()
      : await supabase.from('experts').select('id, email').eq('email', caller.email).maybeSingle();
    if (!row) return res.status(404).json({ success: false, error: 'Expert profile not found' });
    if (!callerOwns(caller, row.email, row.id)) return res.status(403).json({ success: false, error: 'You can only update your own profile.' });
    const map = { name: 'name', title: 'title', field: 'field', phone: 'phone', bio: 'bio', img: 'img', skills: 'skills',
      years: 'years_of_experience', years_of_experience: 'years_of_experience', projectRate: 'project_rate', project_rate: 'project_rate' };
    const update = {};
    for (const [k, col] of Object.entries(map)) if (b[k] !== undefined && b[k] !== null && b[k] !== '') update[col] = b[k];
    if (update.project_rate !== undefined) {
      const pr = Number(update.project_rate);
      if (!Number.isFinite(pr) || pr < 0 || pr > 2000) return res.status(400).json({ success: false, error: 'Project price must be between ₹0 and ₹2,000' });
    }
    if (update.years_of_experience !== undefined) update.years_of_experience = Math.max(0, Math.min(70, Number(update.years_of_experience) || 0));
    if (typeof update.name === 'string') update.name = update.name.slice(0, 200);
    if (typeof update.bio === 'string') update.bio = update.bio.slice(0, 4000);
    if (typeof update.img === 'string' && update.img.startsWith('data:')) delete update.img; // photos go through /api/uploads/avatar
    const fieldError = checkExpertProfileFields(update);
    if (fieldError) return res.status(400).json({ success: false, error: fieldError });
    if (!Object.keys(update).length) return res.json({ success: true, unchanged: true });
    const { data: expert, error } = await supabase.from('experts').update(update).eq('id', row.id).select(COLUMNS.EXPERT_LIST).single();
    if (error) throw error;
    clearMemo('experts');
    res.json({ success: true, expert: withCamelAliases(expert) });
  } catch (err) {
    console.error('[experts] profile save failed:', err.message);
    res.status(500).json({ success: false, error: 'Profile could not be saved. Please try again.' });
  }
});

// Update Expert Markup
// Two callers use this route:
//  - Admin "Expert Rates & Markups" desk: { expertId, baseRate, markup } (PDF 9.3 / E11) — admin only.
//  - supabaseExpertiseService.updateExpert() fallback: { id, ...profile fields } — the expert
//    themself (signed session owning that expert id) or an admin.
// Before, it read { id, adminMarkup }, so the admin desk's save wrote NaN, and nobody was checked.
const EXPERT_SELF_EDIT_FIELDS = new Set(['name', 'title', 'bio', 'phone', 'skills', 'field', 'domain_id', 'img', 'years_of_experience', 'project_rate', 'initials']);
const EXPERT_ADMIN_EDIT_FIELDS = new Set([...EXPERT_SELF_EDIT_FIELDS, 'verified', 'featured_on_landing', 'hero_spotlight', 'hero_position', 'base_rate', 'admin_markup', 'rate']);
app.post('/api/experts/markup', async (req, res) => {
  try {
    const body = req.body || {};
    const expertId = String(body.expertId || body.id || '').trim();
    if (!expertId) return res.status(400).json({ success: false, error: 'expertId is required' });
    const caller = await getSessionCaller(req);
    const isAdmin = Boolean(caller && caller.role === 'admin');
    const ownsExpert = Boolean(caller && caller.ids && caller.ids.has(expertId));
    if (!isAdmin && !ownsExpert) return res.status(403).json({ success: false, error: 'Unauthorized' });

    const update = {};
    const pricing = body.markup !== undefined || body.adminMarkup !== undefined || body.baseRate !== undefined;
    if (pricing) {
      if (!isAdmin) return res.status(403).json({ success: false, error: 'Only an admin can change rates or markup' });
      const baseRate = Number(body.baseRate);
      const markup = Number(body.markup ?? body.adminMarkup);
      if (!Number.isFinite(baseRate) || !Number.isFinite(markup) || baseRate < 0 || markup < 0) {
        return res.status(400).json({ success: false, error: 'baseRate and markup must be numbers ≥ 0' });
      }
      Object.assign(update, { base_rate: baseRate, admin_markup: markup, rate: baseRate + markup });
    }
    const allowed = isAdmin ? EXPERT_ADMIN_EDIT_FIELDS : EXPERT_SELF_EDIT_FIELDS;
    for (const [k, v] of Object.entries(body)) {
      if (allowed.has(k) && !(k in update)) update[k] = v;
    }
    for (const [field, max] of [['project_rate', 2000], ['years_of_experience', 60]]) {
      if (field in update && (!Number.isFinite(Number(update[field])) || Number(update[field]) < 0 || Number(update[field]) > max)) {
        return res.status(400).json({ success: false, error: 'Profile value is outside the allowed range.' });
      }
    }
    if (Object.keys(update).length === 0) return res.status(400).json({ success: false, error: 'Nothing to update' });
    const fieldError = checkExpertProfileFields(update);
    if (fieldError) return res.status(400).json({ success: false, error: fieldError });
    if (update.hero_position !== undefined && update.hero_position !== null && !['top', 'bottom'].includes(String(update.hero_position))) {
      return res.status(400).json({ success: false, error: 'hero_position must be top or bottom' });
    }
    update.updated_at = new Date().toISOString();

    // PDF 9.4 / E11: a Hero Spotlight slot has ONE holder — clear the previous holder first.
    if (isAdmin && update.hero_spotlight === true && update.hero_position) {
      await supabase.from('experts').update({ hero_spotlight: false, hero_position: null })
        .eq('hero_spotlight', true).eq('hero_position', String(update.hero_position)).neq('id', expertId);
    }

    const { data: expert, error } = await supabase
      .from('experts')
      .update(update)
      .eq('id', expertId)
      .select(COLUMNS.EXPERT_LIST)
      .single();

    if (error) {
      if (error.code === 'PGRST204') return res.status(503).json({ success: false, code: 'migration_missing', error: 'This setting needs database migration 20261126_01.' });
      throw error;
    }
    clearMemo('experts'); // server cache; the CDN copy refreshes within its 60 s window
    if (pricing) {
      await logPricingChange({ change_type: 'markup', expert_id: expertId, actor_email: caller?.email || null, actor_role: caller?.role || null,
        old_value: null, new_value: { baseRate: update.base_rate, markup: update.admin_markup, rate: update.rate } });
    }
    res.json({ success: true, expert: withCamelAliases(expert) });
  } catch (err) {
    console.error('[experts] update failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save the change.' });
  }
});

// Helper: Check admin authorization for admin endpoints (F13).
// Admin = the caller's SIGNED session (app session token or Supabase Auth token, verified in
// server/session.js) belongs to an e-mail on the ADMIN_EMAILS allow-list. Request headers or
// body fields such as x-admin-id, x-user-role, role or adminToken are no longer trusted.
let bookingPayoutColumnsReady = true;
async function getSessionCaller(req) {
  try { return await resolveCaller(req); } catch { return null; }
}
async function isAuthorizedAdmin(req) {
  const caller = await getSessionCaller(req);
  return Boolean(caller && caller.role === 'admin');
}

/** KYC document access: the expert who owns the documents, or an admin (adminOnly: admin). */
async function docAccessError(req, expertId, adminOnly) {
  const caller = await getSessionCaller(req);
  if (!caller) return { status: 401, error: 'Sign in again to continue.' };
  if (caller.role === 'admin') return null;
  if (adminOnly) return { status: 403, error: 'Admin only' };
  if (!expertId) return { status: 400, error: 'expertId is required' };
  if (caller.ids && caller.ids.has(String(expertId))) return null;
  const { data: exp } = await supabase.from('experts').select('email, user_id').eq('id', String(expertId)).maybeSingle();
  if (exp && (String(exp.email || '').toLowerCase() === caller.email || (exp.user_id && caller.ids.has(String(exp.user_id))))) return null;
  return { status: 403, error: 'You can only access your own documents.' };
}

/** Verified caller or a 401 response (returns null after replying). */
async function requireCaller(req, res) {
  const caller = await getSessionCaller(req);
  if (!caller) { res.status(401).json({ success: false, code: 'unauthenticated', error: 'Sign in again to continue.' }); return null; }
  return caller;
}
/** QA SEC-06: wallet identity for a request. Wallet rows match on e-mail OR id, so "my e-mail + your id"
 *  used to pass callerOwns() and read/write the other person's ledger. Non-admins now get ONLY their own
 *  e-mail and an id that is provably theirs (an owned account id, or their e-mail used as the legacy id);
 *  anything else is refused. Admins may act on any account. */
function walletIdentity(caller, email, id) {
  const e = String(email || '').toLowerCase().trim();
  const i = String(id || '').trim();
  if (caller.role === 'admin') return { ok: true, email: e || caller.email, id: i || e || caller.email };
  if (e && e !== caller.email) return { ok: false };
  if (i && i.toLowerCase() !== caller.email && !(caller.ids && caller.ids.has(i))) return { ok: false };
  return { ok: true, email: caller.email, id: i || caller.email };
}
/** True when the signed-in caller IS this account (by e-mail or any owned id) or is an admin. */
function callerOwns(caller, email, id) {
  if (!caller) return false;
  if (caller.role === 'admin') return true;
  const e = String(email || '').toLowerCase().trim();
  if (e && e === caller.email) return true;
  return Boolean(id && caller.ids && caller.ids.has(String(id)));
}

// Fixed-window rate limiter (per server instance). Vercel runs several instances, so this is a
// per-instance ceiling against bursts/abuse, not a global quota.
const rateBuckets = new Map();
// M11: optional shared counter in Upstash Redis (REST API, no extra dependency), so a limit holds
// across all Vercel instances. Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN to enable.
// Not configured, slow (> 800 ms) or failing: the per-instance in-memory counter below is used.
async function sharedCount(key, windowMs) {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([['INCR', `rl:${key}`], ['PEXPIRE', `rl:${key}`, String(windowMs), 'NX'], ['PTTL', `rl:${key}`]]),
      signal: AbortSignal.timeout(800)
    });
    if (!r.ok) return null;
    const [inc, , ttl] = await r.json();
    const n = Number(inc?.result);
    return Number.isFinite(n) ? { n, retryMs: Math.max(0, Number(ttl?.result) || windowMs) } : null;
  } catch { return null; }
}
function rateLimit(name, maxPerWindow, windowMs) {
  // RATE_LIMIT_SCALE: test environments only (multiplies every limit); unset/1 in production
  const max = maxPerWindow * Math.max(1, Number(process.env.RATE_LIMIT_SCALE) || 1);
  return async (req, res, next) => {
    // Per signed-in user when the request carries a VALID app session (many users can share one
    // office IP), else per IP. QA SEC-10: the token is verified first (a cheap HMAC check). Any
    // other Authorization value, e.g. a random string, used to give a brand-new bucket on every
    // request and so switched the limit off. Sign-in/sign-up/reset routes are always per IP.
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const session = !name.startsWith('auth') && bearer ? verifySessionToken(bearer) : null;
    const who = session?.sub ? 'u:' + crypto.createHash('sha256').update(String(session.sub)).digest('base64url').slice(0, 22) : 'ip:' + ip;
    const key = `${name}:${who}`;
    const now = Date.now();
    let count = await sharedCount(key, windowMs);
    if (!count) {
      let b = rateBuckets.get(key);
      if (!b || now - b.start >= windowMs) { b = { start: now, n: 0 }; rateBuckets.set(key, b); }
      b.n += 1;
      if (rateBuckets.size > 50000) rateBuckets.clear(); // memory guard
      count = { n: b.n, retryMs: b.start + windowMs - now };
    }
    if (count.n > max) {
      res.setHeader('Retry-After', String(Math.ceil(count.retryMs / 1000)));
      return res.status(429).json({ success: false, code: 'rate_limited', error: 'Too many requests. Please wait a moment and try again.' });
    }
    next();
  };
}

// Helper: Normalize & Resolve Documents for an Expert
function resolveDocsForExpert(exp, db) {
  const dbDocs = (db?.expertDocuments && (db.expertDocuments[exp.id] || db.expertDocuments[exp.user_id])) || {};
  const expDocs = exp.documents || {};
  const items = expDocs.items || {};

  const workCert = dbDocs.work_experience_cert || expDocs.work_experience_cert || items.work_experience_cert || items.expCert || (typeof expDocs.expCert === 'object' ? expDocs.expCert : (expDocs.expCert ? { file_name: expDocs.expCert, fileName: expDocs.expCert } : null));
  const offerLetter = dbDocs.offer_relieving_letter || expDocs.offer_relieving_letter || items.offer_relieving_letter || items.offerLetter || (typeof expDocs.offerLetter === 'object' ? expDocs.offerLetter : (expDocs.offerLetter ? { file_name: expDocs.offerLetter, fileName: expDocs.offerLetter } : null));
  const execCv = dbDocs.executive_cv || expDocs.executive_cv || items.executive_cv || items.resume || (typeof expDocs.resume === 'object' ? expDocs.resume : (expDocs.resume ? { file_name: expDocs.resume, fileName: expDocs.resume } : null));

  const hasWorkCert = Boolean(workCert);
  const hasOfferLetter = Boolean(offerLetter);
  const hasCv = Boolean(execCv);
  const docCount = (hasWorkCert ? 1 : 0) + (hasOfferLetter ? 1 : 0) + (hasCv ? 1 : 0);

  return {
    documents: {
      work_experience_cert: workCert || null,
      offer_relieving_letter: offerLetter || null,
      executive_cv: execCv || null,
      expCert: workCert?.file_name || workCert?.fileName || (typeof expDocs.expCert === 'string' ? expDocs.expCert : null),
      offerLetter: offerLetter?.file_name || offerLetter?.fileName || (typeof expDocs.offerLetter === 'string' ? expDocs.offerLetter : null),
      resume: execCv?.file_name || execCv?.fileName || (typeof expDocs.resume === 'string' ? expDocs.resume : null),
      items: {
        work_experience_cert: workCert || null,
        offer_relieving_letter: offerLetter || null,
        executive_cv: execCv || null
      }
    },
    docCount,
    hasWorkCert,
    hasOfferLetter,
    hasCv
  };
}

// Helper: Determine accurate KYC status
function determineKycStatus(exp, docCount) {
  const kycStatus = exp.documents?.kyc_status || exp.kyc_status;
  const verStatus = exp.verificationStatus || exp.documents?.verificationStatus || exp.status;

  if (verStatus === 'rejected' || exp.status === 'Rejected' || kycStatus === 'Rejected' || exp.rejected === true) {
    return { status: 'Rejected', verificationStatus: 'rejected' };
  }
  if (verStatus === 'pending_resubmitted' || exp.status === 'Pending Review (Re-submitted)' || kycStatus === 'Pending Review (Re-submitted)') {
    return { status: 'Pending Review (Re-submitted)', verificationStatus: 'pending_resubmitted' };
  }
  if (docCount === 3 || exp.status === 'Pending Review' || kycStatus === 'Pending Review') {
    return { status: 'Pending Review', verificationStatus: 'pending' };
  }
  return { status: 'Registered / Documents Pending', verificationStatus: 'pending_docs' };
}

// Get Pending Verifications (for Admin Dashboard)
app.get('/api/admin/pending-verifications', async (req, res) => {
  try {
    if (!(await isAuthorizedAdmin(req))) {
      return res.status(403).json({ success: false, error: 'Unauthorized: Admin privileges required' });
    }

    const { status } = req.query;
    console.log('[ADMIN API] Fetching pending verifications, status filter:', status);

    // Documents come from the expert_documents table (one batched query below). db.json is no
    // longer read here: on Vercel it is a stale build-time copy (deleted applicants reappeared).
    const db = { expertDocuments: {} };

    // 1. Fetch from Supabase experts table
    let supaList = [];
    try {
      // Only unverified experts, without base64 file data, cached 10 s (egress fix).
      const expRows = await fetchUnverifiedExpertsSlim();
      if (Array.isArray(expRows)) {
        supaList = expRows;
      }
    } catch (err) {
      console.warn('[ADMIN API] Supabase experts fetch note:', err.message);
    }

    // 2. All KYC files for these applicants in ONE query (no N+1)
    try {
      const ids = supaList.map((e) => String(e.id)).filter(Boolean);
      for (let i = 0; i < ids.length; i += 200) {
        const { data: docs } = await supabase.from('expert_documents').select(COLUMNS.EXPERT_DOCUMENT).in('expert_id', ids.slice(i, i + 200));
        for (const d of docs || []) {
          (db.expertDocuments[d.expert_id] ||= {})[d.doc_type] = { ...d, fileName: d.file_name, filePath: d.file_path, fileSize: d.file_size, uploadedAt: d.uploaded_at };
        }
      }
    } catch (err) {
      console.warn('[ADMIN API] expert_documents lookup note:', err.message);
    }

    // Combine all unverified candidates
    const allCandidates = [];
    const seenMap = new Set();

    const addCandidate = (e) => {
      if (!e) return;
      if (e.verified === true || e.verificationStatus === 'approved' || e.status === 'Approved') return;
      const key = `${e.id || ''}::${(e.email || '').toLowerCase()}`;
      if (seenMap.has(key)) return;
      seenMap.add(key);
      allCandidates.push(e);
    };

    supaList.forEach(addCandidate);

    // 3. Map candidates to standard audit queue card shape
    const resultList = allCandidates.map((exp) => {
      const { documents, docCount } = resolveDocsForExpert(exp, db);
      const { status: computedStatus, verificationStatus } = determineKycStatus(exp, docCount);

      return {
        id: exp.id,
        expertId: exp.id,
        user_id: exp.user_id || null,
        name: exp.name || exp.full_name || 'Senior Professional',
        email: exp.email || '',
        phone: exp.phone || '',
        field: exp.field || 'Strategic Leadership',
        company: exp.company || exp.documents?.company || 'Enterprise Firm',
        years: exp.years ?? exp.years_of_experience ?? 0,
        baseRate: exp.baseRate ?? exp.base_rate ?? 600,
        projectRate: exp.projectRate ?? exp.project_rate ?? 1000,
        bio: exp.bio || '',
        verified: false,
        status: computedStatus,
        verificationStatus,
        rejectionReason: exp.rejectionReason || exp.documents?.rejectionReason || null,
        submittedAt: exp.created_at || exp.submittedAt || new Date().toISOString(),
        documents
      };
    });

    // 4. Apply status filter if provided
    let filtered = resultList;
    if (status && status !== 'all') {
      filtered = resultList.filter((item) => {
        if (status === 'rejected') return item.status === 'Rejected';
        if (status === 'pending') return item.status === 'Pending Review' || item.status === 'Pending Review (Re-submitted)';
        if (status === 'missing_docs') return item.status === 'Registered / Documents Pending';
        return item.status.toLowerCase() === String(status).toLowerCase();
      });
    }

    res.json(filtered);
  } catch (err) {
    console.error('Error fetching pending verifications:', err);
    sendServerError(res, err);
  }
});

// Helper: Read and Write db.json: LOCAL DEVELOPMENT ONLY. Production (Vercel / NODE_ENV=production)
// never reads it (it is not deployed: .vercelignore) and refuses to write it, so nothing can
// silently "save" to a read-only file instead of Supabase.
const DEV_DB_JSON = !process.env.VERCEL && process.env.NODE_ENV !== 'production';
function readDb() {
  if (!DEV_DB_JSON) return {};
  const dbPath = path.resolve(__dirname, 'db.json');
  if (fs.existsSync(dbPath)) {
    try {
      return JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
    } catch {}
  }
  return {};
}

function writeDb(data) {
  if (!DEV_DB_JSON) throw new Error('db.json is not used in production (Supabase is the only store)');
  const dbPath = path.resolve(__dirname, 'db.json');
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf-8');
}

// UUID validation & safe PostgREST filters for Supabase
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function getExpertFilter(rawExpertId, rawEmail) {
  // F14: only plain ids / emails may enter the PostgREST filter string (see server/filterSafe.js).
  const expertId = safeKey(rawExpertId);
  const cleanEmail = safeEmail(rawEmail);
  const parts = [];
  if (expertId) {
    parts.push(`id.eq.${expertId}`);
    if (isUuid(expertId)) {
      parts.push(`user_id.eq.${expertId}`);
    }
  }
  if (cleanEmail) {
    parts.push(`email.ilike.${cleanEmail}`);
  }
  return parts.join(',');
}

/** F14: reject unsafe expert ids/emails before any admin update/delete builds a filter. */
function assertSafeExpertKey(expertId, email) {
  if (!absentOrSafeKey(expertId) || !absentOrSafeEmail(email)) {
    const err = new Error('Invalid expert id or email');
    err.status = 400;
    throw err;
  }
}

async function findSupabaseExpert(sbClient, expertId, email) {
  const cleanEmail = (email || '').toLowerCase().trim();
  const filter = getExpertFilter(expertId, cleanEmail);
  if (!filter) return null;
  // Single-expert lookup used before updates — needs documents to merge changes safely.
  const { data, error } = await sbClient.from('experts').select(COLUMNS.EXPERT_WITH_DOCUMENTS).or(filter).limit(5);
  if (error) {
    throw error;
  }
  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

// Helper: Execute Expert Approval
async function executeApproveExpert({ expertId, email, adminId = 'admin' }) {
  assertSafeExpertKey(expertId, email); // F14: no filter injection into updates/deletes
  const cleanEmail = (email || '').toLowerCase().trim();

  // 1. Find expert in Supabase safely
  const matchedRow = await findSupabaseExpert(supabase, expertId, cleanEmail);
  if (!matchedRow) {
    throw new Error(`Expert "${expertId || cleanEmail}" not found in Supabase`);
  }

  const targetExpertId = matchedRow.id;
  const targetUserId = matchedRow.user_id;

  const updatedDocs = {
    ...(matchedRow.documents || {}),
    kyc_status: 'Verified',
    status: 'Approved',
    verificationStatus: 'approved',
    rejectionReason: null,
    reviewedAt: new Date().toISOString(),
    reviewedBy: adminId
  };

  // 2. Update Supabase experts table and verify affected rows
  const { data: updatedRows, error: updateErr } = await supabase
    .from('experts')
    .update({
      verified: true,
      rejected: false,
      featured_on_landing: true, // PDF E1 step 6: approval features the expert on the landing page
      documents: updatedDocs,
      updated_at: new Date().toISOString()
    })
    .eq('id', targetExpertId)
    .select('id');

  if (updateErr) {
    throw new Error(`Supabase approve failed: ${updateErr.message}`);
  }
  if (!updatedRows || updatedRows.length === 0) {
    throw new Error('Supabase approve affected 0 rows');
  }

  // 3. Update Supabase users table safely (only compare id against UUID)
  const userFilters = [];
  if (targetUserId && isUuid(targetUserId)) {
    userFilters.push(`id.eq.${targetUserId}`);
  } else if (expertId && isUuid(expertId)) {
    userFilters.push(`id.eq.${expertId}`);
  }
  if (cleanEmail) {
    userFilters.push(`email.ilike.${cleanEmail}`);
  }
  if (userFilters.length > 0) {
    try {
      await supabase.from('users').update({
        is_verified: true,
        updated_at: new Date().toISOString()
      }).or(userFilters.join(','));
    } catch {}
  }

  // 4. Send notification (notifications.user_id is text)
  const notifMsg = 'Your documents have been audited and your account has been verified by Admin. Your profile is now live and you are ready to take work.';
  try {
    await supabase.from('notifications').insert({
      user_id: String(matchedRow.email || '').toLowerCase() || targetUserId || targetExpertId,
      user_role: 'expert',
      target: 'expert',
      title: 'Credentials Approved & Profile Verified!',
      message: notifMsg,
      type: 'verification',
      is_read: false,
      created_at: new Date().toISOString()
    });
  } catch {}

  // 5. Broadcast realtime status update
  try {
    const ch = supabase.channel('admin-kyc-desk');
    await ch.send({
      type: 'broadcast',
      event: 'expert_status_changed',
      payload: {
        expertId: targetExpertId,
        email: cleanEmail,
        status: 'approved',
        verified: true,
        timestamp: new Date().toISOString()
      }
    });
  } catch {}

  // (db.json is no longer written: Supabase is the only store)
  return { success: true, message: 'Expert approved successfully' };
}

// Helper: Execute Expert Rejection
async function executeRejectExpert({ expertId, email, reason, adminId = 'admin' }) {
  assertSafeExpertKey(expertId, email); // F14: no filter injection into updates/deletes
  const cleanEmail = (email || '').toLowerCase().trim();
  const cleanReason = (reason || '').trim() || 'Your submission has been rejected because the uploaded documents were not valid. Please upload valid documents and re-apply.';

  // 1. Find expert in Supabase safely
  const matchedRow = await findSupabaseExpert(supabase, expertId, cleanEmail);
  if (!matchedRow) {
    throw new Error(`Expert "${expertId || cleanEmail}" not found in Supabase`);
  }

  const targetExpertId = matchedRow.id;
  const targetUserId = matchedRow.user_id;

  const updatedDocs = {
    ...(matchedRow.documents || {}),
    kyc_status: 'Rejected',
    status: 'Rejected',
    verificationStatus: 'rejected',
    rejectionReason: cleanReason,
    rejectedAt: new Date().toISOString(),
    rejectedBy: adminId
  };

  // 2. Update Supabase experts table and verify affected rows
  const { data: updatedRows, error: updateErr } = await supabase
    .from('experts')
    .update({
      verified: false,
      rejected: true,
      documents: updatedDocs,
      updated_at: new Date().toISOString()
    })
    .eq('id', targetExpertId)
    .select('id');

  if (updateErr) {
    throw new Error(`Supabase reject failed: ${updateErr.message}`);
  }
  if (!updatedRows || updatedRows.length === 0) {
    throw new Error('Supabase reject affected 0 rows');
  }

  // 3. Update Supabase users table safely (only compare id against UUID)
  const userFilters = [];
  if (targetUserId && isUuid(targetUserId)) {
    userFilters.push(`id.eq.${targetUserId}`);
  } else if (expertId && isUuid(expertId)) {
    userFilters.push(`id.eq.${expertId}`);
  }
  if (cleanEmail) {
    userFilters.push(`email.ilike.${cleanEmail}`);
  }
  if (userFilters.length > 0) {
    try {
      await supabase.from('users').update({
        is_verified: false,
        updated_at: new Date().toISOString()
      }).or(userFilters.join(','));
    } catch {}
  }

  // 4. Send notification
  const notifMsg = 'Your submission has been rejected because the uploaded documents were not valid. Please upload valid documents and re-apply.';
  try {
    await supabase.from('notifications').insert({
      user_id: String(matchedRow.email || cleanEmail || '').toLowerCase() || targetUserId || targetExpertId,
      user_role: 'expert',
      target: 'expert',
      title: 'Credential Verification Rejected',
      message: notifMsg,
      type: 'kyc_rejection',
      is_read: false,
      created_at: new Date().toISOString()
    });
  } catch {}

  // 5. Broadcast realtime event
  try {
    const ch = supabase.channel('admin-kyc-desk');
    await ch.send({
      type: 'broadcast',
      event: 'expert_status_changed',
      payload: {
        expertId: targetExpertId,
        email: cleanEmail,
        status: 'Rejected',
        verificationStatus: 'rejected',
        isRejected: true,
        rejectionReason: cleanReason,
        timestamp: new Date().toISOString()
      }
    });
  } catch {}

  // (db.json is no longer written: Supabase is the only store)
  return { success: true, message: 'Expert rejected and notified successfully' };
}

// Helper: Execute Expert Permanent Deletion
async function executePermanentDeleteExpert({ expertId, email }) {
  assertSafeExpertKey(expertId, email); // F14: no filter injection into updates/deletes
  const cleanEmail = (email || '').toLowerCase().trim();

  // 1. Find expert in Supabase safely
  const matchedRow = await findSupabaseExpert(supabase, expertId, cleanEmail);
  if (!matchedRow) {
    throw new Error(`Expert "${expertId || cleanEmail}" not found in Supabase`);
  }

  const targetExpertId = matchedRow.id;
  const targetUserId = matchedRow.user_id;
  const targetEmail = (matchedRow.email || cleanEmail).toLowerCase().trim();

  // 2. Clean up files in Supabase Storage bucket 'expert-documents'
  const directPaths = new Set();
  const folderNames = new Set([expertId, targetExpertId, targetUserId].filter(Boolean));

  if (matchedRow.documents && typeof matchedRow.documents === 'object') {
    const items = matchedRow.documents.items || {};
    for (const item of Object.values(items)) {
      if (item && typeof item === 'object') {
        const p = item.filePath || item.file_path;
        if (typeof p === 'string' && p.trim()) {
          directPaths.add(p.trim());
          const folderPart = p.trim().split('/')[0];
          if (folderPart) folderNames.add(folderPart);
        }
        if (item.expert_id) folderNames.add(item.expert_id);
      }
    }
  }

  if (directPaths.size > 0) {
    try {
      await supabase.storage.from('expert-documents').remove(Array.from(directPaths));
    } catch {}
  }

  for (const folder of folderNames) {
    try {
      const { data: files } = await supabase.storage.from('expert-documents').list(folder);
      if (Array.isArray(files) && files.length > 0) {
        const paths = files.filter(f => f.name).map(f => `${folder}/${f.name}`);
        if (paths.length > 0) {
          await supabase.storage.from('expert-documents').remove(paths);
        }
      }
      for (const sub of ['work_experience_cert', 'offer_relieving_letter', 'executive_cv']) {
        const { data: subFiles } = await supabase.storage.from('expert-documents').list(`${folder}/${sub}`);
        if (Array.isArray(subFiles) && subFiles.length > 0) {
          const subPaths = subFiles.filter(f => f.name).map(f => `${folder}/${sub}/${f.name}`);
          if (subPaths.length > 0) {
            await supabase.storage.from('expert-documents').remove(subPaths);
          }
        }
      }
    } catch {}
  }

  // 3. Delete from expert_documents table if present (expert_id is text)
  try {
    const docFilters = [`expert_id.eq.${targetExpertId}`];
    if (expertId && expertId !== targetExpertId) docFilters.push(`expert_id.eq.${expertId}`);
    if (targetUserId) docFilters.push(`expert_id.eq.${targetUserId}`);
    await supabase.from('expert_documents').delete().or(docFilters.join(','));
  } catch {}

  // 4. Delete expert availability (expert_id is text)
  try {
    const availFilters = [`expert_id.eq.${targetExpertId}`];
    if (expertId && expertId !== targetExpertId) availFilters.push(`expert_id.eq.${expertId}`);
    await supabase.from('expert_availability').delete().or(availFilters.join(','));
  } catch {}

  // 5. Delete expert record from Supabase 'experts' table
  const { data: deletedRows, error: delErr } = await supabase
    .from('experts')
    .delete()
    .eq('id', targetExpertId)
    .select();

  if (delErr) {
    throw new Error(`Supabase delete failed: ${delErr.message}`);
  }
  if (!deletedRows || deletedRows.length === 0) {
    throw new Error('Supabase delete affected 0 rows');
  }

  // 6. Delete user and auth user safely
  if (targetUserId && isUuid(targetUserId)) {
    try {
      await supabase.from('users').delete().eq('id', targetUserId);
    } catch {}
    try {
      await supabase.auth.admin.deleteUser(targetUserId);
    } catch {}
  } else if (targetEmail) {
    try {
      await supabase.from('users').delete().ilike('email', targetEmail);
    } catch {}
  }

  // 7. Delete notifications
  const notifTargets = [targetExpertId, expertId, targetUserId, targetEmail].filter(Boolean);
  const notifFilters = notifTargets.map(t => `user_id.eq.${t}`).join(',');
  if (notifFilters) {
    try {
      await supabase.from('notifications').delete().or(notifFilters);
    } catch {}
  }

  // 8. Broadcast deletion
  try {
    const ch = supabase.channel('admin-kyc-desk');
    await ch.send({
      type: 'broadcast',
      event: 'expert_deleted',
      payload: { expertId: targetExpertId, email: targetEmail }
    });
  } catch {}

  // (db.json is no longer cleaned here: it is not a store, and writing it threw EROFS on Vercel
  //  AFTER the Supabase deletion had succeeded, so the admin saw an error for a finished delete)
  return { success: true, message: 'Expert permanently deleted from database and storage' };
}

// Admin Action: Approve Document / Approve Expert
app.post(['/api/admin/approve-document', '/api/admin/approve-expert'], async (req, res) => {
  try {
    if (!(await isAuthorizedAdmin(req))) {
      return res.status(403).json({ success: false, error: 'Unauthorized: Admin privileges required' });
    }
    const { expertId, email, adminId = 'admin' } = req.body;
    if (!expertId && !email) {
      return res.status(400).json({ success: false, error: 'expertId or email is required' });
    }

    const result = await executeApproveExpert({ expertId, email, adminId: (await getSessionCaller(req))?.email || 'admin' });
    res.json(result);
  } catch (err) {
    sendServerError(res, err);
  }
});

// Admin Action: Reject Document / Reject Expert
app.post(['/api/admin/reject-document', '/api/admin/reject-expert'], async (req, res) => {
  try {
    if (!(await isAuthorizedAdmin(req))) {
      return res.status(403).json({ success: false, error: 'Unauthorized: Admin privileges required' });
    }
    const { expertId, email, reason, adminId = 'admin' } = req.body;
    if (!expertId && !email) {
      return res.status(400).json({ success: false, error: 'expertId or email is required' });
    }

    const result = await executeRejectExpert({ expertId, email, reason, adminId: (await getSessionCaller(req))?.email || 'admin' });
    res.json(result);
  } catch (err) {
    sendServerError(res, err);
  }
});

// Admin Action: Permanently Delete Expert
app.post(['/api/admin/remove-expert', '/api/admin/delete-expert'], async (req, res) => {
  try {
    if (!(await isAuthorizedAdmin(req))) {
      return res.status(403).json({ success: false, error: 'Unauthorized: Admin privileges required' });
    }
    const { expertId, email } = req.body;
    if (!expertId && !email) {
      return res.status(400).json({ success: false, error: 'expertId or email is required' });
    }

    const result = await executePermanentDeleteExpert({ expertId, email });
    res.json(result);
  } catch (err) {
    sendServerError(res, err);
  }
});

// Document Upload to Supabase Storage Bucket (handles binary streams, FormData & JSON)
app.post(['/api/expert-documents/upload', '/api/documents/upload'], async (req, res) => {
  try {
    // owner expert or admin only (was: no check)
    { const g = await docAccessError(req, String(req.headers['x-expert-id'] || (req.body || {}).expertId || ''), false); if (g) return res.status(g.status).json({ success: false, error: g.error }); }
    let expertId = req.headers['x-expert-id'] || req.body?.expertId;
    let docType = req.headers['x-doc-type'] || req.body?.docType || req.body?.documentType;
    let fileName, oldFilePath;
    try {
      // QA SEC-18: a malformed percent-encoding used to throw (500 with raw text); it is now a 400.
      try { fileName = req.headers['x-file-name'] ? decodeURIComponent(req.headers['x-file-name']) : req.body?.fileName; }
      catch { return res.status(400).json({ success: false, error: 'Invalid file name.' }); }
      oldFilePath = req.headers['x-old-file-path'] ? decodeURIComponent(req.headers['x-old-file-path']) : req.body?.oldFilePath;
    } catch {
      return res.status(400).json({ success: false, error: 'Invalid file name or previous document path.' });
    }
    let buffer = null;

    if (Buffer.isBuffer(req.body)) {
      buffer = req.body;
    } else if (req.body?.fileData) {
      const fileData = req.body.fileData;
      if (fileData.startsWith('data:')) {
        const matches = fileData.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        buffer = Buffer.from(matches ? matches[2] : fileData, 'base64');
      } else {
        buffer = Buffer.from(fileData, 'base64');
      }
    }

    if (!expertId || !docType || !buffer || buffer.length === 0) {
      return res.status(400).json({ success: false, error: 'expertId, docType, and valid PDF buffer are required' });
    }
    // QA EXP-003: the server checks the bytes, not the file name / MIME type the browser sent.
    expertId = String(expertId);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(expertId)) return res.status(400).json({ success: false, error: 'Invalid expert id.' });
    if (buffer.length > MAX_KYC_PDF_BYTES) return res.status(413).json({ success: false, error: `The file is larger than ${Math.round(MAX_KYC_PDF_BYTES / 1048576)} MB.` });
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') return res.status(415).json({ success: false, error: 'Only PDF documents are accepted.' });

    const typeMap = {
      expCert: 'work_experience_cert',
      offerLetter: 'offer_relieving_letter',
      resume: 'executive_cv',
      work_experience_cert: 'work_experience_cert',
      offer_relieving_letter: 'offer_relieving_letter',
      executive_cv: 'executive_cv'
    };
    const targetDocType = typeMap[docType];
    if (!targetDocType) return res.status(400).json({ success: false, error: 'Unknown document type.' });
    const timestamp = Date.now();
    const sanitizedName = (fileName || `${targetDocType}.pdf`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.pdf$/i, '');
    const cleanFileName = `${sanitizedName}.pdf`;
    const filePath = `${expertId}/${targetDocType}/${timestamp}_${cleanFileName}`;

    // QA EXP-002: the old file may only be one of THIS expert's files of THIS document type.
    // Anything else (another expert's folder, "..", backslashes) is refused before anything runs.
    if (oldFilePath) {
      oldFilePath = String(oldFilePath);
      const ownPrefix = `${expertId}/${targetDocType}/`;
      if (!oldFilePath.startsWith(ownPrefix) || oldFilePath.includes('..') || oldFilePath.includes(String.fromCharCode(92)) || oldFilePath.length > 300) {
        return res.status(403).json({ success: false, error: 'You can only replace your own documents.' });
      }
    }

    // 1. Upload to Supabase Storage private bucket (new file first, so a failed upload never
    //    leaves the expert without any document)
    const { data: uploadData, error: uploadErr } = await supabase.storage
      .from('expert-documents')
      .upload(filePath, buffer, { contentType: 'application/pdf', upsert: true });

    if (uploadErr) {
      console.error('[storage] upload failed:', uploadErr.message);
      return res.status(500).json({ success: false, error: 'Upload failed. Please try again.' });
    }

    // 2. Remove the previous version (already checked to be the caller's own file)
    if (oldFilePath && oldFilePath !== filePath) {
      try {
        await supabase.storage.from('expert-documents').remove([oldFilePath]);
      } catch (rmErr) {
        console.warn('[storage] could not remove the previous version:', rmErr.message);
      }
    }

    // 3. Generate signed URL for immediate preview (3600s)
    const { data: signedData } = await supabase.storage
      .from('expert-documents')
      .createSignedUrl(filePath, 3600);

    // 4. Upsert into expert_documents table
    const docRecord = {
      id: crypto.randomUUID(),
      expert_id: expertId,
      doc_type: targetDocType,
      file_path: filePath,
      file_name: cleanFileName,
      file_size: buffer.length,
      mime_type: 'application/pdf',
      status: 'pending',
      admin_remark: null,
      uploaded_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    try {
      const { data: dbData } = await supabase
        .from('expert_documents')
        .upsert(docRecord, { onConflict: 'expert_id,doc_type' })
        .select()
        .single();
      if (dbData) Object.assign(docRecord, dbData);
    } catch (dbErr) {
      console.warn('[EXPERT_DOCUMENTS] DB upsert note:', dbErr.message);
    }

    // 5. Sync to experts table JSON documents column
    try {
      const { data: expRow } = await supabase.from('experts').select('id, documents').or(getExpertFilter(expertId)).maybeSingle();
      if (expRow) {
        const docsObj = expRow.documents || {};
        if (!docsObj.items) docsObj.items = {};
        const legacyKey = targetDocType === 'work_experience_cert' ? 'expCert' : targetDocType === 'offer_relieving_letter' ? 'offerLetter' : 'resume';
        docsObj.items[legacyKey] = {
          id: docRecord.id,
          type: legacyKey,
          title: cleanFileName,
          status: 'pending',
          expertId,
          fileName: cleanFileName,
          fileSize: buffer.length,
          filePath: filePath,
          uploadedAt: new Date().toISOString()
        };
        docsObj[legacyKey] = cleanFileName;
        await supabase.from('experts').update({ documents: docsObj, verified: false, updated_at: new Date().toISOString() }).eq('id', expRow.id);
      }
    } catch (expErr) {
      console.warn('[SUPABASE] experts update note:', expErr.message);
    }

    res.json({
      success: true,
      filePath,
      signedUrl: signedData?.signedUrl || null,
      document: docRecord
    });
  } catch (err) {
    console.error('[STORAGE SERVICE] Exception:', err);
    sendServerError(res, err);
  }
});

// GET Expert Documents endpoint (with fallback to experts table)
app.get('/api/expert-documents', async (req, res) => {
  try {
    // owner expert or admin only (was: no check)
    { const g = await docAccessError(req, String(req.query.expertId || ''), false); if (g) return res.status(g.status).json({ success: false, error: g.error }); }
    const { expertId } = req.query;
    if (!expertId) return res.status(400).json({ success: false, error: 'expertId is required' });

    let docsList = [];
    try {
      const { data, error } = await supabase
        .from('expert_documents')
        .select(COLUMNS.EXPERT_DOCUMENT)
        .eq('expert_id', expertId)
        .limit(20);

      if (!error && Array.isArray(data) && data.length > 0) {
        docsList = data;
      }
    } catch {}

    if (docsList.length === 0) {
      try {
        const { data: exp } = await supabase.from('experts').select('documents').or(getExpertFilter(expertId)).maybeSingle();
        const items = exp?.documents?.items || {};
        const typeMap = {
          expCert: 'work_experience_cert',
          offerLetter: 'offer_relieving_letter',
          resume: 'executive_cv'
        };
        Object.entries(items).forEach(([legacyKey, item]) => {
          if (item && (item.filePath || item.fileName)) {
            const dt = typeMap[legacyKey] || legacyKey;
            docsList.push({
              id: item.id || `doc-${expertId}-${dt}`,
              expert_id: expertId,
              doc_type: dt,
              file_path: item.filePath || `${expertId}/${dt}/${item.fileName}`,
              file_name: item.fileName || `${dt}.pdf`,
              file_size: typeof item.fileSize === 'number' ? item.fileSize : 500000,
              mime_type: 'application/pdf',
              status: (item.status || 'pending').toLowerCase() === 'verified' ? 'verified' : (item.status || 'pending').toLowerCase() === 'rejected' ? 'rejected' : 'pending',
              admin_remark: item.adminRemark || item.rejectionReason || null,
              uploaded_at: item.uploadedAt || new Date().toISOString(),
              updated_at: item.updatedAt || new Date().toISOString()
            });
          }
        });
      } catch {}
    }

    res.json({ success: true, documents: docsList });
  } catch (err) {
    sendServerError(res, err);
  }
});

// Delete Expert Document endpoint
app.post('/api/expert-documents/delete', async (req, res) => {
  try {
    // owner expert or admin only (was: no check)
    { const g = await docAccessError(req, String((req.body || {}).expertId || (req.body || {}).expert_id || ''), false); if (g) return res.status(g.status).json({ success: false, error: g.error }); }
    const { expertId, docType, filePath } = req.body;
    if (!expertId || !['work_experience_cert', 'offer_relieving_letter', 'executive_cv'].includes(docType)) {
      return res.status(400).json({ success: false, error: 'Choose a valid document.' });
    }
    if (filePath) {
      const owned = parseOwnedStoragePath(filePath);
      if (owned?.owner !== expertId) return res.status(400).json({ success: false, error: 'Invalid document path.' });
    }
    const key = { expert_id: expertId, doc_type: docType };
    const { data: record, error: lookupError } = await supabase.from('expert_documents').select('file_path').match(key).maybeSingle();
    if (lookupError) throw lookupError;
    if (!record) return res.json({ success: true });
    const stored = parseOwnedStoragePath(record.file_path);
    if (stored?.owner !== expertId || (filePath && stored.path !== filePath)) {
      return res.status(409).json({ success: false, error: 'Refresh the document list and try again.' });
    }
    const { error: storageError } = await supabase.storage.from('expert-documents').remove([stored.path]);
    if (storageError) throw storageError;
    const { error: deleteError } = await supabase.from('expert_documents').delete().match({ ...key, file_path: stored.path });
    if (deleteError) throw deleteError;
    res.json({ success: true });
  } catch (err) {
    console.error('[documents] delete failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not delete the document.' });
  }
});

const signedPdfLimit = 10 * 1024 * 1024;
const kycTypes = new Set(['work_experience_cert', 'offer_relieving_letter', 'executive_cv']);

app.post('/api/expert-documents/prepare', rateLimit('kyc-upload', 20, 60000), async (req, res) => {
  try {
    const { expertId, docType, size, mimeType } = req.body || {};
    const guard = await docAccessError(req, expertId, false);
    if (guard) return res.status(guard.status).json({ error: guard.error });
    if (!safeKey(expertId) || !kycTypes.has(docType) || mimeType !== 'application/pdf' ||
        !Number.isSafeInteger(size) || size < 5 || size > signedPdfLimit) {
      return res.status(400).json({ error: 'Choose a PDF document of up to 10 MB.' });
    }
    const filePath = `${expertId}/${docType}/${crypto.randomUUID()}.pdf`;
    const { data, error } = await supabase.storage.from('expert-documents').createSignedUploadUrl(filePath);
    if (error) throw error;
    // B2-8: remember the prepared upload; the daily cleanup deletes it if it is never confirmed.
    const intent = await supabase.from('upload_intents').insert({ path: filePath, expert_id: String(expertId), doc_type: docType });
    if (intent.error && !/42P01|PGRST205|does not exist/.test(`${intent.error.code} ${intent.error.message}`)) console.warn('[documents] upload intent not recorded', intent.error.message);
    return res.json({ path: filePath, signedUrl: data.signedUrl });
  } catch (error) {
    console.error('[documents] prepare failed', error.message);
    return res.status(503).json({ error: 'Could not start the upload.' });
  }
});

app.post('/api/expert-documents/sync-record', rateLimit('kyc-confirm', 30, 60000), async (req, res) => {
  try {
    const b = req.body || {};
    const expertId = b.expert_id || b.expertId;
    const docType = b.doc_type || b.docType;
    const filePath = b.file_path || b.filePath;
    const guard = await docAccessError(req, expertId, false);
    if (guard) return res.status(guard.status).json({ error: guard.error });
    const owned = parseOwnedStoragePath(filePath);
    if (!owned || owned.owner !== expertId || !kycTypes.has(docType) ||
        filePath.split('/').length !== 3 || filePath.split('/')[1] !== docType) {
      return res.status(400).json({ error: 'Invalid document location.' });
    }
    const bucket = supabase.storage.from('expert-documents');
    const name = filePath.split('/')[2];
    const { data: files, error: listError } = await bucket.list(`${expertId}/${docType}`, { search: name });
    if (listError) throw listError;
    const info = files.find(file => file.name === name)?.metadata;
    if (!info || !Number.isSafeInteger(info.size) || info.size < 5 || info.size > signedPdfLimit) {
      return res.status(400).json({ error: 'The uploaded file is missing or exceeds the PDF size limit.' });
    }
    const { data: blob, error: readError } = await bucket.download(filePath);
    if (readError) throw readError;
    if (blob.size !== info.size || blob.type !== 'application/pdf' || await blob.slice(0, 5).text() !== '%PDF-') {
      return res.status(415).json({ error: 'The uploaded file must be a PDF.' });
    }
    const key = { expert_id: expertId, doc_type: docType };
    const { data: previous, error: lookupError } = await supabase.from('expert_documents').select(COLUMNS.EXPERT_DOCUMENT).match(key).maybeSingle();
    if (lookupError) throw lookupError;
    if (previous?.file_path === filePath) return res.json({ success: true, document: previous });
    // B2-8: a replacement that lost the race deletes its own upload (nothing is left orphaned).
    const discardLoser = async () => {
      const gone = await bucket.remove([filePath]);
      if (gone.error) console.warn('[documents] losing upload not removed', gone.error.message);
      await supabase.from('upload_intents').delete().eq('path', filePath);
    };
    if (b.oldFilePath && previous?.file_path !== b.oldFilePath) {
      await discardLoser();
      return res.status(409).json({ error: 'The document changed. Refresh and try again.' });
    }
    const record = { expert_id: expertId, doc_type: docType, file_path: filePath,
      file_name: String(b.file_name || name).slice(0, 200), file_size: blob.size,
      mime_type: 'application/pdf', status: 'pending', admin_remark: null, updated_at: new Date().toISOString() };
    const table = supabase.from('expert_documents');
    const write = previous ? table.update(record).match({ ...key, file_path: previous.file_path }) : table.insert(record);
    const { data, error } = await write.select(COLUMNS.EXPERT_DOCUMENT).maybeSingle();
    if (error?.code === '23505' || (!error && !data)) {
      await discardLoser();
      return res.status(409).json({ error: 'The document changed. Refresh and try again.' });
    }
    if (error) throw error;
    await supabase.from('upload_intents').delete().eq('path', filePath); // confirmed: no cleanup needed
    if (previous && parseOwnedStoragePath(previous.file_path)?.owner === expertId) {
      const cleanup = await bucket.remove([previous.file_path]);
      if (cleanup.error) console.warn('[documents] obsolete object cleanup failed', cleanup.error.message);
    }
    return res.json({ success: true, document: data });
  } catch (error) {
    console.error('[documents] completion failed', error.message);
    return res.status(503).json({ error: 'Could not verify and save the document.' });
  }
});

// B2-8 (UPL-001): delete uploads that were prepared but never confirmed, once they are 24 h old.
// An object is removed only when it is NOT the expert's current document. Runs daily from Vercel Cron
// (GET /api/cron/cleanup-uploads with Authorization: Bearer CRON_SECRET) or by an admin.
const UPLOAD_INTENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
async function cleanupAbandonedUploads({ maxAgeMs = UPLOAD_INTENT_MAX_AGE_MS, limit = 500 } = {}) {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const { data: stale, error } = await supabase.from('upload_intents').select('path').lt('created_at', cutoff).order('created_at').limit(limit);
  if (error) {
    if (/42P01|PGRST205|does not exist/.test(`${error.code} ${error.message}`)) return { removed: 0, kept: 0, pending_migration: '20261209_17_upload_intents' };
    throw error;
  }
  const paths = (stale || []).map((r) => r.path);
  if (!paths.length) return { removed: 0, kept: 0 };
  const { data: current, error: curErr } = await supabase.from('expert_documents').select('file_path').in('file_path', paths);
  if (curErr) throw curErr;
  const inUse = new Set((current || []).map((r) => r.file_path));
  const orphans = paths.filter((p) => !inUse.has(p));
  if (orphans.length) {
    const { error: rmErr } = await supabase.storage.from('expert-documents').remove(orphans);
    if (rmErr) throw rmErr;
  }
  const { error: delErr } = await supabase.from('upload_intents').delete().in('path', paths);
  if (delErr) throw delErr;
  return { removed: orphans.length, kept: paths.length - orphans.length };
}
function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(String(req.headers.authorization || ''));
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}
app.get('/api/cron/cleanup-uploads', async (req, res) => {
  if (!cronAuthorized(req)) return res.status(401).json({ success: false, error: 'Unauthorized' });
  try { res.json({ success: true, ...(await cleanupAbandonedUploads()) }); } catch (err) { sendServerError(res, err); }
});
app.post('/api/admin/maintenance/cleanup-uploads', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;
  try {
    const hours = Number((req.body || {}).olderThanHours);
    const maxAgeMs = Number.isFinite(hours) && hours >= 0 && hours <= 24 * 30 ? hours * 3600_000 : UPLOAD_INTENT_MAX_AGE_MS;
    res.json({ success: true, ...(await cleanupAbandonedUploads({ maxAgeMs })) });
  } catch (err) { sendServerError(res, err); }
});

// Update Expert Document Status endpoint
app.post('/api/expert-documents/update-status', async (req, res) => {
  try {
    // owner expert or admin only (was: no check)
    { const g = await docAccessError(req, '', true); if (g) return res.status(g.status).json({ success: false, error: g.error }); }
    const { docId, expertId, docType, status, adminRemark } = req.body;
    if (!docId && (!expertId || !docType)) {
      return res.status(400).json({ success: false, error: 'docId or (expertId and docType) is required' });
    }

    let updatedDoc = null;
    try {
      if (docId) {
        const { data } = await supabase
          .from('expert_documents')
          .update({
            status,
            admin_remark: adminRemark || null,
            updated_at: new Date().toISOString()
          })
          .eq('id', docId)
          .select()
          .single();
        if (data) updatedDoc = data;
      }
    } catch {}

    res.json({ success: true, document: updatedDoc });
  } catch (err) {
    console.error('[api]', req.method, req.path, err.message);
    res.status(500).json({ success: false, error: 'The request could not be completed.' });
  }
});

// Generate Signed URL for Document Viewing (60 min expiry)
// SECURITY: this route used to sign ANY path for ANY caller (1-hour links to private KYC files).
// Now: a verified caller (server session or Supabase Auth token, see server/session.js) must be
// an admin or own the folder (first path segment = one of their ids); the path must be a plain
// "<owner>/<type>/<file>" (no traversal); links live 5 minutes (the viewer opens them at once).
const SIGNED_URL_TTL_SECONDS = 300;
app.get('/api/documents/signed-url', async (req, res) => {
  try {
    const parsed = parseOwnedStoragePath(req.query.filePath);
    if (!parsed) return res.status(400).json({ success: false, error: 'A valid filePath is required' });

    const caller = await resolveCaller(req);
    if (!caller) return res.status(401).json({ success: false, error: 'Sign in to view documents' });
    if (caller.role !== 'admin' && !caller.ids.has(parsed.owner)) {
      return res.status(403).json({ success: false, error: 'You can only view your own documents' });
    }
    res.setHeader('Cache-Control', 'no-store');

    const { data, error } = await supabase.storage
      .from('expert-documents')
      .createSignedUrl(parsed.path, SIGNED_URL_TTL_SECONDS);

    if (error) throw error;
    res.json({ success: true, signedUrl: data.signedUrl });
  } catch (err) {
    console.error('[api]', req.method, req.path, err.message);
    res.status(500).json({ success: false, error: 'The request could not be completed.' });
  }
});

app.get('/api/expert/earnings-summary', async (req, res) => {
  const caller = await requireCaller(req, res);
  if (!caller) return;
  if (caller.role !== 'expert') return res.status(403).json({ error: 'Expert account required.' });
  const { data, error } = await supabase.rpc('expert_earnings_summary', { p_email: caller.email, p_ids: [...caller.ids] });
  res.setHeader('Cache-Control', 'private, no-store');
  if (error) return res.status(503).json({ error: 'Earnings are temporarily unavailable.' });
  return res.json(data);
});

// Profile Change Audit Log & Realtime Broadcast
app.post('/api/expert/profile-change', async (req, res) => {
  try {
    const { expertId, fieldName, newValue } = req.body || {};
    const guard = await docAccessError(req, expertId, false);
    if (guard) return res.status(guard.status).json({ success: false, error: guard.error });
    const caller = await getSessionCaller(req);
    // SEC-17: the rate an expert charges is set by an admin (POST /api/experts/markup), never here.
    const columns = { projectRate: 'project_rate', title: 'title', years: 'years', bio: 'bio', field: 'field', company: 'company', phone: 'phone' };
    const adminColumns = { ...columns, baseRate: 'base_rate' };
    const allowed = caller.role === 'admin' ? adminColumns : columns;
    if (typeof fieldName !== 'string' || !Object.hasOwn(allowed, fieldName)) {
      return res.status(400).json({ success: false, error: 'Invalid profile change.' });
    }
    let value = newValue;
    const num = (min, max) => { const n = Number(value); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
    if (fieldName === 'projectRate') value = num(0, 2000);
    else if (fieldName === 'baseRate') value = num(0, 1_000_000);
    else if (fieldName === 'years') value = num(0, 60);
    else if (fieldName === 'phone') {
      const digits = String(value ?? '').replace(/\D/g, '');
      value = typeof newValue === 'string' && (!digits || /^(?:91)?[6-9]\d{9}$/.test(digits)) ? newValue.trim().slice(0, 20) : null;
    } else {
      const max = { title: 120, field: 120, company: 200, bio: 4000 }[fieldName];
      value = typeof value === 'string' && value.trim().length <= max ? value.trim() : null;
    }
    if (value === null) return res.status(400).json({ success: false, error: 'Profile value is outside the allowed range.' });
    const column = allowed[fieldName];

    // The old value comes from the database (the browser's copy is not trusted for the audit log).
    const { data: current, error: readError } = await supabase.from('expert_profiles').select(`id, ${column}`).eq('id', expertId).maybeSingle();
    if (readError) {
      if (/PGRST205|42P01|42703|PGRST204/.test(`${readError.code} ${readError.message}`)) {
        return res.status(503).json({ success: false, code: 'migration_missing', error: 'Profile change history is not available yet.' });
      }
      throw readError;
    }
    if (!current) return res.status(404).json({ success: false, error: 'Expert profile not found.' });

    const changeRecord = {
      expert_id: expertId,
      field_name: fieldName,
      old_value: String(current[column] ?? '').slice(0, 4000),
      new_value: String(value).slice(0, 4000),
      changed_at: new Date().toISOString(),
      changed_by: caller.role
    };
    const { error: updateError } = await supabase.from('expert_profiles')
      .update({ [column]: value, updated_at: changeRecord.changed_at }).eq('id', expertId);
    if (updateError) throw updateError;
    const { error: auditError } = await supabase.from('expert_profile_changes').insert(changeRecord);
    if (auditError) {
      // SEC-17: never keep a change without its audit row: put the old value back and report it.
      await supabase.from('expert_profiles').update({ [column]: current[column] ?? null }).eq('id', expertId);
      const missing = /PGRST205|42P01/.test(`${auditError.code} ${auditError.message}`);
      return res.status(503).json({ success: false, code: missing ? 'migration_missing' : 'not_saved', error: 'The change was not saved. Please try again.' });
    }
    res.json({ success: true, change: changeRecord });
  } catch (err) {
    sendServerError(res, err, '[expert/profile-change]');
  }
});

// Admin Action: Start Review
app.post('/api/admin/start-review', async (req, res) => {
  try {
    if (!(await isAuthorizedAdmin(req))) {
      return res.status(403).json({ success: false, error: 'Unauthorized: Admin privileges required' });
    }
    const { expertId, adminId } = req.body;

    const { data, error } = await supabase
      .from('expert_profiles')
      .update({
        status: 'under_review',
        reviewed_by: adminId,
        reviewed_at: new Date().toISOString()
      })
      .eq('id', expertId)
      .select()
      .single();

    if (error) throw error;
    res.json({ success: true, expert: data });
  } catch (err) {
    sendServerError(res, err);
  }
});

// ============================================================
// EXPERT AVAILABILITY ENDPOINTS
// ============================================================

// Get Availability
app.get('/api/availability', async (req, res) => {
  try {
    const { expertId, date, status, from } = req.query;
    // Explicit columns, stable order, capped (paged with ?limit=&offset=, default 500).
    const aLimit = clampInt(req.query.limit, 500, 1, 1000);
    const aOffset = clampInt(req.query.offset, 0, 0, 100000);
    // Who booked a slot (booking_id / client_*) is visible to that expert and admins only.
    const caller = await getSessionCaller(req);
    let full = Boolean(caller && caller.role === 'admin');
    if (!full && caller && expertId) {
      const exp = await fetchExpertByKeySlim(String(expertId));
      full = Boolean(exp && (callerOwns(caller, exp.email, exp.id) || (exp.user_id && caller.ids.has(String(exp.user_id)))));
    }
    const PUBLIC_SLOT_COLUMNS = 'id, expert_id, availability_date, start_time, end_time, status, created_at, updated_at';
    let query = supabase.from('expert_availability').select(full ? COLUMNS.AVAILABILITY : PUBLIC_SLOT_COLUMNS);

    if (expertId) query = query.eq('expert_id', expertId);
    if (date) query = query.eq('availability_date', date);
    if (status) query = query.eq('status', status);
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from))) query = query.gte('availability_date', String(from)); // upcoming only (admin desk)

    const { data: availabilities, error } = await query
      .order('availability_date', { ascending: true })
      .order('start_time', { ascending: true })
      .range(aOffset, aOffset + aLimit - 1);
    if (error) throw error;

    // Public calendars: 5 s at the CDN (booking itself is checked atomically, so a stale view can
    // at worst show a slot that then answers "just booked").
    if (!full) res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=5, stale-while-revalidate=30');
    res.json({ success: true, availabilities });
  } catch (err) {
    console.error('[availability] list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load availability.' });
  }
});

// ---- availability rules (PDF 7.3, 24 and E9) — same checks as the dev API in vite.config.ts ----
function parseSlotTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const clean = String(timeStr).trim();
  const m12 = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2], 10);
    const ampm = m12[3].toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  }
  const m24 = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (m24) return parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10);
  return null;
}

function todayDateString() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function isSlotStartInPast(dateStr, startTime) {
  const today = todayDateString();
  if (dateStr < today) return true;
  if (dateStr > today) return false;
  const startMin = parseSlotTimeToMinutes(startTime);
  if (startMin === null) return false;
  const now = new Date();
  return startMin <= now.getHours() * 60 + now.getMinutes();
}

/** 403 checks of PDF E9: clients may not manage slots; an expert only their own. Returns an error text or null. */
// Who may manage an expert's slots (PDF 7.3 / E9): the expert themself or an admin — decided
// from the signed session, never from requesterRole/requesterId in the body. Clients get 403.
async function slotAuthError(req, ownerExpertId) {
  const caller = await getSessionCaller(req);
  if (!caller) return { status: 401, error: 'Sign in again to manage availability.' };
  if (caller.role === 'admin') return null;
  if (caller.role === 'client') return { status: 403, error: 'Clients are not permitted to manage availability' };
  if (caller.ids && caller.ids.has(String(ownerExpertId))) return null;
  const { data: exp } = await supabase.from('experts').select('email').eq('id', String(ownerExpertId)).maybeSingle();
  if (exp && String(exp.email || '').toLowerCase() === caller.email) return null;
  return { status: 403, error: 'Experts can only manage their own availability' };
}

/** Validates one slot; returns an error string or null. */
async function validateNewSlot(expertId, date, start, end, ignoreId) {
  if (!expertId || !date || !start || !end) return 'expertId, availabilityDate, startTime, and endTime are required';
  if (String(date) < todayDateString()) return 'Cannot configure availability for past dates';
  const s = parseSlotTimeToMinutes(start), e = parseSlotTimeToMinutes(end);
  if (s === null || e === null) return 'Invalid time format';
  if (s >= e) return 'Start time must be strictly before end time';
  if (isSlotStartInPast(String(date), start)) return 'Cannot create time slot that has already passed today';
  const { data: same } = await supabase.from('expert_availability').select('id')
    .eq('expert_id', String(expertId)).eq('availability_date', String(date)).eq('start_time', String(start)).eq('end_time', String(end)).limit(2);
  if (Array.isArray(same) && same.some((x) => x.id !== ignoreId)) return 'Duplicate time slot already exists for this expert and date';
  return null;
}
const newSlotId = () => `avail-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

// Create Availability Slot (PDF E9: 400 missing / past / order / duplicate, 401/403 role & owner)
app.post('/api/availability', rateLimit('availability', 120, 60_000), async (req, res) => {
  try {
    const b = req.body || {};
    const expertId = String(b.expert_id || b.expertId || '');
    const date = b.availability_date || b.availabilityDate;
    const start = b.start_time || b.startTime;
    const end = b.end_time || b.endTime;
    if (!expertId || !date || !start || !end) return res.status(400).json({ success: false, error: 'expertId, availabilityDate, startTime, and endTime are required' });
    const auth = await slotAuthError(req, expertId);
    if (auth) return res.status(auth.status).json({ success: false, error: auth.error });
    const invalid = await validateNewSlot(expertId, date, start, end);
    if (invalid) return res.status(400).json({ success: false, error: invalid });
    // insert (never upsert): an existing slot — possibly BOOKED — can never be overwritten from here
    const { data: slot, error } = await supabase.from('expert_availability')
      .insert({ id: newSlotId(), expert_id: expertId, availability_date: date, start_time: start, end_time: end, status: 'AVAILABLE' })
      .select().single();
    if (error) {
      if (error.code === '23505') return res.status(400).json({ success: false, error: 'Duplicate time slot already exists for this expert and date' });
      throw error;
    }
    res.json({ success: true, availability: slot });
  } catch (err) {
    console.error('[availability] create failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save the slot. Please try again.' });
  }
});

// Batch create (PDF 7.3 / E9 "Standard day"): validates each slot, ONE bulk insert, reports per slot.
app.post('/api/availability/batch', rateLimit('availability', 120, 60_000), async (req, res) => {
  try {
    const b = req.body || {};
    const expertId = String(b.expertId || b.expert_id || '');
    const slots = Array.isArray(b.slots) ? b.slots.slice(0, 50) : [];
    if (!expertId || !slots.length) return res.status(400).json({ success: false, error: 'expertId and a non-empty slots array are required' });
    const auth = await slotAuthError(req, expertId);
    if (auth) return res.status(auth.status).json({ success: false, error: auth.error });
    const rows = []; const rejected = []; const seen = new Set();
    for (const s of slots) {
      const date = s.availabilityDate || s.availability_date || b.availabilityDate;
      const start = s.startTime || s.start_time; const end = s.endTime || s.end_time;
      const key = `${date}|${start}|${end}`;
      const invalid = seen.has(key) ? 'Duplicate in request' : await validateNewSlot(expertId, date, start, end);
      seen.add(key);
      if (invalid) rejected.push({ date, startTime: start, endTime: end, error: invalid });
      else rows.push({ id: newSlotId() + rows.length, expert_id: expertId, availability_date: date, start_time: start, end_time: end, status: 'AVAILABLE' });
    }
    let created = [];
    if (rows.length) {
      const { data, error } = await supabase.from('expert_availability').insert(rows).select();
      if (error) throw error;
      created = data || [];
    }
    res.json({ success: true, created, rejected, addedCount: created.length });
  } catch (err) {
    console.error('[availability] batch failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save the slots. Please try again.' });
  }
});

// Update Availability Slot (times or AVAILABLE <-> DISABLED). A BOOKED slot cannot be modified.
app.put(['/api/availability/:id', '/api/availability/:id/patch'], async (req, res) => handleSlotUpdate(req, res));
app.patch('/api/availability/:id', async (req, res) => handleSlotUpdate(req, res));
async function handleSlotUpdate(req, res) {
  try {
    const { id } = req.params;
    const u = req.body || {};
    const { data: slot } = await supabase.from('expert_availability').select('id, expert_id, availability_date, start_time, end_time, status').eq('id', id).maybeSingle();
    if (!slot) return res.status(404).json({ success: false, error: 'Availability slot not found' });
    const auth = await slotAuthError(req, slot.expert_id);
    if (auth) return res.status(auth.status).json({ success: false, error: auth.error });
    if (slot.status === 'BOOKED') return res.status(409).json({ success: false, code: 'slot_booked', error: 'Booked slots cannot be modified directly' });
    const patch = {};
    const date = u.availabilityDate || u.availability_date;
    const start = u.startTime || u.start_time;
    const end = u.endTime || u.end_time;
    if (date || start || end) {
      const invalid = await validateNewSlot(slot.expert_id, date || slot.availability_date, start || slot.start_time, end || slot.end_time, slot.id);
      if (invalid) return res.status(400).json({ success: false, error: invalid });
      if (date) patch.availability_date = date;
      if (start) patch.start_time = start;
      if (end) patch.end_time = end;
    }
    if (u.status !== undefined) {
      if (!['AVAILABLE', 'DISABLED'].includes(String(u.status))) return res.status(400).json({ success: false, error: 'status must be AVAILABLE or DISABLED (bookings set BOOKED)' });
      patch.status = String(u.status);
    }
    if (!Object.keys(patch).length) return res.status(400).json({ success: false, error: 'Nothing to update' });
    // the status guard is repeated in the WHERE clause, so a booking that lands in between wins
    const { data, error } = await supabase.from('expert_availability').update(patch).eq('id', id).neq('status', 'BOOKED').select();
    if (error) throw error;
    if (!data || !data.length) return res.status(409).json({ success: false, code: 'slot_booked', error: 'Booked slots cannot be modified directly' });
    res.json({ success: true, availability: data[0] });
  } catch (err) {
    console.error('[availability] update failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not update the slot. Please try again.' });
  }
}

// Delete Availability Slot: owner or admin; a BOOKED slot cannot be deleted (409).
app.delete('/api/availability/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { data: slot } = await supabase.from('expert_availability').select('id, expert_id, status').eq('id', id).maybeSingle();
    if (!slot) return res.status(404).json({ success: false, error: 'Availability slot not found' });
    const auth = await slotAuthError(req, slot.expert_id);
    if (auth) return res.status(auth.status).json({ success: false, error: auth.error });
    if (slot.status === 'BOOKED') return res.status(409).json({ success: false, code: 'slot_booked', error: 'Booked slots cannot be deleted while active' });
    const { data, error } = await supabase.from('expert_availability').delete().eq('id', id).neq('status', 'BOOKED').select('id');
    if (error) throw error;
    if (!data || !data.length) return res.status(409).json({ success: false, code: 'slot_booked', error: 'Booked slots cannot be deleted while active' });
    res.json({ success: true });
  } catch (err) {
    console.error('[availability] delete failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not delete the slot. Please try again.' });
  }
});

// Cancel a booked slot (PDF E9 /cancel): back to AVAILABLE atomically. Owner expert or admin.
app.post('/api/availability/cancel', async (req, res) => {
  try {
    const { slotId, reason } = req.body || {};
    if (!slotId) return res.status(400).json({ success: false, error: 'slotId is required' });
    const { data: slot } = await supabase.from('expert_availability').select('id, expert_id, status').eq('id', String(slotId)).maybeSingle();
    if (!slot) return res.status(404).json({ success: false, error: 'Availability slot not found' });
    const auth = await slotAuthError(req, slot.expert_id);
    if (auth) return res.status(auth.status).json({ success: false, error: auth.error });
    if (slot.status !== 'BOOKED') return res.status(409).json({ success: false, error: `Slot is not booked (status: ${slot.status})` });
    const { data, error } = await supabase.rpc('cancel_availability', { p_id: String(slotId), p_reason: String(reason || 'Cancelled by user').slice(0, 300) });
    if (error) {
      if (!isMissingFunction(error)) throw error;
      if (!legacyMoneyPathsAllowed()) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Cancelling is unavailable until database migration 20261126_02 is installed.' });
      const upd = await supabase.from('expert_availability').update({ status: 'AVAILABLE', booking_id: null, client_id: null, client_name: null }).eq('id', String(slotId)).eq('status', 'BOOKED').select();
      if (upd.error) throw upd.error;
      return res.json({ success: true, availability: upd.data?.[0] || null });
    }
    res.json({ success: true, availability: Array.isArray(data) ? data[0] : data });
  } catch (err) {
    console.error('[availability] cancel failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not cancel the slot. Please try again.' });
  }
});

// Book Availability Slot: REMOVED (SEC-13 / DATA-01). It locked a slot as BOOKED with no booking
// row and no payment, so anyone signed in could block an expert's calendar. Booking a slot is only
// done by POST /api/bookings/checkout, which locks, prices, charges and saves in one transaction.
app.post('/api/availability/book', (req, res) => {
  res.status(410).json({ success: false, code: 'gone', error: 'This booking path was removed. Please book through the booking window (checkout).' });
});

// Release Availability Slot (admin / owner clean-up of a stuck lock)
app.post('/api/availability/release', rateLimit('booking', 20, 60_000), async (req, res) => {
  try {
    // only the client who holds the slot, the slot's expert, or an admin may release it
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { slotId, bookingId } = req.body || {};
    if (!slotId) {
      return res.status(400).json({ success: false, error: 'slotId is required' });
    }
    const { data: held, error: heldErr } = await supabase.from('expert_availability').select('expert_id, client_id, booking_id, status').eq('id', String(slotId)).maybeSingle();
    if (heldErr) throw heldErr;
    if (!held) return res.status(404).json({ success: false, error: 'Availability slot not found' });
    if (caller.role !== 'admin' && !(caller.ids.has(String(held.client_id)) || caller.ids.has(String(held.expert_id)) || caller.email === String(held.client_id || '').toLowerCase())) {
      const auth = await slotAuthError(req, held.expert_id);
      if (auth) return res.status(403).json({ success: false, error: 'Not allowed to release this slot' });
    }
    // SEC-13: never free a slot that a live booking still holds (it was paid at checkout). The
    // booking has to be cancelled or declined first; that path also refunds and frees the slot.
    const heldBooking = String(held.booking_id || bookingId || '');
    if (heldBooking) {
      const { data: bk, error: bkErr } = await supabase.from('bookings').select('id, status').eq('id', heldBooking).maybeSingle();
      if (bkErr) throw bkErr;
      if (bk && !['cancelled', 'declined', 'rejected', 'refunded'].includes(normalizeBookingStatus(bk.status))) {
        return res.status(409).json({ success: false, code: 'booking_active', error: 'This slot belongs to an active booking. Cancel or decline the booking instead; that also handles the refund.' });
      }
    }
    let query = supabase
      .from('expert_availability')
      .update({
        status: 'AVAILABLE',
        booking_id: null,
        client_id: null,
        client_name: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', slotId);

    if (bookingId) {
      query = query.eq('booking_id', bookingId);
    }

    const { data: slot, error } = await query.select().maybeSingle();
    if (error) throw error;
    res.json({ success: true, availability: slot });
  } catch (err) {
    console.error('[availability] release failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not release the slot. Please try again.' });
  }
});

// ============================================================
// CLIENT CONSULTATION REVIEWS & RATINGS ENDPOINTS
// ============================================================

// Helper: Calculate average and count
function calculateReviewAggregate(reviewsList) {
  if (!Array.isArray(reviewsList) || reviewsList.length === 0) {
    return { avgRating: 0.0, reviewCount: 0 };
  }
  const valid = reviewsList
    .map(r => Number(r.rating))
    .filter(val => !isNaN(val) && val >= 1 && val <= 5);
  if (valid.length === 0) return { avgRating: 0.0, reviewCount: 0 };
  const sum = valid.reduce((a, b) => a + b, 0);
  const avg = Math.round((sum / valid.length) * 10) / 10;
  return { avgRating: avg, reviewCount: valid.length };
}

// ============================================================
// REVIEWS (PDF 6.4 / 7.6 / 9.5 / E6) — table public.reviews (migration 20261126_01).
// Client rates their own COMPLETED session → pending + hidden. Admin approves (visible to expert)
// or deletes. Experts and the public only ever see approved reviews; ratings count approved only.
// ============================================================
const REVIEW_COLS = 'id, expert_id, expert_email, expert_name, client_id, client_email, client_name, session_id, rating, comment, status, visible_to_expert, featured_on_landing, approved_at, created_at';
function toApiReview(r) {
  if (!r) return r;
  return {
    ...r,
    expertId: r.expert_id, expertEmail: r.expert_email, expertName: r.expert_name,
    clientId: r.client_id, clientEmail: r.client_email, clientName: r.client_name,
    sessionId: r.session_id, visibleToExpert: r.visible_to_expert, featuredOnLanding: r.featured_on_landing,
    date: String(r.created_at || '').slice(0, 10)
  };
}
function expertReviewFilter(q, expertId, expertEmail) {
  const fId = safeKey(expertId); const fEmail = safeEmail(expertEmail);
  if (fId && fEmail) return q.or(`expert_id.eq.${fId},expert_email.eq.${fEmail}`);
  if (fId) return q.eq('expert_id', fId);
  if (fEmail) return q.eq('expert_email', fEmail);
  return null;
}
async function approvedExpertReviews(expertId, expertEmail, limit = 50) {
  const q = expertReviewFilter(supabase.from('reviews').select(REVIEW_COLS).eq('visible_to_expert', true), expertId, expertEmail);
  if (!q) return [];
  const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data || [];
}
async function completedSessionsCount(expertId) {
  if (!expertId) return 0;
  const { count } = await supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('expert_id', String(expertId)).eq('status', 'completed');
  return count || 0;
}
/** Recompute experts.rating / total_sessions from APPROVED reviews only. */
async function recomputeExpertRating(expertId, expertEmail) {
  try {
    const q = expertReviewFilter(supabase.from('reviews').select('rating').eq('visible_to_expert', true), expertId, expertEmail);
    if (!q) return;
    const { data } = await q.limit(5000);
    const agg = calculateReviewAggregate(data || []);
    const sessions = await completedSessionsCount(expertId);
    const upd = { rating: agg.avgRating, total_sessions: sessions };
    if (expertId) await supabase.from('experts').update(upd).eq('id', String(expertId));
    else if (expertEmail) await supabase.from('experts').update(upd).eq('email', String(expertEmail).toLowerCase());
    clearMemo('experts');
  } catch (err) { console.warn('[reviews] rating recompute failed:', err.message); }
}

// Public / expert view: approved reviews + aggregate (?featured=1 → landing testimonials)
function publicReview(row) {
  return { id: row.id, rating: row.rating, comment: row.comment, clientName: row.client_name,
    expertName: row.expert_name, expertId: row.expert_id, created_at: row.created_at,
    date: String(row.created_at || '').slice(0, 10), featuredOnLanding: row.featured_on_landing };
}
app.get('/api/reviews', async (req, res) => {
  try {
    const { expertId, expertEmail, featured } = req.query;
    if (featured) {
      const { data, error } = await supabase.from('reviews').select(REVIEW_COLS).eq('featured_on_landing', true).eq('visible_to_expert', true).order('created_at', { ascending: false }).limit(12);
      if (error) throw error;
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
      return res.json({ success: true, reviews: (data || []).map(publicReview) });
    }
    const reviews = await approvedExpertReviews(expertId, expertEmail);
    const { avgRating, reviewCount } = calculateReviewAggregate(reviews);
    const completedConsultations = await completedSessionsCount(expertId);
    res.json({ success: true, reviews: reviews.map(publicReview), avgRating, reviewCount, completedConsultations });
  } catch (err) {
    console.error('[reviews] list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load reviews.' });
  }
});

app.get('/api/reviews/stats', async (req, res) => {
  try {
    const { expertId, expertEmail } = req.query;
    const reviews = await approvedExpertReviews(expertId, expertEmail, 5000);
    const { avgRating, reviewCount } = calculateReviewAggregate(reviews);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
    res.json({ success: true, avgRating, reviewCount, completedConsultations: await completedSessionsCount(expertId) });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not load review stats.' });
  }
});

// Client submits a rating for their own completed session (PDF E6 steps 1-4)
app.post('/api/reviews', rateLimit('reviews', 20, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { sessionId, rating, comment } = req.body || {};
    const numRating = Math.round(Number(rating));
    if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) return res.status(400).json({ success: false, error: 'Rating must be a number between 1 and 5' });
    const text = String(comment || '').trim();
    if (!text) return res.status(400).json({ success: false, error: 'Please enter review comments.' });
    if (!sessionId) return res.status(400).json({ success: false, error: 'Completed session ID is required to submit a review' });
    const { data: bk } = await supabase.from('bookings').select('id, client_id, client_email, client_name, expert_id, expert_email, expert_name, status').eq('id', String(sessionId)).maybeSingle();
    if (!bk) return res.status(404).json({ success: false, error: 'Session not found' });
    if (caller.role !== 'admin' && !callerOwns(caller, bk.client_email, bk.client_id)) return res.status(403).json({ success: false, error: 'You can only review your own sessions.' });
    if (String(bk.status).toLowerCase() !== 'completed') return res.status(409).json({ success: false, code: 'not_completed', error: 'You can rate a session after it is completed.' });
    const row = {
      id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      expert_id: bk.expert_id || '', expert_email: String(bk.expert_email || '').toLowerCase(), expert_name: bk.expert_name || '',
      client_id: bk.client_id || '', client_email: String(bk.client_email || caller.email).toLowerCase(), client_name: String(req.body.clientName || bk.client_name || '').slice(0, 120),
      session_id: bk.id, rating: numRating, comment: text.slice(0, 4000), status: 'pending', visible_to_expert: false, featured_on_landing: false
    };
    const { data, error } = await supabase.from('reviews').insert(row).select(REVIEW_COLS).single();
    if (error) {
      if (error.code === '23505') return res.status(409).json({ success: false, code: 'duplicate', error: 'A review has already been submitted for this consultation session.' });
      throw error;
    }
    // admin bell: "needs moderation" (PDF 6.4)
    supabase.from('notifications').insert({ user_id: 'admin', user_role: 'admin', target: 'admin', type: 'review', title: 'New Client Review Awaiting Moderation',
      message: `${row.client_name || 'A client'} rated ${row.expert_name || 'an expert'} ${numRating}★.`, link: 'owner', is_read: false }).then(() => {}, () => {});
    res.json({ success: true, review: toApiReview(data) });
  } catch (err) {
    console.error('[reviews] submit failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save your review. Please try again.' });
  }
});

// ---- Admin moderation desk (PDF 9.5) ----
async function requireAdmin(req, res) {
  const caller = await requireCaller(req, res);
  if (!caller) return null;
  if (caller.role !== 'admin') { res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' }); return null; }
  return caller;
}
app.get('/api/admin/reviews', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    let q = supabase.from('reviews').select(REVIEW_COLS).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    if (req.query.status === 'pending' || req.query.status === 'approved') q = q.eq('status', req.query.status);
    if (req.query.before) q = q.lt('created_at', String(req.query.before));
    const [{ data, error }, pending] = await Promise.all([
      q,
      supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('status', 'pending')
    ]);
    if (error) throw error;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, reviews: (data || []).map(toApiReview), pendingCount: pending.count || 0, nextBefore: data && data.length === limit ? data[data.length - 1].created_at : null });
  } catch (err) {
    console.error('[reviews] admin list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load reviews.' });
  }
});
app.patch('/api/admin/reviews/:id', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const { visibleToExpert, featuredOnLanding } = req.body || {};
    const { data: cur } = await supabase.from('reviews').select(REVIEW_COLS).eq('id', req.params.id).maybeSingle();
    if (!cur) return res.status(404).json({ success: false, error: 'Review not found' });
    const patch = {};
    if (typeof visibleToExpert === 'boolean') {
      patch.visible_to_expert = visibleToExpert;
      patch.status = visibleToExpert ? 'approved' : 'pending';
      patch.approved_at = visibleToExpert ? new Date().toISOString() : null;
      patch.approved_by = visibleToExpert ? admin.email : null;
    }
    if (typeof featuredOnLanding === 'boolean') patch.featured_on_landing = featuredOnLanding;
    if (!Object.keys(patch).length) return res.status(400).json({ success: false, error: 'Nothing to update' });
    const { data, error } = await supabase.from('reviews').update(patch).eq('id', cur.id).select(REVIEW_COLS).single();
    if (error) throw error;
    if (typeof visibleToExpert === 'boolean' && visibleToExpert !== cur.visible_to_expert) {
      await recomputeExpertRating(cur.expert_id, cur.expert_email);
      if (visibleToExpert) {
        await supabase.from('notifications').insert({ user_id: cur.expert_email || cur.expert_id, user_role: 'expert', target: 'expert', type: 'review',
          title: 'Client Review Approved & Published!', message: `${cur.client_name || 'A client'}'s ${cur.rating}★ review is now on your profile.`, link: 'expert', is_read: false }).then(() => {}, () => {});
      }
    }
    res.json({ success: true, review: toApiReview(data) });
  } catch (err) {
    console.error('[reviews] moderation failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not update the review.' });
  }
});
app.delete('/api/admin/reviews/:id', async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const { data, error } = await supabase.from('reviews').delete().eq('id', req.params.id).select('expert_id, expert_email, visible_to_expert');
    if (error) throw error;
    if (!data || !data.length) return res.status(404).json({ success: false, error: 'Review not found' });
    if (data[0].visible_to_expert) await recomputeExpertRating(data[0].expert_id, data[0].expert_email);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not delete the review.' });
  }
});

// ============================================================
// PROJECT REVIEWS ENDPOINTS
// ============================================================

// Get Project Reviews
// ============================================================
// PROJECT REVIEWS — read routes (egress-safe)
// ------------------------------------------------------------
// - LIST (no ?id): summary columns only (no chat / activity_timeline / proposed_times),
//   plus a chat_count, paged with ?limit= (max 50) & ?offset=. Response has hasMore/nextOffset.
// - ONE (?id=…): the full row, only when a review is opened.
// - /activity: the latest N audit events, computed in the database.
// Rows include camelCase copies of each field (projectReviewId, clientName…) because the
// screens read camelCase names.
// ============================================================
// ============================================================
// PROJECT REVIEW AUTHORIZATION (PDF 8 endpoint table "Who" column; section 14 risk).
// One guard for every /api/project-reviews route: the caller comes from the signed session and
// the side (client / expert / admin) from the review row. Role / sender / responder fields in the
// body are overwritten with the verified side, so they can no longer be spoofed.
// ============================================================
const PR_ACTION_SIDE = {
  respond: 'expert', pay: 'client', 'submit-project': 'client', chat: 'either',
  'propose-time': 'either', 'respond-time': 'either', 'send-meet-link': 'expert',
  'complete-meeting': 'expert', 'complete-review': 'expert', archive: 'either'
};
// QA SEC-08: which review statuses each action may start from, and whether the client's payment
// must still be held (PaymentSuccessful, i.e. not refunded). Before, only "respond" checked its
// status, so request → decline (refund) → submit-project → complete-review released the expert's
// earning on a refunded review. Applies to admins too: money must never move on a refunded review.
const PR_ACTIVE = ['Accepted', 'ProjectSubmitted', 'MeetingRequested', 'MeetingScheduled'];
const PR_ACTION_STATES = {
  respond: { from: ['PendingExpertAcceptance'] },
  'submit-project': { from: PR_ACTIVE, paid: true },
  'propose-time': { from: PR_ACTIVE, paid: true },
  'respond-time': { from: PR_ACTIVE, paid: true },
  'send-meet-link': { from: PR_ACTIVE, paid: true },
  'complete-meeting': { from: PR_ACTIVE, paid: true },
  'complete-review': { from: PR_ACTIVE, paid: true }
};
function prActionRefusal(action, row) {
  const rule = PR_ACTION_STATES[action];
  if (!rule || !row) return null;
  if (!rule.from.includes(row.status)) {
    return `This step is not possible while the Project Review is "${row.status || 'unknown'}".`;
  }
  if (rule.paid && row.payment_status !== 'PaymentSuccessful') {
    return 'This Project Review has no held payment (it was refunded or never paid), so it cannot continue.';
  }
  return null;
}
async function prSideFor(caller, reviewId) {
  const { data: row } = await supabase.from('project_reviews').select('client_id, client_email, expert_id, expert_email, status, payment_status').eq('project_review_id', String(reviewId)).maybeSingle();
  if (!row) return { row: null, side: null };
  if (caller.role === 'admin') return { row, side: 'admin' };
  if (callerOwns(caller, row.expert_email, row.expert_id)) return { row, side: 'expert' };
  if (callerOwns(caller, row.client_email, row.client_id)) return { row, side: 'client' };
  return { row, side: null };
}
app.use('/api/project-reviews', async (req, res, next) => {
  try {
    const parts = req.path.split('/').filter(Boolean); // e.g. ['pr-123', 'chat']
    if (req.method === 'GET' && parts[0] === 'pricing') return next();           // public price list
    if (req.method === 'POST' && parts[0] === 'pricing') return next();          // route checks owner/admin
    if (parts[0] === 'platform-fee') return next();                              // alias route checks admin
    const caller = await requireCaller(req, res);
    if (!caller) return;
    req.prCaller = caller;
    if (req.method !== 'GET') {
      for (const field of ['requestNotes','expectedScope','description','content','questions','reviewFeedback']) {
        const value = req.body?.[field];
        if (value != null && JSON.stringify(value).length > 16000) return res.status(400).json({ error: 'Project review text is too long.' });
      }
      for (const field of ['repositoryUrl','demoUrl','attachmentUrl']) {
        const value = req.body?.[field];
        if (value && (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value) ||
            !['http:', 'https:'].includes(new URL(value).protocol))) {
          return res.status(400).json({ error: 'Use a valid web link.' });
        }
      }
    }
    if (parts[0] === 'activity') {
      return caller.role === 'admin' ? next() : res.status(403).json({ success: false, error: 'Admin only' });
    }
    if (req.method === 'POST' && parts[0] === 'request') {
      if (caller.role !== 'admin') {
        if (caller.role !== 'client') return res.status(403).json({ success: false, error: 'Only client accounts can request a Project Review.' });
        req.body = { ...(req.body || {}), clientEmail: caller.email, clientId: [...caller.ids][0] || caller.email };
      }
      return next();
    }
    if (req.method === 'GET' && parts.length === 0) {
      if (caller.role === 'admin') return next();
      if (req.query.id) {
        const { side } = await prSideFor(caller, req.query.id);
        return side ? next() : res.status(403).json({ success: false, error: 'Not your Project Review' });
      }
      // own reviews only, whatever filters were sent
      const ids = [...caller.ids];
      if (caller.role === 'expert') {
        req.query.expertEmail = caller.email; req.query.expertId = ids[0] || ''; delete req.query.clientId; delete req.query.clientEmail; req.query.role = 'expert';
      } else {
        req.query.clientEmail = caller.email; req.query.clientId = ids[0] || ''; delete req.query.expertId; delete req.query.expertEmail; req.query.role = 'client';
      }
      return next();
    }
    if (parts.length >= 1 && parts[0] !== 'request') {
      const action = parts[1] || '';
      const { row, side } = await prSideFor(caller, parts[0]);
      if (!row) return next(); // the route answers 404
      if (!side) return res.status(403).json({ success: false, error: 'Not your Project Review' });
      if (!action) {
        if (req.method === 'GET' || side === 'admin') return next();
        return res.status(403).json({ success: false, error: 'Admin only' });
      }
      const need = PR_ACTION_SIDE[action];
      if (need && side !== 'admin' && need !== 'either' && need !== side) {
        return res.status(403).json({ success: false, error: `Only the ${need} can do this.` });
      }
      if (req.method === 'POST') {
        const refusal = prActionRefusal(action, row);
        if (refusal) return res.status(409).json({ success: false, code: 'invalid_state', error: refusal });
      }
      const verifiedRole = side === 'admin' ? (req.body?.role || req.body?.senderRole || 'admin') : side;
      req.body = { ...(req.body || {}), role: verifiedRole, senderRole: verifiedRole, responderRole: verifiedRole, proposedBy: verifiedRole, senderId: caller.email };
      return next();
    }
    return next();
  } catch (err) {
    console.error('[project-reviews] auth failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not verify access.' });
  }
});

// ============================================================
// PDF endpoint names (section 12 endpoint table) that used to answer 404. Each one re-dispatches
// to the existing handler, which keeps its own checks (admin / owner / validation / audit log).
// ============================================================
const queryOf = (req) => { const i = req.originalUrl.indexOf('?'); return i >= 0 ? req.originalUrl.slice(i) : ''; };
const redispatch = (req, res, next, url, method) => { req.url = url + queryOf(req); if (method) req.method = method; app.handle(req, res, next); };
// GET|POST|PUT /api/project-reviews/platform-fee  ->  /api/platform-settings (POST/PUT admin only)
app.all('/api/project-reviews/platform-fee', (req, res, next) => {
  if (!['GET', 'POST', 'PUT'].includes(req.method)) return res.status(405).json({ success: false, error: 'Method not allowed' });
  redispatch(req, res, next, '/api/platform-settings', req.method === 'PUT' ? 'POST' : undefined);
});
// GET|POST|DELETE /api/documents  ->  /api/expert-documents (owner expert or admin)
app.get('/api/documents', (req, res, next) => redispatch(req, res, next, '/api/expert-documents'));
app.post('/api/documents', (req, res, next) => redispatch(req, res, next, '/api/expert-documents/upload'));
app.delete('/api/documents', (req, res, next) => {
  req.body = { ...(req.query || {}), ...(req.body || {}) };
  redispatch(req, res, next, '/api/expert-documents/delete', 'POST');
});

app.get('/api/project-reviews/activity', async (req, res) => {
  try {
    const limit = clampInt(req.query.limit, 100, 1, 200);
    const { data, error } = await supabase.rpc('get_project_review_activity', { p_limit: limit }, { get: true });
    if (error) {
      if (isMissingFunction(error)) return res.json({ success: true, events: [], note: 'Run supabase/egress-fix/05 to enable' });
      throw error;
    }
    res.json({ success: true, events: data || [] });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.get('/api/project-reviews', async (req, res) => {
  try {
    const { id, clientId, expertId, status, role } = req.query;
    const includeArchived = req.query.includeArchived === 'true';

    // One opened review → full row.
    if (id) {
      const { data, error } = await supabase
        .from('project_reviews')
        .select(COLUMNS.PROJECT_REVIEW_FULL)
        .eq('project_review_id', id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, error: 'Project Review not found' });
      return res.json({ success: true, projectReview: toClientReview(data) });
    }

    // Match the client / expert by id OR e-mail (same as the dev API), so a review is found even
    // when the stored id differs from the profile id. Only validated values enter the .or() string.
    const clientIdSafe = safeKey(clientId);
    const clientEmailSafe = safeEmail(req.query.clientEmail);
    const expertIdSafe = safeKey(expertId);
    const expertEmailSafe = safeEmail(req.query.expertEmail);

    // List → slim summary page.
    const limit = clampInt(req.query.limit, PROJECT_REVIEW_PAGE_SIZE, 1, PROJECT_REVIEW_PAGE_SIZE);
    const offset = clampInt(req.query.offset, 0, 0, 100000);
    const runList = async (columns) => {
      let query = supabase.from('project_reviews').select(columns);
      let usedOr = false;
      if (clientIdSafe && clientEmailSafe) {
        query = query.or(`client_id.eq.${clientIdSafe},client_email.eq.${clientEmailSafe}`);
        usedOr = true;
      } else if (clientId) query = query.eq('client_id', clientId);
      else if (clientEmailSafe) query = query.eq('client_email', clientEmailSafe);
      if (expertIdSafe && expertEmailSafe && !usedOr) {
        query = query.or(`expert_id.eq.${expertIdSafe},expert_email.eq.${expertEmailSafe}`);
      } else if (expertId) query = query.eq('expert_id', expertId);
      else if (expertEmailSafe) query = query.eq('expert_email', expertEmailSafe);
      if (status) query = query.eq('status', status);
      // PDF 8 (archive): an archived review disappears from that user's own history list.
      if (!includeArchived && role === 'client') query = query.eq('client_archived', false);
      if (!includeArchived && role === 'expert') query = query.eq('expert_archived', false);
      // Stable order (updated_at, then id) so pages never skip or repeat rows.
      // We ask for one extra row to know whether another page exists.
      return query
        .order('updated_at', { ascending: false })
        .order('project_review_id', { ascending: true })
        .range(offset, offset + limit);
    };
    let { data, error } = await runList(`${COLUMNS.PROJECT_REVIEW_SUMMARY}, chat_count`);
    if (error && /chat_count/i.test(error.message || '')) {
      // SQL 05 not installed yet → same list without the message count.
      ({ data, error } = await runList(COLUMNS.PROJECT_REVIEW_SUMMARY));
    }
    if (error) throw error;

    const rows = data || [];
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).map((r) => withCamelAliases({ ...r, chatCount: r.chat_count ?? 0 }));
    res.json({ success: true, projectReviews: page, hasMore, nextOffset: hasMore ? offset + limit : null });
  } catch (err) {
    console.error('[project-reviews] read failed:', err.message);
    sendServerError(res, err);
  }
});

// ============================================================
// PROJECT REVIEWS — write routes (Workflow B: PDF sections 8, 12 and E8)
// ------------------------------------------------------------
// Same behaviour as the dev API in vite.config.ts, stored in Supabase:
//  - one row per review in project_reviews; chat / proposed_times / meetings / submission /
//    activity_timeline are jsonb with camelCase entries (same shape as the live rows),
//  - money goes through the wallet (wallet_transactions via applyWalletTransaction), which is
//    idempotent per user + type + project review, so a retry never charges, refunds or pays twice:
//      request          → client DEBIT  (escrow = expert charge + platform fee)
//      respond decline  → client CREDIT (full refund)
//      complete-review  → expert CREDIT (expert charge), once
//  - requests are serialised per server instance (PDF: projectReviewLock).
// ============================================================
const PR_ACTIVE_STATUSES = ['PendingExpertAcceptance', 'Accepted', 'ProjectSubmitted', 'InReview', 'MeetingRequested', 'MeetingScheduled'];
const PR_GOOGLE_MEET_URL = /^https:\/\/meet\.google\.com\/[a-z0-9][a-z0-9_-]*(\?.*)?$/i;
const PR_DEFAULT_FEE = { feeType: 'fixed', feeValue: 200, currency: 'INR' };

let projectReviewQueue = Promise.resolve();
function withProjectReviewLock(handler) {
  return (req, res) => {
    const run = projectReviewQueue.then(() => handler(req, res));
    projectReviewQueue = run.catch(() => {});
    return run;
  };
}

const prNow = () => new Date().toISOString();
const prUid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
const prMoney = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

async function getPlatformFeeConfig() {
  const { data } = await supabase.from('platform_settings').select('value').eq('key', 'platform_charge').maybeSingle();
  return data?.value || PR_DEFAULT_FEE;
}

function computePlatformFee(expertCharge, feeConfig) {
  if ((feeConfig?.feeType || 'fixed') === 'fixed') {
    return Math.max(0, Math.round(Number(feeConfig?.feeValue ?? 200) || 0));
  }
  const pct = Number(feeConfig?.feeValue) || 15;
  return Math.round(expertCharge * (pct / 100));
}

/** Expert charge: projectRate (0–2,000); without one, 3 × hourly rate (capped); default 1,500. */
function projectChargeFor(expert) {
  const pr = expert?.project_rate ?? expert?.projectRate;
  if (pr !== null && pr !== undefined && String(pr).trim() !== '' && Number.isFinite(Number(pr))) {
    return Math.min(2000, Math.max(0, Math.round(Number(pr))));
  }
  const rate = Number(expert?.rate);
  if (Number.isFinite(rate) && rate > 0) return Math.min(2000, Math.max(0, Math.round(rate * 3)));
  return 1500;
}

async function findExpertForReview(expertId, expertEmail) {
  const cols = 'id, name, email, field, rate, base_rate, project_rate, updated_at';
  const id = String(expertId || '').trim();
  if (id) {
    const { data } = await supabase.from('experts').select(cols).eq('id', id).maybeSingle();
    if (data) return data;
  }
  const email = safeEmail(expertEmail) || safeEmail(expertId);
  if (email) {
    const { data } = await supabase.from('experts').select(cols).eq('email', email).limit(1);
    if (Array.isArray(data) && data[0]) return data[0];
  }
  return null;
}

/** Same balance the client portal shows (GET /api/wallet): the ledger only (no db.json KV value). */
const resolveWalletBalance = (email, userId) => getWalletBalance(email, userId);


/** API shape: snake_case columns + camelCase copies (+ the dev field names expertCharge / platformCharge). */
function toClientReview(row) {
  if (!row) return row;
  const r = withCamelAliases(row);
  return {
    ...r,
    expertCharge: r.expertCharge ?? r.expertEarning,
    platformCharge: r.platformCharge ?? r.platformFee
  };
}

async function loadProjectReviewRow(id) {
  const { data, error } = await supabase
    .from('project_reviews')
    .select(COLUMNS.PROJECT_REVIEW_FULL)
    .eq('project_review_id', String(id || ''))
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function saveProjectReview(id, patch) {
  const { data, error } = await supabase
    .from('project_reviews')
    .update({ ...patch, updated_at: prNow() })
    .eq('project_review_id', id)
    .select(COLUMNS.PROJECT_REVIEW_FULL)
    .single();
  if (error) throw error;
  return toClientReview(data);
}

const prList = (value) => (Array.isArray(value) ? [...value] : []);

/** Loads the review named in :id, or answers 404 and returns null. */
async function loadReviewOr404(req, res) {
  const row = await loadProjectReviewRow(req.params.id);
  if (!row) {
    res.status(404).json({ success: false, error: 'Project Review not found' });
    return null;
  }
  return row;
}

// GET /api/project-reviews/pricing — live expert charge + platform fee = client price (PDF 6.5 / 23).
app.get('/api/project-reviews/pricing', async (req, res) => {
  try {
    const { expertId, all, role } = req.query;
    const feeConfig = await getPlatformFeeConfig();
    res.setHeader('Cache-Control', 'no-store');

    if (expertId) {
      const exp = await findExpertForReview(expertId, null);
      if (!exp) return res.status(404).json({ success: false, error: 'Expert not found' });
      const projectRate = projectChargeFor(exp);
      const platformFee = computePlatformFee(projectRate, feeConfig);
      return res.json({
        success: true,
        expertId: exp.id,
        expertName: exp.name,
        projectRate,
        platformFee,
        platformCharge: platformFee,
        platformFeeConfig: feeConfig,
        platformChargeConfig: feeConfig,
        clientPrice: projectRate + platformFee,
        minPrice: 0,
        maxPrice: 2000
      });
    }

    if (all === 'true' || role === 'admin') {
      const { data, error } = await supabase
        .from('experts')
        .select('id, name, field, rate, base_rate, project_rate, updated_at')
        .order('name', { ascending: true })
        .limit(500);
      if (error) throw error;
      const experts = (data || []).map((e) => {
        const projectRate = projectChargeFor(e);
        const platformFee = computePlatformFee(projectRate, feeConfig);
        return {
          id: e.id,
          name: e.name,
          field: e.field,
          rate: e.rate,
          baseRate: e.base_rate,
          projectRate,
          platformFee,
          platformCharge: platformFee,
          clientPrice: projectRate + platformFee,
          updatedAt: e.updated_at
        };
      });
      return res.json({ success: true, experts, platformFeeConfig: feeConfig, platformCharge: feeConfig, minPrice: 0, maxPrice: 2000 });
    }

    res.status(400).json({ success: false, error: 'expertId or all=true query parameter is required' });
  } catch (err) {
    sendServerError(res, err);
  }
});

// POST /api/project-reviews/pricing — expert (or admin) sets the project price, 0–2,000 (PDF 7.5).
app.post('/api/project-reviews/pricing', async (req, res) => {
  try {
    const { expertId, projectRate, price, role } = req.body || {};
    const target = projectRate !== undefined ? projectRate : price;
    // Only a signed admin, or the expert who owns this expert id, may change the price.
    void role;
    const priceCaller = await getSessionCaller(req);
    const mayEditPrice = Boolean(priceCaller && (priceCaller.role === 'admin' || (expertId && priceCaller.ids?.has(String(expertId)))));
    if (!mayEditPrice) {
      return res.status(403).json({ success: false, error: 'Unauthorized: only the expert or an admin can change this price' });
    }
    if (typeof target !== 'number' || !Number.isFinite(target)) {
      return res.status(400).json({ success: false, error: 'Project Review price must be a valid number' });
    }
    if (target < 0 || target > 2000) {
      return res.status(400).json({ success: false, error: 'Project Review price must be between ₹0 and ₹2,000.' });
    }
    if (!expertId) return res.status(400).json({ success: false, error: 'expertId is required' });

    const { data: oldRow } = await supabase.from('experts').select('project_rate').eq('id', String(expertId)).maybeSingle();
    const { data, error } = await supabase
      .from('experts')
      .update({ project_rate: Math.round(target), updated_at: prNow() })
      .eq('id', String(expertId))
      .select('id, project_rate');
    if (error) throw error;
    if (!data || data.length === 0) return res.status(404).json({ success: false, error: 'Expert not found' });
    await logPricingChange({ change_type: 'project_price', expert_id: String(expertId), actor_email: priceCaller.email, actor_role: priceCaller.role,
      old_value: { projectRate: oldRow ? Number(oldRow.project_rate) : null }, new_value: { projectRate: Math.round(target) } });
    res.json({ success: true, expertId: data[0].id, projectRate: Number(data[0].project_rate) });
  } catch (err) {
    sendServerError(res, err);
  }
});

// 1. POST /api/project-reviews/request — client requests and pays into escrow.
app.post('/api/project-reviews/request', withProjectReviewLock(async (req, res) => {
  try {
    const p = req.body || {};
    const clientId = String(p.clientId || '').trim();
    const clientEmail = String(p.clientEmail || '').toLowerCase().trim();
    const expertIdIn = String(p.expertId || '').trim();
    if (!clientId || !clientEmail || !expertIdIn) {
      return res.status(400).json({ success: false, error: 'clientId, clientEmail, and expertId are required' });
    }
    if (!safeEmail(clientEmail)) {
      return res.status(400).json({ success: false, error: 'A valid clientEmail is required' });
    }

    const expert = await findExpertForReview(expertIdIn, p.expertEmail);
    const expertId = expert?.id || expertIdIn;
    const expertName = expert?.name || p.expertName || 'Expert';
    const expertEmail = String(expert?.email || p.expertEmail || '').toLowerCase().trim();

    // Duplicate prevention: one active review per client + expert (HTTP 409).
    const safeClientId = safeKey(clientId);
    let dupQuery = supabase
      .from('project_reviews')
      .select(COLUMNS.PROJECT_REVIEW_SUMMARY)
      .eq('expert_id', expertId)
      .in('status', PR_ACTIVE_STATUSES)
      .limit(1);
    dupQuery = safeClientId
      ? dupQuery.or(`client_email.eq.${clientEmail},client_id.eq.${safeClientId}`)
      : dupQuery.eq('client_email', clientEmail);
    const { data: dup, error: dupErr } = await dupQuery;
    if (dupErr) throw dupErr;
    if (Array.isArray(dup) && dup.length > 0) {
      return res.status(409).json({
        success: false,
        error: 'An active or pending Project Review already exists with this expert',
        projectReview: toClientReview(dup[0])
      });
    }

    // Authoritative price.
    const feeConfig = await getPlatformFeeConfig();
    const expertCharge = projectChargeFor(expert);
    const platformFee = computePlatformFee(expertCharge, feeConfig);
    const price = expertCharge + platformFee;

    // Wallet must cover the total (PDF E8 validation).
    const balance = await resolveWalletBalance(clientEmail, clientId);
    if (balance < price) {
      return res.status(400).json({
        success: false,
        error: `Insufficient wallet balance (${prMoney(balance)}). Required: ${prMoney(price)}. Please top up your wallet.`,
        clientWalletBalance: balance
      });
    }

    const nowIso = prNow();
    const projectReviewId = `pr-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const clientWalletTxId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const clientName = p.clientName || 'Client';

    const row = {
      project_review_id: projectReviewId,
      client_id: clientId,
      client_name: clientName,
      client_email: clientEmail,
      expert_id: expertId,
      expert_name: expertName,
      expert_email: expertEmail,
      package_id: 'project_review',
      package_name: 'Dedicated Project Review',
      price,
      expert_earning: expertCharge,
      platform_fee: platformFee,
      platform_charge_type: feeConfig.feeType || 'fixed',
      status: 'PendingExpertAcceptance',
      payment_status: 'PaymentSuccessful',
      expert_earning_status: 'EarningPending',
      request_notes: p.requestNotes || '',
      expected_scope: p.expectedScope || 'Comprehensive Project Audit & 2 Strategic Calls',
      review_type: p.reviewType || 'Technical & Architecture Review',
      submission: null,
      chat: [{
        id: `msg-${Date.now()}-sys`,
        projectReviewId,
        senderId: 'system',
        senderRole: 'system',
        senderName: 'System',
        content: `Project Review request initiated for ${prMoney(price)}. Escrow payment of ${prMoney(price)} confirmed from Client Wallet (Tx: ${clientWalletTxId}). Awaiting Expert decision.`,
        timestamp: nowIso,
        read: true
      }],
      proposed_times: [],
      meetings: [],
      completed_meeting_count: 0,
      client_wallet_tx_id: clientWalletTxId,
      client_archived: false,
      expert_archived: false,
      activity_timeline: [
        {
          activityId: `act-${Date.now()}`,
          projectReviewId,
          userId: clientId,
          userName: clientName,
          role: 'client',
          eventType: 'request_created',
          description: `Client requested Project Review with ${expertName} (${prMoney(price)})`,
          newStatus: 'PendingExpertAcceptance',
          timestamp: nowIso
        },
        {
          activityId: `act-${Date.now()}-pay`,
          projectReviewId,
          userId: clientId,
          userName: clientName,
          role: 'client',
          eventType: 'payment_confirmed',
          description: `Payment of ${prMoney(price)} deducted from Client Wallet and held in escrow (Tx: ${clientWalletTxId}).`,
          newStatus: 'PaymentSuccessful',
          timestamp: nowIso
        }
      ],
      created_at: nowIso,
      updated_at: nowIso
    };

    const { data: inserted, error: insErr } = await supabase
      .from('project_reviews')
      .insert(row)
      .select(COLUMNS.PROJECT_REVIEW_FULL)
      .single();
    if (insErr) throw insErr;

    // Escrow debit. If it fails, the request is removed again so no unpaid review remains.
    let wallet;
    try {
      wallet = await applyWalletTransaction({
        id: clientWalletTxId,
        user_id: clientId,
        user_email: clientEmail,
        user_role: 'client',
        amount: price,
        type: 'DEBIT',
        status: 'SUCCESS',
        description: `Project Review escrow: ${expertName}`,
        related_booking_id: null,
        related_project_review_id: projectReviewId
      });
    } catch (walletErr) {
      await supabase.from('project_reviews').delete().eq('project_review_id', projectReviewId);
      throw walletErr;
    }

    res.json({ success: true, projectReview: toClientReview(inserted), clientWalletBalance: wallet.balance });
  } catch (err) {
    console.error('[project-reviews] request failed:', err.message);
    sendServerError(res, err);
  }
}));

// 2. POST /api/project-reviews/:id/respond {action} — expert accepts, or declines with a full refund.
app.post('/api/project-reviews/:id/respond', withProjectReviewLock(async (req, res) => {
  try {
    const { action, reason, responderId, responderRole } = req.body || {};
    if (action !== 'accept' && action !== 'decline') {
      return res.status(400).json({ success: false, error: 'action must be "accept" or "decline"' });
    }
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    if (row.status !== 'PendingExpertAcceptance') {
      return res.status(409).json({
        success: false,
        error: `This Project Review was already answered (status: ${row.status}).`,
        projectReview: toClientReview(row)
      });
    }

    const nowIso = prNow();
    const chat = prList(row.chat);
    const timeline = prList(row.activity_timeline);
    const patch = {};
    let clientWalletBalance;

    if (action === 'decline') {
      patch.status = 'Declined';
      let refundAmount = 0;
      if (row.payment_status === 'PaymentSuccessful') {
        refundAmount = Number(row.price) || 0;
        const refundTxId = prUid('ref');
        if (refundAmount > 0) {
          const refund = await applyWalletTransaction({
            id: refundTxId,
            user_id: row.client_id,
            user_email: row.client_email,
            user_role: 'client',
            amount: refundAmount,
            type: 'CREDIT',
            status: 'SUCCESS',
            description: `Project Review refund (declined by ${row.expert_name || 'expert'})`,
            related_booking_id: null,
            related_project_review_id: row.project_review_id
          });
          clientWalletBalance = refund.balance;
        }
        patch.payment_status = 'Refunded';
        timeline.push({
          activityId: `act-${Date.now()}-ref`,
          projectReviewId: row.project_review_id,
          userId: 'system',
          userName: 'Financial Escrow',
          role: 'system',
          eventType: 'refund_processed',
          description: `Escrow refund of ${prMoney(refundAmount)} credited back to Client Wallet (Tx: ${refundTxId}) following expert decline.`,
          previousStatus: 'PaymentSuccessful',
          newStatus: 'Refunded',
          refundTxId,
          timestamp: nowIso
        });
      }
      timeline.push({
        activityId: `act-${Date.now()}`,
        projectReviewId: row.project_review_id,
        userId: responderId || row.expert_id,
        userName: row.expert_name,
        role: responderRole || 'expert',
        eventType: 'request_declined',
        description: `Expert declined the Project Review request${reason ? ': ' + reason : ''}.`,
        previousStatus: 'PendingExpertAcceptance',
        newStatus: 'Declined',
        timestamp: nowIso
      });
      chat.push({
        id: `msg-${Date.now()}-declined`,
        projectReviewId: row.project_review_id,
        senderId: 'system',
        senderRole: 'system',
        senderName: 'System',
        content: `Expert declined this Project Review request${reason ? ' (' + reason + ')' : ''}.${refundAmount > 0 ? ` Full escrow refund of ${prMoney(refundAmount)} has been returned to your wallet.` : ''}`,
        timestamp: nowIso,
        read: true
      });
    } else {
      patch.status = 'Accepted';
      timeline.push({
        activityId: `act-${Date.now()}`,
        projectReviewId: row.project_review_id,
        userId: responderId || row.expert_id,
        userName: row.expert_name,
        role: responderRole || 'expert',
        eventType: 'request_accepted',
        description: 'Expert accepted the Project Review request. Dedicated Workspace activated.',
        previousStatus: 'PendingExpertAcceptance',
        newStatus: 'Accepted',
        timestamp: nowIso
      });
      chat.push({
        id: `msg-${Date.now()}-accepted`,
        projectReviewId: row.project_review_id,
        senderId: 'system',
        senderRole: 'system',
        senderName: 'System',
        content: 'Project Review accepted! The dedicated workspace, document submission, and private chat are now live.',
        timestamp: nowIso,
        read: true
      });
    }

    patch.chat = chat;
    patch.activity_timeline = timeline;
    const projectReview = await saveProjectReview(row.project_review_id, patch);
    res.json({ success: true, projectReview, ...(clientWalletBalance !== undefined ? { clientWalletBalance } : {}) });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 3. POST /api/project-reviews/:id/pay — idempotent payment confirmation.
app.post('/api/project-reviews/:id/pay', withProjectReviewLock(async (req, res) => {
  try {
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    if (row.payment_status === 'PaymentSuccessful') {
      return res.json({ success: true, message: 'Already paid', projectReview: toClientReview(row) });
    }
    if (row.status === 'Declined') {
      return res.status(409).json({ success: false, error: 'A declined Project Review cannot be paid. Please create a new request.' });
    }

    const price = Number(row.price) || 0;
    const method = (req.body || {}).paymentMethod;
    let txId = String((req.body || {}).transactionId || prUid('tx')).slice(0, 100);
    let clientWalletBalance;
    // Part C-2: only two ways to pay. "wallet" debits the ledger below. "razorpay" must carry a payment
    // the server verifies (signature, captured, INR, amount ≥ price, order made for the client's account).
    // Anything else is refused: a request body can no longer mark a review as paid.
    if (method !== 'wallet') {
      if (method !== 'razorpay') {
        return res.status(402).json({ success: false, code: 'payment_required', error: 'Pay from your wallet or by online payment. The review was not marked as paid.' });
      }
      const check = await verifyRazorpayPayment(req.body || {}, row.client_email, price, `project_review:${row.project_review_id}`);
      if (!check.ok) return res.status(check.status).json({ success: false, code: check.code, error: check.error });
      txId = `tx-rzp-${check.paymentId.slice(0, 60)}`;
    }
    if (method === 'wallet') {
      const balance = await resolveWalletBalance(row.client_email, row.client_id);
      if (balance < price) {
        return res.status(400).json({ success: false, error: `Insufficient wallet balance (${prMoney(balance)}). Required: ${prMoney(price)}` });
      }
      const debit = await applyWalletTransaction({
        id: txId,
        user_id: row.client_id,
        user_email: row.client_email,
        user_role: 'client',
        amount: price,
        type: 'DEBIT',
        status: 'SUCCESS',
        description: `Project Review payment: ${row.expert_name || 'expert'}`,
        related_booking_id: null,
        related_project_review_id: row.project_review_id
      });
      clientWalletBalance = debit.balance;
    }

    const timeline = prList(row.activity_timeline);
    timeline.push({
      activityId: `act-${Date.now()}-paid`,
      projectReviewId: row.project_review_id,
      userId: row.client_id,
      userName: row.client_name,
      role: 'client',
      eventType: 'payment_confirmed',
      description: `Payment of ${prMoney(price)} confirmed via ${method || 'Wallet'}.`,
      previousStatus: 'PaymentPending',
      newStatus: 'PaymentSuccessful',
      timestamp: prNow()
    });
    const projectReview = await saveProjectReview(row.project_review_id, {
      payment_status: 'PaymentSuccessful',
      client_wallet_tx_id: txId,
      activity_timeline: timeline
    });
    res.json({ success: true, projectReview, ...(clientWalletBalance !== undefined ? { clientWalletBalance } : {}) });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 4. POST /api/project-reviews/:id/submit-project — client submits project material (versioned).
app.post('/api/project-reviews/:id/submit-project', withProjectReviewLock(async (req, res) => {
  try {
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const { description, questions, repositoryUrl, demoUrl, files } = req.body || {};
    const nowIso = prNow();
    const version = (Number(row.submission?.version) || 0) + 1;
    const submission = {
      submissionId: `sub-${Date.now()}`,
      files: Array.isArray(files) ? files : (row.submission?.files || []),
      repositoryUrl: repositoryUrl || '',
      demoUrl: demoUrl || '',
      description: description || '',
      questions: questions || '',
      submittedAt: nowIso,
      version
    };
    const timeline = prList(row.activity_timeline);
    timeline.push({
      activityId: `act-${Date.now()}`,
      projectReviewId: row.project_review_id,
      userId: row.client_id,
      userName: row.client_name,
      role: 'client',
      eventType: 'submission_received',
      description: `Client submitted project materials (v${version}): ${String(description || '').slice(0, 60) || 'Project uploaded'}`,
      previousStatus: row.status,
      newStatus: 'ProjectSubmitted',
      timestamp: nowIso
    });
    const chat = prList(row.chat);
    chat.push({
      id: `msg-${Date.now()}-submission`,
      projectReviewId: row.project_review_id,
      senderId: row.client_id,
      senderRole: 'client',
      senderName: row.client_name,
      content: `📁 New Project Submission (v${version}) uploaded for review.${repositoryUrl ? ' Repository: ' + repositoryUrl : ''}`,
      timestamp: nowIso,
      read: false
    });
    const projectReview = await saveProjectReview(row.project_review_id, {
      submission,
      status: 'ProjectSubmitted',
      activity_timeline: timeline,
      chat
    });
    res.json({ success: true, projectReview });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 5. POST /api/project-reviews/:id/chat — message from client, expert or admin.
app.post('/api/project-reviews/:id/chat', withProjectReviewLock(async (req, res) => {
  try {
    const { senderId, senderRole, senderName, content, attachmentUrl, attachmentName } = req.body || {};
    if (!content && !attachmentUrl) {
      return res.status(400).json({ success: false, error: 'Message content or attachment is required' });
    }
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const message = {
      id: prUid('msg'),
      projectReviewId: row.project_review_id,
      senderId: senderId || 'user',
      senderRole: senderRole || 'client',
      senderName: senderName || 'User',
      content: content || '',
      ...(attachmentUrl ? { attachmentUrl } : {}),
      ...(attachmentName ? { attachmentName } : {}),
      timestamp: prNow(),
      read: false
    };
    const chat = prList(row.chat);
    chat.push(message);
    const projectReview = await saveProjectReview(row.project_review_id, { chat });
    res.json({ success: true, message, projectReview });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 6. POST /api/project-reviews/:id/propose-time — either side proposes a meeting time.
app.post('/api/project-reviews/:id/propose-time', withProjectReviewLock(async (req, res) => {
  try {
    const { proposedBy, date, startTime, endTime, durationMinutes, reason } = req.body || {};
    if (!date || !startTime || !endTime) {
      return res.status(400).json({ success: false, error: 'date, startTime, and endTime are required' });
    }
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const nowIso = prNow();
    const byExpert = proposedBy === 'expert';
    const proposedTimes = prList(row.proposed_times);
    proposedTimes.push({
      id: prUid('prop'),
      proposedBy: proposedBy || 'client',
      date,
      startTime,
      endTime,
      durationMinutes: durationMinutes || 60,
      reason: reason || '',
      status: 'pending',
      createdAt: nowIso
    });
    const patch = { proposed_times: proposedTimes };
    if (row.status === 'ProjectSubmitted' || row.status === 'Accepted') patch.status = 'MeetingRequested';

    const timeline = prList(row.activity_timeline);
    timeline.push({
      activityId: `act-${Date.now()}`,
      projectReviewId: row.project_review_id,
      userId: byExpert ? row.expert_id : row.client_id,
      userName: byExpert ? row.expert_name : row.client_name,
      role: proposedBy || 'client',
      eventType: 'meeting_proposed',
      description: `${byExpert ? 'Expert' : 'Client'} proposed meeting on ${date} (${startTime} - ${endTime})`,
      timestamp: nowIso
    });
    const chat = prList(row.chat);
    chat.push({
      id: `msg-${Date.now()}-prop`,
      projectReviewId: row.project_review_id,
      senderId: byExpert ? row.expert_id : row.client_id,
      senderRole: proposedBy || 'client',
      senderName: byExpert ? row.expert_name : row.client_name,
      content: `📅 Meeting Proposed: ${date} at ${startTime} - ${endTime}${reason ? ' (' + reason + ')' : ''}. Awaiting confirmation.`,
      timestamp: nowIso,
      read: false
    });
    patch.activity_timeline = timeline;
    patch.chat = chat;
    const projectReview = await saveProjectReview(row.project_review_id, patch);
    res.json({ success: true, projectReview });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 7. POST /api/project-reviews/:id/respond-time — the other side accepts (creates a meeting,
//    refused once 2 meetings are completed) or declines a proposal.
app.post('/api/project-reviews/:id/respond-time', withProjectReviewLock(async (req, res) => {
  try {
    const { proposedTimeId, action, responderRole } = req.body || {};
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const proposedTimes = prList(row.proposed_times).map((p) => ({ ...p }));
    const prop = proposedTimes.find((p) => p.id === proposedTimeId);
    if (!prop) return res.status(404).json({ success: false, error: 'Proposed time slot not found' });

    const nowIso = prNow();
    const byExpert = responderRole === 'expert';
    const timeline = prList(row.activity_timeline);
    const chat = prList(row.chat);
    const patch = {};

    if (action === 'accept') {
      if ((Number(row.completed_meeting_count) || 0) >= 2) {
        return res.status(400).json({ success: false, error: 'Maximum 2 completed meetings limit already reached for this Project Review' });
      }
      prop.status = 'accepted';
      const meetings = prList(row.meetings);
      const meetingNumber = meetings.filter((m) => m.meetingStatus !== 'Cancelled').length + 1;
      meetings.push({
        meetingId: prUid('prm'),
        projectReviewId: row.project_review_id,
        meetingNumber,
        clientId: row.client_id,
        clientName: row.client_name,
        expertId: row.expert_id,
        expertName: row.expert_name,
        date: prop.date,
        startTime: prop.startTime,
        endTime: prop.endTime,
        googleMeetLink: '',
        meetingStatus: 'Scheduled',
        createdAt: nowIso
      });
      patch.meetings = meetings;
      patch.status = 'MeetingScheduled';
      timeline.push({
        activityId: `act-${Date.now()}`,
        projectReviewId: row.project_review_id,
        userId: byExpert ? row.expert_id : row.client_id,
        userName: byExpert ? row.expert_name : row.client_name,
        role: responderRole || 'expert',
        eventType: 'meeting_scheduled',
        description: `Meeting #${meetingNumber} scheduled for ${prop.date} (${prop.startTime} - ${prop.endTime})`,
        previousStatus: row.status,
        newStatus: 'MeetingScheduled',
        timestamp: nowIso
      });
      chat.push({
        id: `msg-${Date.now()}-sched`,
        projectReviewId: row.project_review_id,
        senderId: 'system',
        senderRole: 'system',
        senderName: 'System',
        content: `✅ Meeting #${meetingNumber} confirmed for ${prop.date} at ${prop.startTime} - ${prop.endTime}. Awaiting Google Meet link generation.`,
        timestamp: nowIso,
        read: true
      });
    } else if (action === 'decline') {
      prop.status = 'declined';
      timeline.push({
        activityId: `act-${Date.now()}`,
        projectReviewId: row.project_review_id,
        userId: byExpert ? row.expert_id : row.client_id,
        userName: byExpert ? row.expert_name : row.client_name,
        role: responderRole || 'expert',
        eventType: 'meeting_proposal_declined',
        description: `Proposed time for ${prop.date} was declined`,
        timestamp: nowIso
      });
    } else {
      return res.status(400).json({ success: false, error: 'action must be "accept" or "decline"' });
    }

    patch.proposed_times = proposedTimes;
    patch.activity_timeline = timeline;
    patch.chat = chat;
    const projectReview = await saveProjectReview(row.project_review_id, patch);
    res.json({ success: true, projectReview });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 8. POST /api/project-reviews/:id/send-meet-link — expert attaches a valid Google Meet URL.
app.post('/api/project-reviews/:id/send-meet-link', withProjectReviewLock(async (req, res) => {
  try {
    const { meetingId } = req.body || {};
    const rawLink = String((req.body || {}).googleMeetLink || (req.body || {}).link || '').trim();
    if (!rawLink) return res.status(400).json({ success: false, error: 'A valid Google Meet link is required' });
    const link = /^https?:\/\//i.test(rawLink) ? rawLink.replace(/^http:\/\//i, 'https://') : `https://${rawLink}`;
    if (!PR_GOOGLE_MEET_URL.test(link)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid Google Meet URL (https://meet.google.com/xxx-yyyy-zzz)' });
    }
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const meetings = prList(row.meetings).map((m) => ({ ...m }));
    const meeting = meetings.find((m) => m.meetingId === meetingId);
    if (!meeting) return res.status(404).json({ success: false, error: 'Meeting not found' });

    const nowIso = prNow();
    meeting.googleMeetLink = link;
    meeting.meetingStatus = 'Upcoming';
    const timeline = prList(row.activity_timeline);
    timeline.push({
      activityId: `act-${Date.now()}`,
      projectReviewId: row.project_review_id,
      userId: row.expert_id,
      userName: row.expert_name,
      role: 'expert',
      eventType: 'meet_link_sent',
      description: `Google Meet link added for Meeting #${meeting.meetingNumber}: ${link}`,
      timestamp: nowIso
    });
    const chat = prList(row.chat);
    chat.push({
      id: `msg-${Date.now()}-meet`,
      projectReviewId: row.project_review_id,
      senderId: row.expert_id,
      senderRole: 'expert',
      senderName: row.expert_name,
      content: `📹 Google Meet link ready for Meeting #${meeting.meetingNumber}: ${link}\nJoin on ${meeting.date} at ${meeting.startTime}.`,
      timestamp: nowIso,
      read: false
    });
    const projectReview = await saveProjectReview(row.project_review_id, { meetings, activity_timeline: timeline, chat });
    res.json({ success: true, projectReview, meeting });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 9. POST /api/project-reviews/:id/complete-meeting — completedMeetingCount = min(2, completed).
app.post('/api/project-reviews/:id/complete-meeting', withProjectReviewLock(async (req, res) => {
  try {
    const { meetingId } = req.body || {};
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const meetings = prList(row.meetings).map((m) => ({ ...m }));
    const meeting = meetings.find((m) => m.meetingId === meetingId);
    if (!meeting) return res.status(404).json({ success: false, error: 'Meeting not found' });

    if (meeting.meetingStatus === 'Completed') {
      return res.json({ success: true, projectReview: toClientReview(row), meeting });
    }
    const nowIso = prNow();
    meeting.meetingStatus = 'Completed';
    meeting.completedAt = nowIso;
    const completedMeetingCount = Math.min(2, meetings.filter((m) => m.meetingStatus === 'Completed').length);
    const timeline = prList(row.activity_timeline);
    timeline.push({
      activityId: `act-${Date.now()}`,
      projectReviewId: row.project_review_id,
      userId: row.expert_id,
      userName: row.expert_name,
      role: 'expert',
      eventType: 'meeting_completed',
      description: `Meeting #${meeting.meetingNumber} completed. Meetings used: ${completedMeetingCount} / 2`,
      timestamp: nowIso
    });
    const chat = prList(row.chat);
    chat.push({
      id: `msg-${Date.now()}-completed`,
      projectReviewId: row.project_review_id,
      senderId: 'system',
      senderRole: 'system',
      senderName: 'System',
      content: `🏁 Meeting #${meeting.meetingNumber} marked Completed. Total Completed Meetings: ${completedMeetingCount} of 2.`,
      timestamp: nowIso,
      read: true
    });
    const projectReview = await saveProjectReview(row.project_review_id, {
      meetings,
      completed_meeting_count: completedMeetingCount,
      activity_timeline: timeline,
      chat
    });
    res.json({ success: true, projectReview, meeting });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 10. POST /api/project-reviews/:id/complete-review — findings stored, status Completed, expert
//     earning released to the expert wallet exactly once.
app.post('/api/project-reviews/:id/complete-review', withProjectReviewLock(async (req, res) => {
  try {
    const { summary, recommendations, strengths, issues } = req.body || {};
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    if (row.status === 'Declined') {
      return res.status(409).json({ success: false, error: 'A declined Project Review cannot be completed.' });
    }

    const nowIso = prNow();
    const previousStatus = row.status;
    const timeline = prList(row.activity_timeline);
    const patch = {
      status: 'Completed',
      review_feedback: {
        summary: summary || 'Comprehensive Project Review successfully finalized.',
        recommendations: Array.isArray(recommendations) ? recommendations : (recommendations ? [recommendations] : []),
        strengths: strengths || '',
        issues: issues || '',
        completedAt: nowIso
      }
    };

    if (row.expert_earning_status !== 'EarningReleased') {
      const earning = Number(row.expert_earning) || 0;
      const payoutTxId = `payout-${Date.now()}`;
      if (earning > 0) {
        await applyWalletTransaction({
          id: payoutTxId,
          user_id: row.expert_id,
          user_email: row.expert_email || '',
          user_role: 'expert',
          amount: earning,
          type: 'CREDIT',
          status: 'SUCCESS',
          description: `Project Review earning released (${row.project_review_id})`,
          related_booking_id: null,
          related_project_review_id: row.project_review_id
        });
      }
      patch.expert_earning_status = 'EarningReleased';
      patch.expert_wallet_tx_id = payoutTxId;
      timeline.push({
        activityId: `act-${Date.now()}-payout`,
        projectReviewId: row.project_review_id,
        userId: row.expert_id,
        userName: row.expert_name,
        role: 'system',
        eventType: 'earning_released',
        description: `Project Review Completed. Expert Earning of ${prMoney(earning)} released to Expert Wallet.`,
        previousStatus: 'EarningPending',
        newStatus: 'EarningReleased',
        timestamp: nowIso
      });
    }

    timeline.push({
      activityId: `act-${Date.now()}`,
      projectReviewId: row.project_review_id,
      userId: row.expert_id,
      userName: row.expert_name,
      role: 'expert',
      eventType: 'review_completed',
      description: 'Expert submitted final review findings and marked Project Review completed.',
      previousStatus,
      newStatus: 'Completed',
      timestamp: nowIso
    });
    const chat = prList(row.chat);
    chat.push({
      id: `msg-${Date.now()}-final`,
      projectReviewId: row.project_review_id,
      senderId: 'system',
      senderRole: 'system',
      senderName: 'System',
      content: '🏆 Project Review Completed! Final review audit report and recommendations have been published.',
      timestamp: nowIso,
      read: true
    });
    patch.activity_timeline = timeline;
    patch.chat = chat;
    const projectReview = await saveProjectReview(row.project_review_id, patch);
    res.json({ success: true, projectReview });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// 11. POST /api/project-reviews/:id/archive — soft delete from the client's or expert's history.
app.post('/api/project-reviews/:id/archive', withProjectReviewLock(async (req, res) => {
  try {
    const { role } = req.body || {};
    const row = await loadReviewOr404(req, res);
    if (!row) return;
    const patch = {};
    if (role === 'client') patch.client_archived = true;
    else if (role === 'expert') patch.expert_archived = true;
    const timeline = prList(row.activity_timeline);
    timeline.push({
      activityId: `act-${Date.now()}`,
      projectReviewId: row.project_review_id,
      userId: role === 'expert' ? row.expert_id : row.client_id,
      userName: role === 'expert' ? row.expert_name : row.client_name,
      role: role || 'client',
      eventType: 'history_archived',
      description: `Project Review archived from ${role || 'user'} history view. Financial and audit records preserved.`,
      timestamp: prNow()
    });
    patch.activity_timeline = timeline;
    const projectReview = await saveProjectReview(row.project_review_id, patch);
    res.json({ success: true, projectReview });
  } catch (err) {
    sendServerError(res, err);
  }
}));

// ============================================================
// PLATFORM SETTINGS ENDPOINTS
// ============================================================

// Get Platform Settings
app.get('/api/platform-settings', async (req, res) => {
  try {
    const { data: settings } = await supabase
      .from('platform_settings')
      .select(COLUMNS.PLATFORM_SETTING);

    const config = settings?.find(s => s.key === 'platform_charge')?.value ||
                  { feeType: 'fixed', feeValue: 200, currency: 'INR' };

    // PERF (F11): public fee config → CDN copy for 30 s; ?fresh=… bypasses it after an admin save.
    res.setHeader('Cache-Control', req.query.fresh ? 'no-store' : 'public, max-age=0, s-maxage=30, stale-while-revalidate=120');
    res.json({ success: true, config, platformCharge: config });
  } catch (err) {
    try {
      const db = readDb(); // local development only (empty in production)
      if (!db.platformCharge) throw err;
      const config = db.platformCharge;
      res.json({ success: true, config, platformCharge: config });
    } catch {
      sendServerError(res, err);
    }
  }
});

// Update Platform Settings
// Pricing audit trail (PDF 7.5 / 9.11 / 25.4) — table public.pricing_audit_logs (migration 01).
async function logPricingChange(entry) {
  try {
    const { error } = await supabase.from('pricing_audit_logs').insert(entry);
    if (error && error.code !== 'PGRST205') console.warn('[pricing-audit] not stored:', error.message);
  } catch (err) { console.warn('[pricing-audit] not stored:', err.message); }
}
// Admin overview KPIs (real numbers from the ledger; migration 20261201_04). Admin only.
app.get('/api/admin/kpis', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' });
    const { data, error } = await supabase.rpc('admin_kpis');
    if (error) {
      if (isMissingFunction(error)) return res.json({ success: true, available: false });
      throw error;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, available: true, clients: Number(data.clients) || 0, clientPayments: Number(data.client_payments) || 0, expertPayouts: Number(data.expert_payouts) || 0 });
  } catch (err) {
    console.error('[admin] kpis failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load the figures.' });
  }
});

app.get('/api/admin/pricing-audit', async (req, res) => {
  try {
    const caller = await getSessionCaller(req);
    if (!caller || caller.role !== 'admin') return res.status(403).json({ success: false, error: 'Admin only' });
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    let q = supabase.from('pricing_audit_logs').select('id, change_type, expert_id, actor_email, actor_role, old_value, new_value, created_at')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    if (req.query.before) q = q.lt('created_at', String(req.query.before));
    if (req.query.expertId) q = q.eq('expert_id', String(req.query.expertId));
    const { data, error } = await q;
    if (error) {
      if (error.code === 'PGRST205') return res.json({ success: true, logs: [], note: 'migration 20261126_01 not installed' });
      throw error;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, logs: data || [], nextBefore: data && data.length === limit ? data[data.length - 1].created_at : null });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not load the audit trail.' });
  }
});

app.post('/api/platform-settings', async (req, res) => {
  try {
    const { feeType, feeValue } = req.body;

    if (!(await isAuthorizedAdmin(req))) {
      return res.status(403).json({ success: false, error: 'Unauthorized: Admin access required' });
    }

    if (!['fixed', 'percentage'].includes(String(feeType))) return res.status(400).json({ success: false, error: 'feeType must be fixed or percentage' });
    const numFee = Number(feeValue);
    if (!Number.isFinite(numFee) || numFee < 0 || (feeType === 'percentage' && numFee > 100) || numFee > 100000) {
      return res.status(400).json({ success: false, error: 'Fee value must be ≥ 0 (and ≤ 100 for a percentage)' });
    }
    const config = {
      feeType,
      feeValue: numFee,
      currency: 'INR',
      updatedAt: new Date().toISOString()
    };
    const feeCaller = await getSessionCaller(req);
    const { data: oldFee } = await supabase.from('platform_settings').select('value').eq('key', 'platform_charge').maybeSingle();

    const { data: settings, error } = await supabase
      .from('platform_settings')
      .update({ value: config, updated_at: new Date().toISOString() })
      .eq('key', 'platform_charge')
      .select()
      .single();

    if (error) throw error;
    await logPricingChange({ change_type: 'platform_fee', actor_email: feeCaller?.email || null, actor_role: feeCaller?.role || null, old_value: oldFee?.value || null, new_value: config });
    res.json({ success: true, config, platformCharge: config });
  } catch (err) {
    sendServerError(res, err);
  }
});

// ============================================================
// NOTIFICATIONS ENDPOINTS
// ============================================================

// Get User Notifications
// ============================================================
// NOTIFICATIONS (PDF 10 / 19 / E10) — table public.notifications (live columns + `target`).
//  - individual notification: user_id = recipient e-mail/id, target = client|expert|admin
//  - broadcast: ONE row with user_id = '*' and target = all|landing|client|expert (no per-user
//    fan-out rows, so a broadcast to 100k users is one insert)
//  - GET supports ?since=<iso> so the bell only downloads what is new
// ============================================================
const NOTIF_COLS = 'id, user_id, user_role, title, message, type, link, is_read, metadata, created_at, target';
const NOTIF_TARGETS = new Set(['client', 'expert', 'admin', 'all', 'landing']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function toAppNotification(r) {
  const meta = r.metadata || {};
  return {
    id: meta.client_id || r.id, serverId: r.id,
    target: r.target || r.user_role || 'all', audienceType: r.target || r.user_role,
    recipientId: r.user_id === '*' ? undefined : r.user_id, recipientName: meta.recipientName,
    recipientType: r.user_role, type: r.type, title: r.title, message: r.message,
    actionLink: r.link || undefined, read: Boolean(r.is_read), status: r.is_read ? 'read' : 'delivered',
    createdAt: r.created_at, timestamp: r.created_at, channel: 'in_app', eventName: meta.eventName, metadata: meta
  };
}
function notifRow(n, sender) {
  const target = NOTIF_TARGETS.has(String(n.target)) ? String(n.target) : 'all';
  const recipient = String(n.recipientId || '').toLowerCase().trim().slice(0, 200);
  const broadcast = !recipient || recipient === 'all' || recipient === 'expert-user' || recipient === 'client-user';
  return {
    user_id: broadcast ? (target === 'admin' ? 'admin' : '*') : recipient,
    user_role: target === 'landing' || target === 'all' ? 'all' : target,
    target,
    title: String(n.title || '').slice(0, 255) || 'Notification',
    message: String(n.message || '').slice(0, 4000) || ' ',
    type: String(n.type || 'system').slice(0, 50),
    link: n.actionLink ? String(n.actionLink).slice(0, 300) : null,
    is_read: false,
    // sender last: the server-stamped sender cannot be overwritten by client-supplied metadata
    metadata: { client_id: n.id ? String(n.id).slice(0, 100) : undefined, recipientName: n.recipientName, eventName: n.eventName, ...(n.metadata && typeof n.metadata === 'object' ? n.metadata : {}), sender: sender || undefined }
  };
}
function sinceFilter(q, since) {
  if (!since) return q;
  const d = new Date(String(since));
  return Number.isNaN(d.getTime()) ? q : q.gt('created_at', d.toISOString());
}

app.get('/api/notifications', async (req, res) => {
  try {
    const role = String(req.query.role || 'landing').toLowerCase();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    // Public landing feed: broadcasts only, CDN-cacheable for 30 s
    if (role === 'landing') {
      const { data, error } = await sinceFilter(supabase.from('notifications').select(NOTIF_COLS).eq('user_id', '*').in('target', ['landing', 'all']), req.query.since)
        .order('created_at', { ascending: false }).limit(20);
      if (error) throw error;
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=120');
      return res.json({ success: true, notifications: (data || []).map(toAppNotification) });
    }
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const effRole = caller.role === 'admin' ? 'admin' : caller.role;
    const mine = new Set([caller.email, ...caller.ids].map((x) => String(x).toLowerCase()).filter(Boolean));
    if (effRole === 'admin') mine.add('admin');
    const ownQ = sinceFilter(supabase.from('notifications').select(NOTIF_COLS).in('user_id', [...mine].slice(0, 20)), req.query.since)
      .order('created_at', { ascending: false }).limit(limit);
    const bcQ = sinceFilter(supabase.from('notifications').select(NOTIF_COLS).eq('user_id', '*').in('target', effRole === 'admin' ? ['all', 'landing', 'client', 'expert'] : ['all', effRole]), req.query.since)
      .order('created_at', { ascending: false }).limit(20);
    const [own, bc] = await Promise.all([ownQ, bcQ]);
    if (own.error) throw own.error;
    if (bc.error) throw bc.error;
    const st = await broadcastState(caller.email, (bc.data || []).map((r) => r.id));
    const bcRows = (bc.data || [])
      .filter((r) => !st.clearedBefore || new Date(r.created_at) > new Date(st.clearedBefore))
      .map((r) => (st.reads.has(r.id) ? { ...r, is_read: true } : r));
    const rows = [...(own.data || []), ...bcRows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, notifications: rows.map(toAppNotification), serverTime: new Date().toISOString() });
  } catch (err) {
    console.error('[notifications] list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load notifications.' });
  }
});

// Non-admin senders (the app notifies the other party of a booking / review):
//  - at most 10 notifications per request (30 requests a minute per sender for everyone, per instance)
//  - each recipient must be a real account (users/experts by e-mail or id), yourself, or 'admin'
//  - at most 20 notifications an hour from one sender to one recipient, counted in the database
//    so the cap holds across every server instance
//  - no links to other sites (phishing); in-app paths only
const NOTIF_PAIR_LIMIT_PER_HOUR = 20;
async function notifRecipientExists(recipient) {
  const email = safeEmail(recipient);
  const id = email ? null : safeId(recipient);
  if (!email && !id) return false;
  const [u, e] = await Promise.all([
    supabase.from('users').select('id').eq(email ? 'email' : 'id', email || id).limit(1),
    email ? supabase.from('experts').select('id').eq('email', email).limit(1) : supabase.from('experts').select('id').or(`id.eq.${id},user_id.eq.${id}`).limit(1)
  ]);
  return Boolean(u.data?.length || e.data?.length);
}
async function notifSenderError(caller, rows) {
  if (rows.length > 10) return { status: 400, code: 'too_many', error: 'At most 10 notifications per request.' };
  if (rows.some((r) => r.link && (/^[a-z][\w+.-]*:/i.test(r.link) || r.link.startsWith('//')))) return { status: 400, code: 'invalid_link', error: 'Links must point inside the app.' };
  const since = new Date(Date.now() - 3600_000).toISOString();
  for (const recipient of new Set(rows.map((r) => r.user_id))) {
    if (recipient === 'admin' || kvIsSelf(caller, recipient)) continue;
    if (!(await notifRecipientExists(recipient))) return { status: 400, code: 'unknown_recipient', error: 'The recipient is not a registered user.' };
    const { data } = await supabase.from('notifications').select('id').eq('user_id', recipient).eq('metadata->>sender', caller.email).gte('created_at', since).limit(NOTIF_PAIR_LIMIT_PER_HOUR + 1);
    const pending = rows.filter((r) => r.user_id === recipient).length;
    if ((data?.length || 0) + pending > NOTIF_PAIR_LIMIT_PER_HOUR) return { status: 429, code: 'rate_limited', error: 'Too many notifications to this person. Please try again later.' };
  }
  return null;
}

// Create one or many (array) notifications in ONE bulk insert. Signed-in users may notify a
// specific recipient (the app notifies the other party of a booking); broadcasts are admin-only.
app.post('/api/notifications', rateLimit('notifications', 30, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const items = (Array.isArray(req.body) ? req.body : [req.body || {}]).slice(0, 100);
    const rows = items.map((n) => notifRow(n, caller.email));
    if (caller.role !== 'admin' && rows.some((r) => r.user_id === '*')) {
      return res.status(403).json({ success: false, code: 'forbidden', error: 'Only an admin can send platform broadcasts.' });
    }
    if (caller.role !== 'admin') {
      const bad = await notifSenderError(caller, rows);
      if (bad) return res.status(bad.status).json({ success: false, code: bad.code, error: bad.error });
    }
    const { data, error } = await supabase.from('notifications').insert(rows).select(NOTIF_COLS);
    if (error) throw error;
    const mapped = (data || []).map(toAppNotification);
    res.json({ success: true, notification: mapped[0], notifications: mapped });
  } catch (err) {
    console.error('[notifications] create failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save the notification.' });
  }
});

// Broadcasts are one shared row: "read" and "clear all" are kept per user (migration 20261202_06).
// Before that migration the tables are missing: everything below quietly does nothing.
const tableMissing = (e) => e && (e.code === 'PGRST205' || e.code === '42P01');
async function broadcastState(userKey, ids) {
  const out = { reads: new Set(), clearedBefore: null };
  const [r, c] = await Promise.all([
    ids.length ? supabase.from('notification_reads').select('notification_id').eq('user_key', userKey).in('notification_id', ids) : { data: [] },
    supabase.from('notification_clears').select('cleared_before').eq('user_key', userKey).maybeSingle()
  ]);
  if (r.error && !tableMissing(r.error)) throw r.error;
  if (c.error && !tableMissing(c.error)) throw c.error;
  for (const x of r.data || []) out.reads.add(x.notification_id);
  out.clearedBefore = c.data?.cleared_before || null;
  return out;
}
function broadcastsFor(caller) {
  const targets = caller.role === 'admin' ? ['all', 'landing', 'client', 'expert'] : ['all', caller.role];
  return supabase.from('notifications').select('id').eq('user_id', '*').in('target', targets);
}
async function markBroadcastsRead(userKey, ids) {
  if (!ids.length) return 0;
  const { error } = await supabase.from('notification_reads').upsert(ids.map((id) => ({ user_key: userKey, notification_id: id })), { onConflict: 'user_key,notification_id', ignoreDuplicates: true });
  if (error && !tableMissing(error)) throw error;
  return error ? 0 : ids.length;
}

function ownNotifQuery(q, caller, id) {
  const mine = [caller.email, ...caller.ids].map((x) => String(x).toLowerCase()).filter(Boolean);
  if (caller.role === 'admin') mine.push('admin');
  q = q.in('user_id', mine.slice(0, 20));
  if (id) q = UUID_RE.test(id) ? q.eq('id', id) : q.eq('metadata->>client_id', id);
  return q;
}
app.post(['/api/notifications/mark-read', '/api/notifications/:id/read'], async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const id = String(req.params.id || (req.body || {}).id || '');
    if (!id) return res.status(400).json({ success: false, error: 'id is required' });
    const { data, error } = await ownNotifQuery(supabase.from('notifications').update({ is_read: true }), caller, id).select('id');
    if (error) throw error;
    let updated = (data || []).length;
    if (!updated) { // a broadcast: remember "read" for this user
      const { data: bcRow } = await (UUID_RE.test(id) ? broadcastsFor(caller).eq('id', id) : broadcastsFor(caller).eq('metadata->>client_id', id)).limit(1);
      if (bcRow?.length) updated = await markBroadcastsRead(caller.email, [bcRow[0].id]);
    }
    res.json({ success: true, updated });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not update the notification.' });
  }
});
app.put('/api/notifications/:id/read', async (req, res) => {
  const caller = await requireCaller(req, res);
  if (!caller) return;
  const { data, error } = await ownNotifQuery(supabase.from('notifications').update({ is_read: true }), caller, String(req.params.id)).select('id');
  if (error) return res.status(500).json({ success: false, error: 'Could not update the notification.' });
  res.json({ success: true, updated: (data || []).length });
});
app.post('/api/notifications/mark-all-read', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { data, error } = await ownNotifQuery(supabase.from('notifications').update({ is_read: true }), caller).eq('is_read', false).select('id');
    if (error) throw error;
    const { data: bcRows } = await broadcastsFor(caller).order('created_at', { ascending: false }).limit(50);
    const bcRead = await markBroadcastsRead(caller.email, (bcRows || []).map((r) => r.id));
    res.json({ success: true, updated: (data || []).length + bcRead });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not update notifications.' });
  }
});
app.post('/api/notifications/clear', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { data, error } = await ownNotifQuery(supabase.from('notifications').delete(), caller).select('id');
    if (error) throw error;
    // broadcasts are shared rows: hide those up to now for this user only
    const c = await supabase.from('notification_clears').upsert({ user_key: caller.email, cleared_before: new Date().toISOString() }, { onConflict: 'user_key' });
    if (c.error && !tableMissing(c.error)) throw c.error;
    res.json({ success: true, deleted: (data || []).length });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not clear notifications.' });
  }
});

// ============================================================
// NOTIFICATION MANAGEMENT (PDF 9.7, issue H7): rules / templates / settings live in kv_settings
// (admin_notification_*), scheduled sends in scheduled_notifications, delivery logs are the
// notifications rows themselves. Sending on schedule and session reminders run in the database
// (migration 20261202_05 + pg_cron), so no browser tab has to stay open.
// ============================================================
const NOTIF_CONFIG_KEYS = { rules: 'admin_notification_rules', templates: 'admin_notification_templates', settings: 'admin_notification_settings' };

// QA ADM-003 (migration 10): rules are one row each in notification_rules (version-checked saves +
// audit). Without the table (migration not applied / rolled back) the old kv blob is used.
const RULE_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const RULE_ROLES = new Set(['client', 'expert', 'admin', 'landing']);
const RULE_CHANNELS = new Set(['in_app', 'email', 'sms', 'push', 'whatsapp']);
function cleanRule(raw, id) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'rule must be an object' };
  if (String(raw.id || '') !== id) return { error: 'rule.id does not match the address' };
  if (Buffer.byteLength(JSON.stringify(raw)) > 16 * 1024) return { error: 'rule is larger than 16 KB' };
  const str = (v, max) => typeof v === 'string' && v.trim().length >= 1 && v.length <= max;
  if (!str(raw.eventName, 100) || !str(raw.title, 200)) return { error: 'eventName and title are required' };
  if (raw.description !== undefined && (typeof raw.description !== 'string' || raw.description.length > 1000)) return { error: 'description is too long' };
  if (typeof raw.enabled !== 'boolean') return { error: 'enabled must be true or false' };
  if (!RULE_PRIORITIES.has(raw.priority)) return { error: 'priority must be low, medium, high or urgent' };
  if (!Array.isArray(raw.recipientTypes) || raw.recipientTypes.length > 4 || raw.recipientTypes.some((r) => !RULE_ROLES.has(r))) return { error: 'recipientTypes is invalid' };
  if (!Array.isArray(raw.channels) || raw.channels.length > 5 || raw.channels.some((c) => !RULE_CHANNELS.has(c))) return { error: 'channels is invalid' };
  if (raw.templateId !== undefined && (typeof raw.templateId !== 'string' || raw.templateId.length > 100)) return { error: 'templateId is invalid' };
  if (raw.delayMinutes !== undefined && raw.delayMinutes !== null && !(typeof raw.delayMinutes === 'number' && Number.isFinite(raw.delayMinutes) && raw.delayMinutes >= 0 && raw.delayMinutes <= 10080)) return { error: 'delayMinutes must be 0–10080' };
  const { version: _v, ...rule } = raw; // the version is the table's, never stored inside the rule
  return { rule };
}
/** null = table missing (use kv). Otherwise the rules with their version, in display order. */
async function readRuleRows() {
  const { data, error } = await supabase.from('notification_rules').select('id, rule, version, position').order('position').order('id');
  if (error) { if (tableMissing(error)) return null; throw error; }
  return (data || []).map((r) => ({ ...r.rule, version: r.version }));
}

// Any signed-in user: the portals render notifications with the admin's templates and rules.
app.get('/api/notification-config', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const [v, rows] = await Promise.all([kvRead(Object.values(NOTIF_CONFIG_KEYS)), readRuleRows()]);
    res.setHeader('Cache-Control', 'private, no-store');
    const rules = rows ? (rows.length ? rows : (v[NOTIF_CONFIG_KEYS.rules] ?? null)) : (v[NOTIF_CONFIG_KEYS.rules] ?? null);
    res.json({ success: true, rules, rulesPerRow: Boolean(rows), templates: v[NOTIF_CONFIG_KEYS.templates] ?? null, settings: v[NOTIF_CONFIG_KEYS.settings] ?? null });
  } catch (err) {
    console.error('[notif-config] read failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load notification settings.' });
  }
});

app.put('/api/admin/notification-config', rateLimit('kv', 120, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' });
    const body = req.body || {};
    const entries = [];
    let rulesImported = null;
    for (const [field, key] of Object.entries(NOTIF_CONFIG_KEYS)) {
      if (body[field] === undefined) continue;
      const ok = field === 'settings' ? body[field] && typeof body[field] === 'object' && !Array.isArray(body[field]) : Array.isArray(body[field]) && body[field].length <= 200;
      if (!ok) return res.status(400).json({ success: false, code: 'invalid', error: `${field} has the wrong shape` });
      if (Buffer.byteLength(JSON.stringify(body[field])) > KV_MAX_BYTES) return res.status(413).json({ success: false, code: 'too_large', error: `${field} is larger than 256 KB` });
      if (field === 'rules') {
        // ADM-003: a whole-list save would undo other admins' edits. With the per-rule table it only
        // IMPORTS rules that do not exist yet (first save / old browser copy); edits use PATCH below.
        const existing = await readRuleRows();
        if (existing) {
          const have = new Set(existing.map((r) => r.id));
          const rows = [];
          for (const [i, raw] of body.rules.entries()) {
            const id = String(raw?.id || '');
            if (!id || have.has(id)) continue;
            const c = cleanRule(raw, id);
            if (c.error) return res.status(400).json({ success: false, code: 'invalid', error: `rule ${id}: ${c.error}` });
            rows.push({ id, rule: c.rule, position: i, updated_by: caller.email });
          }
          if (rows.length) {
            const { error } = await supabase.from('notification_rules').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
            if (error) throw error;
            await supabase.from('notification_rule_audit').insert(rows.map((r) => ({ rule_id: r.id, action: 'import', actor_email: caller.email, new_rule: r.rule })));
          }
          rulesImported = rows.length;
          continue;
        }
      }
      entries.push([key, body[field]]);
    }
    if (!entries.length && rulesImported === null) return res.status(400).json({ success: false, error: 'rules, templates or settings is required' });
    if (entries.length) await kvWrite(entries);
    res.json({ success: true, saved: entries.map(([k]) => k), ...(rulesImported !== null ? { rulesImported } : {}) });
  } catch (err) {
    console.error('[notif-config] write failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save notification settings.' });
  }
});

// ADM-003: save ONE rule. body { rule, expectedVersion } — expectedVersion is the version the admin
// edited (0 / missing = the rule is new on the server). A stale version → 409 with the current rule.
app.patch('/api/admin/notification-rules/:id', rateLimit('kv', 120, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' });
    const id = String(req.params.id || '');
    if (!/^[\w.:-]{1,100}$/.test(id)) return res.status(400).json({ success: false, code: 'invalid', error: 'Invalid rule id' });
    const c = cleanRule(req.body?.rule, id);
    if (c.error) return res.status(400).json({ success: false, code: 'invalid', error: c.error });
    const expected = Number(req.body?.expectedVersion || 0);
    if (!Number.isInteger(expected) || expected < 0) return res.status(400).json({ success: false, code: 'invalid', error: 'expectedVersion must be a whole number' });

    const cur = await supabase.from('notification_rules').select('rule, version, position').eq('id', id).maybeSingle();
    if (cur.error) {
      if (tableMissing(cur.error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Per-rule saving needs database migration 20261208_10_notification_rules.' });
      throw cur.error;
    }
    const now = new Date().toISOString();
    const conflict = (row) => res.status(409).json({ success: false, code: 'conflict', error: 'Another admin changed this rule after you opened it. The latest version has been loaded; please make your change again.', current: row ? { ...row.rule, version: row.version } : null });
    let saved;
    if (!cur.data) {
      if (expected !== 0) return res.status(404).json({ success: false, code: 'not_found', error: 'This rule no longer exists.' });
      const { count } = await supabase.from('notification_rules').select('id', { count: 'exact', head: true });
      const ins = await supabase.from('notification_rules').insert({ id, rule: c.rule, position: Number(req.body?.position) >= 0 ? Math.min(1000, Number(req.body.position) | 0) : (count || 0), version: 1, updated_at: now, updated_by: caller.email }).select('rule, version').single();
      if (ins.error) {
        if (ins.error.code === '23505') { const again = await supabase.from('notification_rules').select('rule, version').eq('id', id).maybeSingle(); return conflict(again.data); }
        throw ins.error;
      }
      saved = ins.data;
    } else {
      if (cur.data.version !== expected) return conflict(cur.data);
      // conditional update: only if nobody saved in between (version still the one we read)
      const up = await supabase.from('notification_rules').update({ rule: c.rule, version: expected + 1, updated_at: now, updated_by: caller.email }).eq('id', id).eq('version', expected).select('rule, version');
      if (up.error) throw up.error;
      if (!up.data || !up.data.length) { const again = await supabase.from('notification_rules').select('rule, version').eq('id', id).maybeSingle(); return conflict(again.data); }
      saved = up.data[0];
    }
    const audit = await supabase.from('notification_rule_audit').insert({ rule_id: id, action: cur.data ? 'update' : 'create', actor_email: caller.email, old_rule: cur.data?.rule ?? null, new_rule: saved.rule });
    if (audit.error) console.error('[notif-rules] audit write failed:', audit.error.message);
    res.json({ success: true, rule: { ...saved.rule, version: saved.version } });
  } catch (err) {
    console.error('[notif-rules] save failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save this rule.' });
  }
});

// ADM-003: who changed a rule, when, and what it was before/after (latest 50).
app.get('/api/admin/notification-rules/:id/audit', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' });
    const id = String(req.params.id || '');
    if (!/^[\w.:-]{1,100}$/.test(id)) return res.status(400).json({ success: false, code: 'invalid', error: 'Invalid rule id' });
    const { data, error } = await supabase.from('notification_rule_audit').select('id, action, actor_email, old_rule, new_rule, created_at').eq('rule_id', id).order('created_at', { ascending: false }).limit(50);
    if (error) {
      if (tableMissing(error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'The rule history needs database migration 20261208_10_notification_rules.' });
      throw error;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, audit: data || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not load the rule history.' });
  }
});

// QA FOOT-001: footer newsletter (server/newsletter.js, migration 11)
registerNewsletterRoutes(app, { rateLimit, requireCaller });

// Delivery log = the latest notification rows (in-app is the only channel that is really sent).
app.get('/api/admin/notification-logs', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' });
    const { data, error } = await supabase.from('notifications').select(NOTIF_COLS).order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, logs: (data || []).map((r) => ({
      id: r.id, eventId: r.id, eventName: r.metadata?.eventName || r.type, recipientId: r.user_id === '*' ? `${r.target}-broadcast` : r.user_id,
      recipientName: r.metadata?.recipientName || (r.user_id === '*' ? `All ${r.target}` : r.user_id), recipientType: r.target || r.user_role,
      channel: 'in_app', title: r.title, message: r.message, status: r.is_read ? 'read' : 'delivered', deliveredAt: r.created_at,
      createdAt: r.created_at, metadata: { ...(r.metadata || {}), sender: r.metadata?.sender }
    })) });
  } catch (err) {
    console.error('[notif-logs] failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load the delivery log.' });
  }
});

const toScheduled = (r) => ({ id: r.id, eventName: r.event_name, title: r.title, message: r.message, recipientType: r.target, recipientId: r.recipient_id || undefined,
  channels: r.channels || ['in_app'], scheduledTime: r.send_at, status: r.status === 'sent' ? 'completed' : r.status, createdAt: r.created_at, sentAt: r.sent_at });
async function scheduledAdmin(req, res) {
  const caller = await requireCaller(req, res);
  if (!caller) return null;
  if (caller.role !== 'admin') { res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' }); return null; }
  return caller;
}
const schedMissing = (res) => res.status(503).json({ success: false, code: 'migration_missing', error: 'Scheduled sending needs migration 20261202_05.' });

app.get('/api/admin/scheduled-notifications', async (req, res) => {
  try {
    if (!(await scheduledAdmin(req, res))) return;
    // also send anything already due (covers a missing / paused pg_cron job; the SQL is once-only)
    await supabase.rpc('run_scheduled_notifications').then(() => {}, () => {});
    const { data, error } = await supabase.from('scheduled_notifications').select('*').order('send_at', { ascending: false }).limit(200);
    if (error) { if (error.code === 'PGRST205' || error.code === '42P01') return schedMissing(res); throw error; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, scheduled: (data || []).map(toScheduled) });
  } catch (err) {
    console.error('[scheduled] list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load scheduled notifications.' });
  }
});

app.post('/api/admin/scheduled-notifications', rateLimit('notifications', 30, 60_000), async (req, res) => {
  try {
    const caller = await scheduledAdmin(req, res);
    if (!caller) return;
    const b = req.body || {};
    const sendAt = new Date(String(b.scheduledTime || ''));
    const title = String(b.title || '').trim().slice(0, 255), message = String(b.message || '').trim().slice(0, 4000);
    if (!title || !message) return res.status(400).json({ success: false, code: 'invalid', error: 'Title and message are required.' });
    if (Number.isNaN(sendAt.getTime())) return res.status(400).json({ success: false, code: 'invalid', error: 'A valid date and time is required.' });
    const target = NOTIF_TARGETS.has(String(b.recipientType)) ? String(b.recipientType) : 'all';
    const recipient = b.recipientId ? String(b.recipientId).toLowerCase().trim().slice(0, 200) : null;
    const { data, error } = await supabase.from('scheduled_notifications').insert({
      title, message, target, recipient_id: recipient, event_name: String(b.eventName || 'platform_broadcast').slice(0, 80),
      channels: Array.isArray(b.channels) ? b.channels.slice(0, 3) : ['in_app'], send_at: sendAt.toISOString(), created_by: caller.email
    }).select('*').single();
    if (error) { if (error.code === 'PGRST205' || error.code === '42P01') return schedMissing(res); throw error; }
    res.json({ success: true, scheduled: toScheduled(data) });
  } catch (err) {
    console.error('[scheduled] create failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not schedule the notification.' });
  }
});

app.post('/api/admin/scheduled-notifications/:id/cancel', async (req, res) => {
  try {
    if (!(await scheduledAdmin(req, res))) return;
    // only a still-queued row can be cancelled (a sent one stays sent)
    const { data, error } = await supabase.from('scheduled_notifications').update({ status: 'cancelled' }).eq('id', String(req.params.id)).eq('status', 'scheduled').select('*');
    if (error) throw error;
    if (!data?.length) return res.status(409).json({ success: false, code: 'conflict', error: 'Already sent or cancelled.' });
    res.json({ success: true, scheduled: toScheduled(data[0]) });
  } catch (err) {
    console.error('[scheduled] cancel failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not cancel.' });
  }
});

// ============================================================
// BOOKINGS ENDPOINTS
// ============================================================


// Get Bookings
app.get('/api/bookings', async (req, res) => {
  try {
    // Who may see which bookings is decided by the signed session: admin = all (with filters),
    // client = own bookings, expert = bookings assigned to them. (Was: no check at all.)
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { clientId, clientEmail, expertId, expertEmail, status } = req.query;
    if (!absentOrSafeKey(clientId) || !absentOrSafeKey(expertId) || !absentOrSafeEmail(clientEmail) || !absentOrSafeEmail(expertEmail)) {
      return res.status(400).json({ success: false, error: 'Invalid id or email filter' });
    }
    const bLimit = clampInt(req.query.limit, 200, 1, 500);
    const bOffset = clampInt(req.query.offset, 0, 0, 100000);
    const cols = bookingPayoutColumnsReady ? COLUMNS.BOOKING + ', expert_payout, payout_transferred, payout_at, deleted_by_client, deleted_by_expert, deleted_by_admin' : COLUMNS.BOOKING;
    let query = supabase.from('bookings').select(cols);
    const ids = [...caller.ids].map(String).filter((x) => /^[\w.@-]{1,100}$/.test(x)).slice(0, 10);
    if (caller.role === 'admin') {
      if (clientId) query = query.eq('client_id', String(clientId));
      if (clientEmail) query = query.eq('client_email', String(clientEmail).toLowerCase());
      if (expertId) query = query.eq('expert_id', String(expertId));
      if (expertEmail) query = query.eq('expert_email', String(expertEmail).toLowerCase());
    } else {
      // QA SEC-05: only a plain address may enter the .or() filter string (an address such as
      // "a@x.io,client_id.neq.~" used to add a condition that matched every booking).
      const side = caller.role === 'expert' ? 'expert' : 'client';
      const ownEmail = safeEmail(caller.email);
      const parts = [...(ownEmail ? [`${side}_email.eq.${ownEmail}`] : []), ...ids.filter((x) => safeKey(x)).map((x) => `${side}_id.eq.${x}`)];
      if (!parts.length) return res.json({ success: true, bookings: [], data: [] });
      query = query.or(parts.join(','));
    }
    if (status) query = query.eq('status', normalizeBookingStatus(String(status)));
    // RT-01: one booking by id (still limited to the caller's own bookings above); used to re-read a
    // booking after a realtime 'something changed' signal instead of trusting the signal's payload.
    if (req.query.id !== undefined) {
      if (!safeKey(String(req.query.id))) return res.status(400).json({ success: false, error: 'Invalid booking id' });
      query = query.eq('id', String(req.query.id));
    }
    query = query.order('created_at', { ascending: false }).order('id', { ascending: true }).range(bOffset, bOffset + bLimit - 1);
    let { data, error } = await query;
    if (error && /expert_payout|payout_transferred|payout_at|deleted_by_/.test(error.message || '')) {
      bookingPayoutColumnsReady = false; // migration 20261126_01 not installed yet
      return res.status(503).json({ success: false, error: 'Please retry.' });
    }
    if (error) throw error;
    // "reviewed" comes from the reviews table (was kept only in the client's browser, so the
    // Rate & Review prompt came back on another device). One review per booking (PDF E6).
    const rows = data || [];
    const reviewed = new Set();
    const done = rows.filter((r) => r.status === 'completed'); // only a completed session can be rated
    for (let i = 0; i < done.length; i += 150) {
      const { data: rv, error: rvErr } = await supabase.from('reviews').select('session_id').in('session_id', done.slice(i, i + 150).map((r) => r.id));
      if (rvErr) break; // reviews table missing: leave the flag off
      for (const r of rv || []) reviewed.add(r.session_id);
    }
    const out = rows.map((r) => (reviewed.has(r.id) ? { ...r, reviewed: true } : r));
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, data: out, bookings: out });
  } catch (err) {
    console.error('[bookings] list failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load bookings.' });
  }
});

// Helper: Extract caller identity from request headers/body
async function getCallerIdentity(req) {
  // Identity from the signed session only; x-user-* headers and body fields are ignored.
  const caller = await getSessionCaller(req);
  if (!caller) return { userId: '', userEmail: '', userRole: '', isAdmin: false, ids: new Set() };
  return { userId: [...caller.ids][0] || '', userEmail: caller.email, userRole: caller.role, isAdmin: caller.role === 'admin', ids: caller.ids };
}

// Booking writes (PDF 6.3 / 7.4 / 26 / E5). Supabase is the only store (db.json writes used to
// run FIRST and throw on Vercel's read-only disk, so status changes were never saved there).
// Identity comes from the signed session; x-user-* headers are ignored.
const BOOKING_TRANSITIONS = {
  pending: ['accepted', 'rejected', 'cancelled'],
  accepted: ['live', 'completed', 'cancelled'],
  live: ['completed', 'cancelled'],
  completed: [],
  rejected: [],
  cancelled: []
};
function bookingRoleFor(caller, b) {
  if (!caller) return null;
  if (caller.role === 'admin') return 'admin';
  const owns = (email, id) => (email && String(email).toLowerCase() === caller.email) || (id && caller.ids.has(String(id)));
  if (owns(b.expert_email, b.expert_id)) return 'expert';
  if (owns(b.client_email, b.client_id)) return 'client';
  return null;
}

// Legacy create (the app uses POST /api/bookings/checkout, which also takes the payment).
// Kept for older clients: session required, the client identity comes from the session.
app.post('/api/bookings', rateLimit('booking', 20, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    // DATA-01 follow-up: clients and experts book only through POST /api/bookings/checkout (slot
    // lock + price + payment in one transaction). This route created a pending booking with no slot
    // lock and no payment, so it is kept for admin data entry only.
    if (caller.role !== 'admin') {
      return res.status(403).json({ success: false, code: 'use_checkout', error: 'Please book through the booking window (checkout).' });
    }
    const b = { ...(req.body || {}) };
    b.status = normalizeBookingStatus(b.status) || 'pending';
    if (!b.topic || !b.expert_id || !(b.scheduled_date || b.booking_date)) {
      return res.status(400).json({ success: false, error: 'topic, expert_id and scheduled_date are required' });
    }
    const allowed = new Set(COLUMNS.BOOKING.split(',').map((c) => c.trim()));
    const row = Object.fromEntries(Object.entries(b).filter(([k, v]) => allowed.has(k) && v !== undefined));
    row.id = String(row.id || `bkg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const { data, error } = await supabase.from('bookings').insert(row).select(COLUMNS.BOOKING).single();
    if (error) {
      if (error.code === '23505') return res.status(409).json({ success: false, code: '23505', error: 'This slot was just booked, please choose another time' });
      throw error;
    }
    res.json({ success: true, booking: data });
  } catch (err) {
    console.error('[bookings] create failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not create the booking.' });
  }
});

// Status / Meet link update. Expert of the booking: accept / reject / live / complete + Meet link.
// Client of the booking: cancel only. Admin: anything allowed by the transition table.
app.patch('/api/bookings/:id', rateLimit('booking-update', 60, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const id = String(req.params.id);
    const { data: existing } = await supabase.from('bookings').select(COLUMNS.BOOKING).eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ success: false, error: 'Booking not found' });
    const role = bookingRoleFor(caller, existing);
    if (!role) return res.status(403).json({ success: false, error: "Forbidden: you cannot update another user's booking" });

    const patch = {};
    const body = req.body || {};
    if (body.status !== undefined) {
      const next = normalizeBookingStatus(body.status);
      const cur = normalizeBookingStatus(existing.status);
      if (next !== cur) {
        if (role === 'client' && next !== 'cancelled') return res.status(403).json({ success: false, error: 'Forbidden: Clients cannot accept consultations' });
        if (!(BOOKING_TRANSITIONS[cur] || []).includes(next) && role !== 'admin') {
          return res.status(409).json({ success: false, code: 'invalid_transition', error: `A ${cur} booking cannot become ${next}` });
        }
        patch.status = next;
      }
    }
    const meetVal = body.meet_link ?? body.meeting_link ?? body.meetUrl ?? body.meetLink;
    if (meetVal !== undefined) {
      if (role === 'client') return res.status(403).json({ success: false, error: 'Only the expert can set the Meet link' });
      const clean = String(meetVal || '').trim();
      if (clean && !/^https:\/\/meet\.google\.com\/[a-zA-Z0-9_\-]+(\?.*)?$/i.test(clean)) {
        return res.status(400).json({ success: false, error: 'Invalid Google Meet URL. Format must be https://meet.google.com/xxx-yyyy-zzz' });
      }
      patch.meet_link = clean || null;
      patch.meeting_link = clean || null;
      if (clean && !existing.meeting_link_sent_at) patch.meeting_link_sent_at = new Date().toISOString();
    }
    if (!Object.keys(patch).length) return res.json({ success: true, booking: existing, unchanged: true });
    // Decline / cancel: refund the client's booking debit once and free the slot, in one DB
    // transaction (PDF 27 C3 known gap). Without migration 02 the old status-only update runs.
    if (patch.status === 'rejected' || patch.status === 'cancelled') {
      const { data: closed, error: cErr } = await supabase.rpc('close_booking', { p_booking_id: id, p_new_status: patch.status, p_from_status: existing.status });
      if (!cErr) {
        if (closed?.error === 'conflict') return res.status(409).json({ success: false, code: 'conflict', error: closed.message });
        if (closed?.error === 'payout_credited') return res.status(409).json({ success: false, code: 'payout_credited', error: closed.message });
        if (closed?.error) return res.status(400).json({ success: false, code: closed.error, error: closed.message || 'Could not close the booking.' });
        delete patch.status;
        if (Object.keys(patch).length) await supabase.from('bookings').update(patch).eq('id', id);
        return res.json({ success: true, booking: { ...closed.booking, ...patch }, refunded: Number(closed.refunded) || 0 });
      }
      if (!isMissingFunction(cErr)) throw cErr;
      if (!legacyMoneyPathsAllowed()) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Declining or cancelling is unavailable until database migration 20261126_02 is installed (the refund needs it).' });
      console.warn('[bookings] close_booking missing (run migration 02): status changes without refund');
    }
    // optimistic guard: only apply if the status did not change since we read it
    let q = supabase.from('bookings').update(patch).eq('id', id);
    q = existing.status == null ? q.is('status', null) : q.eq('status', existing.status);
    const { data, error } = await q.select(COLUMNS.BOOKING);
    if (error) throw error;
    if (!data || !data.length) return res.status(409).json({ success: false, code: 'conflict', error: 'The booking was changed by someone else. Please refresh.' });
    try {
      const ch = supabase.channel('bookings-realtime-channel');
      await ch.send({ type: 'broadcast', event: 'booking_updated', payload: data[0] });
    } catch {}
    res.json({ success: true, booking: data[0] });
  } catch (err) {
    console.error('[bookings] update failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not update the booking.' });
  }
});

// "Remove from my list" per portal (soft delete flags on the booking row).
app.delete('/api/bookings/:id', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const id = String(req.params.id);
    const { data: existing } = await supabase.from('bookings').select('id, client_id, client_email, expert_id, expert_email').eq('id', id).maybeSingle();
    if (!existing) return res.status(404).json({ success: false, error: 'Booking not found' });
    const role = bookingRoleFor(caller, existing);
    if (!role) return res.status(403).json({ success: false, error: 'Forbidden' });
    const col = role === 'admin' ? 'deleted_by_admin' : role === 'expert' ? 'deleted_by_expert' : 'deleted_by_client';
    const { error } = await supabase.from('bookings').update({ [col]: true }).eq('id', id);
    if (error) {
      if (error.code === 'PGRST204') return res.status(503).json({ success: false, code: 'migration_missing', error: 'Needs migration 20261126_01.' });
      throw error;
    }
    res.json({ success: true, message: `Booking removed from ${role} view successfully`, role });
  } catch (err) {
    console.error('[bookings] soft delete failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not remove the booking.' });
  }
});

// ============================================================
// RAZORPAY PAYMENT ENDPOINTS
// ============================================================

// Create Razorpay Order
// Razorpay (only when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are set). The wallet is credited ONLY
// from what Razorpay reports for the payment: never from an amount or user sent by the browser.
async function razorpayClient() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
  const Razorpay = (await import('razorpay')).default;
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
}

/**
 * Part C: one check for every Razorpay payment the server accepts. Returns { ok, paymentId, rupees }
 * or { ok: false, status, code, error }. The order's notes bind it to ONE account and ONE purpose
 * ('wallet' or 'project_review:<id>'), so a payment cannot be claimed twice for different things.
 */
async function verifyRazorpayPayment(body, ownerEmail, minRupees, purpose) {
  const { paymentId, orderId, signature } = body || {};
  if (!paymentId || !orderId || !signature) return { ok: false, status: 400, code: 'invalid', error: 'Payment ID, Order ID, and Signature are required' };
  const razorpay = await razorpayClient();
  if (!razorpay) return { ok: false, status: 503, code: 'not_configured', error: 'Online payments are not configured.' };
  const expected = Buffer.from(crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex'));
  const given = Buffer.from(String(signature));
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return { ok: false, status: 400, code: 'invalid_signature', error: 'Invalid signature' };
  }
  const [payment, order] = await Promise.all([razorpay.payments.fetch(String(paymentId)), razorpay.orders.fetch(String(orderId))]);
  if (payment.order_id !== orderId || payment.status !== 'captured' || payment.currency !== 'INR') {
    return { ok: false, status: 409, code: 'not_captured', error: 'The payment has not been completed.' };
  }
  if (String(order.notes?.user_email || '').toLowerCase() !== String(ownerEmail || '').toLowerCase()) {
    return { ok: false, status: 403, code: 'forbidden', error: 'This payment belongs to another account.' };
  }
  const orderPurpose = String(order.notes?.purpose || 'wallet');
  if (purpose && orderPurpose !== purpose) return { ok: false, status: 409, code: 'wrong_purpose', error: 'This payment was made for something else.' };
  const rupees = Number(payment.amount) / 100;
  if (Number.isFinite(minRupees) && rupees + 1e-9 < minRupees) return { ok: false, status: 409, code: 'amount_too_low', error: 'The payment is less than the price.' };
  return { ok: true, paymentId: String(paymentId), rupees };
}

app.post('/api/payment/create-order', rateLimit('wallet', 30, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const reqPurpose = String((req.body || {}).purpose || 'wallet');
    if (reqPurpose !== 'wallet' && !/^project_review:[\w-]{1,100}$/.test(reqPurpose)) return res.status(400).json({ success: false, error: 'Unknown payment purpose' });
    const rupees = Number((req.body || {}).amount);
    if (!Number.isFinite(rupees) || rupees < 1 || rupees > 1000000) return res.status(400).json({ success: false, error: 'Amount must be between ₹1 and ₹10,00,000' });
    const razorpay = await razorpayClient();
    if (!razorpay) return res.status(503).json({ success: false, code: 'not_configured', error: 'Online payments are not configured.' });
    const order = await razorpay.orders.create({
      amount: Math.round(rupees * 100), currency: 'INR',
      receipt: `w-${Date.now()}`.slice(0, 40),
      notes: { user_email: caller.email, purpose: reqPurpose } // verify() credits only this account, for this purpose
    });
    res.json({ success: true, order, key: process.env.RAZORPAY_KEY_ID });
  } catch (err) {
    console.error('[payment] create-order failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not start the payment. Nothing was charged.' });
  }
});

app.post('/api/payment/verify', rateLimit('wallet', 30, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    // Amount, status and owner come from Razorpay (a ₹1 payment cannot be claimed as ₹1,00,000).
    const check = await verifyRazorpayPayment(req.body || {}, caller.email, 0, 'wallet');
    if (!check.ok) return res.status(check.status).json({ success: false, verified: false, code: check.code, error: check.error });
    const paymentId = check.paymentId;
    const result = await applyWalletTransaction({
      id: `tx-rzp-${String(paymentId).slice(0, 60)}`, user_id: [...caller.ids][0] || caller.email, user_email: caller.email,
      user_role: caller.role === 'expert' ? 'expert' : 'client', amount: check.rupees, type: 'CREDIT',
      status: 'SUCCESS', description: 'Wallet top-up (Razorpay)', idempotency_key: `razorpay:${paymentId}` // a replayed payment credits once
    });
    res.json({ success: true, verified: true, balance: result.balance, duplicate: result.duplicate });
  } catch (err) {
    if (err.code === 'migration_missing') return res.status(503).json({ success: false, code: err.code, error: err.message });
    console.error('[payment] verify failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not confirm the payment. If money was taken, it will be credited after a retry.' });
  }
});

// Part C-1: Razorpay webhook (Dashboard → Webhooks → URL https://www.mentaura.me/api/payment/webhook,
// event payment.captured, secret = RAZORPAY_WEBHOOK_SECRET). Credits a wallet top-up even when the
// browser closed before /api/payment/verify ran. Same ledger id + idempotency key as verify, so a
// payment is credited once whichever arrives first. Project-review orders are confirmed by /pay.
app.post('/api/payment/webhook', async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) return res.status(503).json({ success: false, code: 'not_configured' });
    const raw = req.rawBody;
    const sig = String(req.headers['x-razorpay-signature'] || '');
    const expected = Buffer.from(crypto.createHmac('sha256', secret).update(raw || Buffer.alloc(0)).digest('hex'));
    const given = Buffer.from(sig);
    if (!raw || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return res.status(400).json({ success: false, code: 'invalid_signature' });
    }
    const event = req.body || {};
    if (event.event !== 'payment.captured') return res.json({ success: true, ignored: true });
    const p = event.payload?.payment?.entity || {};
    if (!p.id || !p.order_id || p.currency !== 'INR' || p.status !== 'captured') return res.json({ success: true, ignored: true });
    const razorpay = await razorpayClient();
    if (!razorpay) return res.status(503).json({ success: false, code: 'not_configured' });
    const order = await razorpay.orders.fetch(String(p.order_id)); // notes come from OUR order, not the event
    const email = String(order.notes?.user_email || '').toLowerCase();
    if (!email || String(order.notes?.purpose || 'wallet') !== 'wallet') return res.json({ success: true, ignored: true });
    const { data: acct } = await supabase.from('users').select('id, role').eq('email', email).maybeSingle();
    if (!acct) return res.json({ success: true, ignored: true });
    const result = await applyWalletTransaction({
      id: `tx-rzp-${String(p.id).slice(0, 60)}`, user_id: acct.id || email, user_email: email,
      user_role: acct.role === 'expert' ? 'expert' : 'client', amount: Number(p.amount) / 100, type: 'CREDIT',
      status: 'SUCCESS', description: 'Wallet top-up (Razorpay)', idempotency_key: `razorpay:${p.id}`
    });
    res.json({ success: true, duplicate: result.duplicate });
  } catch (err) {
    sendServerError(res, err); // 5xx → Razorpay retries the webhook
  }
});

app.get('/api/payment/status/:orderId', async (req, res) => {
  try {
    if (!(await requireCaller(req, res))) return; // L2: signed-in users only (was: anyone with an order id)
    const { orderId } = req.params;

    const Razorpay = (await import('razorpay')).default;
    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });

    const order = await razorpay.orders.fetch(orderId);

    res.json({ success: true, order });
  } catch (err) {
    console.error('Error fetching payment status:', err);
    sendServerError(res, err);
  }
});

// ============================================================
// WALLET & KV ENDPOINTS
// ============================================================
// KV store (PDF 2): table public.kv_settings (migration 20261126_01). Nothing is written to disk,
// so it works on Vercel's read-only filesystem and is shared by every server instance.
//  - a session is required (anonymous visitors cannot read or write anyone's queues/wallet keys)
//  - keys starting with "admin_" are admin-only; values are capped at 256 KB
//  - GET ?key=k or ?keys=k1,k2,… (max 25) → one round trip for a whole screen
const KV_MAX_BYTES = 256 * 1024;
// (spaces allowed: the portals build queue keys from display names, e.g. expert_requests_expert one)
const KV_KEY_RE = /^[\w@.+: -]{1,200}$/;
function kvOwnerOf(key) {
  const m = String(key).match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  return m ? m[0].toLowerCase() : null;
}
function kvAllowed(caller, key) {
  if (!KV_KEY_RE.test(key)) return false;
  if (caller.role === 'admin') return true;
  // SEC-15: a non-admin writes only "<kind>_<own e-mail or own id>". Display names never prove
  // ownership, and other people's queues, wallets and global keys (app_platform_sessions …) are
  // off limits: the booking itself lives in the bookings table and every portal reads it from the API.
  const m = KV_SUBJECT_RE.exec(key);
  return Boolean(m && kvIsSelf(caller, m[2]));
}
// Per-owner READ rule. Keys are "<kind>_<subject>", the subject being an e-mail, id or display name.
// The portals only ever read queue keys from the server (expert_requests_*, expert_accepted_sessions_*,
// client_upcoming_*); every other key is written as a backup and read from the browser's own copy.
//  - admin: everything
//  - your own keys (subject = your e-mail, one of your ids, or your display name)
//  - an expert may read client_upcoming_<client e-mail> only for a client they have a booking with
//  - nothing else (global keys such as app_platform_sessions, other people's queues and wallets)
const KV_SUBJECT_RE = /^(notification_prefs|client_upcoming|client_wallet|client_deleted_sessions|expert_requests|expert_accepted_sessions|expert_declined|expert_deleted_sessions|expert_earnings|expert_wallet|expert_trend|expert_reviews)_(.+)$/;
const KV_PRIVATE_KINDS = new Set(['client_wallet', 'expert_wallet', 'expert_earnings', 'expert_trend', 'notification_prefs']);
function kvIsSelf(caller, subject) {
  const s = String(subject).toLowerCase().trim();
  return s === caller.email || [...(caller.ids || [])].some((id) => String(id).toLowerCase() === s);
}
async function kvCanRead(caller, key) {
  if (!KV_KEY_RE.test(key)) return false;
  if (caller.role === 'admin') return true;
  const m = KV_SUBJECT_RE.exec(key);
  if (!m) return false;
  if (kvIsSelf(caller, m[2])) return true;
  if (m[1] !== 'client_upcoming' || caller.role !== 'expert') return false;
  const clientEmail = safeEmail(m[2]);
  if (!clientEmail) return false;
  const { data } = await supabase.from('bookings').select('id').eq('client_email', clientEmail).eq('expert_email', caller.email).limit(1);
  return Boolean(data && data.length);
}
let kvTableMissing = false;
async function kvRead(keys) {
  if (!kvTableMissing) {
    const { data, error } = await supabase.from('kv_settings').select('key, value, updated_at').in('key', keys);
    if (!error) return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    if (error.code !== 'PGRST205' && error.code !== '42P01') throw error;
    kvTableMissing = true;
    console.warn('[kv] table kv_settings missing — run supabase/migrations/20261126_01; using db.json (dev only)');
  }
  const kv = readDb().kv || {};
  return Object.fromEntries(keys.map((k) => [k, kv[k] ?? null]));
}
async function kvWrite(entries) {
  if (!kvTableMissing) {
    const rows = entries.map(([key, value]) => ({ key, value: value === undefined ? null : value, owner: kvOwnerOf(key), updated_at: new Date().toISOString() }));
    const { error } = await supabase.from('kv_settings').upsert(rows, { onConflict: 'key' });
    if (!error) return;
    if (error.code !== 'PGRST205' && error.code !== '42P01') throw error;
    kvTableMissing = true;
  }
  const db = readDb(); db.kv = db.kv || {};
  for (const [k, v] of entries) db.kv[k] = v;
  writeDb(db); // dev fallback only — fails on a read-only disk, which is why the table exists
}

app.get('/api/kv', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const keys = (req.query.keys ? String(req.query.keys).split(',') : [String(req.query.key || '')]).map((k) => k.trim()).filter(Boolean).slice(0, 25);
    if (!keys.length) return res.status(400).json({ success: false, error: 'key or keys is required' });
    // A batch returns what the caller may read; refused keys come back as null instead of failing
    // the whole batch (one bad key used to blank an entire portal screen).
    const readable = await Promise.all(keys.map((k) => kvCanRead(caller, k)));
    const allowed = keys.filter((k, i) => readable[i]);
    if (!allowed.length) return res.status(403).json({ success: false, code: 'forbidden', error: 'Not allowed to read this key' });
    const values = await kvRead(allowed);
    for (const k of keys) if (!(k in values)) values[k] = null;
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.query.keys) return res.json({ success: true, values });
    res.json({ success: true, key: keys[0], value: values[keys[0]] ?? null });
  } catch (err) {
    console.error('[kv] read failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not read data. Please try again.' });
  }
});

app.post('/api/kv', rateLimit('kv', 120, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { key, value, updates } = req.body || {};
    const entries = [];
    if (key) entries.push([String(key), value]);
    if (updates && typeof updates === 'object') for (const [k, v] of Object.entries(updates).slice(0, 25)) entries.push([k, v]);
    if (!entries.length) return res.status(400).json({ success: false, error: 'key or updates is required' });
    for (const [k, v] of entries) {
      if (!kvAllowed(caller, k)) return res.status(403).json({ success: false, code: 'forbidden', error: `Not allowed to write ${k}` });
      if (Buffer.byteLength(JSON.stringify(v ?? null)) > KV_MAX_BYTES) return res.status(413).json({ success: false, code: 'too_large', error: `Value for ${k} is larger than 256 KB` });
    }
    await kvWrite(entries);
    res.json({ success: true, keys: entries.map(([k]) => k) }); // (used to echo the WHOLE store back)
  } catch (err) {
    console.error('[kv] write failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not save data. Please try again.' });
  }
});

// ============================================================
// WALLET (egress-safe + data-safe)
// ------------------------------------------------------------
// - The balance is computed IN THE DATABASE (wallet_balance SQL function) → one number,
//   instead of downloading every transaction on every request.
// - History is capped to the latest 50 rows, newest first.
// - Deposits/deductions go through wallet_apply_transaction(): one atomic step, and the same
//   payment for the same booking/project review is never recorded twice (double-click/retry safe).
// - The db.json mirror is best-effort only: on Vercel the disk is read-only, and a failure there
//   must NOT turn a successful payment into an error (which made users retry → double charge).
// ============================================================

app.get('/api/wallet', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const who = walletIdentity(caller, req.query.userEmail, req.query.userId);
    if (!who.ok) return res.status(403).json({ success: false, code: 'forbidden', error: 'You can only view your own wallet.' });
    const userId = who.id, userEmail = who.email;

    // Keyset paging: pass back nextCursor as ?cursor= to get the next (older) page.
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    let cursor = null;
    if (req.query.cursor) {
      const [before, ...rest] = String(req.query.cursor).split('|');
      if (!Number.isNaN(Date.parse(before))) cursor = { before, beforeId: rest.join('|') || null };
    }
    const [balance, transactions] = await Promise.all([
      getWalletBalance(userEmail, userId),
      getWalletHistory(userEmail, userId, limit, cursor)
    ]);
    const last = transactions[transactions.length - 1];
    const nextCursor = transactions.length === limit && last ? `${last.created_at}|${last.id}` : null;
    // (the old db.json "legacy balance" fallback is gone: the ledger is the only source of truth)
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, balance, transactions, nextCursor });
  } catch (err) {
    console.error('[wallet] read failed:', err.message);
    res.status(500).json({ success: false, error: 'Could not load the wallet. Please try again.' });
  }
});

async function handleWalletWrite(req, res, type) {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const { userId, userEmail, userRole, amount, description, relatedBookingId, relatedProjectReviewId, idempotencyKey } = req.body || {};
    const who = walletIdentity(caller, userEmail, userId);
    if (!who.ok) return res.status(403).json({ success: false, code: 'forbidden', error: 'You can only change your own wallet.' });
    const cleanEmail = who.email;
    const cleanId = who.id;
    const numAmount = Number(amount);
    if (!cleanEmail && !cleanId) return res.status(400).json({ success: false, error: 'userEmail or userId is required' });
    if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 1000000) return res.status(400).json({ success: false, error: 'Amount must be between ₹1 and ₹10,00,000' });
    if (!callerOwns(caller, cleanEmail, cleanId)) return res.status(403).json({ success: false, code: 'forbidden', error: 'You can only change your own wallet.' });
    const key = idempotencyKey ? String(idempotencyKey).slice(0, 120) : null;

    const txRecord = {
      id: `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      user_id: cleanId,
      user_email: cleanEmail,
      // QA SEC-06: the role comes from the account, not from the request (admins may set it).
      user_role: caller.role === 'admin' ? (userRole || 'client') : (caller.role || 'client'),
      amount: numAmount,
      type,
      status: 'SUCCESS',
      description: description || (type === 'CREDIT' ? 'Wallet Top-up' : 'Consultation Booking Payment'),
      related_booking_id: relatedBookingId || null,
      related_project_review_id: relatedProjectReviewId || null,
      ...(key ? { idempotency_key: `${type}:${cleanEmail}:${key}` } : {})
    };

    const result = await applyWalletTransaction(txRecord);
    res.json({ success: true, balance: result.balance, transaction: result.transaction, duplicate: result.duplicate });
  } catch (err) {
    if (err.code === 'insufficient_funds') {
      return res.status(409).json({ success: false, code: 'insufficient_funds', error: err.message, balance: err.balance, required: err.required });
    }
    if (err.code === 'migration_missing') return res.status(503).json({ success: false, code: err.code, error: err.message });
    console.error(`[wallet] ${type} failed:`, err.message);
    res.status(500).json({ success: false, error: 'The wallet could not be updated. Nothing was charged; please try again.' });
  }
}

// Part C-1: money enters a wallet ONLY from a payment the server verified (POST /api/payment/create-order
// → Razorpay Checkout → POST /api/payment/verify, which checks the signature, the captured amount and the
// account). This route is kept for admins (manual adjustment, audited in the ledger) and for DEMO_MODE
// (never production). Anyone else → 402 payment_required: nothing is credited.
app.post('/api/wallet/deposit', rateLimit('wallet', 30, 60_000), async (req, res) => {
  const caller = await requireCaller(req, res);
  if (!caller) return;
  if (caller.role !== 'admin' && !isDemoMode()) {
    return res.status(402).json({ success: false, code: 'payment_required', error: 'Wallet top-ups go through online payment. Nothing was added to your wallet.' });
  }
  if (caller.role !== 'admin' && req.body && typeof req.body === 'object') {
    req.body.description = `DEMO top-up (no real money): ${String(req.body.description || 'Wallet Top-up').slice(0, 120)}`;
  }
  return handleWalletWrite(req, res, 'CREDIT');
});
app.post('/api/wallet/deduct', rateLimit('wallet', 30, 60_000), (req, res) => handleWalletWrite(req, res, 'DEBIT'));

// ============================================================
// Part C-3: WITHDRAWAL REQUESTS (migration 20261209_16). No money leaves automatically: the request
// holds the amount (ledger DEBIT), an admin transfers it by bank and marks it paid with the bank
// reference, or rejects it and the amount is credited back. Real automated payouts (e.g. Razorpay
// Payouts) can later replace the admin's manual step.
// ============================================================
const WD_MISSING = /42P01|PGRST205|does not exist|withdrawal_requests/;
const wdMissing = (error) => error && WD_MISSING.test(`${error.code} ${error.message}`);
const WD_COLUMNS = 'id, expert_email, expert_id, amount, status, payout_reference, admin_note, created_at, decided_at';

app.post('/api/wallet/withdrawals', rateLimit('wallet', 10, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    if (caller.role !== 'expert') return res.status(403).json({ success: false, code: 'forbidden', error: 'Only experts can request a withdrawal.' });
    const amount = Math.round(Number((req.body || {}).amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount < 1 || amount > 1000000) return res.status(400).json({ success: false, error: 'Amount must be between ₹1 and ₹10,00,000' });
    const expertId = [...caller.ids][0] || null;
    const id = `wd-${crypto.randomUUID()}`;
    const ins = await supabase.from('withdrawal_requests').insert({ id, expert_email: caller.email, expert_id: expertId, amount, status: 'requested' }).select(WD_COLUMNS).single();
    if (ins.error) {
      if (wdMissing(ins.error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Withdrawals are not available yet. Please try again later.' });
      throw ins.error;
    }
    let debit;
    try {
      debit = await applyWalletTransaction({
        id: `tx-${id}`, user_id: expertId || caller.email, user_email: caller.email, user_role: 'expert', amount, type: 'DEBIT',
        status: 'SUCCESS', description: `Withdrawal requested (${id}); paid out by bank transfer after admin approval`, idempotency_key: `withdraw:${id}`
      });
    } catch (err) {
      await supabase.from('withdrawal_requests').delete().eq('id', id).eq('status', 'requested');
      if (err.code === 'insufficient_funds') return res.status(409).json({ success: false, code: 'insufficient_funds', error: err.message, balance: err.balance });
      throw err;
    }
    await supabase.from('withdrawal_requests').update({ debit_tx_id: `tx-${id}` }).eq('id', id);
    res.json({ success: true, request: ins.data, balance: debit.balance });
  } catch (err) {
    sendServerError(res, err, 'The withdrawal could not be requested. Nothing was taken from your wallet.');
  }
});

app.get('/api/wallet/withdrawals', async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    let q = supabase.from('withdrawal_requests').select(WD_COLUMNS).order('created_at', { ascending: false }).limit(100);
    if (caller.role !== 'admin') q = q.eq('expert_email', caller.email);
    else if (['requested', 'paid', 'rejected'].includes(String(req.query.status))) q = q.eq('status', String(req.query.status));
    const { data, error } = await q;
    if (error) {
      if (wdMissing(error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Withdrawals are not available yet. Please try again later.' });
      throw error;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, requests: data || [] });
  } catch (err) {
    sendServerError(res, err);
  }
});

app.post('/api/admin/withdrawals/:id', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const id = String(req.params.id || '');
    if (!/^wd-[A-Za-z0-9-]{6,80}$/.test(id)) return res.status(400).json({ success: false, error: 'Invalid request id' });
    const { action, reference, note } = req.body || {};
    if (action !== 'paid' && action !== 'rejected') return res.status(400).json({ success: false, error: "action must be 'paid' or 'rejected'" });
    const ref = String(reference || '').trim().slice(0, 120);
    if (action === 'paid' && ref.length < 3) return res.status(400).json({ success: false, error: 'Enter the bank transfer reference (UTR) before marking it paid.' });
    // Only an open request changes, and only once (two admins clicking at the same time: one wins).
    const { data: rows, error } = await supabase.from('withdrawal_requests')
      .update({ status: action, payout_reference: action === 'paid' ? ref : null, admin_note: note ? String(note).slice(0, 500) : null,
        decided_by: admin.email || 'admin', decided_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'requested').select(WD_COLUMNS);
    if (error) {
      if (wdMissing(error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Withdrawals are not available yet. Please try again later.' });
      throw error;
    }
    const row = rows && rows[0];
    if (!row) return res.status(409).json({ success: false, code: 'not_open', error: 'This request is not open any more (already paid, rejected, or unknown).' });
    let balance;
    if (action === 'rejected') {
      const refund = await applyWalletTransaction({
        id: `tx-${id}-refund`, user_id: row.expert_id || row.expert_email, user_email: row.expert_email, user_role: 'expert',
        amount: Number(row.amount), type: 'CREDIT', status: 'SUCCESS', description: `Withdrawal ${id} rejected: amount returned`,
        idempotency_key: `withdraw-refund:${id}`
      });
      balance = refund.balance;
      await supabase.from('withdrawal_requests').update({ refund_tx_id: `tx-${id}-refund` }).eq('id', id);
    }
    res.json({ success: true, request: row, ...(balance !== undefined ? { expertBalance: balance } : {}) });
  } catch (err) {
    sendServerError(res, err);
  }
});

// ============================================================
// HOURLY CHECKOUT (PDF 6.3 / E4) — slot lock + price + debit + booking in ONE database
// transaction (book_slot_and_pay, migration 20261126_02). Idempotent on bookingId.
// ============================================================
app.post('/api/bookings/checkout', rateLimit('booking', 20, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const b = req.body || {};
    const bookingId = String(b.bookingId || '').slice(0, 100);
    const slotId = String(b.slotId || '').slice(0, 100);
    if (!/^[\w-]{3,100}$/.test(bookingId) || !slotId) return res.status(400).json({ success: false, code: 'invalid', error: 'bookingId and slotId are required' });
    if (caller.role !== 'client' && caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Only client accounts can book sessions.' });
    const clientId = caller.role === 'admin' && b.clientId ? String(b.clientId) : ([...caller.ids][0] || caller.email);
    const clientEmail = caller.role === 'admin' && b.clientEmail ? String(b.clientEmail).toLowerCase() : caller.email;
    // AUTH-003: never store a placeholder; use the account's own name when the page sends none.
    let accountName = '';
    if (!b.clientName) {
      const { data: acct } = await supabase.from('users').select('full_name').eq('email', clientEmail).maybeSingle();
      accountName = acct?.full_name || '';
    }
    const { data, error } = await supabase.rpc('book_slot_and_pay', { p: {
      booking_id: bookingId, slot_id: slotId, client_id: clientId, client_email: clientEmail,
      client_name: String(b.clientName || accountName || '').slice(0, 120), topic: String(b.topic || 'Consultation').slice(0, 300),
      scheduled_start: b.scheduledStart || null, scheduled_end: b.scheduledEnd || null,
      package_type: b.packageType || 'Hourly Consultation', idempotency_key: b.idempotencyKey ? String(b.idempotencyKey).slice(0, 120) : null
    } });
    if (error) {
      if (isMissingFunction(error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Checkout is not available until migration 20261126_02 is installed.' });
      throw error;
    }
    if (data?.error) {
      const status = data.error === 'slot_taken' ? 409 : data.error === 'insufficient_funds' ? 409 : data.error === 'not_found' ? 404 : 400;
      return res.status(status).json({ success: false, code: data.error, error: data.message || (data.error === 'insufficient_funds' ? `Insufficient wallet balance (Required: ₹${data.required}, Available: ₹${data.balance}).` : data.error), balance: data.balance, required: data.required ?? data.price });
    }
    res.json({ success: true, booking: data.booking, balance: Number(data.balance), duplicate: Boolean(data.duplicate) });
  } catch (err) {
    console.error('[checkout] failed:', err.message);
    res.status(500).json({ success: false, error: 'Booking could not be completed. Nothing was charged; please try again.' });
  }
});

// Expert payout for one hourly session — credited EXACTLY once (credit_session_payout).
//  mode 'meet-link': the expert who owns the booking, when the Google Meet link is first sent.
//  mode 'disburse' : admin only ("Disburse Payout" in Session Ops); also sets payout_transferred.
app.post('/api/bookings/:id/payout', rateLimit('payout', 30, 60_000), async (req, res) => {
  try {
    const caller = await requireCaller(req, res);
    if (!caller) return;
    const mode = String((req.body || {}).mode || 'disburse');
    const id = String(req.params.id || '');
    const { data: bk } = await supabase.from('bookings').select('id, expert_id, expert_email, client_email, status, payment_status, price, value, expert_payout').eq('id', id).maybeSingle();
    if (!bk) return res.status(404).json({ success: false, code: 'not_found', error: 'Booking not found' });
    if (mode === 'disburse' && caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Only an admin can disburse payouts.' });
    if (mode !== 'disburse' && !callerOwns(caller, bk.expert_email, bk.expert_id)) return res.status(403).json({ success: false, code: 'forbidden', error: 'Not your session.' });
    // QA SEC-07: pay out only for a session the expert ACCEPTED and the client actually PAID for, and
    // never more than 85 % of what was really charged. Before, any booking that was not rejected or
    // cancelled paid 85 % of its row price — including pending, unpaid or hand-entered bookings.
    const st = normalizeBookingStatus(bk.status);
    if (!['accepted', 'confirmed', 'completed'].includes(st)) {
      return res.status(409).json({ success: false, code: 'not_payable', error: `A ${st || 'new'} session cannot be paid out yet. The expert must accept it first.` });
    }
    if (/refund/i.test(String(bk.payment_status || ''))) {
      return res.status(409).json({ success: false, code: 'not_payable', error: 'This session was refunded to the client, so there is nothing to pay out.' });
    }
    const { data: debits, error: dErr } = await supabase.from('wallet_transactions')
      .select('amount, user_email').eq('related_booking_id', id).eq('type', 'DEBIT').eq('status', 'SUCCESS');
    if (dErr) throw dErr;
    const paid = (debits || []).filter((d) => String(d.user_email || '').toLowerCase() === String(bk.client_email || '').toLowerCase())
      .reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
    if (paid <= 0) return res.status(409).json({ success: false, code: 'not_paid', error: 'The client has not paid for this session, so it cannot be paid out.' });
    const due = Number(bk.expert_payout) || Math.round((Number(bk.price) || Number(bk.value) || 0) * 0.85);
    if (due > Math.round(paid * 0.85)) {
      console.error('[payout] refused: payout', due, 'exceeds 85% of the', paid, 'actually charged for booking', id);
      return res.status(409).json({ success: false, code: 'amount_mismatch', error: 'The payout does not match what the client paid. An admin needs to check this booking.' });
    }
    const { data, error } = await supabase.rpc('credit_session_payout', { p_booking_id: id, p_mark_transferred: mode === 'disburse' });
    if (error) {
      if (isMissingFunction(error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Payouts need migration 20261126_02.' });
      throw error;
    }
    if (data?.error) return res.status(data.error === 'not_found' ? 404 : 409).json({ success: false, code: data.error, error: data.message || data.error });
    if (mode === 'disburse') {
      await supabase.from('notifications').insert({
        user_id: bk.expert_email, user_role: 'expert', target: 'expert', type: 'wallet',
        title: 'Escrow Payout Released by Admin 💳',
        message: data.credited ? `₹${Number(data.amount).toLocaleString('en-IN')} has been credited to your wallet.` : 'Your session payout was settled (it was already credited when you sent the Meet link).',
        link: 'expert', is_read: false
      }).then(() => {}, () => {});
    }
    res.json({ success: true, ...data });
  } catch (err) {
    console.error('[payout] failed:', err.message);
    res.status(500).json({ success: false, error: 'Payout failed. Nothing was credited; please try again.' });
  }
});

// ============================================================
// START SERVER
// ============================================================
// On Vercel the app runs as a serverless function (api/index.js imports it), so it must NOT
// open its own port there. Locally (`npm run server`) it listens as before.
// Unknown /api route → JSON 404 (same answer in production and in the Vite dev server, where it
// would otherwise fall through to index.html with status 200).
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, code: 'not_found', error: `No API route for ${req.method} ${req.originalUrl.split('?')[0]}` });
});

// Listen only when started directly (`node server.js` / `npm run server`). When imported — by
// api/index.js on Vercel or by the Vite dev plugin — the importer serves the requests.
const startedDirectly = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;
if (!process.env.VERCEL && startedDirectly) {
  app.listen(PORT, () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
    console.log(`✅ Supabase connected`);
    console.log(`✅ API endpoints ready`);
  });
}

// Vercel entry point (api/index.js) imports this. Before, nothing was exported, so the deployed
// /api/... routes could not work and the site silently fell back to direct Supabase calls.
export default app;
