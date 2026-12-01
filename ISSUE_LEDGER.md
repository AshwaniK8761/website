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
| N4 (new) | `deleteBooking()` reported success even when nothing was saved | FIXED AND VERIFIED (locally) | Part 2 | Code path; admin delete is server-first; portals alert on failure | Client and expert still hide the row on that device |

## Regression runs

| Run | Suites | Fail-closed | CRUD | Load test | Money vs baseline |
|---|---|---|---|---|---|
| p0 (before Part 1) | 254/254 | 5/5 | 720/720 | correct | baseline recorded (17 checks) |
| p1 (after Part 1) | 281/281 | 5/5 | 720/720 | correct | IDENTICAL |
| p2 (after Part 2) | 296/296 | 5/5 | 720/720 (after the crud date fix) | correct | IDENTICAL |
| p3 (after Part 3) | 296/296 | 7/7 (2 new db.json checks) | 720/720 | correct | IDENTICAL |
