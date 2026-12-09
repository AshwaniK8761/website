-- Rollback for 20261208_15_kv_name_keys_to_email.sql
-- Puts every backed-up name-keyed row back and removes the e-mail copies this migration created
-- (only when the e-mail copy is still unchanged, so later edits by the user are kept).
begin;

delete from public.kv_settings k
using public.kv_settings_name_keyed_backup_20261208 b
where b.copied_to is not null and k.key = b.copied_to and k.value is not distinct from b.value;

insert into public.kv_settings (key, value, owner, updated_at)
select b.key, b.value, b.owner, coalesce(b.updated_at, now())
from public.kv_settings_name_keyed_backup_20261208 b
on conflict (key) do nothing;

drop table public.kv_settings_name_keyed_backup_20261208;

commit;
