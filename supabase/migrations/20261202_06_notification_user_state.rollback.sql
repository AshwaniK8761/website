-- Rollback for 20261202_06_notification_user_state.sql
-- Drops only per-user read/clear markers for broadcasts (browsers fall back to their own copy).
drop table if exists public.notification_reads;
drop table if exists public.notification_clears;
notify pgrst, 'reload schema';
