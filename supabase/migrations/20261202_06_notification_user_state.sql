-- =============================================================================
-- 20261202_06_notification_user_state.sql   (Part 2: browser-only data -> Supabase)
-- Idempotent. Rollback: 20261202_06_notification_user_state.rollback.sql
--
-- A broadcast is ONE shared notifications row, so "read" and "clear all" for broadcasts used to be
-- kept only in each browser. Now they are stored per user:
--   notification_reads  (user, broadcast)  -> read
--   notification_clears (user)             -> broadcasts created before cleared_before are hidden
-- Individual notifications keep using notifications.is_read / delete as before.
-- =============================================================================
create table if not exists public.notification_reads (
  user_key        text not null,          -- lower-case e-mail of the reader
  notification_id uuid not null references public.notifications (id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (user_key, notification_id)
);
alter table public.notification_reads enable row level security;   -- server (service role) only

create table if not exists public.notification_clears (
  user_key       text primary key,
  cleared_before timestamptz not null
);
alter table public.notification_clears enable row level security;

do $$
declare r text; t text;
begin
  foreach t in array array['public.notification_reads', 'public.notification_clears'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on %s from %I', t, r); end if;
    end loop;
  end loop;
end $$;

notify pgrst, 'reload schema';
