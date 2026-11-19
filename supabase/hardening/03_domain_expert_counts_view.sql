-- =============================================================================
-- hardening/03_domain_expert_counts_view.sql   (Roadmap fix F15, part 1)
-- -----------------------------------------------------------------------------
-- WHAT: one small view with the number of experts per domain, so the app stops downloading
--       every expert row just to count them (DomainsContext.tsx:51-58, domainHandler.js:82/284).
--       An expert counts for a domain by domain_id, or (legacy rows without domain_id) by a
--       case-insensitive match of experts.field to domains.name: the same rule the JS uses.
-- SECURITY: security_invoker = on → the view runs with the CALLER's permissions, so it never
--       shows more than the caller could read from experts/domains directly. The API reads it
--       with the service role.
-- SAFE: additive (creates a view). UNDO: 03_domain_expert_counts_view.rollback.sql
-- =============================================================================

create or replace view public.domain_expert_counts
with (security_invoker = on) as
select d.id   as domain_id,
       d.name as domain_name,
       count(e.id)::int as expert_count
from public.domains d
left join public.experts e
  on e.domain_id = d.id
  or (e.domain_id is null and lower(trim(e.field)) = lower(trim(d.name)))
group by d.id, d.name;

grant select on public.domain_expert_counts to service_role, authenticated, anon;

notify pgrst, 'reload schema';

-- CHECK (read-only): select * from public.domain_expert_counts order by expert_count desc;
