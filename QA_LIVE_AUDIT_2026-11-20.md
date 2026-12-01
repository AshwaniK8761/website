# Mentora — Live QA & Supabase Audit (20 Nov 2026)

Reference: `Mentora_Complete_Workflow_Supabase.pdf` (found in `Downloads`, not in the project folder; SHA-1 `40ab6aea…`).
Code audited: branch `perf/db-hardening` **including last session's uncommitted workflow fixes**. No code was changed during this audit.

## How it was tested (read this first)

| Tag | Meaning |
|---|---|
| **LIVE** | Real app (`npm run dev`, port 5173) against your **live** Supabase project — read-only browsing only |
| **SANDBOX** | Same code, clicked through in the browser, but the server's Supabase client replaced by an in-memory copy of your 19 Nov backup and the browser's Supabase URL pointed at a dead local port. Test accounts/passwords never left `localhost`. |
| **API** | HTTP calls to the same endpoints the UI uses (sandbox, or the in-memory test double from the previous session: 63/63 checks) |
| **CODE** | Read in the source only — **not tested** |

Why a sandbox: testing logins, bookings, payouts and admin actions on the live project would write test rows and send test passwords to `supabase.co`.

**Incident (my mistake):** during the first live form check, a registration was submitted to the live backend. I expected the ₹0–1,000 base-rate guard to block it, but the input silently clamps the value (`App.tsx:4887`). It created **one live test expert**: `users` + `experts` row id `8037a5ab-e20e-4b81-972f-da4ad6296384`, e-mail `qa-probe@example.invalid` (unverified, not visible to clients), plus a Supabase Auth user. **Not deleted — waiting for your OK.** The local `db.json` it touched was restored from git.

Setup: dependencies were already installed and `npm run dev` started without errors. `.env` has the Supabase URL plus the anon and service keys (anon key role = `anon`, project ref matches the URL). **`DATABASE_URL` password is rejected (28P01)**, so RLS policies could only be checked via REST behaviour, not `pg_policies`.

## Task 2 — Workflow comparison

| # | Workflow | What the PDF says | What the code does | Match | Status | Evidence | Suggested fix |
|---|---|---|---|---|---|---|---|
| 1 | Landing page + verified experts grid | §5.1 landing sections; only verified experts | 15 cards = the 15 live experts, all `verified=true` | Yes | Working | LIVE; live `experts` read | — |
| 2 | Category pill filter | §17 filter grid by field | "Legal & Compliance" 15 → 1 card | Yes | Working | LIVE | — |
| 3 | Theme toggle | §16 flip dark/light, `app_theme` | html class `theme-light`, `app_theme=light` | Yes | Working | LIVE | — |
| 4 | Expert dossier modal | §5.2 rate, rating, skills, verified | Shows ₹/hr, rating, competencies, verified badge | Yes | Working | LIVE | — |
| 5 | Book while signed out | §5.2/§17 open sign-up as client | Sign-up modal opens, client role | Yes | Working | LIVE | — |
| 6 | AI assistant chatbot | §5.3 verified only, rating then price | "tax" → Sunita Rao ₹228, expert demo ₹250 | Yes | Working | LIVE | Copy still says "MongoDB database" (`App.tsx` AIChatbotWidget) |
| 7 | About page | §5.4 static brand page | Static, no data request | Yes | Working | LIVE (no About fetch in network) | See Task 3 if it must come from Supabase |
| 8 | Blogs list / filter / article / back / 404 | §5.4/§17 GET `/api/blogs`, `/:slug` from `blogs` table | Works, but data comes from `db.json` (dev) / bundled seed (prod), **not** Supabase | Partial | Needs fix | LIVE; `/api/blogs` returns `blog-featured-1` ids (db.json shape) | Serve `/api/blogs` from Supabase `blogs` (Task 3) |
| 9 | Footer newsletter [sim] | §17 validate, simulated success, nothing sent | "Please enter a valid email address", then success text, no request | Yes | Working | LIVE | — |
| 10 | Admin route guard (no token) | §3 → login | `/admin` shows sign-in form | Yes | Working | LIVE | — |
| 11 | Logout (client/expert) | §3 clear `current_*`, go to landing | Keys cleared, URL `/` | Yes | Working | LIVE + SANDBOX | — |
| 12 | Sign-up required fields | §18 alert "enter your email address and password"; blank name/company get defaults | Browser "Please fill out this field"; name and company are `required` | Partial | Needs fix | LIVE | Either drop `required` on name/company or update the spec |
| 13 | Expert base-rate guard | §18/E1 alert if outside ₹0–1,000, nothing sent | Input clamps to 1,000 as you type, so the alert can't fire; form submits | Partial | Needs fix | LIVE (caused the incident above); `App.tsx:4883-4889` | Keep the typed value and show the alert |
| 14 | Client registration | §4.1 users row, wallet ₹25,000 sample, → `/client` | Works, keys seeded, `/client`; wallet starts at ₹0 | Partial | Working (decision) | SANDBOX | Business decision on the sample balance |
| 15 | Expert registration | §4.2 rate = base + 150, project 1500, pending, not visible | ₹600 → rate ₹750, project ₹1,500, unverified, "Pending Audit" | Yes | Working | SANDBOX + LIVE (incident) | — |
| 16 | Login: unknown e-mail / wrong password | §4.3/E2 404 "register first" / 401 | Server returns 404 correctly, UI shows the Supabase Auth error instead | Partial | Needs fix | SANDBOX (POST `/api/auth/login` → 404, alert "Sign-In Failed: Failed to fetch") `App.tsx:4540` | Show the backend message when the fallback fails |
| 17 | Login success (client/expert/admin) | §4.3 role from server → portal | All three roles landed on the right portal | Yes | Working | SANDBOX | — |
| 18 | Admin sign-in via backend token | §4.4/E13 allow-list, token, verify on load | `mst1.` token, `/?portal=admin`, guard kept session | Yes | Working | SANDBOX | — |
| 19 | Admin guard when admin signs in through **Supabase Auth** | E13 valid admin stays signed in | `admin_token` = Supabase access token (`App.tsx:4635`); new `/api/auth/verify-admin` accepts only `mst1.` tokens → admin is signed out | No | **Broken (regression from last session's fix)** | CODE (`server/authHandler.js` verify-admin) — not reproducible in sandbox | Accept a valid Supabase JWT whose e-mail is an admin (session.js already verifies JWTs) |
| 20 | Admin and public session isolated | §3 admin and public portals in different tabs | Client sign-in removes `admin_user_role` / `admin_token` | No | Needs fix | SANDBOX; `App.tsx:12317-12319` | Don't clear admin keys on public login |
| 21 | Admin allow-list | §4.4 server `ADMIN_EMAILS` only, role never from browser | Server now env-driven, but browser also hard-codes 3 e-mails and grants admin UI | Partial | Needs fix | CODE `App.tsx:4504-4509, 4599` | Use only the server-returned role |
| 22 | Forgot / reset / change password, admin-logout | §4.5 endpoints exist (no UI, C1) | No endpoints, no UI | No | Not implemented | CODE | Mount `server/password-reset/*` (decision) |
| 23 | Wallet top-up (simulated UPI) | §6.2/E3 balance + amount, KV sync, "Wallet Funded" | Server CREDIT ₹5,000, UI ₹5,000, notifications | Yes | Working | SANDBOX | — |
| 24 | BookingModal: dates, slots, price | §6.3/E4 only AVAILABLE future slots | 1 date, 3 slots, ₹750 = 600 + 150 | Yes | Working | SANDBOX | Minor: slots sorted as text (2 PM before 10 AM) |
| 25 | Booking confirm (lock → debit → queues → notifications) | E4 steps 4-10 | Slot BOOKED, wallet −₹750, "Pending", Ops row payout ₹638 (85 %), expert queue, 3 notifications + event | Yes | Working | SANDBOX | — |
| 26 | Insufficient balance block | §20 block, no debit | Guard present | Yes | Not tested | CODE `App.tsx:2481` | — |
| 27 | Slot clash (409) | E4 banner + reload | 409 on second booking | Yes | Working | API | — |
| 28 | BookingModal "Project Review" tile price | §6.5 expert price + fee | Shows ₹2,200 (3 × rate fallback) while real price is ₹1,700 | No | Broken | SANDBOX; `App.tsx:2366, 2618` | Read `project_rate` (snake_case) or call the pricing API |
| 29 | Join call / Teleconsult simulator | §6.4/§20.1 | Component present | — | Not tested | CODE | — |
| 30 | Remove booking (no refund) | §6.4 documented behaviour | Present | Yes | Not tested | CODE `App.tsx` handleRemoveBooking | — |
| 31 | Rating submit → pending moderation | §6.4/E6 hidden until approved | `pending`, `visibleToExpert:false`, empty comment blocked | Yes | Working | SANDBOX | — |
| 32 | Rating prompt disappears after review | E6 booking flagged `reviewed` | Not flagged; "Rate & Review" stays → duplicate reviews possible | No | Broken | SANDBOX; `App.tsx:5436` compares `"Completed"` but status is `completed` | Compare case-insensitively / use normalizeBookingStatus |
| 33 | Edit client profile | §20 (C4: React state only) | Still React state only | Yes (documented gap) | Needs fix | CODE `App.tsx:12927` | Persist to `users` |
| 34 | Project Review request (modal) | §6.5/E8 live price, escrow, wallet check | ₹1,500 + ₹200 = ₹1,700, created PendingExpertAcceptance/PaymentSuccessful | Yes | Working | SANDBOX | — |
| 35 | Project Review escrow (dev server) | E8 wallet − total | Dev API debits the legacy `db.json` wallet; the server wallet shown to the client is unchanged | Partial | Needs fix (dev only) | SANDBOX (KV 4,250→2,550; `/api/wallet` 4,250) | Use `wallet_transactions` in the dev API like production |
| 36 | KYC document upload | §7.2 files to Storage + documents | Code present | — | Not tested | CODE (`expertDocumentsService.ts`) | — |
| 37 | Expert banner Pending → Verified | §7.2 | "Pending Audit" → "Verified Credentials" after approval | Yes | Working | SANDBOX | — |
| 38 | Availability: Standard day, no duplicates | §7.3/§24 | 3 slots created; second run made no duplicates | Yes | Working | SANDBOX | "already exist" info banner not observed (unverified) |
| 39 | Availability server rules | E9 400/403/duplicate | Enforced | Yes | Working | API | — |
| 40 | Accept hourly request | §7.4/E5 | "Accepted — Awaiting Google Meet Link", booking `accepted` | Yes | Working | SANDBOX | — |
| 41 | Decline hourly request | §7.4 confirm, "Declined by Expert" | Present | Yes | Not tested | CODE `App.tsx:8223` | — |
| 42 | Send Meet link | §7.4/E5 Google URL, https, earnings once | Zoom rejected, https added, meetCode, ₹600 credited once | Yes | Working | SANDBOX | — |
| 43 | Mark session completed | E5 confirm, Completed, rating prompt | Confirm → Completed, booking `completed` | Yes | Working | SANDBOX | — |
| 44 | Withdraw (simulated) | §21 wallet → 0, notification | Present | Yes | Not tested | CODE | — |
| 45 | Expert Project Review price card | §7.5 0–2,000 | Present | Yes | Not tested | CODE | — |
| 46 | Accept Project Review | §8 → Accepted, workspace | "Active In Progress", workspace listed | Yes | Working | SANDBOX | — |
| 47 | Decline Project Review + refund | §8 refund, Declined | Works | Yes | Working | API | — |
| 48 | Workspace: 8 tabs | §8 | All 8 present | Yes | Working | SANDBOX | — |
| 49 | Workspace chat | §8 | Message stored + shown | Yes | Working | SANDBOX | — |
| 50 | Workspace propose time | §8 MeetingRequested | Calls `/propose-time`, MeetingRequested | Yes | Working | SANDBOX | — |
| 51 | respond-time / Meet link / complete meeting (max 2) / findings + payout / archive | §8/E8 | All correct incl. single payout | Yes | Working | API (not clicked in UI) | — |
| 52 | Expert sees only approved reviews | §7.6 | Filter on `visibleToExpert` | Yes | Working | CODE + SANDBOX data | — |
| 53 | Admin portal: 12 desks | §9 | All 12 present | Yes | Working | SANDBOX | — |
| 54 | KYC approve | §9.2/E1 | Alert, toast, queue 15→14, expert verified, visible to clients | Yes | Working | SANDBOX | — |
| 55 | KYC reject / demote / delete | §9.2 | Server routes present | Yes | Not tested | CODE | — |
| 56 | Pricing / markup | §9.3/E11 | Route present | Yes | Not tested | CODE | — |
| 57 | Landing spotlight | §9.4 | Present | — | Not tested | CODE | — |
| 58 | Reviews moderation approve | §9.5/E6 | approved + visible + notification | Yes | Working | SANDBOX | Badge stayed "1" (unverified) |
| 59 | Session Ops "Disburse Payout" | E7 credit once, `payoutTransferred=true`, button hidden | Wallet ₹600 → ₹1,200 (already paid at Meet link); flag stays false, button stays → can pay again | No | **Broken** | SANDBOX; 2.5 s scanner rebuilds rows `AdminGovernancePortal.tsx:1693` | Persist the flag; pick one payout trigger |
| 60 | Notification desk (rules, broadcast, schedule, logs) | §9.7/§19.2 | Present | — | Not tested | CODE | — |
| 61 | Diagnostics desk | §9.8 | Present | — | Not tested | CODE | — |
| 62 | Expertise fields manager | §9.9 | Present | — | Not tested | CODE | — |
| 63 | Admin availability desk | §9.10 | Same component as #38 | — | Not tested | CODE | — |
| 64 | Project Review OPS + platform fee | §9.11 | Present | — | Not tested | CODE | — |
| 65 | Blogs desk CRUD | §9.12/E12 writes `blogs` table, public `/blogs` updates | Dev: create/publish/edit/delete all work but in `db.json`; prod: no routes → admin's browser only; Supabase never written | Partial | Needs fix | API (sandbox) + CODE: 0 Supabase calls in dev blog API, 0 blog routes in `server.js` | See Task 3 |
| 66 | In-app notifications on events | §10 | Created for every step tested | Yes | Working | SANDBOX | — |
| 67 | Notification engine events | §10 15 events | 9 event types fired during the run | Yes | Working | SANDBOX (engine log) | — |
| 68 | Data persists after refresh / server restart | (implied) | Dev data survived a server restart | Yes | Working (dev) | SANDBOX | — |
| 69 | Same storage in dev and prod | §2 one Supabase data layer | Dev API keeps availability, project reviews, blogs, KV in `db.json`; prod uses Supabase | No | Needs fix | CODE `vite.config.ts` (readDb/writeDb) | Point the dev API at Supabase or reuse `server.js` |
| 70 | Console errors on load | — | Live landing: **0 errors**; when Supabase is unreachable, `DomainsContext` throws uncaught promise errors | Partial | Minor | LIVE + SANDBOX; `DomainsContext.tsx:105,162` | Catch the rejection |

## Summary

- **Total workflows:** 70
- **Working (actually run):** 39 (#6 and #24 work but have minor cosmetic fixes; #14 works but differs on the sample balance)
- **Partial / Needs fix:** 11 (#8, 12, 13, 16, 20, 21, 33, 35, 65, 69, 70)
- **Broken:** 4 (#19 admin guard regression, #28 tile price, #32 rating prompt, #59 payout)
- **Not implemented:** 1 (#22 password flows)
- **Not tested (code only):** 15 (#26, 29, 30, 36, 41, 44, 45, 55–57, 60–64)

### Fix priority
1. **#19 Admin guard regression** — must be fixed before last session's changes are deployed.
2. **#59 Payout**: double/triple payout, flag not persisted.
3. **Task 3 Blogs**: read/write `blogs` from Supabase, add public-read RLS policy, add missing columns + categories table, production routes (#8, #65).
4. **#32** Rating prompt not cleared / duplicate reviews.
5. **#28** Wrong Project Review price in the BookingModal tile.
6. **#20, #21** Admin session wiped by public login; browser-side admin list.
7. **#35, #69** Dev API storage differs from production (escrow not reflected in dev).
8. **#16, #12, #13** Sign-in error text and sign-up validation behaviour.
9. **#33** Client profile not saved; **#14** sample wallet; **#22** password reset (decisions).
10. Minor: slot ordering, "MongoDB" wording, uncaught promise in `DomainsContext`.

## Task 3 — Supabase migration audit

"Blocks" does not exist anywhere in the code, the PDF or the database. The closest data set is **Blogs** ("Blogs & Articles"), audited below. Tell me if you meant something else.

| Data item | Original location | Supabase table | Rows present in Supabase? | Frontend fetches from Supabase? | Create/Update/Delete working? | Status |
|---|---|---|---|---|---|---|
| Blog articles ("Blocks") | `src/data/seedBlogs.json` (11), `src/data/blogArticles.ts` (bundled), `db.json` `blogs` (11) | `blogs` | Yes — 11 rows, slugs match the 11 seed articles, all `is_published=true`. Missing columns the app uses: `status`, `featured`, `type`, `display_order`, `read_time`, `sections`, author role | **No** — dev reads `db.json` via `/api/blogs`; prod has no `/api/blogs` route and falls back to browser storage / bundled seed. Anon REST read returns **0 rows** (no public-read policy) | Not against Supabase. Dev: yes, into `db.json`. Prod: only in the admin's own browser | ❌ Data copied, not wired |
| Blog categories | `seedBlogs.json` (9), `blogArticles.ts` `BLOG_CATEGORIES` | none (`blog_categories` missing) | No | No | No | ❌ Not migrated |
| About section | Hard-coded in `src/components/MentoraAboutPage.tsx` (6 sections) | none | No | No (no request on `/about`) | n/a | ❌ Not migrated (PDF §5.4 itself calls About "static") |

### Checklist
- ✅ Supabase project URL and anon key configured correctly in env (anon key role `anon`, ref matches URL). Notes: `src/supabaseClient.ts` also hard-codes a fallback anon key; `DATABASE_URL` password is rejected (28P01).
- ❌ Tables created with the correct schema and column types (`blogs` lacks the CMS columns; no categories or About table)
- ✅ Blocks (Blogs) rows migrated — 11 of 11 by slug (content fields only; see above)
- ❌ About section data migrated
- ❌ Frontend reads Blogs from Supabase
- ❌ Frontend reads About from Supabase
- ❌ RLS: writes are restricted (anon insert → `42501`), but **public read is blocked too** (anon sees 0 of 11 published rows)
- ❌ Admin/edit actions write back to Supabase
- ❌ No leftover hardcoded data (`seedBlogs.json`, `blogArticles.ts`, `MentoraAboutPage.tsx`, `db.json`)
- ❌ Persists after refresh and restart — dev yes (`db.json`), production blog edits live only in one browser
- ✅ No Supabase errors in console/network — fresh live landing load: 0 errors, Supabase calls 200; blog/about pages make no Supabase calls at all

## Cleanup / state after the audit
- Live Supabase: one test expert (`qa-probe@example.invalid`, id `8037a5ab-…`) in `users` + `experts` + Supabase Auth — **awaiting your OK to delete**.
- Local: `db.json` restored from git; sandbox lives only in the scratchpad; no project code changed.
