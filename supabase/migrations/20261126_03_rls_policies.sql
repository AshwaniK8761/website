-- =============================================================================
-- 20261126_03_rls_policies.sql — Row Level Security for every public table.
-- Model: deny by default. The server (service-role key) bypasses RLS and does all writes.
-- The browser (anon key, optionally with a Supabase Auth JWT) may only READ:
--   domains, blog_categories, published blogs, verified experts (public columns only),
--   availability slots (no client columns), and its OWN bookings / notifications.
-- KYC files: a signed-in expert may upload / replace / delete objects in their own folder
-- of the private bucket "expert-documents" (<auth uid>/<doc type>/<file>).
--
-- BEFORE RUNNING: save the current policies so they can be restored if needed:
--   select tablename, policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public';
-- This migration DROPS the existing policies on the tables below and replaces them.
-- Rollback: 20261126_03_rls_policies.rollback.sql
-- =============================================================================

do $$
declare r record;
begin
  for r in
    select tablename, policyname from pg_policies
     where schemaname = 'public'
       and tablename in ('users','experts','expert_availability','bookings','project_reviews','notifications',
                         'wallet_transactions','blogs','blog_categories','platform_settings','domains',
                         'kv_settings','expert_documents','reviews','pricing_audit_logs','password_reset_tokens')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.users                 enable row level security;
alter table public.experts               enable row level security;
alter table public.expert_availability   enable row level security;
alter table public.bookings              enable row level security;
alter table public.project_reviews       enable row level security;
alter table public.notifications         enable row level security;
alter table public.wallet_transactions   enable row level security;
alter table public.blogs                 enable row level security;
alter table public.blog_categories       enable row level security;
alter table public.platform_settings     enable row level security;
alter table public.domains               enable row level security;
alter table public.kv_settings           enable row level security;
alter table public.expert_documents      enable row level security;
alter table public.reviews               enable row level security;
alter table public.pricing_audit_logs    enable row level security;
alter table public.password_reset_tokens enable row level security;

-- ---- public reference data -----------------------------------------------------------
create policy rls_domains_read on public.domains for select to anon, authenticated using (true);
create policy rls_blog_categories_read on public.blog_categories for select to anon, authenticated using (true);
create policy rls_blogs_read_published on public.blogs for select to anon, authenticated
  using (status = 'published' or (status is null and is_published = true));

-- ---- experts: verified + not rejected, and only non-sensitive columns ------------------
create policy rls_experts_read_verified on public.experts for select to anon, authenticated
  using (verified = true and coalesce(rejected, false) = false);
revoke select on public.experts from anon, authenticated;
grant select (id, user_id, name, field, domain_id, years_of_experience, base_rate, admin_markup, rate, project_rate,
              rating, total_sessions, verified, initials, title, email, bio, skills, img,
              featured_on_landing, hero_spotlight, hero_position, created_at, updated_at)
  on public.experts to anon, authenticated;
-- (phone, documents and rejected stay server-only)

-- ---- availability: slots are public; who booked them is not ----------------------------
create policy rls_availability_read on public.expert_availability for select to anon, authenticated using (true);
revoke select on public.expert_availability from anon, authenticated;
grant select (id, expert_id, availability_date, start_time, end_time, status, created_at, updated_at)
  on public.expert_availability to anon, authenticated;

-- ---- own rows for signed-in Supabase Auth users ----------------------------------------
create policy rls_bookings_read_own on public.bookings for select to authenticated
  using (lower(client_email) = lower((select auth.jwt() ->> 'email'))
      or lower(expert_email) = lower((select auth.jwt() ->> 'email')));
create policy rls_notifications_read_own on public.notifications for select to authenticated
  using (lower(user_id) = lower((select auth.jwt() ->> 'email')) or user_id = '*');

-- Everything else (users, wallet_transactions, project_reviews, platform_settings, kv_settings,
-- expert_documents, reviews, pricing_audit_logs, password_reset_tokens) has NO policy:
-- anon / authenticated get nothing; only the server (service role) can read or write.
-- No INSERT / UPDATE / DELETE policies exist for anon or authenticated on any table.

-- ---- Storage: KYC bucket stays private; an expert manages only their own folder -------------
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute 'update storage.buckets set public = false where id = ''expert-documents''';
    execute 'drop policy if exists rls_kyc_insert_own on storage.objects';
    execute 'drop policy if exists rls_kyc_update_own on storage.objects';
    execute 'drop policy if exists rls_kyc_delete_own on storage.objects';
    execute 'drop policy if exists rls_kyc_read_own on storage.objects';
    execute $p$create policy rls_kyc_insert_own on storage.objects for insert to authenticated
      with check (bucket_id = 'expert-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy rls_kyc_update_own on storage.objects for update to authenticated
      using (bucket_id = 'expert-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy rls_kyc_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'expert-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy rls_kyc_read_own on storage.objects for select to authenticated
      using (bucket_id = 'expert-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end $$;
