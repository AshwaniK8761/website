-- =============================================================================
-- hardening/04_booking_status_normalize.sql   (Roadmap fix F15, part 2), REWRITES DATA
-- -----------------------------------------------------------------------------
-- WHAT: store bookings.status only as one of the 6 values the app defines
--       (src/constants/bookingStatuses.ts): pending, accepted, live, rejected, completed,
--       cancelled. Mapping = normalizeBookingStatus() in that file. Then a CHECK constraint
--       keeps it that way, and the code can use exact .in('status', [...]) filters instead of
--       ilike '%pending%' (which cannot use an index and depends on spelling).
-- REQUIRES APPROVAL: yes (rewrites existing rows).
-- BEFORE (read-only):  select status, count(*) from public.bookings group by 1 order by 2 desc;
-- BACKUP: the statement below copies the affected rows' old status into a backup table first.
-- UNDO: 04_booking_status_normalize.rollback.sql
-- =============================================================================
begin;

create table if not exists public._backup_bookings_status_20261119 as
select id, status from public.bookings
where status is null
   or status is distinct from lower(trim(status))
   or lower(trim(status)) not in ('pending', 'accepted', 'live', 'rejected', 'completed', 'cancelled');
-- Tables in "public" get API grants by default: keep this backup private.
alter table public._backup_bookings_status_20261119 enable row level security;
revoke all on public._backup_bookings_status_20261119 from anon, authenticated;

update public.bookings set status = case
    when status is null                                          then 'pending'
    when lower(status) like '%pending%' or lower(trim(status)) = 'awaiting' then 'pending'
    when lower(status) like '%live%'                             then 'live'
    when lower(status) like '%complete%'                         then 'completed'
    when lower(status) like '%reject%' or lower(status) like '%decline%' then 'rejected'
    when lower(status) like '%accept%' or lower(status) like '%confirm%' then 'accepted'
    when lower(status) like '%cancel%'                           then 'cancelled'
    else 'pending'
  end
where status is null
   or status is distinct from lower(trim(status))
   or lower(trim(status)) not in ('pending', 'accepted', 'live', 'rejected', 'completed', 'cancelled');

alter table public.bookings
  add constraint bookings_status_known
  check (status is not null and status in ('pending', 'accepted', 'live', 'rejected', 'completed', 'cancelled')) not valid;
alter table public.bookings validate constraint bookings_status_known;
alter table public.bookings alter column status set default 'pending';

commit;
-- AFTER (read-only): select status, count(*) from public.bookings group by 1;  -- only the 6 values
