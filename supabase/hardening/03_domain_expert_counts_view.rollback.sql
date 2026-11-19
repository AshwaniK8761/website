-- UNDO for hardening/03
drop view if exists public.domain_expert_counts;
notify pgrst, 'reload schema';
