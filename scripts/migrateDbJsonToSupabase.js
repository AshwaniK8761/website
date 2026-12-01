// Copies ACCOUNTS that exist only in db.json into Supabase. Safe to re-run.
//
//   node scripts/migrateDbJsonToSupabase.js            dry run: prints what it WOULD do, writes nothing
//   node scripts/migrateDbJsonToSupabase.js --apply    inserts the missing accounts
//
// Rules (the old version upserted on e-mail with NEW ids, overwrote live password hashes, gave
// accounts without a bcrypt hash the password "password123", marked every expert verified and every
// blog published, and duplicated notifications on each run):
//  - INSERT ONLY: an e-mail that already exists in public.users is never touched.
//  - bcrypt hashes are copied as they are. Anything else (plain-text passwords from early
//    builds) is NOT copied: the account gets an unusable random hash and must use
//    "Forgot password?" (needs SMTP). The affected e-mails are listed.
//  - an experts row is added only for a migrated account that has none, with verified = false:
//    the expert has to pass the KYC desk again.
//  - bookings, availability, project reviews, notifications, blogs and wallet values in db.json
//    are NOT copied (stale local test data; the live tables are the source of truth). Their counts
//    are printed so you can decide.
// Take a Supabase backup before --apply.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { supabase } from '../server/supabaseClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, '../db.json');
const APPLY = process.argv.includes('--apply');
const isBcrypt = (h) => /^\$2[aby]\$\d\d\$/.test(String(h || ''));
const cleanEmail = (e) => String(e || '').toLowerCase().trim();

async function existingEmails(table, emails) {
  const found = new Set();
  for (let i = 0; i < emails.length; i += 100) {
    const { data, error } = await supabase.from(table).select('email').in('email', emails.slice(i, i + 100));
    if (error) throw new Error(`${table} lookup failed: ${error.message}`);
    for (const r of data || []) found.add(cleanEmail(r.email));
  }
  return found;
}

async function run() {
  if (!fs.existsSync(DB_PATH)) { console.error('db.json not found at', DB_PATH); process.exit(1); }
  const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  const users = (db.users || []).filter((u) => cleanEmail(u.email));
  const emails = [...new Set(users.map((u) => cleanEmail(u.email)))];
  const onLive = await existingEmails('users', emails);
  const missing = users.filter((u, i, a) => !onLive.has(cleanEmail(u.email)) && a.findIndex((x) => cleanEmail(x.email) === cleanEmail(u.email)) === i);

  const needReset = [];
  const unusable = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
  const userRows = missing.map((u) => {
    const hash = [u.password_hash, u.password].find(isBcrypt);
    if (!hash) needReset.push(cleanEmail(u.email));
    return {
      id: crypto.randomUUID(),
      email: cleanEmail(u.email),
      password_hash: hash || unusable,
      full_name: u.full_name || u.name || null,
      role: ['expert', 'client'].includes(u.role) ? u.role : 'client', // never 'admin' (admins come from ADMIN_EMAILS)
      phone: u.phone || null,
      bio: u.bio || null,
      created_at: u.createdAt || new Date().toISOString()
    };
  });

  const expertEmails = userRows.filter((u) => u.role === 'expert').map((u) => u.email);
  const expertsOnLive = await existingEmails('experts', expertEmails);
  const expertRows = userRows.filter((u) => u.role === 'expert' && !expertsOnLive.has(u.email)).map((u) => {
    const src = (db.experts || []).find((e) => cleanEmail(e.email) === u.email) || users.find((x) => cleanEmail(x.email) === u.email) || {};
    return {
      id: crypto.randomUUID(), user_id: u.id, email: u.email, name: src.name || u.full_name || 'Expert',
      field: src.field || 'General Advisory', title: src.title || '', bio: src.bio || '',
      years_of_experience: Number(src.years) || 0, base_rate: Math.min(1000, Math.max(0, Number(src.baseRate) || 600)),
      project_rate: Number(src.projectRate) || 0, verified: false
    };
  });

  console.log(`db.json accounts: ${users.length}; already in Supabase: ${users.length - missing.length}; to insert: ${userRows.length} (${expertRows.length} with a new experts row, verified=false)`);
  console.log(`accounts that must use "Forgot password?" (no bcrypt hash in db.json): ${needReset.length}`);
  for (const e of needReset) console.log('   reset needed:', e);
  console.log('NOT copied (counts only):', ['bookings', 'availabilities', 'projectReviews', 'notifications', 'blogs', 'reviews'].map((k) => `${k}=${(db[k] || []).length}`).join(', '), `kv keys=${Object.keys(db.kv || {}).length}`);

  if (!APPLY) { console.log('\nDRY RUN: nothing was written. Re-run with --apply after taking a backup.'); return; }
  for (let i = 0; i < userRows.length; i += 50) {
    // ignoreDuplicates: if an e-mail appeared on live since the check above, it is left alone
    const { error } = await supabase.from('users').upsert(userRows.slice(i, i + 50), { onConflict: 'email', ignoreDuplicates: true });
    if (error) throw new Error(`users insert failed at ${i}: ${error.message}`);
  }
  if (expertRows.length) {
    const { error } = await supabase.from('experts').insert(expertRows);
    if (error) throw new Error(`experts insert failed: ${error.message}`);
  }
  console.log(`\nAPPLIED: ${userRows.length} users, ${expertRows.length} experts inserted. Existing rows untouched.`);
}

run().catch((err) => { console.error('Migration failed:', err.message); process.exit(1); });
