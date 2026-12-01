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
| M17 | Flaky test dates | FIXED AND VERIFIED (locally) | harness only | `freeDay.mjs`: p2/p7/p9/c3/micro/loadtest pick the first free day | Test harness, not app code |

## Regression runs

| Run | Suites | Fail-closed | CRUD | Load test | Money vs baseline |
|---|---|---|---|---|---|
| p0 (before Part 1) | 254/254 | 5/5 | 720/720 | correct | baseline recorded (17 checks) |
| p1 (after Part 1) | 281/281 | 5/5 | 720/720 | correct | IDENTICAL |
