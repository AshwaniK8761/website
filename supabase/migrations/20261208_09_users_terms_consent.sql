-- =============================================================================
-- 20261208_09_users_terms_consent.sql   (QA AUTH-004, 8 Dec 2026)
-- Idempotent. Rollback: 20261208_09_users_terms_consent.rollback.sql
--
-- Sign-up already asks for "I accept the Terms of Service and Privacy Policy", but the answer was
-- not stored anywhere. These two columns record WHEN the account accepted and WHICH version of the
-- legal pages it accepted (the "Last updated" date shown on /terms and /privacy).
-- The server sets both at sign-up (server time, never the browser's clock) and refuses sign-up
-- without consent. Accounts created before this migration keep NULL: they accepted under the old
-- sign-up form, but no timestamp was recorded, and none is invented here.
-- =============================================================================
alter table public.users add column if not exists terms_accepted_at timestamptz;
alter table public.users add column if not exists terms_version     text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_terms_version_len') then
    alter table public.users add constraint users_terms_version_len
      check (terms_version is null or length(terms_version) between 1 and 40);
  end if;
end $$;

comment on column public.users.terms_accepted_at is 'When the account accepted the Terms of Service and Privacy Policy at sign-up (server time). NULL = account created before consent was recorded (before migration 09).';
comment on column public.users.terms_version     is 'The "Last updated" date of the legal pages that were accepted, e.g. 7 December 2026.';

notify pgrst, 'reload schema';
