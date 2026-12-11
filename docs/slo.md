# Service level objectives

## SLOs (rolling 30 days)

| Surface | Availability | Latency (p95) |
| --- | --- | --- |
| Pages (`/`, tour, catalog) | 99.9% non-5xx | < 500 ms |
| `GET /api/departures` | 99.9% non-5xx | < 500 ms |
| `POST /api/checkout` | 99.9% non-5xx (429 counts as good) | < 1500 ms |
| Stripe webhook | 99.9% delivered and processed | - |

Error budget at 99.9%: 0.1% of 30 days = **43.2 minutes** of full outage (or the same share of bad requests).

## Burn-rate alerts

Burn rate = how fast you spend the budget. 1x spends exactly 43.2 min in 30 days.

- **Fast (page now):** error rate > 14.4 x 0.1% = **1.44%** over 1 h (and over the last 5 min).
  This spends 2% of the monthly budget per hour; outage-class.
- **Slow (ticket):** error rate > 6 x 0.1% = **0.6%** over 6 h (and over the last 30 min).
  This spends 5% of the budget in 6 h; a steady leak.

The short window stops alerts firing after the problem has already cleared.

## What to monitor

- Workers Observability / Workers Logs: 5xx rate, CPU and wall time, the checkout `mark()` stages
  (`soldout`, `auth`, `hold`, `stripe`, `failed`).
- Cloudflare Notifications: HTTP error rate (5xx) alerts for the zone, Workers usage alerts.
- Stripe Dashboard: webhook endpoint failures (Stripe emails on repeated failures); alert on any.
- Supabase: database CPU, connection count, slow `checkout_hold` / `departure_quotes`.

## Gradual deploy and rollback

```powershell
npx wrangler versions upload --message "release X"     # prints a version id, takes no traffic
npx wrangler versions list                             # find the current stable id
npx wrangler versions deploy <new>@10% <old>@90% -y --message "canary 10%"
# watch error rate and p95 for 15-30 min; then
npx wrangler versions deploy <new>@50% <old>@50% -y
npx wrangler versions deploy <new>@100% -y
```

Move on only if the new version's 5xx rate and p95 stay within SLO. On any fast-burn alert:

```powershell
npx wrangler rollback <old-version-id> -m "reason"    # or: versions deploy <old>@100% -y
```

Rollback swaps Worker code only; database migrations must stay backward compatible with the previous version.
