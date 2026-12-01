# Setup checklist (new environment or live go-live)

Every step runs once. Do the steps in this order. The full deployment notes, including rollback, are in `FINAL_FIX_REPORT.md` section E.

## 1. Database (Supabase SQL Editor)

| # | What | File | Rollback |
|---|---|---|---|
| 0 | Snapshot the current policies (needed before step 3) | `select * from pg_policies where schemaname in ('public','storage');`. Save the result. | — |
| 1 | New project only: the starter tables | `supabase-schema.sql` | — |
| 2 | Columns, new tables (`kv_settings`, `reviews`, `expert_documents`, `pricing_audit_logs`, `password_reset_tokens`), indexes, unique slot guards | `supabase/migrations/20261126_01_core_tables_columns_indexes.sql` | `…_01_….rollback.sql` |
| 3 | Atomic wallet / booking / payout functions | `supabase/migrations/20261126_02_atomic_money_rpcs.sql` | `…_02_….rollback.sql` |
| 4 | Row Level Security (deny by default) and Storage folder policies | `supabase/migrations/20261126_03_rls_policies.sql` | `…_03_….rollback.sql`, then re-create the snapshot from step 0 |
| 5 | Domain counts RPC, cached wallet balance, admin KPIs, retention functions, duplicate slots → archive + unique slot index | `supabase/migrations/20261201_04_counts_balance_retention.sql` (pg_cron schedule in its footer) | `…_04_….rollback.sql` |

Notes:

- **Apply the migrations BEFORE deploying this branch.** Without migration 02 the server refuses every payment, refund and payout with 503 (`/api/health` shows `"money":"migration_missing"`).
- All four migrations are idempotent, so running one twice is safe.
- Migration 01 skips a unique slot index if duplicate rows already exist. Its NOTICE output names the duplicates; clean those up first.

## 2. Vercel environment variables

| Variable | Required | Note |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | yes | Browser. |
| `SUPABASE_URL` | yes | Server. Same value as `VITE_SUPABASE_URL`. |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Server only. Never put it in a `VITE_` variable. |
| `SESSION_SECRET` | strongly recommended | Long random string. Changing it signs everyone out. |
| `ADMIN_EMAILS` | recommended | Comma-separated admin allow-list. |
| `SMTP_*`, `EMAIL_FROM`, `FRONTEND_URL` | yes for password reset | Without SMTP, production cannot send reset links. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | if Razorpay is used | Checkout is not wired in the UI yet (PRODUCTION_READINESS_REPORT B4); wallet top-ups are simulated until it is. |
| `RATE_LIMIT_SCALE` | **no** | Leave it unset in production. |

## 3. Data that used to live only in `db.json`

Production now reads and writes Supabase only.

- Accounts that exist only in `db.json` can no longer sign in until they are migrated with `node scripts/migrateDbJsonToSupabase.js` (dry run; prints what it would do) and then `--apply`. It only INSERTS missing accounts, never changes existing ones, and lists accounts that must use "Forgot password?".
- Old KV values (platform fee, pricing) from `db.json` are not migrated automatically. Re-save them once in the Admin portal.

## 4. After deploy (5-minute smoke test)

1. `GET /api/health` returns `"database":"connected"` and `"money":"ok"`.
2. Sign in as client, expert and admin.
3. Book a slot with the client. The wallet is debited once, and a second click is refused.
4. As the expert, accept the session, add the Meet link and complete it. The wallet is credited once.
5. As the admin, open the KYC queue and approve an expert. The expert appears on the landing page.
6. Check that `GET /api/experts` while signed out shows no `phone` field.
