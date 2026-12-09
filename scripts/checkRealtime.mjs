/**
 * B1-4: one-command check that live updates between portals work on YOUR Supabase project.
 *
 * It opens two separate connections (like a client browser and an expert browser), joins the
 * same channel the portals use ("bookings-realtime-channel"), sends one harmless test hint from
 * the second connection, and confirms the first one receives it. Nothing is written to the
 * database. The hint uses a made-up booking id, so portals that happen to be open ignore it.
 *
 * Usage (PowerShell):
 *   $env:VITE_SUPABASE_URL="https://<project>.supabase.co"; $env:VITE_SUPABASE_ANON_KEY="<anon key>"; node scripts/checkRealtime.mjs
 * It also reads those two values from .env / .env.local if present.
 *
 * Exit code 0 = realtime works; 1 = it does not (the message says why).
 */
import fs from 'fs';
import { createClient } from '@supabase/supabase-js';

function readEnvFile(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* file not there */ }
}
readEnvFile('.env.local');
readEnvFile('.env');

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
if (!url || !key || /your-anon/.test(key)) {
  console.error('FAIL: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (the public anon key) first.');
  process.exit(1);
}

const TOPIC = 'bookings-realtime-channel';
const testId = `rt-check-${Date.now()}`;
const TIMEOUT_MS = Number(process.env.RT_CHECK_TIMEOUT_MS || 15000);

const listener = createClient(url, key, { auth: { persistSession: false } });
const sender = createClient(url, key, { auth: { persistSession: false } });

function joined(channel) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out joining the channel')), TIMEOUT_MS);
    channel.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') { clearTimeout(t); resolve(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        clearTimeout(t); reject(new Error(`channel ${status}${err ? `: ${err.message || err}` : ''}`));
      }
    });
  });
}

let exitCode = 1;
try {
  let resolveGot;
  const got = new Promise((r) => { resolveGot = r; });
  const inbox = listener.channel(TOPIC).on('broadcast', { event: 'booking_updated' }, (e) => {
    if (e?.payload?.id === testId) resolveGot(e.payload);
  });
  await joined(inbox);
  console.log('OK   listener joined', TOPIC);

  const outbox = sender.channel(TOPIC);
  await joined(outbox);
  console.log('OK   sender joined', TOPIC);

  const sent = await outbox.send({ type: 'broadcast', event: 'booking_updated', payload: { id: testId } });
  if (sent !== 'ok') throw new Error(`send returned "${sent}"`);

  const result = await Promise.race([got, new Promise((r) => setTimeout(() => r(null), TIMEOUT_MS))]);
  if (!result) throw new Error('the listener did not receive the test message');
  console.log('PASS realtime works: a change in one portal reaches the other without a page reload.');
  exitCode = 0;
} catch (err) {
  console.error(`FAIL realtime is not working: ${err.message}`);
  console.error('     Check in Supabase: Project Settings > Realtime is enabled, and "Allow public access"');
  console.error('     (or a broadcast policy) lets the anon key use broadcast channels. The site still');
  console.error('     refreshes bookings every 30 s while live updates are down.');
} finally {
  await listener.removeAllChannels().catch(() => {});
  await sender.removeAllChannels().catch(() => {});
  process.exit(exitCode);
}
