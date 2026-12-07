# Issue #13 — mobile performance and peak booking load (staging only)

All measurements target `https://siam-staging.mark254741.workers.dev`. Production is never touched; every script refuses `siamburitour.com`.

## How to reproduce

| What | Command |
| --- | --- |
| Lighthouse, every public page type, mobile + desktop (median of 3) | `node scripts/lighthouse-staging.mjs docs/evidence/performance/lighthouse` |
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

The staging results after deploy are listed below.
