# Workflow Audit: Code vs. "Mentora – Complete System Workflow (Supabase Edition)" PDF

Date: 20 Nov 2026 · Branch: `perf/db-hardening` (changes are **uncommitted**, nothing deployed, no SQL run).

## How the PDF was applied

The PDF says it was produced by reading an earlier version of this same code. So it mixes three kinds of statements:

1. **Workflows** (who does what, statuses, endpoints, validations, money rules). These were treated as the reference. Where the code differs, it was corrected.
2. **Architecture of that older version** (1.5 s polling of `/api/db`, `supabaseHandler.js`, `admin_credentials` table, MongoDB setup modal, `sb_*` keys). The code has since moved on on purpose (the egress fix, the bookings table, the server wallet). These were **not** reverted.
3. **Known gaps and risks** (section 14, section 27 and every "Edge cases and known gaps" box). These describe defects, not requirements. Where the code already fixes one, the fix was kept. None was re-introduced.

## 1. Comparison summary

| Workflow / Module | Existing code status | PDF reference | Action taken |
|---|---|---|---|
| Authentication (register / login) | Mismatched in 5 rules | 4.1–4.3, E2 | Fixed: admin-role downgrade, base-rate clamp 0–1000, project price default 1500, 404 for unknown e-mail, legacy password upgrade, lastLogin |
| Admin sign-in and guard | Mismatched | 3, 4.4, E13 | Fixed: `GET /api/auth/verify-admin` added and used by the guard; allow-list read from `ADMIN_EMAILS` |
| Client Portal | Mostly matching | 6, 20 | Preserved; rating flow fixed (see Notifications/Reviews) |
| Expert Portal | Mostly matching | 7, 21 | Preserved; confirm before declining an hourly request added |
| Admin Portal (12 desks) | Matching except Blogs persistence and KYC engine events | 9, 25 | Blogs data path fixed; KYC engine events added; everything else preserved |
| Hourly Booking (Workflow A) | Booking flow matching; production slot API missing all server checks | 6.3, 7.3, 24, E4, E9 | Fixed in production API (403/400/404/409 rules); browser flow preserved |
| Project Review (Workflow B) | **Broken**: workspace called wrong URLs; production had only 2 of 13 endpoints, wrong statuses, no escrow/refund/payout | 6.5, 7.5, 8, 23, E8 | Fixed: all endpoints in production, correct URLs in the browser, live pricing, wallet checks |
| Payment and Wallet | Matching for top-up and hourly; Project Review money missing in production | 6.2, 11, E3, E7 | Fixed for Project Review (escrow debit, refund, payout); rest preserved |
| Notifications | 5 of 15 engine events never fired | 10, E10 | Fixed: the other 6 business events are now triggered |
| Reviews moderation | Mismatched: ratings were auto-approved | 6.4, 7.6, 9.5, E6 | Fixed: new ratings are pending and hidden until Admin approves |
| AI assistant search | Mismatched | 5.3 | Fixed: verified-only, synonym groups, wider fields, rating-then-price sort |

## 2. Workflows that already matched (left untouched)

- Route parsing and role guards per portal (section 3), logout key clearing.
- BookingModal: slot list (AVAILABLE + future only), the exact order of the 6 checks and their messages, slot lock call, clash banner + reload (E4 steps 1–6).
- `handleBookingSuccess`: status "Pending Expert Acceptance", wallet debit, Session Ops row with payout = 85 %, `expert_requests_*` queue, 3 notifications + `consultant_request_sent`.
- Wallet top-up (simulated UPI) and "Wallet Funded" notification; Remove booking (no refund, as documented).
- Expert accept → "Accepted – Awaiting Meet Link" + `request_accepted`; Meet link → https normalisation, meetCode, "Confirmed – Meet Link Ready", first-time earnings credit, `meet_link_sent`; Mark Completed (confirm, rating prompt); Delete accepted session; Withdraw (simulated).
- Hourly decline handler: `expert_declined_*`, "Declined by Expert" + reason, `request_declined` (no refund / slot release — documented as current behaviour, C3).
- Booking statuses are stored as 6 canonical values (`pending/accepted/live/rejected/completed/cancelled`, `src/constants/bookingStatuses.ts`) whose labels map 1:1 to the PDF status table (section 26).
- Availability manager UI rules (past date, past time today, start < end, duplicates/overlap, Standard day presets, BOOKED cannot be edited/deleted).
- KYC desk: approve / reject / delete via `/api/admin/*`, demote back to queue (`verified=false` puts the expert back in the server queue), document viewer with signed URLs and placeholder PDF.
- Pricing / markup (`rate = base + markup`), Landing Spotlight, Reviews moderation desk toggle + "Client Review Approved & Published" notification, expert review list (approved only).
- Session Ops "Disburse Payout" (confirm, 600 fallback, `payoutTransferred`, notification) — kept exactly as documented in E7, including the demo wallet keys the PDF mentions.
- Notification bell and the 7-tab Notification Management desk; engine rules, templates, quiet hours, retry 3, reminders 24 h/1 h/15 m.
- Expertise fields manager; Project Review OPS desk and platform-fee form; expert Project Review price card (0–2,000).
- Dev API (`vite.config.ts`) Project Review endpoints — already matched the PDF; only parity guards were added (see 3.3).

## 3. Mismatched workflows that were corrected

### 3.1 Project Review (Workflow B) — PDF 6.5, 8, 23, E8
**What was wrong**
- The workspace (`src/mongoDBService.ts`) called `/materials`, `/times`, `/times/:id/respond`, `/meet-link`, `/meetings/:id/complete`, `/complete`. No backend has these routes, so document submission, scheduling, Meet links, meeting completion and final findings failed with 404 in dev **and** production (verified: old `/materials` → HTTP 404 on the dev server).
- Production (`server.js`, what Vercel runs) had only `request` and `respond`:
  - `request`: no duplicate check (409), no wallet check, **no escrow debit**, inserted the camelCase request body into snake_case columns.
  - `respond`: statuses `ExpertAccepted` / `ExpertRejected` (PDF and live data use `Accepted` / `Declined`), **no refund**, no system chat / timeline, could be answered repeatedly.
  - Missing: `pricing` (GET/POST), `pay`, `submit-project`, `chat`, `propose-time`, `respond-time`, `send-meet-link`, `complete-meeting`, `complete-review` (payout), `archive`; the list ignored `role`, so archived reviews never disappeared.
- The request modal showed a platform fee from browser storage (default 200), not the server's fee.
- No wallet-below-total check anywhere (PDF E8 validation).

**What changed**
- `server.js`: all 13 Project Review routes implemented on Supabase with the same behaviour as the dev API: 409 duplicate, authoritative price (project price 0–2,000 + fixed/percentage fee), 400 if wallet < total, escrow **DEBIT**, accept/decline only from `PendingExpertAcceptance`, full **refund CREDIT** on decline, Google-Meet-only links, max 2 completed meetings, **expert payout CREDIT exactly once** on `complete-review`, archive flags. Money uses the existing `applyWalletTransaction` (idempotent per user + type + review). Chat/timeline entries keep the camelCase shape of the live rows. List: `role=client|expert` hides archived rows; client/expert matched by id **or** e-mail.
- `src/mongoDBService.ts`: workspace methods call `submit-project`, `propose-time`, `respond-time`, `send-meet-link`, `complete-meeting`, `complete-review` with the field names those routes read; `getProjectReviewPricing` asks `GET /api/project-reviews/pricing` first (old local path kept as fallback).
- `src/components/ProjectReviewRequestModal.tsx`: refuses a request when the wallet is below the total, message shown in the modal.

### 3.2 Hourly availability and booking (production API) — PDF 7.3, E4, E9
`server.js` `POST /api/availability` accepted anything (upsert). Now: 400 missing fields, 403 client, 403 other expert, 400 past date / past time today / start ≥ end, 400 duplicate. `PUT /:id`: same role and time checks. `POST /book`: 400 no slotId, 404 unknown slot, 400 expert or date mismatch, 409 not AVAILABLE, then the existing atomic update (unchanged).

### 3.3 Dev API parity (`vite.config.ts`)
Respond only while `PendingExpertAcceptance` (409 otherwise, so a refund can never follow a payout); `pay` and `complete-review` refused on a declined review; Meet link must be a Google Meet URL; request refused when the wallet is below the total.

### 3.4 Authentication — PDF 4.1–4.4, E2, E13 (`server/authHandler.js`, `server/session.js`)
- Registering with `role: 'admin'` and a non-allow-listed e-mail now becomes `client` (before: anyone could self-register as admin).
- Expert base rate clamped to 0–1000 on the server; default project price 1500 (was 1000).
- Unknown e-mail on login → **HTTP 404** "register first" (was 401).
- A legacy plain-text password is replaced by a bcrypt hash after a correct login.
- `lastLogin` is saved (fire-and-forget; needs the SQL in section 7).
- Admin allow-list is read from `ADMIN_EMAILS`; if unset, the three addresses already in `session.js` are used. `authHandler.js` now uses the same list (it had only two of the three).
- New `GET /api/auth/verify-admin`: valid only for a signed, unexpired session token whose e-mail is an admin. `mongoDB.verifyAdminSession` now asks it (before: any token longer than 5 characters passed). A network error keeps the current session (as before); a 404 from an older backend falls back to the old check.

### 3.5 Reviews moderation — PDF 6.4, 7.6, E6 (`src/App.tsx`, `server.js`)
New ratings are stored as `status: pending`, `visibleToExpert: false`, not featured. Admin gets "awaiting moderation", the client gets "submitted, published after moderation". The expert portal already listed approved reviews only, so ratings now become visible exactly when Admin approves them.

### 3.6 Hourly decline confirmation — PDF 7.4, 21 (`src/App.tsx`, `handleRejectBooking`)
A confirm dialog now appears before an hourly request is declined.

### 3.7 Notification engine events — PDF 10, E10
Rules existed for 15 events but only 5 were ever triggered. Added: `client_registered` / `expert_registered` (sign-up, not for an existing account), `expert_kyc_approved` (`App.tsx`), `expert_kyc_rejected` (`AdminGovernancePortal.tsx`), `session_completed` (Mark Completed), `payment_success` (after the top-up is recorded), `review_submitted` (to Admin only, because the review is hidden from the expert until approved).

### 3.8 AI assistant search — PDF 5.3 (`src/mongoDBService.ts`)
Verified, non-rejected experts only; synonym groups for maths/teaching, civil/construction, banking, tax/CFO, legal, HR, marketing, manufacturing, textile; matches name, field, title, bio, company, education, skills; sort by rating, then lowest price. Short terms (≤ 3 letters) match whole words only.

### 3.9 Blogs desk data path — PDF 9.12, E12 (`src/mongoDBService.ts`)
The admin desk saved articles only in the admin's own browser, so nothing reached `/blogs`. All desk actions now call `/api/admin/blogs…` and the public article view calls `/api/blogs/:slug`. In dev this persists on the server. **In production these routes do not exist yet** (see 5.b), so production keeps the previous browser-only behaviour through the fallback.

## 4. Code-only workflows preserved (not in the PDF)
Bookings table + realtime broadcast; server wallet (`wallet_transactions`, `/api/wallet/*`) and the legacy-balance migration; `/api/availability/release`; expert documents in Supabase Storage with signed URLs; KYC reject-with-reason modal and permanent delete; expert profile-change log (`/api/expert/profile-change`); domains taxonomy (`/api/domains`); avatar uploads; egress-safe timers (`startVisibleInterval`), request cache and slim queries; registration "already registered → log in"; Razorpay routes; reviews aggregate API; client/expert role-deleted session keys.

## 5. Not changed — needs your decision or a missing piece
a. **Password endpoints** (`forgot/reset/change-password`, `admin-logout`, `users`, `profile`, `DELETE users/:id`) do not exist. The PDF documents them but also rates the documented version High risk (raw reset token returned, token optional) and notes no screen calls them. Recommendation: mount the existing secure `server/password-reset/*` module instead of copying the weak version.
b. **Production blog API**: the live `blogs` table has `is_published` only (no `status`, `featured`, `type`, `display_order`, `read_time`) and there is no `blog_categories` table. Needs a schema migration before `/api/blogs` and `/api/admin/blogs` can be added to `server.js`.
c. **Hourly double payout** (Meet link credit + Admin "Disburse Payout"): both triggers are the documented workflow; the PDF only recommends choosing one. Business decision.
d. **Hourly decline / remove without refund or slot release**: documented current behaviour (C3, C7); changing it is a product decision.
e. **25,000 sample wallet on sign-up** (PDF 4.1): wallets now start from `wallet_transactions`; giving new users money is a business decision.
f. **Expert wallet card** reads the browser/KV key; Project Review payouts in production are recorded in `wallet_transactions` (and mirrored to KV only where the disk is writable), so the expert's card does not show them on Vercel until that card reads `/api/wallet`.
g. `/api/availability/batch`, `/api/availability/cancel`, `/api/project-reviews/platform-fee` are not in production; no screen calls them (`/release` and `/api/platform-settings` are used instead).
h. `admin_credentials` table / first-password flow and `pricing_audit_logs` table do not exist; the allow-list + bcrypt `users` row and the profile-change log cover the same outcome.
i. Server-side role checks still trust body/header values (`requesterRole`, `x-admin-token`) — flagged in PDF section 14 and already tracked as F13.
j. When an expert has no project price, the code charges 3 × hourly rate (capped at 2,000); the PDF default 1,500 is used only when there is no rate either.

## 6. Modified files
| File | Change |
|---|---|
| `server.js` | 13 Project Review routes (3.1), list archive/role filter, availability + booking checks (3.2), reviews pending (3.5) |
| `server/authHandler.js` | Registration/login rules and `verify-admin` (3.4) |
| `server/session.js` | `ADMIN_EMAILS` env allow-list (3.4) |
| `src/mongoDBService.ts` | Workspace URLs, live pricing, admin guard, search, blog API calls (3.1, 3.4, 3.8, 3.9) |
| `src/App.tsx` | Rating pending + notices, decline confirm, engine events (3.5–3.7) |
| `src/components/AdminGovernancePortal.tsx` | `expert_kyc_rejected` event (3.7) |
| `src/components/ProjectReviewRequestModal.tsx` | Wallet check in the modal (3.1) |
| `vite.config.ts` | Dev API parity guards (3.3) |
| `.env.example` | Documents `ADMIN_EMAILS` |
| `supabase/workflow-fixes/01_users_last_login.sql` (+ rollback) | New, not run |

The full updated source is in these files in the workspace (`git diff` shows every line).

## 7. Database and configuration
- Optional SQL: `supabase/workflow-fixes/01_users_last_login.sql` adds `users.last_login`. Without it, login works and the update is ignored.
- Optional env: `ADMIN_EMAILS=a@x,b@y,c@z` on the server (Vercel). Without it, the current three addresses apply.
- No other schema change is needed for the Project Review fix: it uses existing `project_reviews` and `wallet_transactions` columns.

## 8. Test and build results (actually run)
- `tsc -b`: 0 errors. `npm run build`: success. `node --check` on all changed server files: OK.
- Lint (`oxlint`) on changed files: no new findings; the same 3 pre-existing errors (hooks in `ExpertProfileModal`, `App.tsx` ~line 1990) before and after.
- Production API (`server.js` run locally against an in-memory Supabase stand-in, no live data): **63/63** checks pass — full Project Review life cycle incl. escrow, 409 duplicate, refund, single payout, 2-meeting limit, archive; availability and booking status codes; auth rules; verify-admin; review pending. The same suite on the original code: Project Review section 0 passes (crashes on the first request), other sections 6/27.
- Browser data layer (`mongoDBService.ts` transpiled, imports and `fetch` stubbed): **22/22** (endpoint names and bodies, live pricing + fallback, admin guard incl. offline/old-backend cases, search rules, blog API + fallback).
- Dev server (`npm run dev`) over HTTP: pricing 1500 + 200 = 1700; low wallet → 400; respond after accept → 409; non-Google Meet link → 400; `submit-project` → 200 (old `/materials` → 404); duplicate → 409; decline → Declined/Refunded, then pay/complete → 409; verify-admin with a fake token → false. Landing page loaded with no console or server errors. `db.json` was restored from git afterwards.

**Not tested**: clicking through the three portals with real accounts (avoided writes to the live Supabase project), the Vercel deployment, and the live database. Run the portals against a test account after deploying to confirm end to end.
