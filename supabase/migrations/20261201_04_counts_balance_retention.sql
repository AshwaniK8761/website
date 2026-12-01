-- =============================================================================
-- 20261201_04_counts_balance_retention.sql
-- Requires 20261126_01 and 20261126_02. Idempotent (safe to run twice).
-- Rollback: 20261201_04_counts_balance_retention.rollback.sql
--
--  1. domain_expert_counts(): expert count per domain in ONE grouped query
--     (the API used to download every expert row to count them).
--  2. wallet_balances: per (e-mail, user id) balance kept up to date by a trigger in the SAME
--     transaction as the ledger insert; wallet_balance() reads it instead of summing
--     the whole history. The ledger (wallet_transactions) stays the source of truth.
--  3. Retention: purge_read_notifications(), purge_password_reset_tokens(),
--     archive_old_availability(), run_retention(). Batched; schedule with pg_cron
--     (instructions at the end). NOTHING is deleted by running this file.
--  4. Duplicate availability slots: moved to expert_availability_archive (never
--     deleted outright) so the unique slot index from migration 01 can be created.
--     Slots that are BOOKED or referenced by a booking are never moved.
-- =============================================================================

-- ---------- 1. domain counts ----------------------------------------------------
-- Same rule as server/domainHandler.js: an expert counts for a domain by domain_id, or by a
-- case-insensitive match of experts.field to domains.name.
create index if not exists idx_experts_domain_field on public.experts (domain_id, lower(trim(field)));
create or replace function public.domain_expert_counts()
returns table (domain_id text, expert_count int) language sql stable as $$
  -- counted once per domain: matches by domain_id, plus field-name matches tagged to another (or no) domain
  with byid as (select e.domain_id::text as did, count(*)::int as c from public.experts e where e.domain_id is not null group by 1),
       byfield as (select lower(trim(e.field)) as f, e.domain_id::text as did, count(*)::int as c from public.experts e where e.field is not null group by 1, 2)
  select d.id::text,
         (coalesce((select b.c from byid b where b.did = d.id::text), 0)
        + coalesce((select sum(f.c) from byfield f where f.f = lower(trim(d.name)) and f.did is distinct from d.id::text), 0))::int
    from public.domains d;
$$;

-- ---------- 2. materialized wallet balance --------------------------------------
-- One row per (e-mail, user id) pair seen in the ledger; a person normally has one or two pairs,
-- so a balance lookup reads a handful of rows however long the history is.
create table if not exists public.wallet_balances (
  user_email text not null default '',      -- lower-case e-mail ('' when the ledger row has none)
  user_id    text not null default '',
  balance    numeric(12,2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_email, user_id)
);
create index if not exists idx_wallet_balances_user_id on public.wallet_balances (user_id);
alter table public.wallet_balances enable row level security;   -- no policies: server (service role) only

create or replace function public._wallet_signed(p_type text, p_amount numeric)
returns numeric language sql immutable as $$ select case when p_type = 'CREDIT' then p_amount else -p_amount end $$;

create or replace function public._wallet_balance_trigger()
returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'SUCCESS' then
    insert into public.wallet_balances as b (user_email, user_id, balance)
    values (lower(coalesce(old.user_email, '')), coalesce(old.user_id, ''), -public._wallet_signed(old.type, old.amount))
    on conflict (user_email, user_id) do update set balance = b.balance + excluded.balance, updated_at = now();
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.status = 'SUCCESS' then
    insert into public.wallet_balances as b (user_email, user_id, balance)
    values (lower(coalesce(new.user_email, '')), coalesce(new.user_id, ''), public._wallet_signed(new.type, new.amount))
    on conflict (user_email, user_id) do update set balance = b.balance + excluded.balance, updated_at = now();
  end if;
  return null;
end $$;

-- Trigger + backfill under one lock, so no ledger row can slip in between them.
do $$ begin
  lock table public.wallet_transactions in share row exclusive mode;
  drop trigger if exists trg_wallet_balance on public.wallet_transactions;
  create trigger trg_wallet_balance after insert or update or delete on public.wallet_transactions
    for each row execute function public._wallet_balance_trigger();
  delete from public.wallet_balances;
  insert into public.wallet_balances (user_email, user_id, balance)
  select lower(coalesce(user_email, '')), coalesce(user_id, ''), sum(public._wallet_signed(type, amount))
    from public.wallet_transactions where status = 'SUCCESS' group by 1, 2;
end $$;

-- Same result as the migration-02 version (ledger rows matching the e-mail OR the user id, each
-- counted once): pairs with this e-mail + pairs with this user id under a different (or no) e-mail.
create or replace function public.wallet_balance(p_email text, p_user_id text default null)
returns numeric language sql stable as $$
  select coalesce((select sum(b.balance) from public.wallet_balances b
                    where coalesce(p_email, '') <> '' and b.user_email = lower(p_email)), 0)
       + coalesce((select sum(b.balance) from public.wallet_balances b
                    where coalesce(p_user_id, '') <> '' and b.user_id = p_user_id
                      and (coalesce(p_email, '') = '' or b.user_email <> lower(p_email))), 0);
$$;

-- Admin overview KPIs from real data (the desk showed hard-coded money figures before).
-- client_payments: client debits for bookings / project reviews minus refunds to clients;
-- expert_payouts: credits paid to experts for them. The difference is what the platform holds
-- (its fees plus escrow not yet released).
create or replace function public.admin_kpis()
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'clients', (select count(*) from public.users where role = 'client'),
    'client_payments', coalesce((select sum(case when t.type = 'DEBIT' then t.amount else -t.amount end)
        from public.wallet_transactions t
       where t.status = 'SUCCESS' and coalesce(t.user_role, 'client') = 'client'
         and (t.related_booking_id is not null or t.related_project_review_id is not null)), 0),
    'expert_payouts', coalesce((select sum(t.amount) from public.wallet_transactions t
       where t.status = 'SUCCESS' and t.type = 'CREDIT' and t.user_role = 'expert'
         and (t.related_booking_id is not null or t.related_project_review_id is not null)), 0));
$$;

-- ---------- 3. retention ---------------------------------------------------------
create table if not exists public.expert_availability_archive (like public.expert_availability including defaults);
alter table public.expert_availability_archive add column if not exists archived_at timestamptz not null default now();
alter table public.expert_availability_archive add column if not exists archive_reason text;
alter table public.expert_availability_archive enable row level security;

-- Read notifications older than p_days (default 90). Unread rows and broadcasts are kept.
create or replace function public.purge_read_notifications(p_days int default 90, p_batch int default 5000)
returns int language plpgsql as $$
declare n int;
begin
  delete from public.notifications where id in (
    select id from public.notifications
     where is_read = true and user_id <> '*' and created_at < now() - make_interval(days => p_days)
     limit p_batch);
  get diagnostics n = row_count; return n;
end $$;

-- Reset tokens: expired or used more than a day ago (they can never be redeemed again).
create or replace function public.purge_password_reset_tokens(p_batch int default 5000)
returns int language plpgsql as $$
declare n int;
begin
  delete from public.password_reset_tokens where token_hash in (
    select token_hash from public.password_reset_tokens
     where expires_at < now() - interval '1 day' or used_at < now() - interval '1 day'
     limit p_batch);
  get diagnostics n = row_count; return n;
end $$;

-- Past slots older than p_days (default 90) that no booking points to: moved to the archive table.
-- (A booking keeps its slot row, so booking history and payouts never lose their slot.)
create or replace function public.archive_old_availability(p_days int default 90, p_batch int default 5000)
returns int language plpgsql as $$
declare n int;
begin
  with moved as (
    delete from public.expert_availability a where a.id in (
      select a2.id from public.expert_availability a2
       where a2.availability_date < (current_date - p_days)
         and not exists (select 1 from public.bookings b where b.availability_id = a2.id)
       limit p_batch)
    returning a.*)
  insert into public.expert_availability_archive select m.*, now(), 'retention' from moved m;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.run_retention()
returns jsonb language sql as $$
  select jsonb_build_object(
    'notifications', public.purge_read_notifications(),
    'reset_tokens', public.purge_password_reset_tokens(),
    'availability_archived', public.archive_old_availability());
$$;

-- ---------- 4. duplicate slots -> archive, then the unique index ------------------
-- In each duplicate group keep ONE row: a booking-referenced row first, then BOOKED, then the oldest.
-- "Referenced" = a booking points at the slot (bookings.availability_id) or the slot points at an
-- existing booking (booking_id). Other rows in the group with no booking behind them (including
-- orphaned BOOKED locks) go to the archive table; the row that is kept keeps its status.
do $$
declare moved int;
begin
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'uq_availability_slot') then return; end if;
  with refd as (
    select a.id, a.status, a.created_at, a.expert_id, a.availability_date, a.start_time, a.end_time,
           exists (select 1 from public.bookings b
                    where b.availability_id = a.id or (a.booking_id is not null and b.id::text = a.booking_id::text)) as referenced
      from public.expert_availability a
     where (a.expert_id, a.availability_date, a.start_time, a.end_time) in (
       select expert_id, availability_date, start_time, end_time from public.expert_availability
        group by 1, 2, 3, 4 having count(*) > 1)),
  ranked as (
    select id, referenced, row_number() over (partition by expert_id, availability_date, start_time, end_time
                              order by referenced desc, (status = 'BOOKED') desc, created_at, id) as rn
      from refd),
  victims as (select id from ranked where rn > 1 and not referenced),
  gone as (delete from public.expert_availability a using victims v where a.id = v.id returning a.*)
  insert into public.expert_availability_archive select g.*, now(), 'duplicate_slot' from gone g;
  get diagnostics moved = row_count;
  raise notice 'duplicate slots moved to expert_availability_archive: %', moved;
  begin
    create unique index uq_availability_slot on public.expert_availability (expert_id, availability_date, start_time, end_time);
    raise notice 'uq_availability_slot created';
  exception when unique_violation then
    raise notice 'uq_availability_slot still skipped: some duplicate groups hold 2+ slots that bookings point to (needs a human decision). List them with: select expert_id, availability_date, start_time, end_time, count(*) from public.expert_availability group by 1,2,3,4 having count(*) > 1;';
  end;
end $$;

-- ---------- grants: server (service_role) only -----------------------------------
do $$
declare f text; r text; t text;
  fns text[] := array['public.domain_expert_counts()', 'public.wallet_balance(text, text)',
    'public._wallet_signed(text, numeric)', 'public._wallet_balance_trigger()',
    'public.purge_read_notifications(int, int)', 'public.purge_password_reset_tokens(int)',
    'public.archive_old_availability(int, int)', 'public.run_retention()', 'public.admin_kpis()'];
begin
  foreach t in array array['public.wallet_balances', 'public.expert_availability_archive'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on %s from %I', t, r); end if;
    end loop;
  end loop;
  foreach f in array fns loop
    execute format('revoke execute on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke execute on function %s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ---------- pg_cron (run ONCE, after enabling the pg_cron extension in the dashboard) ----------
-- Dashboard -> Database -> Extensions -> pg_cron -> Enable. Then in the SQL Editor:
--   select cron.schedule('mentora-retention', '30 21 * * *', $$select public.run_retention()$$);  -- 03:00 IST daily
-- Check:   select * from cron.job;  select * from cron.job_run_details order by start_time desc limit 5;
-- Remove:  select cron.unschedule('mentora-retention');
-- CHECK (read-only) after applying:
--   select * from public.domain_expert_counts();
--   select count(*) from public.wallet_balances;
--   select t.e, t.u, t.s, b.balance from (select lower(coalesce(user_email,'')) e, coalesce(user_id,'') u,
--     sum(case when type='CREDIT' then amount else -amount end) s from public.wallet_transactions where status='SUCCESS' group by 1, 2) t
--     left join public.wallet_balances b on b.user_email = t.e and b.user_id = t.u where b.balance is distinct from t.s;   -- expect 0 rows
