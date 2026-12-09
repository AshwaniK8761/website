/**
 * apiAuth.ts: attach the signed-in user's credential to calls to OUR API (/api/...).
 *
 * The server (server/session.js) identifies callers ONLY from `Authorization: Bearer <token>`:
 *  - our own session token, returned as `sessionToken` by /api/auth/login and /api/auth/register;
 *  - otherwise the Supabase Auth access token (users who signed in through supabase.auth).
 *
 * installApiAuth() wraps window.fetch once:
 *  - same-origin requests whose path starts with /api/ get the Bearer header (unless the caller
 *    already set an Authorization header);
 *  - responses from /api/auth/login and /api/auth/register are read (on a clone) to store the
 *    new sessionToken. Third-party requests (Supabase, Razorpay, …) are never touched.
 */
import { getSupabase, hasStoredSupabaseSession } from '../supabaseClient';
import { notifyServiceDown, notifyServiceUp } from './serviceStatus';

const STORAGE_KEY = 'mentora_session_token';

export function getSessionToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string | null | undefined): void {
  try {
    if (token) localStorage.setItem(STORAGE_KEY, token);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage blocked (private mode): the Supabase token fallback still works */
  }
}

/**
 * Who this browser's app session belongs to, read from the token's payload WITHOUT verifying it.
 * Only for deciding what is worth sending; the server verifies every request itself.
 */
export function sessionIdentity(): { email: string; sub: string; role: string } | null {
  const token = getSessionToken();
  const body = token?.split('.')[1];
  if (!body) return null;
  try {
    const json = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/')));
    const email = String(json?.email || '').toLowerCase().trim();
    return email ? { email, sub: String(json?.sub || '').toLowerCase(), role: String(json?.role || 'client') } : null;
  } catch {
    return null;
  }
}

/** Call on sign-out so the next person on this browser is not treated as the previous one. */
export function clearSessionToken(): void {
  setSessionToken(null);
}

function apiPathOf(input: RequestInfo | URL): string | null {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return url.pathname.startsWith('/api/') ? url.pathname : null;
  } catch {
    return null;
  }
}

let installed = false;

export function installApiAuth(): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  installed = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = apiPathOf(input);
    if (!path) return originalFetch(input, init);

    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) {
      let token = getSessionToken();
      if (!token && hasStoredSupabaseSession()) {
        try {
          const { data } = await (await getSupabase()).auth.getSession();
          token = data.session?.access_token || null;
        } catch {
          token = null;
        }
      }
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }

    let response: Response;
    try {
      response = await originalFetch(input, { ...init, headers });
    } catch (err) {
      notifyServiceDown('network');
      throw err;
    }
    // QA ALL-002: one place decides "service down / back up" for the site-wide banner.
    // A switched-off feature (X-Feature-Unavailable, e.g. payments not configured) is not an outage.
    if (response.status >= 500 && response.headers.get('X-Feature-Unavailable') !== '1') notifyServiceDown('api');
    else if (response.ok) notifyServiceUp();

    if (response.ok && (path === '/api/auth/login' || path === '/api/auth/register' || path === '/api/auth' || path === '/api/auth/me' || path === '/api/auth/change-password')) {
      // Store the token BEFORE the caller sees the response: the portals fire wallet/bookings
      // requests right after sign-in, and with a fire-and-forget capture those first calls
      // went out without a token and answered 401.
      try {
        const body: any = await response.clone().json();
        if (body?.sessionToken) setSessionToken(body.sessionToken);
      } catch {
        /* not JSON: nothing to capture */
      }
    }
    return response;
  };
}
