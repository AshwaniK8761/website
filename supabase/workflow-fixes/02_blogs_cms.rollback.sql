-- Undo workflow-fixes/02_blogs_cms.sql (drops only what it added; the 11 original rows stay).
begin;
drop policy if exists "Public can read published blogs" on public.blogs;
drop policy if exists "Public can read blog categories" on public.blog_categories;
drop table if exists public.blog_categories;
alter table public.blogs drop column if exists meta;
alter table public.blogs drop column if exists published_at;
alter table public.blogs drop column if exists display_order;
alter table public.blogs drop column if exists type;
alter table public.blogs drop column if exists featured;
alter table public.blogs drop column if exists status;
commit;
