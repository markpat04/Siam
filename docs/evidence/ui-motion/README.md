# UI & motion pass — evidence

`node scripts/verify-ui.mjs <dir>` after `npm run build`: 16 public pages (th + en) × 320/390/768/1440 px,
asserts `scrollWidth <= clientWidth`. Result: **OK, 64/64, no horizontal scroll** (before: about/outing/outing-detail overflowed by 48px at 320px).

Lighthouse 12, mobile, static `dist` (before → after):

| page | perf | LCP ms | CLS |
|---|---|---|---|
| / | 58 → 62 | 5536 → 5222 | 0.012 → 0.000 |
| /tours | 92 → 92 | 2697 → ~2700 | 0 → 0 (5/5 runs) |
| /about | 86 → 86 | 3323 → 3310 | 0 → 0 |
| /en/ | 93 → 92 | 2618 → 2670 | 0.007 → 0.006 |

Screenshots: `before/` and `after/` (top of page, JPEG).
