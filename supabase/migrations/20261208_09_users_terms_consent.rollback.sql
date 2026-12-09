-- Rollback for 20261208_09_users_terms_consent.sql
-- WARNING: deletes the recorded consent timestamps. Export them first if they may be needed later:
--   select email, terms_accepted_at, terms_version from public.users where terms_accepted_at is not null;
-- The server keeps working after the rollback (it detects the missing columns and stops storing
-- consent, but still refuses sign-up without it).
alter table public.users drop constraint if exists users_terms_version_len;
alter table public.users drop column if exists terms_version;
alter table public.users drop column if exists terms_accepted_at;
notify pgrst, 'reload schema';
