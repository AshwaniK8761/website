-- =============================================================================
-- hardening/00_precheck_readonly.sql: READ-ONLY snapshot before F1 / F7 / F8 / F13 (v3)
-- -----------------------------------------------------------------------------
-- Paste the WHOLE file into Supabase → SQL Editor → Run. It reads catalog views only.
-- It creates one TEMPORARY helper (pg_temp, gone when the session ends); no table,
-- policy or data is changed. Each section runs on its own: if one fails, its value is
-- {"error": "<message>"} and all other sections are still returned.
-- Copy the single `snapshot` value back to Claude. It contains names and statistics
-- only, no row data, no secrets.
-- =============================================================================

create or replace function pg_temp.mentora_section(q text)
returns jsonb
language plpgsql
as $$
declare
  result jsonb;
begin
  execute q into result;
  return coalesce(result, 'null'::jsonb);
exception when others then
  return jsonb_build_object('error', sqlerrm, 'sqlstate', sqlstate);
end
$$;

select jsonb_pretty(jsonb_build_object(
  'taken_at', now(),
  'server_version', current_setting('server_version'),
  'rls_disabled_tables', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(c.relname), '[]'::jsonb) from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $q$),
  'policies', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname, 'cmd', cmd, 'roles', roles,
             'permissive', permissive, 'using', qual, 'check', with_check) order by tablename, policyname), '[]'::jsonb)
      from pg_policies where schemaname = 'public' $q$),
  'grants_anon_authenticated', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('role', grantee, 'table', table_name, 'privs', privs) order by grantee, table_name), '[]'::jsonb)
      from (select grantee::text, table_name::text, string_agg(privilege_type::text, ',' order by privilege_type::text) as privs
            from information_schema.role_table_grants
            where table_schema = 'public' and grantee in ('anon', 'authenticated') group by 1, 2) g $q$),
  'indexes', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('table', s.relname, 'index', s.indexrelname, 'scans', s.idx_scan,
             'bytes', pg_relation_size(s.indexrelid), 'def', pg_get_indexdef(s.indexrelid)) order by s.relname, s.indexrelname), '[]'::jsonb)
      from pg_stat_user_indexes s where s.schemaname = 'public' $q$),
  'fk_without_index', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('table', c.conrelid::regclass::text, 'column', a.attname)), '[]'::jsonb)
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]) $q$),
  'triggers', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('table', c.relname, 'trigger', t.tgname, 'function', t.tgfoid::regproc::text) order by c.relname, t.tgname), '[]'::jsonb)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and not t.tgisinternal $q$),
  'functions', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(p.proname::text order by p.proname), '[]'::jsonb) from pg_proc p where p.pronamespace = 'public'::regnamespace $q$),
  'tables', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('table', relname, 'live', n_live_tup, 'dead', n_dead_tup, 'seq_scan', seq_scan,
             'idx_scan', idx_scan, 'total_bytes', pg_total_relation_size(relid), 'last_autovacuum', last_autovacuum) order by relname), '[]'::jsonb)
      from pg_stat_user_tables where schemaname = 'public' $q$),
  'realtime_tables', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(tablename::text order by tablename), '[]'::jsonb) from pg_publication_tables where pubname = 'supabase_realtime' $q$),
  'cache_hit', pg_temp.mentora_section($q$
      select jsonb_build_object(
        'table', (select round(sum(heap_blks_hit)::numeric / nullif(sum(heap_blks_hit) + sum(heap_blks_read), 0), 4) from pg_statio_user_tables),
        'index', (select round(sum(idx_blks_hit)::numeric / nullif(sum(idx_blks_hit) + sum(idx_blks_read), 0), 4) from pg_statio_user_indexes)) $q$),
  'connections', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(jsonb_build_object('user', usename, 'state', state, 'n', n)), '[]'::jsonb)
      from (select usename::text, state, count(*) n from pg_stat_activity group by 1, 2) a $q$),
  'settings', pg_temp.mentora_section($q$
      select jsonb_object_agg(name, setting || coalesce(unit, '')) from pg_settings
      where name in ('shared_buffers', 'work_mem', 'max_connections', 'effective_cache_size', 'statement_timeout') $q$),
  'extensions', pg_temp.mentora_section($q$
      select jsonb_agg(jsonb_build_object('name', e.extname, 'schema', n.nspname) order by e.extname)
      from pg_extension e join pg_namespace n on n.oid = e.extnamespace $q$),
  'top_queries', pg_temp.mentora_section($q$
      select coalesce(jsonb_agg(q), '[]'::jsonb) from (
        select round(total_exec_time::numeric, 1) as total_ms, calls, round(mean_exec_time::numeric, 2) as mean_ms,
               left(regexp_replace(query, '\s+', ' ', 'g'), 140) as query
        from extensions.pg_stat_statements where query not ilike '%pg_stat_statements%'
        order by total_exec_time desc limit 10) q $q$)
)) as snapshot;
