# Acquisition and recommendation analytics

The storefront asks for analytics consent before creating a random visitor ID or sending an event. The footer's Analytics preferences button lets visitors revoke consent and delete their pseudonymous browsing events. The collector accepts only event type, tour UUID, visitor UUID, a restricted campaign code, and source; it does not send contact information or query text. Events are timestamped on the server. A scheduled purge removes events older than 90 days.

Purchase and refund outcomes are recorded by database triggers when a booking becomes confirmed or a refund succeeds. These financial counts are independent of browsing consent and use the booking UUID as a transaction pseudonym. They contain no customer contact fields.

The Admin trends panel requires an MFA verified staff session. It shows first-party 30-day counts and the time of report refresh. GA4 and Search Console remain visibly unconfigured until the following Worker secrets and variables are present:

- `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`: service account credentials. The Worker exchanges a signed JWT for a short lived OAuth access token at each report refresh. Keep the private key in a Worker secret.
- `GA4_PROPERTY_ID`: numeric GA4 property ID. Grant the service account read access to this property and enable the Google Analytics Data API.
- `SEARCH_CONSOLE_SITE_URL`: exact verified Search Console property identifier, such as `sc-domain:example.com`. Grant the same service account access and enable the Search Console API.

The Worker uses the `analytics.readonly` and `webmasters.readonly` scopes. The report labels upstream errors and never caches a stale response as current data. First-party counts cap at 10,000 events per 30-day report; the panel signals when that cap is reached.
