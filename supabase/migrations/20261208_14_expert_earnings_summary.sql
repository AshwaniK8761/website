create or replace function public.expert_earnings_summary(p_email text, p_ids text[])
returns jsonb language sql stable security invoker set search_path = public as $$
  with calendar as (
    select (now() at time zone 'Asia/Kolkata')::date as today
  ), credits as (
    select amount, (created_at at time zone 'Asia/Kolkata')::date as day
    from public.wallet_transactions, calendar
    where (lower(user_email) = lower(p_email) or user_id = any(p_ids))
      and lower(user_role) = 'expert' and upper(type) = 'CREDIT' and upper(coalesce(status,'SUCCESS')) = 'SUCCESS'
      and (related_booking_id is not null or related_project_review_id is not null)
      and created_at >= (least(date_trunc('month',today)::date,today - 27)::timestamp at time zone 'Asia/Kolkata')
      and created_at <= now()
  )
  select jsonb_build_object(
    'month', coalesce((select sum(amount) from credits where day >= date_trunc('month',today)::date),0),
    'weeks', (select jsonb_agg(jsonb_build_object('week','W' || (i+1),'amount',
      coalesce((select sum(amount) from credits where day between today - 27 + i*7 and today - 21 + i*7),0)) order by i)
      from generate_series(0,3) i)
  ) from calendar
$$;
revoke all on function public.expert_earnings_summary(text,text[]) from public, anon, authenticated;
grant execute on function public.expert_earnings_summary(text,text[]) to service_role;
notify pgrst, 'reload schema';
