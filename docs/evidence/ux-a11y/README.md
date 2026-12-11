# UX and accessibility pass (issue #93)

Measured with Playwright (Chromium) and `@axe-core/playwright` against `node scripts/serve-dist.mjs`,
serving `npm run build` with `SIAM_ITRAVELS_FILE=tests/fixtures/seo-itravels.json` and
`SIAM_TOURS_FILE=tests/fixtures/seo-tours.json`. "Before" is the same build of `origin/codex/siam-launch`
(7217b9a). The analytics consent choice was set so the banner was not showing. Reduced motion was on.

16 pages: `/`, `/en/`, `/tours`, `/en/tours/`, `/about`, `/en/about`, `/outing`, `/en/outing`,
`/outing-detail`, `/en/outing-detail`, two `/itravels/<code>/` pages, `/tour/chiang-mai-highlights/`,
`/en/tours/chiang-mai-highlights/`, `/booking-status`, `/en/booking-status`.

| Metric | Before | After |
| --- | --- | --- |
| Phone book bar hit by `elementFromPoint` at 390 px (tour pages with departures, 3 scroll positions) | 0/3 (under the tab bar) | 3/3 |
| `/outing-detail` CTA reachable at 390 px (TH, EN) | 2/2 | 2/2 |
| `/outing-detail` schedule text column at 390 px, narrowest (TH / EN) | 16 px / 3 px | 234 px / 234 px |
| Targets under 44 × 44 px at 390 px, total over 16 pages | 117 (5–12 per page) | 0 |
| axe `color-contrast` violations (nodes, 16 pages × 390 + 1440) | 330 | 0 |
| axe landmark + `region` violations (nodes, same) | 394 | 0 |
| Pages with exactly one `<h1>` | 14/16 (home TH/EN have none) | 16/16 |
| Pages with a `<main>` landmark | 7/16 | 16/16 |
| Messenger button over the hero tour card at 1440 px | yes | no (shows after the hero) |

## Screenshots

| | Before | After |
| --- | --- | --- |
| Home, 1440 px | ![](home-1440-before.png) | ![](home-1440-after.png) |
| Home, 390 px | ![](home-390-before.png) | ![](home-390-after.png) |
| Tour page, 390 px, scrolled so the book bar shows | ![](tour-bookbar-390-before.png) | ![](tour-bookbar-390-after.png) |
| `/outing-detail` schedule, 390 px | ![](outing-itinerary-390-before.png) | ![](outing-itinerary-390-after.png) |

## What changed

- Colour: new `--c-brand-strong #B93C0B` (white on it 5.65:1, on the lightest cream 4.75:1) for filled CTAs
  with white text and accent text; `#FF4E0D` stays for decorative washes. Muted text `#7A675B`, field borders
  `#A58872`, gold focus ring on dark surfaces. The V5 templates are untouched: `site.css` overrides their
  failing inline colours by attribute selector. Astro components were edited directly (scripted replace:
  27 × `#D9480F`, 3 × `#9C8678`, 4 × `#E8CDB8`, plus 14 hand-picked white-on-orange fills).
- The glass header capsule is now smoked dark glass while over the hero (white text needs it), frosted
  white once scrolled, as before.
- Book bar: the tab bar slides away while a page's `.book-bar` is up and returns when it hides.
- Home: visible `<h1>` in the hero, licence line kept as a trust item, clean `/tours` link, `<main>`.
- `scripts/audit-seo.mjs`: fails when an indexable page does not have exactly one `<h1>`.

Not covered: Playwright visual baselines (regenerate with the Linux workflow); text on orange gradients
that axe cannot measure (e.g. the tour hero breadcrumb on its gradient top, ~3.3:1).
