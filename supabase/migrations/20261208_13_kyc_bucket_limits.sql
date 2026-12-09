begin;

create table if not exists public.kyc_bucket_config_before_13 (
  id text primary key,
  file_size_limit bigint,
  allowed_mime_types text[]
);
alter table public.kyc_bucket_config_before_13 enable row level security;
revoke all on public.kyc_bucket_config_before_13 from public, anon, authenticated;

do $$
begin
  if not exists (select from storage.buckets where id = 'expert-documents' and not public) then
    raise exception 'Expected a private expert-documents storage bucket';
  end if;
end $$;

insert into public.kyc_bucket_config_before_13
select id, file_size_limit, allowed_mime_types from storage.buckets where id = 'expert-documents'
on conflict (id) do nothing;

update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['application/pdf']
where id = 'expert-documents';

commit;
