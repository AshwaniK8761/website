-- Rollback for 20261202_07_domain_counts_counter.sql: back to the grouped scan of 20261201_04.
drop trigger if exists trg_expert_domain_tally on public.experts;
create or replace function public.domain_expert_counts()
returns table (domain_id text, expert_count int) language sql stable as $$
  with byid as (select e.domain_id::text as did, count(*)::int as c from public.experts e where e.domain_id is not null group by 1),
       byfield as (select lower(trim(e.field)) as f, e.domain_id::text as did, count(*)::int as c from public.experts e where e.field is not null group by 1, 2)
  select d.id::text,
         (coalesce((select b.c from byid b where b.did = d.id::text), 0)
        + coalesce((select sum(f.c) from byfield f where f.f = lower(trim(d.name)) and f.did is distinct from d.id::text), 0))::int
    from public.domains d;
$$;
drop function if exists public._expert_domain_tally_trigger();
drop table if exists public.expert_domain_tally;
notify pgrst, 'reload schema';
