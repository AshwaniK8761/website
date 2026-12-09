# Mentora (www.mentaura.me): owner manual, step by step

Updated 8 December 2026. This replaces the earlier version.

- **Part A** lists the steps only you can do: accounts, keys, live database, legal details.
- **Part B** lists the work that is still open, apart from the payment system, with how to fix each item.
- **Part C** lists the payment work you chose to leave for later.
- **Part D** is the final verdict.

Do the steps in Part A in the order shown. Do not skip one: later steps depend on earlier ones.

---

## Part A: owner steps, in order

### Step 1: Save the code (commit), without deploying yet
1. Review the changes on the branch `fix/live-qa-2026-12-07`, then commit them. About 85 files changed. Nothing has been committed yet.
2. That commit also removes `db.json` from git (it is already staged as "deleted"; the file stays on your disk). Make sure `db.json` is in `.gitignore` before you commit.
3. Push the branch and open a pull request. **Do not merge or deploy yet.** Steps 2–5 must be done first.

### Step 2: Clean up the leaked passwords (SEC-16)
1. `db.json` was pushed to git in the past. It contains 232 accounts, 19 plaintext passwords, password hashes and phone numbers.
2. Reset the password of every account listed in `db.json`, or force a password reset for all users. Start with any admin account.
3. If the repository is, or ever was, public: remove `db.json` from the git history with `git filter-repo --path db.json --invert-paths`, then force-push. Everyone with a copy must clone again. Rotate any key that was ever committed, for example the Supabase service key and the session secret.
4. If the repository was always private, removing it from history is optional, but the password resets are still required.

### Step 3: Back up and update the live database
1. In Supabase, take a full backup of the production database first.
2. In the Supabase SQL editor, run these migrations from `supabase/migrations/`, one at a time, in this order:
   1. `20261208_09_users_terms_consent.sql`
   2. `20261208_10_notification_rules.sql`
   3. `20261208_11_newsletter_subscribers.sql`
   4. `20261208_12_blog_seed_bylines.sql` (needs the blogs table with its `meta` column)
   5. `20261208_13_kyc_bucket_limits.sql` (10 MiB PDF-only document bucket)
   6. `20261208_14_expert_earnings_summary.sql`
3. Keep the matching `.rollback.sql` files. Use one only if that migration causes a problem.
4. Migrations 01–07 have been on live since 5 December. Do not run them again.

### Step 4: Set the server settings in Vercel
Go to Vercel → Project → Settings → Environment Variables, choose Production, and set the variables below.

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | The service key (a new one if you rotated it in step 2) |
| `VITE_SUPABASE_URL` | The same project URL as `SUPABASE_URL` |
| `VITE_SUPABASE_ANON_KEY` | The anon key |
| `SESSION_SECRET` | A long random value, for example the output of `openssl rand -hex 32` |
| `ADMIN_EMAILS` | The admin e-mail address(es), comma-separated |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Your mail provider's settings, for example Zoho, Google Workspace or Resend |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Create a free Upstash Redis database; this makes rate limits work across all server instances |
| `VITE_SITE_URL` | `https://www.mentaura.me` |
| `VITE_SUPPORT_EMAIL` | `support@mentaura.me` |
| `VITE_LINKEDIN_URL`, `VITE_INSTAGRAM_URL` | Company pages only. Leave them empty to hide the icons. |
| `VITE_LEGAL_ENTITY`, `VITE_REGISTERED_ADDRESS`, `VITE_GRIEVANCE_OFFICER` | Company legal name, registered address, and the Grievance Officer's name and e-mail |

Two flags must stay off in production:
- Do **not** set `DEMO_MODE` or `VITE_DEMO_MODE`. They give new accounts ₹25,000 of demo money.
- Do **not** set `RATE_LIMIT_SCALE`. It is for testing only.

### Step 5: Supabase Auth and e-mail
1. Supabase → Authentication → Providers → Email: turn off public "Allow new users to sign up". The app creates accounts through its own server.
2. Add SPF, DKIM and DMARC DNS records for `mentaura.me`, as your mail provider describes, so e-mails don't land in spam.
3. Create the mailbox `support@mentaura.me` and send a test e-mail to it.

### Step 6: Hero video and poster
1. Install ffmpeg on your computer, download the current hero video, then run:
   ```sh
   ffmpeg -i in.mp4 -vf "scale=1280:-2" -c:v libx264 -crf 28 -preset slow -an -movflags +faststart out.mp4
   ffmpeg -ss 1 -i in.mp4 -frames:v 1 -q:v 3 poster.jpg
   ```
2. Check that `out.mp4` is about 2–4 MB and still looks good.
3. Upload both files to your CDN, then set `VITE_LANDING_VIDEO_URL`, `VITE_LANDING_VIDEO_POSTER`, `VITE_EXPERT_VIDEO_URL` and `VITE_EXPERT_VIDEO_POSTER`.
4. If the CDN domain changes, add it to `media-src` (and `img-src` for the poster) in `vercel.json`.

### Step 7: Legal pages and content
1. Have a lawyer review the Terms, Privacy Policy and Refund Policy (`src/components/LegalPage.tsx`).
2. If the wording changes, change the date in three places to the same day:
   - `TERMS_VERSION` in `server/authHandler.js`
   - `UPDATED` in `LegalPage.tsx`
   - `legalUpdated` in `src/seo/routeMeta.json`
3. Blog bylines now read "Mentora Editorial Team". Use a real person's name only with their agreement.

### Step 8: Deploy and check the live site
Merge the pull request so Vercel deploys, then check each of these:
1. `https://www.mentaura.me/api/health` shows `"database":"connected"`, with no `pending_migrations` and no `missing_optional_settings`.
2. `curl -s https://www.mentaura.me/about | grep canonical` shows a canonical ending in `/about`. Also check one blog article URL, and an unknown URL that should give a 404 page.
3. Register a new client and a new expert, then sign in with each.
4. Sign in as admin, approve the expert's KYC, and open every admin desk.
5. Test forgot-password, the newsletter subscribe, its confirmation e-mail and the unsubscribe link, all with a real mailbox.
6. Upload a PDF of about 5 MB as an expert.
7. Book a session, have the expert accept it, and check the notifications.
8. Open the site on a phone and check the landing page, sign-in, the portals and the footer.

---

## Part B: open work apart from payments (must be fixed before public launch)

The code builds and all automated tests pass. The items below are still open. They are ordered by importance.

### B1: Critical (fix before launch)

| # | Issue | How to fix |
|---|---|---|
| 1 | **Full manual retest not done** (step 10 of the plan). Many fixes are tested only by automated tests, not by a person using the site. | Run every flow by hand on a staging deployment at phone (375 px) and desktop (1024 px) widths, for a visitor, client, expert and admin. Write down any failure and fix it before launch. |
| 2 | **Vulnerable packages:** `npm audit` reports 7 issues (6 high) in body-parser, follow-redirects, nodemailer, react-router, source-map-js and vite. | Run `npm audit fix`, then `npx tsc -b`, `npm run build` and the sandbox suites. Don't use `--force` without testing. |
| 3 | **Legal pages incomplete** (LEGAL-001). The company name, address and Grievance Officer are missing; Indian IT Rules require a Grievance Officer. | Set the three `VITE_LEGAL_*` variables (step 4) and get the legal review (step 7). |
| 4 | **Live realtime not verified** (RT-01, PERF-002). Live updates between portals were not tested against real Supabase. | After deploy, open the client and expert portals side by side. Accept a booking and check that the other side updates without a page reload. |
| 5 | **Remaining API inputs** (SEC-15, SEC-17, SEC-20, SEC-21). Some nested fields have no length limit; old name-keyed client data has not been migrated; logout revocation across server instances is untested. | Add length and type limits on every remaining POST body field; move the old name-keyed records to e-mail keys; test logout on two devices. |

### B2: Important (fix soon after launch, or before if there is time)

| # | Issue | How to fix |
|---|---|---|
| 6 | Accessibility (A11Y-01 to 06). Some pop-ups still lack full keyboard handling; colour contrast and focus outlines are not measured everywhere. | Use Tab and Escape through every dialog; run the axe or Lighthouse accessibility check on each page; fix everything that scores below AA. |
| 7 | Blog pages are pre-built only from articles that exist when the site is built (BLOG-001). | Trigger a new Vercel deploy after publishing articles, or add a Vercel Deploy Hook that the admin blog desk calls on publish. |
| 8 | Large uploads (UPL-001): abandoned uploads and two uploads replacing each other are not handled. | Add a cleanup job that deletes unconfirmed uploads older than 24 hours, and lock replacement per document type. |
| 9 | Data kept only in one browser (DATA-05, legacy parts). | Move every remaining `localStorage` business data (anything other than settings) into server tables. |
| 10 | Performance (PERF-002, 005, 007). The landing page JavaScript is about 617 KB, and fonts block the first paint. | Lazy-load framer-motion parts; self-host the fonts with `font-display: swap`; add width and height to large images. Measure with Lighthouse on the live site. |
| 11 | Small UI items (UI-002, AUTH-006, CON-01). Some icon buttons are under 44 px; a few technical words remain on admin screens; the browser console has not been checked on live. | Measure the tap targets; review the admin wording; open the live site with DevTools and fix any console error. |
| 12 | Rate limits rely on Upstash being configured (SEC-10). | Done once step 4 is complete. Confirm `/api/health` no longer lists Upstash as missing. |

### B3: Monitoring after launch
- Watch the Supabase usage page (egress) daily for the first week. The project was paused once for too much egress.
- Watch the Vercel function logs for `[server-error …]` lines. Each has a reference code that users can quote to support.

---

## Part C: deferred until you build the payment system

These are known, recorded, and **block a public launch while real money or wallet credit can be used**:
1. `/api/wallet/deposit` lets any signed-in user add money to their own wallet without paying (the simulated UPI top-up depends on it). Fix: credit the wallet only from a server-verified payment, such as a Razorpay order plus a webhook signature check.
2. `/api/project-reviews/:id/pay` with a non-wallet method marks a review as paid without verifying the payment. Fix: same as item 1.
3. The "Bank payout (simulated)" withdrawal and its wording (DATA-04). Fix: build real payouts (for example Razorpay Payouts), or label it clearly as "request withdrawal" with admin approval.
4. `src/services/razorpayService.ts` has a default phone number `+91 98765 43210`. Fix: pass the user's real phone number, or none.

Already fixed with your approval on 8 December 2026:
- **SEC-06:** wallet owner checks.
- **SEC-07:** session payouts need an accepted and paid session.
- **SEC-08:** project-review steps are checked against the review's status.

The tests are in `tests/qa-sandbox/suites/test_sec_money.mjs` (35/35).

---

## Part D: final verdict

**PUBLIC LAUNCH VERDICT: HOLD.**

**If you finish every step in Part A, will anything still be left to do on the website? YES.**
- You still need to fix the Critical items in Part B1: the manual retest, the package updates, the legal details, the live realtime check and the remaining API input limits.
- You also need the payment system in Part C before you take real money.
- Once Part A, Part B1 and Part C are done, the site can launch. Part B2 can follow soon after.
