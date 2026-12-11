# Production release

`Tour production` is a manual workflow on `main` only. It builds and verifies the V5 storefront, migrates a dedicated production Supabase database, exports only published tours, deploys the separate `siam-production` Worker, and runs a live smoke test. If the smoke test fails after deployment, it rolls back to the previous Worker version.

Create a GitHub `production` environment with its own `SIAM_PRODUCTION_URL`, Supabase URL and publishable key, Cloudflare account ID, and `SIAM_RELEASE_REF=main`. Add separate production secrets for Supabase database and service access, release dispatch, Cloudflare deployment, a **live** Stripe key and webhook signing secret, and an email provider. The workflow rejects the known staging Supabase project, the staging Worker URL, non-live Stripe keys, and missing email settings. Do not copy staging secrets into production.

Before first deployment, attach the chosen production HTTPS domain to the production Worker, configure Supabase Auth redirect URLs and customer OTP SMTP, and register the production Stripe webhook at `/api/stripe/webhook`. Confirm independent backups and perform a restore drill on an isolated database. A GitHub Actions artifact is not a suitable backup for customer and payment data. After the workflow passes, run one authorized live card transaction, verify the booking, webhook, confirmation email, fee and payout reconciliation, then process a refund according to the agreed policy.

This workflow is a release scaffold. Production credentials, domain, SMTP, backup/restore evidence, and an enabled live Stripe account are not present, so it must not be marked complete or dispatched yet.
