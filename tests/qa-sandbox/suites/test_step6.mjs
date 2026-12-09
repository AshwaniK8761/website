// Step 6 (8 Dec 2026): migrations 09–11 on the SANDBOX only, tested before, after, re-run, rollback, re-apply.
// Run: node tests/qa-sandbox/suites/test_step6.mjs   (sandbox running, migrations 09–11 NOT yet applied)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { j, ok, report, auth, register, adminToken, freshIp, uniq, sql, API } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const mig = (f) => fs.readFileSync(path.join(root, 'supabase', 'migrations', f), 'utf8');
const M = ['20261208_09_users_terms_consent', '20261208_10_notification_rules', '20261208_11_newsletter_subscribers'];
const applyAll = async () => { for (const m of M) await sql(mig(m + '.sql')); };
const rollbackAll = async () => { for (const m of [...M].reverse()) await sql(mig(m + '.rollback.sql')); };
const ip = () => ({ 'x-forwarded-for': freshIp() });
const rows = (r) => r[0]?.rows || [];
const health = async () => (await j('GET', '/api/health')).b;
const regBody = (extra = {}) => ({ email: `s6_${uniq()}@sbx.test`, password: 'GoodPass#2026', name: 'Step Six', role: 'client', phone: '+91 98765 43210', ...extra });
const rule = (over = {}) => ({ id: 'rule-kyc-approved', eventName: 'kyc_approved', title: 'KYC Approved', description: 'x', recipientTypes: ['expert'], channels: ['in_app', 'email'], templateId: 'tmpl-kyc-approved', enabled: true, priority: 'high', ...over });

const adm = await adminToken();
const adm2 = await adminToken(); // a second admin session (same account) stands in for a second admin

// ---------------- BEFORE the migrations (what live looks like until the owner runs them) ----------------
{
  const h = await health();
  ok(JSON.stringify(h.pending_migrations) === JSON.stringify(M), 'HEALTH lists 09, 10, 11 as pending before they are applied', JSON.stringify(h.pending_migrations));
  const r = await j('POST', '/api/auth/register', regBody({ acceptedTerms: true }), ip());
  ok(r.s === 200 && r.b.success, 'AUTH-004 before 09: sign-up still works (consent checked, not stored)', r.s);
  const nc = await j('POST', '/api/auth/register', regBody(), ip());
  ok(nc.s === 400 && nc.b.code === 'terms_required', 'AUTH-004 before 09: sign-up without consent refused', `${nc.s} ${nc.b.code}`);
  // the admin's current rules as one blob (old format) — migration 10 must copy these
  const put = await j('PUT', '/api/admin/notification-config', { rules: [rule({ enabled: false, title: 'KYC Approved (edited before 10)' }), rule({ id: 'rule-session-reminder-24h', eventName: 'session_reminder_24h', title: '24h reminder', recipientTypes: ['client', 'expert'] })] }, auth(adm));
  ok(put.s === 200, 'ADM-003 before 10: the old whole-list save still works', put.s);
  const pr = await j('PATCH', '/api/admin/notification-rules/rule-kyc-approved', { rule: rule(), expectedVersion: 1 }, auth(adm));
  ok(pr.s === 503 && pr.b.code === 'migration_missing', 'ADM-003 before 10: per-rule save says the migration is missing (no fake success)', `${pr.s} ${pr.b.code}`);
  const cfg = await j('GET', '/api/notification-config', null, auth(adm));
  ok(cfg.b.rulesPerRow === false && cfg.b.rules?.length === 2, 'ADM-003 before 10: config served from the old blob', `${cfg.b.rulesPerRow} ${cfg.b.rules?.length}`);
  const ns = await j('POST', '/api/newsletter/subscribe', { email: `n_${uniq()}@sbx.test`, consent: true }, ip());
  ok(ns.s === 503 && ns.b.code === 'unavailable', 'FOOT-001 before 11: subscribe answers 503, does not pretend to save', `${ns.s} ${ns.b.code}`);
}

// ---------------- APPLY (twice: idempotent) ----------------
await applyAll();
await applyAll();
ok(true, 'MIGRATIONS 09, 10, 11 applied twice without error (idempotent)');
{
  const h = await health();
  ok(!h.pending_migrations, 'HEALTH lists no pending migrations after applying', JSON.stringify(h.pending_migrations));
  const copied = rows(await sql(`select id, version, (rule->>'enabled')::boolean as enabled, rule->>'title' as title from notification_rules order by position`));
  ok(copied.length === 2 && copied[0].id === 'rule-kyc-approved' && copied[0].enabled === false && copied[0].title === 'KYC Approved (edited before 10)', 'ADM-003 migration 10 copied the existing rules once, unchanged, in order', JSON.stringify(copied));
  const imp = rows(await sql(`select count(*)::int as n from notification_rule_audit where action = 'import'`));
  ok(imp[0].n === 2, 'ADM-003 the copy is recorded in the audit (once, even after re-running)', imp[0].n);
}

// ---------------- AUTH-004 after 09 ----------------
{
  const before = Date.now();
  const b = regBody({ acceptedTermsAt: '1999-01-01T00:00:00Z' });
  const r = await j('POST', '/api/auth/register', b, ip());
  const u = rows(await sql(`select terms_accepted_at, terms_version from users where email = '${b.email}'`))[0];
  const at = Date.parse(u?.terms_accepted_at);
  ok(r.s === 200 && at >= before - 5000 && at <= Date.now() + 5000, 'AUTH-004 consent time is stored, and it is the server time (not the browser-sent 1999 date)', u?.terms_accepted_at);
  const legal = fs.readFileSync(path.join(root, 'src', 'components', 'LegalPage.tsx'), 'utf8').match(/const UPDATED = "([^"]+)"/)?.[1];
  ok(u?.terms_version === legal, 'AUTH-004 the accepted version equals the "Last updated" date on the legal pages', `${u?.terms_version} / ${legal}`);
  const cases = [
    [regBody(), 'terms_required', 'no consent'],
    [regBody({ acceptedTerms: 'yes' }), 'terms_required', 'consent "yes" (not true)'],
    [regBody({ acceptedTermsAt: 'not a date' }), 'terms_required', 'consent with a non-date'],
    [regBody({ phone: '', acceptedTerms: true }), 'invalid_phone', 'no phone'],
    [regBody({ phone: '12345678', acceptedTerms: true }), 'invalid_phone', '8-digit phone'],
    [regBody({ phone: '5876543210', acceptedTerms: true }), 'invalid_phone', 'mobile starting with 5'],
    [regBody({ phone: '+1 415 555 0100', acceptedTerms: true }), 'invalid_phone', 'US number'],
    [regBody({ role: 'expert', years: 10, acceptedTerms: true }), 'invalid_title', 'expert without title'],
    [regBody({ role: 'expert', title: 'X', years: 10, acceptedTerms: true }), 'invalid_title', 'expert title of 1 character'],
    [regBody({ role: 'expert', title: 'Former CFO', acceptedTerms: true }), 'invalid_years', 'expert without years'],
    [regBody({ role: 'expert', title: 'Former CFO', years: 61, acceptedTerms: true }), 'invalid_years', 'expert with 61 years'],
    [regBody({ role: 'expert', title: 'Former CFO', years: -1, acceptedTerms: true }), 'invalid_years', 'expert with -1 years'],
    [regBody({ role: 'expert', title: 'Former CFO', years: 'ten', acceptedTerms: true }), 'invalid_years', 'expert with years "ten"']
  ];
  for (const [body, code, label] of cases) {
    const x = await j('POST', '/api/auth/register', body, ip());
    const n = rows(await sql(`select count(*)::int as n from users where email = '${body.email}'`))[0].n;
    ok(x.s === 400 && x.b.code === code && n === 0, `AUTH-004 server refuses: ${label} (400 ${code}, no account created)`, `${x.s} ${x.b.code} rows=${n}`);
  }
  for (const [phone, label] of [['9876543210', 'plain 10 digits'], ['+91 98765 43210', '+91 with spaces'], ['91-9876543210', '91- prefix']]) {
    const x = await j('POST', '/api/auth/register', regBody({ phone, acceptedTerms: true }), ip());
    ok(x.s === 200, `AUTH-004 valid Indian mobile accepted: ${label}`, x.s);
  }
  for (const years of [0, 60]) {
    const x = await j('POST', '/api/auth/register', regBody({ role: 'expert', title: 'Former CFO', years, acceptedTerms: true }), ip());
    ok(x.s === 200, `AUTH-004 expert with ${years} years accepted (boundary)`, x.s);
  }
}

// ---------------- ADM-003 after 10 ----------------
{
  const cfg = await j('GET', '/api/notification-config', null, auth(adm));
  const kyc = cfg.b.rules?.find((r) => r.id === 'rule-kyc-approved');
  ok(cfg.b.rulesPerRow === true && kyc?.version === 1, 'ADM-003 config now served per row, with versions', `${cfg.b.rulesPerRow} v${kyc?.version}`);
  // admin A and admin B both opened version 1; A saves first, B's save must NOT overwrite it
  const a = await j('PATCH', '/api/admin/notification-rules/rule-kyc-approved', { rule: rule({ enabled: true, title: 'Edited by A' }), expectedVersion: 1 }, auth(adm));
  ok(a.s === 200 && a.b.rule?.version === 2 && a.b.rule?.title === 'Edited by A', 'ADM-003 first admin saves: version 1 → 2', `${a.s} v${a.b.rule?.version}`);
  const b = await j('PATCH', '/api/admin/notification-rules/rule-kyc-approved', { rule: rule({ priority: 'low', title: 'Edited by B' }), expectedVersion: 1 }, auth(adm2));
  ok(b.s === 409 && b.b.code === 'conflict' && b.b.current?.title === 'Edited by A' && b.b.current?.version === 2, 'ADM-003 second admin with the old copy gets 409 + the current rule (no silent overwrite)', `${b.s} ${b.b.current?.title}`);
  const db = rows(await sql(`select rule->>'title' as title, version from notification_rules where id = 'rule-kyc-approved'`))[0];
  ok(db.title === 'Edited by A' && db.version === 2, 'ADM-003 the database still has the first admin\'s change', JSON.stringify(db));
  // edits to DIFFERENT rules at the same time both survive (the old blob lost one of them)
  const [p1, p2] = await Promise.all([
    j('PATCH', '/api/admin/notification-rules/rule-kyc-approved', { rule: rule({ title: 'Parallel 1' }), expectedVersion: 2 }, auth(adm)),
    j('PATCH', '/api/admin/notification-rules/rule-session-reminder-24h', { rule: rule({ id: 'rule-session-reminder-24h', eventName: 'session_reminder_24h', title: 'Parallel 2', enabled: false, recipientTypes: ['client', 'expert'] }), expectedVersion: 1 }, auth(adm2))
  ]);
  const both = rows(await sql(`select id, rule->>'title' as title from notification_rules order by id`));
  ok(p1.s === 200 && p2.s === 200 && both.find((r) => r.id === 'rule-kyc-approved')?.title === 'Parallel 1' && both.find((r) => r.id === 'rule-session-reminder-24h')?.title === 'Parallel 2', 'ADM-003 two admins editing different rules at once: both changes kept', JSON.stringify(both));
  // the reminder job's copy (kv) follows the table in the same transaction
  const kv = rows(await sql(`select value from kv_settings where key = 'admin_notification_rules'`))[0]?.value;
  const kvArr = typeof kv === 'string' ? JSON.parse(kv) : kv;
  ok(Array.isArray(kvArr) && kvArr.find((r) => r.id === 'rule-session-reminder-24h')?.enabled === false && kvArr.find((r) => r.id === 'rule-kyc-approved')?.title === 'Parallel 1', 'ADM-003 the reminder job\'s kv copy is updated by the trigger', JSON.stringify(kvArr?.map((r) => r.title)));
  const runs = rows(await sql(`select public.run_session_reminders() as n`));
  ok(runs.length === 1, 'ADM-003 run_session_reminders() still runs against the kv copy', JSON.stringify(runs[0]));
  // a default rule the server does not have yet: created with expectedVersion 0
  const nw = await j('PATCH', '/api/admin/notification-rules/rule-meet-link-sent', { rule: rule({ id: 'rule-meet-link-sent', eventName: 'meet_link_sent', title: 'Meet link' }), expectedVersion: 0 }, auth(adm));
  ok(nw.s === 200 && nw.b.rule?.version === 1, 'ADM-003 a built-in rule is created on first save (version 1)', nw.s);
  const dup = await j('PATCH', '/api/admin/notification-rules/rule-meet-link-sent', { rule: rule({ id: 'rule-meet-link-sent', eventName: 'meet_link_sent', title: 'Meet link again' }), expectedVersion: 0 }, auth(adm2));
  ok(dup.s === 409, 'ADM-003 a second "create" of the same rule is a conflict, not an overwrite', dup.s);
  // whole-list PUT can no longer overwrite existing rules (it only imports missing ones)
  const putOld = await j('PUT', '/api/admin/notification-config', { rules: [rule({ title: 'Stale whole list' })] }, auth(adm));
  const still = rows(await sql(`select rule->>'title' as title from notification_rules where id = 'rule-kyc-approved'`))[0];
  ok(putOld.s === 200 && putOld.b.rulesImported === 0 && still.title === 'Parallel 1', 'ADM-003 an old whole-list save from a stale browser no longer overwrites rules', `${putOld.b.rulesImported} ${still.title}`);
  // audit
  const au = await j('GET', '/api/admin/notification-rules/rule-kyc-approved/audit', null, auth(adm));
  ok(au.s === 200 && au.b.audit?.length >= 3 && au.b.audit[0].new_rule?.title === 'Parallel 1' && au.b.audit[0].old_rule?.title === 'Edited by A' && au.b.audit[0].actor_email === 'admin@sbx.test', 'ADM-003 the audit shows who changed the rule, before and after', `${au.s} ${au.b.audit?.length}`);
  // validation and access
  const bad = [
    [{ rule: rule({ id: 'other' }), expectedVersion: 3 }, 'rule.id differs from the address'],
    [{ rule: rule({ priority: 'extreme' }), expectedVersion: 3 }, 'unknown priority'],
    [{ rule: rule({ channels: ['carrier-pigeon'] }), expectedVersion: 3 }, 'unknown channel'],
    [{ rule: rule({ enabled: 'yes' }), expectedVersion: 3 }, 'enabled not boolean'],
    [{ rule: { ...rule(), title: 'x'.repeat(20000) }, expectedVersion: 3 }, 'oversized rule']
  ];
  for (const [body, label] of bad) {
    const x = await j('PATCH', '/api/admin/notification-rules/rule-kyc-approved', body, auth(adm));
    ok(x.s === 400, `ADM-003 invalid rule refused: ${label}`, x.s);
  }
  const cl = await register('client');
  const nonAdmin = await j('PATCH', '/api/admin/notification-rules/rule-kyc-approved', { rule: rule(), expectedVersion: 3 }, auth(cl.token));
  ok(nonAdmin.s === 403, 'ADM-003 a client cannot change rules', nonAdmin.s);
  const audNon = await j('GET', '/api/admin/notification-rules/rule-kyc-approved/audit', null, auth(cl.token));
  ok(audNon.s === 403, 'ADM-003 a client cannot read the rule audit', audNon.s);
  const anon = await sql(`select has_table_privilege('anon', 'public.notification_rules', 'select') as a, has_table_privilege('anon', 'public.notification_rule_audit', 'select') as b`).catch(() => null);
  if (anon) ok(rows(anon)[0].a === false && rows(anon)[0].b === false, 'ADM-003 the anon key cannot read the rule tables', JSON.stringify(rows(anon)[0]));
}

// ---------------- FOOT-001 after 11 ----------------
{
  const em = `News_${uniq()}@SBX.test`;
  const s1 = await j('POST', '/api/newsletter/subscribe', { email: em, consent: true }, ip());
  const row = rows(await sql(`select email, status, confirm_token_hash, unsubscribe_token_hash, confirm_sent_at from newsletter_subscribers where email = '${em.toLowerCase()}'`))[0];
  ok(s1.s === 200 && row?.status === 'pending' && row.email === em.toLowerCase(), 'FOOT-001 subscribe stores the address (lower-case) as pending', `${s1.s} ${row?.status}`);
  ok(/^[a-f0-9]{64}$/.test(row?.confirm_token_hash || '') && /^[a-f0-9]{64}$/.test(row?.unsubscribe_token_hash || ''), 'FOOT-001 only token hashes are stored');
  ok(row?.confirm_sent_at === null && /confirm before sending/.test(s1.b.message || ''), 'FOOT-001 without SMTP: honest message, confirmation recorded as NOT sent', s1.b.message);
  const s2 = await j('POST', '/api/newsletter/subscribe', { email: em.toLowerCase(), consent: true }, ip());
  const n = rows(await sql(`select count(*)::int as n from newsletter_subscribers where email = '${em.toLowerCase()}'`))[0].n;
  ok(s2.s === 200 && s2.b.message === s1.b.message && n === 1, 'FOOT-001 subscribing twice: same answer (no "already subscribed" leak), one row', `${s2.s} rows=${n}`);
  for (const [body, code, label] of [[{ email: 'not-an-email', consent: true }, 'invalid_email', 'bad e-mail'], [{ email: '', consent: true }, 'invalid_email', 'empty e-mail'], [{ email: `c_${uniq()}@sbx.test` }, 'consent_required', 'no consent'], [{ email: `${'a'.repeat(250)}@sbx.test`, consent: true }, 'invalid_email', 'over 254 characters']]) {
    const x = await j('POST', '/api/newsletter/subscribe', body, ip());
    ok(x.s === 400 && x.b.code === code, `FOOT-001 refused: ${label}`, `${x.s} ${x.b.code}`);
  }
  const bot = `bot_${uniq()}@sbx.test`;
  const hb = await j('POST', '/api/newsletter/subscribe', { email: bot, consent: true, website: 'http://spam.example' }, ip());
  const bn = rows(await sql(`select count(*)::int as n from newsletter_subscribers where email = '${bot}'`))[0].n;
  ok(hb.s === 200 && bn === 0, 'FOOT-001 honeypot: bot gets the normal answer, nothing stored', `${hb.s} rows=${bn}`);
  // rate limit: 5 per 10 minutes per visitor (sandbox scales limits by RATE_LIMIT_SCALE)
  const scale = Math.max(1, Number(process.env.RATE_LIMIT_SCALE_SEEN || 50));
  const one = { 'x-forwarded-for': freshIp() };
  let got429 = false;
  for (let i = 0; i < 5 * scale + 2 && !got429; i++) {
    const x = await j('POST', '/api/newsletter/subscribe', { email: `rl${i}_${uniq()}@sbx.test`, consent: true, website: 'x' }, one);
    if (x.s === 429) got429 = true;
  }
  ok(got429, 'FOOT-001 subscribe is rate-limited per visitor');
  // confirm + unsubscribe links (tokens set directly here, as SMTP is not configured in the sandbox)
  const crypto = await import('crypto');
  const tok = crypto.randomBytes(32).toString('hex'), utok = crypto.randomBytes(32).toString('hex');
  const h = (t) => crypto.createHash('sha256').update(t).digest('hex');
  await sql(`update newsletter_subscribers set confirm_token_hash = '${h(tok)}', unsubscribe_token_hash = '${h(utok)}' where email = '${em.toLowerCase()}'`);
  const c1 = await fetch(`${API}/api/newsletter/confirm?token=${tok}`);
  const st1 = rows(await sql(`select status, confirm_token_hash from newsletter_subscribers where email = '${em.toLowerCase()}'`))[0];
  ok(c1.status === 200 && st1.status === 'confirmed' && st1.confirm_token_hash === null, 'FOOT-001 the confirm link confirms and is single-use', `${c1.status} ${st1.status}`);
  const c2 = await fetch(`${API}/api/newsletter/confirm?token=${tok}`);
  ok(c2.status === 404, 'FOOT-001 the used confirm link no longer works', c2.status);
  const bad = await fetch(`${API}/api/newsletter/confirm?token=${encodeURIComponent("<script>alert(1)</script>")}`);
  const badText = await bad.text();
  ok(bad.status === 400 && !badText.includes('<script>alert'), 'FOOT-001 a malformed token is refused and not echoed into the page', bad.status);
  const u1 = await fetch(`${API}/api/newsletter/unsubscribe?token=${utok}`);
  const st2 = rows(await sql(`select status, unsubscribed_at from newsletter_subscribers where email = '${em.toLowerCase()}'`))[0];
  ok(u1.status === 200 && st2.status === 'unsubscribed' && st2.unsubscribed_at, 'FOOT-001 the unsubscribe link unsubscribes', `${u1.status} ${st2.status}`);
  const re = await j('POST', '/api/newsletter/subscribe', { email: em, consent: true }, ip());
  const st3 = rows(await sql(`select status from newsletter_subscribers where email = '${em.toLowerCase()}'`))[0];
  ok(re.s === 200 && st3.status === 'pending', 'FOOT-001 subscribing again after unsubscribing starts over as pending (needs a new confirmation)', st3.status);
  // admin list
  const list = await j('GET', '/api/admin/newsletter-subscribers', null, auth(adm));
  ok(list.s === 200 && list.b.counts?.pending >= 1 && list.b.smtpConfigured === false && list.b.subscribers.every((s) => !('confirm_token_hash' in s)), 'FOOT-001 admin can list sign-ups (no token hashes exposed) and sees SMTP is off', `${list.s} ${JSON.stringify(list.b.counts)}`);
  const cl = await register('client');
  const listNon = await j('GET', '/api/admin/newsletter-subscribers', null, auth(cl.token));
  ok(listNon.s === 403, 'FOOT-001 a client cannot list sign-ups', listNon.s);
  const anon = await sql(`select has_table_privilege('anon', 'public.newsletter_subscribers', 'select') as a`).catch(() => null);
  if (anon) ok(rows(anon)[0].a === false, 'FOOT-001 the anon key cannot read the sign-ups', JSON.stringify(rows(anon)[0]));
}

// ---------------- ROLLBACK, then the server must degrade safely; then re-apply ----------------
{
  const rulesBefore = rows(await sql(`select value from kv_settings where key = 'admin_notification_rules'`))[0]?.value;
  await rollbackAll();
  const h = await health();
  ok(JSON.stringify(h.pending_migrations) === JSON.stringify(M), 'ROLLBACK all three: health lists them as pending again', JSON.stringify(h.pending_migrations));
  const cfg = await j('GET', '/api/notification-config', null, auth(adm));
  const kvTitles = (Array.isArray(rulesBefore) ? rulesBefore : JSON.parse(rulesBefore || '[]')).map((r) => r.title);
  ok(cfg.s === 200 && cfg.b.rulesPerRow === false && JSON.stringify(cfg.b.rules.map((r) => r.title)) === JSON.stringify(kvTitles), 'ROLLBACK 10: no rule edits lost (served from the kv copy)', JSON.stringify(cfg.b.rules?.map((r) => r.title)));
  const r = await j('POST', '/api/auth/register', regBody({ acceptedTerms: true }), ip());
  ok(r.s === 200, 'ROLLBACK 09: sign-up keeps working', r.s);
  const ns = await j('POST', '/api/newsletter/subscribe', { email: `n_${uniq()}@sbx.test`, consent: true }, ip());
  ok(ns.s === 503, 'ROLLBACK 11: subscribe says unavailable', ns.s);
  await applyAll();
  const h2 = await health();
  ok(!h2.pending_migrations, 'RE-APPLY after rollback: all three back, nothing pending', JSON.stringify(h2.pending_migrations));
  const back = rows(await sql(`select count(*)::int as n from notification_rules`))[0].n;
  ok(back >= 3, 'RE-APPLY 10: rules copied again from the kv copy', back);
}

report();
