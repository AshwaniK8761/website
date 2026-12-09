-- Rollback for 20261208_10_notification_rules.sql
-- Safe: kv_settings('admin_notification_rules') already holds every rule (the trigger kept it in
-- step), so the older server code keeps working with no data loss. The per-rule audit history is
-- deleted; export it first if it may be needed:
--   select * from public.notification_rule_audit order by created_at;
-- The current server notices the missing table and falls back to the old whole-list save in kv_settings.
drop trigger if exists trg_notification_rules_kv on public.notification_rules;
drop function if exists public._sync_notification_rules_kv();
drop table if exists public.notification_rule_audit;
drop table if exists public.notification_rules;
notify pgrst, 'reload schema';
