-- =============================================================================
-- 20261208_11_newsletter_subscribers.sql   (QA FOOT-001, 8 Dec 2026)
-- Idempotent. Rollback: 20261208_11_newsletter_subscribers.rollback.sql
--
-- The footer "Stay Connected" form used to open the visitor's mail app; nothing was stored.
-- Now POST /api/newsletter/subscribe stores the address as 'pending'. It becomes 'confirmed' only
-- after the visitor clicks the link in the confirmation e-mail (double opt-in; needs SMTP). Until
-- then nobody may be sent updates. Every e-mail carries an unsubscribe link.
-- Only the e-mail address is stored (no IP address, no name). Tokens are stored as SHA-256 hashes.
-- =============================================================================
create table if not exists public.newsletter_subscribers (
  id                  uuid primary key default gen_random_uuid(),
  email               text not null check (email = lower(email) and length(email) between 3 and 254 and position('@' in email) > 1),
  status              text not null default 'pending' check (status in ('pending', 'confirmed', 'unsubscribed')),
  source              text not null default 'footer' check (length(source) between 1 and 40),
  consent_at          timestamptz not null default now(),   -- when the form was submitted
  confirm_token_hash  text,                                  -- sha256 hex of the e-mailed confirm token
  confirm_sent_at     timestamptz,                           -- null = no confirmation e-mail sent yet (no SMTP)
  confirmed_at        timestamptz,
  unsubscribe_token_hash text,
  unsubscribed_at     timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create unique index if not exists uq_newsletter_subscribers_email on public.newsletter_subscribers (email);
create index if not exists idx_newsletter_subscribers_status on public.newsletter_subscribers (status, created_at desc);
create unique index if not exists uq_newsletter_confirm_token on public.newsletter_subscribers (confirm_token_hash) where confirm_token_hash is not null;
create unique index if not exists uq_newsletter_unsub_token on public.newsletter_subscribers (unsubscribe_token_hash) where unsubscribe_token_hash is not null;

alter table public.newsletter_subscribers enable row level security;   -- server (service role) only
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.newsletter_subscribers from %I', r); end if;
  end loop;
end $$;

comment on table public.newsletter_subscribers is 'Footer newsletter sign-ups (QA FOOT-001). Send updates ONLY to status = confirmed.';

notify pgrst, 'reload schema';
