-- SEC-15 (8 Dec 2026, rewritten 9 Dec): old KV rows keyed by a person's DISPLAY NAME
-- (e.g. expert_requests_priya raman) are moved to the e-mail key (expert_requests_priya@example.com).
-- The server no longer accepts names as proof of ownership, so name-keyed rows are readable only by admins.
--  * A name that matches exactly ONE account (users.full_name or experts.name) is copied to that
--    account's e-mail key, unless the e-mail key already exists (then the e-mail copy is kept: it is newer).
--  * Every name-keyed row is saved in kv_settings_name_keyed_backup_20261208 and removed from kv_settings.
--  * Safe to run twice (the second run finds nothing to move).
--  * Rollback: 20261208_15_kv_name_keys_to_email.rollback.sql
begin;

create table if not exists public.kv_settings_name_keyed_backup_20261208 (
  key        text primary key,
  value      jsonb,
  owner      text,
  updated_at timestamptz,
  copied_to  text,          -- the e-mail key this migration created from the row (null = not copied)
  moved_at   timestamptz not null default now()
);
alter table public.kv_settings_name_keyed_backup_20261208 enable row level security;
revoke all on public.kv_settings_name_keyed_backup_20261208 from anon, authenticated;

create temporary table _kv15_plan on commit drop as
with named as (
  select k.key, k.value, k.owner, k.updated_at,
         substring(k.key from '^(notification_prefs|client_upcoming|client_wallet|client_deleted_sessions|expert_requests|expert_accepted_sessions|expert_declined|expert_deleted_sessions|expert_earnings|expert_wallet|expert_trend|expert_reviews)_') as kind,
         lower(trim(substring(k.key from '^(?:notification_prefs|client_upcoming|client_wallet|client_deleted_sessions|expert_requests|expert_accepted_sessions|expert_declined|expert_deleted_sessions|expert_earnings|expert_wallet|expert_trend|expert_reviews)_(.+)$'))) as subject
  from public.kv_settings k
), candidates as (
  select * from named
  where kind is not null and subject is not null and subject <> ''
    and subject not like '%@%'                                                     -- not an e-mail
    and subject !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' -- not a uuid
    and subject !~ '^(exp|cli|usr|user)[-_][[:alnum:]_-]+$'                         -- not an app id
    and subject <> 'default'
), people as (
  select lower(trim(full_name)) as nm, lower(trim(email)) as email from public.users
   where coalesce(trim(full_name), '') <> '' and coalesce(email, '') <> ''
  union
  select lower(trim(name)), lower(trim(email)) from public.experts
   where coalesce(trim(name), '') <> '' and coalesce(email, '') <> ''
), unique_people as (
  select nm, min(email) as email from people group by nm having count(distinct email) = 1
)
select c.key, c.value, c.owner, c.updated_at,
       case when up.email is not null then c.kind || '_' || up.email end as target,
       up.email as target_owner
from candidates c left join unique_people up on up.nm = c.subject;

-- copy to the e-mail key (never overwrite an existing e-mail key)
insert into public.kv_settings (key, value, owner, updated_at)
select p.target, p.value, p.target_owner, p.updated_at
from _kv15_plan p
where p.target is not null and length(p.target) <= 200
on conflict (key) do nothing;

-- back up every name-keyed row; record whether its content now lives under the e-mail key
insert into public.kv_settings_name_keyed_backup_20261208 (key, value, owner, updated_at, copied_to)
select p.key, p.value, p.owner, p.updated_at,
       case when p.target is not null and exists (select 1 from public.kv_settings k where k.key = p.target and k.value is not distinct from p.value) then p.target end
from _kv15_plan p
on conflict (key) do nothing;

delete from public.kv_settings k using _kv15_plan p where k.key = p.key;

commit;
