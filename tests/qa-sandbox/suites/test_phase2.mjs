// Phase 2 regression suite (8 Dec 2026): one block per fixed register ID.
// Run: node tests/qa-sandbox/suites/test_phase2.mjs   (sandbox must be running: sh tests/qa-sandbox/run.sh)
import { j, ok, report, auth, register, adminToken, freshIp, uniq, sql, SITE } from './lib.mjs';

const ip = () => ({ 'x-forwarded-for': freshIp() });

// ---------- SEC-01: registration can never take over an existing id ----------
{
  const victim = await register('expert');
  ok(victim.res.s === 200 && victim.id, 'SEC-01 setup: victim expert registered', victim.res.s);
  const atk = await j('POST', '/api/auth/register', { email: `atk_${uniq()}@sbx.test`, password: 'Abcdefg1Z!', name: 'Eve Attacker', role: 'expert', title: 'CEO', phone: '9876543210', id: victim.id, years: 10, acceptedTerms: true }, ip());
  ok(atk.s === 200 && atk.b.user?.id && atk.b.user.id !== victim.id, 'SEC-01 body "id" is ignored: attacker gets a new id', `${atk.s} ${atk.b.user?.id}`);
  const bad = await j('POST', '/api/auth/register', { email: `x y${uniq()}@evil.io`, password: 'Abcdefg1Z!', name: 'Eve', role: 'expert', title: 'CEO', phone: '9876543210', id: victim.id, years: 10, acceptedTerms: true }, ip());
  ok(bad.s === 400 && !bad.b.sessionToken, 'SEC-01 e-mail with a space is refused, no token', `${bad.s} ${bad.b.error}`);
  for (const e of [`e${uniq()}@x.io,client_id.neq.~`, `a(${uniq()})@x.io`, `"q${uniq()}"@x.io`, `no-at-${uniq()}.io`, `a..b${uniq()}@x.io`]) {
    const r = await j('POST', '/api/auth/register', { email: e, password: 'Abcdefg1Z!', name: 'Bad Mail', role: 'client', phone: '9876543210' , acceptedTerms: true }, ip());
    ok(r.s === 400, `SEC-01/SEC-05 malformed e-mail refused: ${e.replace(/[a-z0-9]{8,}/, '…')}`, r.s);
  }
  // victim's expert row untouched
  const v = await sql(`select name, email, verified from experts where id = '${victim.id}'`);
  ok(v[0].rows[0]?.email === victim.email && v[0].rows[0]?.name === 'Test expert', 'SEC-01 victim experts row unchanged', JSON.stringify(v[0].rows[0]));
  // duplicate registration of an existing e-mail = 409, nothing overwritten
  const dup = await j('POST', '/api/auth/register', { email: victim.email, password: 'Other#Pass2026', name: 'Dup', role: 'client', phone: '9876543210' , acceptedTerms: true }, ip());
  ok(dup.s === 409 && !dup.b.sessionToken, 'SEC-01 existing e-mail → 409, no token', dup.s);
  const login = await j('POST', '/api/auth/login', { email: victim.email, password: 'GoodPass#2026' }, ip());
  ok(login.s === 200 && login.b.user?.id === victim.id, 'SEC-01 victim can still sign in with the original password', login.s);
}

// ---------- SEC-02: allow-listed admin e-mail cannot be claimed by sign-up ----------
{
  await sql(`delete from users where email = 'admin@sbx.test'`);
  const r = await j('POST', '/api/auth/register', { email: 'admin@sbx.test', password: 'Abcdefg1Z!', name: 'Fake Admin', role: 'client', phone: '9876543210' , acceptedTerms: true }, ip());
  ok(r.s === 403 && !r.b.sessionToken, 'SEC-02 sign-up with the admin e-mail is refused (403), no token', `${r.s} ${r.b.code}`);
  const r2 = await j('POST', '/api/auth/register', { email: `wannabe_${uniq()}@sbx.test`, password: 'Abcdefg1Z!', name: 'Wannabe', role: 'admin', phone: '9876543210', acceptedTerms: true }, ip());
  ok(r2.s === 200 && r2.b.user?.role === 'client', 'SEC-02 role "admin" in the body becomes client', `${r2.s} ${r2.b.user?.role}`);
  const tok = await adminToken();
  const v = await j('GET', '/api/auth/verify-admin', null, auth(tok));
  ok(v.b.authenticated === true, 'SEC-02 owner-created admin account still signs in and verifies (control)', JSON.stringify(v.b).slice(0, 80));
  const h = await j('GET', '/api/health');
  ok(h.s === 200 && !(h.b.missing_optional_settings || []).includes('ADMIN_EMAILS'), 'SEC-02 health: ADMIN_EMAILS set in sandbox → not reported', JSON.stringify(h.b.missing_optional_settings));
}

// ---------- AUTH-001: password rule incl. repeated characters ----------
{
  for (const [pw, why] of [['aaaaaaaa', 'one repeated character'], ['zzzzzzzzzzzz', '12 repeated characters'], ['Abc\ndefg12', 'newline inside'], ['x'.repeat(129) + 'A1', '131 characters'], ['Password123', 'starts with "password"'], ['1234567', '7 characters']]) {
    const r = await j('POST', '/api/auth/register', { email: `pw_${uniq()}@sbx.test`, password: pw, name: 'Pw Test', role: 'client', phone: '9876543210', acceptedTerms: true }, ip());
    ok(r.s === 400, `AUTH-001 refused: ${why}`, `${r.s} ${r.b.error}`);
  }
  const good = await j('POST', '/api/auth/register', { email: `pwok_${uniq()}@sbx.test`, password: 'Abcdefg1', name: 'Pw Ok', role: 'client', phone: '9876543210', acceptedTerms: true }, ip());
  ok(good.s === 200, 'AUTH-001 an ordinary 8-character password is accepted (control)', good.s);
}

// ---------- SEC-03: path case cannot skip the project-review guard ----------
{
  const c = await register('client');
  for (const p of ['/api/project-reviews/activity', '/api/project-reviews/Activity', '/api/project-reviews/ACTIVITY', '/api/Project-Reviews/activity']) {
    const r = await j('GET', p, null, auth(c.token));
    ok(r.s === 403 || r.s === 404, `SEC-03 client cannot read the admin feed via ${p}`, r.s);
  }
  const adm = await adminToken();
  const a = await j('GET', '/api/project-reviews/activity', null, auth(adm));
  ok(a.s === 200, 'SEC-03 admin still reads the activity feed (control)', a.s);
  const pr = await j('POST', '/api/project-reviews/Request', { clientId: 'victim', clientEmail: 'victim@sbx.test', expertId: 'x' }, auth(c.token));
  ok(pr.s === 404, 'SEC-03 POST …/Request (capital R) is not a route any more', pr.s);
}

// ---------- SEC-04 / PERF-004: no login alias; lockout holds and resets ----------
{
  const v = await register('client');
  const alias = await j('POST', '/api/auth', { email: v.email, password: 'GoodPass#2026' }, ip());
  ok(alias.s === 404 && !alias.b.sessionToken, 'SEC-04 POST /api/auth is no longer a login route', alias.s);
  const reg2 = await j('POST', '/api/auth/x/register', { email: `alias_${uniq()}@sbx.test`, password: 'GoodPass#2026', name: 'Alias', role: 'client', phone: '9876543210' }, ip());
  ok(reg2.s === 404, 'SEC-04 POST /api/auth/x/register is not a register alias', reg2.s);
  // success resets the counter: 9 wrong, 1 right, 9 wrong → still not locked
  const loginIp = ip();
  for (let i = 0; i < 9; i++) await j('POST', '/api/auth/login', { email: v.email, password: 'Wrong#' + i }, loginIp);
  const good = await j('POST', '/api/auth/login', { email: v.email, password: 'GoodPass#2026' }, loginIp);
  ok(good.s === 200, 'PERF-004 9 failures then the right password signs in', good.s);
  let last;
  for (let i = 0; i < 9; i++) last = await j('POST', '/api/auth/login', { email: v.email, password: 'Wrong#b' + i }, loginIp);
  ok(last.s === 401, 'PERF-004 a successful sign-in reset the failure count (9 more → 401, not 429)', last.s);
  last = await j('POST', '/api/auth/login', { email: v.email, password: 'Wrong#c' }, loginIp);
  const locked = await j('POST', '/api/auth/login', { email: v.email, password: 'GoodPass#2026' }, loginIp);
  ok(locked.s === 429 && locked.b.code === 'account_locked', 'PERF-004 10 failures in a row lock the account even for the right password', `${last.s} → ${locked.s}`);
  const upper = await j('POST', '/api/auth/login', { email: ' ' + v.email.toUpperCase() + ' ', password: 'GoodPass#2026' }, loginIp);
  ok(upper.s === 429, 'PERF-004 lock cannot be dodged with upper case / spaces', upper.s);
}

// ---------- SEC-05: bookings list shows only the caller's own rows ----------
{
  const exp = await register('expert');
  const c1 = await register('client');
  const c2 = await register('client');
  const today = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await sql(`insert into bookings (id, client_id, client_email, client_name, expert_id, expert_email, expert_name, booking_date, start_time, end_time, status, price) values ('bk-${uniq()}', '${c1.id}', '${c1.email}', 'C1', '${exp.id}', '${exp.email}', 'E', '${today}', '10:00', '11:00', 'pending', 500)`);
  const r2 = await j('GET', '/api/bookings', null, auth(c2.token));
  const rows2 = r2.b.bookings || [];
  ok(r2.s === 200 && rows2.every((b) => (b.client_email || b.clientEmail) === c2.email), 'SEC-05 another client sees none of c1\'s bookings', `${r2.s} n=${rows2.length}`);
  const r1 = await j('GET', '/api/bookings', null, auth(c1.token));
  ok(r1.s === 200 && (r1.b.bookings || []).length === 1, 'SEC-05 the owner still sees their booking (control)', `${r1.s} n=${(r1.b.bookings || []).length}`);
  const re = await j('GET', '/api/bookings', null, auth(exp.token));
  ok(re.s === 200 && (re.b.bookings || []).length === 1, 'SEC-05 the expert sees the booking made with them (control)', `${re.s} n=${(re.b.bookings || []).length}`);
}

// ---------- SEC-09: a Supabase Auth sign-up cannot become an existing app account ----------
{
  // a "legacy" app account that has a users row but no Supabase Auth user
  const legacyEmail = `legacy_${uniq()}@sbx.test`;
  await sql(`insert into users (email, password_hash, full_name, role) values ('${legacyEmail}', 'x', 'Legacy User', 'client')`);
  const su = await j('POST', '/auth/v1/signup', { email: legacyEmail, password: 'Attacker#2026' }, { apikey: 'anon-sbx-key' }, 'http://127.0.0.1:54401');
  const at = su.b.access_token;
  ok(Boolean(at), 'SEC-09 setup: public Supabase sign-up for an existing app e-mail', su.s);
  const me = await j('GET', '/api/auth/me', null, auth(at));
  ok(me.s === 401, 'SEC-09 that Auth token is NOT accepted as the app account', me.s);
  // admin e-mail: Auth-only sign-up never becomes admin
  await sql(`delete from users where email = 'admin@sbx.test'`);
  const su2 = await j('POST', '/auth/v1/signup', { email: 'admin@sbx.test', password: 'Attacker#2026' }, { apikey: 'anon-sbx-key' }, 'http://127.0.0.1:54401');
  const va = await j('GET', '/api/auth/verify-admin', null, auth(su2.b.access_token));
  ok(va.b.authenticated !== true, 'SEC-09 Auth-only sign-up with the admin e-mail is not admin', JSON.stringify(va.b).slice(0, 80));
  const kp = await j('GET', '/api/admin/kpis', null, auth(su2.b.access_token));
  ok(kp.s === 403 || kp.s === 401, 'SEC-09 …and cannot call admin routes', kp.s);
  await fetch('http://127.0.0.1:54401/auth/v1/admin/users', { headers: { apikey: 'service-sbx-key', authorization: 'Bearer service-sbx-key' } });
  // a normal registered account keeps working through its Supabase Auth login (control)
  const c = await register('client');
  const si = await j('POST', '/auth/v1/token?grant_type=password', { email: c.email, password: 'GoodPass#2026' }, { apikey: 'anon-sbx-key' }, 'http://127.0.0.1:54401');
  const me2 = await j('GET', '/api/auth/me', null, auth(si.b.access_token));
  ok(me2.s === 200 && me2.b.user?.email === c.email, 'SEC-09 a real account still works with its own Supabase Auth login (control)', `${si.s} ${me2.s}`);
}

// ---------- DATA-01 / SEC-13: a paid slot can never be freed or locked without checkout ----------
{
  const adm = await adminToken();
  const ex = await register('expert');
  const cl = await register('client');
  const other = await register('client');
  await sql(`update experts set verified = true where id = '${ex.id}'`);
  const day = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10);
  const mk = async (t) => (await j('POST', '/api/availability', { expertId: ex.id, availabilityDate: day, startTime: t, endTime: t.replace(/^0(\d)/, (m, h) => '0' + (Number(h) + 1)) }, auth(ex.token))).b.availability?.id;
  const sid = await mk('06:00 AM');
  const sid2 = await mk('08:00 AM');
  ok(Boolean(sid && sid2), 'DATA-01 setup: expert slots created');
  // the old "lock without paying" route is gone, for everyone
  for (const who of [['client', cl.token], ['expert', ex.token], ['admin', adm]]) {
    const r = await j('POST', '/api/availability/book', { slotId: sid2, bookingId: 'x-' + uniq() }, auth(who[1]));
    ok(r.s === 410, `SEC-13 /api/availability/book removed (${who[0]} → 410)`, r.s);
  }
  const st2 = await sql(`select status from expert_availability where id = '${sid2}'`);
  ok(st2[0].rows[0]?.status === 'AVAILABLE', 'SEC-13 the slot stays AVAILABLE after those calls', st2[0].rows[0]?.status);
  // paid checkout
  await j('POST', '/api/wallet/deposit', { userEmail: cl.email, userId: cl.id, amount: 5000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  const bid = 'book-' + uniq();
  const co = await j('POST', '/api/bookings/checkout', { slotId: sid, bookingId: bid, topic: 'Data-01 check' }, auth(cl.token));
  ok(co.s === 200 && co.b.success && co.b.booking?.id === bid, 'DATA-01 checkout books and pays in one call', co.s);
  ok(co.b.booking?.client_name === 'Test client', 'AUTH-003 checkout stores the real account name, not a placeholder', co.b.booking?.client_name);
  // the old page logic released the slot after a paid checkout; that must now be refused
  for (const who of [['client', cl.token], ['expert', ex.token], ['admin', adm]]) {
    const r = await j('POST', '/api/availability/release', { slotId: sid, bookingId: bid }, auth(who[1]));
    ok(r.s === 409 && r.b.code === 'booking_active', `SEC-13 release of a paid slot refused (${who[0]} → 409)`, r.s);
  }
  const rs = await j('POST', '/api/availability/release', { slotId: sid }, auth(other.token));
  ok(rs.s === 403 || rs.s === 409, 'SEC-13 a stranger cannot release it either', rs.s);
  const st = await sql(`select status, booking_id from expert_availability where id = '${sid}'`);
  ok(st[0].rows[0]?.status === 'BOOKED' && st[0].rows[0]?.booking_id === bid, 'DATA-01 the paid slot is still BOOKED and linked to the booking', JSON.stringify(st[0].rows[0]));
  // a second client cannot take the same slot
  await j('POST', '/api/wallet/deposit', { userEmail: other.email, userId: other.id, amount: 5000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  const co2 = await j('POST', '/api/bookings/checkout', { slotId: sid, bookingId: 'book-' + uniq(), topic: 'Double' }, auth(other.token));
  ok(co2.s === 409 && !co2.b.success, 'DATA-01 a second checkout on the same slot is refused (no double booking)', `${co2.s} ${co2.b.code}`);
  const n = await sql(`select count(*)::int as n from bookings where id like 'book-%' and expert_id = '${ex.id}'`);
  ok(n[0].rows[0].n === 1, 'DATA-01 exactly one booking row exists for the expert', n[0].rows[0].n);
  // a released slot that has NO live booking can still be cleaned up by its expert (control)
  await sql(`update expert_availability set status = 'BOOKED', booking_id = 'stale-${uniq()}' where id = '${sid2}'`);
  const rel2 = await j('POST', '/api/availability/release', { slotId: sid2 }, auth(ex.token));
  ok(rel2.s === 200, 'SEC-13 a stuck lock without a live booking can still be released by the expert (control)', rel2.s);
  // the browser bundle no longer contains the anon slot update or the /book call
  const html = await (await fetch(SITE + '/')).text();
  const js = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  let bundle = '';
  for (const u of js) bundle += await (await fetch(SITE + u)).text();
  const chunkNames = [...bundle.matchAll(/assets\/[\w.-]+\.js/g)].map((m) => '/' + m[0]);
  for (const u of [...new Set(chunkNames)].slice(0, 80)) bundle += await (await fetch(SITE + u)).text();
  ok(!bundle.includes('/api/availability/book'), 'DATA-01 no front-end code calls /api/availability/book any more');
  ok(!bundle.includes('/api/availability/release'), 'DATA-01 no front-end code releases a slot after checkout');
}

// ---------- FOOT-002: the 13 footer links are back as real links ----------
{
  const html = await (await fetch(SITE + '/')).text();
  const js = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  let bundle = '';
  for (const u of js) bundle += await (await fetch(SITE + u)).text();
  for (const u of [...new Set([...bundle.matchAll(/assets\/[\w.-]+\.js/g)].map((m) => '/' + m[0]))].slice(0, 80)) bundle += await (await fetch(SITE + u)).text();
  for (const label of ['How It Works', 'For Organizations', 'Stories & Impact', 'About Mentora', 'Blogs & Articles', 'Find an Expert', 'Browse Advisors', 'Book a Session', 'Project Review', 'Client Portal', 'Become an Expert', 'Expert Sign In', 'Expert Portal']) {
    ok(bundle.includes(label), `FOOT-002 footer link text present: ${label}`);
  }
  for (const path of ['/about', '/blogs', '/client', '/expert', '/login', '/terms']) {
    const r = await fetch(SITE + path);
    ok(r.status === 200, `FOOT-002 footer link target ${path} serves the app (200)`, r.status);
  }
}

// ---------- RT-01 / DATA-02 / ALL-003: bookings only through the API, scoped re-reads ----------
{
  const adm = await adminToken();
  const ex = await register('expert');
  const cl = await register('client');
  const stranger = await register('client');
  await sql(`update experts set verified = true where id = '${ex.id}'`);
  const day = new Date(Date.now() + 4 * 86400e3).toISOString().slice(0, 10);
  const slot = (await j('POST', '/api/availability', { expertId: ex.id, availabilityDate: day, startTime: '07:00 AM', endTime: '08:00 AM' }, auth(ex.token))).b.availability?.id;
  await j('POST', '/api/wallet/deposit', { userEmail: cl.email, userId: cl.id, amount: 5000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  const bid = 'book-' + uniq();
  const co = await j('POST', '/api/bookings/checkout', { slotId: slot, bookingId: bid, topic: 'RT-01 check' }, auth(cl.token));
  ok(co.s === 200 && co.b.booking?.id === bid, 'RT-01 setup: paid booking created', co.s);

  // POST /api/bookings is admin-only now: a client cannot create an unpaid booking row
  const raw = await j('POST', '/api/bookings', { id: 'book-' + uniq(), expertId: ex.id, clientEmail: cl.email, date: day, time: '09:00 AM', price: 1 }, auth(cl.token));
  ok(raw.s === 403 && raw.b.code === 'use_checkout', 'DATA-01 a client POST /api/bookings is refused (403 use_checkout)', `${raw.s} ${raw.b.code}`);
  const rawEx = await j('POST', '/api/bookings', { id: 'book-' + uniq(), expertId: ex.id, clientEmail: cl.email, date: day, time: '09:00 AM', price: 1 }, auth(ex.token));
  ok(rawEx.s === 403, 'DATA-01 an expert POST /api/bookings is refused (403)', rawEx.s);
  const anon = await j('POST', '/api/bookings', { id: 'book-' + uniq(), expertId: ex.id, clientEmail: cl.email }, {});
  ok(anon.s === 401 || anon.s === 403, 'DATA-01 an anonymous POST /api/bookings is refused', anon.s);

  // RT-01: the realtime re-read (GET /api/bookings?id=) returns the row only to people who may see it
  const rows = (r) => (Array.isArray(r.b) ? r.b : (r.b.bookings || r.b.data || []));
  const own = await j('GET', `/api/bookings?id=${encodeURIComponent(bid)}&limit=1`, null, auth(cl.token));
  ok(own.s === 200 && rows(own).length === 1 && rows(own)[0].id === bid, 'RT-01 the client re-reads its own booking by id', `${own.s} ${rows(own).length}`);
  const exr = await j('GET', `/api/bookings?id=${encodeURIComponent(bid)}&limit=1`, null, auth(ex.token));
  ok(exr.s === 200 && rows(exr).length === 1, 'RT-01 the expert re-reads the booking by id', `${exr.s} ${rows(exr).length}`);
  const str = await j('GET', `/api/bookings?id=${encodeURIComponent(bid)}&limit=1`, null, auth(stranger.token));
  ok(str.s === 200 ? rows(str).length === 0 : str.s === 403, 'RT-01 another client gets nothing for that id (a spoofed broadcast leaks no data)', `${str.s} ${rows(str).length}`);
  const noauth = await j('GET', `/api/bookings?id=${encodeURIComponent(bid)}&limit=1`, null, {});
  ok(noauth.s === 401 || noauth.s === 403, 'RT-01 the re-read needs a session', noauth.s);
  const bad = await j('GET', `/api/bookings?id=${encodeURIComponent("x' or 1=1 --")}&limit=1`, null, auth(adm));
  ok(bad.s === 400 || (bad.s === 200 && rows(bad).length === 0), 'RT-01 a malformed id is rejected, not used in a query', `${bad.s} ${rows(bad).length}`);

  // DATA-02: a status change goes through the API and is really stored; a stranger's change is refused
  const sp = await j('PATCH', `/api/bookings/${encodeURIComponent(bid)}`, { status: 'confirmed' }, auth(stranger.token));
  ok(sp.s === 403 || sp.s === 404, 'DATA-02 a stranger cannot change the booking status', sp.s);
  const ep = await j('PATCH', `/api/bookings/${encodeURIComponent(bid)}`, { status: 'confirmed' }, auth(ex.token));
  const st = await sql(`select status from bookings where id = '${bid}'`);
  ok(ep.s === 200 && st[0].rows[0]?.status === 'accepted', 'DATA-02 the expert accepts and the database really says accepted (canonical for confirmed)', `${ep.s} ${st[0].rows[0]?.status}`);
  const gone = await j('PATCH', `/api/bookings/book-does-not-exist-${uniq()}`, { status: 'confirmed' }, auth(ex.token));
  ok(gone.s >= 400, 'DATA-02 updating a booking that does not exist reports an error (no fake success)', gone.s);

  // ALL-003: the shipped JavaScript no longer reads or writes these tables directly
  const html = await (await fetch(SITE + '/')).text();
  let bundle = '';
  for (const m of html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)) bundle += await (await fetch(SITE + m[1])).text();
  for (const u of [...new Set([...bundle.matchAll(/assets\/[\w.-]+\.js/g)].map((m) => '/' + m[0]))].slice(0, 120)) bundle += await (await fetch(SITE + u)).text();
  for (const t of ['bookings', 'expert_availability', 'users', 'domains', 'expert_documents']) {
    const hit = new RegExp(`\.from\(\s*["'\`]${t}["'\`]\s*\)`).test(bundle);
    ok(!hit, `ALL-003 no direct browser query on "${t}" in the bundle`);
  }
  ok(!/\.storage\s*\.from\([^)]*\)\s*\.(remove|createSignedUrl)\(/.test(bundle), 'ALL-003 no direct storage remove/createSignedUrl in the bundle');
  ok(!/["'`]postgres_changes["'`]\s*,\s*\{\s*event/.test(bundle), 'RT-01 no postgres_changes listeners left in app code');
}

report();
