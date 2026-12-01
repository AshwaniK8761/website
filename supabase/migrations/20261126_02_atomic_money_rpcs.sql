-- =============================================================================
-- 20261126_02_atomic_money_rpcs.sql
-- Atomic, idempotent money + booking operations (PDF 6.3, 8, 11, E4, E7, Appendix B).
-- Requires 20261126_01 (idempotency_key columns, bookings payout columns).
-- Every function runs in ONE transaction. Per-user advisory locks serialise
-- balance checks, so parallel debits can never overdraw a wallet. Idempotency
-- keys make retries and double clicks safe.
-- Rollback: 20261126_02_atomic_money_rpcs.rollback.sql
-- =============================================================================

-- Balance = credits - debits (SUCCESS only). One number, computed in the database.
create or replace function public.wallet_balance(p_email text, p_user_id text default null)
returns numeric language sql stable as $$
  select coalesce(sum(case when t.type = 'CREDIT' then t.amount else -t.amount end), 0)
    from public.wallet_transactions t
   where t.status = 'SUCCESS'
     and ((p_email is not null and p_email <> '' and lower(t.user_email) = lower(p_email))
       or (p_user_id is not null and p_user_id <> '' and t.user_id = p_user_id));
$$;

-- Latest transactions, newest first, keyset-paginated (p_before = created_at of the last row seen).
-- Keyset page: rows strictly after the cursor (created_at, id) of the previous page's last row.
-- (The earlier 4-argument draft is dropped so PostgREST never sees two overloads.)
drop function if exists public.wallet_history(text, text, int, timestamptz);
create or replace function public.wallet_history(p_email text, p_user_id text default null, p_limit int default 50, p_before timestamptz default null, p_before_id text default null)
returns setof public.wallet_transactions language sql stable as $$
  select t.* from public.wallet_transactions t
   where ((p_email is not null and p_email <> '' and lower(t.user_email) = lower(p_email))
       or (p_user_id is not null and p_user_id <> '' and t.user_id = p_user_id))
     and (p_before is null
          or t.created_at < p_before
          or (t.created_at = p_before and p_before_id is not null and t.id < p_before_id))
   order by t.created_at desc, t.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- Idempotency key used when the caller did not send one explicitly.
create or replace function public._wallet_default_key(p_tx jsonb)
returns text language sql immutable as $$
  select case
    when coalesce(p_tx->>'related_booking_id','') <> '' then
      'b:' || upper(p_tx->>'type') || ':' || lower(coalesce(p_tx->>'user_email','')) || ':' || (p_tx->>'related_booking_id')
    when coalesce(p_tx->>'related_project_review_id','') <> '' then
      'pr:' || upper(p_tx->>'type') || ':' || lower(coalesce(p_tx->>'user_email','')) || ':' || (p_tx->>'related_project_review_id')
    else null end;
$$;

-- Record one wallet transaction atomically.
--   p_tx: { id, user_id, user_email, user_role, amount, type CREDIT|DEBIT, description,
--           related_booking_id, related_project_review_id, idempotency_key, allow_overdraft }
-- returns { transaction, balance, duplicate } or { error: 'insufficient_funds'|'invalid', balance }
create or replace function public.wallet_apply_transaction(p_tx jsonb)
returns jsonb language plpgsql as $$
declare
  v_email  text := lower(coalesce(p_tx->>'user_email',''));
  v_uid    text := coalesce(p_tx->>'user_id','');
  v_type   text := upper(coalesce(p_tx->>'type',''));
  v_amount numeric := (p_tx->>'amount')::numeric;
  v_key    text := coalesce(nullif(p_tx->>'idempotency_key',''), public._wallet_default_key(p_tx));
  v_bal    numeric;
  v_row    public.wallet_transactions;
begin
  if v_email = '' and v_uid = '' then return jsonb_build_object('error','invalid','message','user_email or user_id required'); end if;
  if v_type not in ('CREDIT','DEBIT') or v_amount is null or v_amount <= 0 then
    return jsonb_build_object('error','invalid','message','type must be CREDIT/DEBIT and amount > 0');
  end if;
  -- serialise all writes for this wallet: e-mail lock first, then user-id lock (fixed order = no deadlock)
  if v_email <> '' then perform pg_advisory_xact_lock(hashtext('wallet:e:' || v_email)); end if;
  if v_uid <> '' and v_uid <> v_email then perform pg_advisory_xact_lock(hashtext('wallet:u:' || v_uid)); end if;

  if v_key is not null then
    select * into v_row from public.wallet_transactions where idempotency_key = v_key;
    if found then
      return jsonb_build_object('transaction', to_jsonb(v_row), 'balance', public.wallet_balance(v_email, v_uid), 'duplicate', true);
    end if;
  end if;

  v_bal := public.wallet_balance(v_email, v_uid);
  if v_type = 'DEBIT' and v_bal < v_amount and coalesce((p_tx->>'allow_overdraft')::boolean, false) = false then
    return jsonb_build_object('error','insufficient_funds','balance', v_bal, 'required', v_amount);
  end if;

  insert into public.wallet_transactions (id, user_id, user_email, user_role, amount, type, status, description,
                                          related_booking_id, related_project_review_id, idempotency_key)
  values (coalesce(nullif(p_tx->>'id',''), 'tx-' || replace(gen_random_uuid()::text,'-','')),
          coalesce(nullif(v_uid,''), v_email), v_email, coalesce(nullif(p_tx->>'user_role',''),'client'),
          v_amount, v_type, 'SUCCESS', p_tx->>'description',
          nullif(p_tx->>'related_booking_id',''), nullif(p_tx->>'related_project_review_id',''), v_key)
  returning * into v_row;

  return jsonb_build_object('transaction', to_jsonb(v_row),
                            'balance', v_bal + case when v_type = 'CREDIT' then v_amount else -v_amount end,
                            'duplicate', false);
end $$;

-- PDF Appendix B: atomic slot lock (replaces Mongo findOneAndUpdate).
create or replace function public.book_availability(p_id text, p_booking text, p_client text, p_name text)
returns setof public.expert_availability language sql as $$
  update public.expert_availability
     set status = 'BOOKED', booking_id = p_booking, client_id = p_client, client_name = p_name
   where id = p_id and status = 'AVAILABLE'
  returning *;
$$;

-- Hourly checkout in ONE transaction (PDF 6.3 / E4):
--   lock slot -> authoritative price (experts.rate) -> wallet debit (no overdraft) -> booking row
--   with expert_payout = round(price * 0.85). Idempotent on p->>'booking_id'.
-- Accepts a slot that is AVAILABLE, or already BOOKED by this same booking id (older two-step clients).
-- returns { booking, balance, duplicate } or { error: 'slot_taken'|'insufficient_funds'|'not_found'|'invalid', ... }
create or replace function public.book_slot_and_pay(p jsonb)
returns jsonb language plpgsql as $$
declare
  v_booking_id text := nullif(p->>'booking_id','');
  v_slot   public.expert_availability;
  v_expert public.experts;
  v_existing public.bookings;
  v_price  numeric;
  v_pay    jsonb;
  v_row    public.bookings;
  v_email  text := lower(coalesce(p->>'client_email',''));
begin
  if v_booking_id is null or coalesce(p->>'slot_id','') = '' or v_email = '' then
    return jsonb_build_object('error','invalid','message','booking_id, slot_id and client_email are required');
  end if;

  select * into v_existing from public.bookings where id = v_booking_id;
  if found then
    return jsonb_build_object('booking', to_jsonb(v_existing), 'balance', public.wallet_balance(v_email, p->>'client_id'), 'duplicate', true);
  end if;

  select * into v_slot from public.expert_availability where id = p->>'slot_id' for update;
  if not found then return jsonb_build_object('error','not_found','message','Availability slot not found'); end if;
  if v_slot.status = 'BOOKED' and v_slot.booking_id is distinct from v_booking_id then
    return jsonb_build_object('error','slot_taken','message','This slot was just booked, please choose another time');
  end if;
  if v_slot.status not in ('AVAILABLE','BOOKED') then
    return jsonb_build_object('error','slot_taken','message','Availability slot is no longer available (status: ' || v_slot.status || ')');
  end if;
  if v_slot.availability_date < current_date then
    return jsonb_build_object('error','invalid','message','This slot is in the past');
  end if;

  select * into v_expert from public.experts where id = v_slot.expert_id;
  if not found then return jsonb_build_object('error','not_found','message','Expert not found'); end if;
  v_price := coalesce(v_expert.rate, coalesce(v_expert.base_rate,0) + coalesce(v_expert.admin_markup,0));
  if v_price is null or v_price <= 0 then return jsonb_build_object('error','invalid','message','Expert has no hourly rate'); end if;

  v_pay := public.wallet_apply_transaction(jsonb_build_object(
    'user_id', p->>'client_id', 'user_email', v_email, 'user_role', 'client', 'amount', v_price, 'type', 'DEBIT',
    'description', 'Consultation Booking: ' || coalesce(p->>'topic','Consultation') || ' with ' || coalesce(v_expert.name,'Expert'),
    'related_booking_id', v_booking_id));
  if v_pay ? 'error' then
    return v_pay || jsonb_build_object('price', v_price);
  end if;

  update public.expert_availability
     set status = 'BOOKED', booking_id = v_booking_id, client_id = p->>'client_id', client_name = p->>'client_name'
   where id = v_slot.id;

  insert into public.bookings (id, client_id, client_name, client_email, expert_id, expert_name, expert_email, availability_id,
                               booking_date, start_time, end_time, status, price, value, platform_fee, payment_status, topic, notes,
                               scheduled_date, scheduled_time, scheduled_start, scheduled_end, duration_minutes, package_type,
                               expert_payout, idempotency_key)
  values (v_booking_id, coalesce(p->>'client_id', v_email), p->>'client_name', v_email, v_expert.id, v_expert.name, lower(coalesce(v_expert.email,'')),
          v_slot.id, v_slot.availability_date::text, v_slot.start_time, v_slot.end_time, 'pending', v_price, v_price,
          v_price - round(v_price * 0.85), 'PAID', coalesce(nullif(p->>'topic',''),'Consultation'), p->>'topic',
          v_slot.availability_date::text, v_slot.start_time || ' - ' || v_slot.end_time,
          nullif(p->>'scheduled_start','')::timestamptz, nullif(p->>'scheduled_end','')::timestamptz,
          coalesce((p->>'duration_minutes')::int, 60), coalesce(nullif(p->>'package_type',''),'Hourly Consultation'),
          round(v_price * 0.85), nullif(p->>'idempotency_key',''))
  returning * into v_row;

  return jsonb_build_object('booking', to_jsonb(v_row), 'balance', (v_pay->>'balance')::numeric, 'duplicate', false);
end $$;

-- Expert payout for an hourly session, credited EXACTLY ONCE (PDF 7.4 + 9.6 / E7).
-- Called when the Meet link is first sent and when Admin presses "Disburse Payout":
-- both use idempotency key 'payout:<booking id>', so the second call never pays again.
-- p_mark_transferred = true (admin disburse) also sets payout_transferred / payout_at.
create or replace function public.credit_session_payout(p_booking_id text, p_mark_transferred boolean default false)
returns jsonb language plpgsql as $$
declare
  v_b public.bookings;
  v_amount numeric;
  v_pay jsonb;
  v_uid text;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then return jsonb_build_object('error','not_found'); end if;
  if v_b.status in ('rejected','cancelled') then return jsonb_build_object('error','invalid','message','Booking was ' || v_b.status); end if;
  v_amount := coalesce(v_b.expert_payout, round(coalesce(v_b.price, v_b.value, 0) * 0.85));
  if v_amount <= 0 then return jsonb_build_object('error','invalid','message','No payout amount'); end if;
  select coalesce(e.user_id::text, e.id) into v_uid from public.experts e where e.id = v_b.expert_id;
  v_pay := public.wallet_apply_transaction(jsonb_build_object(
    'user_id', coalesce(v_uid, v_b.expert_id), 'user_email', v_b.expert_email, 'user_role', 'expert',
    'amount', v_amount, 'type', 'CREDIT', 'description', 'Session payout: ' || coalesce(v_b.topic,'Consultation'),
    'idempotency_key', 'payout:' || v_b.id, 'related_booking_id', v_b.id));
  if v_pay ? 'error' then return v_pay; end if;
  if p_mark_transferred and not v_b.payout_transferred then
    update public.bookings set payout_transferred = true, payout_at = now() where id = v_b.id;
  end if;
  return jsonb_build_object('amount', v_amount, 'credited', not (v_pay->>'duplicate')::boolean,
                            'payout_transferred', p_mark_transferred or v_b.payout_transferred,
                            'expert_balance', (v_pay->>'balance')::numeric);
end $$;

-- Expert decline / client cancel of an hourly booking (PDF 27 C3 / E5 known gap: the client was
-- never refunded and the slot stayed BOOKED). One transaction: status change (only from the
-- status the caller saw), refund of the client's booking debit exactly once (key refund:<id>),
-- slot released. Refused once the expert payout for the session was credited.
create or replace function public.close_booking(p_booking_id text, p_new_status text, p_from_status text)
returns jsonb language plpgsql as $$
declare
  v_b public.bookings;
  v_paid numeric;
  v_pay jsonb := null;
begin
  if p_new_status not in ('rejected','cancelled') then
    return jsonb_build_object('error','invalid','message','Only rejected or cancelled');
  end if;
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then return jsonb_build_object('error','not_found'); end if;
  if v_b.status is distinct from p_from_status then
    return jsonb_build_object('error','conflict','message','The booking was changed by someone else');
  end if;
  if exists (select 1 from public.wallet_transactions where idempotency_key = 'payout:' || v_b.id) then
    return jsonb_build_object('error','payout_credited','message','The expert was already paid for this session; ask an admin');
  end if;
  update public.bookings set status = p_new_status where id = v_b.id returning * into v_b;
  select coalesce(sum(amount), 0) into v_paid from public.wallet_transactions
   where related_booking_id = v_b.id and type = 'DEBIT' and status = 'SUCCESS'
     and lower(user_email) = lower(v_b.client_email);
  if v_paid > 0 then
    v_pay := public.wallet_apply_transaction(jsonb_build_object(
      'user_id', v_b.client_id, 'user_email', v_b.client_email, 'user_role', 'client', 'amount', v_paid,
      'type', 'CREDIT', 'description', 'Refund: ' || coalesce(v_b.topic,'Consultation') || ' (' || p_new_status || ')',
      'idempotency_key', 'refund:' || v_b.id, 'related_booking_id', v_b.id));
    if v_pay ? 'error' then raise exception 'refund failed: %', v_pay; end if;
    update public.bookings set payment_status = 'REFUNDED' where id = v_b.id returning * into v_b;
  end if;
  update public.expert_availability set status = 'AVAILABLE', booking_id = null, client_id = null, client_name = null
   where id = v_b.availability_id and booking_id = v_b.id;
  return jsonb_build_object('booking', to_jsonb(v_b), 'refunded', v_paid,
                            'client_balance', case when v_pay is null then null else (v_pay->>'balance')::numeric end);
end $$;

-- Release a booked slot atomically (PDF E9 /cancel).
create or replace function public.cancel_availability(p_id text, p_reason text default 'Cancelled by user')
returns setof public.expert_availability language sql as $$
  update public.expert_availability
     set status = 'AVAILABLE', booking_id = null, client_id = null, client_name = null
   where id = p_id and status = 'BOOKED'
  returning *;
$$;

-- Only the server (service_role) may call these. Postgres grants EXECUTE to PUBLIC by default,
-- which would let anyone holding the browser anon key call e.g. wallet_apply_transaction through
-- /rest/v1/rpc before RLS (migration 03) is in place. Re-runnable.
do $$
declare
  f text; r text;
  fns text[] := array[
    'public.wallet_balance(text, text)', 'public.wallet_history(text, text, int, timestamptz, text)',
    'public._wallet_default_key(jsonb)', 'public.wallet_apply_transaction(jsonb)',
    'public.book_availability(text, text, text, text)', 'public.book_slot_and_pay(jsonb)',
    'public.credit_session_payout(text, boolean)', 'public.cancel_availability(text, text)',
    'public.close_booking(text, text, text)'];
begin
  foreach f in array fns loop
    execute format('revoke execute on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke execute on function %s from %I', f, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
