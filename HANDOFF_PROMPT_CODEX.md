# Handoff prompt for Codex — Mentora fix work (continue from step 7)

Copy everything below the line into Codex.

---

You are continuing a fix project on the Mentora website (www.mentaura.me). The project folder is the current folder (`A:\website\MY Best Project ( Latest(11) Updated Version )`), on git branch `fix/live-qa-2026-12-07`. Another AI did steps 1–6 and most of step 7; you finish the rest.

## Hard rules (from the owner — follow exactly)
- Do NOT commit, push or deploy unless the owner explicitly says so.
- Do NOT write to the live Supabase database. Test only on the local sandbox (PGlite stand-in, local server.js, Vercel simulator, vite build).
- Payments / Razorpay are OUT OF SCOPE. Do not touch them.
- Everything else, including small and low-priority issues, is IN SCOPE.
- Do not trust the status column of old reports; re-verify each item yourself. Treat every 🟡 (partly fixed) item as NOT finished.
- DB changes: write migration files (next number is 13) in `supabase/migrations/` with a `.rollback.sql` next to each, run them only on the sandbox, never on live.
- Never mark something fixed if it only works after a manual owner step; never silently skip anything.
- No half fixes, no hiding problems, no deleting features to pass a test, no fake data.
- Keep existing working features working.
- If something is ambiguous, make the safest reasonable choice, write the assumption down in the report, and continue.
- Do NOT fix SEC-06, SEC-07, SEC-08, SEC-16 or the DATA-04 payout wording without the owner's explicit yes. Downloading the CloudFront video or installing ffmpeg also needs permission.
- After each step, tell the owner what was done and what is next.

## Key files to read first
- `ISSUE_REGISTER_2026-12-08.md`: the full issue list (IDs, severity, what to do).
- `tests/qa-sandbox/PROGRESS.md`: what is already done, how it was tested, and what is PARTIAL. Append a row per item you finish.
- `tests/qa-sandbox/run.sh`: the sandbox runner.
  - `sh tests/qa-sandbox/run.sh fresh` starts with a new DB and all migrations.
  - No argument keeps the DB, rebuilds and restarts.
  - `nobuild` restarts without rebuilding.
  - `stop` stops everything.
  - Ports: 54401 DB stand-in (SQL via `POST http://127.0.0.1:54401/__sql`), 5055 API, 5180 site (Vercel simulator).
  - The sandbox builds from its own copy: `$TEMP/mentora-qa-sandbox/app`, not `./dist`.
  - Always redirect output to a file, e.g. `> "$TEMP/mentora-qa-sandbox/logs/run.out" 2>&1`.
- Test suites in `tests/qa-sandbox/suites/` (run with node). Last known results:
  - `test_phase2.mjs` 97/97
  - `test_qa1207.mjs` 36/36
  - `test_step6.mjs` 74/74. It only runs on a DB without migrations 09–11, i.e. before `run.sh fresh`.
- `seed_browser.mjs` seeds a sandbox expert and client (password `GoodPass#2026`). The sandbox admin is `admin@sbx.test` / `AdminPass#2026`, created by `adminToken()` in `lib.mjs`.
- Always run `npx tsc -b` after code changes.
- Shell pitfall: backslashes in regexes written through shell heredocs got stripped several times. Edit regex lines with a real file editor and check the result.

## Already done (do not redo — verify only)
- Steps 1–6 (see PROGRESS.md), including:
  - DATA-01/02/03, SEC-13, RT-01, ALL-002, ALL-003, AUTH-003, AUTH-004, ADM-003, FOOT-002
  - PERF-001 code side; still PARTIAL: the owner must re-encode the video and make a landing poster
  - FOOT-001 PARTIAL (needs SMTP)
  - Migrations 09, 10 and 11 with rollbacks

## Step 7 — in progress, finish it
Already done in code (tsc passes, sandbox rebuilt; NOT yet tested or logged):
- PERF-002:
  - `src/supabaseClient.ts` now exports `getSupabase()` (lazy) and `hasStoredSupabaseSession()`. All callers were converted.
  - The admin desks and charts are lazy-loaded (`src/components/AdminCharts.tsx` is new). Admin chunk 383 → 159 KB.
  - The Supabase vendor chunk is no longer preloaded on the landing page.
- SEO-002/004/005:
  - `src/seo/routeMeta.json` is the single list of page titles, descriptions and canonical paths.
  - `src/seo/structuredData.js` (+ `.d.ts`) builds the JSON-LD.
  - `src/lib/pageMeta.ts` takes a required `path` and a `jsonLd` option.
  - App.tsx and MentoraBlogsPage.tsx use them.
  - The sitemap carries real `lastmod` dates only.
- SEO-003: `public/og-default.jpg` (1200×630, 74 KB) is referenced in `index.html`, `pageMeta.ts` and `structuredData.js`.
- BLOG-001: `scripts/build-seo.mjs prerender` writes `dist/<route>/index.html` for the public pages, every article and `404.html`. The `package.json` build script and `run.sh` call it, and `vercel-sim.mjs` serves `<dir>/index.html`. Checked by curl: `/about` and an article serve their own title, canonical, og:image and JSON-LD.
- BLOG-002 (new issue: invented author names, fake quotes, a stock photo of a stranger on the 11 seed articles):
  - `src/data/seedBlogs.json` and `src/data/blogArticles.ts` now use "Mentora Editorial Team", and quotes became callouts.
  - The author presets and stock photo were removed from `AdminBlogsDesk.tsx` (`initialsAvatar` is used instead).
  - Migration `20261208_12_blog_seed_bylines.sql` + rollback were written for live data but NOT yet tested.

Still to do for step 7:
1. Test migration 12 on the sandbox. Insert seed-like blog rows first, because the sandbox may not have the `blogs.meta` column or the seed rows; check `tests/qa-sandbox/baseline_schema.sql` and `supabase/workflow-fixes/02_blogs_cms.sql`. Run it twice (it must be idempotent), roll it back and confirm the originals are restored, then re-apply.
2. Write `tests/qa-sandbox/suites/test_step7.mjs`, covering:
   - each pre-rendered page has its own title, description, canonical and og tags, plus JSON-LD of the right @type
   - noindex pages have no canonical
   - the 404 page is noindex
   - the sitemap has no "today" dates
   - the canonical for `/about/`, `/home` and `?page=about` resolves to one URL in the running app (check in the browser)
   - `og-default.jpg` returns 200 and is 1200×630
   - the landing HTML does not modulepreload `vendor-supabase`
   - the admin chunk has no recharts
   - no "Krishnan Iyer", "Sunita Rao" or the photo-1534528741775 URL in the built bundle
   - `TERMS_VERSION` in `server/authHandler.js` equals `UPDATED` in `src/components/LegalPage.tsx` equals `legalUpdated` in `routeMeta.json` (written in different date formats; compare the dates)
3. Run all suites (phase2, qa1207, step7) plus `npx tsc -b`.
4. Check in the browser at 1024 px and 375 px:
   - The landing page loads and React replaces the static pre-rendered text with no broken layout.
   - Signing in still works. It uses the Supabase fallback through `getSupabase()`.
   - Expert and admin live channels still subscribe.
   - Each admin desk opens; the charts and the notification, blogs, project-review and availability desks show "Loading…" and then load.
   - Blog articles show the new byline and no stock face.
5. Log PERF-002, BLOG-001, BLOG-002, SEO-002, SEO-003, SEO-004, SEO-005 and migration 12 in PROGRESS.md. PERF-002 remaining note: the landing entry is still ~617 KB (index 300 + react 182 + motion 135); consider lazy-loading framer-motion parts.

## Step 8
Read each item in the register first.
- **ALL-007:** hide the personal LinkedIn and Instagram links in `src/config/site.ts` unless a company URL is configured through `VITE_LINKEDIN_URL` / `VITE_INSTAGRAM_URL`. The defaults are currently the owner's personal profiles.
- **LEGAL-001:** finish the legal pages (`src/components/LegalPage.tsx`).
  - The Privacy Policy must mention the newsletter (data, double opt-in, unsubscribe) and consent recording.
  - Keep `UPDATED`, `TERMS_VERSION` and `routeMeta.legalUpdated` in sync.
  - Changing the terms version changes what new users accept, so note it.
- **LAND-002:** show the navigation dock only inside the portals, not on the landing page.
- **UPL-001:** uploads over 4 MB fail on Vercel because of the body limit. Use Supabase signed upload URLs, created server-side with a size and type check.

## Step 9
- **SEC-11 to SEC-21**, except SEC-16 (needs the owner's yes). SEC-11: validate `filePath` in `/api/expert-documents/delete`, so only the caller's own storage path is accepted.
- **A11Y-01 to A11Y-06**, plus one thing noticed during step 6: the sign-up consent checkbox's accessible name reads "on" in the accessibility tree; give it a proper label.
- **PERF-005 to PERF-007**, **CON-01**, **CODE-01**, **UI-002**, **AUTH-006**, **ALL-005**.
- **DATA-05**. DATA-04: fix only the non-wording parts, and ask the owner about the wording.
- **Small gaps found earlier:**
  - The admin availability counter tiles read 0 under the error banner; they should show "—".
  - The pause-background button (bottom-left) can overlap the expert portal's left column and the cookie banner.
  - A stale session after the account is deleted (`/api/auth/me` returns 404) still shows the user as signed in on the landing page; it should sign out.
  - `src/services/razorpayService.ts` has a default phone number; this is payment code, so only report it.
  - In the sign-up form, the Terms link inside the checkbox label is easy to click by accident.

## Step 10 — Phase 3 full retest
- Run `run.sh fresh`, then every suite. Old scratch suites, e.g. `test_p17`, expect a client to POST `/api/bookings`; that is now intentionally 403, so update or retire those tests and explain why.
- Run `npx tsc -b`, `vite build` and `npm audit`.
- Security re-check: auth, IDOR, rate limits, CSP, and uploads.
- Accessibility: keyboard, labels and contrast.
- SEO: view the raw HTML of the pre-rendered pages.
- Performance: chunk sizes.
- Browser flows at 1024 and 375 px for visitor, client, expert and admin: register, sign in, book, accept, KYC, notifications, blogs, footer newsletter, and the legal pages.

## Step 11 — Phase 4 reports
Write these three files in the project folder:
1. **`FINAL_FIX_REPORT.md`:** every register item with its final status (DONE / PARTIAL / NOT FIXED / OWNER STEP), the root cause, the fix, the test evidence, and assumptions made.
2. **`OWNER_MANUAL_STEPS.md`**, ending with a "PUBLIC LAUNCH VERDICT". It must include:
   - run migrations 09, 10, 11 and 12 on live, in order
   - check that `/api/health` shows no `pending_migrations`
   - set `ADMIN_EMAILS`, `SESSION_SECRET`, SMTP and Upstash
   - turn off public sign-up in Supabase Auth
   - re-encode the hero video to 2–4 MB and make a landing poster, with an exact ffmpeg command, e.g. `ffmpeg -i in.mp4 -vf "scale=1280:-2" -c:v libx264 -crf 28 -preset slow -an -movflags +faststart out.mp4` and `ffmpeg -ss 1 -i in.mp4 -frames:v 1 -q:v 3 poster.jpg`, then set the `VITE_*_VIDEO_URL` / `_POSTER` variables
   - if the video moves to another CDN, add it to the CSP `media-src` in `vercel.json`
   - after deploy, run `curl -s https://www.mentaura.me/about | grep canonical` to confirm Vercel serves the pre-rendered `about/index.html`
   - set company social URLs
   - make sure `support@mentaura.me` exists
   - real blog author names, if wanted
3. **`NEXT_STEPS_AND_RISKS.md`:** list the payment workflow (Razorpay) as deferred, plus the remaining risks.

Start by reading `ISSUE_REGISTER_2026-12-08.md` and `tests/qa-sandbox/PROGRESS.md`. Then run `sh tests/qa-sandbox/run.sh fresh` and re-seed with `node tests/qa-sandbox/suites/seed_browser.mjs`. Then continue with step 7, "Still to do".
