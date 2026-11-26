-- Rollback for 20261126_01. Drops ONLY what migration 01 created.
-- WARNING: dropping the new tables deletes the rows written to them since the migration
-- (reviews, kv_settings, expert_documents, pricing_audit_logs, password_reset_tokens).
-- Export them first if needed. New columns are left in place (dropping columns loses data);
-- the old code simply ignores them.
drop view  if exists public.pending_verifications;
drop table if exists public.password_reset_tokens;
drop table if exists public.pricing_audit_logs;
drop table if exists public.reviews;
drop table if exists public.expert_documents;
drop table if exists public.kv_settings;
drop index if exists public.uq_bookings_active_slot;
drop index if exists public.uq_bookings_idempotency;
drop index if exists public.uq_wallet_tx_idempotency;
drop index if exists public.uq_availability_slot;
alter table public.wallet_transactions drop constraint if exists wallet_tx_amount_positive;
alter table public.experts drop constraint if exists experts_hero_position_chk;
drop trigger if exists trg_availability_updated on public.expert_availability;
drop trigger if exists trg_bookings_updated on public.bookings;
drop trigger if exists trg_users_updated on public.users;
drop trigger if exists trg_experts_updated on public.experts;
drop trigger if exists trg_project_reviews_updated on public.project_reviews;
-- plain (non-unique) indexes are harmless and kept; drop them by name if you really want to.
