# Production Readiness Report (1 Dec 2026)

Branch `fix/pdf-workflow-parity`. Nothing was run against live Supabase, nothing was pushed, `main` is untouched.

**Short answer:** the code is much closer, but the site is **not** ready for real users with real money. There are three reasons:

1. Live has never been migrated, backed up or deployed from this branch.
2. Wallet money is created without payment: any signed-in user can top up their own wallet with no real payment.
3. Some data still lives only in browsers or in a git-tracked `db.json`.

---

## 1. Environment tested

| Item | Value |
|---|---|
| Code | `fix/pdf-workflow-parity` (base `81f4765`) plus the commit holding this report |
| Live Supabase | **Not touched.** You confirmed on 1 Dec: no backup, migrations 01–03 not applied, no preview deployment, Vercel env vars not set. Every live item is **NOT VERIFIED**. |
| Production-style stack (local) | `vite build` output served by a Vercel-style proxy (port 5180), with `/api/*` going to `server.js` (port 5055). `db.json` is made read-only for the KV test. |
| Database | Local Postgres stand-in (PGlite with a PostgREST/Auth/Storage subset). There are three copies. |
| Browser | Claude's built-in browser at 1280×800 and 375×812 (mobile). |
| Machine load | The machine was also running the browser and builds, so throughput numbers varied between runs. Both runs are reported. |

The three stand-in copies:

- **54401 – functional data:** migrations 01–04 applied.
- **54402 – scale data:** 20k users, 2k experts, 100k slots, 50k bookings, 200k notifications, 100k ledger rows; migrations 01–04 applied.
- **54403 – live today:** the pre-migration schema (`baseline_schema.sql`), used to test fail-closed.

---

## 2. Part 1: why it is not production-ready (issue list, by severity)

**Status column:**
- **FIXED** means fixed and tested locally in this session.
- **OPEN** means not fixed.
- **OWNER** means it needs you: a live action, an account, or a decision.

### Blockers

| ID | Title | Area | What is wrong / evidence | Impact | Fix | Effort | Owner | Verify | Status |
|---|---|---|---|---|---|---|---|---|---|
| B1 | No backup or policy snapshot | DevOps | You confirmed none exists. | A failed migration cannot be undone. | Supabase dashboard backup. Then run `select * from pg_policies where schemaname in ('public','storage');` and save the output. | S | You | The file exists. | OWNER |
| B2 | Migrations 01–04 not on live | Database | Live runs the pre-26 Nov schema: no atomic RPCs, no unique slot guard, no RLS hardening. **New:** this branch fails closed, so with migration 02 missing, production returns 503 for top-ups, checkout, payouts, cancellation and decline (§5.4). **Apply 01→04 before deploying this branch.** | Payments stop on deploy, or the old code double-charges. | SQL Editor, in order: `20261126_01`, `_02`, `_03`, `20261201_04`. Check each NOTICE (duplicate slots and bookings, see B3). | M | You run it; I can sit with you | `GET /api/health` shows `"money":"ok"`. | OWNER |
| B3 | Duplicate slots and bookings on live (unknown count) | Database | Migration 01 skips `uq_availability_slot` and `uq_bookings_active_slot` if duplicates exist. Migration 04 (new) moves duplicate slots that no booking points to into `expert_availability_archive` (never deleted outright), then creates the index. Tested on scale data: 76,000 synthetic duplicates archived, index created. Groups where **two bookings** point at copies of one slot are left alone: that is a real double booking. | Two clients can hold one slot; a refund is needed. | Before 04, run the read-only check below and send me the output. I'll propose per-row actions. | S–M | You (read-only query) | The 04 NOTICE says `uq_availability_slot created`. | OWNER |
| B4 | Wallet credit without payment | Payments | `POST /api/wallet/deposit` lets the caller credit their **own** wallet with up to ₹10,00,000 and no payment proof (`server.js` `handleWalletWrite`). The UI top-up is a simulated UPI screen. Razorpay is not wired: `src/services/razorpayService.ts` calls `http://localhost:5000/api/create-order`, which does not exist in production, and nothing calls `processRazorpayPayment`. Expert "Withdraw" is a simulated bank payout. | With real money, anyone can mint balance and spend it on real experts' time. Today all balances are play money. | Decision **D9** (§8). Either wire Razorpay (create-order → Checkout → verify → credit) and refuse self-credit in production, or launch as a clearly labelled beta with no real money. | M | You decide; I build | A top-up without a captured Razorpay payment is refused. | OWNER |
| B5 | Env vars not set | DevOps | `SESSION_SECRET`, `ADMIN_EMAILS`, `SMTP_*`, `EMAIL_FROM`, `FRONTEND_URL` are missing (you confirmed). Without `ADMIN_EMAILS`, the 3 hard-coded admin e-mails in `server/session.js` apply. Without SMTP, nobody can reset a password in production. | No password resets; admin list is not under your control. | Set them in Vercel → Settings → Environment Variables. Leave `DEMO_MODE` and `RATE_LIMIT_SCALE` unset. | S | You | Smoke test step 2; forgot-password e-mail arrives. | OWNER |
| B6 | Never deployed or smoke-tested | DevOps | No preview deployment exists. | Unknown runtime issues on Vercel: native bcrypt load, headers, cold starts. | Preview deploy → I re-run the suites against the preview URL → production → 5-minute smoke test (`SETUP_CHECKLIST.md` §4). | M | You (deploy), me (tests) | All suites pass on the preview. | OWNER |
| B7 | Old db.json migration script was destructive | Data migration | The previous `scripts/migrateDbJsonToSupabase.js` upserted users by e-mail with **new ids**, which overwrote live ids and password hashes. It also gave hash-less accounts the password `password123`, set every expert `verified: true` and every blog `is_published`, and duplicated notifications on each run. `SETUP_CHECKLIST` told you to run it. | Corrupted accounts; anyone could log in as a migrated user with `password123`; unverified experts listed. | **Rewritten:** insert-only, dry run by default, `--apply` to write. Existing e-mails are never touched; bcrypt hashes copied; others get an unusable hash and are listed for "Forgot password"; experts come in `verified=false`; no bookings, notifications or blogs copied. | S | Me | Stand-in: dry run lists 2 missing accounts → apply inserts 2 → re-run inserts 0; existing rows unchanged. | **FIXED** (live run: OWNER) |

Read-only duplicate check for B3:

```sql
select expert_id, availability_date, start_time, end_time, count(*)
from expert_availability group by 1,2,3,4 having count(*) > 1;
```

### High

| ID | Title | Area | What is wrong / evidence | Fix | Effort | Owner | Verify | Status |
|---|---|---|---|---|---|---|---|---|
| H1 | Shared KV readable by any signed-in user | Security | Any user could read other people's queues, wallet mirrors and `app_platform_sessions`. | Per-owner read rule in `server.js` (`kvCanRead`): admin; your own keys (e-mail, id or display name); an expert may read `client_upcoming_<client>` only with a real booking with that client; nothing else. Other people's wallet mirrors cannot be overwritten. Clients can still write into an expert's request queue (booking request). | M | Me | `test_p3` 19/19, including 8 new refusals. | **FIXED** |
| H2 | Any user could notify any user | Security | Non-admin senders now face these limits: max 10 per request; 30 requests a minute; recipient must exist (users/experts by e-mail or id), or be yourself, or `admin`; max **20 per hour per sender→recipient pair**, counted in the database so it holds across instances; no external, `//` or `javascript:` links; the `metadata.sender` stamp cannot be spoofed. Broadcasts stay admin-only. | — | M | Me | `test_notif_abuse` 15/15. | **FIXED** |
| H3 | Non-atomic legacy money fallback | Payments | Without migration 02, money calls silently used the old non-atomic path (double charge, no refund). Now `legacyMoneyPathsAllowed()` is true only off Vercel with `NODE_ENV≠production`. Production returns **503 `migration_missing`** for deposit, deduct, checkout, payout, decline/cancel refunds, Project Review escrow and Razorpay verify. `/api/health` returns 503 with `"money":"migration_missing"`. | — | S | Me | `test_failclosed` 5/5 on the live-today schema (prod 503 with 0 rows written; dev legacy still works). | **FIXED** |
| H4 | Razorpay verify trusted the browser | Payments | `/api/payment/verify` took amount and user from the request body, needed no session, had no idempotency and used a plain insert. A ₹1 payment could be claimed as ₹1,00,000 once keys were set. Now: session required; constant-time signature check; amount, status (`captured`) and owner fetched from Razorpay (`order.notes.user_email` is set by create-order from the session); credit through `wallet_apply_transaction` with key `razorpay:<paymentId>`. | — | S | Me | No session → 401; keys unset → 503; forged signature → 400. **Happy path NOT VERIFIED** (needs Razorpay test keys). | **FIXED** (partly verified) |
| H5 | `db.json` with personal data is tracked in git | Security / Data | `git ls-files` lists `db.json`. It holds 236 users (224 bcrypt hashes and **12 values that look like plain-text passwords**), 46 phone numbers, 16 base64 KYC files and 410 e-mail addresses, and it is pushed to `github.com/AshwaniK8761/website`. The GitHub API returns 404 to an anonymous request, so the repo is private or renamed (not checked further). `.vercelignore` keeps it off Vercel. | `git rm --cached db.json`, add it to `.gitignore`, purge it from history (destructive, needs your yes), and treat those 12 passwords as exposed (force reset if the accounts exist on live). | M | You decide | `git ls-files db.json` is empty. | OWNER |
| H6 | Admin overview showed invented money figures | UI/UX | Gross value ₹9,70,000, profit ₹1,31,000, "+24% growth" and 8,910 clients were hard-coded (`AdminGovernancePortal.tsx`). Now the three cards come from the admin-only `GET /api/admin/kpis` (SQL `admin_kpis()`): client payments net of refunds, held by the platform (payments − expert payouts), registered clients. The two charts and the escrow ledger are labelled "Sample data — not live". | Replace the sample charts with real series later (optional). | S | Me | Browser: ₹1,61,550 / ₹1,24,626 / 753, matching SQL. Admin 200, client 403, anonymous 401. | **FIXED** |
| H7 | Notification rules, templates, schedules and logs live in one admin's browser | Data | `notificationEngine.ts` keeps rules, templates, settings, logs and scheduled sends in `localStorage` only. Scheduled sends and session reminders run only while a browser tab is open. | Move them to `kv_settings` `admin_notification_*` keys (admin-only), and run reminders and schedules from a pg_cron job or a Vercel Cron route. | M | Me (after your OK) | A rule edited on one device shows on another; a scheduled send fires with no tab open. | OPEN |
| H8 | No monitoring or alerting | DevOps | Console logs only. | Uptime monitor on `/api/health` (it now fails with 503 for a DB or money problem); Vercel log drain or Sentry; Supabase usage alerts (the egress incident). | S | You | An alert fires when health returns 503. | OWNER |
| H9 | Restore never tested | DevOps | `scripts/backupSupabase.js` exists, but no restore drill has been done. | Restore the backup into a scratch Supabase project once. | M | You | Row counts match. | OWNER |

### Medium

| ID | Title | Area | Evidence / what changed | Status |
|---|---|---|---|---|
| M1 | Login CPU (bcryptjs) | Performance | Native `bcrypt` 6.0.0 (libuv thread pool, same `$2b$` hashes, cost 10/12 unchanged; falls back to bcryptjs if the native module cannot load). 10 parallel compares: event-loop stall **826 ms → 16 ms**. 10 concurrent logins p50 **1,354 ms → 174–220 ms**; alone 93–127 ms. | **FIXED** (Vercel load of the native module NOT VERIFIED) |
| M2 | Main JS chunk 1.1 MB | Performance | Client and Expert portals are now their own lazy chunks (App.tsx 12,111 → 6,164 lines). Footer, showcase, confetti and image compression load lazily; vendor chunks are split out. Entry **1,104.5 kB → 291.4 kB** (gzip 301.0 → 72.8). All first-load JS: **812.5 kB raw / 225.4 kB gzip** (was 1,104.5 / 301.0). | **FIXED** |
| M3 | Logos 100–270 kB each | Performance | WebP at 2× the largest displayed height (112 px). See §6. | **FIXED** |
| M4 | Expert idle traffic, direct 404 RPC | Performance | Removed the browser's `get_expert_by_key` RPC (only exists with the optional egress SQL). The two bells share one notification fetch (15 s coalescing). Project Review pages 20 → 50 rows. Idle calls/min, visible: **13 → 8**; direct Supabase calls: **0**; hidden tab: **0**. | **FIXED** |
| M5 | Browser downloaded every expert row to count domains | Performance | `DomainsContext` ran `experts?select=id,field,domain_id` **5 times** per client-portal load. It now uses `/api/domains` (2.6 kB, counts included, CDN-cached). The server uses the new `domain_expert_counts()` RPC. | **FIXED** |
| M6 | Mobile layout broken (client and expert portals) | UI/UX | At 375 px the client portal laid out 626 px wide (phones zoom out; Edit Profile and wallet cut off). The expert sidebar was 395 px in a 343 px column. Fixed with wrapping headers, `grid-cols-1`, mobile padding and `overflow-x: clip` for the decorative wallpaper. Now exactly 375 px. | **FIXED** (screenshots 01–05) |
| M7 | 77 blocking `alert()` calls | UI/UX | `src/lib/toastAlerts.ts` replaces `window.alert` with non-blocking toasts: `role="alert"` for errors, `role="status"` otherwise, Esc or × to close, auto-dismiss. `confirm()` is unchanged. | **FIXED** (screenshot 03) |
| M8 | Misleading "Upgraded to Business Pass" | UI/UX | The button said you were upgraded at ₹999/month but did nothing. It now says it is coming soon and nothing was charged. Owner: build it or remove it. | **FIXED** (copy) |
| M9 | Form accessibility | UI/UX | 31 visible labels were not linked to their inputs; now linked with `htmlFor`/`id` (auth, profile modals, availability). Sign-in has `autoComplete` (email / current-password / new-password / name). Icon-only close and sign-out buttons have names. Remaining: 45 text elements under 11 px on the client portal; client search slider has no label. | Partly FIXED |
| M10 | Duplicate requests after sign-in | Performance | After a client login: `/api/bookings` ×3, `/api/project-reviews` ×3, `/api/wallet` ×2, from overlapping effects in the portal. | OPEN (−1 in the score) |
| M11 | Per-instance rate limits and caches | Reliability | Login, KV and wallet limits are in memory per Vercel instance. The notification pair cap is in the DB. Rate limits for global abuse need a shared store (Upstash/Vercel KV). | OPEN |
| M12 | No security headers; CORS allows any origin | Security | Added HSTS, nosniff, `X-Frame-Options: DENY`, Referrer-Policy and Permissions-Policy in `vercel.json` (NOT VERIFIED until a preview). CSP not added (third-party video, images, Razorpay; needs testing). `app.use(cors())` allows any origin. Tokens are Bearer, not cookies, so risk is low, but restrict it to `FRONTEND_URL`. | Partly FIXED |
| M13 | Session token in `localStorage` | Security | 7-day signed token. Revocation works (`token_version`), but XSS could read it. | OPEN (acceptable with CSP; long-term: httpOnly cookie) |
| M14 | Retention jobs not implemented | Database | Migration 04: `purge_read_notifications(90 days)`, `purge_password_reset_tokens`, `archive_old_availability(90 days)`, `run_retention()`, plus pg_cron instructions. Tested on the stand-in (5 old read deleted, unread kept; expired and used tokens deleted; 3 old slots archived). | **FIXED** (live scheduling: OWNER) |
| M15 | Expert delete returned 500 on Vercel after succeeding | Backend | Permanent delete ended with a `db.json` write → EROFS after the Supabase delete had succeeded. Write removed. | **FIXED** |
| M16 | Supabase Auth 400 on every app login | Backend | The browser tries `auth/v1/token` first; app-only accounts get a 400, then fall back. Noise in logs and one wasted request per login. | OPEN (Low impact) |
| M17 | Flaky test data | QA | p2, p7 and p9 pick a random day within 300 days at a fixed time, so after many runs they collide with existing slots (duplicate → 400). Each passes on re-run. | OPEN (harness only) |

### Low

L1. The reset-password page does not pre-fill the e-mail from the link and still shows the role picker and the Register/Sign-in tabs.
L2. `/api/payment/status/:orderId` needs no session.
L3. Long domain list pushes the experts below the fold on mobile.
L4. Landing and expert videos are hosted on a third-party CloudFront URL, and several images on Unsplash/flaticon. These are outside your control and can disappear.
L5. D7 boost toggle: never rendered.
L6. D8 call simulator: modal never opened.
L7. Bulk `/api/admin/blogs/reorder` has no UI.
L8. `domainHandler` logs EROFS when mirroring to `db.json` on Vercel. Harmless, but noisy.

---

## 3. Go-live plan (in order)

| # | Who | Step |
|---|---|---|
| 1 | You | Supabase backup + save the `pg_policies` output (B1). Tell me both are done. |
| 2 | You | Run the read-only duplicate query (B3) and send me the result. |
| 3 | You (I can guide) | SQL Editor: `20261126_01` → `_02` → `_03` → `20261201_04`. Copy every NOTICE. Then run the checks at the end of migration 04 (balance drift must be 0 rows). |
| 4 | You | Enable pg_cron and schedule `select public.run_retention()` (instructions at the end of migration 04). |
| 5 | You | Set the Vercel env vars (B5). Decide D9 (payments) and H5 (`db.json` in git). |
| 6 | Me | If D9 = Razorpay: build the checkout, refuse self-credit in production, test with Razorpay test keys. |
| 7 | You | Deploy the branch to a **Vercel preview**. |
| 8 | Me | Re-run every suite and the browser checks against the preview URL. Confirm `/api/health` shows `"money":"ok"`, native bcrypt loads, and the headers are present. |
| 9 | You | `node scripts/migrateDbJsonToSupabase.js` (dry run), then `--apply`. Ask the listed users to reset their password. |
| 10 | You | Promote to production. Run the smoke test (`SETUP_CHECKLIST.md` §4). Set up the uptime monitor on `/api/health`. |

**Rollback:**
1. Vercel → Deployments → promote the previous deployment. The old code works with the new schema, because migrations 01–04 only add things.
2. Only if needed, roll back migrations in **reverse** order (04 → 03 → 02 → 01) using their `.rollback.sql` files.
3. Do not roll back migration 02 while this branch is live: payments would return 503.

---

## 4. UI improvements made (before/after screenshots)

Screenshots are in `docs/readiness-2026-12-01/`.

| Change | Before | After |
|---|---|---|
| Client portal at 375 px | `01-client-mobile-BEFORE.jpg`: 626 px layout, buttons cut off | `02-client-mobile-AFTER.jpg`: 375 px, wraps cleanly |
| Expert portal at 375 px | `04-expert-mobile-BEFORE.jpg`: sidebar card clipped (₹600/h, Delete) | `05-expert-mobile-AFTER.jpg` |
| `alert()` → toast | Native blocking dialog (77 call sites) | `03-toast-instead-of-alert-AFTER.jpg` |
| Admin KPIs | `06-admin-kpis-BEFORE.jpg`: ₹9,70,000, +24%, 8,910 (invented) | `07-admin-kpis-AFTER.jpg`: real ₹1,61,550 / ₹1,24,626 / 753 + "Sample data" badges |
| Auth form | `08-auth-desktop.jpg`: labels not linked to inputs; close button unnamed | Labels linked, `autoComplete`, named buttons (checked in the DOM: `labels[0]` = "Email Address (Supabase Verified)") |
| Reset password (mobile) | — | `09-reset-password-mobile.jpg`: fits; invalid-token error shown inline as `role="alert"` |

Pages opened in the browser: landing, auth, reset-password, client (desktop and mobile), expert (mobile, plus 60 s idle measurement), admin overview (desktop).

**Not reviewed in the browser this session:** About, Blogs, and every admin desk other than the overview (they were exercised on 27 Nov and 1 Dec).

---

## 5. Part 2: database optimization score

### 5.1 Measurements (stand-in; nothing on live)

**Test suites:** 16 suites, **254/254** checks, plus `test_failclosed` 5/5.
- New suites: `test_notif_abuse` 15.
- `test_p3` was rewritten to the per-owner KV rule: 19 checks (was 11).
- p2, p7 and p9 occasionally crash on a random-date slot collision and pass on re-run (M17).

**Other runs:**
- **`crud.mjs`:** 720/720 operations across 11 tables (N=20).
- **Load test (`loadtest2.mjs`):**
  - 25 clients on one slot → 1 success, 24 × 409.
  - 20 parallel debits → 10 succeed, final balance 0, never negative.
  - Same top-up ×5 → credited once.
  - Read burst: 1,538 rps p50 14 ms (first run); 618 rps p50 33 ms (final run, while the browser and builds were running).
- **Ledger:**
  - 0 duplicate idempotency keys.
  - 0 double payouts. The one "match" from a quick query was a client debit plus an expert credit for the same booking.
  - Balance cache drift 0.

**Login:**

| Scenario | Before | After |
|---|---|---|
| 10 concurrent, p50 | 1,354 ms (1 Dec, `latency.mjs`) | 256 ms (`latency.mjs`); 174–220 ms (`loginbench`) |
| Alone, p50 | ≈300 ms | 93–127 ms |

**EXPLAIN ANALYZE** (scale data, migration 04):

| Query | Before | After |
|---|---|---|
| Wallet balance, 20,000-row wallet | 18–23 ms (summing the ledger) | **0.6–2.9 ms** (`wallet_balances`, keyed by e-mail + user id, trigger in the same transaction) |
| Wallet balance, typical 5-row wallet | 0.1 ms | 0.4–0.5 ms (function overhead) |

Balance equivalence: 1,716 probes against the migration-02 function, 0 differences.

**Domain counts:**
- In the database, the grouped `domain_expert_counts()` takes 3.4–4.0 ms, against 1.9 ms for the raw scan.
- Its gain is that it ships 12 rows instead of 2,015 expert rows to the server, and that the browser no longer downloads expert rows at all.
- It is still a scan of the experts table, so the cost still grows linearly with experts.

**Other EXPLAIN results:** the other hot paths still use their indexes at 0.09–0.6 ms. Seq Scans remain only on tiny tables and on the experts scan inside the domain-count function.

**Frontend:**
- Bundle: see M2.
- Images: −92.4 % (§6).
- Expert idle traffic: 8 calls/min, 0 direct Supabase calls.

### 5.2 Score, using the same rubric as before

| Area | Max | 1 Dec | Now | Arithmetic |
|---|---|---|---|---|
| Query/index efficiency | 25 | 23 | **24** | +1 materialized balance (constant-time). **−1 kept:** domain counts are still a linear scan in the database; only the transfer was removed. |
| Integrity & concurrency | 20 | 18 | **20** | +1 fail-closed money paths (tested). +1 duplicate slots archived and `uq_availability_slot` created, including on 100k-slot scale data. True double bookings are left for a human. |
| Data-layer security | 20 | 16 | **19** | +2 per-owner KV reads. +1 notification limits. **−1 kept:** `statement_timeout` and Storage policies can only be verified on real Supabase. |
| API latency & throughput | 15 | 12 | **15** | +3 login 1.35 s → ~0.2 s p50 at 10 concurrent; no event-loop stall. |
| Frontend payload & requests | 10 | 6 | **9** | +2 entry 1,104 → 291 kB (first-load JS gzip 301 → 225 kB). +1 images −92 %. +1 idle 13 → 8/min, 0 direct, 0 404s. **−1 new:** duplicate requests after sign-in (M10). |
| Scalability readiness | 10 | 7 | **8** | +1 retention jobs implemented. **−1 kept:** no partitioning. **−1 kept:** per-instance caches and rate limits. |
| **Subtotal** | 100 | 82 | **95** | 24 + 20 + 19 + 15 + 9 + 8 |
| Live-vs-stand-in gap | | −5 | **−5** | Kept: migrations 01–04 are not applied on live, and nothing was measured there. |
| **Total** | | 77 | **90** | |

**Points blocked by live access: 6.** These are the 5-point live gap plus 1 point for `statement_timeout`/Storage verification. If live, once migrated, reproduces these numbers, the score could reach about 96.

**Points not blocked by live:** 4, all real work:
- 1 for domain counters,
- 1 for duplicate requests,
- 1 for partitioning,
- 1 for a shared cache store.

This score is about the database layer. It does **not** cover payment authenticity (B4), which is a launch blocker on its own.

### 5.3 New and changed SQL (not run on live)

`supabase/migrations/20261201_04_counts_balance_retention.sql` (+ `.rollback.sql`). It is idempotent: applied, re-applied, rolled back and re-applied on both stand-ins. It contains:

- `domain_expert_counts()`
- the `wallet_balances` table and trigger, and a new `wallet_balance()`
- `admin_kpis()`
- the retention functions
- the duplicate-slot archive step and `expert_availability_archive`
- grants: service role only

The pg_cron schedule is in the file's footer.

### 5.4 Fail-closed behaviour after deploy

Without migration 02, production (Vercel, or `NODE_ENV=production`) returns `503 migration_missing` for every money-moving endpoint and for `/api/health`. Local development keeps the old path. Apply migrations **before** deploying this branch.

---

## 6. Files changed for images

| File (now `.webp`, imported by App, ClientPage, ExpertPage, Footer, About, Blogs) | Before | After |
|---|---|---|
| `src/assets/mentora-logo-horizontal-light` (895×200 → 501×112) | 102,220 B | 22,872 B |
| `src/assets/mentora-logo-horizontal-dark` (895×200 → 501×112) | 109,412 B | 25,742 B |
| `src/assets/mentora-logo-light` (560×564 → 111×112) | 237,542 B | 8,236 B |
| `src/assets/mentora-logo-dark` (560×564 → 111×112) | 243,606 B | 8,286 B |
| `src/assets/mentora-symbol` (416×370 → 126×112) | 270,809 B | 8,412 B |
| **Total** | **963,589 B** | **73,548 B (−92.4 %)** |

The original PNGs are kept: they are no longer bundled, and the `public/` copies are still used as the `onError` fallback.

---

## 7. Part 3: where is the data stored?

| Data | Where it is stored | Survives redeploy | Backed up | Risk |
|---|---|---|---|---|
| Users, password hashes | Supabase `public.users` (bcrypt); some also in Supabase Auth `auth.users` | Yes | Supabase backups (B1) | **Also in git-tracked `db.json`** (H5) |
| Sessions | Signed token (HMAC, 7 days) in browser `localStorage` (`mentora_session_token`, `admin_token`); revocation `users.token_version` in Supabase | Token yes / version yes | Version yes | XSS could read the token (M13) |
| Admin list | `ADMIN_EMAILS` env var (fallback: 3 hard-coded e-mails in `server/session.js`) | Yes | Vercel | Set the env var (B5) |
| Experts profile | Supabase `experts` | Yes | Yes | — |
| KYC documents | Supabase Storage bucket `expert-documents` (private) + `expert_documents` table | Yes | Storage is **not** in DB backups | Back up Storage separately; 16 old base64 docs in `db.json` |
| Avatars | Supabase Storage bucket `avatars` (public) | Yes | As above | Public by design |
| Availability slots | Supabase `expert_availability` (+ `expert_availability_archive`, migration 04) | Yes | Yes | — |
| Bookings | Supabase `bookings` (source of truth); copies in browser `localStorage` and KV (`client_upcoming_*`, `expert_requests_*`, …) | Yes | Yes | Browser copies can be stale |
| Wallet ledger | Supabase `wallet_transactions` (truth) + `wallet_balances` (cache, migration 04); display mirrors `client_wallet_*` / `expert_wallet_*` in KV and `localStorage` | Yes | Yes | Credits not backed by real payment (B4) |
| Notifications | Supabase `notifications`; per-browser read state for broadcasts and "clear all" in `localStorage` | Yes | Yes | — |
| Notification rules, templates, schedules, logs, settings | **Admin's browser `localStorage` only** (`app_notification_*`) | Lost on another device or after clearing the browser | **No** | H7 |
| Session reminders | Run in any open browser, from `localStorage` `app_platform_sessions` | — | — | Need an open tab (H7) |
| Reviews | Supabase `reviews` (moderation); browser cache `app_platform_reviews` | Yes | Yes | — |
| Blogs, categories | Supabase `blogs`, `blog_categories` | Yes | Yes | — |
| Domains | Supabase `domains` | Yes | Yes | — |
| Platform settings, fees | Supabase `platform_settings` (`platform_charge`); browser cache keys | Yes | Yes | — |
| Pricing audit log | Supabase `pricing_audit_logs` | Yes | Yes | — |
| KV store | Supabase `kv_settings` | Yes | Yes | Now per-owner (H1) |
| Project Reviews (incl. chat, proposed times, meetings, submission) | Supabase `project_reviews` (JSON columns). Submission "files" are names and URLs the client types (no file upload). | Yes | Yes | — |
| Chat messages | Only Project Review chat, inside `project_reviews.chat`. The AI chatbot stores nothing. | Yes | Yes | — |
| Password reset tokens | Supabase `password_reset_tokens` (sha256 only) | Yes | Yes | Purged by retention |
| Admin desk preferences | Browser `localStorage` (theme, current desk); `admin_paid_out_sessions` / `admin_deleted_sessions` in KV + `localStorage` | Yes / per browser | KV yes | Low |
| Rate-limit counters, server caches | Server memory per Vercel instance | **No** (reset on cold start) | No | M11. The notification pair cap is in Supabase. |
| Egress guard counters | Server memory | No | No | Low |
| E-mail | Sent via your SMTP provider (`SMTP_*`); not stored | — | — | Not configured (B5) |
| Payments | Razorpay (not wired; B4) | — | — | — |
| Meet links | Text in `bookings` / `project_reviews` (Google Meet itself is external) | Yes | Yes | — |
| Landing/expert videos, stock photos | Third-party CloudFront, Unsplash, flaticon | — | — | L4 |
| `db.json` | Local file, **tracked in git**, excluded from Vercel by `.vercelignore` | Not on Vercel | In git (unwanted) | H5. Production neither reads nor writes it; the only writes are wrapped dev mirrors, and the expert-delete write was removed (M15). |

**Is ALL my data stored in Supabase? NO.**

What is not in Supabase, and what to do:

1. **Notification rules, templates, schedules, logs and settings** live in one admin's browser.
   - Fix: move them to admin-only `kv_settings` keys.
   - Run scheduled sends and session reminders from pg_cron or a Vercel Cron route instead of open tabs (H7).
2. **Sessions** are signed tokens in the browser. This is fine by design; only `token_version` needs to be server-side, and it is.
3. **Per-browser UI state:** theme, broadcast read and clear state, desk choice. Fine to stay.
4. **Rate-limit and cache counters** are in server memory. Fine for now; move them to a shared store (Upstash or Vercel KV) for global limits (M11).
5. **`db.json`:**
   - Migrate the accounts that exist only there with the new safe script (go-live step 9).
   - Then untrack it and purge it from git (H5).
   - Its bookings, notifications and blogs are stale test copies and are intentionally not copied.
6. **Third-party media:** move the videos and images into Supabase Storage or `public/` if you need control over them.
7. **Payments** will live in Razorpay once wired. The wallet credit itself is written to Supabase by `/api/payment/verify`.

There is no remaining write that silently falls back to local files on Vercel:
- KV falls back to `db.json` only when the `kv_settings` table is missing, and then fails loudly.
- The wallet mirrors are wrapped, and Supabase is the truth.
- The expert-delete write was removed.

---

## 8. Owner decisions (with recommendations)

| # | Decision | Recommendation |
|---|---|---|
| D9 | Real money or play money? | **Wire Razorpay before taking real money** (I can do it: create-order → Checkout → hardened verify). Then refuse self-credit in production. Until then, launch only as a labelled beta. |
| H5 | `db.json` in git | Untrack it now. Purge it from history (a force-push, like 25 Nov). Force a reset for the 12 plain-text-password accounts. |
| H7 | Move notification config server-side | Yes. Medium effort; needed for scheduled sends to work. |
| D7 | Boost toggle | Drop it from the spec (it has no business effect). |
| D8 | Call simulator modal | Delete the unused modal; "Join" opens the real Meet link. |
| — | Bulk `/reorder` without UI | Keep the endpoint; add up/down buttons later (low value). |
| — | Business Pass button | Remove it until it exists. |
| B3 | Real double bookings found by the duplicate check | Decide per case: refund one client, keep the other. |

---

## 9. Not verified, and why

- **Everything on live:** migrations, RLS, `statement_timeout`, Storage policies, native bcrypt on Vercel, `vercel.json` headers, cold starts, SMTP delivery, real latency. There was no backup and no preview deployment, and live actions need your confirmation.
- **Razorpay success path:** no test keys.
- **`migrateDbJsonToSupabase.js` expert branch:** the test only covered two client accounts.
- **Admin desks other than the overview, and About/Blogs:** not re-opened in the browser today.
- **Expert idle measurement:** made with the tab forced to report "visible", because the browser pane was hidden. With the pane hidden, the real count was 0 calls.
- **Throughput:** varied with machine load (1,538 vs 618 rps).

FULLY FUNCTIONAL AND PRODUCTION READY: NO (blocking: B1 backup + pg_policies snapshot; B2 migrations 01–04 not applied on live; B3 duplicate slot/booking check on live; B4 wallet top-ups are not backed by real payments; B5 Vercel env vars incl. SMTP not set; B6 no preview deployment or smoke test)
DATABASE OPTIMIZED: 90/100
ALL DATA STORED IN SUPABASE: NO
