-- =============================================================================
-- hardening/01_drop_redundant_service_role_policies.sql   (Roadmap fix F7)
-- -----------------------------------------------------------------------------
-- WHAT: removes 7 policies of the form  FOR ALL USING (auth.role() = 'service_role').
-- WHY:  the service_role key BYPASSES Row Level Security completely, so these policies
--       never grant the server anything. They are still evaluated (per row) for every
--       anon/authenticated request and show up as "multiple permissive policies" in the
--       Supabase Performance Advisor.
-- RISK: none for the server (service_role ignores RLS). Browser (anon) access is not
--       affected because these policies only ever matched service_role.
-- REQUIRES APPROVAL: yes (it drops objects).
-- UNDO: hardening/01_drop_redundant_service_role_policies.rollback.sql
--
-- BEFORE running, list what exists (read-only):
--   select tablename, policyname, cmd, qual from pg_policies
--   where schemaname = 'public' and qual ilike '%service_role%' order by 1, 2;
-- =============================================================================

begin;

drop policy if exists "Service role full access"                 on public.users;
drop policy if exists "Service role full access experts"         on public.experts;
drop policy if exists "Service role full access availability"    on public.expert_availability;
drop policy if exists "Service role full access project_reviews" on public.project_reviews;
drop policy if exists "Service role full access notifications"   on public.notifications;
drop policy if exists "Service role full access wallet"          on public.wallet_transactions;
drop policy if exists "bookings_service_role"                    on public.bookings;

commit;

-- AFTER (read-only check, expect 0 rows):
--   select tablename, policyname from pg_policies
--   where schemaname = 'public' and qual ilike '%service_role%';
