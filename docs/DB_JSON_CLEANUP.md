# db.json: move the last accounts to Supabase, then stop tracking it (B7, H5)

Production no longer reads or writes `db.json`; Supabase is the only store (Part 3, commit "Part 3"). What is left is a one-time account copy and the git cleanup.

**Before any step below:**
1. Take a Supabase backup.
2. Save the output of `select * from pg_policies where schemaname in ('public','storage');`

## A. Copy accounts that exist only in db.json (insert-only)

Run these on your own computer, in the project folder. The project `.env` must hold the **live** `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

1. Dry run (writes nothing; prints what it would insert and which accounts need a password reset):

```powershell
node scripts/migrateDbJsonToSupabase.js
```

2. If the numbers look right, apply:

```powershell
node scripts/migrateDbJsonToSupabase.js --apply
```

3. Run it once more. It must say `to insert: 0`.

Guarantees, tested on the stand-in (dry run → apply → re-run inserts 0):
- an e-mail that already exists in Supabase is never changed;
- bcrypt hashes are copied as they are;
- accounts without a bcrypt hash get an unusable random hash and are listed;
- new experts get `verified = false`, so they must pass KYC again;
- bookings, notifications, blogs and wallet values are **not** copied.

## B. Force a password reset for exposed accounts

- 12 `db.json` accounts store a password that is **not** a bcrypt hash (it looks like plain text).
- Their e-mails are in `private/db-json-force-reset.txt`. That folder is git-ignored and Vercel-ignored.
- Because `db.json` is in the git history, treat those passwords as exposed.

Steps:

1. **Read-only check on live:** which accounts on live still have a non-bcrypt password.

```sql
select email, role, created_at from public.users
where password_hash !~ '^\$2[aby]\$' order by created_at;
```

2. **Force reset (writes).** For each e-mail from the file that exists on live, paste the e-mails into the list below and run it. It gives the account an unusable random bcrypt password and signs out every session (`token_version + 1`). The user then uses **"Forgot password?"**, which needs SMTP to be configured.

```sql
update public.users
   set password_hash = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf', 10)),
       token_version = token_version + 1
 where lower(email) in ('first@example.com', 'second@example.com');  -- paste the e-mails here
```

3. If any of these accounts also exists in **Supabase Auth** (Dashboard → Authentication → Users), use "Send password recovery" there too.

## C. Stop tracking db.json in git (needs your yes — I have NOT run these)

Your working copy of `db.json` stays on disk. Only git stops tracking it.

```powershell
git rm --cached db.json
```

```powershell
Add-Content .gitignore "db.json"
```

```powershell
git commit -m "Stop tracking db.json (personal data)"
```

## D. Purge db.json from the git history (DESTRUCTIVE — needs your explicit yes; NOT run)

This rewrites every commit id and needs a force-push. Anyone with a clone must re-clone. Old copies on GitHub may survive in forks and caches, so the 12 passwords stay "exposed" either way (step B).

1. Full backup first (keep it outside the repo):

```powershell
git bundle create ..\repo-backup-before-dbjson-purge.bundle --all
```

2. Rewrite history (same method as the 25 Nov purge):

```powershell
git filter-branch --force --index-filter "git rm --cached --ignore-unmatch db.json" --prune-empty --tag-name-filter cat -- --all
```

3. Force-push every branch and tag (this is the irreversible part on GitHub):

```powershell
git push origin --force --all
```

```powershell
git push origin --force --tags
```

Afterwards, GitHub Support can purge cached views of old commits if the repository was ever public.
