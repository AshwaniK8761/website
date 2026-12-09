-- Rollback for 20261208_12_blog_seed_bylines.sql: puts the seeded bylines, stock photo and quotes
-- back exactly as they were (from the backup table), then drops the backup.
update public.blogs b set author_name = k.author_name, meta = k.meta
  from public.blogs_byline_backup_20261208 k where k.id = b.id;
drop table if exists public.blogs_byline_backup_20261208;
notify pgrst, 'reload schema';
