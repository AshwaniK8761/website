begin;
update storage.buckets b set file_size_limit = previous.file_size_limit, allowed_mime_types = previous.allowed_mime_types
from public.kyc_bucket_config_before_13 previous where b.id = previous.id;
drop table public.kyc_bucket_config_before_13;
commit;
