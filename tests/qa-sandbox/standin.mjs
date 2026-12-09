// Local Supabase stand-in backed by REAL Postgres (PGlite): PostgREST-style REST + RPC, GoTrue subset, Storage subset.
// argv: port dataDir logFile [schemaSqlToApplyIfNew] [seedDir]
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';

const [, , PORT_ARG, DATA_DIR, LOG, SCHEMA_SQL, SEED_DIR] = process.argv;
const PORT = Number(PORT_ARG || 54399);
const ANON = 'anon-sbx-key', SERVICE = 'service-sbx-key';
const isNew = !fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'));
const ts = (v) => v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
const db = new PGlite(DATA_DIR, { parsers: { 1700: (v) => Number(v), 1082: (v) => v, 1184: ts, 1114: (v) => v.replace(' ', 'T') } });
await db.waitReady;
if (isNew && SCHEMA_SQL) await db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'));

let colCache = null;
async function columns() {
  if (colCache) return colCache;
  const r = await db.query(`select table_name, column_name, data_type, udt_name from information_schema.columns where table_schema='public' order by ordinal_position`);
  colCache = {};
  for (const c of r.rows) (colCache[c.table_name] ||= {})[c.column_name] = c.udt_name;
  return colCache;
}
const resetCols = () => { colCache = null; };

const log = (o) => { try { fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n'); } catch {} };
const send = (res, status, body, headers = {}) => {
  const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'Content-Range', ...headers };
  if (body === undefined || body === null) { res.writeHead(status, h); return res.end(); }
  if (Buffer.isBuffer(body)) { res.writeHead(status, h); return res.end(body); }
  const s = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', ...h }); res.end(s);
};
const readBody = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const makeJwt = (u) => `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, user_metadata: u.user_metadata })}.${crypto.randomBytes(16).toString('base64url')}`;
const pubUser = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.created_at, user_metadata: u.user_metadata || {}, app_metadata: { provider: 'email' }, created_at: u.created_at });
const authUsers = [];
const tokens = new Map();
const storage = new Map();

// ---------- PostgREST -> SQL ----------
const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';
function parseList(s) {
  const out = []; let depth = 0, cur = '', q = false;
  for (const ch of s) {
    if (ch === '"') q = !q;
    if (!q && ch === '(') depth++;
    if (!q && ch === ')') depth--;
    if (!q && depth === 0 && ch === ',') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur) out.push(cur); return out;
}
const unq = (v) => v.replace(/^"|"$/g, '');
function pgErr(msg, code, status) { return Object.assign(new Error(msg), { code, status }); }
function colExpr(table, key, cols) {
  const parts = key.split(/(->>?)/);
  const base = parts[0];
  if (!cols[table][base]) throw pgErr(`column ${table}.${base} does not exist`, '42703', 400);
  let e = qi(base);
  for (let i = 1; i < parts.length; i += 2) e += parts[i] + `'${parts[i + 1].replace(/'/g, "''")}'`;
  const isText = parts.length > 1 && parts[parts.length - 2] === '->>';
  const udt = cols[table][base];
  const isJson = parts.length > 1 && !isText;
  const t = isText ? 'text' : isJson ? 'jsonb' : ({ varchar: 'varchar', bpchar: 'text', int4: 'int4', int8: 'int8', int2: 'int2', numeric: 'numeric', bool: 'boolean', uuid: 'uuid', timestamptz: 'timestamptz', timestamp: 'timestamp', date: 'date', jsonb: 'jsonb', text: 'text', float8: 'float8' }[udt] || 'text');
  return { e, base, isText, t };
}
function buildCond(table, key, expr, cols, P) {
  if (key === 'or' || key === 'and' || key === 'not.or' || key === 'not.and') {
    const neg = key.startsWith('not.');
    const k = neg ? key.slice(4) : key;
    const parts = parseList(expr.replace(/^\(|\)$/g, ''));
    const conds = parts.map((p) => {
      const m = p.match(/^(not\.)?(or|and)\((.*)\)$/);
      if (m) return buildCond(table, (m[1] || '') + m[2], '(' + m[3] + ')', cols, P);
      const i = p.indexOf('.');
      return buildCond(table, p.slice(0, i), p.slice(i + 1), cols, P);
    });
    const s = '(' + conds.join(k === 'or' ? ' or ' : ' and ') + ')';
    return neg ? `not ${s}` : s;
  }
  const { e, t } = colExpr(table, key, cols);
  let neg = false, x = expr;
  if (x.startsWith('not.')) { neg = true; x = x.slice(4); }
  const i = x.indexOf('.'); const op = x.slice(0, i); let arg = x.slice(i + 1);
  const add = (v) => { P.push(v); return '$' + P.length; };
  let s;
  const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
  if (ops[op]) s = `${e} ${ops[op]} ${add(unq(arg))}::text::${t}`;
  else if (op === 'like' || op === 'ilike') s = `${e}::text ${op} ${add(unq(arg).replace(/\*/g, '%'))}`;
  else if (op === 'in') { const items = parseList(arg.replace(/^\(|\)$/g, '')).map(unq); s = items.length ? `${e} = any(${add('{' + items.map((v) => '"' + v.replace(/"/g, '\\"') + '"').join(',') + '}')}::text::${t}[])` : 'false'; }
  else if (op === 'is') s = `${e} is ${arg === 'null' ? 'null' : arg === 'true' ? 'true' : arg === 'false' ? 'false' : 'null'}`;
  else if (op === 'cs') { const v = arg.startsWith('{') ? arg : arg; s = `${e} @> ${add(v)}`; }
  else if (op === 'ov') s = `${e} && ${add(arg)}`;
  else if (!s) throw pgErr('unsupported operator ' + op, 'PGRST100', 400);
  return neg ? `not (${s})` : s;
}
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
function whereClause(table, params, cols, P) {
  const c = [];
  for (const [k, v] of params) if (!RESERVED.has(k)) c.push(buildCond(table, k, v, cols, P));
  return c.length ? ' where ' + c.join(' and ') : '';
}
function selectList(table, select, cols) {
  if (!select || select === '*') return '*';
  const items = parseList(select).map((s) => s.trim()).filter(Boolean);
  return items.map((c) => {
    if (c === '*') return '*';
    if (c.includes('(')) { const name = c.split('(')[0].split(':').pop().replace('!inner', ''); return `null as ${qi(name)}`; }
    let alias, src;
    if (c.includes(':') && !c.includes('::')) [alias, src] = c.split(':'); else { alias = null; src = c; }
    const cast = src.split('::')[1]; src = src.split('::')[0];
    const { e } = colExpr(table, src, cols);
    const name = alias || src.split(/->>?/).pop();
    return `${e}${cast ? '::' + cast : ''} as ${qi(name)}`;
  }).join(', ');
}
function orderClause(table, ord, cols) {
  if (!ord) return '';
  return ' order by ' + ord.split(',').map((s) => {
    const [c, ...mods] = s.split('.');
    const { e } = colExpr(table, c, cols);
    return e + (mods.includes('desc') ? ' desc' : ' asc') + (mods.includes('nullsfirst') ? ' nulls first' : mods.includes('nullslast') ? ' nulls last' : '');
  }).join(', ');
}
function val(v, udt) {
  if (v === null || v === undefined) return null;
  if (udt === 'jsonb' || udt === 'json') return JSON.stringify(v);
  if (udt && udt.startsWith('_')) return Array.isArray(v) ? v : v;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}
async function insertRow(table, obj, cols, conflict, ignoreDup = false, client = db, ret = '*') {
  const keys = Object.keys(obj);
  for (const k of keys) if (!cols[table][k]) throw pgErr(`Could not find the '${k}' column of '${table}' in the schema cache`, 'PGRST204', 400);
  const P = keys.map((k) => val(obj[k], cols[table][k]));
  let sql = keys.length ? `insert into ${qi(table)} (${keys.map(qi).join(',')}) values (${keys.map((_, i) => '$' + (i + 1)).join(',')})` : `insert into ${qi(table)} default values`;
  if (conflict) {
    const upd = keys.filter((k) => !conflict.includes(k));
    sql += ` on conflict (${conflict.map(qi).join(',')}) ` + (ignoreDup || !upd.length ? 'do nothing' : 'do update set ' + upd.map((k) => `${qi(k)}=excluded.${qi(k)}`).join(','));
  }
  sql += ' returning ' + ret;
  const r = await client.query(sql, P);
  return r.rows;
}
function mapPgError(e) {
  const code = e.code || e?.cause?.code;
  const m = e.message || String(e);
  if (code === '23505') return [409, { code, message: m, details: e.detail || null, hint: null }];
  if (code === '23503') return [409, { code, message: m, details: e.detail || null, hint: null }];
  if (code === '42703') return [400, { code, message: m, details: null, hint: null }];
  if (code === '42P01') return [404, { code: 'PGRST205', message: m, details: null, hint: null }];
  if (code === '42883') return [404, { code: 'PGRST202', message: m, details: null, hint: null }];
  if (code === '23514' || code === '23502' || code === '22P02' || code === '22007' || code === 'P0001') return [400, { code, message: m, details: e.detail || null, hint: e.hint || null }];
  if (code === '57014') return [500, { code, message: m }];
  return [e.status || 400, { code: code || e.code || 'PGRST100', message: m, details: null, hint: null }];
}

const rpcMetaCache = new Map(); // like PostgREST's schema cache; cleared by /__sql
async function rpc(req, res, url, fn) {
  const raw = req.method === 'GET' ? '' : (await readBody(req)).toString('utf8');
  const args = req.method === 'GET' ? Object.fromEntries(url.searchParams) : (raw ? JSON.parse(raw) : {});
  let cachedMeta = rpcMetaCache.get(fn);
  const meta = cachedMeta ? cachedMeta.meta : await db.query(`select p.proretset, format_type(p.prorettype, null) as rt, p.proargnames, (select array_agg(format_type(t, null)) from unnest(p.proargtypes) t) as argtypes from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [fn]);
  if (!meta.rows.length) return send(res, 404, { code: 'PGRST202', message: `Could not find the function public.${fn} in the schema cache`, details: null, hint: null });
  const m = meta.rows[0];
  if (!cachedMeta) { const ty = m.rt.startsWith('record') || m.rt.includes('.') || (await db.query(`select typtype from pg_type where oid=$1::regtype`, [m.rt])).rows[0]?.typtype === 'c'; cachedMeta = { meta, comp: ty }; rpcMetaCache.set(fn, cachedMeta); }
  const names = Object.keys(args);
  const P = names.map((k) => { const v = args[k]; return (v !== null && typeof v === 'object' && !Array.isArray(v)) ? JSON.stringify(v) : v; });
  const call = `${qi(fn)}(${names.map((k, i) => `${qi(k)} => $${i + 1}`).join(', ')})`;
  const isComposite = cachedMeta.comp;
  const r = await db.query(isComposite || m.proretset ? `select * from ${call}` : `select ${call} as v`, P);
  if (!isComposite && !m.proretset) return send(res, 200, r.rows[0]?.v ?? null);
  if (m.proretset) return send(res, 200, r.rows);
  return send(res, 200, r.rows[0] ?? null);
}

async function rest(req, res, url) {
  const table = decodeURIComponent(url.pathname.replace('/rest/v1/', '').split('/')[0]);
  if (url.pathname === '/rest/v1/' || url.pathname === '/rest/v1') return send(res, 200, { definitions: {} });
  if (table === 'rpc') return rpc(req, res, url, url.pathname.split('/').pop());
  const cols = await columns();
  if (!cols[table]) return send(res, 404, { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache`, details: null, hint: null });
  const params = [...url.searchParams.entries()];
  const sp = url.searchParams;
  const prefer = String(req.headers.prefer || '');
  const wantObj = String(req.headers.accept || '').includes('vnd.pgrst.object');
  const returnRep = prefer.includes('return=representation');
  const P = [];
  const sel = selectList(table, sp.get('select'), cols);
  const reply = (rows, status, headers = {}) => {
    if (wantObj) {
      if (rows.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
      return send(res, status, rows[0], headers);
    }
    return send(res, status, rows, headers);
  };
  if (req.method === 'GET' || req.method === 'HEAD') {
    const where = whereClause(table, params, cols, P);
    let sql = `select ${sel} from ${qi(table)}${where}${orderClause(table, sp.get('order'), cols)}`;
    const range = String(req.headers.range || '').match(/(\d+)-(\d+)/);
    let off = Number(sp.get('offset') || 0), lim = sp.get('limit') ? Number(sp.get('limit')) : null;
    if (range) { off = Number(range[1]); lim = Number(range[2]) - off + 1; }
    if (lim !== null) sql += ` limit ${lim}`; if (off) sql += ` offset ${off}`;
    req.__sql = sql; req.__P = P;
    const r = await db.query(sql, P);
    const headers = {};
    if (prefer.includes('count=')) { const P2 = []; const w2 = whereClause(table, params, cols, P2); const c = await db.query(`select count(*)::int n from ${qi(table)}${w2}`, P2); headers['Content-Range'] = `${off}-${off + Math.max(0, r.rows.length - 1)}/${c.rows[0].n}`; }
    if (req.method === 'HEAD') return send(res, 200, null, headers);
    return reply(r.rows, 200, headers);
  }
  const raw = (await readBody(req)).toString('utf8');
  const body = raw ? JSON.parse(raw) : {};
  if (req.method === 'POST') {
    const items = Array.isArray(body) ? body : [body];
    const upsert = prefer.includes('resolution=merge-duplicates') || prefer.includes('resolution=ignore-duplicates');
    const pkq = await db.query(`select a.attname from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey) where i.indrelid=$1::regclass and i.indisprimary`, [table]);
    const conflict = upsert ? (sp.get('on_conflict') ? sp.get('on_conflict').split(',') : pkq.rows.map((x) => x.attname)) : null;
    const out = [];
    await db.query('begin');
    try {
      for (const it of items) { const clean = {}; for (const [k, v] of Object.entries(it)) if (v !== undefined) clean[k] = v; out.push(...await insertRow(table, clean, cols, conflict, prefer.includes('ignore-duplicates'), db, sel)); }
      await db.query('commit');
    } catch (e) { await db.query('rollback'); throw e; }
    if (!returnRep) return send(res, 201, null);
    return reply(out.map((r) => r), 201);
  }
  if (req.method === 'PATCH') {
    const keys = Object.keys(body).filter((k) => body[k] !== undefined);
    for (const k of keys) if (!cols[table][k]) throw pgErr(`Could not find the '${k}' column of '${table}' in the schema cache`, 'PGRST204', 400);
    keys.forEach((k) => P.push(val(body[k], cols[table][k])));
    const where = whereClause(table, params, cols, P);
    const r = await db.query(`update ${qi(table)} set ${keys.map((k, i) => `${qi(k)}=$${i + 1}`).join(',')}${where} returning ${sel}`, P);
    if (!returnRep) return send(res, 204, null);
    return reply(r.rows, 200);
  }
  if (req.method === 'DELETE') {
    const where = whereClause(table, params, cols, P);
    const r = await db.query(`delete from ${qi(table)}${where} returning ${sel}`, P);
    if (!returnRep) return send(res, 204, null);
    return reply(r.rows, 200);
  }
  return send(res, 405, { message: 'method' });
}

async function auth(req, res, url) {
  const p = url.pathname.replace('/auth/v1', '');
  const raw = req.method === 'GET' ? '' : (await readBody(req)).toString('utf8');
  const body = raw ? JSON.parse(raw) : {};
  const bearer = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (p === '/admin/users' && req.method === 'POST') {
    const email = String(body.email || '').toLowerCase();
    if (!/^[^\s@,;()<>"]+@[^\s@,;()<>"]+\.[^\s@,;()<>"]+$/.test(email)) return send(res, 400, { code: 400, error_code: 'validation_failed', msg: 'Unable to validate email address: invalid format' });
    if (authUsers.find((u) => u.email === email)) return send(res, 422, { code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' });
    const u = { id: crypto.randomUUID(), email, password: body.password, user_metadata: body.user_metadata || {}, created_at: new Date().toISOString() };
    authUsers.push(u); return send(res, 200, pubUser(u));
  }
  if (p === '/admin/users' && req.method === 'GET') return send(res, 200, { users: authUsers.map(pubUser), aud: 'authenticated' });
  let m = p.match(/^\/admin\/users\/([^/]+)$/);
  if (m) {
    const u = authUsers.find((x) => x.id === m[1]);
    if (!u) return send(res, 404, { code: 404, error_code: 'user_not_found', msg: 'User not found' });
    if (req.method === 'DELETE') { authUsers.splice(authUsers.indexOf(u), 1); return send(res, 200, {}); }
    if (req.method === 'PUT') { if (body.password) u.password = body.password; if (body.user_metadata) u.user_metadata = { ...u.user_metadata, ...body.user_metadata }; return send(res, 200, pubUser(u)); }
    return send(res, 200, pubUser(u));
  }
  if (p === '/signup' && req.method === 'POST') {
    const email = String(body.email || '').toLowerCase();
    if (!/^[^\s@,;()<>"]+@[^\s@,;()<>"]+\.[^\s@,;()<>"]+$/.test(email)) return send(res, 400, { code: 400, error_code: 'validation_failed', msg: 'Unable to validate email address: invalid format' });
    if (authUsers.find((u) => u.email === email)) return send(res, 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
    const u = { id: crypto.randomUUID(), email, password: body.password, user_metadata: body.data || {}, created_at: new Date().toISOString() };
    authUsers.push(u); const at = makeJwt(u); tokens.set(at, u.id);
    return send(res, 200, { access_token: at, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: crypto.randomBytes(12).toString('hex'), user: pubUser(u) });
  }
  if (p === '/token') {
    const gt = url.searchParams.get('grant_type');
    if (gt === 'password') {
      const u = authUsers.find((x) => x.email === String(body.email || '').toLowerCase() && x.password === body.password);
      if (!u) return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      const at = makeJwt(u); tokens.set(at, u.id); const rt = crypto.randomBytes(12).toString('hex'); tokens.set('rt:' + rt, u.id);
      return send(res, 200, { access_token: at, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: rt, user: pubUser(u) });
    }
    if (gt === 'refresh_token') {
      const id = tokens.get('rt:' + body.refresh_token); const u = authUsers.find((x) => x.id === id);
      if (!u) return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
      const at = makeJwt(u); tokens.set(at, u.id);
      return send(res, 200, { access_token: at, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: body.refresh_token, user: pubUser(u) });
    }
  }
  if (p === '/user' && req.method === 'GET') {
    const id = tokens.get(bearer); const u = authUsers.find((x) => x.id === id);
    if (!u) return send(res, 401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
    return send(res, 200, pubUser(u));
  }
  if (p === '/logout') { tokens.delete(bearer); return send(res, 204); }
  if (p === '/settings') return send(res, 200, { external: { email: true }, disable_signup: false });
  return send(res, 404, { msg: 'not found ' + p });
}

const uploadTickets = new Map();
async function storageApi(req, res, url) {
  const p = decodeURIComponent(url.pathname.replace('/storage/v1', ''));
  let m;
  if ((m = p.match(/^\/object\/upload\/sign\/(.+)$/))) {
    const key = m[1];
    if (req.method === 'POST' && req.headers.apikey === SERVICE) {
      const token = crypto.randomUUID();
      uploadTickets.set(token, key);
      return send(res, 200, { url: p + '?token=' + token });
    }
    const token = url.searchParams.get('token');
    if (req.method === 'PUT' && uploadTickets.get(token) === key && !storage.has(key)) {
      uploadTickets.delete(token);
      const buf = await readBody(req);
      const type = req.headers['content-type'];
      const limits = (await db.query('select file_size_limit,allowed_mime_types from storage.buckets where id=$1', [key.split('/')[0]])).rows[0];
      if (limits?.file_size_limit && buf.length > Number(limits.file_size_limit)) return send(res, 413, { message: 'File too large' });
      if (limits?.allowed_mime_types && !limits.allowed_mime_types.includes(type)) return send(res, 415, { message: 'Invalid type' });
      storage.set(key, { buf, type });
      return send(res, 200, { Key: key });
    }
    return send(res, 403, { message: 'Invalid upload ticket' });
  }
  if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === 'POST') {
    const key = m[1] + '/' + m[2];
    if (!storage.has(key)) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    return send(res, 200, { signedURL: `/object/sign/${key}?token=sbx` });
  }
  if ((m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/)) && req.method === 'GET') {
    const o = storage.get(m[1] + '/' + m[2]); if (!o) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    return send(res, 200, o.buf, { 'Content-Type': o.type });
  }
  if ((m = p.match(/^\/object\/list\/([^/]+)$/))) {
    const body = JSON.parse((await readBody(req)).toString() || '{}'); const pre = m[1] + '/' + (body.prefix ? body.prefix.replace(/\/?$/, '/') : '');
    return send(res, 200, [...storage.keys()].filter((k) => k.startsWith(pre)).map((k) => ({ name: k.slice(pre.length), id: k, metadata: { size: storage.get(k).buf.length } })));
  }
  if ((m = p.match(/^\/object\/([^/]+)$/)) && req.method === 'DELETE') {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    const out = []; for (const pr of body.prefixes || []) { const k = m[1] + '/' + pr; if (storage.delete(k)) out.push({ name: pr }); }
    return send(res, 200, out);
  }
  if ((m = p.match(/^\/object\/(?:authenticated\/|public\/)?([^/]+)\/(.+)$/))) {
    const key = m[1] + '/' + m[2];
    if (req.method === 'POST' || req.method === 'PUT') {
      const buf = await readBody(req);
      if (storage.has(key) && req.method === 'POST' && String(req.headers['x-upsert']) !== 'true') return send(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      storage.set(key, { buf, type: req.headers['content-type'] || 'application/octet-stream' });
      return send(res, 200, { Key: key, Id: crypto.randomUUID(), path: m[2] });
    }
    if (req.method === 'GET') { const o = storage.get(key); if (!o) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); return send(res, 200, o.buf, { 'Content-Type': o.type }); }
  }
  if (p.startsWith('/bucket')) return send(res, 200, [{ id: 'expert-documents', name: 'expert-documents', public: false }]);
  return send(res, 404, { message: 'storage route not found ' + p });
}


const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const origin = req.headers.origin;
  if (origin && (!['http://127.0.0.1:5180','http://127.0.0.1:5181'].includes(origin) || url.pathname.startsWith('/__'))) {
    return send(res, 403, { message: 'Only the local QA app can use browser-facing sandbox endpoints.' });
  }
  const key = String(req.headers.apikey || '');
  const role = key === SERVICE ? 'service' : key === ANON ? (String(req.headers.authorization || '').includes(ANON) ? 'anon' : 'anon+user') : 'other';
  if (req.method === 'OPTIONS') return send(res, 204);
  const t0 = process.hrtime.bigint();
  const origEnd = res.end.bind(res);
  res.end = (...a) => { log({ role, m: req.method, p: url.pathname, q: url.search.slice(0, 300), s: res.statusCode, ms: Number(process.hrtime.bigint() - t0) / 1e6, sql: req.__sql, P: req.__P }); return origEnd(...a); };
  try {
    if (url.pathname === '/__sql') { const sql = (await readBody(req)).toString('utf8'); const r = await db.exec(sql); resetCols(); rpcMetaCache.clear(); return send(res, 200, r.map((x) => ({ rows: x.rows, n: x.affectedRows }))); }
    if (url.pathname === '/__auth') return send(res, 200, authUsers.map((u) => ({ id: u.id, email: u.email })));
    if (url.pathname === '/__storage') return send(res, 200, [...storage.keys()]);
    if (url.pathname.startsWith('/rest/v1')) return await rest(req, res, url);
    if (url.pathname.startsWith('/auth/v1')) return await auth(req, res, url);
    if (url.pathname.startsWith('/storage/v1')) return await storageApi(req, res, url);
    return send(res, 404, { message: 'not found' });
  } catch (e) { const [s, b] = mapPgError(e); return send(res, s, b); }
});
async function seed() {
if (isNew && SEED_DIR && fs.existsSync(SEED_DIR)) {
  const cols = await columns();
  const order = ['users', 'domains', 'experts', 'expert_availability', 'bookings', 'project_reviews', 'notifications', 'wallet_transactions', 'blogs', 'blog_categories', 'platform_settings'];
  for (const t of order) {
    const f = path.join(SEED_DIR, t + '.json');
    if (!fs.existsSync(f) || !cols[t]) continue;
    let rows = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!Array.isArray(rows)) rows = rows.rows || [];
    let ok = 0, bad = 0;
    for (const r of rows) {
      const o = {};
      for (const c of Object.keys(cols[t])) if (r[c] !== undefined) o[c] = r[c];
      if (t === 'blogs' && !o.status) o.status = o.is_published ? 'published' : 'draft';
      if (t === 'experts' && o.user_id) o.user_id = null; // seed: FK may point at users not in backup order
      try { await insertRow(t, o, cols, null); ok++; } catch { bad++; }
    }
    console.log('seed', t, ok, 'ok', bad, 'skipped');
  }
}

}
await seed();
server.listen(PORT, '127.0.0.1', () => console.log('pg stand-in on', PORT));
