# Consent-gated analytics setup

The site has no built-in GA4 Measurement ID and the Google accounts are not accessible from this repository session. Therefore the application does not inject Google Tag Manager until all of these conditions are met: a visitor accepts analytics, `VITE_GA4_MEASUREMENT_ID` contains a syntactically valid `G-...` ID, and the GTM container configured in the app is the verified Mentaura container `GTM-T6S6LTQK`.

## Required Google configuration

1. In Google Analytics, open the intended Mentaura GA4 property and its Web data stream. Confirm the stream's Measurement ID starts with `G-`; do not use a Measurement ID from another property.
2. In Google Tag Manager, open container `GTM-T6S6LTQK`. Confirm it belongs to Mentaura and is linked to that exact GA4 stream. The repository cannot inspect Google account configuration, so this check is an owner action.
3. Create one GA4 Google tag / Configuration tag with the confirmed Measurement ID. Disable its automatic page view on configuration (`send_page_view: false`). Do not install any second GTM container or direct gtag snippet.
4. Create a Custom Event trigger with event name `mentaura_public_page_view` and connect it to one GA4 Event tag for `page_view`. Use data layer variable `page_path` as `page_location` (the site pushes only pathname, never query or hash); use `page_title` for title.
5. Require `analytics_storage` consent for all analytics tags. Do not configure advertising tags or Google Signals. Disable GA4 enhanced measurement options that collect page changes, form interactions, or outbound clicks automatically; SPA views are emitted only by this app's explicit public-route event.
6. In Vercel project settings, add `VITE_GA4_MEASUREMENT_ID` with the verified `G-...` ID to the intended deployment environments, then redeploy. This ID is public and is not a credential. Until configured, GTM remains unloaded even after consent.
7. Publish the verified GTM container version. Review its tags/triggers before publication; consent controls cannot constrain custom scripts or tags that an administrator configures without consent checks.

## Validation

- Before interacting with the banner, verify Network has no `gtm.js`, `g/collect`, or `collect` requests.
- Reject Analytics; reload. Confirm no analytics requests or analytics cookies.
- Accept Analytics; in Tag Assistant verify only `GTM-T6S6LTQK` loads. Check one `mentaura_public_page_view` and one GA4 `page_view` per public route; navigate `/about` and `/blogs` and watch for duplicates.
- Verify only `/`, `/about`, and `/blogs` are eligible. Client, Expert, Admin, login/reset routes, query strings, and hash routes are excluded.
- Withdraw consent using Cookie Preferences. Confirm consent is set denied, first-party GA cookies are cleared, and no further page_view events are pushed. GA Realtime should show the test browser after accepted public navigation (allow time for processing and disable ad blockers for the test).
- Test with Google Tag Assistant connected to the production or approved preview URL and GA4 Reports → Realtime for the matching property. Do not count Tag Assistant preview-only events as production verification.
