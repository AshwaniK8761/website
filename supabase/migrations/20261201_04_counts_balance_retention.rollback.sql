-- Rollback for 20261201_04_counts_balance_retention.sql
-- Restores the migration-02 wallet_balance() (sums the ledger). Archived slots are NOT moved back
-- automatically; to restore them:
--   insert into public.expert_availability select <columns of expert_availability> from public.expert_availability_archive where archive_reason = 'duplicate_slot';
-- The archive table is kept (it may hold the only copy of archived rows). Drop it by hand when sure.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'mentora-retention';
  end if;
end $$;
drop trigger if exists trg_wallet_balance on public.wallet_transactions;
create or replace function public.wallet_balance(p_email text, p_user_id text default null)
returns numeric language sql stable as $$
  select coalesce(sum(case when t.type = 'CREDIT' then t.amount else -t.amount end), 0)
    from public.wallet_transactions t
   where t.status = 'SUCCESS'
     and ((p_email is not null and p_email <> '' and lower(t.user_email) = lower(p_email))
       or (p_user_id is not null and p_user_id <> '' and t.user_id = p_user_id));
$$;
drop function if exists public._wallet_balance_trigger();
drop table if exists public.wallet_balances;
drop function if exists public._wallet_signed(text, numeric);
drop function if exists public.run_retention();
drop function if exists public.purge_read_notifications(int, int);
drop function if exists public.purge_password_reset_tokens(int);
drop function if exists public.archive_old_availability(int, int);
drop function if exists public.domain_expert_counts();
drop function if exists public.admin_kpis();
drop index if exists public.idx_experts_domain_field;
notify pgrst, 'reload schema';
