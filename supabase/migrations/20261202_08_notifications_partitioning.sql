-- =============================================================================
-- 20261202_08_notifications_partitioning.sql   (Part 5: scalability, READY BUT NOT NEEDED YET)
-- Requires 01..07. Idempotent (does nothing if notifications is already partitioned).
-- Rollback: 20261202_08_notifications_partitioning.rollback.sql
--
-- WHEN TO APPLY: only when notifications grows past about 5 million rows (or about 2 GB), or when
-- the daily retention purge takes more than a few seconds. Check with:
--   select count(*), pg_size_pretty(pg_total_relation_size('public.notifications')) from public.notifications;
-- Below that, one table with the existing indexes is faster and simpler.
--
-- WHAT IT DOES (one transaction, the table is locked for the copy: run it at a quiet hour):
--  1. creates public.notifications as a table partitioned by month on created_at (+ a DEFAULT
--     partition), primary key (id, created_at);
--  2. copies every row, re-creates the same indexes, RLS policies and grants;
--  3. KEEPS the old table as public.notifications_pre_partition (nothing is deleted; drop it by
--     hand after a week of normal use);
--  4. notification_reads keeps its rows; its foreign key cannot point at a partitioned table's id
--     alone, so orphans are removed by ensure_notification_partitions() instead;
--  5. ensure_notification_partitions() creates the next months; schedule it monthly with pg_cron.
-- =============================================================================
do $$
declare
  m date; first_month date; last_month date;
  idx record; pol record; g record; cg record;
begin
  if (select relkind from pg_class where oid = 'public.notifications'::regclass) = 'p' then
    raise notice 'notifications is already partitioned: nothing to do';
    return;
  end if;
  lock table public.notifications in access exclusive mode;

  create table public.notifications_partitioned (like public.notifications including defaults including constraints)
    partition by range (created_at);
  alter table public.notifications_partitioned alter column created_at set not null;
  alter table public.notifications_partitioned add primary key (id, created_at);

  select date_trunc('month', coalesce(min(created_at), now()))::date into first_month from public.notifications;
  last_month := (date_trunc('month', now()) + interval '3 months')::date;
  m := first_month;
  while m <= last_month loop
    execute format('create table public.%I partition of public.notifications_partitioned for values from (%L) to (%L)',
                   'notifications_' || to_char(m, 'YYYY_MM'), m, (m + interval '1 month')::date);
    m := (m + interval '1 month')::date;
  end loop;
  create table public.notifications_default partition of public.notifications_partitioned default;

  insert into public.notifications_partitioned select * from public.notifications;

  -- the foreign key from notification_reads cannot reference id alone on a partitioned table
  alter table if exists public.notification_reads drop constraint if exists notification_reads_notification_id_fkey;

  alter table public.notifications rename to notifications_pre_partition;
  alter table public.notifications_partitioned rename to notifications;

  -- same indexes (names get a _p suffix; the old table keeps its own)
  for idx in select indexname, indexdef from pg_indexes
              where schemaname = 'public' and tablename = 'notifications_pre_partition' and indexname <> 'notifications_pkey' loop
    execute replace(replace(idx.indexdef, 'INDEX ' || idx.indexname || ' ON', 'INDEX IF NOT EXISTS ' || idx.indexname || '_p ON'),
                    'public.notifications_pre_partition', 'public.notifications');
  end loop;

  -- same RLS
  alter table public.notifications enable row level security;
  for pol in select * from pg_policies where schemaname = 'public' and tablename = 'notifications_pre_partition' loop
    execute format('create policy %I on public.notifications as %s for %s to %s%s%s',
      pol.policyname, pol.permissive, pol.cmd, array_to_string(pol.roles, ', '),
      case when pol.qual is not null then ' using (' || pol.qual || ')' else '' end,
      case when pol.with_check is not null then ' with check (' || pol.with_check || ')' else '' end);
  end loop;

  -- same grants (table and column level), except the owner's
  for g in select grantee, privilege_type from information_schema.role_table_grants
            where table_schema = 'public' and table_name = 'notifications_pre_partition'
              and grantee <> (select tableowner from pg_tables where schemaname = 'public' and tablename = 'notifications_pre_partition') loop
    execute format('grant %s on public.notifications to %I', g.privilege_type, g.grantee);
  end loop;
  for cg in select grantee, privilege_type, column_name from information_schema.column_privileges
             where table_schema = 'public' and table_name = 'notifications_pre_partition'
               and grantee <> (select tableowner from pg_tables where schemaname = 'public' and tablename = 'notifications_pre_partition') loop
    execute format('grant %s (%I) on public.notifications to %I', cg.privilege_type, cg.column_name, cg.grantee);
  end loop;
end $$;

-- Next months' partitions + orphan read markers. Monthly with pg_cron (see below). Safe to re-run.
create or replace function public.ensure_notification_partitions(p_months_ahead int default 3)
returns int language plpgsql as $$
declare m date; made int := 0; n text;
begin
  if (select relkind from pg_class where oid = 'public.notifications'::regclass) <> 'p' then return 0; end if;
  m := date_trunc('month', now())::date;
  while m <= (date_trunc('month', now()) + make_interval(months => p_months_ahead))::date loop
    n := 'notifications_' || to_char(m, 'YYYY_MM');
    if to_regclass('public.' || n) is null then
      execute format('create table public.%I partition of public.notifications for values from (%L) to (%L)', n, m, (m + interval '1 month')::date);
      made := made + 1;
    end if;
    m := (m + interval '1 month')::date;
  end loop;
  if to_regclass('public.notification_reads') is not null then
    delete from public.notification_reads r where not exists (select 1 from public.notifications x where x.id = r.notification_id);
  end if;
  return made;
end $$;

do $$
declare r text;
begin
  execute 'revoke execute on function public.ensure_notification_partitions(int) from public';
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke execute on function public.ensure_notification_partitions(int) from %I', r); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.ensure_notification_partitions(int) to service_role'; end if;
end $$;

notify pgrst, 'reload schema';

-- pg_cron (monthly, 1st of the month 02:00 UTC):
--   select cron.schedule('mentora-notification-partitions', '0 2 1 * *', $$select public.ensure_notification_partitions()$$);
-- After a week of normal use, free the space of the old copy:
--   drop table public.notifications_pre_partition;
