# Issue #13 — mobile performance and peak booking load (staging only)

All measurements target `https://siam-staging.mark254741.workers.dev`. Production is never touched; every script refuses `siamburitour.com`.

## How to reproduce

| What | Command |
| --- | --- |
| Lighthouse, every public page type, mobile + desktop (median of 3) | `node scripts/lighthouse-staging.mjs` (raw reports in `lighthouse-reports/`, summary in `summary.json`) |
| No horizontal overflow at 320/390/768/1440 (local build or staging) | `node scripts/verify-ui.mjs <dir>` / `SIAM_UI_ORIGIN=https://siam-staging.mark254741.workers.dev node scripts/verify-ui.mjs <dir>` |
| Concurrent checkout on one departure (Stripe test mode) + page bursts to 1,000 | Actions → *Staging sales diagnostics* → `load: true` (runs `scripts/load-booking-staging.mjs` and `scripts/load-staging.mjs`) |

## Baseline (staging release 47791773661-1, before this work)

Lighthouse 12.8.2, simulated throttling, 1 run per page — `lighthouse-baseline.json`.

| Page | Mobile | Mobile LCP | Mobile CLS | Desktop | Desktop LCP |
| --- | --- | --- | --- | --- | --- |
| Home (th) | 70 | 4.2 s | 0.195 | 95 | 1.1 s |
| Home (en) | 99 | 1.9 s | 0.010 | 100 | 0.6 s |
| Tours (th) | 96 | 2.2 s | 0.049 | 73 | 7.5 s |
| Tours (en) | 99 | 2.0 s | 0.006 | 100 | 0.5 s |
| Tour detail (iTravels) | 91 | 2.8 s | 0.001 | 88 | 2.3 s |
| Outing detail | 88 | 3.1 s | 0.001 | 98 | 0.9 s |
| Booking (th) | 93 | 2.8 s | 0 | 72 | 6.8 s |
| My bookings (th) | 83 | 3.5 s | 0.076 | 95 | 0.9 s |
| My bookings (en) | 93 | 2.7 s | 0.059 | 97 | 0.8 s |

TBT was 0 ms everywhere, so INP risk is low; the problems were LCP and CLS.

## Root causes and fixes

1. **11 MB of hotlinked iTravels photos** (1.3–1.5 MB each) on home, tours and tour detail. They are now resized at build time to WebP (480/640/1200 px, about 90–220 KB) and served from our origin (`src/lib/remote-image.ts`). If a download fails, the build keeps the original URL.
2. **Home CLS 0.19**: the client runtime (morphdom) paired server-rendered nodes with the wrong template nodes because template loops leave adjacent text nodes. It removed the first hero slide and turned each later element into its neighbour, which reloaded images and resized the hero. `dc-boot.js` now normalises text nodes before morphing, so hydration only touches attributes. Inactive hero slides are also `visibility: hidden`, and server tour cards now use the same markup as the template, so they no longer swap the placeholder photo for the real one.
3. **Home FCP/LCP**: Chrome treats the full-bleed hero as background, so the LCP element is the headline text. The 80 KB high-priority hero preload only delayed it, so it was removed. The hydration scripts are now `defer`.
4. **Booking status and proposal**: the Google Fonts stylesheet was render-blocking. It now loads like on the other pages (`media=print` swap).

## Local verification of the fixes (`astro preview`, same Lighthouse settings)

| Page | Mobile before → after | Notes |
| --- | --- | --- |
| Home (th) | 75–85 → 95–96 | CLS 0.19 → 0.01, FCP 2.9 s → 1.1–1.6 s |
| Tours (th) | desktop LCP 7.5 s → 0.9 s | optimised card photos |
| Tour detail | 97 mobile / 99 desktop | LCP image 1.5 MB → ~120 KB |
| Booking status th/en | 90 → 99 | fonts not render-blocking |

Staging release 47804829806-1 (`lighthouse-release-47804829806.json`, median of 3) showed TH home mobile at 86 and outing detail at 89. The fonts were still on the first-paint path: these template pages are style/layout heavy, so even the async stylesheet delivered about 95 KB of web fonts before first paint. The V5 template now attaches Google Fonts after `load`, and the home hero no longer has `fetchpriority=high`. Locally this gives home mobile 95, outing detail 96–99 and tours 99–100. The staging results for that release are listed below.

## Peak booking load (staging, Stripe test mode)

`scripts/load-booking-staging.mjs`: N verified customers fire checkouts at the same moment on one disposable departure with **20 seats**. Every run then expires the test Checkout Sessions and removes the fixture.

| Simultaneous checkouts | Sold | Oversold | Stripe sessions | p95 all | p95 winners | Worker stages p50 / p95 (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| 100 (50×2) | 20/20 | **0** | 20 | 10.3 s | 10.4 s | auth 2307/4517 · limit 3881/5863 · hold 1499/4411 · stripe 1642/4920 |
| 200 (50×4) | 20/20 | **0** | 20 | 15.3 s | 15.9 s | auth 5832/6365 · limit 6992/8512 · hold 1664/3066 · stripe 1811/5296 |
| 500 (50×10) | 20/20 | **0** | 20 | 26.8 s | 19.1 s | auth 7648/14075 · limit 11841/18464 · hold 1108/5639 · stripe 1820/2686 |
| 1,000 (50×20) | 20/20 | **0** | 18 | 30 s (810 client timeouts) | 27.0 s | auth 8506/16120 · limit 16845/18760 · hold 1077/21124 · stripe 2049/14003 |

Raw reports: `booking-load-{100,200,500,1000}.json`. `booking-load-run1.json` is the first 1,000-request run, before the sold-out fast path and the stage timing.

- **Correctness holds at every level:** `committed_seats` never exceeds capacity, every winner is a distinct booking, and sold-out requests get 503 without changing inventory.
- **Latency does not meet a 5 s p95 even at 100 simultaneous checkouts.** The Worker itself is not the bottleneck. Every checkout waits on Supabase: `auth` (`GET /auth/v1/user`), then `limit` (`allow_checkout_attempt` RPC), then `hold` (`hold_booking` RPC), and these queues grow with concurrency, which points to saturated Supabase Auth and PostgREST connection pools on the staging project's compute size. Stripe session creation stays around 2 s p50.
- When the client gives up at 30 s, a held seat can be left without a Checkout Session until the scheduled reconciliation runs (18/20 at 1,000). The 30-minute hold expiry releases it, so it is never sold twice.

### Storefront page bursts (same runs, `scripts/load-staging.mjs`)

| Concurrent requests | Home p95 | Tours p95 |
| --- | --- | --- |
| 100 | 758 ms | 815 ms |
| 250 | 568 ms | 1,120 ms |
| 500 | 1,765 ms | 2,018 ms |
| 1,000 | 3,389 ms (999/1000 OK) | 3,951 ms (983/1000 OK) |

Static pages are served by Cloudflare Workers static assets and scale without Supabase.

### After #47 (one `checkout_hold` RPC + 5 s edge sold-out cache)

| Concurrent checkouts | Before p95 | After p95 | 200 | 503 | Timeouts | Oversold |
|---|---|---|---|---|---|---|
| 100 (50 × 2) | 10.3 s | **6.1 s** | 20 | 80 | 0 | 0 |
| 1,000 (50 × 20) | 30 s (18 × 200) | 30 s (0 × 200) | 0 | 66 | 933 | 0 |

`booking-load-100-single-rpc.json`, `booking-load-1000-single-rpc.json`. At 100 the cache answered 80 refusals in 0 ms server time.
At 1,000 the result is worse: auth p95 24.6 s, hold p95 22 s, so Stripe never ran before the 30 s client timeout (20 seats still held, none oversold).
Likely cause: inside one transaction the per-customer counter row stays locked for the whole hold, so each customer's 20 requests
now queue behind the departure lock instead of only the counter update. That burst pattern (20 at once per customer) is the test's, not a real shopper's,
but the limiter needs to stop holding its lock (e.g. append-only attempt log) before the single RPC is a clear win at peak.

## Capacity headroom and options (decision needed)

The storefront meets the 1,000-concurrent-user peak. The checkout path does not, because of Supabase round trips, not overselling. Options, cheapest first:

1. **Verify customer JWTs in the Worker** (the project already signs with ES256; the JWKS is public). This removes the `auth` round trip, which is the largest stage. Trade-off: a session revoked by sign-out stays valid for checkout until the token expires (≤1 h), and "email confirmed" has to come from the token's claims or `amr` instead of the user record. This is a security decision.
2. **Merge `allow_checkout_attempt` into `hold_booking`** (one RPC instead of two). This removes the `limit` round trip; it is a code-only change.
3. **Shed sold-out traffic at the edge:** cache "departure full" per isolate for a few seconds so later requests skip Supabase entirely.
4. **Scale Supabase compute for campaign days** (larger pooler and Auth capacity). This is a cost decision.

## Final staging Lighthouse (release 47814292972-1, median of 3, `lighthouse-final.json`)

| Page | Mobile | Mobile LCP | Mobile CLS | Desktop |
| --- | --- | --- | --- | --- |
| Home th / en | 100 / 100 | 1.5 s / 0.9 s | 0.009 / 0.01 | 100 / 100 |
| Tours th / en | 100 / 100 | 1.3 s / 0.9 s | 0 / 0.006 | 100 / 100 |
| Tour detail (iTravels) | **88** | 3.4 s | 0.001 | 99 |
| Outing detail | 100 | 1.8 s | 0.001 | 100 |
| Booking | 100 | 1.1 s | 0 | 100 |
| My bookings th / en | 99 / 99 | 1.7 s | 0.065 / 0.059 | 97 / 98 (CLS 0.10) |

Overflow check on staging: 17 pages × 320/390/768/1440, no horizontal scroll. Tour detail mobile scored 98 before the deposit page change (#38) landed and needs a follow-up.
