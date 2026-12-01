# Final Verification Report (1 Dec 2026)

## 1. Environment tested

| Item | Value |
|---|---|
| Branch / commit | `fix/pdf-workflow-parity` @ `4fed4de`, plus the commit holding this report. `main` untouched, nothing pushed. |
| Live Supabase | **Not touched.** On 1 Dec you confirmed: no backup taken yet, migrations 01–03 **not applied**, no preview deployment, Vercel env vars not set. Every live item below is therefore **NOT VERIFIED (live)**. |
| Production-style stack (local) | `vite build` → static `dist/`, plus `/api/*` → `server.js` through a Vercel-style proxy (`vercel-sim.mjs`, port 5180), with `db.json` read-only. |
| Dev server | `npm run dev` was checked on 27 Nov (same API, suites pass). It was not re-run today. |
| Database | Local Postgres stand-in (PGlite + PostgREST/Auth/Storage subset):<br>• Functional data on port 54401.<br>• Scale data on 54402: 20k users, 2k experts, 100k slots, 50k bookings, 200k notifications, 100k wallet transactions, with migrations 01–03 applied. |
| Browser | Claude's built-in browser driving the production-style stack. Client, expert and admin sessions were exercised one at a time. |
| Dates | Tests and measurements were re-run today (1 Dec). Where a row cites 27 Nov, that browser evidence is from the previous session and the API suites re-confirmed it today. |

## 2. All 68 audit rows

**Test suites re-run today: 15 suites, 231/231 checks pass.**

| Suite | Checks |
|---|---|
| p2 | 13 |
| p3 | 11 |
| p5 | 30 |
| p7 | 25 |
| p9 | 20 |
| p10 | 17 |
| p12 | 16 |
| pr | 23 |
| p17 | 20 |
| p18 | 11 |
| p20 | 13 |
| micro | 5 |
| c3 (new) | 7 |
| demo (new) | 3 + 6 + 3 |
| rls | 17 |

**Other runs today:**
- `crud.mjs`: 720/720 operations.
- `loadtest2.mjs`: all correctness checks hold.

**Status codes used in the table:**
- **Before**: the 27 Nov Final Fix Report status.
- **Local result**: PASS / FAIL / NV, from today's work.
- **Live**: always NV, since nothing ran on live.

| # | Section | Before | Local result | Evidence (today unless dated) | Commit |
|---|---|---|---|---|---|
| 1 | Switch Summary | Dev. | PASS + Dev. | PDF file names now resolve: `src/supabaseService.ts` (`supabaseDB`) and `server/supabaseHandler.js`. Event aliases `supabase_*` relay. Remaining deviation: no 1.5 s `/api/db` polling and a different auth model (see §4). | 4fed4de |
| 2 | 1. System Overview | Dev. | PASS + Dev. | As row 1. | 4fed4de |
| 3 | 2. Architecture | Dev. | PASS + Dev. | KV in table (p3 11/11); atomic RPCs; RLS. Deviation: no `/api/db` poll. | — |
| 4 | 3. Routing / roles / session | Fixed | PASS | p5 30/30 (`admin-logout` revokes). Browser: `/client` without session → login; admin URL by a signed-in client → `/client`. | 2f6b0c4 |
| 5 | 4.1 Client registration | Dev. | PASS + Dev. | 409 duplicate, `last_login` (p5). Sample ₹25,000 wallet now exists in **DEMO_MODE only** (demo 6/6; production guard 3/3). Production stays ₹0 (§4). | a044ba3 |
| 6 | 4.2 Expert registration | Fixed | PASS | p12, p20 (register expert, hidden until approved). | — |
| 7 | 4.3 Login | Fixed | PASS | p5: 404/401, legacy upgrade, `last_login`. Browser sign-in for client, expert and admin. | — |
| 8 | 4.4 Admin sign-in | Dev. | PASS + Dev. | p5; browser admin sign-in. Deviation: allow-list + signed session instead of `admin_credentials` / `adm_` (§4). | — |
| 9 | 4.5 Password flows | Fixed | **PASS (new UI)** | Browser: "Forgot password?" → request → set new password; reset from the `/reset-password?token=` link; change-password in the profile modal. Old password 401, reused token refused, session kept. SMTP delivery **NV** (no SMTP). | 3db29a9 |
| 10 | 5.1 Landing page | Fixed | PASS | p10 broadcast across visitors; spotlight (27 Nov browser); landing renders. | — |
| 11 | 5.2 Profile modal & booking entry | Yes | PASS | p2 checkout; CRUD bookings 20/20. | — |
| 12 | 5.3 AI chatbot | Yes | PASS | Browser 27 Nov: ranked verified experts. Code unchanged since. | — |
| 13 | 5.4 About & Blogs | Yes | PASS | Browser: public blogs list updates on publish/unpublish (11 → 10 → 11). | — |
| 14 | 6.1 Client layout | Yes | PASS | Browser: portal, wallet, Edit Profile. | — |
| 15 | 6.2 Wallet top-up | Yes | PASS | Load test: the same top-up sent 5× credits ₹500 once. | — |
| 16 | 6.3 Hourly booking | Fixed | PASS | Load test: 25 clients on one slot → 1 success, 24 × 409. p2 double-click. | — |
| 17 | 6.4 Session life-cycle (client) | Fixed | PASS + note | p9 rating → moderation → admin notified. Browser: soft-delete removes the booking (server `deleted_by_client = true`). Join opens the Meet URL. **Note:** the teleconsult simulator modal exists in code but has never been opened by any screen (whole git history); see §4. | — |
| 18 | 6.5 Project Review request | NV→Yes | PASS | `test_pr`: escrow, duplicate → 409, identity from the session. | — |
| 19 | 7.1 Expert layout | Yes | PASS | Browser: expert portal; idle traffic measured (§6). | — |
| 20 | 7.2 KYC (expert) | Fixed | PASS | p12 16/16 (upload → Storage + table → queue). | — |
| 21 | 7.3 Availability manager | Fixed | PASS | p7 25/25 (BOOKED → 409, batch/cancel); CRUD 20/20. | — |
| 22 | 7.4 Expert hourly loop | Fixed | **PASS (fixed)** | p17 transitions + Meet-link validation; payout once. **New:** decline now refunds the client and frees the slot (c3 7/7). | 5dc9321 |
| 23 | 7.5 Expert PR desk | Fixed | PASS | Pricing audit rows (p20, CRUD `pricing_audit_logs` 20/20). | — |
| 24 | 7.6 Expert reviews | Fixed | PASS | p9 20/20. | — |
| 25 | 8. Project Review lifecycle | NV→Yes | PASS | `test_pr` 23/23. Load test: complete-review ×5 in parallel pays once. | — |
| 26 | 9.1 KPI desk | Yes | PASS | Browser: Overview desk renders with charts. | — |
| 27 | 9.2 KYC desk | Fixed+Dev. | **PASS** | Approve/reject/demote (p12). "Re-seed Sample Applicants" now:<br>• **DEMO_MODE:** 3 `[DEMO]` applicants in the queue (browser, idempotent).<br>• **Otherwise:** reloads the real queue and says so.<br>Before, it emptied a local list and showed a false message. | a044ba3 |
| 28 | 9.3 Rates & markups | Yes | PASS | p20 / p15 audit; desk renders. | — |
| 29 | 9.4 Landing spotlight | Fixed | PASS | 27 Nov browser; code unchanged. | — |
| 30 | 9.5 Reviews moderation | Fixed | PASS | p9. | — |
| 31 | 9.6 Session Ops | Fixed+Dev. | PASS + Dev. | Payout 85 %, credited once (load test; DB check: 0 bookings paid twice). Deviation: single credit (§4). | — |
| 32 | 9.7 Notification management | Fixed | PASS | Browser:<br>• Rules toggle (15 → 14 → 15) and rule editor save.<br>• Template edit and save.<br>• Send now (stored as an all-users broadcast).<br>• Schedule → "queued", then cancel (1 → 0).<br>• Logs 5 → 8; settings save.<br>Empty send is blocked by required fields (browser message, not `alert()`). | — |
| 33 | 9.8 Diagnostics | Fixed | PASS | Shows the project URL with the key masked and tests the connection, which is what the PDF says. | — |
| 34 | 9.9 Expertise fields | Yes | PASS | CRUD domains 20/20; anonymous write → 401 (20/20). | — |
| 35 | 9.10 Admin availability | NV | **PASS (fixed)** | It was broken: the desk showed 0 slots in any fresh browser. Now browser: 86 slots; pick Expert One; add / disable / delete a slot; totals 86 → 87 → 86. | 48cc077 |
| 36 | 9.11 Project Review OPS | Fixed | PASS | Fee audit; `platform_fee_updated` (27 Nov browser); p20 platform-fee alias. | — |
| 37 | 9.12 Blogs desk | NV | **PASS** | Browser:<br>• Feature toggle (public featured).<br>• Unpublish/publish (11 → 10 → 11).<br>• Category add/delete.<br>• Force-delete: 400 "used by 1 article" → force → article becomes "Uncategorized".<br>• Display-order saved and honoured by the public sort.<br>Note: the bulk `/reorder` endpoint has no UI caller; ordering is done through the display-order field. | — |
| 38 | 10. Notification system | Fixed | PASS | p10 17/17; fan-out to 50 inboxes 50/50. | — |
| 39 | 11. Money flow | Fixed | PASS | Load test: no overdraft (10/20 debits, balance 0), no duplicate credit, payout once. DB: 0 duplicate idempotency keys, 0 double payouts. 1 negative account = the 26 Nov **pre-fix** baseline run (16:43, no keys), kept as evidence. | — |
| 40 | 12. API reference | Fixed | PASS | p20 13/13; `/api/db` → 404 (p18). | — |
| 41 | 13. Database tables | Fixed | PASS (local) | Migrations 01–03: apply, re-apply, roll back and re-apply on a fresh database (27 Nov). Today: 02 re-applied with `close_booking` on both stand-ins. | 5dc9321 |
| 44 | 16. Global shell | Fixed | PASS | Event aliases; Supabase setup modal. | — |
| 45 | 17. Public small interactions | Fixed | PASS | Browser: newsletter validates ("valid email") and shows success, with **no network call**, exactly as PDF [sim]. | — |
| 46 | 18. Sign-up / sign-in form | Fixed | PASS | Bio field, alerts (27 Nov); "Forgot password?" link added. | 3db29a9 |
| 47 | 19. Bell & desk controls | NV | **PASS (fixed)**, retry NV | Browser:<br>• Open/close (click outside closes).<br>• Filters: All / Unread / Meetings (= PDF "Sessions") / Broadcasts (= "Announcements").<br>• Preferences toggle and save.<br>• Mark all read (Unread 45 → 0).<br>• Item click marks it read.<br>• **Clear all fixed:** 4 broadcasts stayed (shared rows); now 4 → 0, and newer broadcasts still arrive.<br>**NV:** retry (no failed delivery exists to retry), toast (not observed). | 236b2cc |
| 48 | 20. Client small workflows | Fixed | PASS | Join → Meet URL; remove → soft delete; edit profile saves (PDF C4 says state-only: deviation kept); change password added. | 3db29a9 |
| 49 | 21. Expert small workflows | Fixed | PASS | Browser: Withdraw → balance ₹22,220 → ₹0, ledger DEBIT "Bank payout (simulated)", PDF message shown. | — |
| 50 | 22. Document viewer | Fixed | PASS | p12; 27 Nov browser (3 PDFs, placeholder). | — |
| 51 | 23. PR workspace forms | Yes | PASS | `test_pr`. | — |
| 52 | 24. Availability rules | Fixed | PASS | p7; browser admin desk validation (start = end rejected). | — |
| 53 | 25. Admin small workflows | Fixed | PASS | Rows 27–37. | — |
| 54 | 26. Hourly status table | Yes | PASS | p17 (invalid transition → 409; client may only cancel). | — |
| 55 | 27. Corrections C1–C7 | Dev. | **PASS + 2 notes** | **C1** fixed (row 9). **C3** fixed (refund + slot release). **C5** newsletter = PDF sim. **C6** withdraw = PDF + ledger. **C7** remove = no refund, matches. **C4** profile saves (Dev.). **C2** the boost toggle is never rendered (only a state variable exists, in all history); PDF says it has no effect (§4). | 5dc9321, 3db29a9 |
| 56 | E1 Expert onboarding & KYC | Fixed | PASS | Rows 6, 20, 27. | — |
| 57 | E2 Client sign-up & login | Dev. | PASS + Dev. | Row 5. | a044ba3 |
| 58 | E3 Wallet top-up | Yes | PASS | Row 15. | — |
| 59 | E4 Hourly booking | Fixed | PASS | Row 16. | — |
| 60 | E5 Expert handles booking | Fixed | **PASS (fixed)** | Row 22: decline refunds once (c3). | 5dc9321 |
| 61 | E6 Rating & moderation | Fixed | PASS | p9. | — |
| 62 | E7 Admin payout | Fixed | PASS | Row 31. | — |
| 63 | E8 Project Review E2E | NV→Yes | PASS | `test_pr`. | — |
| 64 | E9 Availability E2E | Fixed | PASS | Rows 21, 35. | 48cc077 |
| 65 | E10 Notification dispatch | Fixed | PASS | p10; browser send / schedule. | — |
| 66 | E11 Pricing & landing control | Fixed | PASS | Rows 28, 29. | — |
| 67 | E12 Blog publishing | NV | **PASS** | Row 37. | — |
| 68 | E13 Admin first sign-in | Dev. | PASS + Dev. | Row 8. | — |
| 69 | App. A Setup checklist | Fixed | PASS | `.env.example` (now also `DEMO_MODE`), `SETUP_CHECKLIST.md`. | a044ba3 |
| 70 | App. B Starter SQL | Fixed | PASS (local) | Migrations 01–03. | — |

**Local totals (68 rows):**

| Result | Rows |
|---|---|
| PASS | 60 |
| PASS with an open deviation | 8 (rows 1, 2, 3, 5, 8, 55, 57, 68; row 31 passes with a deviation note; all in §4) |
| FAIL | 0 |

**Not verified:**
- Live: all 68 rows.
- SMTP delivery (row 9).
- Bell retry and toast (row 47).

## 3. Fixed in this session (each re-tested after the fix)

| Commit | What | Proof |
|---|---|---|
| 5dc9321 | Hourly decline/cancel refunds the client **once** and frees the slot (`close_booking()` in migration 02). Refused after the expert payout. (PDF C3 known gap: money stayed deducted, slot stayed BOOKED.) | `test_c3` 7/7: 3 parallel declines refund once; cancel refunds; post-payout cancel 409. p2/p7/p9/p17 still pass. |
| 3db29a9 | Forgot-password, reset-from-link and change-password screens (PDF C1: endpoints had no UI). | Browser: both reset paths, change password; old password 401; reused token refused. |
| 48cc077 | Admin availability desk loaded slots from browser-local cache, so it showed 0 slots. Now reads `/api/availability?from=` and refreshes after edits. | Browser: 86 slots; add / disable / delete for a picked expert. |
| 236b2cc | Bell "Clear all" left shared broadcasts. Now hides items cleared by this user; new ones still arrive. | Browser: 4 → 0, then a new broadcast → 1. |
| a044ba3 | Opt-in `DEMO_MODE` (never when `NODE_ENV`/`VERCEL_ENV` = production): labelled ₹25,000 demo credit and `[DEMO]` sample applicants. Re-seed button now honest. | `test_demo`: off 3/3, on 6/6, production guard 3/3; browser alert and queue. |
| 4fed4de | PDF file names as one-line aliases (`supabaseService.ts`, `supabaseHandler.js`). | Module loads (`typeof default === 'function'`), `tsc -b` 0. |

## 4. Remaining deviations — owner decisions required

| # | PDF behaviour | Kept now | Why not the PDF | Recommendation |
|---|---|---|---|---|
| D1 (rows 5, 57) | Every signup gets ₹25,000 | ₹0 in production; ₹25,000 only in `DEMO_MODE` | Free money for anyone who signs up | Keep. Use `DEMO_MODE` on a demo/preview deployment only. |
| D2 (rows 8, 68) | `admin_credentials` first-password, `adm_` token | `ADMIN_EMAILS` + bcrypt + signed session with revocation | Weaker admin authentication | Keep. |
| D3 (row 31) | Expert credited at Meet link **and** at Disburse | Credited once (whichever comes first) | Pays experts twice | Keep. |
| D4 (rows 1–3) | `/api/db` polled every 1.5 s | Removed; targeted APIs + `since` cursors | It returned password hashes and caused the egress incident | Keep. |
| D5 (row 9) | Reset token shown on screen | Sent by e-mail only (shown only in local dev without SMTP) | Anyone could reset any account | Keep, and **configure SMTP**. |
| D6 (row 55, C4) | Client profile edit is state-only | Saved to the server | Saving is what users expect | Keep. |
| D7 (row 55, C2) | Boost toggle (visual only, "no business effect" per PDF) | No toggle is rendered (true in all history) | A control that does nothing misleads | Decide: give boost a real meaning (e.g. ranking), or drop it from the PDF. |
| D8 (row 17) | Join opens the teleconsult simulator when there is no Meet link | Join appears only once a Meet link exists and opens it; the simulator modal is never opened (all history) | Inventing a new entry point was out of scope | Decide: add a "practice call room" entry, or delete the unused modal. |
| — (row 37) | Drag-style reorder | Ordering via the display-order field; `/api/admin/blogs/reorder` exists but has no UI | Works, just not drag-and-drop | Optional: add up/down buttons calling `/reorder`. |

## 5. Known limits that remain

1. **Shared KV read access.** Any signed-in user can read non-`admin_` KV keys. The client/expert queues are shared by design; fixing it needs a per-owner data model.
2. **Notification spam.** Any signed-in user can send a notification to any user (rate-limited to 120/min, `*` broadcasts admin-only).
3. **Login is CPU-bound.** bcryptjs runs in pure JS: about 300 ms alone, **1.35 s p50 with 10 concurrent sign-ins** today (3.3 s at baseline).
4. **`db.json`-only accounts can no longer sign in** until `scripts/migrateDbJsonToSupabase.js` is run.
5. **Unique slot index is skipped when duplicate slots exist.** Migration 01 prints a NOTICE. The synthetic scale data had 24,001 duplicate groups; check live's NOTICE output.
6. **Without migration 02,** the server falls back to non-atomic legacy money paths. **Live runs that today.**
7. **Per-instance caches** (micro-cache, memo, egress counters). The CDN headers do most of the work on Vercel.
8. **Logo PNGs** are 107–270 kB each (WebP would save about 80 %).

## 6. Database optimization score: **77 / 100**

Measured today on the stand-in, scale data where relevant. **None of this is measured on live**, and live currently runs the pre-migration schema (old, non-atomic paths and Seq Scans: 202 ms wallet balance at 100k rows).

| Area | Max | Score | Arithmetic and evidence |
|---|---|---|---|
| Query/index efficiency (hot paths) | 25 | **23** | All hot paths use indexes, 0.04–0.55 ms (EXPLAIN on 100k rows): wallet history 0.06 ms, client bookings 0.11 ms, notifications 0.05–0.06 ms, slots 0.28–0.50 ms, expert list 0.55 ms, wallet balance 0.46–0.85 ms. Seq Scans only on 3/11/12-row tables. **−1:** domain counts read all 2,015 experts (1.15 ms; grows linearly). **−1:** balance is summed per call (no materialized balance). |
| Data integrity & concurrency | 20 | **18** | Atomic + idempotent money RPCs, refund (new), payout once, `uq_bookings_active_slot`, `uq_wallet_tx_idempotency`, `uq_bookings_idempotency`. Load test: 1/25 slot race, 10/20 debits, top-up once, payout once; DB 0 duplicate keys. **−1:** `uq_availability_slot` is skipped when duplicate slots exist. **−1:** a legacy non-atomic fallback runs if migration 02 is missing. |
| Data-layer security | 20 | **16** | RLS on 16/16 tables, 7 policies, column grants (`rls` 17/17). Money RPCs not executable by anon/authenticated (checked `has_function_privilege`). No phone/document/booker leaks (p18). **−2:** shared KV readable by any signed-in user. **−1:** any user can notify any user. **−1:** `statement_timeout` and Storage policies only harness-verified (no `authenticator` role or real Storage locally). |
| API latency & throughput | 15 | **12** | 1,500-read bursts: 1,185–1,680 rps, p50 16–17 ms, 0 % errors. Mixed 600 reads: 555 rps, p50 44 ms. 14/16 endpoints faster than baseline (e.g. reviews 2,150 → 2.7 ms, KYC queue 741 → 19 ms). **−3:** login 1.35 s p50 at 10 concurrent (CPU-bound bcryptjs). |
| Frontend payload & requests | 10 | **6** | Main chunk 1,104.6 kB (gzip 301 kB), down from 2,020.6 kB; 17 chunks; CDN/ETag/micro-cache. **−2:** the main chunk is still over 1 MB. **−1:** images not optimized. **−1:** expert idle 12 calls/min, including 1 direct RPC that falls back with 404 without the optional egress SQL. |
| Scalability readiness | 10 | **7** | Retention/partition plan, keyset paging, egress guard fixed, stale-if-error. **−2:** retention jobs and partitioning are planned, not implemented. **−1:** caches are per instance. |
| **Subtotal** | 100 | **82** | |
| **Live vs stand-in gap** | | **−5** | Nothing measured on live; the migrations that make these numbers true are not applied there. |
| **Total** | | **77** | |

**Other numbers:**
- Bundle 1,104.6 kB (gzip 301 kB) vs 2,020.6 kB (gzip 538 kB) at baseline.
- Expert idle 12 calls/min vs 13 at baseline.
- CRUD 720/720 across 11 tables.

## 7. Go-live checklist status

| Step | Status |
|---|---|
| 0. Backup + saved `pg_policies` output | **Not done** (you confirmed) |
| 1–3. Migrations 01 → 02 → 03 on live | **Not applied.** Ready locally: idempotent, rollback files, 02 now includes `close_booking`. |
| `SESSION_SECRET`, `ADMIN_EMAILS` | **Not set** |
| `SMTP_*`, `EMAIL_FROM`, `FRONTEND_URL` | **Not set.** Password reset e-mails cannot be sent in production. |
| `RATE_LIMIT_SCALE` unset; `DEMO_MODE` unset on production | To confirm when setting env vars |
| `SUPABASE_SERVICE_ROLE_KEY` never in `VITE_*` | Code: the browser bundle uses only `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`. Vercel values not checked (no access). |
| `db.json`-only accounts migrated | **Not done** |
| Deploy branch (preview, then production) | **Not done** |
| Live smoke test (`SETUP_CHECKLIST.md` §4) | **Not run** (no deployment) |

## 8. Verdict

Blocking items, and what turns this into YES:

1. Take the Supabase backup and save the `pg_policies` output. Then, after your yes, run migrations 01 → 02 → 03 on live and check each NOTICE.
2. Set `SESSION_SECRET`, `ADMIN_EMAILS`, SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`) and `FRONTEND_URL` in Vercel. Leave `RATE_LIMIT_SCALE` and `DEMO_MODE` unset.
3. Deploy the branch to a Vercel preview, re-run this verification against the preview URL, then run the 5-minute smoke test on production.
4. Run `scripts/migrateDbJsonToSupabase.js` for `db.json`-only accounts.
5. Decide D7 (boost) and D8 (call simulator). These are not blockers for correctness.

FULLY FUNCTIONAL AND READY: NO
DATABASE OPTIMIZED: 77/100
