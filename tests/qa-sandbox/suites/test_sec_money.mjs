// QA SEC-06 / SEC-07 / SEC-08: internal wallet money can only move for the right person, for a
// paid + accepted session, and never on a refunded Project Review. Run on the sandbox (run.sh).
import { j, auth, ok, report, register, sql, adminToken, uniq } from './lib.mjs';

const adm = await adminToken();
const bal = async (tok) => (await j('GET', '/api/wallet', null, auth(tok))).b.balance;

// ---------- SEC-06: wallet identity ----------
{
  const a = await register('client');
  const b = await register('client');
  await j('POST', '/api/wallet/deposit', { userEmail: b.email, userId: b.id, amount: 1000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  const before = await bal(b.token);
  ok(before === 1000, 'SEC-06 setup: victim has ₹1000', before);

  let r = await j('GET', `/api/wallet?userEmail=${encodeURIComponent(a.email)}&userId=${encodeURIComponent(b.id)}`, null, auth(a.token));
  ok(r.s === 403, 'SEC-06 own e-mail + victim id cannot read the victim ledger', r.s);
  r = await j('GET', `/api/wallet?userEmail=${encodeURIComponent(b.email)}`, null, auth(a.token));
  ok(r.s === 403, 'SEC-06 victim e-mail cannot be read', r.s);
  r = await j('POST', '/api/wallet/deduct', { userEmail: a.email, userId: b.id, amount: 500 }, auth(a.token));
  ok(r.s === 403, 'SEC-06 own e-mail + victim id cannot debit the victim', r.s);
  r = await j('POST', '/api/wallet/deduct', { userEmail: b.email, userId: b.id, amount: 500 }, auth(a.token));
  ok(r.s === 403, 'SEC-06 victim e-mail + id cannot debit the victim', r.s);
  ok(await bal(b.token) === 1000, 'SEC-06 victim balance unchanged', await bal(b.token));
  const rows = await sql(`select count(*)::int n from wallet_transactions where user_id = '${b.id}' and lower(user_email) <> lower('${b.email}')`);
  ok(rows[0].rows[0].n === 0, 'SEC-06 no ledger row was written under the victim id with another e-mail', rows[0].rows[0].n);

  r = await j('GET', '/api/wallet', null, auth(a.token));
  ok(r.s === 200, 'SEC-06 control: own wallet still readable with no ids', r.s);
  r = await j('GET', `/api/wallet?userEmail=${encodeURIComponent(a.email)}&userId=${encodeURIComponent(a.id)}`, null, auth(a.token));
  ok(r.s === 200, 'SEC-06 control: own e-mail + own id readable', r.s);
  // (Part C-1: a non-admin can no longer credit their own wallet, so the role rule is checked on a debit)
  await j('POST', '/api/wallet/deposit', { userEmail: a.email, userId: a.id, amount: 200, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  r = await j('POST', '/api/wallet/deduct', { userEmail: a.email, userId: a.email, amount: 100, userRole: 'admin', idempotencyKey: 'own-' + uniq() }, auth(a.token));
  const role = await sql(`select user_role from wallet_transactions where lower(user_email) = lower('${a.email}') order by created_at desc limit 1`);
  ok(r.s === 200 && role[0].rows[0]?.user_role === 'client', 'SEC-06 the ledger role comes from the account, not the request', `${r.s} ${role[0].rows[0]?.user_role}`);
  r = await j('GET', `/api/wallet?userEmail=${encodeURIComponent(b.email)}&userId=${encodeURIComponent(b.id)}`, null, auth(adm));
  ok(r.s === 200 && r.b.balance === 1000, 'SEC-06 control: admin can read any wallet', `${r.s} ${r.b.balance}`);
}

// ---------- SEC-07: session payout only for accepted + paid sessions ----------
{
  const ex = await register('expert');
  const cl = await register('client');
  await sql(`update experts set verified = true where id = '${ex.id}'`);
  const day = new Date(Date.now() + 4 * 86400e3).toISOString().slice(0, 10);
  const slot = (await j('POST', '/api/availability', { expertId: ex.id, availabilityDate: day, startTime: '07:00 AM', endTime: '08:00 AM' }, auth(ex.token))).b.availability?.id;
  await j('POST', '/api/wallet/deposit', { userEmail: cl.email, userId: cl.id, amount: 5000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  const bid = 'book-' + uniq();
  const co = await j('POST', '/api/bookings/checkout', { slotId: slot, bookingId: bid, topic: 'SEC-07' }, auth(cl.token));
  ok(co.s === 200, 'SEC-07 setup: paid checkout', co.s);

  let r = await j('POST', `/api/bookings/${bid}/payout`, { mode: 'credit' }, auth(ex.token));
  ok(r.s === 409 && r.b.code === 'not_payable', 'SEC-07 a pending (not accepted) session cannot be paid out', `${r.s} ${r.b.code}`);

  // an unpaid booking entered by an admin, with an inflated price, already "accepted"
  const fake = 'book-' + uniq();
  // copy the real booking's required columns, but: new id, accepted, inflated price, no payment
  const cols = (await sql(`select string_agg(quote_ident(column_name), ',') c from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name not in ('id','status','price','expert_payout','availability_id','topic','payment_status')`))[0].rows[0].c;
  await sql(`insert into bookings (id, status, price, topic, ${cols}) select '${fake}', 'accepted', 100000, 'fake', ${cols} from bookings where id = '${bid}'`);
  r = await j('POST', `/api/bookings/${fake}/payout`, { mode: 'credit' }, auth(ex.token));
  ok(r.s === 409 && r.b.code === 'not_paid', 'SEC-07 an unpaid booking cannot be paid out (expert)', `${r.s} ${r.b.code}`);
  r = await j('POST', `/api/bookings/${fake}/payout`, { mode: 'disburse' }, auth(adm));
  ok(r.s === 409 && r.b.code === 'not_paid', 'SEC-07 …nor by an admin disburse', `${r.s} ${r.b.code}`);

  // the real session: price raised after payment → refused
  r = await j('PATCH', `/api/bookings/${bid}`, { status: 'accepted' }, auth(ex.token));
  ok(r.s === 200, 'SEC-07 expert accepts the paid session', r.s);
  await sql(`update bookings set price = 90000, expert_payout = null where id = '${bid}'`);
  r = await j('POST', `/api/bookings/${bid}/payout`, { mode: 'credit' }, auth(ex.token));
  ok(r.s === 409 && r.b.code === 'amount_mismatch', 'SEC-07 a payout larger than 85% of what was charged is refused', `${r.s} ${r.b.code}`);
  await sql(`update bookings set price = (select sum(amount) from wallet_transactions where related_booking_id = '${bid}' and type = 'DEBIT') where id = '${bid}'`);
  const exBefore = await bal(ex.token);
  r = await j('POST', `/api/bookings/${bid}/payout`, { mode: 'credit' }, auth(ex.token));
  ok(r.s === 200 && r.b.amount > 0, 'SEC-07 control: accepted + paid session pays out', `${r.s} ${r.b.amount}`);
  ok(await bal(ex.token) === exBefore + r.b.amount, 'SEC-07 control: expert balance rose by exactly the payout', await bal(ex.token));
  const n = await sql(`select count(*)::int n from wallet_transactions where related_booking_id = '${fake}'`);
  ok(n[0].rows[0].n === 0, 'SEC-07 nothing was credited for the fake booking', n[0].rows[0].n);
}

// ---------- SEC-08: project-review state machine ----------
{
  const ex = await register('expert');
  const cl = await register('client');
  await sql(`update experts set verified = true where id = '${ex.id}'`);
  await j('POST', '/api/wallet/deposit', { userEmail: cl.email, userId: cl.id, amount: 20000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
  const req = async () => j('POST', '/api/project-reviews/request', { expertId: ex.id, expertEmail: ex.email, clientName: 'Test client', requestNotes: 'SEC-08', paymentMethod: 'wallet' }, auth(cl.token));
  let r = await req();
  const id = r.b.projectReview?.projectReviewId || r.b.projectReview?.id || r.b.id;
  ok(r.s === 200 && id, 'SEC-08 setup: client requests and pays a Project Review', `${r.s} ${id} ${JSON.stringify(r.b).slice(0, 120)}`);

  r = await j('POST', `/api/project-reviews/${id}/submit-project`, { description: 'early' }, auth(cl.token));
  ok(r.s === 409 && r.b.code === 'invalid_state', 'SEC-08 cannot submit before the expert accepts', `${r.s} ${r.b.code}`);
  r = await j('POST', `/api/project-reviews/${id}/complete-review`, { summary: 'x' }, auth(ex.token));
  ok(r.s === 409, 'SEC-08 cannot complete before accepting', r.s);

  r = await j('POST', `/api/project-reviews/${id}/respond`, { action: 'decline' }, auth(ex.token));
  ok(r.s === 200, 'SEC-08 expert declines (client refunded)', r.s);
  const exBefore = await bal(ex.token);
  r = await j('POST', `/api/project-reviews/${id}/submit-project`, { description: 'after decline' }, auth(cl.token));
  ok(r.s === 409, 'SEC-08 exploit step 1 refused: submit on a declined review', r.s);
  r = await j('POST', `/api/project-reviews/${id}/complete-review`, { summary: 'x' }, auth(ex.token));
  ok(r.s === 409, 'SEC-08 exploit step 2 refused: complete a declined review', r.s);
  r = await j('POST', `/api/project-reviews/${id}/complete-review`, { summary: 'x' }, auth(adm));
  ok(r.s === 409, 'SEC-08 …admin cannot complete a refunded review either', r.s);
  ok(await bal(ex.token) === exBefore, 'SEC-08 expert got no earning for the refunded review', await bal(ex.token));
  const st = await sql(`select status, expert_earning_status from project_reviews where project_review_id = '${id}'`);
  ok(st[0].rows[0]?.status === 'Declined', 'SEC-08 the review stays Declined', JSON.stringify(st[0].rows[0]));

  // control: the normal path still works end to end
  r = await req();
  const id2 = r.b.projectReview?.projectReviewId || r.b.projectReview?.id || r.b.id;
  r = await j('POST', `/api/project-reviews/${id2}/respond`, { action: 'accept' }, auth(ex.token));
  ok(r.s === 200, 'SEC-08 control: expert accepts', r.s);
  r = await j('POST', `/api/project-reviews/${id2}/submit-project`, { description: 'materials' }, auth(cl.token));
  ok(r.s === 200, 'SEC-08 control: client submits after acceptance', r.s);
  const before2 = await bal(ex.token);
  r = await j('POST', `/api/project-reviews/${id2}/complete-review`, { summary: 'done' }, auth(ex.token));
  ok(r.s === 200, 'SEC-08 control: expert completes the paid review', r.s);
  ok(await bal(ex.token) > before2, 'SEC-08 control: expert earning released', await bal(ex.token));
  r = await j('POST', `/api/project-reviews/${id2}/complete-review`, { summary: 'again' }, auth(ex.token));
  ok(r.s === 409, 'SEC-08 completing twice is refused', r.s);
  r = await j('POST', `/api/project-reviews/${id2}/chat`, { content: 'thanks' }, auth(cl.token));
  ok(r.s === 200, 'SEC-08 control: chat still works after completion', r.s);
}

report();
