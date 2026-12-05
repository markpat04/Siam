# Staging capacity evidence

On 29 November 2026, `scripts/load-staging.mjs` fetched the staging home page with 100, 250, 500, and 1,000 simultaneous requests from one client. The [raw result](evidence/staging-v5/root-load.json) recorded 1,850 HTTP 200 responses. At 1,000 concurrent requests, p95 response completion was 7,869 ms. This measures a single client's full response download under burst load; it is not Core Web Vitals or the booking API latency target.

The staging release had no published tours. The departure quote and seat reservation targets, 1,000 concurrent booking behavior, mobile field LCP/INP/CLS, restore, and rollback remain unverified. Do not use the home page result to approve production capacity.

For initial cost planning, [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/limits/) currently allows 100,000 requests per day and 10 ms CPU per request; [Supabase Free](https://supabase.com/pricing) has no automatic backups and pauses after inactivity. Production requires a backup and restore plan and measured API CPU/latency before choosing the cheapest safe tier. Supabase Pro starts at $25 per month and includes daily backups according to its current pricing page. Recheck prices and limits before purchase.
