# SEO/GEO evidence (#92)

Build: `SIAM_SITE_URL=https://siamburitour.com SIAM_TOURS_FILE=tests/fixtures/seo-tours.json SIAM_ITRAVELS_FILE=tests/fixtures/seo-itravels.json npx astro build`, then `npm run audit:seo`. "Before" is `origin/codex/siam-launch` at 7217b9a, built the same way and checked with the new audit.

| Metric | Before | After |
|---|---|---|
| Longest indexable title | 67 chars (`/en/`) | 62 chars |
| Imported tour title | `ฮ่องกง ไหว้พระ ขอพร 3 วัน 2 คืน \| สยามบุรี ทราเวล ทัวร์` (live data ~121 chars) | `ฮ่องกง ไหว้พระ ขอพร 3วัน2คืน \| สยามบุรี`, always ≤ 65 (clipped on Thai word/grapheme boundaries) |
| Titles > 65 chars | 1 (fixtures), 131/131 live | 0 |
| robots.txt AI search groups | 0 | 5 (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot) |
| `/llms.txt` | 404 | 200, lists 4/4 tour URLs from the sitemap |
| Internal `href="*.html"` in dist | 26 | 1 (`tours.html` in `Hero.astro`, owned by #93; allow-listed in the audit until it lands) |
| JSON-LD parse errors | 0 | 0 (16 blocks) |
| TravelAgency | SVG logo, `m.me` in `sameAs`, no foundingDate/image/areaServed/priceRange | 512 px PNG logo, image, foundingDate 2005, areaServed Thailand, priceRange `฿15,900–฿17,900` (from departures on sale, `฿฿` fallback), sameAs Facebook only |
| Tour `dateModified` | none | on an `ItemPage` node (`mainEntity` → trip), same value as sitemap `lastmod` (checked by the audit) |

## robots.txt (after)

```
User-agent: OAI-SearchBot
Allow: /
Disallow: /admin/
Disallow: /api/
... (same for ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot)

# Everyone else, including model-training crawlers (see #96).
User-agent: *
Allow: /
Disallow: /admin/
Disallow: /api/

Sitemap: https://siamburitour.com/sitemap.xml
```

## llms.txt excerpt

```
# สยามบุรี ทราเวล ทัวร์ (Siamburi Travel Tour)

> บริษัทนำเที่ยวในกรุงเทพฯ ก่อตั้งปี 2548 (ค.ศ. 2005) ... ใบอนุญาตประกอบธุรกิจนำเที่ยวเลขที่ 11/08790
> Siamburi Travel Tour is a licensed Bangkok tour operator founded in 2005, ...

## Tours

- [ฮ่องกง ไหว้พระ ขอพร 3 วัน 2 คืน](https://siamburitour.com/itravels/ZEGHKG-FD001/): ฮ่องกง · 3 วัน 2 คืน (3 days) · ราคาเริ่มต้น ฿15,900 / from ฿15,900 · รหัส ZEGHKG-FD001
```

## JSON-LD diff (TravelAgency)

```diff
-  "logo": "https://siamburitour.com/assets/img/favicon.svg",
+  "logo": {"@type":"ImageObject","url":"https://siamburitour.com/assets/img/siamburi-logo-512.png","width":512,"height":512},
+  "image": "https://siamburitour.com/assets/img/siamburi-logo-512.png",
+  "foundingDate": "2005",
+  "areaServed": {"@type":"Country","name":"Thailand"},
+  "priceRange": "฿15,900–฿17,900",
-  "sameAs": ["https://www.facebook.com/SIAMBURITRAVELTOUR","https://m.me/SIAMBURITRAVELTOUR"],
+  "sameAs": ["https://www.facebook.com/SIAMBURITRAVELTOUR"],
```

Freshness check with a previous ledger (`SIAM_FRESHNESS_FILE`): sitemap lastmod `2026-11-20` / `2026-12-11` matched the JSON-LD dateModified and the visible "อัปเดตล่าสุด" line on each imported tour page. The published tour's lastmod `2026-12-05` (from `publishedAt`) matched on the TH and EN pages.

Not done: `openingHoursSpecification`. The repo has no opening hours, so none were invented.
