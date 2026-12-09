// Shared helpers for the sandbox suites. Never point these at a live site.
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..', '..', '..');
const require = createRequire(path.join(projectRoot, 'package.json'));
const bcrypt = require('bcryptjs');

export const API = process.env.API || 'http://127.0.0.1:5055';
export const SITE = process.env.SITE || 'http://127.0.0.1:5180';
export const SB = process.env.SB || 'http://127.0.0.1:54401';
for (const u of [API, SITE, SB]) {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(u)) throw new Error(`refusing to test a non-local URL: ${u}`);
}

const results = [];
export const ok = (cond, name, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? ' — ' + extra : ''}`);
export function report() {
  for (const r of results) console.log(r);
  const fail = results.filter((r) => r.startsWith('FAIL')).length;
  console.log(`SUMMARY ${results.length - fail}/${results.length}`);
  process.exitCode = fail ? 1 : 0;
}

let ipCounter = 1;
/** Each call gets its own client IP (x-forwarded-for), like separate visitors behind Vercel. */
export const freshIp = () => `10.77.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

export async function j(method, url, body, headers = {}, base = API) {
  const isBuf = Buffer.isBuffer(body);
  const r = await fetch(base + url, {
    method,
    headers: { ...(body && !isBuf ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? (isBuf ? body : JSON.stringify(body)) : undefined
  });
  const t = await r.text();
  let b; try { b = JSON.parse(t); } catch { b = t.slice(0, 300); }
  return { s: r.status, b, h: r.headers };
}
export const auth = (tok) => ({ authorization: `Bearer ${tok}` });
export const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export async function register(role, extra = {}) {
  const email = `${role}_${uniq()}@sbx.test`;
  const r = await j('POST', '/api/auth/register', {
    email, password: 'GoodPass#2026', name: `Test ${role}`, role, phone: '9876543210',
    ...(role === 'expert' ? { title: 'Former CFO', baseRate: 500, field: 'Finance & Taxation', years: 20 } : {}),
    acceptedTerms: true, ...extra
  }, { 'x-forwarded-for': freshIp() });
  return { email, id: r.b.user?.id, token: r.b.sessionToken, res: r };
}

export async function sql(q) {
  const r = await fetch(`${SB}/__sql`, { method: 'POST', body: q });
  const t = await r.text();
  if (!r.ok) throw new Error(`sql failed: ${t.slice(0, 300)}`);
  return JSON.parse(t);
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** The sandbox admin (ADMIN_EMAILS=admin@sbx.test) is created the way the owner does it: directly
 *  in the users table (scripts/setAdminPassword.js), never through public sign-up. */
export async function adminToken() {
  const email = 'admin@sbx.test';
  const hash = bcrypt.hashSync('AdminPass#2026', 10);
  await sql(`insert into users (email, password_hash, full_name, role, is_verified) values (${lit(email)}, ${lit(hash)}, 'Sandbox Admin', 'admin', true) on conflict (email) do update set password_hash = excluded.password_hash, role = 'admin'`);
  const r = await j('POST', '/api/auth/login', { email, password: 'AdminPass#2026' }, { 'x-forwarded-for': freshIp() });
  return r.b.sessionToken || r.b.user?.token;
}

export const pdfBytes = (n = 2000) => Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(n, 0x20), Buffer.from('\n%%EOF')]);
