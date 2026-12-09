-- Rollback for 20261209_16_withdrawal_requests.sql
-- WARNING: open requests (status 'requested') hold money taken from the expert's wallet. Pay or reject
-- them in the admin desk before rolling back; this script refuses while any are open.
begin;
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'withdrawal_requests')
     and exists (select 1 from public.withdrawal_requests where status = 'requested') then
    raise exception 'withdrawal_requests has open requests: pay or reject them first';
  end if;
end $$;
drop table if exists public.withdrawal_requests;
commit;
