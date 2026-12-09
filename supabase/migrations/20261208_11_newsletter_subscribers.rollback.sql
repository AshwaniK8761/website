-- Rollback for 20261208_11_newsletter_subscribers.sql
-- WARNING: deletes every newsletter sign-up. Export first if they may be needed:
--   select email, status, consent_at, confirmed_at from public.newsletter_subscribers order by created_at;
-- After the rollback the subscribe API answers 503 ("not available right now") and the footer shows
-- that message; it does not pretend to save the address.
drop table if exists public.newsletter_subscribers;
notify pgrst, 'reload schema';
