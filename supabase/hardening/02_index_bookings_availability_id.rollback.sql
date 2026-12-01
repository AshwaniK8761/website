-- UNDO for hardening/02 (run on its own, not inside a transaction).
drop index concurrently if exists public.idx_bookings_availability_id;
