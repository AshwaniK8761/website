// Launch-readiness fixes (9 Dec 2026): B1-5 input limits + migration 15, Part C payments, and the
// B2 items that can be checked on the sandbox. Run on the sandbox (run.sh), after migrations 01–16.
import fs from 'fs';
import { spawn } from 'child_process';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { j, auth, ok, report, register, sql, adminToken, uniq, SITE, SB, pdfBytes } from './lib.mjs';
import { checkShape, isWebUrl, LIMITS } from '../../../server/inputLimits.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MIG = (f) => fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', f), 'utf8');
const adm = await adminToken();
const bal = async (tok) => (await j('GET', '/api/wallet', null, auth(tok))).b.balance;
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// ---------- B1-5 (SEC-21): body shape limits ----------
{
  ok(!throws(() => checkShape({ name: 'a'.repeat(LIMITS.maxString) })), 'B1-5 unit: a 10,000-char field is accepted');
  ok(throws(() => checkShape({ name: 'a'.repeat(LIMITS.maxString + 1) })), 'B1-5 unit: a 10,001-char ordinary field is refused');
  ok(!throws(() => checkShape({ fileData: 'x'.repeat(200_000) })), 'B1-5 unit: big upload fields keep the 7 MB body cap only');
  ok(!throws(() => checkShape({ meta: { sections: [{ body: 'y'.repeat(50_000) }] } })), 'B1-5 unit: long blog sections are accepted');
  let deep = {}; const root = deep; for (let i = 0; i < 20; i++) { deep.a = {}; deep = deep.a; }
  ok(throws(() => checkShape(root)), 'B1-5 unit: 20-level nesting refused');
  ok(throws(() => checkShape({ ids: Array(LIMITS.maxArray + 1).fill('x') })), 'B1-5 unit: over-long list refused');
  ok(throws(() => checkShape(JSON.parse('{"__proto__": {"admin": true}}'))), 'B1-5 unit: __proto__ key refused');
  ok(isWebUrl('https://cdn.example.com/a.webp') && isWebUrl('/avatars/a.webp', { sameSite: true }), 'B1-5 unit: isWebUrl accepts https and same-site paths');
  ok(!isWebUrl('javascript:alert(1)') && !isWebUrl('//evil.test/x', { sameSite: true }) && !isWebUrl('data:image/png;base64,AA'), 'B1-5 unit: isWebUrl refuses javascript:, //host and data:');

  const c = await register('client');
  let r = await j('POST', '/api/wallet/deduct', { userEmail: c.email, amount: 1, description: 'z'.repeat(20_000) }, auth(c.token));
  ok(r.s === 400 && r.b.code === 'input_too_large' && r.b.field === 'description', 'B1-5 API: a 20,000-char description → 400 with the field name', `${r.s} ${r.b.code} ${r.b.field}`);
  r = await j('POST', '/api/wallet/deduct', root, auth(c.token));
  ok(r.s === 400, 'B1-5 API: deeply nested body → 400', r.s);
  r = await j('POST', '/api/project-reviews/x/chat', { content: 'ok', senderName: 'n'.repeat(10_001) }, auth(c.token));
  ok(r.s === 400 && r.b.field === 'senderName', 'B1-5 API: over-long nested-route field → 400', `${r.s} ${r.b.field}`);
  r = await j('POST', '/api/auth/login', { email: 'nobody@sbx.test', password: 'x' });
  ok(r.s !== 400 || r.b.code !== 'input_too_large', 'B1-5 control: a normal login body passes the guard', r.s);
  const e = await register('expert');
  r = await j('POST', '/api/experts', { bio: 'Experienced CFO.', img: 'javascript:alert(1)' }, auth(e.token));
  ok(r.s === 400 && /img/.test(r.b.error), 'B1-5 API: expert img must be a web link', `${r.s} ${r.b.error}`);
  r = await j('POST', '/api/experts', { bio: 'Experienced CFO with 20 years in audit.' }, auth(e.token));
  ok(r.s === 200, 'B1-5 control: a normal expert profile save works', r.s);
}

// ---------- B1-5 (SEC-15): migration 15 moves name-keyed KV rows to e-mail keys ----------
{
  const name = `Kvname ${uniq()}`;
  const email = `kv_${uniq()}@sbx.test`;
  await sql(`insert into users (email, full_name, role, password_hash) values ('${email}', '${name}', 'client', 'x')`);
  const nameKey = `client_upcoming_${name.toLowerCase()}`;
  const ambiguous = `Twin ${uniq()}`;
  await sql(`insert into users (email, full_name, role, password_hash) values ('a_${uniq()}@sbx.test', '${ambiguous}', 'client', 'x'), ('b_${uniq()}@sbx.test', '${ambiguous}', 'client', 'x')`);
  const ambKey = `client_upcoming_${ambiguous.toLowerCase()}`;
  await sql(`insert into kv_settings (key, value) values ('${nameKey}', '[{"id":"s1"}]'::jsonb), ('${ambKey}', '[{"id":"s2"}]'::jsonb), ('app_platform_sessions', coalesce((select value from kv_settings where key='app_platform_sessions'), '[]'::jsonb)) on conflict (key) do nothing`);
  await sql(MIG('20261208_15_kv_name_keys_to_email.sql'));
  let rows = (await sql(`select key, owner, value from kv_settings where key in ('${nameKey}', 'client_upcoming_${email}', '${ambKey}')`))[0].rows;
  const moved = rows.find((x) => x.key === `client_upcoming_${email}`);
  ok(moved && moved.owner === email && JSON.stringify(moved.value) === '[{"id":"s1"}]', 'MIG15 unique name → copied to the e-mail key with the right owner', JSON.stringify(rows));
  ok(!rows.some((x) => x.key === nameKey || x.key === ambKey), 'MIG15 name-keyed rows removed from kv_settings (ambiguous too)');
  const bk = (await sql(`select key, copied_to from kv_settings_name_keyed_backup_20261208 where key in ('${nameKey}', '${ambKey}') order by key`))[0].rows;
  ok(bk.length === 2 && bk.find((x) => x.key === nameKey)?.copied_to === `client_upcoming_${email}` && bk.find((x) => x.key === ambKey)?.copied_to === null, 'MIG15 both backed up; the ambiguous name was not copied', JSON.stringify(bk));
  ok((await sql(`select count(*)::int n from kv_settings where key = 'app_platform_sessions'`))[0].rows[0].n === 1, 'MIG15 global keys untouched');
  await sql(MIG('20261208_15_kv_name_keys_to_email.sql'));
  ok(true, 'MIG15 runs twice without error');
  await sql(MIG('20261208_15_kv_name_keys_to_email.rollback.sql'));
  rows = (await sql(`select key from kv_settings where key in ('${nameKey}', 'client_upcoming_${email}', '${ambKey}')`))[0].rows.map((x) => x.key).sort();
  ok(rows.length === 2 && rows.includes(nameKey) && rows.includes(ambKey), 'MIG15 rollback restores the name keys and removes the unchanged e-mail copy', rows.join(','));
  await sql(MIG('20261208_15_kv_name_keys_to_email.sql'));
  const h = await j('GET', '/api/health');
  ok(!(h.b.pending_migrations || []).includes('20261208_15_kv_name_keys_to_email'), 'MIG15 re-applied; /api/health does not list it as pending');
}

// ---------- Part C-1: no free wallet credit ----------
{
  await sql(MIG('20261209_16_withdrawal_requests.sql'));
  const c = await register('client');
  let r = await j('POST', '/api/wallet/deposit', { userEmail: c.email, userId: c.id, amount: 25000, idempotencyKey: 'free-' + uniq() }, auth(c.token));
  ok(r.s === 402 && r.b.code === 'payment_required', 'C1 a client cannot credit their own wallet without a verified payment', `${r.s} ${r.b.code}`);
  ok((await bal(c.token)) === 0, 'C1 balance still 0');
  const ex = await register('expert');
  r = await j('POST', '/api/wallet/deposit', { userEmail: ex.email, userId: ex.id, amount: 500 }, auth(ex.token));
  ok(r.s === 402, 'C1 an expert cannot either', r.s);
  r = await j('POST', '/api/wallet/deposit', { userEmail: c.email, userId: c.id, amount: 300, idempotencyKey: 'adm-' + uniq() }, auth(adm));
  ok(r.s === 200 && (await bal(c.token)) === 300, 'C1 control: admin manual credit still works', r.s);
  r = await j('POST', '/api/wallet/deposit', { userEmail: c.email, amount: 1 });
  ok(r.s === 401, 'C1 no session → 401', r.s);
  r = await j('POST', '/api/payment/create-order', { amount: 100 }, auth(c.token));
  ok(r.s === 503 && r.b.code === 'not_configured', 'C1 without Razorpay keys the online top-up says not_configured (nothing charged)', `${r.s} ${r.b.code}`);
  r = await j('POST', '/api/payment/create-order', { amount: 100, purpose: 'anything' }, auth(c.token));
  ok(r.s === 400, 'C1 unknown payment purpose refused', r.s);
  r = await j('POST', '/api/payment/verify', { paymentId: 'pay_x', orderId: 'order_x', signature: 'bad' }, auth(c.token));
  ok(r.s === 503 || r.s === 400, 'C1 verify with no keys / bad signature credits nothing', r.s);
  ok((await bal(c.token)) === 300, 'C1 balance unchanged after the refused attempts');
  r = await j('POST', '/api/payment/webhook', { event: 'payment.captured' });
  ok(r.s === 503 || r.s === 400, 'C1 webhook without a configured secret / signature credits nothing', r.s);
}

// ---------- Part C-2: project review cannot be marked paid without payment ----------
{
  const pr = null; // always build a fresh, known row
  if (pr) {
    const id = pr.project_review_id;
    let r = await j('POST', `/api/project-reviews/${id}/pay`, { paymentMethod: 'upi', transactionId: 'fake' }, auth(adm));
    ok(r.s === 402 && r.b.code === 'payment_required', 'C2 paymentMethod "upi" without a verified payment → 402', `${r.s} ${r.b.code}`);
    r = await j('POST', `/api/project-reviews/${id}/pay`, {}, auth(adm));
    ok(r.s === 402, 'C2 no method → 402', r.s);
    r = await j('POST', `/api/project-reviews/${id}/pay`, { paymentMethod: 'razorpay', paymentId: 'pay_1', orderId: 'order_1', signature: 'x' }, auth(adm));
    ok(r.s === 503 || r.s === 400, 'C2 razorpay with no keys / bad signature → refused', r.s);
    const after = (await sql(`select payment_status from project_reviews where project_review_id = '${id}'`))[0].rows[0];
    ok(after.payment_status !== 'PaymentSuccessful', 'C2 the review is still unpaid', after.payment_status);
  } else {
    // create one through the normal request flow
    const cl = await register('client');
    const ex = await register('expert');
    await sql(`update experts set verified = true where id = '${ex.id}'`);
    await j('POST', '/api/wallet/deposit', { userEmail: cl.email, userId: cl.id, amount: 20000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
    const req = await j('POST', '/api/project-reviews/request', { expertId: ex.id, expertEmail: ex.email, clientName: 'C2', requestNotes: 'C2', paymentMethod: 'wallet' }, auth(cl.token));
    const id = req.b.projectReview?.projectReviewId || req.b.projectReview?.id || req.b.id;
    // a legacy/unpaid row (the state /pay exists for); the client has no money left for a wallet payment
    await sql(`update project_reviews set payment_status = 'PaymentPending' where project_review_id = '${id}'`);
    await j('POST', '/api/wallet/deduct', { userEmail: cl.email, amount: await bal(cl.token) }, auth(cl.token));
    let r = await j('POST', `/api/project-reviews/${id}/pay`, { paymentMethod: 'upi' }, auth(cl.token));
    ok(req.s === 200 && r.s === 402 && r.b.code === 'payment_required', 'C2 paymentMethod "upi" without a verified payment → 402', `${req.s} ${r.s} ${r.b.code}`);
    const st = (await sql(`select payment_status from project_reviews where project_review_id = '${id}'`))[0].rows[0];
    ok(st && st.payment_status !== 'PaymentSuccessful', 'C2 the review is still unpaid', st?.payment_status);
    r = await j('POST', `/api/project-reviews/${id}/pay`, { paymentMethod: 'wallet' }, auth(cl.token));
    ok(r.s === 400 && /Insufficient/.test(r.b.error), 'C2 control: wallet payment path still runs (no funds → 400)', `${r.s} ${r.b.error}`);
  }
}

// ---------- Part C-3: withdrawals are requests an admin approves ----------
{
  const ex = await register('expert');
  const cl = await register('client');
  await j('POST', '/api/wallet/deposit', { userEmail: ex.email, userId: ex.id, amount: 1000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  let r = await j('POST', '/api/wallet/withdrawals', { amount: 1500 }, auth(ex.token));
  ok(r.s === 409 && r.b.code === 'insufficient_funds', 'C3 cannot request more than the balance', `${r.s} ${r.b.code}`);
  ok((await sql(`select count(*)::int n from withdrawal_requests where expert_email = '${ex.email}'`))[0].rows[0].n === 0, 'C3 a refused request leaves no row');
  r = await j('POST', '/api/wallet/withdrawals', { amount: 600 }, auth(ex.token));
  ok(r.s === 200 && r.b.request?.status === 'requested' && r.b.balance === 400, 'C3 request holds the amount (1000 → 400)', `${r.s} ${r.b.balance}`);
  const wd1 = r.b.request?.id;
  r = await j('POST', '/api/wallet/withdrawals', { amount: 400 }, auth(ex.token));
  const wd2 = r.b.request?.id;
  ok(r.s === 200 && r.b.balance === 0, 'C3 second request for the rest', `${r.s} ${r.b.balance}`);
  r = await j('POST', '/api/wallet/withdrawals', { amount: 10 }, auth(cl.token));
  ok(r.s === 403, 'C3 a client cannot request a withdrawal', r.s);
  r = await j('GET', '/api/wallet/withdrawals', null, auth(cl.token));
  ok(r.s === 200 && r.b.requests.length === 0, 'C3 a client sees no one else’s requests', `${r.s} ${r.b.requests?.length}`);
  r = await j('GET', '/api/wallet/withdrawals', null, auth(ex.token));
  ok(r.s === 200 && r.b.requests.length === 2, 'C3 the expert sees their own two requests', `${r.s} ${r.b.requests?.length}`);
  r = await j('POST', `/api/admin/withdrawals/${wd1}`, { action: 'paid', reference: 'UTR123456' }, auth(ex.token));
  ok(r.s === 403, 'C3 an expert cannot approve their own request', r.s);
  r = await j('POST', `/api/admin/withdrawals/${wd1}`, { action: 'paid' }, auth(adm));
  ok(r.s === 400, 'C3 marking paid needs the bank reference', r.s);
  r = await j('POST', `/api/admin/withdrawals/${wd1}`, { action: 'paid', reference: 'UTR123456' }, auth(adm));
  ok(r.s === 200 && r.b.request?.status === 'paid', 'C3 admin marks paid', r.s);
  r = await j('POST', `/api/admin/withdrawals/${wd1}`, { action: 'rejected' }, auth(adm));
  ok(r.s === 409, 'C3 a paid request cannot then be rejected (no double money)', r.s);
  const [a, b] = await Promise.all([
    j('POST', `/api/admin/withdrawals/${wd2}`, { action: 'rejected' }, auth(adm)),
    j('POST', `/api/admin/withdrawals/${wd2}`, { action: 'rejected' }, auth(adm))
  ]);
  ok([a.s, b.s].sort().join() === '200,409', 'C3 two admins rejecting at once: one wins, one 409', `${a.s} ${b.s}`);
  ok((await bal(ex.token)) === 400, 'C3 rejected amount returned exactly once (0 → 400)', await bal(ex.token));
  r = await j('GET', '/api/wallet/withdrawals?status=requested', null, auth(adm));
  ok(r.s === 200 && !r.b.requests.some((x) => x.id === wd1 || x.id === wd2), 'C3 admin open list no longer shows decided requests', r.s);
}

// ---------- Part C-4 + bundle checks ----------
{
  const src = fs.readFileSync(path.join(ROOT, 'src', 'services', 'razorpayService.ts'), 'utf8');
  ok(!/98765/.test(src) && !/localhost:5000/.test(src), 'C4 razorpayService has no placeholder phone and no localhost URL');
  const SBX = (process.env.SANDBOX_DIR || path.join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox')).replace(/\\/g, '/');
  const assets = path.join(SBX, 'app', 'dist', 'assets');
  ok(fs.existsSync(assets), 'bundle checks: sandbox build found', assets);
  if (fs.existsSync(assets)) {
    const js = fs.readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(assets, f), 'utf8')).join('\n');
    ok(!/Bank payout \(simulated\)/.test(js) && !/dispatched to your registered bank account/.test(js), 'C3 bundle: no "simulated bank payout" wording');
    ok(!/Opening Balance \(Migrated/.test(js), 'C1 bundle: no browser-balance → credit migration');
  }
  const page = await fetch(SITE + '/').then((x) => x.status).catch(() => 0);
  ok(page === 200, 'control: site still serves', page);
}

// ---------- B1-5 (SEC-20): sign-out on one device/instance ends the session on another instance ----------
{
  const W = (process.env.SANDBOX_DIR || path.join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox')).replace(/\\/g, '/');
  const B2 = 'http://127.0.0.1:5057';
  const child = spawn(process.execPath, ['server.js'], { cwd: `${W}/app`, env: { ...process.env, PORT: '5057', TOKEN_VERSION_CACHE_MS: '1000' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(B2 + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const u = await register('client');
    const login = async () => (await j('POST', '/api/auth/login', { email: u.email, password: 'GoodPass#2026' }, { 'x-forwarded-for': `10.88.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}` })).b.sessionToken;
    const phone = await login();
    const laptop = await login();
    let r = await j('GET', '/api/wallet', null, auth(laptop), B2);
    ok(r.s === 200, 'SEC-20 setup: laptop token works on instance 2 (identity now cached there)', r.s);
    r = await j('POST', '/api/auth/logout', {}, auth(phone));
    ok(r.s === 200, 'SEC-20 sign-out on the phone (instance 1)', r.s);
    await new Promise((res) => setTimeout(res, 1600));
    r = await j('GET', '/api/wallet', null, auth(laptop), B2);
    ok(r.s === 401, 'SEC-20 the laptop token stops working on instance 2 after the cache window', r.s);
    r = await j('GET', '/api/wallet', null, auth(phone));
    ok(r.s === 401, 'SEC-20 the phone token stops working on instance 1', r.s);
    const again = await login();
    r = await j('GET', '/api/wallet', null, auth(again), B2);
    ok(r.s === 200, 'SEC-20 control: signing in again works on both instances', r.s);
  } finally {
    child.kill();
  }
}

// ---------- B2-7 (BLOG-001): admin blog writes ask Vercel for a rebuild ----------
{
  let hits = 0;
  const hook = http.createServer((req, res) => { if (req.method === 'POST') hits++; res.writeHead(201); res.end('{}'); }).listen(5099, '127.0.0.1');
  const W = (process.env.SANDBOX_DIR || path.join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox')).replace(/\\/g, '/');
  const B3 = 'http://127.0.0.1:5058';
  const child = spawn(process.execPath, ['server.js'], { cwd: `${W}/app`, env: { ...process.env, PORT: '5058', VERCEL_DEPLOY_HOOK_URL: 'http://127.0.0.1:5099/hook' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(B3 + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const slug = 'rebuild-test-' + uniq();
    let r = await j('POST', '/api/admin/blogs', { title: 'Rebuild test', slug, excerpt: 'x', content: 'Body text.', category: 'General', status: 'draft' }, auth(adm), B3);
    ok(r.s === 200 && hits === 1, 'B2-7 saving an article triggers one rebuild', `${r.s} hits=${hits}`);
    const id = r.b.article?.id;
    r = await j('POST', '/api/admin/blogs', { title: '' }, auth(adm), B3);
    ok(r.s === 400 && hits === 1, 'B2-7 a refused write triggers no rebuild', `${r.s} hits=${hits}`);
    const c = await register('client');
    r = await j('POST', '/api/admin/blogs', { title: 'x', slug: 'x-' + uniq() }, auth(c.token), B3);
    ok(r.s === 403 && hits === 1, 'B2-7 a non-admin cannot trigger rebuilds', `${r.s} hits=${hits}`);
    if (id) {
      r = await j('DELETE', `/api/admin/blogs/${id}`, null, auth(adm), B3);
      ok(r.s === 200 && hits === 2, 'B2-7 deleting an article triggers a rebuild', `${r.s} hits=${hits}`);
    }
    r = await j('GET', '/api/blogs', null, {}, B3);
    ok(r.s === 200 && hits === 2, 'B2-7 public reads never trigger rebuilds', `${r.s} hits=${hits}`);
    r = await j('POST', '/api/admin/blogs', { title: 'No hook', slug: 'nohook-' + uniq(), content: 'x', status: 'draft' }, auth(adm));
    ok(r.s === 200, 'B2-7 control: without the hook setting, saving still works', r.s);
    if (r.b.article?.id) await j('DELETE', `/api/admin/blogs/${r.b.article.id}`, null, auth(adm));
  } finally {
    child.kill();
    hook.close();
  }
}

// ---------- B2-8 (UPL-001): abandoned uploads are cleaned up; a lost replacement leaves nothing ----------
{
  await sql(MIG('20261209_17_upload_intents.sql'));
  const ex = await register('expert');
  const H = auth(ex.token);
  const doc = { expertId: ex.id, docType: 'executive_cv', mimeType: 'application/pdf', size: 3000 };
  const stored = async () => (await fetch(`${SB}/__storage`).then((x) => x.json())).filter((k) => k.includes(ex.id));
  const intents = async () => (await sql(`select path from upload_intents where expert_id = '${ex.id}' order by path`))[0].rows.map((x) => x.path);
  const upload = async () => {
    const t = (await j('POST', '/api/expert-documents/prepare', doc, H)).b;
    await fetch(t.signedUrl, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: pdfBytes(2900) });
    return t.path;
  };
  const first = await upload();
  ok((await intents()).includes(first), 'B2-8 prepare records an upload intent');
  let r = await j('POST', '/api/expert-documents/sync-record', { ...doc, filePath: first, file_name: 'cv.pdf' }, H);
  ok(r.s === 200 && !(await intents()).includes(first), 'B2-8 a confirmed upload clears its intent', r.s);

  // two replacements started from the same version: one wins, the loser's file is deleted
  const a = await upload();
  const b = await upload();
  r = await j('POST', '/api/expert-documents/sync-record', { ...doc, filePath: a, oldFilePath: first, file_name: 'a.pdf' }, H);
  ok(r.s === 200, 'B2-8 first replacement wins', r.s);
  r = await j('POST', '/api/expert-documents/sync-record', { ...doc, filePath: b, oldFilePath: first, file_name: 'b.pdf' }, H);
  const keys = await stored();
  ok(r.s === 409 && !keys.some((k) => k.endsWith(b)) && keys.some((k) => k.endsWith(a)), 'B2-8 the losing replacement gets 409 and its file is removed; the winner stays', `${r.s} ${keys.length}`);
  ok(!keys.some((k) => k.endsWith(first)), 'B2-8 the replaced original was removed');

  // abandoned: prepared + uploaded, never confirmed
  const lost = await upload();
  r = await j('POST', '/api/admin/maintenance/cleanup-uploads', { olderThanHours: 24 }, auth(adm));
  ok(r.s === 200 && (await stored()).some((k) => k.endsWith(lost)), 'B2-8 a fresh unconfirmed upload is kept (younger than 24 h)', `${r.s} ${JSON.stringify(r.b)}`);
  await sql(`update upload_intents set created_at = now() - interval '25 hours' where path = '${lost}'`);
  r = await j('POST', '/api/admin/maintenance/cleanup-uploads', {}, auth(adm));
  const after = await stored();
  ok(r.s === 200 && r.b.removed >= 1 && !after.some((k) => k.endsWith(lost)), 'B2-8 an unconfirmed upload older than 24 h is deleted', JSON.stringify(r.b));
  ok(after.some((k) => k.endsWith(a)), 'B2-8 the current document is never deleted by the cleanup');
  ok(!(await intents()).includes(lost), 'B2-8 the old intent row is gone');
  // a stale intent that IS the current document: object kept, row removed
  await sql(`insert into upload_intents (path, expert_id, doc_type, created_at) values ('${a}', '${ex.id}', 'executive_cv', now() - interval '3 days') on conflict do nothing`);
  r = await j('POST', '/api/admin/maintenance/cleanup-uploads', {}, auth(adm));
  ok(r.s === 200 && (await stored()).some((k) => k.endsWith(a)), 'B2-8 a stale intent for the current document keeps the file', JSON.stringify(r.b));
  r = await j('POST', '/api/admin/maintenance/cleanup-uploads', {}, H);
  ok(r.s === 403, 'B2-8 only admins can run the cleanup', r.s);
  r = await j('GET', '/api/cron/cleanup-uploads');
  ok(r.s === 401, 'B2-8 the cron route needs CRON_SECRET', r.s);
  r = await j('GET', '/api/cron/cleanup-uploads', null, { authorization: 'Bearer wrong' });
  ok(r.s === 401, 'B2-8 a wrong cron secret is refused', r.s);
  const vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  ok((vj.crons || []).some((c) => c.path === '/api/cron/cleanup-uploads'), 'B2-8 vercel.json schedules the daily cleanup');
}

// ---------- B2-12 (SEC-10): with Upstash set, rate limits are shared by all server instances ----------
{
  const W = (process.env.SANDBOX_DIR || path.join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox')).replace(/\\/g, '/');
  // Minimal stand-in for the Upstash REST /pipeline API (only the commands server.js uses).
  const store = new Map();
  const get = (k) => { const e = store.get(k); if (e && e.exp && e.exp <= Date.now()) { store.delete(k); return null; } return e || null; };
  const mock = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer test-upstash-token') { res.writeHead(401); return res.end('{"error":"unauthorized"}'); }
      const out = JSON.parse(body || '[]').map(([cmd, k, a, b]) => {
        const e = get(k);
        switch (String(cmd).toUpperCase()) {
          case 'PING': return { result: 'PONG' };
          case 'INCR': { const n = (e ? Number(e.v) : 0) + 1; store.set(k, { v: n, exp: e?.exp || 0 }); return { result: n }; }
          case 'PEXPIRE': { if (!e || (b === 'NX' && e.exp)) return { result: 0 }; e.exp = Date.now() + Number(a); return { result: 1 }; }
          case 'PTTL': return { result: e ? (e.exp ? e.exp - Date.now() : -1) : -2 };
          case 'GET': return { result: e ? String(e.v) : null };
          case 'DEL': store.delete(k); return { result: e ? 1 : 0 };
          default: return { error: 'unsupported' };
        }
      });
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    });
  }).listen(5098, '127.0.0.1');
  const env = { ...process.env, RATE_LIMIT_SCALE: '1', UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:5098', UPSTASH_REDIS_REST_TOKEN: 'test-upstash-token' };
  const A = 'http://127.0.0.1:5065', B = 'http://127.0.0.1:5066', C = 'http://127.0.0.1:5067';
  const kids = [
    spawn(process.execPath, ['server.js'], { cwd: `${W}/app`, env: { ...env, PORT: '5065' }, stdio: 'ignore' }),
    spawn(process.execPath, ['server.js'], { cwd: `${W}/app`, env: { ...env, PORT: '5066' }, stdio: 'ignore' }),
    spawn(process.execPath, ['server.js'], { cwd: `${W}/app`, env: { ...env, PORT: '5067', UPSTASH_REDIS_REST_TOKEN: 'wrong-token' }, stdio: 'ignore' })
  ];
  try {
    for (const base of [A, B, C]) for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const hA = (await j('GET', '/api/health', null, {}, A)).b;
    ok(hA.rate_limits === 'shared' && !(hA.missing_optional_settings || []).some((w) => /UPSTASH/.test(w)), 'B2-12 health: Upstash answers, rate limits shared, Upstash no longer listed as missing', `${hA.rate_limits}`);
    const hC = (await j('GET', '/api/health', null, {}, C)).b;
    ok(hC.rate_limits === 'shared_unreachable' && (hC.missing_optional_settings || []).some((w) => /UPSTASH.*did not answer/.test(w)), 'B2-12 health: a wrong Upstash token is reported, not hidden', `${hC.rate_limits}`);
    const h1 = (await j('GET', '/api/health')).b;
    ok(h1.rate_limits === 'per_instance' && (h1.missing_optional_settings || []).some((w) => /^UPSTASH/.test(w)), 'B2-12 health: without Upstash the limits are per instance and it says so', h1.rate_limits);
    // auth-forgot allows 5 per 15 min per IP. 3 calls on each instance = 6: only a SHARED counter refuses one.
    const ip = { 'x-forwarded-for': `10.77.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}` };
    const codes = [];
    for (const base of [A, B, A, B, A, B]) codes.push((await j('POST', '/api/auth/forgot-password', { email: `nobody_${uniq()}@sbx.test` }, ip, base)).s);
    ok(codes.slice(0, 5).every((c) => c !== 429) && codes[5] === 429, 'B2-12 the limit holds across two server instances (6th call refused)', codes.join(','));
  } finally {
    kids.forEach((k) => k.kill());
    mock.close();
  }
}

// ---------- B1-1 walk-through findings (9 Dec 2026) ----------
{
  // 1) A switched-off feature is not an outage: payments not configured -> 503 tagged X-Feature-Unavailable
  const u = await register('client');
  const r = await j('POST', '/api/payment/create-order', { amount: 500 }, auth(u.token));
  ok(r.s === 503 && r.b.code === 'not_configured' && r.h.get('x-feature-unavailable') === '1', 'B1-1 payments not configured: 503 is tagged as a switched-off feature (no outage banner)', `${r.s} ${r.b.code} ${r.h.get('x-feature-unavailable')}`);
  const hl = await j('GET', '/api/health');
  ok(!hl.h.get('x-feature-unavailable'), 'B1-1 normal answers carry no feature-off tag');
  const apiAuthSrc = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'apiAuth.ts'), 'utf8');
  ok(/response\.status >= 500 && response\.headers\.get\('X-Feature-Unavailable'\) !== '1'/.test(apiAuthSrc), 'B1-1 browser skips the outage banner for switched-off features');
  // 2) The top-up dialog shows the UPI app picker / UPI ID only in demo builds, and makes no certification claim
  const cp = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'ClientPage.tsx'), 'utf8');
  ok(/\{DEMO_TOPUP && \(<>[\s\S]*Select UPI Payment App[\s\S]*Custom UPI VPA[\s\S]*<\/>\)\}/.test(cp) && !/NPCI Verified|256-bit/.test(cp), 'B1-1 wallet dialog: UPI picker only in demo mode, no unverified security claims');
  // 3) Phone top bar fits 375 px (tighter spacing below the sm breakpoint)
  const appSrc = fs.readFileSync(path.join(ROOT, 'src', 'App.tsx'), 'utf8');
  ok(/gap-2 sm:gap-3 py-2 px-3 sm:px-6 sticky top-0/.test(appSrc) && /ml-0\.5 pl-1\.5 sm:ml-1 sm:pl-2/.test(appSrc), 'B1-1 portal top bar uses phone spacing (no sideways scroll at 375 px)');
}

// ---------- B2-6 / B2-9 / B2-10 / B2-11: source and bundle checks ----------
{
  const SRC = path.join(ROOT, 'src');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx$/.test(e.name) ? [path.join(d, e.name)] : []);
  const tsx = walk(SRC).map((f) => [f, fs.readFileSync(f, 'utf8')]);
  // B2-6: every full-screen pop-up is a ModalSurface (dialog role, Escape, Tab trap, focus return)
  const loose = [];
  for (const [f, s] of tsx) {
    for (const m of s.matchAll(/<div\b[^>]*className="fixed inset-0 z-(?:50|\[100\])[^"]*"/g)) {
      const tail = s.slice(m.index, m.index + 400);
      if (/aria-hidden|pointer-events-none/.test(tail.slice(0, 200))) continue;
      const before = s.slice(Math.max(0, m.index - 120), m.index);
      if (/isLoading/.test(before)) continue; // loading spinners
      loose.push(`${path.basename(f)}:${s.slice(0, m.index).split('\n').length}`);
    }
  }
  ok(loose.length === 0, 'B2-6 no full-screen pop-up without dialog keyboard handling', loose.join(' '));
  // B2-6: no icon-only button without an accessible name
  const unnamed = [];
  for (const [f, s] of tsx) {
    let i = 0;
    while ((i = s.indexOf('<button', i)) >= 0) {
      const start = i; let k = i + 7, depth = 0, q = null;
      for (; k < s.length; k++) { const c = s[k]; if (q) { if (c === q) q = null; continue; } if (depth === 0 && (c === '"' || c === "'" || c === '`')) { q = c; continue; } if (c === '{') depth++; else if (c === '}') depth--; else if (c === '>' && depth === 0) break; }
      const attrs = s.slice(start, k); const close = s.indexOf('</button>', k); i = k;
      if (s[k - 1] === '/' || close < 0 || /aria-label|aria-labelledby|title=/.test(attrs)) continue;
      const inner = s.slice(k + 1, close).replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
      if (/<[A-Z]/.test(inner) && inner.replace(/<([A-Z][A-Za-z0-9]*)\b(?:[^>{}]|\{[^{}]*\})*\/>/g, '').trim() === '') unnamed.push(`${path.basename(f)}:${s.slice(0, start).split('\n').length}`);
    }
  }
  ok(unnamed.length === 0, 'B2-6 every icon-only button has an accessible name', unnamed.join(' '));
  // B2-6: every file picker has an accessible name (KYC uploads were unlabeled)
  const bareFile = [];
  for (const [f, s] of tsx) {
    for (const m of s.matchAll(/<input\b(?:[^>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*?type="file"(?:[^>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*>/g)) {
      if (!/aria-label|aria-labelledby|id=/.test(m[0])) bareFile.push(`${path.basename(f)}:${s.slice(0, m.index).split('\n').length}`);
    }
  }
  ok(bareFile.length === 0, 'B2-6 every file upload input has an accessible name', bareFile.join(' '));
  // B2-9: the expert portal no longer builds its review list from other people's browser data
  const expertSrc = fs.readFileSync(path.join(SRC, 'pages', 'ExpertPage.tsx'), 'utf8');
  ok(!/getItem\('app_platform_reviews'\)/.test(expertSrc) && !/rClean === "jk"/.test(expertSrc), 'B2-9 expert reviews come only from the server (no app_platform_reviews scan, no name guessing)');
  // B2-11: touch targets and the signed-out 401
  const css = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8');
  ok(/@media \(pointer: coarse\)[\s\S]*min-height: 44px/.test(css), 'B2-11 touch screens: controls are at least 44 px');
  const eng = fs.readFileSync(path.join(SRC, 'services', 'notificationEngine.ts'), 'utf8');
  ok(/if \(!token\) return Promise\.resolve\(false\);/.test(eng) && /notification-config', \{ headers: \{ Authorization/.test(eng), 'B2-11 notification config is only requested with a token that is actually sent');
  // B2-10: framer-motion features are not part of the first download
  const SBXD = path.join((process.env.SANDBOX_DIR || path.join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox')), 'app', 'dist');
  const html = fs.readFileSync(path.join(SBXD, 'index.html'), 'utf8');
  const first = [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]);
  const bytes = first.reduce((n, f) => n + fs.statSync(path.join(SBXD, 'assets', f)).size, 0);
  ok(!first.some((f) => /motion|features/i.test(f)), 'B2-10 motion features load after first paint', first.join(','));
  ok(bytes < 600_000, 'B2-10 first-load JavaScript under 600 KB (was 625 KB)', bytes);
  ok(fs.readdirSync(path.join(SBXD, 'assets')).some((f) => /^motionFeatures-.*\.js$/.test(f)), 'B2-10 a separate motionFeatures chunk exists');
  // B1-3: legal pages take the owner's values (never invented) and describe the real wallet flow
  const legal = fs.readFileSync(path.join(SRC, 'components', 'LegalPage.tsx'), 'utf8');
  const siteCfg = fs.readFileSync(path.join(SRC, 'config', 'site.ts'), 'utf8');
  ok(['VITE_LEGAL_ENTITY', 'VITE_REGISTERED_ADDRESS', 'VITE_GRIEVANCE_OFFICER'].every((k) => siteCfg.includes(`env.${k} || ''`)), 'B1-3 legal details come only from the owner settings (empty default, nothing invented)');
  ok(/Grievance Officer/.test(legal) && /Awaiting publication/.test(legal), 'B1-3 contact page shows the Grievance Officer section and "awaiting publication" until set');
  ok(/Razorpay/.test(legal) && /withdrawal/.test(legal), 'B1-3 terms describe paid wallet top-ups and admin-reviewed withdrawals');
  // B1-4: when live updates are down, portals refresh bookings every 30 s (not only every 5 min)
  const bookSvc = fs.readFileSync(path.join(SRC, 'services', 'consultationBookingService.ts'), 'utf8');
  ok(/onLiveDown\?\.?|onLiveDown \?/.test(bookSvc) && /status === 'SUBSCRIBED'/.test(bookSvc) && /liveDownRefreshMs = 30_000/.test(bookSvc), 'B1-4 booking listener tracks the live connection and has a 30 s fallback');
  for (const f of ['pages/ClientPage.tsx', 'pages/ExpertPage.tsx', 'components/AdminGovernancePortal.tsx']) {
    ok(/subscribeToBookingsRealtime\(\{[\s\S]{0,300}onLiveDown:/.test(fs.readFileSync(path.join(SRC, f), 'utf8')), `B1-4 ${path.basename(f)} refreshes bookings while live updates are down`);
  }
  ok(fs.existsSync(path.join(ROOT, 'scripts', 'checkRealtime.mjs')), 'B1-4 owner has a one-command live realtime check (scripts/checkRealtime.mjs)');
  // B2-10 (PERF-007): fonts are self-hosted with font-display: swap and the Latin files are preloaded
  ok(!/fonts\.googleapis|fonts\.gstatic/.test(html), 'B2-10 no Google Fonts request in the page');
  ok(/rel="preload" href="\/assets\/inter-latin-wght-normal-[^"]+\.woff2" as="font"/.test(html), 'B2-10 main font file is preloaded');
  const cssFiles = fs.readdirSync(path.join(SBXD, 'assets')).filter((f) => f.endsWith('.css'));
  const allCss = cssFiles.map((f) => fs.readFileSync(path.join(SBXD, 'assets', f), 'utf8')).join('\n');
  ok(/font-family:\s*["']?Inter Variable/.test(allCss) && /font-display:\s*swap/.test(allCss) && !/@font-face[^}]*font-display:\s*block/.test(allCss), 'B2-10 self-hosted fonts use font-display: swap');
  const vjson = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
  ok(!/fonts\.googleapis|fonts\.gstatic/.test(vjson), 'B2-10 CSP no longer allows Google Fonts hosts');
  // B2-10 (PERF-005): images carry width and height so the page does not jump while they load
  const noSize = [];
  for (const [f, s] of tsx) {
    if (/DocumentViewerModal/.test(f)) continue; // user files of unknown size, shown inside a dialog
    for (const m of s.matchAll(/<img\b(?:[^>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*?\/?>/g)) {
      if (!/\bwidth=/.test(m[0]) || !/\bheight=/.test(m[0])) noSize.push(`${path.basename(f)}:${s.slice(0, m.index).split('\n').length}`);
    }
  }
  ok(noSize.length === 0, 'B2-10 every image has width and height', noSize.join(' '));
}

report();
