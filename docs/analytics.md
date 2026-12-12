# Acquisition and recommendation analytics

The storefront asks for analytics consent before creating a random visitor ID or sending an event. The footer's Analytics preferences button lets visitors revoke consent and delete their pseudonymous browsing events. The collector accepts only event type, tour UUID, visitor UUID, a restricted campaign code, and source; it does not send contact information or query text. Events are timestamped on the server. A scheduled purge removes events older than 90 days.

Purchase and refund outcomes are recorded by database triggers when a booking becomes confirmed or a refund succeeds. These financial counts are independent of browsing consent and use the booking UUID as a transaction pseudonym. They contain no customer contact fields.

## Google Analytics 4 tag

The same consent also loads Google Analytics 4 when the build has a Measurement ID. Set the repository or environment variable `SIAM_GA4_MEASUREMENT_ID` (the web stream's `G-...` ID); the staging and production deploys pass it to the build as `PUBLIC_GA4_MEASUREMENT_ID`. Without it, no Google script loads and the consent prompt does not mention Google. The same build step (`scripts/csp-hashes.mjs`) records `ga4Enabled` in `workers/csp-hashes.mjs`, and only then does the Content-Security-Policy allow `www.googletagmanager.com` scripts and the Google Analytics collection origins.

`src/lib/ga4.mjs` loads `gtag.js` only after "Allow". Advertising storage, ad personalisation and Google signals stay off. The page URL and referrer sent to Google keep only the path and `utm_*` parameters, so sign-in codes, tokens and booking query strings never leave the site. `tour_click`, `messenger_click`, `search` and `availability` are mirrored as GA4 events with the tour UUID, slot and result count; impressions stay first-party. Withdrawing consent disables the tag, sets analytics storage to denied and deletes the `_ga` cookies.

The Admin trends panel requires an MFA verified staff session. It shows first-party 30-day counts and the time of report refresh. GA4 and Search Console remain visibly unconfigured until the following Worker secrets and variables are present:

- `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`: service account credentials. The Worker exchanges a signed JWT for a short lived OAuth access token at each report refresh. Keep the private key in a Worker secret.
- `GA4_PROPERTY_ID`: numeric GA4 property ID. Grant the service account read access to this property and enable the Google Analytics Data API.
- `SEARCH_CONSOLE_SITE_URL`: exact verified Search Console property identifier, such as `sc-domain:example.com`. Grant the same service account access and enable the Search Console API.

The Worker uses the `analytics.readonly` and `webmasters.readonly` scopes. The report labels upstream errors and never caches a stale response as current data. First-party counts cap at 10,000 events per 30-day report; the panel signals when that cap is reached.
