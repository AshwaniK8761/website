-- =============================================================================
-- 20261126_01_core_tables_columns_indexes.sql
-- PDF parity (sections 2, 13, Appendix B) + scale indexes.
-- Idempotent: safe to run more than once. Adds tables/columns/indexes only;
-- it never drops or rewrites existing data.
-- Rollback: 20261126_01_core_tables_columns_indexes.rollback.sql
-- =============================================================================

-- ---------- helper: keep updated_at current -------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- users -----------------------------------------------------------
alter table public.users add column if not exists last_login timestamptz;
alter table public.users add column if not exists subscription_tier text not null default 'free';
alter table public.users add column if not exists company text;   -- PDF 4.1 / 13 (was only kept in db.json)
-- bumped on logout-everywhere / password change: signed sessions carrying an older version are refused
alter table public.users add column if not exists token_version integer not null default 0;
create index if not exists idx_users_email_lower on public.users (lower(email));
create index if not exists idx_users_role_created on public.users (role, created_at desc);

-- ---------- experts (Landing Spotlight, PDF 9.4 / E11) -----------------------
alter table public.experts add column if not exists featured_on_landing boolean not null default false;
alter table public.experts add column if not exists hero_spotlight boolean not null default false;
alter table public.experts add column if not exists hero_position text;
alter table public.experts add column if not exists img text;
alter table public.experts add column if not exists rejected boolean not null default false;
do $$ begin
  alter table public.experts add constraint experts_hero_position_chk check (hero_position is null or hero_position in ('top','bottom'));
exception when duplicate_object then null; end $$;
create index if not exists idx_experts_email_lower on public.experts (lower(email));
create index if not exists idx_experts_created_at on public.experts (created_at desc);
create index if not exists idx_experts_user_id on public.experts (user_id);
create index if not exists idx_experts_domain_id on public.experts (domain_id);
-- KYC queue (PDF 9.2): unverified, not rejected, newest first
create index if not exists idx_experts_kyc_queue on public.experts (created_at desc) where coalesce(verified,false) = false and rejected = false;
create index if not exists idx_experts_landing on public.experts (featured_on_landing) where featured_on_landing;

-- ---------- pending_verifications (PDF table) as a live view over experts --
-- A separate table would duplicate state; the queue IS "unverified and not rejected experts".
create or replace view public.pending_verifications as
  select e.id, e.id as expert_id, e.name, e.email, e.phone, e.field, e.title, e.base_rate, e.project_rate,
         coalesce(e.verified,false) as verified,
         case when e.rejected then 'rejected' else 'pending' end as verification_status,
         e.rejected, e.created_at
    from public.experts e
   where coalesce(e.verified,false) = false and e.rejected = false;

-- ---------- expert_availability ------------------------------------------------
create index if not exists idx_availability_expert_date on public.expert_availability (expert_id, availability_date, start_time);
create index if not exists idx_availability_open on public.expert_availability (expert_id, availability_date) where status = 'AVAILABLE';
create index if not exists idx_availability_booking on public.expert_availability (booking_id) where booking_id is not null;
-- duplicate slots are refused by the API; a unique index is added only if existing data allows it
do $$ begin
  create unique index if not exists uq_availability_slot on public.expert_availability (expert_id, availability_date, start_time, end_time);
exception when unique_violation then raise notice 'uq_availability_slot skipped: duplicate slots exist (clean up, then re-run)';
end $$;
drop trigger if exists trg_availability_updated on public.expert_availability;
create trigger trg_availability_updated before update on public.expert_availability for each row execute function public.set_updated_at();

-- ---------- bookings (Session Ops payout, PDF 6.3 / 9.6 / E7) -------------------
alter table public.bookings add column if not exists expert_payout numeric(10,2);
alter table public.bookings add column if not exists payout_transferred boolean not null default false;
alter table public.bookings add column if not exists payout_at timestamptz;
alter table public.bookings add column if not exists idempotency_key text;
-- per-portal soft delete ("remove from my list"); was kept in db.json (lost on Vercel)
alter table public.bookings add column if not exists deleted_by_client boolean not null default false;
alter table public.bookings add column if not exists deleted_by_expert boolean not null default false;
alter table public.bookings add column if not exists deleted_by_admin boolean not null default false;
create unique index if not exists uq_bookings_idempotency on public.bookings (idempotency_key) where idempotency_key is not null;
create index if not exists idx_bookings_client_created on public.bookings (client_id, created_at desc);
create index if not exists idx_bookings_client_email_created on public.bookings (client_email, created_at desc);   -- emails are stored lower-case; API filters use eq
create index if not exists idx_bookings_expert_created on public.bookings (expert_id, created_at desc);
create index if not exists idx_bookings_expert_email_created on public.bookings (expert_email, created_at desc);
create index if not exists idx_bookings_payout_due on public.bookings (created_at desc) where payout_transferred = false and status in ('completed','live','accepted');
-- one ACTIVE booking per slot (double-booking guard at the database level)
do $$ begin
  create unique index if not exists uq_bookings_active_slot on public.bookings (availability_id)
    where availability_id is not null and status not in ('cancelled','rejected');
exception when unique_violation then raise notice 'uq_bookings_active_slot skipped: a slot has 2 active bookings (clean up, then re-run)';
end $$;
drop trigger if exists trg_bookings_updated on public.bookings;
create trigger trg_bookings_updated before update on public.bookings for each row execute function public.set_updated_at();

-- ---------- notifications (PDF 10, E10) ------------------------------------------
alter table public.notifications add column if not exists target text;   -- client | expert | admin | all | landing
create index if not exists idx_notifications_user_created on public.notifications (user_id, created_at desc);
create index if not exists idx_notifications_user_unread on public.notifications (user_id, created_at desc) where is_read = false;
create index if not exists idx_notifications_broadcast on public.notifications (created_at desc) where target in ('all','landing');

-- ---------- wallet_transactions (atomic + idempotent ledger, see migration 02) -----
alter table public.wallet_transactions add column if not exists idempotency_key text;
create unique index if not exists uq_wallet_tx_idempotency on public.wallet_transactions (idempotency_key) where idempotency_key is not null;
create index if not exists idx_wallet_tx_email_created on public.wallet_transactions (lower(user_email), created_at desc);
create index if not exists idx_wallet_tx_user_created on public.wallet_transactions (user_id, created_at desc);
create index if not exists idx_wallet_tx_booking on public.wallet_transactions (related_booking_id) where related_booking_id is not null;
create index if not exists idx_wallet_tx_review on public.wallet_transactions (related_project_review_id) where related_project_review_id is not null;
do $$ begin
  alter table public.wallet_transactions add constraint wallet_tx_amount_positive check (amount > 0) not valid;
exception when duplicate_object then null; end $$;

-- ---------- project_reviews ----------------------------------------------------------
create index if not exists idx_project_reviews_client_email on public.project_reviews (lower(client_email), created_at desc);
create index if not exists idx_project_reviews_expert_email on public.project_reviews (lower(expert_email), created_at desc);
create index if not exists idx_project_reviews_expert_created on public.project_reviews (expert_id, created_at desc);
create index if not exists idx_project_reviews_updated on public.project_reviews (updated_at desc);

-- ---------- kv_settings (PDF 2: KV store moved out of db.json) -----------------------
create table if not exists public.kv_settings (
  key        text primary key check (length(key) between 1 and 200),
  value      jsonb,
  owner      text,                       -- e-mail of the user the key belongs to (null = platform key)
  updated_at timestamptz not null default now()
);
create index if not exists idx_kv_owner on public.kv_settings (owner) where owner is not null;
create index if not exists idx_kv_updated on public.kv_settings (updated_at desc);
drop trigger if exists trg_kv_updated on public.kv_settings;
create trigger trg_kv_updated before update on public.kv_settings for each row execute function public.set_updated_at();

-- ---------- expert_documents (KYC files, PDF 7.2 / 9.2 / 22) ------------------------
create table if not exists public.expert_documents (
  id           uuid primary key default gen_random_uuid(),
  expert_id    text not null,
  doc_type     text not null check (doc_type in ('work_experience_cert','offer_relieving_letter','executive_cv')),
  file_path    text not null,
  file_name    text not null,
  file_size    integer not null default 0 check (file_size >= 0),
  mime_type    text not null default 'application/pdf',
  status       text not null default 'pending' check (status in ('pending','verified','rejected')),
  admin_remark text,
  uploaded_at  timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint unique_expert_doc_type unique (expert_id, doc_type)
);
create index if not exists idx_expert_documents_expert on public.expert_documents (expert_id);
drop trigger if exists trg_expert_documents_updated on public.expert_documents;
create trigger trg_expert_documents_updated before update on public.expert_documents for each row execute function public.set_updated_at();

-- ---------- reviews (client ratings + moderation, PDF 6.4 / 7.6 / 9.5 / E6) -----------
create table if not exists public.reviews (
  id                  text primary key,
  expert_id           text not null default '',
  expert_email        text not null default '',
  expert_name         text not null default '',
  client_id           text not null default '',
  client_email        text not null default '',
  client_name         text not null default '',
  session_id          text not null,
  rating              smallint not null check (rating between 1 and 5),
  comment             text not null check (length(comment) between 1 and 4000),
  status              text not null default 'pending' check (status in ('pending','approved')),
  visible_to_expert   boolean not null default false,
  featured_on_landing boolean not null default false,
  approved_at         timestamptz,
  approved_by         text,
  created_at          timestamptz not null default now()
);
-- one review per completed session per client (retry / double-click safe)
create unique index if not exists uq_reviews_session_client on public.reviews (session_id, lower(client_email));
create index if not exists idx_reviews_expert_visible on public.reviews (expert_id, created_at desc) where visible_to_expert;
create index if not exists idx_reviews_pending on public.reviews (created_at desc) where status = 'pending';
create index if not exists idx_reviews_created on public.reviews (created_at desc, id desc);
create index if not exists idx_reviews_landing on public.reviews (created_at desc) where featured_on_landing;

-- ---------- pricing_audit_logs (PDF 7.5 / 9.11 / 25.4) --------------------------------
create table if not exists public.pricing_audit_logs (
  id          uuid primary key default gen_random_uuid(),
  change_type text not null check (change_type in ('project_price','platform_fee','markup')),
  expert_id   text,
  actor_email text,
  actor_role  text,
  old_value   jsonb,
  new_value   jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists idx_pricing_audit_created on public.pricing_audit_logs (created_at desc, id desc);
create index if not exists idx_pricing_audit_expert on public.pricing_audit_logs (expert_id, created_at desc) where expert_id is not null;

-- ---------- password reset tokens (PDF 4.5) --------------------------------------------
create table if not exists public.password_reset_tokens (
  token_hash text primary key,           -- sha256 of the token; the raw token is never stored
  email      text not null,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_reset_email on public.password_reset_tokens (lower(email), created_at desc);

-- ---------- updated_at triggers on existing tables ----------------------------------
drop trigger if exists trg_users_updated on public.users;
create trigger trg_users_updated before update on public.users for each row execute function public.set_updated_at();
drop trigger if exists trg_experts_updated on public.experts;
create trigger trg_experts_updated before update on public.experts for each row execute function public.set_updated_at();
drop trigger if exists trg_project_reviews_updated on public.project_reviews;
create trigger trg_project_reviews_updated before update on public.project_reviews for each row execute function public.set_updated_at();

-- ---------- safety net for runaway queries -------------------------------------------
-- (PostgREST roles; Supabase default for anon/authenticated is 3s/8s — this only pins it)
do $$ begin
  execute 'alter role authenticator set statement_timeout = ''8s''';
exception when undefined_object then raise notice 'role authenticator not found (local database) - skipped';
end $$;
