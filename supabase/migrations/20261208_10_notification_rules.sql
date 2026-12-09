-- =============================================================================
-- 20261208_10_notification_rules.sql   (QA ADM-003, 8 Dec 2026)
-- Idempotent. Rollback: 20261208_10_notification_rules.rollback.sql
--
-- Before: all notification rules were ONE JSON array in kv_settings('admin_notification_rules').
-- Every save rewrote the whole array, so when two admins edited different rules at the same time
-- the later save silently undid the earlier one, and nothing recorded who changed what.
--
-- After:
--   notification_rules        one row per rule, with a version number. The server only updates a
--                             rule when the admin's copy has the current version (otherwise 409:
--                             "changed by someone else, reloaded").
--   notification_rule_audit   who changed which rule, when, before and after.
--   kv_settings('admin_notification_rules') stays as a READ-ONLY COPY kept up to date by a trigger
--   in the same transaction, because run_session_reminders() (migration 05) reads it. Nothing
--   else writes it any more. This also means a rollback loses no edits.
--
-- The existing rules are copied from kv_settings once (existing rows are never overwritten).
-- =============================================================================
create table if not exists public.notification_rules (
  id         text primary key check (length(id) between 1 and 100),
  rule       jsonb not null check (jsonb_typeof(rule) = 'object' and rule->>'id' = id),
  position   int not null default 0,
  version    int not null default 1 check (version >= 1),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.notification_rules enable row level security;   -- server (service role) only

create table if not exists public.notification_rule_audit (
  id          bigserial primary key,
  rule_id     text not null,
  action      text not null check (action in ('import', 'create', 'update')),
  actor_email text,
  old_rule    jsonb,
  new_rule    jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists idx_notification_rule_audit_rule on public.notification_rule_audit (rule_id, created_at desc);
alter table public.notification_rule_audit enable row level security;

do $$
declare r text; t text;
begin
  foreach t in array array['public.notification_rules', 'public.notification_rule_audit'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on %s from %I', t, r); end if;
    end loop;
  end loop;
end $$;

-- Keep the kv copy that the reminder job reads in step with the table (same transaction).
create or replace function public._sync_notification_rules_kv()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.kv_settings (key, value, owner, updated_at)
  values ('admin_notification_rules',
          coalesce((select jsonb_agg(rule order by position, id) from public.notification_rules), '[]'::jsonb),
          null, now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return null;
end $$;
revoke all on function public._sync_notification_rules_kv() from public;

drop trigger if exists trg_notification_rules_kv on public.notification_rules;
create trigger trg_notification_rules_kv
  after insert or update or delete on public.notification_rules
  for each statement execute function public._sync_notification_rules_kv();

-- One-time copy of the current rules (only when the table is still empty, so re-running is safe).
do $$
declare src jsonb;
begin
  if exists (select 1 from public.notification_rules) then return; end if;
  select value into src from public.kv_settings where key = 'admin_notification_rules';
  if src is null or jsonb_typeof(src) <> 'array' then return; end if;
  insert into public.notification_rules (id, rule, position, updated_by)
  select e.r->>'id', e.r, (e.n - 1)::int, 'migration-10'
    from jsonb_array_elements(src) with ordinality as e(r, n)
   where jsonb_typeof(e.r) = 'object' and coalesce(e.r->>'id', '') <> '' and length(e.r->>'id') <= 100
  on conflict (id) do nothing;
  insert into public.notification_rule_audit (rule_id, action, actor_email, new_rule)
  select id, 'import', 'migration-10', rule from public.notification_rules;
end $$;

notify pgrst, 'reload schema';
