# Mentora: Issue Register (Phase 1)

**Date:** 8 December 2026
**Code:** branch `fix/live-qa-2026-12-07`. Nothing is committed, pushed or deployed.
**Inputs:**
- "Live QA, Security & Launch-Readiness Report" (5–7 Dec, 37 issues)
- "Fix & Retest Report" (7 Dec)
- Workflow PDF "Mentora Complete System Workflow, Supabase Edition" (67 pages)

**Out of scope:** payments, Razorpay and wallet top-up.

## How this register was made

- I did not trust the status column of the 7 Dec report.
  - I read the full uncommitted diff (28 files).
  - I re-ran the existing API suite in the local sandbox. It printed 35/35 PASS, but it does not test several of the claims.
  - I ran my own probes in the sandbox (`probe_sec.mjs`).
- Three read-only reviewers checked the whole code base in parallel: security, browser→Supabase and storage use, and a11y/SEO/performance. I merged their findings. I re-checked the top security findings myself in the sandbox before listing them.
- Nothing was written to the live Supabase database, and nothing was sent to mentaura.me.

**Status words used below**
- **Done**: fixed and proven by a test.
- **Partial**: some of the fix is in place, some is missing.
- **Reopened**: the fix is broken, or it broke something else.
- **Owner**: only the owner can finish it (access, money, legal, or a decision).
- **Open**: nothing has been done yet.

---

## A. The 37 original issues, re-verified

| ID | Sev. | 7 Dec claim | Re-verified status | What is still missing | What closes it |
|---|---|---|---|---|---|
| ALL-001 | Critical | 👤 | **Owner** (code side done) | The `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` Vercel env vars. `/api/health` already names what is missing. | The owner adds the env vars and redeploys, then `/api/health` = ok. |
| ADM-001 | Critical | ✅ | **Done (API)**. The browser re-check is still to do. | Nothing in code. The API tests pass (fake token → 401/403). | Phase 3 browser re-check with fake sessions. |
| ALL-002 | High | ✅ | **Partial** | The landing grid, chatbot, forgot-password and availability have error states. The **admin desks** still show "0 Records" during an outage, and the client and expert portal lists also show nothing. | Add loading/empty/error states to the admin desks and portal lists, with a test that stops the API. |
| AUTH-001 | High | ✅ | **Reopened** | The "repeated characters" rule is corrupt: the file contains byte 0x01 where `\1` belongs (`server/authHandler.js:134`), so `aaaaaaaa` registers successfully (proven in the sandbox). The suite never tested this. | Fix the regex. Add tests for `aaaaaaaa`, a newline in the password, and 129 characters. |
| AUTH-002 | High | 👤 | **Owner** (code side done) | SMTP and DNS (SPF/DKIM/DMARC). | The owner configures SMTP, then an end-to-end forgot-password test. |
| AUTH-003 | High | ✅ | **Partial** | Fallbacks still render or are saved: "Client ABC" (12 places), "Senior Expert" (15 places), phone `+91 98765 43210` (`App.tsx:5410`, and it is also sent in the Razorpay payload), `client@example.com` / "Enterprise Client" on project-review requests (`ProjectReviewRequestModal.tsx:127`), and client defaults "Corporate Advisory" / "CC". | Remove them all. Show "—" or a blank, and never store a placeholder. |
| UI-001 | High | ✅ | **Done (code)**. The browser re-check is still to do. | — | Phase 3 browser check at 320, 375 and 414 px. |
| EXP-002 | High | ✅ | **Done** (test passes) | The same class of bug exists in the delete route; see SEC-11. | — |
| PERF-001 | High | 🟡 | **Partial** | No `poster` image. The 18.4 MB file has not been re-encoded (ffmpeg is not installed here, and the file is on the owner's CloudFront). The video URL is hard-coded. | Add a poster, an env-configurable video URL, and a pause control (A11Y-03). Then the owner re-encodes the file, or gives me permission to download it and install ffmpeg. |
| ALL-003 | Medium | 🟡 | **Partial** | Browser→Supabase calls are still in production code: `bookings` select/update/soft-delete fallbacks (`consultationBookingService.ts:542/642/725/823/889`), `expert_availability` select/update (`supabaseExpertiseService.ts:177/199`), `users` select (`ExpertPage.tsx:1041`, `AdminGovernancePortal.tsx:220`), storage remove/createSignedUrl (`expertDocumentsService.ts:304/355`), `domains` select fallback, and `postgres_changes` realtime on bookings, experts and expert_documents. | Every call goes through `/api/*`. Add an API route for the users→id lookup. Remove the fallbacks. Realtime: see RT-01. |
| ALL-004 | Medium | ✅ | **Done in code.** The live console check is **Owner**. | — | The CSP console check after deploy. |
| ALL-005 | Medium | ✅ | **Partial** | Dead sample arrays still ship in the bundle (`App.tsx:205-291`: fake people, revenue and growth). There is an "(simulated)" bank payout and a "Simulated PDF Download" alert. | Delete the dead arrays. Make the simulated actions honest (see DATA-04). |
| ALL-007 | Medium | 🟡 | **Partial / Owner** | The support mailbox has to exist. The social links still default to personal profiles. | Code: hide the social icons unless a company URL is configured. Owner: mailbox and company pages. |
| AUTH-004 | Medium | 🟡 | **Partial** | The consent timestamp is sent but **not stored** (no column). The **server** does not enforce consent, the Indian phone pattern, the expert title, or years 0–60, so only the browser does. | Migration **09**: `users.terms_accepted_at`. Server-side checks for consent and the other fields. Tests. |
| AUTH-005 | Medium | ✅ | **Done** (`alert()` is turned into toasts globally by `src/lib/toastAlerts.ts`). | The jargon in messages is tracked in AUTH-006. | — |
| LAND-001 | Medium | ✅ | **Done** | — | Browser re-check. |
| FOOT-001 | Medium | ✅ | **Partial** | "Subscribe" only opens a mailto link. Nothing is stored. | Code: a `newsletter_subscribers` table (migration) and an API with a rate limit and validation, stored as "pending". Owner: SMTP for double opt-in. |
| LEGAL-001 | Medium | 🟡 | **Partial / Owner** | The pages are drafts. Missing: legal entity name, address, and Grievance Officer name. They are not pre-rendered. | Code: clearly marked placeholders in one config, plus pre-rendering. Owner: lawyer review. |
| BLOG-001 | Medium | ✅ | **Partial** | The raw HTML of every URL carries the **homepage** title, description, canonical and og:url. Link-preview bots (WhatsApp, LinkedIn) do not run JS. No pre-rendering. `og:image` is a 512 px favicon. | Build-time pre-render of the public routes and blog slugs, with per-page `<head>`, a real 1200×630 OG image, and Article JSON-LD. |
| SEO-001 | Medium | ✅ | **Done**. Follow-ups are SEO-004 and SEO-006. | — | — |
| CHAT-001 | Medium | ✅ | **Done** | — | Browser re-check. |
| EXP-001 | Medium | ✅ | **Done (server check)** | A spoofable realtime broadcast can still flip the expert's own UI to "verified" (RT-01). | See RT-01. |
| EXP-003 | Medium | ✅ | **Done** (tests pass) | — | — |
| ADM-002 | Medium | ✅ | **Done** | — | — |
| ADM-003 | Medium | 🟡 | **Partial** | Correction to the 7 Dec report: the notification rules are **already in the database** (`kv_settings` via `/api/admin/notification-config`), not in the browser. What remains: they are saved as one JSON blob, so two admins overwrite each other (last write wins), and there is no per-rule audit. | Migration **10**: a `notification_rules` table with per-rule upsert and an `updated_at` conflict check. Then move the API over and migrate the existing data. |
| PERF-002 | Medium | 🟡 | **Partial** | Admin chunk 383 KB. Entry plus react, motion and supabase ≈ 840 KB on the landing page. No pre-rendering. | Split the admin portal and recharts. Initialise supabase-js lazily. Pre-render (shared with BLOG-001). |
| PERF-004 | Medium | ✅ | **Partial** | The `POST /api/auth` login alias has **no rate limit and no lockout** (proven: 30 wrong attempts, no lock). A successful login does not reset the counter. When Upstash times out, the lockout falls back to a counter that was never incremented. | See SEC-04. Fix the reset and the fallback. Tests. |
| PERF-003 | Low | ➖ | **Owner** (informational) | Needs the live API. | Measure after ALL-001. |
| ALL-006 | Low | ✅ | **Done** | — | — |
| ALL-008 | Low | ✅ | **Done** | — | — |
| AUTH-006 | Low | ✅ | **Partial** | Users still see "synchronized with Supabase database!" (`ExpertPage.tsx:2338`), "…in Supabase" (`:1523`), and "verified in MongoDB Database" on the generated PDF (`pdfGenerator.ts:108`). Admin texts say "saved to MongoDB". | Plain wording everywhere. |
| LAND-002 | Low | 🟡 | **Partial / decision** | Two nav bars are stacked: the dock (`ProtoBar`, sticky z-50) and the page header (sticky z-30). | My safe default: show the dock only inside the portals. Public pages use the page header, which already has Sign in, Register, Dashboard and Log out. |
| LAND-003 | Low | ✅ | **Done** | — | — |
| UI-002 | Low | ✅ | **Partial** | The hamburger is 44 px, but the toast close button is 30 px and other icon buttons have not been measured. | Measure every icon button at 375 px and fix them to 44 px. |
| FOOT-002 | Low | ✅ | **Reopened (regression)** | The 7 Dec change **deleted 13 footer links**: How It Works, For Organizations, Stories, About, Blogs, Find an Expert, Browse Advisors, Book a Session, Project Review, Client Portal, Become an Expert, Expert Sign In, Expert Portal. Only "Code of Conduct" is left in that column. | Restore all of them as real `<a href>` links. Browser test. |
| EXP-004 | Low | ✅ | **Done** | — | — |
| ADM-004 | Low | ✅ | **Done** | — | — |
| CLI-001 | — | ➖ | **Pass** (no change) | — | — |

**Item the owner asked for (not in the original 37)**
- **UPL-001**, Medium, **Open**. KYC PDFs larger than 4 MB cannot be uploaded, because Vercel caps a request body at 4.5 MB. Fix: a server-issued signed upload URL (owner-scoped path), a direct upload to Storage, then server-side verification (size and `%PDF-`). Test in the sandbox.

---

## B. New issues found in this review

### Security

| ID | Sev. | Issue (evidence) | Fix needed |
|---|---|---|---|
| SEC-01 | **Critical** | **Account takeover through registration.** The user id comes from `payload.id` (`authHandler.js:172-174`). It is replaced only when Supabase Auth `createUser` succeeds, and errors are only logged before a token is issued. Registration has **no e-mail format check**: the sandbox accepted `"x y…@evil.io"`. An attacker who makes `createUser` fail can register with a victim expert's id, get a session for that id, read the victim's KYC files, and (as an expert) overwrite the victim's `experts` row. *Confirmed by code. In the sandbox the fake Supabase accepts any e-mail, so the takeover did not trigger there.* | Never take the id from the body. Validate the e-mail strictly. Abort when the Auth user or the users row cannot be created. Sign the token from the stored row. Insert, never upsert, the experts row. |
| SEC-02 | **Critical (if `ADMIN_EMAILS` is not set on Vercel)** | Admin by registration. Any allow-listed e-mail gets the admin role at sign-up, with no proof of e-mail ownership. When `ADMIN_EMAILS` is unset, built-in default aliases (including typo aliases) are used (`session.js:21-36`). Login answers 404 for unknown e-mails, so free aliases can be found. | Remove the default list. Never grant admin at registration; admin is only an existing, verified account plus `ADMIN_EMAILS`. Owner: set `ADMIN_EMAILS`. |
| SEC-03 | High | **Upper-case paths skip the project-review guard.** Express matches routes case-insensitively, but the guard compares case-sensitively (`server.js:2122-2171`). Sandbox: `/activity` → 403, `/Activity` → **200** (admin feed). The same trick on `/Request` skips the client-ownership override. | `app.set('case sensitive routing', true)`, lower-case the guard's path parts, plus tests. |
| SEC-04 | High | **`POST /api/auth` is a login alias with no rate limit and no lockout.** Sandbox: 30 wrong passwords → 30× 401, no 429, and the account is not locked. | Remove the alias, or mount the limiter and lockout on it, plus tests. |
| SEC-05 | High | **The e-mail is injected into the PostgREST `.or()` filter.** `GET /api/bookings` builds the filter from `caller.email` (`server.js:3770`). Sandbox: registering as `e…@x.io,client_id.neq.~` → a brand-new account sees **8 bookings that are not its own** (names, e-mails, prices, Meet links). | Strict e-mail validation at register, profile and login. Escape or quote values in every `.or()`, or use separate `.eq` queries. Audit every `.or(`. Tests. |
| SEC-06 | High · **payment-adjacent** | Wallet routes trust the client-sent `userId`. A user can read another user's ledger, and `POST /api/wallet/deduct` can debit another user (`server.js:4172-4208`). | For non-admins, use only the caller's ids. *Needs your yes: it touches the wallet code.* |
| SEC-07 | High · **payment-adjacent** | The legacy `POST /api/bookings` accepts any column (price, payment_status, expert_id…). `POST /api/bookings/:id/payout` then pays 85 % of that price, so an expert can credit their own wallet. | Remove the legacy route (checkout replaces it), or whitelist its fields. Pay out only paid and accepted bookings. *Needs your yes.* |
| SEC-08 | High · **payment-adjacent** | The project-review status machine is not enforced. submit-project never checks status, and complete-review only refuses "Declined". With two accounts this creates wallet credit (request → decline/refund → submit → complete). | Allowed transitions per action, and a paid status required before complete. *Needs your yes.* |
| SEC-09 | High (suspected, needs an owner check) | `resolveCaller` trusts any Supabase Auth token's e-mail. If Supabase allows public sign-up without e-mail confirmation, someone can sign up as an e-mail that exists only in `public.users` and become that user. | Owner: turn off public sign-up, or require confirmation. Code: map the Auth user to a users row by `user_id`, not by e-mail alone. |
| SEC-10 | Medium | The rate-limit key comes from the **unverified** Authorization header (`server.js:530`). A random header gives a fresh bucket, so the login, register and forgot-password limits can be bypassed (reset-e-mail bombing). | Key on the verified caller, else the IP. Auth routes always use the IP. |
| SEC-11 | Medium | Document delete checks the `expertId` owner but not `filePath` (`server.js:1357`), so another expert's KYC file can be deleted. | Same check as EXP-002 (`parseOwnedStoragePath`), plus a test. |
| SEC-12 | Medium | `POST /api/uploads/avatar` needs **no login**. Anyone can upload to the public bucket under any ownerId, and the bytes are not checked. | Require a session, take the owner from the session, add a rate limit and an image magic-byte check. |
| SEC-13 | Medium | `/api/availability/book` marks any slot BOOKED without a booking or payment, so a calendar can be locked. `/release` can free a slot that already has a paid booking. | Remove `/book` (checkout does this), and refuse release when a paid booking exists. Check that the UI does not use `/book`; see DATA-01. |
| SEC-14 | Medium | Public `/api/reviews` (CDN-cached) and the public expert list expose client e-mails and ids, and expert e-mails and `user_id`. | Use a public column list for public routes. |
| SEC-15 | Medium | KV ownership is decided by **display name** (`session.js:119`). A user who renames themselves to an expert's name can read and write that expert's KV keys. | Key by id only. |
| SEC-16 | Medium (High if the repo is public) | `db.json` is tracked and pushed: 232 accounts, 19 plaintext passwords, hashes and phone numbers. (This is the known open decision H5.) | `git rm --cached`, a history purge (needs your yes), and password rotation. |
| SEC-17 | Low | `/api/expert/profile-change` has **no authentication** (`server.js:1463`). It is latent, because the table is missing on live. | Delete it, or add owner checks and a whitelist. |
| SEC-18 | Low | Raw internal error text is returned in about 30 places. A malformed `x-file-name` header throws. | Generic messages to the client, details only in the log. |
| SEC-19 | Low | Login reveals whether an account exists (404 vs 401). Ten wrong tries lock any account, the admin's included (a denial-of-service). | Same answer for both cases. Lockout per account + IP, with the reset link always allowed. |
| SEC-20 | Low | Logout does not revoke the token on the server. The role inside the token wins over the DB role for 7 days. The token is kept in localStorage. | Server-side revoke on logout. Re-read the role from the DB. (Moving the token to a cookie is a larger change: listed in NEXT_STEPS.) |
| SEC-21 | Low | No length limits on project-review text fields (each write can be 7 MB, an egress risk), no URL scheme allow-list, and `/api/experts/markup` self-edit is not clamped. | Field limits and validation, plus tests. |

### Data, broken flows and fake data

| ID | Sev. | Issue | Fix |
|---|---|---|---|
| DATA-01 | High | **Slot booking can report success without booking.** `supabaseExpertiseService.bookAvailability` (`:199`) does an anon UPDATE. RLS gives 0 rows and **no error**, so it returns `true`, and the `/api/availability/book` fallback never runs (called from `App.tsx:2271`). This is a double-booking risk. | Use the server checkout path only, and fail visibly. Browser test of the booking flow. |
| DATA-02 | Medium | The booking status update fallback (`consultationBookingService.ts:823`) fakes success when RLS silently blocks it, so accept, decline or Meet link can show "saved" when nothing was saved. | Remove the fallback and show the API error. |
| DATA-03 | Medium | The expert-id lookups by e-mail (`ExpertPage.tsx:1041`, `AdminGovernancePortal.tsx:220`) always return nothing in production. | Return the id from an API (`/api/auth/me`, `/api/expert-documents`). |
| DATA-04 | Medium | Remaining fake or misleading data: seeded blog articles by invented authors appear when the blog DB is empty (`data/blogArticles.ts`), there is a "Simulated PDF Download" alert (`App.tsx:1908`), and a "Bank payout (simulated)" row is written to the ledger (`ExpertPage.tsx:2221`, *payment-adjacent*). | Show a real empty state for blogs. Build a real dossier PDF (the generator exists) or remove the button. The payout wording needs your yes. |
| DATA-05 | Medium | Shared state is kept per browser: `admin_deleted_sessions` (one admin's hide-list), `expert_declined*`, and the expert's earnings and trend (local only, so they differ per device). | Read from the DB (`bookings.deleted_by_admin`, declined status, a server-computed earnings summary). |
| RT-01 | Medium | Realtime `postgres_changes` on bookings, experts and expert_documents never fires for the anon key (RLS), so the UI relies on polling. The anon broadcast channels can be spoofed, and `ExpertPage.tsx:1127` writes `verified` from a broadcast into the profile. | Treat broadcasts only as "refresh now" signals and re-read from the API. Drop the dead `postgres_changes` listeners. |
| CODE-01 | Low | Dead code: `supabaseNotificationService.ts` (never called), sample constants in `App.tsx`, `server/password-reset/resetRoutes.js` (never imported). | Delete. |

### SEO, accessibility, performance and console

| ID | Sev. | Issue | Fix |
|---|---|---|---|
| SEO-002 | Medium | Canonicals come from the raw path, so `/about/`, `/home`, `/landing` and `/index.html` each become their own canonical, and `?page=about` gets canonical `/`. | Fixed canonical per page key. |
| SEO-003 | Medium | `og:image` is the 512×512 favicon (259 KB). There is no 1200×630 image and no width, height or alt tags. | Create `og-default.png` (1200×630, under 200 KB). |
| SEO-004 | Low | No structured data (Organization, WebSite, Article, BreadcrumbList). | JSON-LD, pre-rendered. |
| SEO-005 | Low | The sitemap `lastmod` is always today. The legal pages have no description of their own. | Real dates (or none). Per-page descriptions. |
| A11Y-01 | Medium | About 35 modals have no `role="dialog"`, no `aria-modal`, no focus trap and no focus return, including the sign-in modal. | One shared accessible dialog hook, applied to AuthPage, the Footer modal and the main portal modals. |
| A11Y-02 | Medium | The cookie banner never receives focus, so keyboard users must Tab through the whole page to reach it. Manage mode has no Escape handling or focus trap. | Focus management and Escape. |
| A11Y-03 | Medium | The autoplaying hero video has no pause control (WCAG 2.2.2). | Add a "Pause background" toggle. |
| A11Y-04 | Medium | The hero "Ask anything" input has no label. "Select Platform Role" is a `<label>` with no control. Some `outline-none` inputs may have no focus ring. | Labels, a fieldset/radiogroup, and a focus-ring check. |
| A11Y-05 | Low | The toast region has no live-region role. Toasts auto-dismiss with no pause. Escape anywhere deletes a toast. The close button is 30 px. | Fix toastAlerts.ts. |
| A11Y-06 | Low | `text-slate-500` on dark backgrounds is about 4.1:1, which fails for small text. There are many 9–11 px texts. | Raise contrast on the public pages. |
| PERF-005 | Medium | The Google Fonts stylesheet blocks rendering (3 families, one of them a variable font). | Self-host woff2 with preload, or load without blocking. |
| PERF-006 | Low | No long-cache header for hashed `/assets/*`. | Vercel header `max-age=31536000, immutable`. |
| PERF-007 | Low | `<img>` tags have no width, height or `loading="lazy"` (CLS). Two unused 1.5 MB PNGs are in `public/`. | Add the attributes. Remove the PNGs if they are unused. |
| CON-01 | Low | No `unhandledrejection` handler. The video `console.warn` fires on every visit when autoplay is blocked. | Add the handler and lower the log level. |

### Test infrastructure

| ID | Sev. | Issue | Fix |
|---|---|---|---|
| QA-01 | Medium | The 35/35 suite missed AUTH-001's broken regex, the footer regression and every SEC item. The sandbox sets `RATE_LIMIT_SCALE=50`, which hides rate-limit bugs. The fake Supabase accepts invalid e-mails. The whole harness lives in a temp folder that a reboot can wipe. | Copy the harness into the repo (`tests/qa-sandbox/`, no secrets). Add a regression suite with one test per fixed ID. Run the rate-limit tests with scale 1. Make the fake Supabase reject invalid e-mails like the real one does. |

---

## C. Counts

| | Critical | High | Medium | Low | Total |
|---|---|---|---|---|---|
| Original 37: Done (including "done in code, browser re-check pending") | 1 | 2 | 8 | 5 | 16 |
| Original 37: Partial or Reopened | 0 | 4 | 10 | 4 | 18 |
| Original 37: Owner only (code side done) | 1 | 1 | 0 | 1 | 3 |
| New (UPL + SEC + DATA + RT + CODE + SEO + A11Y + PERF + CON + QA) | 2 | 8 | 21 | 13 | 44 |

CLI-001 is a PASS note and is not counted in the 37, the same as in the original report.

---

## D. Assumptions and decisions (safest reasonable choice, written down)

1. **Migration numbers.** `20261202_08_notifications_partitioning.sql` already exists (it is not for live), so the new migrations start at **09**: 09 consent column, 10 notification_rules, 11 newsletter_subscribers. Each has a rollback file. They run only on the sandbox.
2. **Payment-adjacent security holes (SEC-06, SEC-07, SEC-08, and the DATA-04 payout wording).** These are authorization bugs that move internal wallet balances. They are not Razorpay or top-up work. Because you said "do not touch payments", **I will not change them unless you say yes.** They stay in the register as open High issues, and the launch verdict will treat them as blockers while money can move.
3. **LAND-002.** Unless you decide otherwise: the dock bar shows only inside the portals, and the public pages use the single page header.
4. **PERF-001 video.** I cannot re-encode it without downloading the 18.4 MB file from your CloudFront and installing ffmpeg. Both need your permission. Without that, I do the code side (poster, env URL, pause control, the existing phone and slow-link gating) and give you the exact ffmpeg command.
5. **ADM-003.** A dedicated `notification_rules` table replaces the JSON blob. The existing rules are copied over by the migration, and the API stays backward compatible.

## E. Phase 2 order

1. Critical: SEC-01, SEC-02
2. High: AUTH-001 (reopened), SEC-03, SEC-04, SEC-05, DATA-01, FOOT-002 (regression), ALL-002, AUTH-003, PERF-001, SEC-09 (code part). SEC-06, SEC-07 and SEC-08 only with your yes.
3. Partly-fixed items, as you asked: ALL-003, ADM-003, AUTH-004, PERF-002, ALL-007, LEGAL-001, LAND-002, BLOG-001, UPL-001
4. Medium, then Low, in table order

Each item follows the loop: root cause → fix → regression check → own test → related-flow tests → DONE.
