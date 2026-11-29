# Checkout and inventory (#6)

## Configuration

Apply migrations `20261128093706_bookings.sql` and `20261129000001_checkout_rate_limit.sql`. Configure the staging Worker with `SIAM_SUPABASE_URL`, `SIAM_SUPABASE_PUBLISHABLE_KEY`, `SIAM_SUPABASE_SECRET_KEY`, `SIAM_PUBLIC_ORIGIN` (the canonical HTTPS storefront origin), `STRIPE_SECRET_KEY` (prefer a restricted sandbox key granting Checkout Session create/read/expire and PaymentIntent read), and `STRIPE_WEBHOOK_SECRET`. Never place service or Stripe keys in Astro/browser configuration.

Register the publicly accessible `/api/stripe/webhook` as a Stripe **snapshot** event endpoint in the same sandbox, with `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed`. API requests pin `2026-11-18.endive`. Checkout dynamically filters methods to card and PromptPay; enable eligible methods in the sandbox Dashboard. Adaptive pricing is disabled to preserve THB totals. Recovery links are disabled by omission.

Deploy the Worker with its minute cron. The hold deadline starts in PostgreSQL when inventory is reserved. The scheduler expires an open Stripe Session at that deadline and retrieves it before releasing seats. Stripe's minimum Session expiration is measured from Session creation, so the earlier database deadline is deliberately not sent as `expires_at`. Reconciliation delays or Stripe outages retain inventory and raise durable staff alerts. No browser return path fulfills bookings.

A durable customer request key identifies the entire selection including locale. A reused key with a different selection fails. The server freezes its Checkout request before its first Stripe call and uses the booking ID as Stripe's idempotency key, including after an ambiguous timeout. Creation attempts older than 23 hours stop automatically and alert staff, rather than risk a second Session after Stripe's idempotency retention window. A zero-total selection is rejected before reserving inventory; paid launch bookings require a positive total.

Checkout and owned booking reads require a nonanonymous Supabase account with a confirmed email. Checkout JSON is limited to 4 KiB while streaming; malformed bodies return 400 and oversized bodies return 413. Each verified customer may attempt checkout 20 times per 60-second window, enforced atomically in PostgreSQL across Worker instances before reserving seats or calling Stripe. Further attempts return 429 with `Retry-After: 60`; retries preserve their request key and can resume after the window. Inactive rate counters are pruned after a day.

## Interfaces for subsequent tickets

`docs/booking-api.openapi.yaml` describes the browser APIs. `bookings` stores customer ownership, amounts, Stripe Session and PaymentIntent IDs (both unique), immutable tour/publication revision, localized pickup/cancellation terms, date, prices, passenger counts and channel. Customer JWTs can only read their own rows; MFA-verified staff can read all rows and unresolved `booking_alerts`.

`booking_outbox` contains exactly one `booking.confirmed` row per booking, atomically committed with confirmation; #7 can claim/deliver these records and set `delivered_at`. This ticket does not send email. #8 can expose further staff workflows. #9 must implement cancellation/refund transitions independently from settlement and preserve the shared departure-before-booking lock order. Extend webhook dispatch for refund events rather than treating Checkout events as refund accounting.

`settle_booking` is service-only. The Worker retrieves the current Stripe Session and, for complete sessions, its PaymentIntent. It verifies mode, booking references, total, currency, payment status, received amount and intent status. Completed unpaid sessions retain inventory while processing; verified terminal failures release once. A paid late attempt reacquires capacity atomically or enters `review` with a staff alert. Distinct Stripe event IDs and reordered deliveries cannot duplicate inventory or confirmation outbox records.

Webhook receipts are acknowledged only after durable storage. Failed processing remains pending, and the minute scheduler retries receipts and held bookings in least-recently-attempted order to avoid starvation. Alerts are retained independently of analytics. Confirmed bookings resolve their outstanding reconciliation alert.

## Local verification and remaining hosted evidence

Run `npm test`, `npm run check`, `npm run build`, and `node scripts/verify-booking-race.mjs`. The race script creates and drops an isolated database in the existing local Supabase PostgreSQL container (`SIAM_TEST_POSTGRES_CONTAINER` overrides its default). It exercises independent database connections racing for the last seat, expiry versus payment, and concurrent duplicate fulfillment.

Automated tests cover durable retries, different-payload keys, server totals and snapshots, insufficient capacity, expiry, late payment after resale, outbox uniqueness, access restrictions, raw-body signatures and replay age, wrong mode/amount/currency/references, ambiguous Stripe create/expire calls, and verified delayed-payment failure. Worker tests fake only the external Stripe/HTTP boundary; inventory tests execute the actual migrations.

Hosted sandbox end-to-end evidence remains required: configure keys and the webhook endpoint, deploy migration/Worker, authenticate a real customer, pay with a sandbox card and eligible PromptPay, verify the UI/outbox/seat counts and webhook redelivery, then repeat failure/expiry scenarios. No remote configuration, payment, migration or deployment was performed by this local implementation task. SMTP delivery belongs to #7 and needs an email provider/domain.

Sources: [Checkout Session creation](https://docs.stripe.com/api/checkout/sessions/create), [fulfillment](https://docs.stripe.com/checkout/fulfillment), [webhook signatures and delivery](https://docs.stripe.com/webhooks), [idempotent requests](https://docs.stripe.com/api/idempotent_requests).

The staging workflow includes configured payment secrets in the server-only Worker secrets file; they are optional for static builds. It derives SIAM_PUBLIC_ORIGIN from SIAM_SITE_URL. The Worker also accepts the older SIAM_STRIPE_* and SIAM_SUPABASE_SERVICE_ROLE_KEY names for local fixtures.
