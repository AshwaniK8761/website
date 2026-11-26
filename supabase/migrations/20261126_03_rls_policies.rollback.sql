-- Rollback for 20261126_03: removes the policies and column grants it created and restores
-- full-table SELECT grants. RLS stays ENABLED (turning it off would expose every table to the
-- anon key). To restore your previous policies exactly, re-create them from the snapshot you
-- saved before running 03 (select ... from pg_policies).
drop policy if exists rls_domains_read on public.domains;
drop policy if exists rls_blog_categories_read on public.blog_categories;
drop policy if exists rls_blogs_read_published on public.blogs;
drop policy if exists rls_experts_read_verified on public.experts;
drop policy if exists rls_availability_read on public.expert_availability;
drop policy if exists rls_bookings_read_own on public.bookings;
drop policy if exists rls_notifications_read_own on public.notifications;
grant select on public.experts to anon, authenticated;
grant select on public.expert_availability to anon, authenticated;
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute 'drop policy if exists rls_kyc_insert_own on storage.objects';
    execute 'drop policy if exists rls_kyc_update_own on storage.objects';
    execute 'drop policy if exists rls_kyc_delete_own on storage.objects';
    execute 'drop policy if exists rls_kyc_read_own on storage.objects';
  end if;
end $$;
