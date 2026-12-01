# Issue ledger (from PRODUCTION_READINESS_REPORT.md, 1 Dec 2026)

Updated after every part. Statuses:
- FIXED AND VERIFIED (locally)
- FIXED, NOT VERIFIED ON LIVE
- PARTLY FIXED
- NOT FIXED
- DEFERRED BY OWNER: PAYMENTS

The regression runner is `regress.sh`, kept in the test harness (session scratchpad, not in the repo). It runs all suites, fail-closed, `crud.mjs` (N=20) and `loadtest2.mjs`, and compares a money-flow snapshot with the baseline recorded before Part 1.

| ID | Title | Status | Commit | Evidence | Note |
|---|---|---|---|---|---|
| H7 | Notification rules/templates/settings/logs/schedules in one browser | FIXED AND VERIFIED (locally) | Part 1 | `test_notif_jobs` 10/10, `test_notif_admin` 17/17; browser: legacy import, toggle saved, full wipe + re-login shows same state | Live: migration 05 + pg_cron needed |
| M17 | Flaky test dates | FIXED AND VERIFIED (locally) | harness only | `freeDay.mjs`: p2/p7/p9/c3/micro/loadtest/crud pick the first free day | Test harness, not app code |
| P2-a | Session Ops merged bookings from other users' localStorage, local paid-out list, local delete list | FIXED AND VERIFIED (locally) | Part 2 | Browser: wipe + re-login; desk = server (34 completed, 33 Disburse = 34 − 1 paid) | `admin_paid_out_sessions` / `admin_deleted_sessions` no longer used; delete is server-first |
| P2-b | Broadcast read / "clear all" kept per browser | FIXED AND VERIFIED (locally) | Part 2 | `test_part2` (A read ≠ B; A clear hides only for A; newer still arrives) | Migration 06 |
| P2-c | "Reviewed" flag only in the client's browser | FIXED AND VERIFIED (locally) | Part 2 | `test_part2`: flag from the reviews table | — |
| P2-d | Notification preferences only in the browser | FIXED AND VERIFIED (locally) | Part 2 | `test_part2`: owner read/write; others 403 | kv `notification_prefs_<e-mail>` |
| P2-e | Landing featured reviews read from the admin's browser | FIXED AND VERIFIED (locally) | Part 2 | `/api/reviews?featured=1` | — |
| P2-f | Client list showed stale local bookings when the server had none | FIXED AND VERIFIED (locally) | Part 2 | Browser: wipe + re-login identical (₹12,000, 20 sessions) | — |
| N1 (new) | `GET /api/bookings` id filter regex lost its backslash (pre-existing) | FIXED AND VERIFIED (locally) | Part 2 | `test_part2`: booking found by client_id | — |
| N2 (new) | Admin Session Ops loaded only the newest 200 bookings | FIXED AND VERIFIED (locally) | Part 2 | 18 → 34 completed shown (server: 34) | Pages up to 5,000 (shortcut noted in code) |
| N3 (new) | Landing showed 3 invented testimonials | FIXED AND VERIFIED (locally) | Part 2 | Honest empty state until a real review is featured | — |
| B7 | db.json migration script | FIXED, NOT VERIFIED ON LIVE | Part 3 | Stand-in: dry run writes 0; apply inserts 3 (1 expert, verified=false, linked); re-run inserts 0; hash-less account gets an unusable hash and is listed | Live run is an owner step (`docs/DB_JSON_CLEANUP.md` A) |
| H5 | db.json with personal data tracked in git | PARTLY FIXED | Part 3 | Production never reads/writes db.json (`test_failclosed` 7/7); force-reset list of 12 in git-ignored `private/`; SQL + git steps written | Untrack + history purge NOT run: needs owner's yes (`docs/DB_JSON_CLEANUP.md` C, D) |
| L8 | domainHandler EROFS log noise on Vercel | FIXED AND VERIFIED (locally) | Part 3 | db.json reads/writes are dev-only in `domainHandler.js` and `server.js` | Vercel itself NOT VERIFIED |
| N5 (new) | Wallet "db.json mirror" writes and a dead db.json bookings helper | FIXED AND VERIFIED (locally) | Part 3 | Removed; money snapshot IDENTICAL | — |
| M10 | Duplicate requests after client sign-in | FIXED AND VERIFIED (locally) | Part 4 | Browser, resource timing after sign-in: bookings 3→1, project-reviews 3→1, wallet 2→1, kv 1 | Identical GETs within 1.5 s share one request; writes clear it |
| M12 | CORS open to any origin; no CSP | PARTLY FIXED | Part 4 | CORS: own origin allowed, `evil.example` gets no CORS header; CSP report-only served (local proxy reads vercel.json): only report = local `ws://127.0.0.1` | CSP is report-only on purpose; enforcing after preview test (`docs/OPERATIONS.md` §4). Live NOT VERIFIED |
| M16 | Failing Supabase Auth call on every app login | FIXED AND VERIFIED (locally) | Part 4 | App login first; Supabase Auth only as fallback; login suites pass | — |
| L2 | `/api/payment/status/:orderId` without session | FIXED AND VERIFIED (locally) | Part 4 | requireCaller added; no other payment change | — |
| L1 | Reset page asked for e-mail; showed role picker and tabs | FIXED AND VERIFIED (locally) | Part 4 | Token-only reset 200, reuse 400, old password 401; e-mail field, tabs and role picker hidden on the reset screen | E-mail never put in the link (privacy) |
| M9 | Accessibility leftovers | PARTLY FIXED | Part 4 | 307 9–10 px texts → 11 px (0 left, browser); slider labelled; global focus ring; Esc closes sign-in; e-mail field focused on open | No full focus trap in modals; contrast not audited |
| M11 | Per-instance rate limits | FIXED, NOT VERIFIED ON LIVE | Part 4 | Optional Upstash REST store: 2 instances + fake Upstash → 21st request 429 on the other instance; Upstash down → in-memory fallback | Needs a free Upstash account (`docs/OPERATIONS.md` §3) |
| M8 | Business Pass button | FIXED AND VERIFIED (locally) | Part 4 | Button removed (browser) | — |
| L5 / D7 | Boost toggle | FIXED AND VERIFIED (locally) | Part 4 | Unused state removed; never rendered | Recommendation applied: dropped |
| L6 / D8 | Unused call-simulator modal | FIXED AND VERIFIED (locally) | Part 4 | 129-line modal deleted; Join opens the real Meet link | — |
| L7 | `/reorder` endpoint without UI | NOT FIXED (kept by decision) | — | Endpoint kept; ordering via display-order field works | Low value |
| L3 | Long domain list on mobile | FIXED AND VERIFIED (locally) | Part 4 | Mobile: one scrollable row (38 px tall); desktop unchanged | — |
| M13 | Session token in localStorage | NOT FIXED (needs product decision) | — | Mitigations + plan in `docs/OPERATIONS.md` §5 | Cookie move = CSRF work on every write |
| L4 | Third-party media | NOT FIXED (needs owner action) | — | Hosts and steps in `docs/OPERATIONS.md` §6 | — |
| H8 | No monitoring | NOT FIXED (needs owner action) | — | `/api/health` gives 503 on DB/money problems; setup steps in `docs/OPERATIONS.md` §1 | Needs an uptime-service account |
| H9 | Restore never tested | NOT FIXED (needs owner action) | — | Drill steps in `docs/OPERATIONS.md` §2 | Needs live backup |
| P5-a | Domain counts still a linear scan of experts | FIXED AND VERIFIED (locally) | Part 5 | Migration 07: trigger-kept tally (18 rows for 2,015 experts); equivalent to the old function after insert / update / rename / delete on both stand-ins; 3.4–4.0 ms → 0.5–0.66 ms | Live NOT VERIFIED |
| P5-b | Notifications not partitioned | FIXED, NOT VERIFIED ON LIVE (ready, deliberately not applied) | Part 5 | Migration 08: apply / re-apply / rollback / re-apply on both stand-ins; 200,105 rows kept; full regression passes ON the partitioned table; rollback keeps rows written meanwhile | Apply only past ~5M rows / ~2 GB |
| P5-c | `GET /api/bookings` extra review lookup (from Part 2) | FIXED AND VERIFIED (locally) | Part 5 | Lookup limited to completed bookings; `test_part2` 15/15 | — |
| N6 (new) | Withdraw message claims a real NEFT/UPI transfer (payout is simulated) | DEFERRED BY OWNER: PAYMENTS | — | Browser, Part 7 | Payment flow: not changed |
| N7 (new) | 401 on every public page (caused by Parts 1–2) | FIXED AND VERIFIED (locally) | Part 7 | Signed-out landing / About / Blogs / login: 0 console errors | — |
| N8 (new) | Wallet modal inputs without accessible names | FIXED AND VERIFIED (locally) | Part 7 | `aria-label` only | No payment behaviour change |
| N4 (new) | `deleteBooking()` reported success even when nothing was saved | FIXED AND VERIFIED (locally) | Part 2 | Code path; admin delete is server-first; portals alert on failure | Client and expert still hide the row on that device |

## Regression runs

| Run | Suites | Fail-closed | CRUD | Load test | Money vs baseline |
|---|---|---|---|---|---|
| p0 (before Part 1) | 254/254 | 5/5 | 720/720 | correct | baseline recorded (17 checks) |
| p1 (after Part 1) | 281/281 | 5/5 | 720/720 | correct | IDENTICAL |
| p2 (after Part 2) | 296/296 | 5/5 | 720/720 (after the crud date fix) | correct | IDENTICAL |
| p3 (after Part 3) | 296/296 | 7/7 (2 new db.json checks) | 720/720 | correct | IDENTICAL |
| p5-partitioned (notifications partitioned) | 296/296 | 7/7 | 720/720 | correct | IDENTICAL |
| p5 (after Part 5, partitioning rolled back) | 296/296 | 7/7 | 720/720 | correct | IDENTICAL |
| final (after Part 7) | 296/296 (+ `ratelimit_check` 2/2, `notif_jobs` 10/10) | 7/7 | 720/720 | correct | IDENTICAL |
| p4 (after Part 4) | 296/296 (+ `ratelimit_check` 2/2 run separately) | 7/7 | 720/720 | correct | IDENTICAL |

The complete issue-by-issue table (every ID from the 1 Dec report) is in `FINAL_ISSUE_STATUS_REPORT_2026-12-01.md`.
