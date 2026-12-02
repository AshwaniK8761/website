# Consent-gated direct Google Analytics 4 setup

The public website uses the official GA4 `gtag.js` directly. It does not use a Google Tag Manager container. The GA4 Measurement ID is supplied by the Vite environment variable `VITE_GA4_MEASUREMENT_ID` and must match the Mentaura web data stream (`G-4JML54M39F`). No Google tag is requested until a visitor explicitly accepts analytics and the current URL is an approved public route.

## Deployment configuration

1. In Vercel project settings, set `VITE_GA4_MEASUREMENT_ID` to `G-4JML54M39F` for the production deployment environment, then redeploy. This ID is public, not a credential.
2. In GA4 Admin → Data streams, verify that `G-4JML54M39F` is the web stream for the intended Mentaura property.
3. No GTM container, GTM trigger, or GTM event tag is required. Do not install a second Google tag elsewhere in the site or Vercel configuration.
4. Disable advertising personalization / Google Signals in GA4. Keep automatic page-view events disabled for the Google tag configuration and disable enhanced-measurement page-change events; this app sends one explicit `page_view` per allowlisted SPA route.

## Privacy and validation

- Before consent, verify there is no request for `gtag/js`, `g/collect`, or `collect` in DevTools Network.
- Accept analytics on an approved public route. Confirm the request is for `gtag/js?id=G-4JML54M39F` and GA4 receives one `page_view` for each public SPA route.
- Reject or withdraw consent using Cookie Preferences. Confirm `analytics_storage` is denied, first-party GA cookies are cleared, and no further page-view events are emitted.
- Only `/`, `/about`, and `/blogs` are eligible. Client, Expert, Admin, login/reset routes, query strings, and hash routes are excluded. Page view data includes only the allowlisted pathname, fixed page title, origin-only referrer, and no user identifiers or form values.
- Use Tag Assistant and GA4 Reports → Realtime after consenting to verify the intended property. Do not bypass consent to satisfy automated tag detection; the automatic setup checker may not see a tag intentionally delayed until opt-in.
