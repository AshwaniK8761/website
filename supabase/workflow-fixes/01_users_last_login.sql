-- =============================================================================
-- workflow-fixes/01_users_last_login.sql   (Workflow audit vs. "Mentora - Complete System
-- Workflow (Supabase Edition)" PDF, section 4.3 step 4 / E2: "lastLogin saved")
-- -----------------------------------------------------------------------------
-- WHAT: adds users.last_login. server/authHandler.js now writes it (fire-and-forget) after
--       every successful sign-in.
-- WHY:  the live users table has no column for it, so the PDF step could not be stored.
--       Until this runs, the login still works: the update simply fails and is ignored.
-- SAFE: additive, nullable column, no data rewrite, no lock worth noticing on 237 rows.
-- UNDO: workflow-fixes/01_users_last_login.rollback.sql
-- =============================================================================

alter table public.users add column if not exists last_login timestamptz;

-- CHECK (read-only):
--   select column_name, data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'users' and column_name = 'last_login';
