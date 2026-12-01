# Operations: monitoring, restore drill, shared rate limits, security notes

Owner steps for the items code cannot finish on its own (Part 4: H8, H9, M11, M12, M13, L4).

## 1. Uptime monitoring and alerts (H8)

`GET /api/health` answers:
- **200** with `"database":"connected","money":"ok"` when healthy;
- **503** when the database is unreachable, or when the money functions (migration 02) are missing in production.

To set it up:
1. Create a free monitor at an uptime service (UptimeRobot, Better Stack or similar):
   - type HTTP(s), URL `https://<your-domain>/api/health`, interval 5 minutes;
   - alert when the status is not 200;
   - alert e-mail = your address.
2. Vercel → Project → Settings → Notifications: turn on deployment-failure e-mails.
3. Supabase → Project → Settings → Usage: turn on spend and usage alerts (egress, database size). This is the signal that warned too late in the egress incident.
4. Optional: a Vercel Log Drain (or Sentry) for server errors. Every API error is logged with a `[area]` prefix, for example `[wallet]` or `[notif-config]`.

## 2. Restore drill (H9): once before launch, then every 3 months

1. Supabase → Database → Backups: download the latest backup. Alternatively, run `node scripts/backupSupabase.js` on your computer; it writes the tables to `backups/`, which is git-ignored.
2. Create a second, free Supabase project called "restore-drill".
3. Restore into it:
   - for a dashboard backup, use `psql` with the restore file;
   - for the script backup, apply `supabase-schema.sql` and migrations 01 → 06, then import the JSON files with the Table Editor.
4. Compare row counts between live and the drill project for `users`, `experts`, `bookings`, `wallet_transactions` and `notifications`:

```sql
select 'users', count(*) from users
union all select 'bookings', count(*) from bookings
union all select 'wallet_transactions', count(*) from wallet_transactions;
```

5. **Storage files** (KYC documents, avatars) are **not** in database backups. Download the buckets `expert-documents` and `avatars` separately: Dashboard → Storage → bucket → select all → Download.
6. Delete the drill project afterwards.

## 3. Shared rate limits across Vercel instances (M11)

- Without setup, every Vercel instance counts on its own.
- The notification pair cap (20 an hour) is already counted in the database.
- To make **all** limits shared (sign-in, KV, wallet, booking):
  1. Create a free Upstash Redis database at upstash.com.
  2. Copy its **REST URL** and **REST token**.
  3. In Vercel → Environment Variables, add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
  4. Redeploy.
- If Upstash is down or slow (over 800 ms), the app falls back to the per-instance counter, so requests are never blocked by Upstash itself.
- Tested locally: two server instances sharing one fake Upstash; the 21st sign-in attempt was refused on the second instance.

## 4. CORS and Content-Security-Policy (M12)

**CORS:**
- The API answers cross-site browser requests only from the site's own origin, the origins in `FRONTEND_URL` (comma-separated) and the Vercel deployment URL.
- Set `FRONTEND_URL` to your domain, for example `https://www.mentora.in,https://mentora.in`.

**CSP:**
- `vercel.json` sends `Content-Security-Policy-Report-Only`: it logs violations in the browser console and blocks nothing.
- Tested locally: the only reports came from the local test database's `ws://127.0.0.1` address. Live uses `wss://*.supabase.co`, which the policy allows.

To make the CSP enforcing, after a preview deployment:
1. Open the preview in Chrome, then DevTools → Console.
2. Use landing, sign-in, both portals, the admin desks, a KYC upload, a booking and (once wired) Razorpay checkout.
3. If no "violates the following Content Security Policy" lines appear, rename the header key in `vercel.json` from `Content-Security-Policy-Report-Only` to `Content-Security-Policy` and redeploy.
4. If a line appears, add that host to the matching directive first.

## 5. Session token in the browser (M13)

How the sign-in token works today:
- It is a signed token (HMAC, 7-day lifetime) stored in `localStorage`.
- The server can revoke it immediately: sign-out everywhere and password changes bump `users.token_version`.
- The risk is that a script injected into the page (XSS) could read it.

Mitigations in place:
- React escapes output.
- The CSP above (once enforcing) blocks injected scripts.
- `X-Frame-Options: DENY`.

The long-term option is moving the token to an `httpOnly` cookie. That needs CSRF protection on every write and changes every API call, so it is a planned change, not a quick fix. Recommendation: do it after launch, before the user base grows.

## 6. Third-party media (L4)

These are hosted by others and can disappear or change:

| What | Host | Where used |
|---|---|---|
| Landing and expert background videos | `d8j0ntlcm91z4.cloudfront.net` | `src/data/landingVideoConfig.ts`, `src/data/expertVideoConfig.ts` |
| Stock photos (fallback avatars, decoration) | `images.unsplash.com` | many components |
| Payment icon | `cdn-icons-png.flaticon.com` | `src/services/razorpayService.ts` |
| Fonts | `fonts.googleapis.com` / `fonts.gstatic.com` | `index.html` |

To own them:
1. Download each video and the photos you keep.
2. Upload them to a **public** Supabase Storage bucket (for example `media`), or to `public/` for small files.
3. Replace the URLs in the files above.
4. Remove the hosts you no longer need from the CSP.
