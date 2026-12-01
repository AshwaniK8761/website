-- =============================================================================
-- hardening/00b_top_queries_readonly.sql: READ-ONLY, optional
-- Top 15 queries by total time from pg_stat_statements (Supabase installs it in the
-- `extensions` schema). Returns ONE JSON value; copy it back to Claude.
-- If it says the relation does not exist: Dashboard → Database → Extensions → enable
-- pg_stat_statements, then run again.
-- =============================================================================
select jsonb_pretty(coalesce(jsonb_agg(q), '[]')) as top_queries
from (
  select round(total_exec_time::numeric, 1) as total_ms,
         calls,
         round(mean_exec_time::numeric, 2) as mean_ms,
         round(max_exec_time::numeric, 2) as max_ms,
         rows,
         left(regexp_replace(query, '\s+', ' ', 'g'), 160) as query
  from extensions.pg_stat_statements
  where query not ilike '%pg_stat_statements%'
  order by total_exec_time desc
  limit 15
) q;
