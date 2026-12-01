-- =============================================================================
-- 20261202_07_domain_counts_counter.sql   (Part 5: domain counts without scanning experts)
-- Requires 20261201_04. Idempotent. Rollback: 20261202_07_domain_counts_counter.rollback.sql
--
-- domain_expert_counts() used to group the whole experts table on every call (linear in experts).
-- Now a trigger keeps one small row per (domain_id, lower(trim(field))) pair with its expert count,
-- updated in the same transaction as the experts change. The function reads only that small table
-- (one row per distinct pair, about a dozen), so its cost no longer grows with the number of
-- experts. Domains can be renamed freely: names are matched when the function runs.
-- =============================================================================
create table if not exists public.expert_domain_tally (
  did text not null default '',             -- experts.domain_id as text ('' when null)
  f   text not null default '',             -- lower(trim(experts.field)) ('' when null)
  c   int  not null default 0,
  primary key (did, f)
);
alter table public.expert_domain_tally enable row level security;   -- server (service role) only

create or replace function public._expert_domain_tally_trigger()
returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.expert_domain_tally set c = c - 1
     where did = coalesce(old.domain_id::text, '') and f = coalesce(lower(trim(old.field)), '');
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into public.expert_domain_tally as t (did, f, c) values (coalesce(new.domain_id::text, ''), coalesce(lower(trim(new.field)), ''), 1)
    on conflict (did, f) do update set c = t.c + 1;
  end if;
  return null;
end $$;

do $$ begin
  lock table public.experts in share row exclusive mode;   -- no expert change between trigger and backfill
  drop trigger if exists trg_expert_domain_tally on public.experts;
  create trigger trg_expert_domain_tally after insert or delete or update of domain_id, field on public.experts
    for each row execute function public._expert_domain_tally_trigger();
  delete from public.expert_domain_tally;
  insert into public.expert_domain_tally (did, f, c)
  select coalesce(domain_id::text, ''), coalesce(lower(trim(field)), ''), count(*)::int from public.experts group by 1, 2;
end $$;

-- Same result as the 20261201_04 version (an expert counts once per domain: by domain_id, plus
-- field-name matches tagged to another or no domain).
create or replace function public.domain_expert_counts()
returns table (domain_id text, expert_count int) language sql stable as $$
  select d.id::text,
         (coalesce((select sum(t.c) from public.expert_domain_tally t where t.did = d.id::text), 0)
        + coalesce((select sum(t.c) from public.expert_domain_tally t
                     where t.f = lower(trim(d.name)) and t.did is distinct from d.id::text), 0))::int
    from public.domains d;
$$;

do $$
declare r text; f text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.expert_domain_tally from %I', r); end if;
  end loop;
  foreach f in array array['public.domain_expert_counts()', 'public._expert_domain_tally_trigger()'] loop
    execute format('revoke execute on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke execute on function %s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
