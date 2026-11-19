-- =============================================================================
-- hardening/00_precheck_readonly.sql: READ-ONLY snapshot before F1 / F7 / F8 / F13
-- -----------------------------------------------------------------------------
-- Paste into Supabase → SQL Editor → Run. It changes nothing. It returns ONE JSON value.
-- Copy that value (click the result cell → copy) and paste it back to Claude. It contains
-- table/policy/index/function names and statistics only, no row data and no secrets.
-- Covers measure.sql §5-§10, §13-§14 + table grants for anon/authenticated + pg_stat_statements.
-- =============================================================================
select jsonb_pretty(jsonb_build_object(
  'taken_at', now(),
  'server_version', current_setting('server_version'),
  'rls_disabled_tables', (select coalesce(jsonb_agg(c.relname), '[]') from pg_class c join pg_namespace n on n.oid = c.relnamespace
                          where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  'policies', (select coalesce(jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname, 'cmd', cmd, 'roles', roles,
                       'permissive', permissive, 'using', qual, 'check', with_check) order by tablename, policyname), '[]')
               from pg_policies where schemaname = 'public'),
  'grants_anon_authenticated', (select coalesce(jsonb_agg(jsonb_build_object('role', grantee, 'table', table_name, 'privs', privs) order by grantee, table_name), '[]')
               from (select grantee, table_name, string_agg(privilege_type, ',' order by privilege_type) as privs
                     from information_schema.role_table_grants
                     where table_schema = 'public' and grantee in ('anon', 'authenticated') group by 1, 2) g),
  'column_grants_anon', (select coalesce(jsonb_agg(jsonb_build_object('table', table_name, 'column', column_name, 'priv', privilege_type)), '[]')
               from information_schema.column_privileges where table_schema = 'public' and grantee = 'anon'
                 and table_name in ('experts', 'bookings', 'users')
                 and not exists (select 1 from information_schema.role_table_grants t where t.table_schema = 'public'
                                 and t.grantee = 'anon' and t.table_name = column_privileges.table_name and t.privilege_type = column_privileges.privilege_type)),
  'indexes', (select coalesce(jsonb_agg(jsonb_build_object('table', s.relname, 'index', s.indexrelname, 'scans', s.idx_scan,
                       'bytes', pg_relation_size(s.indexrelid), 'def', pg_get_indexdef(s.indexrelid)) order by s.relname, s.indexrelname), '[]')
              from pg_stat_user_indexes s where s.schemaname = 'public'),
  'fk_without_index', (select coalesce(jsonb_agg(jsonb_build_object('table', c.conrelid::regclass::text, 'column', a.attname)), '[]')
              from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
              where c.contype = 'f' and c.connamespace = 'public'::regnamespace
                and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])),
  'triggers', (select coalesce(jsonb_agg(jsonb_build_object('table', event_object_table, 'trigger', trigger_name, 'timing', action_timing, 'event', event_manipulation)
                       order by event_object_table, trigger_name), '[]')
               from information_schema.triggers where trigger_schema = 'public'),
  'functions', (select coalesce(jsonb_agg(p.proname order by p.proname), '[]') from pg_proc p where p.pronamespace = 'public'::regnamespace),
  'tables', (select coalesce(jsonb_agg(jsonb_build_object('table', relname, 'live', n_live_tup, 'dead', n_dead_tup, 'seq_scan', seq_scan,
                    'idx_scan', idx_scan, 'total_bytes', pg_total_relation_size(relid), 'last_autovacuum', last_autovacuum) order by relname), '[]')
             from pg_stat_user_tables where schemaname = 'public'),
  'realtime_tables', (select coalesce(jsonb_agg(tablename order by tablename), '[]') from pg_publication_tables where pubname = 'supabase_realtime'),
  'cache_hit', jsonb_build_object(
      'table', (select round(sum(heap_blks_hit)::numeric / nullif(sum(heap_blks_hit) + sum(heap_blks_read), 0), 4) from pg_statio_user_tables),
      'index', (select round(sum(idx_blks_hit)::numeric / nullif(sum(idx_blks_hit) + sum(idx_blks_read), 0), 4) from pg_statio_user_indexes)),
  'connections', (select coalesce(jsonb_agg(jsonb_build_object('user', usename, 'state', state, 'n', n)), '[]')
                  from (select usename, state, count(*) n from pg_stat_activity group by 1, 2) a),
  'settings', (select jsonb_object_agg(name, setting || coalesce(unit, '')) from pg_settings
               where name in ('shared_buffers', 'work_mem', 'max_connections', 'effective_cache_size', 'statement_timeout')),
  'extensions', (select jsonb_agg(extname order by extname) from pg_extension),
  'top_queries_by_total_ms', (select coalesce(jsonb_agg(q), '[]') from (
      select round(total_exec_time::numeric, 1) as total_ms, calls, round(mean_exec_time::numeric, 2) as mean_ms,
             left(regexp_replace(query, '\s+', ' ', 'g'), 140) as query
      from pg_stat_statements where query not ilike '%pg_stat_statements%' order by total_exec_time desc limit 10) q)
)) as snapshot;
