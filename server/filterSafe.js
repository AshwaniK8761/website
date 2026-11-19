// server/filterSafe.js: validate values before they are written into PostgREST filter strings.
// ---------------------------------------------------------------------------------------------
// supabase-js passes `.or('a.eq.X,b.ilike.Y')` to PostgREST as raw filter syntax. A request value
// containing , ( ) : or wildcards (% *) can add conditions (e.g. id "x,id.neq.0" turns
// "delete this expert" into "delete every row") or widen ilike matches (email "%" = everyone).
// Every server-side value that goes into .or()/.ilike() must pass one of these checks first.
// ---------------------------------------------------------------------------------------------

// ids in this app: "usr-1788974684441", "exp-…", "tx-…", UUIDs
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
// deliberately strict: no % * , ( ) : " or spaces; "_" is allowed (common in emails)
const SAFE_EMAIL = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/;

/** Returns the trimmed id, or null when it is empty or not a plain id. */
export function safeId(value) {
  const s = String(value ?? '').trim();
  return s && SAFE_ID.test(s) ? s : null;
}

/** Returns the lower-cased email, or null when it is empty or not a plain address. */
export function safeEmail(value) {
  const s = String(value ?? '').trim().toLowerCase();
  return s && s.length <= 254 && SAFE_EMAIL.test(s) ? s : null;
}

/** True when the value is absent, or present AND safe. Use to reject bad input with a 400. */
export function absentOrSafeId(value) {
  return value === undefined || value === null || String(value).trim() === '' || safeId(value) !== null;
}
export function absentOrSafeEmail(value) {
  return value === undefined || value === null || String(value).trim() === '' || safeEmail(value) !== null;
}

/**
 * An id-like key: a plain id OR a valid email. Some tables store the user's email as the id
 * (notifications.user_id, wallet_transactions.user_id, one project_reviews.client_id), so
 * id parameters must accept both. Both forms contain no filter syntax and no wildcards.
 */
export function safeKey(value) {
  return safeId(value) || safeEmail(value);
}
export function absentOrSafeKey(value) {
  return value === undefined || value === null || String(value).trim() === '' || safeKey(value) !== null;
}
