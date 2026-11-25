import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { supabase } from './supabaseClient.js';
import { issueSessionToken, verifySessionToken, isAdminEmail, resolveCaller } from './session.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.resolve(__dirname, '../db.json');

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

function readLocalDb() {
  try {
    if (!fs.existsSync(DB_PATH)) return { users: [] };
    const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
    if (!Array.isArray(db.users)) db.users = [];
    return db;
  } catch {
    return { users: [] };
  }
}

function writeLocalDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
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

function loginPayload(user, extras = {}) {
  const mapped = publicUser(user, extras);
  // Verifiable session (see server/session.js). Only issued after the password was checked.
  const sessionToken = issueSessionToken({ id: mapped.id, email: mapped.email, role: mapped.role });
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

function findLocalUser(email, phone) {
  const db = readLocalDb();
  const cleanEmail = String(email || '').toLowerCase().trim();
  const phoneDigits = String(phone || '').replace(/\D/g, '');
  const user = db.users.find((entry) => {
    const entryEmail = String(entry.email || '').toLowerCase().trim();
    if (cleanEmail && entryEmail === cleanEmail) return true;
    if (phoneDigits && phoneDigits.length >= 8) {
      const entryDigits = String(entry.phone || '').replace(/\D/g, '');
      if (entryDigits && entryDigits.length >= 8 && entryDigits === phoneDigits) return true;
    }
    return false;
  });
  return { db, user };
}

function upsertLocalUser(user) {
  const db = readLocalDb();
  const idx = db.users.findIndex((entry) => String(entry.email || '').toLowerCase() === String(user.email).toLowerCase());
  if (idx >= 0) db.users[idx] = { ...db.users[idx], ...user };
  else db.users.push(user);
  writeLocalDb(db);
  return user;
}

function upsertLocalExpert(expert) {
  const db = readLocalDb();
  if (!Array.isArray(db.experts)) db.experts = [];
  const idx = db.experts.findIndex((entry) => String(entry.email || '').toLowerCase() === String(expert.email).toLowerCase() || (expert.id && entry.id === expert.id));
  if (idx >= 0) db.experts[idx] = { ...db.experts[idx], ...expert };
  else db.experts.unshift(expert);
  writeLocalDb(db);
  return expert;
}

function upsertLocalPending(pending) {
  const db = readLocalDb();
  if (!Array.isArray(db.pendingVerifications)) db.pendingVerifications = [];
  const idx = db.pendingVerifications.findIndex((entry) => String(entry.email || '').toLowerCase() === String(pending.email).toLowerCase() || (pending.id && entry.id === pending.id));
  if (idx >= 0) db.pendingVerifications[idx] = { ...db.pendingVerifications[idx], ...pending };
  else db.pendingVerifications.unshift(pending);
  writeLocalDb(db);
  return pending;
}

async function registerUser(payload) {
  const email = String(payload.email || '').toLowerCase().trim();
  const password = String(payload.password || '');
  const fullName = payload.fullName || payload.full_name || payload.name || '';
  const phone = String(payload.phone || '').trim();
  let role = String(payload.role || 'client').toLowerCase();
  if (isAdminEmail(email)) role = 'admin';
  // PDF 4.4: normal accounts cannot register as admin — a requested 'admin' role is downgraded.
  else if (role === 'admin') role = 'client';
  const baseRate = clampBaseRate(payload.baseRate);
  const projectRate = clampProjectRate(payload.projectRate);

  if (!email || !password) {
    return { status: 400, body: { success: false, error: 'Email and password are required', message: 'Email and password are required.' } };
  }
  if (!['admin', 'expert', 'client'].includes(role)) {
    return { status: 400, body: { success: false, error: 'Invalid role', message: 'Invalid role selected.' } };
  }

  // Validate phone format if provided
  if (phone && phone.replace(/\D/g, '').length < 8) {
    return { status: 400, body: { success: false, error: 'Invalid phone', message: 'Please enter a valid phone number (at least 8 digits).' } };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const expertId = payload.id || `exp-${Date.now()}`;
  const localRecord = {
    id: role === 'expert' ? expertId : (payload.id || `usr-${Date.now()}`),
    email,
    password_hash: passwordHash,
    name: fullName,
    full_name: fullName,
    role,
    phone,
    company: payload.company || '',
    title: payload.title || (role === 'expert' ? 'Senior Executive Advisor' : ''),
    field: payload.field || (role === 'expert' ? 'Finance & Taxation' : ''),
    bio: payload.bio || '',
    years: Number(payload.years) || 0,
    baseRate: baseRate,
    projectRate: projectRate,
    verified: false,
    is_verified: false,
    verificationStatus: 'pending',
    createdAt: new Date().toISOString()
  };

  // 1. Check duplicate registrations in local DB
  const { user: existingLocal } = findLocalUser(email, phone);
  if (existingLocal) {
    const digitsA = phone ? String(phone).replace(/\D/g, '') : '';
    const digitsB = existingLocal.phone ? String(existingLocal.phone).replace(/\D/g, '') : '';
    const isSamePhone = Boolean(digitsA && digitsB && digitsA.length >= 8 && digitsA === digitsB);
    const valid = await passwordsMatch(password, existingLocal);
    if (valid) {
      upsertLocalUser({ ...existingLocal, ...localRecord, id: existingLocal.id });
      return {
        status: 200,
        body: {
          ...loginPayload(existingLocal, localRecord),
          alreadyRegistered: true,
          message: 'Account already registered. Logging in to portal...'
        }
      };
    }
    const dupField = isSamePhone ? 'phone number' : 'email address';
    return {
      status: 409,
      body: {
        success: false,
        error: 'User already exists',
        message: `An account with this ${dupField} is already registered. Please sign in with your password.`
      }
    };
  }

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
      const valid = await passwordsMatch(password, existingRemote);
      if (valid) {
        const mappedRole = isAdminEmail(email) ? 'admin' : (existingRemote.role || role);
        return {
          status: 200,
          body: {
            ...loginPayload({ ...existingRemote, role: mappedRole }, {}),
            alreadyRegistered: true,
            message: 'Account already registered. Logging in to portal...'
          }
        };
      }
      return {
        status: 409,
        body: {
          success: false,
          error: 'User already exists',
          message: 'An account with this email address is already registered. Please sign in with your password.'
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
    } else if (authCreateErr && authCreateErr.message?.toLowerCase().includes('already')) {
      // User already in Supabase Auth
    }
  } catch (authErr) {
    console.warn('[AUTH] Supabase Auth creation note:', authErr.message);
  }

  // 1. Insert/upsert into users table first so foreign keys (experts_user_id_fkey) are satisfied
  let userRowCreated = false;
  try {
    const { error: sbUserError } = await supabase.from('users').upsert({
      id: (authUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(authUserId)) ? authUserId : undefined,
      email,
      password_hash: passwordHash,
      full_name: fullName,
      role,
      phone: phone || null,
      is_verified: false
    }, { onConflict: 'email' });
    if (sbUserError) {
      console.error('[AUTH] Supabase users upsert error:', sbUserError);
    } else {
      userRowCreated = true;
    }
  } catch (sbUserErr) {
    console.error('[AUTH] Supabase users upsert error:', sbUserErr);
  }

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
        title: payload.title || 'Senior Executive Advisor',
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
        title: payload.title || 'Senior Executive Advisor',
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

      upsertLocalExpert(expertRecord);
      upsertLocalPending(pendingRecord);

      try {
        const targetUserId = (userRowCreated && authUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(authUserId)) ? authUserId : null;
        const { error: sbExpError } = await supabase.from('experts').upsert({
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
          title: payload.title || 'Senior Executive Advisor',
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
        }, { onConflict: 'id' });
        if (sbExpError) {
          console.error('[AUTH] Supabase experts upsert error:', sbExpError);
        }
      } catch (sbExpErr) {
        console.error('[AUTH] Supabase experts upsert error:', sbExpErr);
      }
    }

    upsertLocalUser(localRecord);
    return { status: 200, body: registeredPayload(localRecord) };
  } catch (err) {
    upsertLocalUser(localRecord);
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

/** PDF 4.3 step 3: a legacy plain-text password is upgraded to a bcrypt hash after a correct login. */
async function upgradeLegacyPassword(localUser, password) {
  if (!localUser || localUser.password_hash) return;
  if (!localUser.password || String(localUser.password).startsWith('$2')) return;
  try {
    const password_hash = await bcrypt.hash(password, 10);
    upsertLocalUser({ ...localUser, password_hash, password: undefined });
  } catch { /* read-only filesystem (Vercel) — login still succeeds */ }
}

async function loginUser(payload) {
  const email = String(payload.email || '').toLowerCase().trim();
  const password = String(payload.password || '');
  if (!email || !password) {
    return { status: 400, body: { success: false, error: 'Email and password are required', message: 'Email and password are required' } };
  }

  const { user: localUser, db } = findLocalUser(email);
  const localExpert = (db?.experts || []).find((e) => String(e.email || '').toLowerCase() === email);

  // PERF (F2): both lookups run in parallel (1 round trip instead of 2) and read only the
  // columns publicUser()/passwordsMatch() use. The expert row used to be select('*'), which
  // pulled the `documents` JSON (up to 282 KB of base64) just to read `verified`.
  const [expertRes, userRes] = await Promise.allSettled([
    supabase.from('experts').select(LOGIN_EXPERT_COLUMNS).eq('email', email).maybeSingle(),
    supabase.from('users').select(LOGIN_USER_COLUMNS).eq('email', email).maybeSingle()
  ]);
  const supaExpert = (expertRes.status === 'fulfilled' && expertRes.value?.data) || null;

  const isExpVerified = Boolean(supaExpert?.verified === true || localExpert?.verified === true);

  try {
    if (userRes.status !== 'fulfilled') throw userRes.reason;
    const { data: user, error } = userRes.value;
    if (!error && user) {
      const valid = await passwordsMatch(password, user);
      if (!valid) {
        return { status: 401, body: { success: false, error: 'Invalid credentials', message: 'Invalid credentials' } };
      }
      const extras = { ...(localExpert || {}), ...(localUser || {}), ...(supaExpert || {}) };
      if (isExpVerified) {
        user.verified = true;
        user.is_verified = true;
        user.verificationStatus = 'approved';
        extras.verified = true;
        extras.is_verified = true;
        extras.verificationStatus = 'approved';
      }
      const mappedRole = isAdminEmail(email) ? 'admin' : (user.role || extras.role);
      recordLastLogin(email);
      return { status: 200, body: loginPayload({ ...user, role: mappedRole }, extras) };
    }
  } catch {}

  if (!localUser) {
    // PDF 4.3 / E2: unknown e-mail → HTTP 404 asking the user to register first.
    return { status: 404, body: { success: false, error: 'MUST REGISTER FIRST', message: 'Account not found. MUST REGISTER FIRST.' } };
  }
  const valid = await passwordsMatch(password, localUser);
  if (!valid) {
    return { status: 401, body: { success: false, error: 'Invalid credentials', message: 'Invalid credentials' } };
  }
  await upgradeLegacyPassword(localUser, password);
  recordLastLogin(email);
  const mappedRole = isAdminEmail(email) ? 'admin' : localUser.role;
  const extras = { ...(localExpert || {}), ...(localUser || {}), ...(supaExpert || {}) };
  if (isExpVerified) {
    localUser.verified = true;
    localUser.is_verified = true;
    localUser.verificationStatus = 'approved';
    extras.verified = true;
    extras.is_verified = true;
    extras.verificationStatus = 'approved';
  }
  return { status: 200, body: loginPayload({ ...localUser, role: mappedRole }, extras) };
}

export async function handleApiMiddleware(req, res, next) {
  const pathname = String(req.url || '').split('?')[0];
  if (!pathname.startsWith('/api/auth')) {
    next();
    return;
  }

  try {
    if (req.method === 'POST' && (pathname === '/api/auth/register' || pathname.endsWith('/register'))) {
      const payload = await readBody(req);
      const result = await registerUser(payload);
      sendJson(res, result.status, result.body);
      return;
    }

    if (req.method === 'POST' && (pathname === '/api/auth/login' || pathname === '/api/auth')) {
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
      if (Object.keys(patch).length === 0) {
        sendJson(res, 400, { success: false, error: 'Nothing to update' });
        return;
      }
      patch.updated_at = new Date().toISOString();
      const { error } = await supabase.from('users').update(patch).eq('email', caller.email);
      if (error) {
        sendJson(res, 500, { success: false, error: error.message });
        return;
      }
      try {
        const { user: local } = findLocalUser(caller.email);
        if (local) upsertLocalUser({ ...local, name: patch.full_name || local.name, full_name: patch.full_name || local.full_name, phone: patch.phone ?? local.phone, bio: patch.bio ?? local.bio, company: payload.company ?? local.company });
      } catch { /* read-only filesystem (Vercel) */ }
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
        const own = verifySessionToken(token);
        if (own) {
          authenticated = own.role === 'admin' && isAdminEmail(own.email);
          continue;
        }
        try {
          const caller = await resolveCaller({ headers: { authorization: `Bearer ${token}` } });
          authenticated = Boolean(caller && caller.via === 'supabase-auth' && isAdminEmail(caller.email));
        } catch {
          // Supabase unreachable: treat as not verified for this token.
        }
      }
      res.setHeader('Cache-Control', 'no-store');
      sendJson(res, 200, { success: true, authenticated });
      return;
    }

    sendJson(res, 404, { success: false, error: 'Auth endpoint not found', message: 'Auth endpoint not found' });
  } catch (err) {
    sendJson(res, 500, { success: false, error: err.message, message: err.message });
  }
}
