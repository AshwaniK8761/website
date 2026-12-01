# Optimization Baseline (Phase 0, before any change)

- **Date:** 26 Nov 2026
- **Code:** branch `fix/pdf-workflow-parity` at `be3a1c9` (same as `perf/db-hardening`), with **no code changes**.
- **Live Supabase was not touched.**

## Test setup (read this first)

| Item | Setup |
|---|---|
| Database | **Local stand-in**: real PostgreSQL (PGlite, in-process). It mirrors the live schema: the 11 live tables, column names from the live API, and column types/indexes from the repo SQL files. It sits behind a PostgREST-compatible REST/RPC layer plus Auth and Storage subsets. Live state is reproduced: only RPC `rls_auto_enable`, and the egress-fix SQL (`wallet_balance`, `wallet_apply_transaction` …) **not** installed. |
| Data, functional tests | 19 Nov backup: 237 users, 15 experts, 37 slots, 59 project reviews, 105 notifications, 11 blogs. |
| Data, query plans | The same plus synthetic growth: 20,000 users, 2,000 experts, 100,000 slots, 50,000 bookings, 200,000 notifications, 100,000 wallet transactions, 10,000 project reviews. |
| App | Production build (`vite build`) served like `vercel.json`: static `dist/` + `/api/*` → `server.js`. |
| Browser | Built-in browser. The pane was hidden, so page visibility was forced to "visible" and gated timers run as for a real user. |
| Network | **No network latency.** The stand-in runs on the same machine. Live adds roughly 110–150 ms per Supabase round trip from India to Singapore (measured 19 Nov). Treat the absolute numbers as relative, for before/after comparison only. |
| Not available locally | Supabase Realtime (websocket retries are excluded from the counts), live RLS, multiple Vercel instances. |

## 1. Bundle size (`vite build`)

| Chunk | Raw | Gzip |
|---|---|---|
| `index-*.js` (main: landing + client + expert portals + services) | **2,020.6 KB** | **538.0 KB** |
| `AdminGovernancePortal-*.js` (lazy) | 408.7 KB | 82.0 KB |
| `MentoraBlogsPage-*.js` (lazy) | 64.1 KB | 18.7 KB |
| `MentoraAboutPage-*.js` (lazy) | 38.4 KB | 7.8 KB |
| `index-*.css` | 167.5 KB | 22.2 KB |
| Logo PNGs (5 files, imported in the bundle) | 963.6 KB | – |
| **Total `dist/assets`** | **3.68 MB** | – |

## 2. API calls per main screen

Each screen was loaded cold. Counts cover the **first 15 s** and then **60 s idle**. "Browser → Supabase direct" means calls that bypass `/api`.

| Screen | `/api` calls on load | Browser → Supabase direct on load | `/api` calls in 60 s idle | Supabase direct in 60 s idle |
|---|---|---|---|---|
| Landing (anonymous) | 2 (notifications, experts/list) | 2 (domains, experts) | 3 | 0 |
| Client portal | 6 (bookings ×2, wallet, project-reviews, notifications, experts/list) | 2 (domains, experts) | 4 | 0 |
| Expert portal | **12** (kv ×6, notifications, experts/list, pricing, project-reviews, bookings, expert-documents) | **6** (experts ×2, domains, expert_availability, expert_documents → 404, rpc get_expert_by_key → 404) | **11** (kv ×6, notifications ×4, project-reviews) | 2 (experts, rpc → 404) |
| Admin portal | 5 (verify-admin, pending-verifications, experts/list, notifications, bookings) | 2 (domains, experts) | 4 | 0 |

## 3. Endpoint latency (direct to `server.js`; 100 requests, concurrency 10)

| Endpoint | Status | p50 ms | p95 ms | Errors | Payload |
|---|---|---|---|---|---|
| GET /api/experts/list | 200 | 7.9 | 31.5 | 0 % | 9.3 KB |
| GET /api/experts | 200 | 6 | 8.2 | 0 % | 9.3 KB |
| GET /api/blogs | 200 | 39.3 | 83.3 | 0 % | 43.7 KB |
| GET /api/blogs/categories | 200 | 36.9 | 41 | 0 % | 0.7 KB |
| GET /api/domains | 200 | 20.4 | 28.2 | 0 % | 2.6 KB |
| GET /api/platform-settings | 200 | 11.7 | 19.6 | 0 % | 0.1 KB |
| GET /api/availability?expertId | 200 | 12.3 | 17.7 | 0 % | 1.3 KB |
| GET /api/project-reviews?clientId | 200 | 21.4 | 30.9 | 0 % | 0.1 KB |
| GET /api/project-reviews/pricing | 200 | 26.2 | 39.7 | 0 % | 0.3 KB |
| GET /api/bookings (client) | 200 | **301** | **640.6** | 0 % | 0.0 KB |
| GET /api/bookings (admin all) | 200 | 13.2 | 27.6 | 0 % | 1.8 KB |
| GET /api/wallet | 200 | 23.1 | 41.1 | 0 % | 0.3 KB |
| GET /api/notifications | 200 | 9.8 | 15.9 | 0 % | 0.0 KB |
| GET /api/admin/pending-verifications | 200 | **306** | 421.7 | 0 % | 18.4 KB |
| GET /api/reviews?expertId | 200 | **1054.1** | 1181.5 | 0 % | 0.1 KB |
| POST /api/auth/login | 200 | **1843.9** | 1992.3 | 0 % | 0.6 KB |

The slow ones read the 3 MB `db.json` on every request (`/api/reviews`, `pending-verifications`, the client bookings fallback), or run bcrypt plus `db.json` lookups (login).

## 4. Query plans: the exact SQL `server.js` sends, run on the growth dataset

| Table | Query (shortened) | Exec ms | Rows | Plan |
|---|---|---|---|---|
| wallet_transactions | balance: `amount,type,status … where user_email ilike … or user_id = …` | **201.97** | 6 | **Seq Scan** (100k rows) |
| wallet_transactions | history: `… where user_email ilike … or user_id = … order by created_at desc limit 50` | **130.46** | 6 | Limit > Sort > **Seq Scan** |
| bookings | client list: `… where client_id = … or client_email ilike … order by created_at desc limit …` | **106.38** | 3 | Index Scan on `created_at` (walks the whole index) |
| experts | directory: `… order by created_at desc limit 500` | 9.38 | 500 | Limit > Sort > Seq Scan |
| experts | domain counts: `select id, field, domain_id from experts` (unbounded) | 2.45 | 2,015 | Seq Scan |
| experts | admin list `limit 200` | 3.13 | 200 | Limit > Sort > Seq Scan |
| bookings | admin list `order by created_at desc limit 200` | 0.83 | 200 | Index Scan `idx_bookings_created_at` |
| bookings | `id,status where expert_id = …` | 0.56 | 25 | Bitmap Index Scan |
| notifications | `… where user_id = … order by created_at desc limit 50` | 0.36 | 10 | Bitmap Index Scan `idx_notifications_user_id` |
| expert_availability | `… where expert_id = … order by date` | 0.41 | 50 | Bitmap Index Scan |
| project_reviews | `… where client_id = …` | 0.08 | 1 | Index Scan |
| users / experts by email | login lookups | 0.07–0.29 | 1 | Index Scan |
| blogs / categories / domains / platform_settings | small tables | < 0.4 | – | Seq Scan (fine at this size) |

## 5. Concurrency and correctness under load (functional dataset)

| Test | Result | Verdict |
|---|---|---|
| 25 clients book the **same slot** at once | 1 success, 24 × 409 | OK (single process only; the lock is in-process memory, so multiple Vercel instances are not covered) |
| **20 parallel ₹100 debits on a ₹1,000 wallet** | **20 accepted**. Ledger net = **−₹1,000**, but the API shows ₹0 because the balance is clamped with `Math.max(0, …)` | **BROKEN**: overdraft allowed and hidden |
| **Same top-up sent 5 times** (same reference) | **5 × credited → ₹2,500 instead of ₹500** | **BROKEN**: not idempotent (the `wallet_apply_transaction` SQL was never installed and there is no unique constraint) |
| Project Review complete-review clicked 5× in parallel | expert credited ₹1,500 once | OK |
| 600 mixed list reads, concurrency 30 | 535 req/s, p50 55 ms, p95 114 ms, 0 % errors | baseline |

## 6. Other baseline facts

- Persistent state written to `db.json`: KV (`/api/kv`), reviews, pending verifications, availability fallback. On Vercel's read-only disk these return **500** (reproduced 25 Nov).
- `npm run dev` serves availability, project reviews and KV from `db.json`, not Supabase (0 Supabase calls), so dev ≠ production.
- **Not measurable locally:** Lighthouse / Web Vitals (no Lighthouse in this environment). Bundle sizes and call counts stand in for them.
