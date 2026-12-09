-- =============================================================================
-- 20261208_12_blog_seed_bylines.sql   (QA BLOG-002, 8 Dec 2026) — CONTENT fix, no schema change
-- Idempotent. Rollback: 20261208_12_blog_seed_bylines.rollback.sql (restores from the backup table)
--
-- The 11 articles seeded with the site were credited to people who do not exist ("Krishnan Iyer",
-- "Dr. Sunita Rao", "Anjali Menon", …) or to bodies that do not exist ("Mentora Startup Advisory
-- Board"), all shown with the same stock photo of a stranger, and they "quoted" those people.
-- This credits them to "Mentora Editorial Team", removes the stock photo, and turns the invented
-- quotes into plain callouts (same text, no false attribution).
-- Only the 11 seed slugs are touched, and only while they still carry a seeded byline, so an article
-- the owner has since edited or re-attributed to a real author is left alone.
-- =============================================================================
create table if not exists public.blogs_byline_backup_20261208 (
  id         uuid primary key,
  slug       text,
  author_name text,
  meta       jsonb,
  backed_up_at timestamptz not null default now()
);
alter table public.blogs_byline_backup_20261208 enable row level security;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.blogs_byline_backup_20261208 from %I', r); end if;
  end loop;
end $$;

do $$
declare
  seed_slugs text[] := array[
    'the-knowledge-you-build-over-a-career-is-more-valuable-than-you-think',
    'what-decades-of-experience-can-teach-the-next-generation',
    'the-career-lessons-you-only-learn-through-experience',
    'why-mentorship-matters-more-than-ever-in-a-changing-workplace',
    'from-professional-experience-to-a-second-career',
    'how-experienced-professionals-can-guide-startups',
    'ai-is-changing-work-experience-still-matters',
    'the-difference-between-information-and-real-world-knowledge',
    'what-young-professionals-can-learn-from-senior-leaders',
    'turning-professional-experience-into-practical-consulting',
    'why-knowledge-transfer-is-a-two-way-street'];
  seeded_names text[] := array['Mentora Editorial Team', 'Krishnan Iyer', 'Ravi Subramaniam', 'Anjali Menon', 'Sunita Rao',
    'Dr. Sunita Rao', 'Mentora Startup Advisory Board', 'Vikramaditya Sen', 'Rajesh Kulkarni'];
  invented_quotees text[] := array['Dr. Sunita Rao, Advisory Board Member at Mentora', 'Krishnan Iyer', 'Anjali Menon',
    'Mentora Startup Advisory Council', 'Dr. Sunita Rao', 'Mentora Intergenerational Research Group'];
begin
  with newly_backed_up as (
  insert into public.blogs_byline_backup_20261208 (id, slug, author_name, meta)
  select b.id, b.slug, b.author_name, b.meta from public.blogs b
   where b.slug = any(seed_slugs)
     and coalesce(b.author_name, '') = any(seeded_names || array[''])
  on conflict (id) do nothing
  returning id
  )

  update public.blogs b set
    author_name = 'Mentora Editorial Team',
    meta = case when b.meta is null then null else
      jsonb_set((b.meta - 'authorAvatar') || jsonb_build_object('authorRole', 'Mentora editorial', 'authorName', 'Mentora Editorial Team'),
        '{sections}',
        coalesce((select jsonb_agg(case when s->>'type' = 'quote' and coalesce(s->>'quotee', s->>'author', '') = any(invented_quotees)
                                         then (s - 'quotee' - 'author') || '{"type":"callout"}'::jsonb else s end order by o)
                    from jsonb_array_elements(case when jsonb_typeof(b.meta->'sections') = 'array' then b.meta->'sections' else '[]'::jsonb end) with ordinality t(s, o)),
                 '[]'::jsonb))
      end
   where b.id in (select id from newly_backed_up);
end $$;

notify pgrst, 'reload schema';
