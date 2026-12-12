import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { supabase } from './supabaseClient.js';
import { issueSessionToken, isAdminEmail, adminLoginEmail, resolveCaller, currentTokenVersion, forgetIdentity } from './session.js';
import { applyWalletTransaction, isDemoMode } from './egressHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Native bcrypt hashes on the libuv thread pool, so sign-ins no longer queue behind each other on
// the event loop (bcryptjs: ~300 ms of main-thread CPU each). Same $2b$ format and cost factors, so
// every existing hash keeps working; bcryptjs stays as the fallback if the native module can't load.
const bcrypt = await import('bcrypt').then((m) => m.default, async (err) => {
  console.warn('[auth] native bcrypt unavailable, using bcryptjs:', err?.message);
  return (await import('bcryptjs')).default;
});

// Admin allow-list: one source of truth in server/session.js (ADMIN_EMAILS env variable,
// PDF 4.4 / E13). Role "admin" is only ever granted by the server comparing the e-mail.

/** PDF 4.2: an expert's base rate is clamped to 0–1000 on the server (600 when not given). */
function clampBaseRate(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 600;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 600;
  return Math.min(1000, Math.max(0, Math.round(n)));
}

/** PDF 4.2 / 7.5: project review price is 0–2000, default 1500. */
function clampProjectRate(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 1500;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1500;
  return Math.min(2000, Math.max(0, Math.round(n)));
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') {
      resolve(req.body);
      return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

function publicUser(user, extras = {}) {
  const name = user.full_name || user.fullName || user.name || extras.name || '';
  const role = user.role || extras.role || 'client';
  const token = role === 'admin' ? (extras.token || crypto.randomBytes(24).toString('hex')) : extras.token;
  const isVerified = Boolean(user.verified === true || extras.verified === true || user.is_verified === true || extras.is_verified === true);
  const status = isVerified ? 'approved' : (user.verificationStatus || extras.verificationStatus || 'pending');
  return {
    id: user.id || extras.id,
    email: user.email,
    role,
    name,
    full_name: name,
    phone: user.phone || extras.phone || '',
    company: user.company || extras.company || '',
    title: user.title || extras.title || '',
    field: user.field || extras.field || '',
    bio: user.bio || extras.bio || '',
    years: extras.years ?? user.years ?? 0,
    baseRate: extras.baseRate ?? user.baseRate ?? 600,
    projectRate: extras.projectRate ?? user.projectRate ?? 1500,
    verified: isVerified,
    is_verified: isVerified,
    verificationStatus: status,
    token
  };
}

function loginPayload(user, extras = {}, tv = 0) {
  const mapped = publicUser(user, extras);
  // Verifiable session (see server/session.js). Only issued after the password was checked.
  const sessionToken = issueSessionToken({ id: mapped.id, email: mapped.email, role: mapped.role, tv });
  if (mapped.role === 'admin') mapped.token = sessionToken; // admin_token in the browser = verifiable
  return {
    success: true,
    message: 'Authenticated successfully.',
    user: mapped,
    token: mapped.token || null,
    sessionToken
  };
}

/** Response body for a brand-new account (password was just set by this request). */
function registeredPayload(record) {
  const mapped = publicUser(record, record);
  const sessionToken = issueSessionToken({ id: mapped.id, email: mapped.email, role: mapped.role });
  if (mapped.role === 'admin') mapped.token = sessionToken;
  return {
    success: true,
    message: 'Account registered successfully.',
    user: mapped,
    token: mapped.token || null,
    sessionToken
  };
}

async function passwordsMatch(password, user) {
  if (!user) return false;
  if (user.password_hash) return bcrypt.compare(password, user.password_hash);
  if (user.password) {
    if (String(user.password).startsWith('$2')) return bcrypt.compare(password, user.password);
    return user.password === password;
  }
  return false;
}

/** Password rule shared by register, reset and change-password (QA AUTH-001). */
export const PASSWORD_MIN_LENGTH = 8;
export function passwordPolicyError(pw) {
  const p = String(pw || '');
  if (p.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (p.length > 128) return 'Password must be at most 128 characters.';
  // QA AUTH-001: one character repeated (e.g. "aaaaaaaa") or a well-known weak start.
  if (/^(.)\1+$/s.test(p) || /^(12345678|password|qwerty|11111111|abcdefgh|iloveyou)/i.test(p)) return 'This password is too easy to guess. Please choose another one.';
  // Control characters (newline, tab, NUL…) cannot be typed in the form; refuse them.
  if (/[\u0000-\u001f\u007f]/.test(p)) return 'The password contains characters that are not allowed.';
  return null;
}

/**
 * QA SEC-01 / SEC-05: one strict e-mail rule for register, login and profile. Plain addresses
 * only: no spaces, commas, quotes or brackets (those broke PostgREST filters and let a crafted
 * address read other people's bookings).
 */
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/;
export function isValidEmail(e) {
  const s = String(e || '');
  return s.length >= 6 && s.length <= 254 && !s.includes('..') && EMAIL_RE.test(s);
}

// QA AUTH-004: the version of the Terms/Privacy pages a new account accepts. Must equal the
// "Last updated" date in src/components/LegalPage.tsx (UPDATED); test_phase2 checks they match.
export const TERMS_VERSION = '8 December 2026';
const isMissingConsentColumn = (err) => {
  const text = `${err?.code || ''} ${err?.message || ''}`;
  return /42703|PGRST204/.test(text) && /terms_(accepted_at|version)/.test(text);
};

async function registerUser(payload) {
  const email = String(payload.email || '').toLowerCase().trim();
  const password = String(payload.password || '');
  let fullName = payload.fullName || payload.full_name || payload.name || '';
  const phone = String(payload.phone || '').trim();
  let role = String(payload.role || 'client').toLowerCase();
  // PDF 4.4: normal accounts cannot register as admin — a requested 'admin' role is downgraded.
  // QA SEC-02: an allow-listed admin e-mail is NOT turned into an admin by public sign-up any
  // more (nobody proves they own the address). Admin accounts are created by the owner with
  // scripts/setAdminPassword.js; see the refusal after the duplicate check below.
  if (role === 'admin') role = 'client';
  const adminAddress = isAdminEmail(email);
  const baseRate = clampBaseRate(payload.baseRate);
  const projectRate = clampProjectRate(payload.projectRate);

  if (!email || !password) {
    return { status: 400, body: { success: false, error: 'Email and password are required', message: 'Email and password are required.' } };
  }
  if (!isValidEmail(email)) {
    return { status: 400, body: { success: false, error: 'Please enter a valid email address.', message: 'Please enter a valid email address.' } };
  }
  if (!['expert', 'client'].includes(role)) {
    return { status: 400, body: { success: false, error: 'Invalid role', message: 'Invalid role selected.' } };
  }
  // QA AUTH-001: same password rule everywhere (register, reset, change): 8–128 characters.
  const pwError = passwordPolicyError(password);
  if (pwError) return { status: 400, body: { success: false, error: pwError, message: pwError } };
  // QA AUTH-003: a real name is required; no placeholder identity is ever stored.
  const cleanName = String(fullName || '').trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return { status: 400, body: { success: false, error: 'Please enter your full name (2–80 characters).', message: 'Please enter your full name (2–80 characters).' } };
  }
  fullName = cleanName;

  // QA AUTH-004: the same rules as the sign-up form, enforced here too (the browser checks can be
  // skipped by calling the API directly). Phone: a 10-digit Indian mobile number, optional +91.
  const phoneDigits = phone.replace(/\D/g, '');
  if (!/^(?:91)?[6-9]\d{9}$/.test(phoneDigits)) {
    const m = 'Please enter a valid 10-digit Indian mobile number (optionally with +91).';
    return { status: 400, body: { success: false, code: 'invalid_phone', error: m, message: m } };
  }
  if (role === 'expert') {
    const title = String(payload.title || '').trim();
    if (title.length < 2 || title.length > 120) {
      const m = 'Please enter your executive title (2–120 characters).';
      return { status: 400, body: { success: false, code: 'invalid_title', error: m, message: m } };
    }
    const yearsRaw = payload.years;
    const years = Number(yearsRaw);
    if (yearsRaw === undefined || yearsRaw === null || yearsRaw === '' || !Number.isFinite(years) || years < 0 || years > 60) {
      const m = 'Experience must be between 0 and 60 years.';
      return { status: 400, body: { success: false, code: 'invalid_years', error: m, message: m } };
    }
  }
  // Consent: the sign-up form sends acceptedTermsAt (older clients / scripts: acceptedTerms: true).
  // Only the fact of consent is taken from the request; the stored time is the server's.
  const consent = payload.acceptedTerms === true || (typeof payload.acceptedTermsAt === 'string' && !Number.isNaN(Date.parse(payload.acceptedTermsAt)));
  if (!consent) {
    const m = 'Please accept the Terms of Service and Privacy Policy to create an account.';
    return { status: 400, body: { success: false, code: 'terms_required', error: m, message: m } };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  // QA SEC-01: the account id is ALWAYS made by the server (never taken from the request body),
  // so nobody can register "into" another person's id and receive a session for it.
  const localRecord = {
    id: crypto.randomUUID(),
    email,
    password_hash: passwordHash,
    name: cleanName,
    full_name: cleanName,
    role,
    phone,
    company: payload.company || '',
    title: String(payload.title || '').trim().slice(0, 120),
    field: payload.field || (role === 'expert' ? 'Finance & Taxation' : ''),
    bio: String(payload.bio || '').trim().slice(0, 2000),
    years: Number(payload.years) || 0,
    baseRate: baseRate,
    projectRate: projectRate,
    verified: false,
    is_verified: false,
    verificationStatus: 'pending',
    createdAt: new Date().toISOString()
  };

  // Duplicate check against the real users table only (db.json is no longer an account store).
  // 1b. SECURITY: check the REAL users table too. db.json is only a local snapshot (on Vercel
  // it is the copy bundled at build time), so an email registered after that snapshot used to
  // reach the users.upsert(onConflict: 'email') below and OVERWRITE that person's
  // password_hash and role, i.e. anyone could take over any account (admin emails included).
  // Now an existing email behaves exactly like the local check above: correct password →
  // log in; anything else → 409. The upsert below only ever runs for new emails.
  {
    const { data: existingRemote, error: existingErr } = await supabase
      .from('users')
      .select(LOGIN_USER_COLUMNS)
      .eq('email', email)
      .maybeSingle();
    if (existingErr) {
      // Can't tell whether the account exists → refuse rather than risk overwriting it.
      return { status: 503, body: { success: false, error: 'Registration temporarily unavailable', message: 'Please try again in a moment.' } };
    }
    if (existingRemote) {
      // PDF 4.1 / E2: an existing e-mail is always HTTP 409 (sign in instead). It is never
      // overwritten and never logged in from the sign-up form.
      return {
        status: 409,
        body: {
          success: false,
          error: 'User already exists',
          message: 'An account with this email address is already registered. Please sign in with your password.'
        }
      };
    }
    if (adminAddress) {
      return {
        status: 403,
        body: {
          success: false,
          code: 'admin_signup_disabled',
          error: 'Admin accounts cannot be created through sign-up.',
          message: 'Admin accounts are set up by the site owner. Please contact support if you need access.'
        }
      };
    }
  }

  // 2. Check Supabase Auth and remote database
  let authUserId = null;
  try {
    const { data: authCreated, error: authCreateErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, role, phone }
    });
    if (authCreated?.user?.id) {
      authUserId = authCreated.user.id;
      localRecord.id = authUserId;
      localRecord.user_id = authUserId;
    } else if (authCreateErr && /already|exists|registered/i.test(String(authCreateErr.message || ''))) {
      // QA SEC-01: the address already has a Supabase Auth login (older accounts). Never create a
      // second account next to it: the owner of that login signs in instead.
      return { status: 409, body: { success: false, error: 'User already exists', message: 'An account with this email address is already registered. Please sign in with your password.' } };
    } else if (authCreateErr) {
      // Supabase Auth unavailable: the account still works with the app's own sign-in, under the
      // server-made id above.
      console.warn('[auth] Supabase Auth user not created:', authCreateErr.message);
    }
  } catch (authErr) {
    console.warn('[auth] Supabase Auth user not created:', authErr.message);
  }
  const undoAuthUser = async () => {
    if (!authUserId) return;
    try { await supabase.auth.admin.deleteUser(authUserId); } catch { /* best effort */ }
  };

  // 1. users row first (experts.user_id references it). INSERT, never upsert: an existing row is
  //    never overwritten. If it cannot be written, NO session is issued (QA SEC-01).
  const userRow = {
    id: localRecord.id,
    email,
    password_hash: passwordHash,
    full_name: fullName,
    role,
    phone: phone || null,
    company: String(payload.company || '').slice(0, 200) || null,
    is_verified: false,
    // QA AUTH-004 (migration 09): when and which legal version was accepted
    terms_accepted_at: new Date().toISOString(),
    terms_version: TERMS_VERSION
  };
  let { error: sbUserError } = await supabase.from('users').insert(userRow);
  if (sbUserError && isMissingConsentColumn(sbUserError)) {
    // Migration 09 not applied yet: still create the account (consent was checked above), but say
    // loudly that it is not being recorded, so this cannot go unnoticed.
    console.error('[auth] users.terms_accepted_at missing: run supabase/migrations/20261208_09_users_terms_consent.sql; consent is NOT being stored');
    const { terms_accepted_at: _a, terms_version: _v, ...withoutConsent } = userRow;
    ({ error: sbUserError } = await supabase.from('users').insert(withoutConsent));
  }
  if (sbUserError) {
    await undoAuthUser();
    if (sbUserError.code === '23505') {
      return { status: 409, body: { success: false, error: 'User already exists', message: 'An account with this email address is already registered. Please sign in with your password.' } };
    }
    console.error('[auth] users insert failed:', sbUserError.message);
    return { status: 503, body: { success: false, error: 'Registration temporarily unavailable', message: 'We could not create your account right now. Please try again in a few minutes.' } };
  }
  const userRowCreated = true;

  try {
    if (role === 'expert') {
      const expertRecord = {
        id: localRecord.id,
        user_id: localRecord.id,
        name: fullName,
        field: payload.field || 'Finance & Taxation',
        years_of_experience: Number(payload.years) || 0,
        years: Number(payload.years) || 0,
        company: payload.company || '',
        base_rate: baseRate,
        baseRate: baseRate,
        admin_markup: 150,
        adminMarkup: 150,
        rate: baseRate + 150,
        project_rate: projectRate,
        projectRate: projectRate,
        rating: 0,
        total_sessions: 0,
        sessions: 0,
        verified: false,
        is_verified: false,
        verificationStatus: 'pending',
        initials: fullName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) || 'EX',
        title: String(payload.title || '').trim().slice(0, 120),
        phone: phone || '',
        email,
        bio: payload.bio || '',
        skills: [payload.field || 'Finance & Taxation'],
        documents: {
          status: 'pending',
          verificationStatus: 'pending',
          items: {}
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      const pendingRecord = {
        id: localRecord.id,
        expertId: localRecord.id,
        name: fullName,
        email,
        phone: phone || '',
        field: payload.field || 'Finance & Taxation',
        company: payload.company || '',
        title: String(payload.title || '').trim().slice(0, 120),
        years: Number(payload.years) || 0,
        baseRate: baseRate,
        projectRate: projectRate,
        bio: payload.bio || '',
        status: 'Pending Audit',
        verificationStatus: 'pending',
        verified: false,
        is_verified: false,
        submittedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        documents: {}
      };


      {
        const targetUserId = userRowCreated ? localRecord.id : null;
        // QA SEC-01: INSERT (not upsert on id) — an existing expert row can never be overwritten.
        const { error: sbExpError } = await supabase.from('experts').insert({
          id: localRecord.id,
          user_id: targetUserId,
          name: fullName,
          field: payload.field || 'Finance & Taxation',
          years_of_experience: Number(payload.years) || 0,
          base_rate: baseRate,
          admin_markup: 150,
          rate: baseRate + 150,
          project_rate: projectRate,
          rating: 0,
          total_sessions: 0,
          verified: false,
          initials: fullName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) || 'EX',
          title: String(payload.title || '').trim().slice(0, 120),
          phone: phone || null,
          email,
          bio: payload.bio || '',
          skills: [payload.field || 'Finance & Taxation'],
          documents: {
            status: 'pending',
            verificationStatus: 'pending',
            is_verified: false,
            company: payload.company || '',
            items: {}
          }
        });
        if (sbExpError) {
          // Without its experts row the account would be a broken expert: undo and report.
          console.error('[auth] experts insert failed:', sbExpError.message);
          await supabase.from('users').delete().eq('id', localRecord.id);
          await undoAuthUser();
          return { status: 503, body: { success: false, error: 'Registration temporarily unavailable', message: 'We could not create your account right now. Please try again in a few minutes.' } };
        }
      }
    }

    // PDF 4.1 sample wallet, only in DEMO_MODE (never production): once per account, labelled.
    if (isDemoMode() && (localRecord.role || 'client') === 'client') {
      try {
        await applyWalletTransaction({ user_id: localRecord.id, user_email: localRecord.email, user_role: 'client', amount: 25000, type: 'CREDIT',
          description: 'DEMO MODE sample wallet credit (not real money)', idempotency_key: `demo-wallet:${String(localRecord.email).toLowerCase()}` });
      } catch (e) { console.warn('[AUTH] demo wallet credit failed:', e.message); }
    }
    return { status: 200, body: registeredPayload(localRecord) };
  } catch (err) {
    return { status: 200, body: registeredPayload(localRecord) };
  }
}

// Columns login needs. Expert: what publicUser() reads from `extras` + `verified`.
// User: identity, role, profile fields and password_hash (compared on the server, never sent).
const LOGIN_EXPERT_COLUMNS = 'id, name, phone, title, field, bio, verified';
const LOGIN_USER_COLUMNS = 'id, email, password_hash, full_name, role, phone, bio, is_verified';

/**
 * PDF 4.3 step 4: "lastLogin saved". Fire-and-forget, so it never delays or fails the login.
 * Column users.last_login is added by supabase/workflow-fixes/01_users_last_login.sql; until that
 * SQL is run the update just returns an error that is ignored. (db.json is deliberately not
 * rewritten here: it is ~3 MB and would slow every login.)
 */
function recordLastLogin(email) {
  supabase.from('users').update({ last_login: new Date().toISOString() }).eq('email', email).then(() => {}, () => {});
}

/** Revokes every signed session of this account (users.token_version + 1). Returns the new version. */
async function bumpTokenVersion(email) {
  const cur = await currentTokenVersion(email);
  const next = cur + 1;
  const { error } = await supabase.from('users').update({ token_version: next }).eq('email', email);
  if (error) console.warn('[auth] token_version not saved (run migration 20261126_01):', error.message);
  forgetIdentity(email);
  return error ? cur : next;
}

/**
 * Sets a new password in BOTH places sign-in checks (users.password_hash with bcrypt salt 12,
 * and Supabase Auth), then signs out every other session. Returns the new token version.
 */
async function setPasswordEverywhere(email, newPassword) {
  const password_hash = await bcrypt.hash(newPassword, 12);
  const { data, error } = await supabase.from('users').update({ password_hash }).eq('email', email).select('id');
  if (error) throw error;
  const id = data?.[0]?.id;
  if (id) { try { await supabase.auth.admin.updateUserById(id, { password: newPassword }); } catch { /* not a Supabase Auth user */ } }
  return bumpTokenVersion(email);
}

/** PDF 4.3 step 3: a legacy plain-text password in users.password_hash is replaced by a bcrypt hash. */
async function upgradeLegacyPassword(user, password) {
  if (!user?.password_hash || String(user.password_hash).startsWith('$2')) return;
  try {
    const password_hash = await bcrypt.hash(password, 10);
    await supabase.from('users').update({ password_hash }).eq('email', user.email);
  } catch (err) { console.warn('[auth] legacy password upgrade failed:', err?.message); }
}

/** The one generic answer for every refused admin sign-in (never says which field was wrong). */
const INVALID_LOGIN = { success: false, error: 'Invalid email or password.', message: 'Invalid email or password.' };

/**
 * ADMIN_PASSWORD_HASH (bcrypt, preferred) or ADMIN_PASSWORD from the server environment.
 * The password must match exactly (no trimming). Not configured = never matches (fail closed).
 */
async function adminPasswordMatches(password) {
  const hash = String(process.env.ADMIN_PASSWORD_HASH || '').trim();
  if (hash) return hash.startsWith('$2') ? bcrypt.compare(password, hash) : false;
  const plain = process.env.ADMIN_PASSWORD;
  if (!plain) return false;
  const a = crypto.createHash('sha256').update(String(password)).digest();
  const b = crypto.createHash('sha256').update(String(plain)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Admin sign-in: e-mail AND password are checked together against ADMIN_EMAIL and
 * ADMIN_PASSWORD(_HASH). The database / Supabase Auth password of this address is never used.
 * Wrong password → 401 with the generic message, and no token is issued.
 */
async function loginAdmin(email, password) {
  if (!(await adminPasswordMatches(password))) return { status: 401, body: INVALID_LOGIN };
  // users row (if any): its id/token_version let logout revoke the session; it is not required.
  const { data: row } = await supabase.from('users').select('id, email, full_name, phone, bio').eq('email', email).maybeSingle();
  return { status: 200, body: loginPayload({ ...(row || {}), email, full_name: row?.full_name || 'Admin', role: 'admin', is_verified: true }, {}, await currentTokenVersion(email)) };
}

/**
 * Login (PDF 4.3 / E2). Supabase public.users is the ONLY source of truth. The old fallback to
 * the users copy inside db.json was removed: that file is bundled into every deployment, so a
 * deleted account or an old password kept working through it.
 */
async function loginUser(payload) {
  const email = String(payload.email || '').toLowerCase().trim();
  const password = String(payload.password || '');
  if (!email || !password) {
    return { status: 400, body: { success: false, error: 'Email and password are required', message: 'Email and password are required' } };
  }
  if (adminLoginEmail() && email === adminLoginEmail()) return loginAdmin(email, password);
  // both lookups in one round trip, slim columns (the experts row can carry large documents JSON)
  const [expertRes, userRes] = await Promise.all([
    supabase.from('experts').select(LOGIN_EXPERT_COLUMNS).eq('email', email).maybeSingle(),
    supabase.from('users').select(LOGIN_USER_COLUMNS).eq('email', email).maybeSingle()
  ]);
  if (userRes.error) {
    console.error('[auth] login lookup failed:', userRes.error.message);
    return { status: 503, body: { success: false, error: 'Sign-in is temporarily unavailable. Please try again.', message: 'Sign-in is temporarily unavailable. Please try again.' } };
  }
  const user = userRes.data;
  if (!user) {
    return { status: 401, body: { success: false, error: 'Invalid credentials', message: 'Invalid credentials' } };
  }
  const hash = String(user.password_hash || '');
  const valid = hash.startsWith('$2')
    ? await bcrypt.compare(password, hash)
    : (hash.length > 0 && hash.length === password.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(password)));
  if (!valid) {
    return { status: 401, body: { success: false, error: 'Invalid credentials', message: 'Invalid credentials' } };
  }
  await upgradeLegacyPassword(user, password);
  const supaExpert = expertRes.data || null;
  const extras = { ...(supaExpert || {}) };
  if (supaExpert?.verified === true) {
    Object.assign(user, { verified: true, is_verified: true, verificationStatus: 'approved' });
    Object.assign(extras, { verified: true, is_verified: true, verificationStatus: 'approved' });
  }
  const mappedRole = isAdminEmail(email) ? 'admin' : (user.role === 'admin' ? 'client' : user.role);
  recordLastLogin(email);
  return { status: 200, body: loginPayload({ ...user, role: mappedRole }, extras, await currentTokenVersion(email)) };
}

export async function handleApiMiddleware(req, res, next) {
  const pathname = String(req.url || '').split('?')[0];
  if (!pathname.startsWith('/api/auth')) {
    next();
    return;
  }

  try {
    // QA SEC-04: exact paths only. '/api/auth' and '…/x/register' used to be aliases that the
    // rate limiter and the account lockout (mounted on these two exact paths) never saw.
    if (req.method === 'POST' && pathname === '/api/auth/register') {
      const payload = await readBody(req);
      const result = await registerUser(payload);
      sendJson(res, result.status, result.body);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const payload = await readBody(req);
      const result = await loginUser(payload);
      sendJson(res, result.status, result.body);
      return;
    }

    // PDF 4.5: PUT|PATCH /api/auth/profile — profile auto-save. The caller is identified from
    // their signed session (never from the body), and only their own users row is updated.
    if ((req.method === 'PUT' || req.method === 'PATCH') && pathname === '/api/auth/profile') {
      const caller = await resolveCaller(req);
      if (!caller?.email) {
        sendJson(res, 401, { success: false, error: 'Sign in again to save your profile.' });
        return;
      }
      const payload = await readBody(req);
      const patch = {};
      const fullName = String(payload.name ?? payload.full_name ?? '').trim();
      if (fullName) patch.full_name = fullName.slice(0, 200);
      if (payload.phone !== undefined) {
        const phone = String(payload.phone || '').trim();
        if (phone && phone.replace(/\D/g, '').length < 8) {
          sendJson(res, 400, { success: false, error: 'Please enter a valid phone number (at least 8 digits).' });
          return;
        }
        patch.phone = phone || null;
      }
      if (payload.bio !== undefined) patch.bio = String(payload.bio || '').slice(0, 2000);
      if (payload.company !== undefined) patch.company = String(payload.company || '').slice(0, 200) || null;
      if (Object.keys(patch).length === 0) {
        sendJson(res, 400, { success: false, error: 'Nothing to update' });
        return;
      }
      patch.updated_at = new Date().toISOString();
      const { error } = await supabase.from('users').update(patch).eq('email', caller.email);
      if (error) {
        console.error('[auth/profile] update failed:', error.message);
        sendJson(res, 500, { success: false, error: 'Could not save your profile. Please try again.' });
        return;
      }
      sendJson(res, 200, { success: true, message: 'Profile saved.' });
      return;
    }

    // PDF 3 / E13: GET /api/auth/verify-admin — the admin guard asks the SERVER on every load
    // whether the stored admin token is valid. Valid = either
    //  - a signed, unexpired app session token (server/session.js, "mst1."), or
    //  - a Supabase Auth access token (admins who signed in through Supabase Auth store that
    //    token as admin_token, App.tsx sign-in flow), checked with Supabase,
    // and in both cases the e-mail must be on the admin allow-list.
    if (req.method === 'GET' && pathname === '/api/auth/verify-admin') {
      const authHeader = String(req.headers['authorization'] || '');
      const bearer = /^bearer\s+/i.test(authHeader) ? authHeader.replace(/^bearer\s+/i, '').trim() : '';
      const headerToken = String(req.headers['x-admin-token'] || '').trim();
      let authenticated = false;
      for (const token of [headerToken, bearer]) {
        if (!token || authenticated) continue;
        // resolveCaller applies every session rule (signature, expiry, sign-out revocation, and
        // the ADMIN_EMAIL-only admin login), so a stale or forged token never opens the admin page.
        try {
          const caller = await resolveCaller({ headers: { authorization: `Bearer ${token}` } });
          authenticated = Boolean(caller && caller.role === 'admin' && isAdminEmail(caller.email));
        } catch {
          // Supabase unreachable: treat as not verified for this token.
        }
      }
      res.setHeader('Cache-Control', 'no-store');
      sendJson(res, 200, { success: true, authenticated });
      return;
    }

    // ---- GET /api/auth/me: profile + fresh API session for the signed-in caller -------------
    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const caller = await resolveCaller(req);
      if (!caller?.email) { sendJson(res, 401, { success: false, error: 'Not signed in' }); return; }
      const [u, e] = await Promise.all([
        supabase.from('users').select('id, email, full_name, role, phone, bio, is_verified').eq('email', caller.email).maybeSingle(),
        supabase.from('experts').select('id, name, title, field, phone, bio, verified').eq('email', caller.email).maybeSingle()
      ]);
      if (!u.data && !e.data) { sendJson(res, 404, { success: false, error: 'Account not found. MUST REGISTER FIRST.' }); return; }
      const role = caller.role === 'admin' ? 'admin' : (u.data?.role || (e.data ? 'expert' : 'client'));
      res.setHeader('Cache-Control', 'no-store');
      sendJson(res, 200, loginPayload({ ...(u.data || { email: caller.email }), role }, e.data || {}, await currentTokenVersion(caller.email)));
      return;
    }

    // ---- PDF 4.5: POST /api/auth/forgot-password --------------------------------------------
    // Stores only the SHA-256 of a random token (30 min, single use). The raw token is e-mailed
    // when SMTP is configured; it is returned in the response ONLY outside production (testing).
    // The reply is identical whether or not the e-mail exists (no account enumeration).
    if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
      const { email: rawEmail } = await readBody(req);
      const email = String(rawEmail || '').toLowerCase().trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { sendJson(res, 400, { success: false, error: 'Enter a valid e-mail address.' }); return; }
      const generic = { success: true, message: 'If an account exists for this e-mail, a reset link has been sent. It is valid for 30 minutes.' };
      const { data: u } = await supabase.from('users').select('id').eq('email', email).maybeSingle();
      if (!u) { sendJson(res, 200, generic); return; }
      const raw = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(raw).digest('hex');
      const { error } = await supabase.from('password_reset_tokens').insert({ token_hash: tokenHash, email, expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString() });
      if (error) { console.error('[auth] reset token store failed:', error.message); sendJson(res, 503, { success: false, error: 'Password reset is temporarily unavailable.' }); return; }
      let emailed = false;
      // only when SMTP is configured: the module's "simulated" path would print the token into server logs
      if (process.env.SMTP_USER && process.env.SMTP_PASSWORD) try { const mod = await import('./password-reset/shared/emailService.js'); emailed = Boolean((await mod.sendResetEmail(email, raw))?.sent); } catch { emailed = false; }
      const devToken = process.env.NODE_ENV !== 'production' && !process.env.VERCEL && !emailed ? { resetToken: raw } : {};
      sendJson(res, 200, { ...generic, ...devToken });
      return;
    }

    // ---- PDF 4.5: POST /api/auth/reset-password {email, token, newPassword, confirmPassword} --
    // Token is REQUIRED here (the PDF's "optional token" let anyone reset any account).
    if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
      const body = await readBody(req);
      const email = String(body.email || '').toLowerCase().trim();
      const token = String(body.token || '').trim();
      const newPassword = String(body.newPassword || '');
      // L1: the e-mailed link carries only the token; the account is found from the token (an
      // unguessable 64-hex value), so the page does not have to ask for the e-mail again.
      if (!token) { sendJson(res, 400, { success: false, error: 'Reset token is required.' }); return; }
      { const pwErr = passwordPolicyError(newPassword); if (pwErr) { sendJson(res, 400, { success: false, error: pwErr }); return; } }
      if (body.confirmPassword !== undefined && body.confirmPassword !== newPassword) { sendJson(res, 400, { success: false, error: 'Passwords do not match.' }); return; }
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      // single-use: mark used atomically, only if still valid
      let tq = supabase.from('password_reset_tokens').update({ used_at: new Date().toISOString() }).eq('token_hash', tokenHash);
      if (email) tq = tq.eq('email', email);
      const { data: used } = await tq.is('used_at', null).gt('expires_at', new Date().toISOString()).select('email');
      if (!used || !used.length) { sendJson(res, 400, { success: false, error: 'This reset link is invalid or has expired. Please request a new one.' }); return; }
      await setPasswordEverywhere(String(used[0].email).toLowerCase(), newPassword);
      sendJson(res, 200, { success: true, message: 'Password updated. Please sign in with your new password.' });
      return;
    }

    // ---- PDF 4.5: POST /api/auth/change-password {currentPassword, newPassword} (signed in) --
    if (req.method === 'POST' && pathname === '/api/auth/change-password') {
      const caller = await resolveCaller(req);
      if (!caller?.email) { sendJson(res, 401, { success: false, error: 'Sign in again to change your password.' }); return; }
      const body = await readBody(req);
      const newPassword = String(body.newPassword || '');
      { const pwErr = passwordPolicyError(newPassword); if (pwErr) { sendJson(res, 400, { success: false, error: pwErr }); return; } }
      if (body.confirmPassword !== undefined && body.confirmPassword !== newPassword) { sendJson(res, 400, { success: false, error: 'Passwords do not match.' }); return; }
      const { data: user } = await supabase.from('users').select('id, email, password_hash, role').eq('email', caller.email).maybeSingle();
      if (!user || !(await passwordsMatch(String(body.currentPassword || ''), user))) { sendJson(res, 401, { success: false, error: 'Current password is incorrect.' }); return; }
      const tv = await setPasswordEverywhere(caller.email, newPassword);
      sendJson(res, 200, { ...loginPayload({ ...user, role: caller.role }, {}, tv), message: 'Password changed. Other sessions were signed out.' });
      return;
    }

    // ---- PDF 3 / 4.5: POST /api/auth/admin-logout (also used for "sign out everywhere") ----
    // Signed tokens are stateless, so logout bumps users.token_version: every token issued
    // before this moment is refused by resolveCaller (immediately on this instance, ≤5 min elsewhere).
    if (req.method === 'POST' && ['/api/auth/admin-logout', '/api/auth/logout'].includes(pathname)) {
      const caller = await resolveCaller(req);
      if (caller?.email) await bumpTokenVersion(caller.email);
      sendJson(res, 200, { success: true, message: 'Signed out.' });
      return;
    }

    // ---- PDF 4.5: admin user management -----------------------------------------------------
    if (pathname === '/api/auth/users' || pathname.startsWith('/api/auth/users/')) {
      const caller = await resolveCaller(req);
      if (!caller || caller.role !== 'admin') { sendJson(res, caller ? 403 : 401, { success: false, error: 'Admin only' }); return; }
      const id = decodeURIComponent(pathname.slice('/api/auth/users/'.length) || '');
      if (req.method === 'GET' && pathname === '/api/auth/users') {
        const url = new URL(req.url, 'http://x');
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
        let q = supabase.from('users').select('id, email, full_name, role, phone, is_verified, created_at').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
        const before = url.searchParams.get('before');
        if (before) q = q.lt('created_at', before);
        const role = url.searchParams.get('role');
        if (role) q = q.eq('role', role);
        const { data, error } = await q;
        if (error) throw error;
        sendJson(res, 200, { success: true, users: data || [], nextBefore: data && data.length === limit ? data[data.length - 1].created_at : null });
        return;
      }
      if ((req.method === 'PUT' || req.method === 'PATCH') && id) {
        const body = await readBody(req);
        const patch = {};
        if (body.name !== undefined || body.full_name !== undefined) patch.full_name = String(body.name ?? body.full_name).slice(0, 200);
        if (body.phone !== undefined) patch.phone = String(body.phone || '').slice(0, 30) || null;
        if (body.bio !== undefined) patch.bio = String(body.bio || '').slice(0, 2000);
        if (body.role !== undefined && ['client', 'expert'].includes(String(body.role))) patch.role = String(body.role);
        if (!Object.keys(patch).length) { sendJson(res, 400, { success: false, error: 'Nothing to update' }); return; }
        const { data, error } = await supabase.from('users').update(patch).eq('id', id).select('id, email, full_name, role, phone, bio');
        if (error) throw error;
        if (!data || !data.length) { sendJson(res, 404, { success: false, error: 'User not found' }); return; }
        if (patch.full_name || patch.phone !== undefined || patch.bio !== undefined) {
          const ePatch = {};
          if (patch.full_name) ePatch.name = patch.full_name;
          if (patch.phone !== undefined) ePatch.phone = patch.phone;
          if (patch.bio !== undefined) ePatch.bio = patch.bio;
          await supabase.from('experts').update(ePatch).eq('email', data[0].email).then(() => {}, () => {});
        }
        sendJson(res, 200, { success: true, user: data[0] });
        return;
      }
      if (req.method === 'DELETE' && id) {
        // Removes the account from users + experts (+ its KYC queue entry, which is derived from
        // experts) and from Supabase Auth. Bookings, reviews and the wallet ledger are kept for audit.
        const { data: u } = await supabase.from('users').select('id, email, role').eq('id', id).maybeSingle();
        if (!u) { sendJson(res, 404, { success: false, error: 'User not found' }); return; }
        if (isAdminEmail(u.email)) { sendJson(res, 409, { success: false, error: 'Admin accounts cannot be deleted here.' }); return; }
        await supabase.from('experts').delete().eq('email', u.email);
        const { error } = await supabase.from('users').delete().eq('id', id);
        if (error) throw error;
        try { await supabase.auth.admin.deleteUser(id); } catch { /* not a Supabase Auth user */ }
        forgetIdentity(u.email);
        console.info('[auth] user deleted by admin', { id, by: caller.email });
        sendJson(res, 200, { success: true });
        return;
      }
      sendJson(res, 405, { success: false, error: 'Method not allowed' });
      return;
    }

    sendJson(res, 404, { success: false, error: 'Auth endpoint not found', message: 'Auth endpoint not found' });
  } catch (err) {
    // QA SEC-18: intended 4xx errors keep their text; anything else is logged, not sent.
    const st = Number(err?.status) >= 400 && Number(err?.status) < 500 ? Number(err.status) : 500;
    if (st === 500) console.error('[auth] unexpected error:', err?.stack || err);
    const msg = st === 500 ? 'Something went wrong. Please try again.' : err.message;
    sendJson(res, st, { success: false, error: msg, message: msg });
  }
}
