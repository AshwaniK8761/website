// server/session.js: who is calling? (verifiable, server-side)
// ---------------------------------------------------------------------------------------------
// The app has two login paths:
//   1. its own /api/auth/login (public.users + bcrypt): we now issue a signed session token
//      ("mst1.<payload>.<hmac>") that the browser sends back as `Authorization: Bearer …`;
//   2. Supabase Auth (supabase.auth.signInWithPassword): the browser sends its Supabase
//      access token, which we verify with the Auth server (cached briefly).
// resolveCaller(req) turns either into { email, role, ids } or null. `ids` holds every id this
// person can appear under in storage paths (users.id, experts.id, experts.user_id, auth uid).
//
// Nothing here trusts client-supplied headers such as x-user-role / x-admin-token.
// ---------------------------------------------------------------------------------------------
import crypto from 'crypto';
import { supabase } from './supabaseClient.js';

const TOKEN_PREFIX = 'mst1';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
// Admin allow-list (PDF 4.4 / E13): read ONLY from the ADMIN_EMAILS environment variable
// (comma-separated). QA SEC-02: there is no built-in fallback list any more. Unset = nobody is
// an admin (fail closed); /api/health then reports ADMIN_EMAILS as a missing setting.
const DEFAULT_ADMIN_EMAILS = [];
// Single admin login: ADMIN_EMAIL (+ ADMIN_PASSWORD_HASH or ADMIN_PASSWORD, checked in
// server/authHandler.js). When ADMIN_EMAIL is set it is the ONLY admin address, and its admin
// sessions come only from that server-side check (see ADMIN_TOKEN_GEN / resolveCaller).
export function adminLoginEmail() {
  return String(process.env.ADMIN_EMAIL || '').toLowerCase().trim();
}
// Admin session tokens carry adm = ADMIN_TOKEN_GEN. Admin tokens without it (issued before the
// ADMIN_EMAIL login existed) are refused, so everybody signs in again once.
const ADMIN_TOKEN_GEN = 2;
export function adminEmailsConfigured() {
  return Boolean(adminLoginEmail() || String(process.env.ADMIN_EMAILS || '').trim());
}
// Read lazily: ES-module imports run before server.js calls dotenv.config(), so the variable
// may not be loaded yet when this file is first evaluated.
let adminEmailsCache = null;
let adminEmailsSource = null;
function adminEmails() {
  const raw = adminLoginEmail() || process.env.ADMIN_EMAILS || '';
  if (adminEmailsCache && adminEmailsSource === raw) return adminEmailsCache;
  const list = raw.trim() ? raw.split(',') : DEFAULT_ADMIN_EMAILS;
  adminEmailsCache = new Set(list.map((e) => String(e).toLowerCase().trim()).filter(Boolean));
  adminEmailsSource = raw;
  return adminEmailsCache;
}

// SESSION_SECRET if set; otherwise derived from the service-role key (server-only secret).
// Rotating either one signs everybody out, which is the intended effect of a key rotation.
function secret() {
  const base = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base) throw new Error('[session] No SESSION_SECRET or SUPABASE_SERVICE_ROLE_KEY available');
  return crypto.createHmac('sha256', base).update('mentora-session-v1').digest();
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data) => b64url(crypto.createHmac('sha256', secret()).update(data).digest());

export function isAdminEmail(email = '') {
  return adminEmails().has(String(email).toLowerCase().trim());
}

/** Signed session token for a user who just proved their password on the server. */
export function issueSessionToken({ id, email, role, tv = 0 }) {
  const now = Math.floor(Date.now() / 1000);
  const cleanEmail = String(email || '').toLowerCase().trim();
  const isAdmin = isAdminEmail(cleanEmail);
  const payload = {
    sub: String(id || ''),
    email: cleanEmail,
    // only the server's admin check grants admin; a stored role 'admin' alone never does
    role: isAdmin ? 'admin' : (String(role || 'client') === 'admin' ? 'client' : String(role || 'client')),
    ...(isAdmin ? { adm: ADMIN_TOKEN_GEN } : {}),
    tv: Number(tv) || 0, // users.token_version at issue time; bumping it revokes this token
    iat: now,
    exp: now + SESSION_TTL_SECONDS
  };
  const body = b64url(JSON.stringify(payload));
  return `${TOKEN_PREFIX}.${body}.${sign(`${TOKEN_PREFIX}.${body}`)}`;
}

/** Returns the payload of a valid, unexpired session token, else null. */
export function verifySessionToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;
  const expected = sign(`${parts[0]}.${parts[1]}`);
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// Small per-instance caches (serverless instances are short-lived; entries expire anyway).
const supabaseTokenCache = new Map(); // access token -> { value, expiresAt }
const identityCache = new Map();      // email -> { value, expiresAt }
const CACHE_MS = 5 * 60 * 1000;

function cacheGet(map, key) {
  const hit = map.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  map.delete(key);
  return undefined;
}
function cacheSet(map, key, value) {
  if (map.size > 500) map.clear();
  map.set(key, { value, expiresAt: Date.now() + CACHE_MS });
}

/** Every id this email can own storage folders under, plus its role from public.users. */
async function identityForEmail(email) {
  const cached = cacheGet(identityCache, email);
  if (cached) return cached;
  const [u0, e] = await Promise.all([
    supabase.from('users').select('id, role, token_version, full_name').eq('email', email).maybeSingle(),
    supabase.from('experts').select('id, user_id, name').eq('email', email).maybeSingle()
  ]);
  // token_version exists after migration 20261126_01; before that, fall back to the old columns
  const u = u0.error ? await supabase.from('users').select('id, role').eq('email', email).maybeSingle() : u0;
  const ids = new Set();
  if (u.data?.id) ids.add(String(u.data.id));
  if (e.data?.id) ids.add(String(e.data.id));
  if (e.data?.user_id) ids.add(String(e.data.user_id));
  // display names: the portals still key some KV queues by name (e.g. expert_requests_<name>)
  const names = new Set([u.data?.full_name, e.data?.name].map((n) => String(n || '').toLowerCase().trim()).filter(Boolean));
  const value = { ids, names, dbRole: u.data?.role || (e.data ? 'expert' : null), tv: Number(u.data?.token_version) || 0, userId: u.data?.id ? String(u.data.id) : null };
  cacheSet(identityCache, email, value);
  return value;
}

/** users.token_version for this e-mail (0 when unknown). */
export async function currentTokenVersion(email) {
  try { return (await identityForEmail(String(email || '').toLowerCase().trim())).tv || 0; } catch { return 0; }
}
/** Drop the cached identity so a revocation applies immediately on this instance. */
export function forgetIdentity(email) {
  const e = String(email || '').toLowerCase().trim();
  identityCache.delete(e);
  tokenVersionCache.delete(e);
}

// SEC-20: sign-out bumps users.token_version. Other server instances keep the identity cached for
// 5 minutes, so the version alone is re-read after TV_CACHE_MS: a signed-out token stops working on
// EVERY instance within 20 s (one tiny indexed read per user per instance per 20 s).
const tokenVersionCache = new Map(); // email -> { value, expiresAt }
const TV_CACHE_MS = Math.max(1000, Number(process.env.TOKEN_VERSION_CACHE_MS) || 20_000);
async function freshTokenVersion(email, fallback) {
  const hit = tokenVersionCache.get(email);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const { data, error } = await supabase.from('users').select('token_version').eq('email', email).maybeSingle();
  const value = error ? fallback : Number(data?.token_version) || 0;
  if (tokenVersionCache.size > 2000) tokenVersionCache.clear();
  tokenVersionCache.set(email, { value, expiresAt: Date.now() + TV_CACHE_MS });
  return value;
}

/**
 * Who is calling? Reads `Authorization: Bearer <token>` only.
 * Returns { email, role, ids: Set<string>, names: Set<string>, via } or null when there is no valid credential.
 */
export async function resolveCaller(req) {
  const header = String(req.headers?.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;

  let email = '';
  let role = '';
  const extraIds = [];
  let via = '';

  const own = verifySessionToken(token);
  if (own) {
    email = own.email;
    role = own.role;
    if (own.sub) extraIds.push(own.sub);
    via = 'session';
  } else if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    let user = cacheGet(supabaseTokenCache, token);
    if (user === undefined) {
      const { data, error } = await supabase.auth.getUser(token);
      user = error ? null : data?.user || null;
      cacheSet(supabaseTokenCache, token, user);
    }
    if (!user?.email) return null;
    email = String(user.email).toLowerCase().trim();
    extraIds.push(String(user.id));
    via = 'supabase-auth';
  } else {
    return null;
  }

  // ADMIN_EMAIL set: the admin address signs in ONLY through the server-side ADMIN_EMAIL /
  // ADMIN_PASSWORD check, so a Supabase Auth login for it, or an admin token from before that
  // check existed, is refused.
  const envAdmin = Boolean(adminLoginEmail()) && isAdminEmail(email);
  if (envAdmin && (via !== 'session' || own.role !== 'admin' || own.adm !== ADMIN_TOKEN_GEN)) return null;

  const identity = await identityForEmail(email);
  // admin-logout / password change bump users.token_version: older signed tokens stop working
  if (via === 'session') {
    if (!identity.userId && !envAdmin) return null;
    const tv = Math.max(identity.tv || 0, await freshTokenVersion(email, identity.tv || 0));
    if (tv > (Number(own?.tv) || 0)) return null;
  }
  // QA SEC-09: a Supabase Auth login proves only that someone controls THAT Auth user. If the
  // app already has an account (users row) for the e-mail under a different id, the Auth user is
  // not that account (e.g. a sign-up made with the public anon key) and is refused. Without an
  // app account, the Auth user is an ordinary client: never admin, never someone else's ids.
  if (via === 'supabase-auth') {
    const authId = extraIds[0];
    if (identity.userId && identity.userId !== authId) return null;
    if (!identity.userId) return { email, role: 'client', ids: new Set([authId]), names: new Set(), via };
  }
  const ids = new Set([...identity.ids, ...extraIds]);
  const finalRole = isAdminEmail(email) ? 'admin' : identity.dbRole === 'expert' ? 'expert' : 'client';
  return { email, role: finalRole, ids, names: identity.names || new Set(), via };
}

// Storage paths look like "<owner-id>/<doc-type>/<file>.pdf". Only plain path segments allowed.
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,150}$/;
export function parseOwnedStoragePath(filePath) {
  const p = String(filePath || '');
  if (!p || p.length > 400 || p.startsWith('/') || p.includes('\\')) return null;
  const segments = p.split('/');
  if (segments.length < 2 || segments.length > 4) return null;
  if (!segments.every((s) => SEGMENT.test(s) && s !== '.' && s !== '..' && !s.includes('..'))) return null;
  return { owner: segments[0], path: p };
}
