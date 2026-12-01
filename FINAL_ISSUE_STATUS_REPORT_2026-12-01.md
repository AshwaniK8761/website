# Final issue status report (1 Dec 2026, second pass)

Built from `ISSUE_LEDGER.md`. Payments were out of scope by your instruction: nothing in wallet top-up, deposit, withdraw, Razorpay or `/api/payment/verify` behaviour was changed. The money-flow snapshot proves this: 17 checks, identical before and after every part.

## 1. Environment tested

| Item | Value |
|---|---|
| Branch | `fix/pdf-workflow-parity`. Commits this pass: `2730ad5` (Part 1), `8b21fe8` (2), `755b52f` (3), `7b3ae84` (4), `f0e2606` (5), `efd1082` (6), `e20fe16` (7) and the commit with this report. Nothing pushed; `main` untouched. |
| Live Supabase | **Not touched.** Every live item is NOT VERIFIED. |
| Stack | Production build served by a Vercel-style proxy (port 5180) → `server.js`. The proxy now also sends the `vercel.json` headers. |
| Databases (local Postgres stand-ins) | 54401 functional; 54402 scale (20k users, 2k experts, 100k slots, 50k bookings, 200k notifications, 100k ledger rows); 54403 = the live-today schema (no migrations), used for fail-closed tests. |
| Browser | Built-in browser at 1280×800 and 375×812. |
| Regression runner | Runs on every part: all suites, fail-closed, `crud.mjs` (N=20), `loadtest2.mjs`, and a money-flow snapshot compared with a baseline recorded before Part 1. |

Regression after each part:

| Run | Suites | Fail-closed | CRUD | Load test | Money vs baseline |
|---|---|---|---|---|---|
| Before Part 1 | 254/254 | 5/5 | 720/720 | correct | baseline (17 checks) |
| After Part 1 | 281/281 | 5/5 | 720/720 | correct | IDENTICAL |
| After Part 2 | 296/296 | 5/5 | 720/720 | correct | IDENTICAL |
| After Part 3 | 296/296 | 7/7 | 720/720 | correct | IDENTICAL |
| After Part 4 | 296/296 | 7/7 | 720/720 | correct | IDENTICAL |
| Part 5, notifications partitioned | 296/296 | 7/7 | 720/720 | correct | IDENTICAL |
| **Final** | **296/296** | **7/7** | **720/720** | **correct** | **IDENTICAL** |

The final run also included:
- `ratelimit_check` 2/2 (it needs its own servers, so it runs separately);
- `test_notif_jobs` 10/10.

## 2. Issue-by-issue table

Statuses:
- **FIXED + VERIFIED** = fixed and verified locally.
- **FIXED, NOT ON LIVE** = fixed, not verified on live.
- **PARTLY**
- **NOT FIXED** (with reason)
- **DEFERRED: PAYMENTS**

### Blockers

| ID | Title | Status | What was done | Commit | Proof | Reason if not fully fixed |
|---|---|---|---|---|---|---|
| B1 | No backup / policy snapshot | NOT FIXED | Steps written | — | `LIVE_SUPABASE_STEPS.md` Step 0 | Needs owner action |
| B2 | Migrations not on live | NOT FIXED | Migrations 01–07 ready, each cycle-tested on both stand-ins; ordered steps with checks | 1 Dec + this pass | `LIVE_SUPABASE_STEPS.md` Step 2; checks A–E run on the stand-in | Needs live access (owner) |
| B3 | Duplicate slots/bookings on live | PARTLY | Migration 04 archives duplicate slots without a booking and creates the unique index; read-only checks written | 1 Dec | Scale data: 76,000 archived, index created | Real double bookings need owner decisions; live NOT VERIFIED |
| B4 | Wallet credit without payment | DEFERRED: PAYMENTS | Not changed (your instruction) | — | Money snapshot identical | Razorpay after domain purchase |
| B5 | Env vars (`SESSION_SECRET`, `ADMIN_EMAILS`, `SMTP_*`, `EMAIL_FROM`, `FRONTEND_URL`) | NOT FIXED | `FRONTEND_URL` now also drives CORS | — | `SETUP_CHECKLIST.md` §2 | Needs owner action |
| B6 | No preview deploy / smoke test | NOT FIXED | — | — | — | Needs owner action |
| B7 | db.json migration script | FIXED, NOT ON LIVE | Insert-only script re-verified, including the expert path | `755b52f` | Dry run 0 written; apply 3 (expert `verified=false`); re-run 0 | Live run is an owner step |

### High

| ID | Title | Status | What was done | Commit | Proof | Reason if not fully fixed |
|---|---|---|---|---|---|---|
| H1 | Shared KV readable | FIXED + VERIFIED | Per-owner rule (1 Dec); preferences added as an owner-only kind | 1 Dec, `8b21fe8` | `test_p3` 19/19, `test_part2` | — |
| H2 | Any user could notify any user | FIXED + VERIFIED | (1 Dec) | 1 Dec | `test_notif_abuse` 15/15 | — |
| H3 | Non-atomic money fallback | FIXED + VERIFIED | (1 Dec) | 1 Dec | `test_failclosed` 7/7 | — |
| H4 | Razorpay verify trusted the browser | PARTLY | Hardened 1 Dec; untouched this pass | 1 Dec | 401 / 503 / 400 checks | Payment success path needs Razorpay test keys (payments deferred) |
| H5 | db.json with personal data in git | PARTLY | Production never reads/writes db.json; 12-account reset list in git-ignored `private/`; SQL + git commands prepared | `755b52f` | `test_failclosed` (prod KV write 500, db.json unchanged) | Untrack + history purge need your yes (`docs/DB_JSON_CLEANUP.md` C, D) |
| H6 | Invented admin KPIs | FIXED + VERIFIED | (1 Dec) | 1 Dec | Browser | — |
| **H7** | Notification config, logs, schedules only in one browser | **FIXED + VERIFIED** | Config in `kv_settings`; scheduled sends table; reminders + schedules run in SQL (exactly once); log = notifications table; one-time import of an old browser's data | `2730ad5` | `test_notif_jobs` 10/10, `test_notif_admin` 17/17; browser: import, toggle saved, full wipe + re-login shows the same state | Live: migration 05 + pg_cron |
| H8 | No monitoring | NOT FIXED | `/api/health` gives 503 on DB/money problems; setup steps | `7b3ae84` | `docs/OPERATIONS.md` §1 | Needs an uptime-service account |
| H9 | Restore never tested | NOT FIXED | Drill steps | `7b3ae84` | `docs/OPERATIONS.md` §2 | Needs live backup |

### Medium

| ID | Title | Status | What was done | Commit | Proof | Reason if not fully fixed |
|---|---|---|---|---|---|---|
| M1 | Login CPU | FIXED, NOT ON LIVE | Native bcrypt (1 Dec) | 1 Dec | 10-concurrent p50 about 250 ms (was 1,354) | Native module on Vercel NOT VERIFIED |
| M2 | Main JS chunk | FIXED + VERIFIED | (1 Dec) | 1 Dec | Entry 289.6 kB (gzip 72.5); first load 810.8 kB (gzip 225.1) | — |
| M3 | Logo sizes | FIXED + VERIFIED | (1 Dec) | 1 Dec | −92.4 % | — |
| M4 | Expert idle traffic | FIXED + VERIFIED | (1 Dec) | 1 Dec | 8 calls/min | — |
| M5 | Browser downloaded all experts | FIXED + VERIFIED | (1 Dec) | 1 Dec | — | — |
| M6 | Mobile layout (client, expert) | FIXED + VERIFIED | (1 Dec) | 1 Dec | 375 px | — |
| M7 | Blocking `alert()` | FIXED + VERIFIED | (1 Dec) | 1 Dec | — | — |
| M8 | Business Pass button | FIXED + VERIFIED | Removed | `7b3ae84` | Browser | — |
| M9 | Accessibility | PARTLY | No text under 11 px (307 classes), slider labelled, global focus ring, Esc closes sign-in, e-mail field focused, wallet inputs named | `7b3ae84`, `e20fe16` | Browser: 0 tiny texts, labels present | No full focus trap in modals; colour contrast not audited |
| M10 | Duplicate requests after sign-in | FIXED + VERIFIED | Identical GETs within 1.5 s share one request; writes clear it | `7b3ae84` | Resource timing: bookings 3→1, project reviews 3→1, wallet 2→1 | — |
| M11 | Per-instance rate limits | FIXED, NOT ON LIVE | Optional Upstash store with in-memory fallback | `7b3ae84` | Two instances share the count (21st → 429); Upstash down → fallback | Needs a free Upstash account |
| M12 | CORS any origin; no CSP | PARTLY | CORS restricted; CSP report-only | `7b3ae84` | Foreign origin gets no CORS header; only CSP report = local `ws://127.0.0.1` | CSP enforcing only after a preview test (`docs/OPERATIONS.md` §4) |
| M13 | Token in localStorage | NOT FIXED | Mitigations and plan documented | — | `docs/OPERATIONS.md` §5 | Product decision: a cookie move needs CSRF work on every write |
| M14 | Retention jobs | FIXED, NOT ON LIVE | (1 Dec) + pg_cron steps | 1 Dec | — | Needs pg_cron on live |
| M15 | Expert delete 500 on Vercel | FIXED + VERIFIED | (1 Dec) | 1 Dec | — | — |
| M16 | Failing Supabase Auth call on login | FIXED + VERIFIED | App sign-in first, Supabase Auth as fallback | `7b3ae84` | Login suites pass | — |
| M17 | Flaky test dates | FIXED + VERIFIED | `freeDay()` in the harness (suites and crud) | harness | Stable runs | — |

### Low and decisions

| ID | Title | Status | What was done | Commit | Proof | Reason if not fully fixed |
|---|---|---|---|---|---|---|
| L1 | Reset page | FIXED + VERIFIED | Token-only reset; no e-mail field, tabs or role picker | `7b3ae84` | Reset 200, reuse 400, old password 401 | — |
| L2 | Payment status without session | FIXED + VERIFIED | Session required (the only payment-file change) | `7b3ae84` | — | — |
| L3 | Long domain list on mobile | FIXED + VERIFIED | One scrollable row on phones | `7b3ae84` | Browser | — |
| L4 | Third-party media | NOT FIXED | Hosts and steps listed | — | `docs/OPERATIONS.md` §6 | Owner action (download / re-host) |
| L5 / D7 | Boost toggle | FIXED + VERIFIED | Dropped (unused state removed) | `7b3ae84` | — | — |
| L6 / D8 | Call simulator | FIXED + VERIFIED | Unused modal deleted; Join opens the real Meet link | `7b3ae84` | — | — |
| L7 | `/reorder` without UI | NOT FIXED (kept by decision) | — | — | — | Low value |
| L8 | EROFS log noise | FIXED + VERIFIED | db.json dev-only in `domainHandler` | `755b52f` | — | — |
| D9 | Real payments | DEFERRED: PAYMENTS | — | — | — | After domain purchase |

### New issues found this pass

| ID | Title | Status | What was done | Commit | Proof |
|---|---|---|---|---|---|
| P2-a | Session Ops merged other users' local data | FIXED + VERIFIED | Server only; server-first delete | `8b21fe8` | Desk = server (34 / 33) |
| P2-b | Broadcast read/clear per browser | FIXED + VERIFIED | Migration 06 | `8b21fe8` | `test_part2` |
| P2-c | "Reviewed" flag only in the browser | FIXED + VERIFIED | Computed from the reviews table | `8b21fe8` | `test_part2` |
| P2-d | Notification preferences in the browser | FIXED + VERIFIED | Owner-only KV key | `8b21fe8` | `test_part2` |
| P2-e | Landing featured reviews from the admin's browser | FIXED + VERIFIED | Read from the server | `8b21fe8` | — |
| P2-f | Stale local bookings when the server had none | FIXED + VERIFIED | Server answer is the truth | `8b21fe8` | Wipe test identical |
| N1 | Bookings id filter regex broken (pre-existing) | FIXED + VERIFIED | — | `8b21fe8` | `test_part2` |
| N2 | Admin bookings capped at 200 | FIXED + VERIFIED | All pages loaded | `8b21fe8` | 18 → 34 completed |
| N3 | Invented landing testimonials | FIXED + VERIFIED | Honest empty state | `8b21fe8` | — |
| N4 | `deleteBooking()` false success | FIXED + VERIFIED | Real result; alerts on failure | `8b21fe8` | — |
| N5 | Wallet db.json mirrors, dead helper | FIXED + VERIFIED | Removed | `755b52f` | Money identical |
| N6 | Withdraw message says "transferred via NEFT/UPI" while the payout is simulated | DEFERRED: PAYMENTS | Not changed (payment flow) | — | Browser |
| N7 | 401 on every public page (caused by Parts 1–2) | FIXED + VERIFIED | Config/preference loads only when signed in | `e20fe16` | Signed-out pages: 0 console errors |
| N8 | Wallet modal inputs without names | FIXED + VERIFIED | `aria-label` only | `e20fe16` | — |
| P5-a | Domain counts linear | FIXED + VERIFIED | Migration 07 counter | `f0e2606` | Equivalence 0 mismatches; 0.5 ms |
| P5-b | No partitioning | FIXED, NOT ON LIVE | Migration 08 ready, not applied | `f0e2606` | Suites pass on the partitioned table; rollback keeps rows |
| P5-c | Extra review lookup | FIXED + VERIFIED | Only completed bookings | `f0e2606` | — |

## 3. Why some items are not fixed

- **B1, B2, B5, B6, H8, H9, L4:** each needs your account or live access. I must not run anything on live. Exact steps are in `LIVE_SUPABASE_STEPS.md`, `SETUP_CHECKLIST.md` and `docs/OPERATIONS.md`.
- **B3 (partly):** the safe duplicates are cleaned automatically. Two bookings on one slot means two paying clients, so a person must decide who keeps it and who is refunded.
- **H5 (partly):** untracking `db.json` and rewriting git history change the repository for everyone. You asked me to prepare and ask first. Commands: `docs/DB_JSON_CLEANUP.md` C and D.
- **M9 (partly):** a full focus trap in every modal and a colour-contrast audit are design work. They fit the UI/UX part (Part 8), if you want it.
- **M12 (partly):** an enforcing CSP that blocks something real would break pages silently. It stays report-only until you test a preview; promotion steps are in `docs/OPERATIONS.md` §4.
- **M13:** moving the session to an `httpOnly` cookie requires CSRF protection on every write. That is a deliberate product/security project, not a patch.
- **L7:** kept by the earlier recommendation (low value).
- **B4, D9, N6, H4 success path:** payments are deferred by you.

## 4. What is still required for a production-level website

### (a) Only you can do

1. Supabase backup + `pg_policies` snapshot (Step 0).
2. Run migrations 01–07 on live (Step 2), the pg_cron schedules (Step 3) and the checks (Steps 4–5).
3. Vercel env vars: `SESSION_SECRET`, `ADMIN_EMAILS`, `SMTP_HOST/PORT/USER/PASSWORD`, `EMAIL_FROM`, `FRONTEND_URL` (your domain). Optionally `UPSTASH_REDIS_REST_URL/TOKEN`. Leave `DEMO_MODE` and `RATE_LIMIT_SCALE` unset.
4. Preview deploy. Then I re-run the suites against the preview URL.
5. Smoke test on production (`SETUP_CHECKLIST.md` §4).
6. db.json account copy and the 12 forced password resets (`docs/DB_JSON_CLEANUP.md` A, B).
7. Decide the git untrack / history purge (C, D).
8. Uptime monitor and restore drill (`docs/OPERATIONS.md` §1, §2).
9. Buy the domain.

### (b) Payments (deferred)

- Today every wallet rupee is play money: any signed-in user can top up without paying (B4), and the withdraw message claims a real bank transfer (N6).
- **Risk of launching as-is:** none for real money if you never take real money. But users might believe balances or payouts are real.
- **Recommendation:** either launch as a clearly labelled beta ("demo wallet, no real money") or wire Razorpay first (create-order → Checkout → verify), then refuse self-credit in production.

### (c) Remaining engineering work (priority order)

1. Razorpay integration and self-credit refusal (after the domain).
2. Focus trap and contrast pass (with UI/UX).
3. `httpOnly`-cookie session (M13).
4. Shared cache store for the per-instance micro-caches (optional).

### (d) Go-live order

1. Backup + snapshot.
2. Read-only checks 1a–1d → send me the results.
3. Migrations 01 → 07, with each check.
4. pg_cron schedules.
5. Vercel env vars.
6. Preview deploy → I re-run everything against it → promote the CSP if clean.
7. db.json account copy + resets.
8. Production deploy.
9. Smoke test, uptime monitor.
10. Payments (later).

## 5. Database optimization score (same rubric)

| Area | Max | 1 Dec (first pass) | Now | Arithmetic |
|---|---|---|---|---|
| Query/index | 25 | 24 | **25** | +1: domain counts from a trigger-kept tally (18 rows for 2,015 experts), 0.5 ms vs 3.4–4.0 ms, proven equal |
| Integrity & concurrency | 20 | 20 | **20** | Unchanged; money snapshot identical through every part |
| Data-layer security | 20 | 19 | **19** | −1 kept: `statement_timeout` and Storage policies are verifiable only on real Supabase |
| Latency & throughput | 15 | 15 | **15** | Login p50 about 250 ms at 10 concurrent; reads p50 21–25 ms in the final load test |
| Frontend payload & requests | 10 | 9 | **10** | +1: sign-in duplicates removed (one request per endpoint) |
| Scalability | 10 | 8 | **9** | +1: partitioning implemented as a tested migration with a stated trigger point. −1 kept: per-instance micro-caches (only rate limits can be shared) |
| **Subtotal** | 100 | 95 | **98** | 25 + 20 + 19 + 15 + 10 + 9 |
| Live-vs-stand-in gap | | −5 | **−5** | Kept: nothing is applied or measured on live |
| **Total** | | 90 | **93** | |

**Points blocked by live access: 6** (the 5-point gap + 1 security point).

**Point not blocked by live: 1** (a shared cache store; needs an external service).

## 6. Where your data lives now

| Data | Where (this branch) |
|---|---|
| Users, password hashes, `token_version` | Supabase `users` (+ Supabase Auth) |
| Experts, KYC metadata | `experts`, `expert_documents` |
| KYC files, avatars | Supabase Storage `expert-documents` (private), `avatars` (public) |
| Slots | `expert_availability` (+ `expert_availability_archive`) |
| Bookings, reviewed flag, soft deletes, paid-out state | `bookings` + `reviews` |
| Wallet | `wallet_transactions` (truth) + `wallet_balances` (cache) |
| Notifications | `notifications`; per-user broadcast state `notification_reads` / `notification_clears` |
| Notification rules, templates, settings | `kv_settings` `admin_notification_*` |
| Scheduled sends, reminder history | `scheduled_notifications`, `notification_reminders_sent` |
| Notification preferences | `kv_settings` `notification_prefs_<e-mail>` |
| Reviews, blogs, categories, domains | `reviews`, `blogs`, `blog_categories`, `domains` (+ `expert_domain_tally`) |
| Platform fee, pricing audit | `platform_settings`, `pricing_audit_logs` |
| Project Reviews and their chats | `project_reviews` |
| Reset tokens | `password_reset_tokens` |
| Admin desk state (Session Ops) | Server data only (bookings) |

**Allowed outside Supabase, as you specified:**
- the signed session token in the browser;
- UI preferences (theme, wallpaper, chosen domain, current page);
- non-authoritative caches refreshed from the server;
- rate-limit/egress counters in server memory (or Upstash);
- third-party media;
- e-mail via your SMTP provider;
- Razorpay later.

**`db.json`:**
- Production never reads or writes it.
- Its accounts are copied by the insert-only script; its old test bookings, notifications and blogs are intentionally not copied.

**Answer: YES.** All business data in this branch is stored in Supabase (verified locally: full browser wipe + re-login shows identical data for client, expert-desk config and admin Session Ops). On the **live** site this becomes true once migrations 01–07 run, this branch is deployed, and the db.json accounts are copied. Today's live site still runs the old code.

Exporting your data is covered in `LIVE_SUPABASE_STEPS.md` (last section). Storage files must be exported separately.

## 7. New issues discovered during this pass, and how they were handled

- **Fixed (12):** P2-a…f, N1–N5, N7, N8.
- **Deferred under payments (1):** N6.
- **Introduced by my own changes and caught by the browser regression:** N7 (401 noise on public pages from Parts 1–2). Fixed and re-verified (0 console errors signed out).

Test-harness issues were found and fixed without changing app code:
- random-date collisions in p2, p7, p9, c3, micro, loadtest and crud;
- a stray `cat` in one of my scripts.

## 8. Not verified, and why

| Item | Why not |
|---|---|
| Everything on live (migrations, RLS, `statement_timeout`, Storage policies, pg_cron) | No live access by design |
| SMTP delivery | Not configured |
| Razorpay | Payments deferred; no test keys |
| Native bcrypt on Vercel | No deployment |
| Security headers and CSP on Vercel | Served and checked locally only, through the proxy |
| Upstash with a real account | Tested with a fake REST server |
| `extensions.crypt` in the force-reset SQL | Supabase-specific; not in the stand-in |
| KYC file upload in the browser | API suite `test_p12` only; file pickers were not driven in the browser |
| Client rating in the browser | API suite `test_p9` only |
| Colour contrast | Not audited |

Exercised in the browser this pass:
- sign-up;
- UI top-up (two of them);
- insufficient-funds refusal;
- UI booking;
- expert accept and Meet link (payout credited once, 85 %);
- withdraw;
- all 12 admin desks at both widths;
- About, Blogs, landing;
- the reset page;
- wipe + re-login checks for client and admin.

FULLY FUNCTIONAL AND PRODUCTION READY: NO (blocking: B1 backup + pg_policies snapshot; B2 migrations 01–07 and pg_cron not applied on live; B3 live duplicate check; B5 Vercel env vars incl. SMTP; B6 no preview deployment / smoke test. Deferred by owner: payments — B4 play-money wallet, N6 simulated-withdraw message, D9 Razorpay)
DATABASE OPTIMIZED: 93/100
ALL BUSINESS DATA STORED IN SUPABASE: YES
