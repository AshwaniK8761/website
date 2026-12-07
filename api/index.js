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

export default async function handler(req, res) {
  const app = await appPromise;
  if (app) return app(req, res);

  console.error('[startup] request refused, API not started:', startupError && startupError.message);
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Retry-After', '60');
  res.end(JSON.stringify({
    success: false,
    error: 'The service is temporarily unavailable. Please try again in a few minutes.',
    code: 'SERVER_NOT_CONFIGURED'
  }));
}
