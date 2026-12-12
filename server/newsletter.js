// QA FOOT-001: footer newsletter sign-up (table public.newsletter_subscribers, migration 11).
// Double opt-in: an address is stored as 'pending' and becomes 'confirmed' only through the link in
// the confirmation e-mail. Without SMTP no e-mail can be sent, so addresses stay 'pending' (never
// treated as subscribed) until the owner configures SMTP; the visitor is told exactly that.
// Answers never reveal whether an address was already on the list.
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { supabase } from './supabaseClient.js';
import { isValidEmail } from './authHandler.js';

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('hex');
const tableMissing = (e) => e && (e.code === 'PGRST205' || e.code === '42P01');
const RESEND_AFTER_MS = 10 * 60 * 1000;

export const smtpConfigured = () => Boolean(process.env.SMTP_USER && process.env.SMTP_PASSWORD);

let transporter = null;
function mailer() {
  if (!smtpConfigured()) return null;
  if (!transporter) {
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
    });
  }
  return transporter;
}
const siteUrl = () => String(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function sendConfirmEmail(email, confirmToken, unsubToken) {
  const t = mailer();
  if (!t) return false;
  const confirmUrl = `${siteUrl()}/api/newsletter/confirm?token=${confirmToken}`;
  const unsubUrl = `${siteUrl()}/api/newsletter/unsubscribe?token=${unsubToken}`;
  await t.sendMail({
    from: process.env.EMAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'Confirm your Mentaura updates subscription',
    text: `Please confirm that you want Mentaura updates at this address:\n${confirmUrl}\n\nIf you did not ask for this, ignore this e-mail; you will not be subscribed.\nUnsubscribe at any time: ${unsubUrl}\n`,
    html: `<p>Please confirm that you want Mentaura updates at this address.</p><p><a href="${escapeHtml(confirmUrl)}">Confirm my subscription</a></p><p>If you did not ask for this, ignore this e-mail; you will not be subscribed.</p><p style="font-size:12px;color:#64748b">Unsubscribe at any time: <a href="${escapeHtml(unsubUrl)}">unsubscribe</a></p>`
  });
  return true;
}

function page(res, status, title, message) {
  res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} | Mentaura</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:15vh auto;padding:0 20px;color:#0f172a"><h1 style="font-size:22px">${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><p><a href="/">Back to Mentaura</a></p></body></html>`);
}

export function registerNewsletterRoutes(app, { rateLimit, requireCaller }) {
  app.post('/api/newsletter/subscribe', rateLimit('newsletter', 5, 10 * 60_000), async (req, res) => {
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || email.length > 254 || !isValidEmail(email)) {
      return res.status(400).json({ success: false, code: 'invalid_email', error: 'Please enter a valid email address.' });
    }
    if (body.consent !== true) {
      return res.status(400).json({ success: false, code: 'consent_required', error: 'Please agree to receive Mentaura updates by e-mail.' });
    }
    const generic = smtpConfigured()
      ? 'Thanks! If this address is not yet subscribed, we have sent it a link. Please click it to confirm.'
      : 'Thanks! Your address is saved. We will e-mail you a link to confirm before sending any updates.';
    // honeypot: real visitors never fill the hidden field; bots get the same answer, nothing stored
    if (String(body.website || '').trim()) return res.json({ success: true, message: generic });
    try {
      const cur = await supabase.from('newsletter_subscribers').select('id, status, confirm_sent_at').eq('email', email).maybeSingle();
      if (cur.error) {
        if (tableMissing(cur.error)) {
          console.error('[newsletter] table missing: run supabase/migrations/20261208_11_newsletter_subscribers.sql');
          return res.status(503).json({ success: false, code: 'unavailable', error: 'Subscribing is not available right now. Please try again later.' });
        }
        throw cur.error;
      }
      if (cur.data?.status === 'confirmed') return res.json({ success: true, message: generic });
      const recentlySent = cur.data?.confirm_sent_at && Date.now() - Date.parse(cur.data.confirm_sent_at) < RESEND_AFTER_MS;
      if (cur.data && cur.data.status === 'pending' && recentlySent) return res.json({ success: true, message: generic });

      const confirmToken = newToken();
      const unsubToken = newToken();
      const now = new Date().toISOString();
      const row = { status: 'pending', consent_at: now, confirm_token_hash: sha256(confirmToken), unsubscribe_token_hash: sha256(unsubToken), confirm_sent_at: null, updated_at: now, unsubscribed_at: null };
      const w = cur.data
        ? await supabase.from('newsletter_subscribers').update(row).eq('id', cur.data.id)
        : await supabase.from('newsletter_subscribers').insert({ ...row, email, source: 'footer' });
      if (w.error && w.error.code !== '23505') throw w.error; // 23505: same address sent twice at once
      if (smtpConfigured()) {
        try {
          if (await sendConfirmEmail(email, confirmToken, unsubToken)) {
            await supabase.from('newsletter_subscribers').update({ confirm_sent_at: new Date().toISOString() }).eq('email', email);
          }
        } catch (err) {
          console.error('[newsletter] confirmation e-mail failed:', err.message);
          return res.status(502).json({ success: false, code: 'email_failed', error: 'Your address is saved, but the confirmation e-mail could not be sent. Please try again in a few minutes.' });
        }
      }
      res.json({ success: true, message: generic });
    } catch (err) {
      console.error('[newsletter] subscribe failed:', err.message);
      res.status(500).json({ success: false, code: 'server_error', error: 'Could not save your subscription. Please try again.' });
    }
  });

  const byToken = (column) => async (req, res) => {
    const token = String(req.query.token || '');
    const isConfirm = column === 'confirm_token_hash';
    if (!/^[a-f0-9]{64}$/.test(token)) return page(res, 400, 'Link not valid', 'This link is incomplete or has expired.');
    try {
      const { data, error } = await supabase.from('newsletter_subscribers').select('id, status').eq(column, sha256(token)).maybeSingle();
      if (error) { if (tableMissing(error)) return page(res, 503, 'Not available', 'Please try again later.'); throw error; }
      if (!data) return page(res, 404, 'Link not valid', 'This link is incomplete or has expired.');
      const now = new Date().toISOString();
      if (isConfirm) {
        if (data.status === 'unsubscribed') return page(res, 410, 'Link expired', 'This address was unsubscribed. Subscribe again from the website footer if you want updates.');
        await supabase.from('newsletter_subscribers').update({ status: 'confirmed', confirmed_at: now, confirm_token_hash: null, updated_at: now }).eq('id', data.id);
        return page(res, 200, 'Subscription confirmed', 'Thank you. You will receive Mentaura updates at this address. Every e-mail has an unsubscribe link.');
      }
      await supabase.from('newsletter_subscribers').update({ status: 'unsubscribed', unsubscribed_at: now, confirm_token_hash: null, updated_at: now }).eq('id', data.id);
      return page(res, 200, 'Unsubscribed', 'You will not receive any more Mentaura updates at this address.');
    } catch (err) {
      console.error('[newsletter] token link failed:', err.message);
      return page(res, 500, 'Something went wrong', 'Please try the link again in a few minutes.');
    }
  };
  app.get('/api/newsletter/confirm', rateLimit('newsletter-link', 30, 60_000), byToken('confirm_token_hash'));
  app.get('/api/newsletter/unsubscribe', rateLimit('newsletter-link', 30, 60_000), byToken('unsubscribe_token_hash'));

  // Admin: who signed up (e-mail and dates only), newest first, with counts per status.
  app.get('/api/admin/newsletter-subscribers', async (req, res) => {
    try {
      const caller = await requireCaller(req, res);
      if (!caller) return;
      if (caller.role !== 'admin') return res.status(403).json({ success: false, code: 'forbidden', error: 'Admin only' });
      const status = String(req.query.status || '');
      let q = supabase.from('newsletter_subscribers').select('email, status, source, consent_at, confirm_sent_at, confirmed_at, unsubscribed_at, created_at').order('created_at', { ascending: false }).limit(500);
      if (status) {
        if (!['pending', 'confirmed', 'unsubscribed'].includes(status)) return res.status(400).json({ success: false, error: 'status must be pending, confirmed or unsubscribed' });
        q = q.eq('status', status);
      }
      const { data, error } = await q;
      if (error) { if (tableMissing(error)) return res.status(503).json({ success: false, code: 'migration_missing', error: 'Needs database migration 20261208_11_newsletter_subscribers.' }); throw error; }
      const counts = {};
      for (const s of ['pending', 'confirmed', 'unsubscribed']) {
        const c = await supabase.from('newsletter_subscribers').select('id', { count: 'exact', head: true }).eq('status', s);
        counts[s] = c.count || 0;
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ success: true, counts, subscribers: data || [], smtpConfigured: smtpConfigured() });
    } catch (err) {
      console.error('[newsletter] admin list failed:', err.message);
      res.status(500).json({ success: false, error: 'Could not load subscribers.' });
    }
  });
}
