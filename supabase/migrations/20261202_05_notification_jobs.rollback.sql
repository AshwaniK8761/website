-- Rollback for 20261202_05_notification_jobs.sql
-- The two tables are KEPT (they may hold scheduled sends / the reminder history). Drop them by hand
-- only when sure:  drop table public.scheduled_notifications; drop table public.notification_reminders_sent;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('mentora-scheduled-notifications', 'mentora-session-reminders');
  end if;
end $$;
drop function if exists public.run_session_reminders();
drop function if exists public._fill_template(text, public.bookings);
drop function if exists public._booking_start(timestamptz, text, text);
drop function if exists public.run_scheduled_notifications();
drop index if exists public.idx_bookings_booking_date;
notify pgrst, 'reload schema';
