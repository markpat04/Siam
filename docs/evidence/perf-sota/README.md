# Performance: immutable assets, lighter home, binding-free templates (#90)

Lighthouse 12 (via `@lhci/cli` 0.16.1), mobile, simulated throttling, 3 runs per page, median shown. Both builds were
served with `node scripts/serve-dist.mjs` on the same Windows machine on 2026-12-11. "Before" is
`origin/codex/siam-launch` at 7217b9a; "after" is this branch.

| Page | Perf before → after | LCP ms | TBT ms | CLS | Bytes KB |
| --- | --- | --- | --- | --- | --- |
| `/` | 73 → **100** | 1590 → 1507 | 1333 → **22** | 0.001 → 0.010 | 1075 → **633** |
| `/en/` | 72 → **99** | 1656 → 1658 | 1124 → **50** | 0.013 → 0.013 | 983 → **610** |
| `/tours` | 100 → 100 | 1061 → 1208 | 0 → 0 | 0.006 → 0.006 | 201 → 201 |
| `/about` | 89 → **97** | 2979 → **2494** | 258 → 74 | 0 → 0 | 348 → 309 |
| `/outing-detail` | 92 → 92 | 3315 → 3306 | 32 → 0 | 0 → 0 | 352 → 352 |

Per-run values (perf/LCP/TBT/CLS), after:

```
/              99/1686/22/0     100/1507/25/0.01   100/1506/0/0.012
/en/           100/1506/49/0.013 99/1658/50/0.013  99/1661/50/0.013
/about         97/2494/74/0     98/2494/0/0        97/2494/75/0
/outing-detail 92/3306/0/0      92/3306/0/0        92/3230/117/0
```

Before, home TBT ranged 889–2941 ms; almost all of it was style/layout of the whole page on load (`mainthread-work-breakdown`: styleLayout ≈ 2.3 s).

## What changed

- `public/_headers`: `/_astro/*` gets `Cache-Control: public, max-age=31536000, immutable`. The Worker never sees these
  requests (`run_worker_first` excludes `/_astro/*` and `/assets/*`). `/assets/*` is left alone: those names
  (`dc-core.js`, `site.css`, …) are not content-hashed.
- Home: every section after the hero, and the footer, has `content-visibility:auto` with `contain-intrinsic-size` set
  to the measured content height (TH/EN, 1440 px and 412 px). CLS stays ≤ 0.013.
- Hero: slides 2–4 ship as `data-src`/`data-srcset` only, with a 640w phone size like slide 1. `v5-home.ts` adds the
  `<img>` when the slide is shown, 2.5 s before autoplay shows it, or when a visitor points at or focuses its button.
  That saves about 440 KB on mobile first load.
- `SiamburiV5.astro`: templates with no `{{` bindings (About TH/EN) ship without `dc-template`, morphdom, dc-core,
  dc-boot or the empty `Component` script. The first photo stays `fetchpriority=high` and eager in the page **and** in the
  `dc-template` copy. Before, the copy was lazy and morphdom copied `loading=lazy` back onto the LCP image.
- `lighthouserc.json`: `/outing-detail` is now gated.

## Font follow-up

`src/styles/fonts.css` now loads Anuphan in 400 and 700 only. Text set at 500 or 600 uses the nearest of those
(500 → 400, 600 → 700). That removes four font files (about 48 KB on a Thai page). Re-measured with the same procedure:

| Page | Perf | LCP ms | TBT ms | CLS |
| --- | --- | --- | --- | --- |
| `/` | 100 | 1509 | 0 | 0.011 |
| `/en/` | 100 | 1507 | 0 | 0.012 |
| `/tours` | 100 | 1206 | 70 | 0.005 |
| `/about` | 98 | 2336 | 0 | 0 |
| `/outing-detail` | 95 | **2855** | 0 | 0 |

`/outing-detail` is now inside the 3000 ms CI budget but still above the 2.5 s target. The analysis below was
written before the font change.

## Not at target (before the font change)

`/outing-detail` LCP is still ~3.2 s (target 2.5 s). The LCP element is the 960w AVIF (79 KB) in a 376 px slot. It
already has `fetchpriority=high`, is discoverable and is no longer lazy. It loses bandwidth to 10 font preloads of about 170 KB
at VeryHigh priority. A `<link rel=preload>` for the image did not move the simulated LCP (3231 ms), so it was not
kept. A smaller phone candidate does not help either: at DPR 1.75 the browser still picks the 960w file. The next step
is to trim the font preloads (`Fonts.astro`, outside this ticket), which also affects About. The current
`lighthouserc.json` budget (LCP ≤ 3000 ms) will **fail** on `/outing-detail` until then.

## Tests

- `npm run lint` and `npm run check` (0 errors), `npm run test:coverage` (112/112), `npm run build`, and
  `node scripts/smoke-storefront.mjs` all pass.
- Playwright: all 18 axe tests pass. The visual tests fail locally on Windows, including pages this PR does not
  touch (tours, booking-status), because the baselines are rendered on Linux.
- A same-machine A/B of the visual screenshots shows that only the home pages differ. Mobile home matches once
  `content-visibility` is forced visible for the capture, and `tests-ui` now does that. Desktop home did not match its
  own before-build baseline on repeated runs either, so it is already non-deterministic locally.
