# Live Supabase steps (run them yourself, in this order)

Every SQL block below is pasted into **Supabase Dashboard → SQL Editor → New query**, then **Run**. Read the result before going to the next step. If a step shows a red error, **stop** and send me the message. Nothing in this file has been run on live by me.

For the migration files:
1. Open the file in a text editor (VS Code or Notepad).
2. Press Ctrl+A, then Ctrl+C.
3. Paste it into a new SQL Editor query and click Run.

Every migration can be run twice safely.

---

## Step 0. Backup and policy snapshot (REQUIRED before anything else)

1. **Dashboard → Database → Backups.** Note the date of the newest daily backup, or create one ("Backup now" on paid plans).
   - On the Free plan, also run `node scripts/backupSupabase.js` on your computer. It writes all tables to `backups/` (git-ignored).
2. Download the Storage files too: Dashboard → Storage → `expert-documents` and `avatars` → select all → Download. Storage is **not** in database backups.
3. Run this and save the result (Download → CSV):

```sql
select * from pg_policies where schemaname in ('public','storage');
```

4. Tell me "backup + snapshot done" before Step 2. I will not give you any write step before that.

## Step 1. Read-only checks (change nothing)

**1a. Duplicate availability slots** (migration 01 skips its unique index while duplicates exist; migration 04 archives the safe ones):

```sql
select expert_id, availability_date, start_time, end_time, count(*)
from public.expert_availability
group by 1, 2, 3, 4 having count(*) > 1
order by count(*) desc;
```

**1b. Two active bookings on one slot** (a real double booking; needs a human decision):

```sql
select availability_id, count(*), string_agg(id || ' (' || status || ', ' || client_email || ')', '; ')
from public.bookings
where availability_id is not null and status in ('pending','accepted','live')
group by 1 having count(*) > 1;
```

**1c. Passwords that are not bcrypt hashes:**

```sql
select email, role, created_at from public.users where password_hash !~ '^\$2[aby]\$' order by created_at;
```

**1d. Size check for the optional partitioning (migration 08):**

```sql
select count(*), pg_size_pretty(pg_total_relation_size('public.notifications')) from public.notifications;
```

What to do with the results:
- Send me the results of 1a–1d.
- If 1b returns rows, we decide per booking: one client keeps the slot, the other is refunded.

## Step 2. Migrations, one at a time, in this order

| # | File | What to look for in the output | How to confirm it worked |
|---|---|---|---|
| 2.1 | `supabase/migrations/20261126_01_core_tables_columns_indexes.sql` | NOTICE lines. "uq_availability_slot skipped" or "uq_bookings_active_slot skipped" means duplicates exist (Step 1); that is OK for now. | Check A |
| 2.2 | `supabase/migrations/20261126_02_atomic_money_rpcs.sql` | "Success. No rows returned" | Check B |
| 2.3 | `supabase/migrations/20261126_03_rls_policies.sql` | "Success" | Check C |
| 2.4 | `supabase/migrations/20261201_04_counts_balance_retention.sql` | NOTICE "duplicate slots moved to expert_availability_archive: N" and "uq_availability_slot created". If it says "still skipped", Step 1b found real double bookings. | Check D |
| 2.5 | `supabase/migrations/20261202_05_notification_jobs.sql` | "Success" | Check E |
| 2.6 | `supabase/migrations/20261202_06_notification_user_state.sql` | "Success" | `select count(*) from public.notification_reads;` returns 0 |
| 2.7 | `supabase/migrations/20261202_07_domain_counts_counter.sql` | "Success" | `select * from public.domain_expert_counts();` shows one row per domain |
| — | `supabase/migrations/20261202_08_notifications_partitioning.sql` | **Do NOT run now.** Only when Step 1d shows more than about 5 million rows or 2 GB. | — |

**Check A** (after 2.1):

```sql
select (select count(*) from information_schema.columns where table_name='users' and column_name in ('last_login','token_version')) as user_cols,
       (select count(*) from information_schema.tables where table_name in ('kv_settings','reviews','expert_documents','pricing_audit_logs','password_reset_tokens')) as new_tables;
```

Expected: `user_cols = 2`, `new_tables = 5`.

**Check B** (after 2.2):

```sql
select proname from pg_proc where proname in ('wallet_balance','wallet_apply_transaction','book_slot_and_pay','credit_session_payout','close_booking','cancel_availability') order by 1;
```

Expected: 6 rows. After the next deploy, `https://<your-site>/api/health` shows `"money":"ok"`.

**Check C** (after 2.3):

```sql
select tablename, rowsecurity from pg_tables where schemaname='public' and tablename in ('users','bookings','wallet_transactions','notifications') order by 1;
```

Expected: all `true`.

**Check D** (after 2.4). The cached wallet balances must equal the ledger. **This must return 0 rows:**

```sql
select t.e, t.u, t.s, b.balance
from (select lower(coalesce(user_email,'')) e, coalesce(user_id,'') u,
             sum(case when type='CREDIT' then amount else -amount end) s
        from public.wallet_transactions where status='SUCCESS' group by 1, 2) t
left join public.wallet_balances b on b.user_email = t.e and b.user_id = t.u
where b.balance is distinct from t.s;
```

**Check E** (after 2.5):

```sql
select public.run_scheduled_notifications() as sent_now, public.run_session_reminders() as reminders_now;
```

Expected: two numbers (usually 0), no error.

## Step 3. pg_cron schedules

1. **Dashboard → Database → Extensions** → search `pg_cron` → Enable.
2. Then run:

```sql
select cron.schedule('mentora-retention', '30 21 * * *', $$select public.run_retention()$$);
select cron.schedule('mentora-scheduled-notifications', '* * * * *', $$select public.run_scheduled_notifications()$$);
select cron.schedule('mentora-session-reminders', '* * * * *', $$select public.run_session_reminders()$$);
```

- `mentora-retention` runs daily at 03:00 IST.
- The other two run every minute.

Check after 2–3 minutes:

```sql
select jobname, schedule, active from cron.job order by 1;
select jobid, status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;
```

Expected: 3 active jobs and recent runs with `status = succeeded`.

## Step 4. Storage checks

```sql
select id, public from storage.buckets where id in ('expert-documents','avatars');
select policyname, cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'rls_kyc%' order by 1;
```

Expected:
- `expert-documents` has `public = false`.
- `avatars` has `public = true`.
- 4 `rls_kyc_*` policies (insert, update, delete, read).

Manual test after deploy:
1. As an expert, upload a KYC PDF. It must work.
2. As a different signed-in user, open its URL. It must fail.

## Step 5. Final verification

1. Check D again: it must return **0 rows**.
2. Open `https://<your-site>/api/health`. It must show `"database":"connected","money":"ok"`.
3. Run the 5-minute smoke test in `SETUP_CHECKLIST.md` §4.
4. Optional, but do it before launch: the password resets in `docs/DB_JSON_CLEANUP.md` (B), and the account copy (A).

## Step 6. Rollback (only if a step went wrong)

Roll back in **reverse order**. Each migration has a matching `.rollback.sql` in the same folder; paste and run it like the migration.

| Undo | File | Note |
|---|---|---|
| 2.7 | `20261202_07_domain_counts_counter.rollback.sql` | Counts go back to the scan version |
| 2.6 | `20261202_06_notification_user_state.rollback.sql` | Broadcast read/clear markers are dropped |
| 2.5 | `20261202_05_notification_jobs.rollback.sql` | Also unschedules its cron jobs; keeps the scheduled-send table |
| 2.4 | `20261201_04_counts_balance_retention.rollback.sql` | Archived slots stay in `expert_availability_archive`; the file shows how to restore them |
| 2.3 | `20261126_03_rls_policies.rollback.sql` | Then re-create the old policies from your Step 0 snapshot |
| 2.2 | `20261126_02_atomic_money_rpcs.rollback.sql` | **With the new code deployed, payments stop (503)**. Roll the code back first (Vercel → previous deployment). |
| 2.1 | `20261126_01_core_tables_columns_indexes.rollback.sql` | Drops the 5 new tables: only if nothing else works |

If everything fails: restore the Step 0 backup (Dashboard → Database → Backups → Restore).

---

## How to export my data at any time

1. **Everything, as SQL:** Dashboard → Database → Backups → download.
   - Or with the Supabase CLI: `supabase db dump --data-only -f data.sql`, using your project's connection string from Dashboard → Project Settings → Database.
2. **Tables as JSON files:** `node scripts/backupSupabase.js` writes each table to `backups/<date>/`. This needs the live keys in `.env`.
3. **One table as CSV:** Dashboard → Table Editor → open the table → Export → CSV.
4. **Files (KYC documents, avatars):** Dashboard → Storage → bucket → select all → Download. Files are **not** in database backups or dumps; export them separately.
5. Business data lives in these tables:
   - accounts: `users`, `experts`, `expert_documents`
   - sessions: `expert_availability`, `bookings`
   - money: `wallet_transactions`
   - messages: `notifications`, `scheduled_notifications`, `notification_reads`, `notification_clears`
   - content and reviews: `reviews`, `blogs`, `blog_categories`, `domains`
   - settings and audit: `platform_settings`, `pricing_audit_logs`, `kv_settings`
   - other: `project_reviews` (includes chats), `password_reset_tokens`, `expert_availability_archive`
