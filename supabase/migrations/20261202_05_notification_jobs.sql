-- =============================================================================
-- 20261202_05_notification_jobs.sql   (issue H7)
-- Requires 20261126_01. Idempotent. Rollback: 20261202_05_notification_jobs.rollback.sql
--
-- Notification sending that no longer needs an open browser tab:
--  1. scheduled_notifications: admin "Schedule" sends (were only kept in one admin's browser and
--     never actually sent). run_scheduled_notifications() sends every due row exactly once.
--  2. run_session_reminders(): 24 h / 1 h / 15 min reminders for upcoming bookings, to the client's
--     and expert's real inbox (e-mail). notification_reminders_sent makes each reminder once-only.
--  Rules, templates and settings are read from kv_settings (admin_notification_rules /
--  _templates / _settings, written by the Admin desk); built-in defaults apply when not saved yet.
--  Run both every minute with pg_cron (instructions at the end).
-- =============================================================================

create table if not exists public.scheduled_notifications (
  id           text primary key default ('sched-' || replace(gen_random_uuid()::text, '-', '')),
  title        text not null check (length(title) between 1 and 255),
  message      text not null check (length(message) between 1 and 4000),
  target       text not null default 'all' check (target in ('all', 'landing', 'client', 'expert', 'admin')),
  recipient_id text,                      -- e-mail/id for one person; null = broadcast to `target`
  type         text not null default 'announcement',
  link         text,
  event_name   text not null default 'platform_broadcast',
  channels     jsonb not null default '["in_app"]',
  send_at      timestamptz not null,
  status       text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled')),
  created_by   text,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
create index if not exists idx_sched_notif_due on public.scheduled_notifications (send_at) where status = 'scheduled';
alter table public.scheduled_notifications enable row level security;   -- server (service role) only

create table if not exists public.notification_reminders_sent (
  booking_id text not null,
  kind       text not null,                 -- '24h' | '1h' | '15m'
  sent_at    timestamptz not null default now(),
  primary key (booking_id, kind)
);
alter table public.notification_reminders_sent enable row level security;

create index if not exists idx_bookings_booking_date on public.bookings (booking_date);

-- Sends every due scheduled notification exactly once: the status flip and the insert are one
-- statement, and SKIP LOCKED lets two overlapping runs never pick the same row.
create or replace function public.run_scheduled_notifications()
returns int language plpgsql as $$
declare n int;
begin
  with due as (
    update public.scheduled_notifications s set status = 'sent', sent_at = now()
     where s.id in (select id from public.scheduled_notifications
                     where status = 'scheduled' and send_at <= now()
                     order by send_at limit 500 for update skip locked)
    returning s.*)
  insert into public.notifications (user_id, user_role, target, title, message, type, link, is_read, metadata)
  select case when coalesce(d.recipient_id, '') <> '' then lower(d.recipient_id) when d.target = 'admin' then 'admin' else '*' end,
         case when d.target in ('all', 'landing') then 'all' else d.target end,
         d.target, d.title, d.message, d.type, d.link, false,
         jsonb_build_object('client_id', d.id, 'eventName', d.event_name, 'sender', coalesce(d.created_by, 'scheduler'), 'scheduled', true)
    from due d;
  get diagnostics n = row_count; return n;
end $$;

-- Session start in India time from the booking (scheduled_start, else booking_date + start_time).
create or replace function public._booking_start(p_start timestamptz, p_date text, p_time text)
returns timestamptz language plpgsql immutable as $$
begin
  if p_start is not null then return p_start; end if;
  if coalesce(p_date, '') = '' then return null; end if;
  return (to_timestamp(p_date || ' ' || coalesce(nullif(p_time, ''), '10:00 AM'), 'YYYY-MM-DD HH12:MI AM')::timestamp) at time zone 'Asia/Kolkata';
exception when others then return null;   -- unparseable legacy text: no reminder rather than a failed job
end $$;

create or replace function public._fill_template(p_tpl text, b public.bookings)
returns text language sql immutable as $$
  select replace(replace(replace(replace(replace(replace(p_tpl,
    '{{topic}}', coalesce(b.topic, 'your consultation')),
    '{{meeting_date}}', coalesce(b.booking_date::text, '')),
    '{{meeting_time}}', coalesce(b.start_time, '')),
    '{{meeting_link}}', coalesce(nullif(b.meeting_link, ''), nullif(b.meet_link, ''), 'shared in your portal')),
    '{{expert_name}}', coalesce(b.expert_name, 'your expert')),
    '{{client_name}}', coalesce(b.client_name, 'your client'));
$$;

-- 24 h / 1 h / 15 min reminders for active bookings, each sent once per booking (client + expert).
create or replace function public.run_session_reminders()
returns int language plpgsql as $$
declare
  settings  jsonb := coalesce((select value from public.kv_settings where key = 'admin_notification_settings'), '{}'::jsonb);
  rules     jsonb := coalesce((select value from public.kv_settings where key = 'admin_notification_rules'), '[]'::jsonb);
  templates jsonb := coalesce((select value from public.kv_settings where key = 'admin_notification_templates'), '[]'::jsonb);
  k record; b public.bookings; tpl jsonb; total int := 0; n int;
begin
  if jsonb_typeof(rules) <> 'array' then rules := '[]'; end if;
  if jsonb_typeof(templates) <> 'array' then templates := '[]'; end if;
  if coalesce((settings->>'masterInAppEnabled')::boolean, true) = false then return 0; end if;
  for k in select * from (values
      ('24h', 'remind24h', 'session_reminder_24h', 1400, 1460, 'Upcoming Session in 24 Hours',
       'Your advisory consultation on "{{topic}}" is scheduled for tomorrow ({{meeting_date}}) at {{meeting_time}}. Join Link: {{meeting_link}}.'),
      ('1h', 'remind1h', 'session_reminder_1h', 50, 70, 'Starting in 1 Hour: Consultation on {{topic}}',
       'Your session begins at {{meeting_time}}. Please ensure your microphone and video camera are ready. Link: {{meeting_link}}.'),
      ('15m', 'remind15m', 'session_reminder_15m', 5, 20, '15 Mins to Session: Click to Join Meet',
       'Your advisory session is commencing in 15 minutes. Join now via Google Meet: {{meeting_link}}.')
    ) as v(kind, setting, event, min_lo, min_hi, def_title, def_body)
  loop
    if coalesce((settings->'sessionReminders'->>k.setting)::boolean, true) = false then continue; end if;
    if exists (select 1 from jsonb_array_elements(rules) r where r->>'eventName' = k.event and (r->>'enabled')::boolean = false) then continue; end if;
    select t into tpl from jsonb_array_elements(templates) t where t->>'eventName' = k.event limit 1;
    for b in
      select bk.* from public.bookings bk
       where bk.status in ('pending', 'accepted', 'live')
         and bk.booking_date::text between to_char(now() at time zone 'Asia/Kolkata' - interval '1 day', 'YYYY-MM-DD')
                                 and to_char(now() at time zone 'Asia/Kolkata' + interval '2 days', 'YYYY-MM-DD')
         and public._booking_start(bk.scheduled_start, bk.booking_date::text, bk.start_time)
             between now() + make_interval(mins => k.min_lo + 1) and now() + make_interval(mins => k.min_hi)
    loop
      insert into public.notification_reminders_sent (booking_id, kind) values (b.id, k.kind) on conflict do nothing;
      get diagnostics n = row_count;
      if n = 0 then continue; end if;                       -- already sent by an earlier run
      insert into public.notifications (user_id, user_role, target, title, message, type, link, is_read, metadata)
      select lower(r.who), r.role, r.role,
             public._fill_template(coalesce(tpl->>'titleTemplate', k.def_title), b),
             public._fill_template(coalesce(tpl->>'bodyTemplate', k.def_body), b),
             'session', r.role, false,
             jsonb_build_object('client_id', 'rem-' || b.id || '-' || k.kind || '-' || r.role, 'eventName', k.event, 'sender', 'scheduler', 'bookingId', b.id)
        from (values (b.client_email, 'client'), (b.expert_email, 'expert')) as r(who, role)
       where coalesce(r.who, '') <> '';
      total := total + 1;
    end loop;
  end loop;
  return total;
end $$;

-- grants: server (service_role) only
do $$
declare f text; r text; t text;
  fns text[] := array['public.run_scheduled_notifications()', 'public._booking_start(timestamptz, text, text)',
                      'public._fill_template(text, public.bookings)', 'public.run_session_reminders()'];
begin
  foreach t in array array['public.scheduled_notifications', 'public.notification_reminders_sent'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on %s from %I', t, r); end if;
    end loop;
  end loop;
  foreach f in array fns loop
    execute format('revoke execute on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke execute on function %s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ---------- pg_cron (after enabling the extension: Dashboard -> Database -> Extensions -> pg_cron) ----------
--   select cron.schedule('mentora-scheduled-notifications', '* * * * *', $$select public.run_scheduled_notifications()$$);
--   select cron.schedule('mentora-session-reminders',       '* * * * *', $$select public.run_session_reminders()$$);
-- Check:  select jobname, schedule, active from cron.job;
--         select * from cron.job_run_details order by start_time desc limit 10;
