-- Rollback for 20261209_17_upload_intents.sql (only bookkeeping is lost: abandoned uploads made while
-- the table existed are no longer cleaned up automatically).
begin;
drop table if exists public.upload_intents;
commit;
