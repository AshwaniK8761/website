// QA 7 Dec 2026 fixes — API-level checks against the sandbox (server.js on :5055, fake Supabase).
// Prints PASS/FAIL lines. argv: apiBase
import { adminToken, register as regUser } from './lib.mjs';
const BASE = process.argv[2] || 'http://127.0.0.1:5055';
const out = [];
const ok = (cond, name, extra = '') => out.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const j = async (method, url, body, headers = {}) => {
  const isBuf = Buffer.isBuffer(body);
  const r = await fetch(BASE + url, { method, headers: { ...(isBuf ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body ? (isBuf ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t.slice(0, 200); }
  return { s: r.status, b };
};
const uniq = Date.now().toString(36);

// ---- AUTH-001 / AUTH-003: register validation ----
let r = await j('POST', '/api/auth/register', { email: `short_${uniq}@sbx.test`, password: '1', name: 'Short Pw', role: 'client' });
ok(r.s === 400 && /8 characters/.test(r.b.error), 'AUTH-001 register rejects 1-char password', `${r.s} ${r.b.error}`);
r = await j('POST', '/api/auth/register', { email: `short7_${uniq}@sbx.test`, password: 'Abcdef1', name: 'Seven Pw', role: 'client' });
ok(r.s === 400, 'AUTH-001 register rejects 7-char password', String(r.s));
r = await j('POST', '/api/auth/register', { email: `weak_${uniq}@sbx.test`, password: 'password123', name: 'Weak Pw', role: 'client' });
ok(r.s === 400, 'AUTH-001 register rejects "password123"', String(r.s));
r = await j('POST', '/api/auth/register', { email: `noname_${uniq}@sbx.test`, password: 'GoodPass#2026', role: 'client' });
ok(r.s === 400 && /full name/i.test(r.b.error), 'AUTH-003 register requires a name', `${r.s} ${r.b.error}`);
r = await j('POST', '/api/auth/register', { email: `blank_${uniq}@sbx.test`, password: 'GoodPass#2026', name: '   ', role: 'client' });
ok(r.s === 400, 'AUTH-003 whitespace-only name rejected', String(r.s));
const cEmail = `client_${uniq}@sbx.test`;
r = await j('POST', '/api/auth/register', { email: cEmail, password: 'GoodPass#2026', name: '  Real Client  ', role: 'client', phone: '9876543210' , acceptedTerms: true });
ok(r.s === 200 && r.b.user?.name === 'Real Client', 'AUTH-003 valid register stores the trimmed real name', `${r.s} ${r.b.user?.name}`);
ok(r.s === 200 && !r.b.user?.company && !/Northwind|Sunita/.test(JSON.stringify(r.b)), 'AUTH-003 no placeholder company/identity stored');
const cTok = r.b.sessionToken;
const eEmail = `expert_${uniq}@sbx.test`;
r = await j('POST', '/api/auth/register', { email: eEmail, password: 'GoodPass#2026', name: 'Real Expert', role: 'expert', baseRate: 500, field: 'Finance & Taxation', years: 20, phone: '9876500002', acceptedTerms: true });
ok(r.s === 400 && r.b.code === 'invalid_title', 'AUTH-003/AUTH-004 expert without title is refused, never given "Senior Executive Advisor"', `${r.s} ${r.b.code}`);
r = await j('POST', '/api/auth/register', { email: eEmail, password: 'GoodPass#2026', name: 'Real Expert', role: 'expert', title: 'Former CFO', baseRate: 500, field: 'Finance & Taxation', years: 20, phone: '9876500002', acceptedTerms: true });
ok(r.s === 200 && r.b.user?.title === 'Former CFO', 'AUTH-003 expert title is stored exactly as entered', `title=${JSON.stringify(r.b.user?.title)}`);
const eTok = r.b.sessionToken, eId = r.b.user?.id;

// ---- password reset/change rule ----
r = await j('POST', '/api/auth/change-password', { currentPassword: 'GoodPass#2026', newPassword: 'abc123' }, { authorization: `Bearer ${cTok}` });
ok(r.s === 400 && /8 characters/.test(r.b.error || ''), 'AUTH-001 change-password enforces 8 chars', `${r.s} ${r.b.error}`);

// ---- EXP-001: /api/auth/me ----
r = await j('GET', '/api/auth/me', null, { authorization: `Bearer ${cTok}` });
ok(r.s === 200 && r.b.user?.role === 'client', '/api/auth/me returns role client for the client token', `${r.s} ${r.b.user?.role}`);
r = await j('GET', '/api/auth/me', null, { authorization: `Bearer ${eTok}` });
ok(r.s === 200 && r.b.user?.role === 'expert' && r.b.user?.verified === false, '/api/auth/me: new expert is role expert, verified=false', `${r.s} ${r.b.user?.role} ${r.b.user?.verified}`);
r = await j('GET', '/api/auth/me', null, { authorization: 'Bearer fake-token-from-devtools-xxxxxxxx' });
ok(r.s === 401, '/api/auth/me rejects a fake token (401)', String(r.s));
r = await j('GET', '/api/auth/me');
ok(r.s === 401, '/api/auth/me without token is 401', String(r.s));

// ---- ADM-001: fake admin token ----
r = await j('GET', '/api/auth/verify-admin', null, { 'x-admin-token': 'adm_fake' });
ok(r.s === 200 && r.b.authenticated === false, 'ADM-001 verify-admin: fake token → authenticated:false');
r = await j('GET', '/api/auth/verify-admin', null, { 'x-admin-token': cTok, authorization: `Bearer ${cTok}` });
ok(r.b.authenticated === false, 'ADM-001 verify-admin: a client token is not admin');
for (const [m, u] of [['GET', '/api/admin/kpis'], ['GET', '/api/experts/list?all=1'], ['GET', '/api/admin/pending-verifications'], ['POST', '/api/admin/approve-expert']]) {
  r = await j(m, u, m === 'POST' ? { expertId: eId } : null, { 'x-admin-token': 'adm_fake', authorization: 'Bearer adm_fake_xxxxxxxxxxxxxxxxxxxxxx' });
  ok([401, 403].includes(r.s), `ADM-001 ${m} ${u} with fake admin token is refused`, String(r.s));
}
// 8 Dec: admin accounts are created by the owner (scripts/setAdminPassword.js), not by sign-up (SEC-02)
const aTok = await adminToken();
r = await j('GET', '/api/auth/verify-admin', null, { 'x-admin-token': aTok });
ok(r.b.authenticated === true, 'real admin token verifies (control)');

// ---- ALL-005: demo seed hidden ----
r = await j('POST', '/api/admin/demo/seed-applicants', {}, { authorization: `Bearer ${aTok}` });
ok(r.s === 404, 'ALL-005 demo seed route is 404 outside DEMO_MODE', String(r.s));

// ---- EXP-002 / EXP-003: uploads ----
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2000, 32), Buffer.from('\n%%EOF')]);
const up = (tok, expertId, docType, body, extra = {}) => j('POST', '/api/expert-documents/upload', body, { authorization: `Bearer ${tok}`, 'Content-Type': 'application/pdf', 'x-expert-id': expertId, 'x-doc-type': docType, 'x-file-name': 'cv.pdf', ...extra });
r = await up(eTok, eId, 'executive_cv', pdf);
ok(r.s === 200 && r.b.success, 'EXP-003 valid PDF upload by the owner succeeds (control)', `${r.s} ${JSON.stringify(r.b).slice(0, 120)}`);
const ownPath = r.b.document?.file_path || r.b.document?.filePath;
r = await up(eTok, eId, 'executive_cv', Buffer.from('MZ\x90\x00 this is an exe renamed to pdf'));
ok(r.s === 415, 'EXP-003 non-PDF bytes rejected (415)', String(r.s));
r = await up(eTok, eId, 'executive_cv', Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(4 * 1024 * 1024 + 10)]));
ok(r.s === 413, 'EXP-003 > 4 MB rejected (413)', String(r.s));
r = await up(eTok, eId, '../../etc', pdf);
ok(r.s === 400, 'EXP-003 unknown doc type rejected (400)', String(r.s));
// victim expert from the setup script
// 8 Dec: the victim is created by the suite itself (fresh sandbox database)
const victim = await regUser('expert');
const vTok = victim.token, vId = victim.id;
const vUp = await up(vTok, vId, 'work_experience_cert', pdf);
const vPath = vUp.b.document?.file_path || vUp.b.document?.filePath;
ok(Boolean(vPath), 'victim expert uploaded a document (setup)', vPath);
r = await up(eTok, eId, 'work_experience_cert', pdf, { 'x-old-file-path': encodeURIComponent(vPath || `${vId}/work_experience_cert/1_file.pdf`) });
ok(r.s === 403, "EXP-002 attacker cannot name another expert's file as x-old-file-path (403)", String(r.s));
r = await up(eTok, eId, 'work_experience_cert', pdf, { 'x-old-file-path': encodeURIComponent(`${eId}/work_experience_cert/../../${vId}/work_experience_cert/x.pdf`) });
ok(r.s === 403, 'EXP-002 path traversal via ".." refused (403)', String(r.s));
r = await up(eTok, vId, 'work_experience_cert', pdf);
ok(r.s === 403, "upload into another expert's folder refused (403)", String(r.s));
const docs = await j('GET', `/api/expert-documents?expertId=${vId}`, null, { authorization: `Bearer ${vTok}` });
ok(JSON.stringify(docs.b).includes('work_experience_cert'), "EXP-002 victim's document still exists after the attacks", String(docs.s));
if (ownPath) {
  r = await up(eTok, eId, 'executive_cv', pdf, { 'x-old-file-path': encodeURIComponent(ownPath) });
  ok(r.s === 200, 'owner can still replace their own previous file (control)', String(r.s));
}

// ---- PERF-004: per-account lockout ----
const lockEmail = cEmail;
let last;
for (let i = 0; i < 10; i++) last = await j('POST', '/api/auth/login', { email: lockEmail, password: 'wrong-password-' + i });
ok(last.s === 401, '10 wrong passwords answer 401', String(last.s));
r = await j('POST', '/api/auth/login', { email: lockEmail, password: 'GoodPass#2026' });
ok(r.s === 429 && r.b.code === 'account_locked', 'PERF-004 11th attempt (even correct) is locked (429)', `${r.s} ${r.b.code}`);
r = await j('POST', '/api/auth/login', { email: eEmail, password: 'GoodPass#2026' });
ok(r.s === 200, 'other accounts unaffected by the lockout', String(r.s));

// ---- forgot password message ----
r = await j('POST', '/api/auth/forgot-password', { email: cEmail });
ok(r.s === 200 && /If an account exists/.test(r.b.message || ''), 'forgot-password answers the generic message', String(r.s));

console.log(out.join('\n'));
console.log(`SUMMARY ${out.filter((l) => l.startsWith('PASS')).length}/${out.length}`);
