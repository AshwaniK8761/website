-- =============================================================================
-- hardening/02_index_bookings_availability_id.sql   (Roadmap fix F8)
-- -----------------------------------------------------------------------------
-- WHAT: index on the foreign key bookings.availability_id → expert_availability.id.
-- WHY:  deleting or updating an availability slot makes Postgres look up bookings that
--       reference it (ON DELETE CASCADE). Without an index that is a full scan of bookings.
--       Today bookings has 1 row, so the gain is tiny; it keeps the FK fast as bookings grow.
-- SAFE: additive. CONCURRENTLY = no table lock. Must run ON ITS OWN (not inside a
--       transaction / not together with other statements in the SQL Editor).
-- UNDO: hardening/02_index_bookings_availability_id.rollback.sql
-- =============================================================================

create index concurrently if not exists idx_bookings_availability_id
  on public.bookings (availability_id);

-- CHECK (read-only):
--   select indexname, indexdef from pg_indexes where tablename = 'bookings' and indexname = 'idx_bookings_availability_id';
