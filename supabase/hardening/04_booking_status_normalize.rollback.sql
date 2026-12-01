-- UNDO for hardening/04: drop the constraint and put every changed status back from the backup.
begin;
alter table public.bookings drop constraint if exists bookings_status_known;
update public.bookings b set status = k.status
from public._backup_bookings_status_20261119 k
where k.id = b.id;
commit;
-- When everything is confirmed fine, the backup table can be removed (needs a yes):
--   drop table public._backup_bookings_status_20261119;
