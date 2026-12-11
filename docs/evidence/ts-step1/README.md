# Issue #94: TypeScript step 1, binary file fix, dead code, Biome config

Measured locally on Node v24.12.0 (CI uses Node 24 in every workflow), base `origin/codex/siam-launch` at 7217b9a.

| Check | Before | After |
| --- | --- | --- |
| `npm run check` | 0 errors, 0 warnings, 5 hints (144 files) | 0 errors, 0 warnings, 5 hints (142 files; 2 dead files deleted) |
| `erasableSyntaxOnly` | off | on (a probe `enum` fails with TS1294) |
| `npm run lint` | 1 info (deprecated `linter.rules.recommended`) | 0 infos, 0 warnings |
| `npm run test:coverage` | 111 pass, 1 skipped (`dist/` not built yet), gates hold | 112 pass, 0 skipped, gates hold |
| Coverage, all files (line / branch / funcs) | 78.44 / 73.32 / 78.39 | 78.73 / 73.65 / 78.39 |
| New files in coverage | `deposit.mjs` 91.76 %, `i18n.mjs` 100 %, `tours.mjs` 93.44 % lines | `deposit.ts` 94.66 %, `i18n.ts` 100 %, `tours.ts` 93.85 % lines |
| TypeScript LOC (`*.ts`, no `.d.ts`) | 605 | 861 (+3 modules) |
| `dist/sitemap.xml` sha256 (CI build, no env) | `4f7e7b6e…6de844` | identical |
| `dist/itravels/deposit-quotes.json` sha256 (CI build) | `3d9a13b3…c69446` | identical |
| Same two files, fixture build (`SIAM_TOURS_FILE=tests/fixtures/seo-tours.json SIAM_ITRAVELS_FILE=tests/fixtures/seo-itravels.json`) | `c40a920b…` / `808e90d5…` | identical |
| Whole fixture `dist/` | — | identical except the ItravelsDeposit client chunk (+4 bytes: the `!period` guard) and its hashed name in one page |
| `node scripts/smoke-storefront.mjs` (default and fixture) | pass | pass |
| `wrangler deploy --dry-run` | 66.82 KiB / gzip 16.11 KiB | 66.84 KiB / gzip 16.11 KiB (+18 bytes) |
| Files git treats as binary (non-image) | 1 (`workers/analytics-report.mjs`) | 0 |
| Dead files (`LanguageSwitch.astro`, `Storefront.astro`) | 2, 0 importers | 0 |

Notes

- `depositQuote` now checks `!period` first for the type checker; `depositCapacity` already returned 0 for a missing period, so results are unchanged.
- The `\0` separator was compared with the old NUL byte by running both versions of `recommendationSlots` on 501 rows: identical output.
- Scripts importing `tours.ts` (`export-tours.mjs`, `smoke-admin.mjs`, `smoke-storefront.mjs`) load it under Node 24 type stripping with no warning. `export-tours` and `smoke-admin` were only run up to their env checks (they need Supabase).
