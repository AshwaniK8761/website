-- Part C-3 (9 Dec 2026): expert withdrawals become REQUESTS that an admin pays out by hand.
-- Before: "Bank payout (simulated)" debited the wallet and told the expert the money had been sent.
-- Now: the request holds the amount (ledger DEBIT), an admin marks it paid (with the bank reference)
-- or rejects it (the amount is credited back). Server-only table: RLS on, no anon/authenticated access.
-- Safe to run twice. Rollback: 20261209_16_withdrawal_requests.rollback.sql
begin;

create table if not exists public.withdrawal_requests (
  id                text primary key check (id ~ '^wd-[A-Za-z0-9-]{6,80}$'),
  expert_email      text not null,
  expert_id         text,
  amount            numeric(12,2) not null check (amount > 0 and amount <= 1000000),
  status            text not null default 'requested' check (status in ('requested', 'paid', 'rejected')),
  debit_tx_id       text,
  refund_tx_id      text,
  payout_reference  text check (payout_reference is null or length(payout_reference) <= 120),
  admin_note        text check (admin_note is null or length(admin_note) <= 500),
  decided_by        text,
  created_at        timestamptz not null default now(),
  decided_at        timestamptz
);
create index if not exists idx_withdrawal_requests_expert on public.withdrawal_requests (expert_email, created_at desc);
create index if not exists idx_withdrawal_requests_open on public.withdrawal_requests (created_at) where status = 'requested';

alter table public.withdrawal_requests enable row level security;
revoke all on public.withdrawal_requests from anon, authenticated;

commit;
