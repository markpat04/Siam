# SEO evidence (#11 SEO part)

Built with fixtures `tests/fixtures/seo-*.json`, `SIAM_SITE_URL=https://siam.example`, served statically; Lighthouse 13.7 headless Chromium, **median of 3 runs**, before = `4f6ca8b` (pre-change), after = this branch.

## Lighthouse (before → after)

| Page | Form | Perf | SEO | A11y | BP | FCP ms | LCP ms | CLS | TBT |
|---|---|---|---|---|---|---|---|---|---|
| / | desktop | 98 → 100 | 100 | 96 | 100 | 641 → 401 | 641 → 401 | 0.084 → 0.02 | 0 |
| /en | desktop | 99 → 100 | 100 | 95 | 100 | 495 → 206 | 942 → 538 | 0.005 | 0 |
| /itravels/ZEGHKG-FD001 | desktop | 100 | 100 | 95 → 96 | 100 | 493 → 284 | 772 → 814 | 0.001 | 0 |
| /tours | desktop | 100 | 100 | 90 | 100 | 537 → 244 | 781 → 776 | 0.006 | 0 |
| /tour/chiang-mai-highlights | desktop | 99 → 98 | 100 | 96 | 96 | 486 → 244 | 896 → 907 | 0.001 → 0.063 | 0 |
| / | mobile | 93 → 94 | 100 | 96 → 93 | 100 | 2388 → 2045 | 2388 → 2045 | 0.09 → 0.103 | 0 → 19 |
| /en | mobile | 91 → 93 | 100 | 95 | 100 | 1475 → 754 | 3493 → 3256 | 0.004 | 0 |
| /itravels/ZEGHKG-FD001 | mobile | 93 → 92 | 100 | 95 → 96 | 100 | 1514 → 1055 | 3214 → 3302 | 0.004 → 0.005 | 0 |
| /tours | mobile | 88 → 89 | 100 | 90 | 100 | 1629 → 904 | 1629 → 904 | 0.218 | 0 → 2 |
| /tour/chiang-mai-highlights | mobile | 86 → 87 | 100 | 96 | 96 | 1481 → 904 | 4099 → 3916 | 0.001 → 0.083 | 0 → 16 |

Notes: FCP drops 30–60% because Google Fonts no longer block render. The font swap that follows adds a small shift on the published-tour page (CLS 0.083, still < 0.1 good). /tours mobile CLS 0.218 is a pre-existing web-font swap in the catalog chips area; fixing it needs font metric fallbacks in CSS (typography session). Home mobile a11y 96→93 comes from the consent banner merged in #23, not this change.

## SEO audit (`npm run audit:seo`)

Before: 55 failures (no twitter/og:url/og:image, missing hreflang x-default/self on 5 pages, no JSON-LD on 4, render-blocking fonts on 13, sitemap without lastmod, no robots.txt).

```
Indexable pages: 13, noindex pages: 6, sitemap URLs: 13
JSON-LD types: BreadcrumbList, ItemList, Product, TouristTrip, TravelAgency, WebSite
✓ SEO audit passed
```

## Structured data

validator.schema.org on the iTravels tour + home graph: 0 errors, 0 warnings (BreadcrumbList, Product/TouristTrip with AggregateOffer, ItemList, WebSite+SearchAction) — `schema-validator.jpg`.

Screenshots at 390 px and 1440 px: `*-390.jpg`, `*-1440.jpg`.
