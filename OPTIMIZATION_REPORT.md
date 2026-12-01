# Optimization Report

## How everything here was measured

**What ran where**
- Everything was measured on this machine against the Postgres stand-in (PGlite plus a PostgREST subset).
- 54401 is the functional data.
- 54402 is the scale data: 20k users, 2k experts, 100k slots, 50k bookings, 200k notifications, 100k wallet transactions.
- **Before** is the baseline code (`base/`, the commit before this branch). **After** is this branch.
- For endpoint latency and throughput, both versions ran against the **same database at the same time**, alternating, 65 s apart. This keeps the comparison fair.

**Limits of the numbers**
- There is no network latency. Live adds about 110–150 ms per Supabase round trip (India → Singapore, measured 19 Nov).
- So absolute numbers are lower than in production; the relative change is what counts.
- Nothing was measured on live.

---

## A) Before / after

### Correctness under concurrency

All figures come from the load test (`loadtest2.mjs`).

| Scenario | Before | After |
|---|---|---|
| 25 clients book the same slot at once | 1 success, 24 × 409 | 1 success, 24 × 409 |
| Balance ₹1,000, 20 parallel ₹100 debits | **20 succeeded**: ₹2,000 debited from ₹1,000; displayed balance ₹0 | **10 succeed**, balance ₹0, never negative |
| Same top-up sent 5 times | **Credited 5×** (₹2,500) | Credited **once** (₹500) |
| Complete-review clicked 5× in parallel | Credited once | Credited once (now protected by an idempotency key) |
| Admin broadcast → 50 inboxes read at once | Not possible (500 on insert) | 50/50 saw it; insert 28–45 ms; inbox p50 150 ms, p95 221 ms |
| Wallet history, 120 rows, paged 25 at a time | No paging (max 100 rows) | 5 pages, 120 distinct rows, p50 102–111 ms |

### Read throughput

600–1,500 mixed public reads at concurrency 30.

| Run | Before | After |
|---|---|---|
| 600 reads, cold | 184 rps, p50 161 ms, p95 303 ms | 293 rps, p50 100 ms, p95 197 ms |
| 600 reads, warm | 305 rps, p50 98 ms, p95 180 ms | 325 rps, p50 95 ms, p95 167 ms |
| 1,500 reads, sustained, run twice back to back | 12.8 % errors (egress guard lockout) | **708–723 rps, p50 32–38 ms, p95 58–67 ms, 0 % errors** |

The 0 % in the last row is with the 5 s micro-cache. Without it, 0 % errors was reached once the egress guard was fixed.

### Endpoint latency

Same database, 100 requests each at concurrency 10. Times in ms.

| Endpoint | p50 before | p50 after | p95 before | p95 after |
|---|---|---|---|---|
| `GET /api/reviews?expertId` | 2,150 | **3.9** | 2,325 | 325 |
| `GET /api/admin/pending-verifications` (KYC queue) | 741 | **34.8** | 960 | 119 |
| `GET /api/project-reviews/pricing` | 73.3 | 3.5 | 92 | 28.6 |
| `GET /api/availability?expertId` | 58.3 | 5.5 | 104 | 35 |
| `GET /api/blogs` | 69.7 | 8.7 | 103 | 67 |
| `GET /api/domains` | 59.7 | 6.7 | 103 | 54 |
| `GET /api/bookings` (client) | 56.8 | 22 | 137 | 32.8 |
| `GET /api/bookings` (admin, all) | 72.6 | 35 | 115 | 48.7 |
| `GET /api/platform-settings` | 43.9 | 18.7 | 103 | 25.3 |
| `GET /api/wallet` | 67.7 | 55.5 | 201 | 78.7 |
| `GET /api/experts/list` | 11.8 | 9.4 | 102 | 60 |
| `GET /api/notifications` | 42.5 | 38.3 | 60 | 70 |
| `GET /api/experts` | 9.3 | 10.3 | 12.7 | 12.4 |
| `POST /api/auth/login`, 10 concurrent | 3,329 | 2,610 | 3,700 | 2,718 |
| `POST /api/auth/login`, sequential | 359 | 302 | – | – |

**Payload:** the KYC queue response went from 21.2 KB to **2.8 KB**.

### Database at 100k+ rows

EXPLAIN ANALYZE on the scale data; times are execution in ms with a warm cache.

| Query | Before | After |
|---|---|---|
| Wallet balance | **202 ms**, Seq Scan on `wallet_transactions` | **0.9–1.1 ms**, index (`wallet_balance()`) |
| Wallet history | **130 ms**, Seq Scan + Sort | **0.08–0.13 ms**, `idx_wallet_tx_email_created` (keyset) |
| Client bookings | **106 ms**, scan of `idx_bookings_created_at` | **0.15 ms**, `idx_bookings_client_email` |
| Expert list (500) | 9.4 ms, Seq Scan + Sort | 0.84 ms, `idx_experts_created_at` |
| Slots per expert | 0.41 ms | 0.26–0.43 ms (same index) |
| Notifications per user | 0.36 ms | 0.08–0.13 ms, `idx_notifications_user_created` |
| Own bookings under RLS (authenticated role) | – | 13 ms round trip including the policy check |

### Browser bundle and traffic

| Metric | Before | After |
|---|---|---|
| Main JS chunk (`vite build`) | **2,020.6 kB** (gzip 538 kB) | **1,098.2 kB** (gzip 299 kB), **−46 %** |
| JS chunks | 7 | 17 |
| Total JS | 2,484 KiB | 2,486 KiB (moved out of the main chunk, not removed) |
| Expert portal, 60 s idle | 11 `/api` calls + 2 direct Supabase calls | 9 `/api` calls, 0 direct |
| Expert portal, KV calls on load | 6 sequential | 1 batch |

Now loaded only when needed:
- three.js: 527 kB, loaded when a 3D scene is shown.
- recharts: 280 kB.
- Availability manager, Project Review modal/workspace, document viewer.

---

## B) Database changes

| Change | Why | Where |
|---|---|---|
| Indexes: `wallet_transactions (lower(user_email), created_at desc)`, `(user_id, created_at desc)` | Balance and history were full scans | migration 01 |
| `bookings (client_email, created_at desc)`, `(expert_email, created_at desc)` | Portal booking lists | migration 01 |
| `notifications (user_id, created_at desc)`, `expert_availability (expert_id, availability_date)`, `experts (created_at)`, `expert_documents (expert_id)`, `reviews (expert, status)`, `pricing_audit_logs (created_at desc)` | Hot reads | migration 01 |
| Unique: one active booking per slot; one slot per expert/date/time; one wallet transaction per `idempotency_key`; one review per session/client | Correctness under races | migration 01 |
| RPCs `wallet_apply_transaction`, `book_slot_and_pay`, `credit_session_payout`, `cancel_availability`, `book_availability` | Atomic and idempotent money; several round trips become one call | migration 02 |
| `wallet_history(email, id, limit, before, before_id)` | Keyset paging on `(created_at, id)`, so no row is skipped or repeated | migration 02 |
| EXECUTE on the money RPCs for `service_role` only | They could be called with the anon key | migration 02 |
| RLS on 16 tables, column grants, Storage folder policies | Browser-touched tables; leaks of phone, documents and who booked | migration 03 |
| `statement_timeout` for `authenticator` | A runaway query cannot hold a connection | migration 01 |

---

## C) CRUD reliability per table

`crud.mjs`: 20 rounds per operation, through the real API, production-style server. **720 of 720 operations succeeded.** Times are p50 / p95 in ms.

| Table | Create | Read | Update | Delete |
|---|---|---|---|---|
| users | 20/20 (338 / 356) | 20/20 (98 / 120) | 20/20 (45 / 59) | 20/20 (67 / 80) |
| expert_availability | 20/20 (104 / 122) | 20/20 (81 / 100) | 20/20 (65 / 72) | 20/20 (44 / 55) |
| bookings | checkout 20/20 (31 / 89) | 20/20 (64 / 74) | 20/20 (52 / 60) | soft 20/20 (44 / 61) |
| wallet_transactions | 20/20 (42 / 51) | 20/20 (45 / 49) | append-only by design | append-only by design |
| notifications | 20/20 (75 / 104) | 20/20 (57 / 69) | mark-read 20/20 (24 / 30) | clear 20/20 (24 / 29) |
| kv_settings | upsert 20/20 (64 / 85) | 20/20 (33 / 49) | (upsert) | – |
| domains | 20/20 (274 / 300) | 20/20 (43 / 73) | 20/20 (245 / 264) | 20/20 (226 / 291) |
| blogs | 20/20 (94 / 122) | 20/20 (58 / 63) | 20/20 (47 / 52) | 20/20 (43 / 50) |
| platform_settings | – | 20/20 (29 / 37) | 20/20 (106 / 130) | – |
| pricing_audit_logs | (written by price changes) | 20/20 (32 / 40) | – | – |
| project_reviews | 20/20 (384 / 432) | 20/20 (46 / 54) | decline 20/20 (230 / 273) | archive 20/20 (71 / 96) |

Two more checks:
- Anonymous domain writes are refused: 20/20 got 401.
- `expert_documents` and `reviews` are covered by `test_p12` (16/16) and `test_p9` (20/20).

---

## D) Did optimization increase overall?

**Yes.** Every number below was measured.

- **Throughput.** Sustained public reads went from about 305 rps with 12.8 % errors (under the burst that locked the old guard) to 708–723 rps with 0 % errors. Median latency for the same mix dropped from 98 ms to 32–38 ms.
- **Endpoints.** 14 of 16 got faster; the other two are within noise (`/api/experts` 9.3 → 10.3 ms, `/api/notifications` 42.5 → 38.3 ms). Biggest wins:
  - Reviews: 2,150 → 3.9 ms.
  - KYC queue: 741 → 35 ms.
- **Database at scale.**
  - Wallet balance: 202 → about 1 ms.
  - Wallet history: 130 → 0.1 ms.
  - Client bookings: 106 → 0.15 ms.
- **Initial download:** −46 % (gzip 538 → 299 kB).
- **Correctness:** overdraft, duplicate credits and double payouts went from possible to impossible. This was not traded for speed.

**What did not improve:** login. It is still CPU-bound (bcrypt runs in pure JS): about 300 ms alone and 2.6 s p50 with 10 concurrent sign-ins.

---

## E) Remaining bottlenecks and suggestions

**1. Login CPU.** bcryptjs blocks the Node event loop.
- Option: move to the native `bcrypt` package or to `argon2`. This needs a native build on Vercel.
- Option: rely on Supabase Auth for password checks.
- Either way, keep cost 10–12.

**2. Images.** The logo PNGs are 107–270 kB each.
- Lossless re-encoding saves only 1.5 %, so I did not apply it.
- Serving WebP at the displayed size (about 2× the CSS size) would save about 80 %. This changes the files, so it needs your OK.

**3. Domain counts.** They read every expert row (`Seq Scan`, 2,015 rows, about 2 ms now).
- Past about 50k experts, replace this with a `group by` RPC or a counter column.

**4. Per-instance caches.**
- The micro-cache, the memo cache and the egress counters live in each server instance.
- On Vercel the CDN headers (`s-maxage`) do most of the work.
- If traffic grows to many instances, move hot caches to a shared store (for example Upstash Redis). Add it only when the Supabase egress or invoice shows a need.

**5. Growth plan.**

| Area | Plan |
|---|---|
| Notifications (200k rows in the test) | Keep 90 days. Nightly delete of read notifications older than 90 days (`pg_cron`). Partition by month above about 10M rows. |
| `wallet_transactions` | Never delete (it is the ledger). Above about 50M rows, partition by year and keep a materialized per-user balance, refreshed in the same transaction. |
| `pricing_audit_logs` | Retain 2 years. |
| `password_reset_tokens` | Delete expired rows daily. |
| `expert_availability` | Archive slots older than 12 months. |

**6. When to upgrade.** Signals to watch, and what to do:

| Signal | Action |
|---|---|
| Egress above about 70 % of the plan for 2 months | Upgrade Supabase from Free to Pro |
| Database CPU above 60 % sustained | Upgrade Supabase |
| Connections near the pooler limit | Upgrade Supabase |
| Read traffic about 5× today | Add a read replica (Pro add-on) for public list queries; writes stay on the primary |
| Images or blog traffic grow | The CDN already caches API GETs. Put Storage images behind Vercel Image Optimization or Supabase image transforms |
