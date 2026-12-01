-- Undo workflow-fixes/01_users_last_login.sql (drops only the column that file added).
alter table public.users drop column if exists last_login;
