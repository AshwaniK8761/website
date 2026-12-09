-- B2-8 (UPL-001), 9 Dec 2026: remember every KYC upload the server prepared, so uploads that were
-- never confirmed (closed tab, failed network, lost a replacement race) can be deleted later.
-- /api/expert-documents/prepare inserts a row; a confirmed upload deletes it; the daily cleanup
-- (/api/cron/cleanup-uploads) removes the storage object of any row older than 24 hours that is not
-- the expert's current document, then deletes the row. Server-only: RLS on, no anon/authenticated.
-- Safe to run twice. Rollback: 20261209_17_upload_intents.rollback.sql
begin;

create table if not exists public.upload_intents (
  path        text primary key check (length(path) between 5 and 300),
  expert_id   text not null,
  doc_type    text not null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_upload_intents_created on public.upload_intents (created_at);

alter table public.upload_intents enable row level security;
revoke all on public.upload_intents from anon, authenticated;

commit;
