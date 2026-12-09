// scripts/setAdminPassword.js
// -----------------------------------------------------------------------------
// Sets a new password for one account in BOTH places the sign-in screen checks:
//   1. Supabase Auth (tried first by the sign-in screen)
//   2. the app's own users.password_hash (bcrypt) — used when Supabase Auth fails
// If only one of them is changed, the old password keeps working through the other.
//
// Run it yourself in a terminal (the password is typed hidden and never printed):
//   node scripts/setAdminPassword.js
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (server-only key).
// -----------------------------------------------------------------------------
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const URL_ = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
        else rl.output.write(s.includes('\n') || s.includes('\r') ? s : '*');
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function findAuthUser(email) {
  for (let page = 1; page <= 20; page++) {
    const r = await fetch(`${URL_}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: H });
    if (!r.ok) throw new Error(`Supabase Auth list failed (HTTP ${r.status})`);
    const { users = [] } = await r.json();
    const hit = users.find((u) => String(u.email || '').toLowerCase() === email);
    if (hit) return hit;
    if (users.length < 200) return null;
  }
  return null;
}

const email = String(await ask('Admin e-mail: ')).trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error('Not a valid e-mail.'); process.exit(1); }
const pw1 = await ask('New password (min 12 characters): ', true);
const pw2 = await ask('Repeat new password: ', true);
if (pw1 !== pw2) { console.error('The two passwords do not match. Nothing was changed.'); process.exit(1); }
if (pw1.length < 12) { console.error('Use at least 12 characters. Nothing was changed.'); process.exit(1); }

let changed = 0;

// 1. Supabase Auth
const authUser = await findAuthUser(email);
if (authUser) {
  const r = await fetch(`${URL_}/auth/v1/admin/users/${authUser.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ password: pw1 }) });
  if (!r.ok) { console.error(`Supabase Auth update failed (HTTP ${r.status}): ${(await r.text()).slice(0, 200)}`); process.exit(1); }
  console.log('✔ Supabase Auth password updated');
  changed++;
} else {
  console.log('• No Supabase Auth user for this e-mail (skipped)');
}

// 2. App password (users.password_hash)
const hash = await bcrypt.hash(pw1, 12);
const r2 = await fetch(`${URL_}/rest/v1/users?email=eq.${encodeURIComponent(email)}`, {
  method: 'PATCH', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify({ password_hash: hash, updated_at: new Date().toISOString() })
});
if (!r2.ok) { console.error(`users table update failed (HTTP ${r2.status}): ${(await r2.text()).slice(0, 200)}`); process.exit(1); }
const rows = await r2.json();
if (rows.length) {
  console.log('✔ App password (users table) updated');
  changed++;
} else {
  // QA SEC-02: public sign-up can no longer create admin accounts, so this script is the way to
  // create the FIRST admin account. It must also be listed in ADMIN_EMAILS on the server.
  const create = String(await ask('No account exists for this e-mail. Create it as an admin account now? (yes/no): ')).trim().toLowerCase();
  if (create === 'yes') {
    const name = String(await ask('Full name for this admin account: ')).trim().slice(0, 80) || 'Admin';
    const r3 = await fetch(`${URL_}/rest/v1/users`, {
      method: 'POST', headers: { ...H, Prefer: 'return=representation' },
      body: JSON.stringify({ email, password_hash: hash, full_name: name, role: 'admin', is_verified: true })
    });
    if (!r3.ok) { console.error(`Could not create the account (HTTP ${r3.status}): ${(await r3.text()).slice(0, 200)}`); process.exit(1); }
    console.log('✔ Admin account created (users table). Make sure this e-mail is in ADMIN_EMAILS on Vercel.');
    changed++;
  } else {
    console.log('• No users-table row for this e-mail (skipped)');
  }
}

// 3. Local dev copy (db.json), if present
try {
  const dbPath = path.resolve(__dirname, '..', 'db.json');
  if (fs.existsSync(dbPath)) {
    const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const u = (db.users || []).find((x) => String(x.email || '').toLowerCase() === email);
    if (u) { u.password_hash = hash; delete u.password; fs.writeFileSync(dbPath, JSON.stringify(db, null, 2)); console.log('✔ Local db.json copy updated'); }
  }
} catch { /* optional */ }

console.log(changed ? `Done. Sign out everywhere and sign in again with the new password.` : 'No account found for that e-mail. Nothing was changed.');
