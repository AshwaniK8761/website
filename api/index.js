// Vercel Serverless Function Entry Point
// ---------------------------------------------------------------------------
// vercel.json rewrites EVERY /api/... request to this one function, and the Express app from
// server.js handles the route (Express still sees the original URL, e.g. /api/experts/list).
// This keeps production on exactly the same code as `npm run server`.
//
// Start-up guard: server.js (via server/supabaseClient.js and server/session.js) throws while it
// is being imported when a required environment variable is missing (SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY). A static import made Vercel answer every request with a bare
// "500 FUNCTION_INVOCATION_FAILED" and the cause only showed up in the function logs. The app is
// now imported once, lazily: if that import fails, every /api request gets a JSON 503 the
// frontend can show, and the log names the missing setting on each request.
// ---------------------------------------------------------------------------

let startupError = null;
const appPromise = import('../server.js')
  .then((mod) => mod.default)
  .catch((err) => {
    startupError = err;
    console.error('[startup] API failed to start:', err && err.message ? err.message : err);
    return null;
  });

// Names (never values) of the settings the API cannot start without. Shown ONLY on /api/health so
// the owner can see at a glance which Vercel environment variable is missing (QA ALL-001).
function missingSettings() {
  const missing = [];
  if (!process.env.SUPABASE_URL && !process.env.VITE_SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  return missing;
}

export default async function handler(req, res) {
  const app = await appPromise;
  if (app) return app(req, res);

  const missing = missingSettings();
  console.error('[startup] request refused, API not started:', startupError && startupError.message, missing.length ? `(missing: ${missing.join(', ')})` : '');
  const isHealth = String(req.url || '').split('?')[0].replace(/\/$/, '') === '/api/health';
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Retry-After', '60');
  res.end(JSON.stringify({
    success: false,
    error: 'The service is temporarily unavailable. Please try again in a few minutes.',
    code: 'SERVER_NOT_CONFIGURED',
    ...(isHealth ? { missing_settings: missing, hint: missing.length ? 'Add these in Vercel → Settings → Environment Variables (Production), then redeploy.' : 'See the function logs for the start-up error.' } : {})
  }));
}
