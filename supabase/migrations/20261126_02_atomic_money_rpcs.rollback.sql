-- Rollback for 20261126_02 (functions only; no data is touched).
-- After rollback the server falls back to its non-atomic insert path (see server/egressHelpers.js).
drop function if exists public.cancel_availability(text, text);
drop function if exists public.credit_session_payout(text, boolean);
drop function if exists public.book_slot_and_pay(jsonb);
drop function if exists public.book_availability(text, text, text, text);
drop function if exists public.wallet_apply_transaction(jsonb);
drop function if exists public._wallet_default_key(jsonb);
drop function if exists public.wallet_balance(text, text);
drop function if exists public.wallet_history(text, text, int, timestamptz);
drop function if exists public.wallet_history(text, text, int, timestamptz, text);
drop function if exists public.close_booking(text, text, text);
