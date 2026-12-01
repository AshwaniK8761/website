-- Rollback for 20261202_08_notifications_partitioning.sql
-- Puts the original (unpartitioned) table back, including every row written since the switch.
-- Works only while public.notifications_pre_partition still exists.
do $$
begin
  if (select relkind from pg_class where oid = 'public.notifications'::regclass) <> 'p' then
    raise notice 'notifications is not partitioned: nothing to roll back';
    return;
  end if;
  if to_regclass('public.notifications_pre_partition') is null then
    raise exception 'notifications_pre_partition was dropped: restore from backup instead';
  end if;
  lock table public.notifications in access exclusive mode;
  -- rows written after the switch, then rows changed after it (read flags)
  insert into public.notifications_pre_partition
  select n.* from public.notifications n
   where not exists (select 1 from public.notifications_pre_partition o where o.id = n.id);
  update public.notifications_pre_partition o set is_read = n.is_read from public.notifications n where n.id = o.id and n.is_read <> o.is_read;
  delete from public.notifications_pre_partition o where not exists (select 1 from public.notifications n where n.id = o.id);
  alter table public.notifications rename to notifications_partitioned_rolled_back;
  alter table public.notifications_pre_partition rename to notifications;
  if to_regclass('public.notification_reads') is not null then
    delete from public.notification_reads r where not exists (select 1 from public.notifications x where x.id = r.notification_id);
    alter table public.notification_reads add constraint notification_reads_notification_id_fkey
      foreign key (notification_id) references public.notifications (id) on delete cascade;
  end if;
  drop table public.notifications_partitioned_rolled_back cascade;   -- its rows are now in notifications
end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'mentora-notification-partitions';
  end if;
end $$;
drop function if exists public.ensure_notification_partitions(int);
notify pgrst, 'reload schema';
