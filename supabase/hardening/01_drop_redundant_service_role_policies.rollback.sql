-- UNDO for hardening/01: recreates the 7 service-role policies (wrapped form, same meaning).
begin;
create policy "Service role full access"                 on public.users               for all using ((select auth.role()) = 'service_role');
create policy "Service role full access experts"         on public.experts             for all using ((select auth.role()) = 'service_role');
create policy "Service role full access availability"    on public.expert_availability for all using ((select auth.role()) = 'service_role');
create policy "Service role full access project_reviews" on public.project_reviews     for all using ((select auth.role()) = 'service_role');
create policy "Service role full access notifications"   on public.notifications       for all using ((select auth.role()) = 'service_role');
create policy "Service role full access wallet"          on public.wallet_transactions for all using ((select auth.role()) = 'service_role');
create policy "bookings_service_role"                    on public.bookings            for all using ((select auth.role()) = 'service_role');
commit;
