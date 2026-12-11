# Tour staging

Staging uses a dedicated Supabase project, the GitHub Actions `staging` environment and the Cloudflare Worker `siam-staging`. The workflow must exist on the default branch before the Admin can dispatch it. Limit the GitHub staging environment to the trusted release branch. Give the dispatch credential Actions write access to `markpat04/Siam` only.

## Environment settings

Set these GitHub staging variables.

| Variable | Value |
| --- | --- |
| `SIAM_STAGING_URL` | HTTPS origin for the staging Worker or its custom domain |
| `SIAM_SUPABASE_URL` | Staging Supabase project URL |
| `SIAM_SUPABASE_PUBLISHABLE_KEY` | Staging Supabase publishable key |
| `SIAM_RELEASE_REF` | Trusted ref the Admin dispatches |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account that owns the staging Worker |

Add these GitHub staging secrets.

| Secret | Value |
| --- | --- |
| `SIAM_SUPABASE_DB_URL` | Staging database migration connection string, with the password URL-encoded |
| `SIAM_SUPABASE_SECRET_KEY` | Staging Supabase secret key for exporting releases |
| `SIAM_RELEASE_TOKEN` | GitHub credential with Actions write access |
| `CLOUDFLARE_API_TOKEN` | Cloudflare staging Worker deployment credential |

Use the trusted release branch to run **Tour staging** once from Actions. The deploy step installs the required Admin Worker settings. When using a custom domain, attach it to `siam-staging` in Cloudflare and match the origin in `SIAM_STAGING_URL`.

## Staff workflow

1. Enable TOTP enrollment and verification in the hosted Supabase Auth settings. Provision verified staff in Supabase Auth using trusted provisioning. Set `app_metadata.siam_role` to `staff` and enroll and verify a TOTP authenticator using Supabase Auth.
2. Open `/admin/` and sign in with the staff password and an authenticator code.
3. Create a draft with a durable slug. Fill out Thai and English details and SEO, add the public HTTPS image links and translated alternative text, then preview both versions. You can supply two widths for each image.
4. Publish and watch **Tour staging** finish. Check the tour in each language and in `/sitemap.xml`. Check `/release.json` for the deployed run ID and tour slugs.
5. Use **Hide tour** and check that the subsequent release removes the tour routes and sitemap entries. The draft stays editable.
6. If GitHub dispatch fails, use **Rebuild storefront**. A build or pre-deploy smoke failure leaves the current Worker deployment serving. A failed live smoke test restores the previous staging version when one is available.

## Local checks

With Node 24 and Docker, run `npm ci`, `npm run check`, `npm test`, and `npm run build`. Start Supabase with `npx supabase@3.4.0 start` and set `SIAM_SUPABASE_URL`, `SIAM_SUPABASE_PUBLISHABLE_KEY`, and `SIAM_SUPABASE_SECRET_KEY` in your shell from its local output. Set the first two also in a local `.dev.vars` file for Wrangler. Run `npm run serve -- --ip 127.0.0.1` and use `http://127.0.0.1:8787/admin/`.

To run the real Admin browser smoke test, install Chromium with `npx playwright install chromium` or set `SIAM_BROWSER_CHANNEL` to `chrome` for an installed Chrome. With Supabase running locally and the default storefront build present, run `node scripts/smoke-admin.mjs`. The test starts its own local Worker instances. The test provisions its own staff user, enrolls a TOTP factor and signs in through Admin. The test rebuilds the local storefront directly after each publication change because dispatch only runs in staging. The local error message confirms changes saved even when no deploy was queued.

## Customer email codes

Enable email sign-in and allow new customer signups in the hosted project's Supabase Auth settings. Configure a delivery-capable SMTP provider. In **Authentication → Email Templates**, set both **Confirm signup** and **Magic Link** to the contents of `supabase/templates/customer-code.html`. Those templates must display `{{ .Token }}` so first-time and returning customers can enter the code on the tour page. Apply these settings separately in every hosted environment.

The local CLI reads the same templates from `supabase/config.jsonc` at stack startup. The local Admin browser smoke also selects a departure for two adults and one child, retrieves its real OTP from Mailpit, retries an incorrect code and verifies the selection and sign-in after reload. For a local stack on custom ports, set `SIAM_MAILPIT_URL` to its Mailpit HTTP origin.

The hosted evidence workflow verifies customer code rejection, successful verification and selection restoration after reload with an Admin-generated code for a disposable `example.com` account. It intercepts the send-code request and sends no email. This evidence does not verify SMTP delivery or hosted email templates; confirm those separately before marking customer email sign-in ready.
