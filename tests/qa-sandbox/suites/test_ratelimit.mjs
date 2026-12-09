// Rate limits at PRODUCTION strength (RATE_LIMIT_SCALE=1): starts its own API instance on :5056
// from the sandbox app copy, runs the checks, stops it. Run after tests/qa-sandbox/run.sh.
import { spawn } from 'child_process';
import path from 'path';
import { ok, report, j, uniq } from './lib.mjs';

const W = (process.env.SANDBOX_DIR || path.join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox')).replace(/\\/g, '/');
const APP = `${W}/app`;
const BASE = 'http://127.0.0.1:5056';
const child = spawn(process.execPath, ['server.js'], { cwd: APP, env: { ...process.env, PORT: '5056', RATE_LIMIT_SCALE: '1' }, stdio: 'ignore' });
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

  // SEC-10: a random Authorization header must not give a fresh bucket (forgot-password: 5 / 15 min / IP)
  const ipA = '10.99.0.1';
  const codes = [];
  for (let i = 0; i < 7; i++) {
    const r = await j('POST', '/api/auth/forgot-password', { email: `nobody${i}@sbx.test` }, { 'x-forwarded-for': ipA, authorization: 'Bearer ' + 'r'.repeat(30) + i }, BASE);
    codes.push(r.s);
  }
  ok(codes.slice(0, 5).every((c) => c === 200) && codes[5] === 429, 'SEC-10 forgot-password: 6th request from one IP is limited despite random Authorization headers', codes.join(','));

  // register: 20 / minute / IP, random headers do not help
  const rc = [];
  for (let i = 0; i < 22; i++) {
    const r = await j('POST', '/api/auth/register', { email: `rl_${uniq()}@sbx.test`, password: 'short', name: 'Rate Limit', role: 'client' }, { 'x-forwarded-for': '10.99.0.2', authorization: 'Bearer junk-' + 'x'.repeat(25) + i }, BASE);
    rc.push(r.s);
  }
  ok(rc.slice(0, 20).every((c) => c === 400) && rc[20] === 429, 'SEC-10 register: 21st attempt from one IP → 429', rc.slice(18).join(','));

  // another IP is unaffected
  const other = await j('POST', '/api/auth/forgot-password', { email: 'someone@sbx.test' }, { 'x-forwarded-for': '10.99.0.3' }, BASE);
  ok(other.s === 200, 'SEC-10 a different visitor is not affected (control)', other.s);
} finally {
  child.kill();
}
report();
