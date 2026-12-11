# Security headers evidence (issue #91)

Measured on 2026-12-11 against the built `dist/` (29 pages, built with the `tests/fixtures` iTravels and tour data)
served by the real Worker (`npx wrangler dev --port 4402`), and against `siamburitour.com` for the "before" column.

## Headers on an HTML page

| Header | Before (live `siamburitour.com/`) | After (Worker, `/about`) |
|---|---|---|
| Content-Security-Policy | `frame-ancestors 'none'; base-uri 'self'; object-src 'none'` (no script control) | see below |
| Strict-Transport-Security | `max-age=15552000; includeSubDomains` (Cloudflare dashboard only) | `max-age=63072000; includeSubDomains; preload` (Worker and `_headers`) |
| Cross-Origin-Opener-Policy | missing | `same-origin` |
| Cross-Origin-Resource-Policy | missing | `same-origin` |
| X-Content-Type-Options | `nosniff` | `nosniff` |
| X-Frame-Options | `DENY` | `DENY` |
| Referrer-Policy | `strict-origin-when-cross-origin` | `strict-origin-when-cross-origin` |
| Permissions-Policy | `camera=(), microphone=(), geolocation=()` | unchanged |
| `/.well-known/security.txt` | 404 | 200 (`public/.well-known/security.txt`) |

CSP the Worker sends on HTML (production, HTTPS; hashes and nonce vary by build and request):

```
default-src 'self'; script-src 'self' 'sha256-…' ×10 'nonce-<per response>' https://challenges.cloudflare.com;
style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self';
connect-src 'self' https://<project>.supabase.co wss://<project>.supabase.co; frame-src https://challenges.cloudflare.com;
form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; upgrade-insecure-requests
```

- Hashes: `scripts/csp-hashes.mjs` runs after `astro build`, hashes every executable inline script (classic, module,
  speculation rules; JSON-LD and JSON data blocks skipped) and writes `workers/csp-hashes.mjs` (bundled by the Worker)
  and the `/*` CSP line of `dist/_headers`. It fails the build on inline event handlers or `javascript:` URLs.
  Inventory: 46 executable inline scripts across 29 pages, 10 unique hashes; 18 JSON data blocks.
- Nonce: no page script uses it. Cloudflare JavaScript Detections injects a per-request inline script at the edge
  (seen on the live home page); Cloudflare copies the CSP header's nonce onto it, so it keeps working.
- `connect-src` names the exact Supabase origin from `SIAM_SUPABASE_URL` (the browser gets it from
  `/api/customer/config`). `dist/_headers`, used only for `/_astro/*` and `/assets/*`, allows `*.supabase.co`.
- `img-src https:`: staff can publish tour photos from any public HTTPS host (`src/lib/tours.mjs`), and
  `remoteImage` keeps the original URL when resizing fails.
- `style-src 'unsafe-inline'`: the page templates carry thousands of `style=""` attributes. Styles cannot run script.
- `upgrade-insecure-requests` is left out on plain-HTTP requests (local `wrangler dev`, the smoke test against local
  Supabase on `http://127.0.0.1:54321`).
- Admin: zod tested for `eval` with `Function('')`, which the policy blocked (1 violation on `/admin/`).
  `src/lib/zod-jitless.mjs` sets `jitless` before any schema is built.

## CSP violations (Playwright, `tests-ui/csp.spec.mjs`)

Every built page is loaded, scrolled to the bottom and a link hovered (speculation-rules prefetch). The spec counts
`securitypolicyviolation` events and console CSP errors.

| Run | Pages | Violations |
|---|---|---|
| Real Worker (`SIAM_CSP_SITE=http://127.0.0.1:4402`), fixture data build | 29 | **0** |
| `serve-dist` + Worker policy injected, fixture data build | 29 | **0** |
| `serve-dist`, plain build (what CI's `ui` job runs) | 21 | **0** |
| Before the zod fix | 29 | 1 (`/admin/`, `script-src` eval) |

## Mozilla HTTP Observatory (rubric applied to the Worker's headers)

| Test | Result | Score |
|---|---|---|
| Content Security Policy | Implemented, `unsafe-inline` only in `style-src` | 0 |
| Cookies | None set | 0 |
| CORS | No `Access-Control-Allow-Origin` | 0 |
| Redirection | `http://` → `https://` same host, 301 (live) | 0 |
| Referrer Policy | `strict-origin-when-cross-origin` | +5 |
| HSTS | 2 years (+5 once on the preload list) | 0 |
| Subresource Integrity | Scripts all same origin | 0 |
| X-Content-Type-Options | `nosniff` | 0 |
| X-Frame-Options | Via CSP `frame-ancestors` | +5 |
| Cross-Origin-Resource-Policy | `same-origin` | 0 |
| **Total** | 100 + 10 | **110 (A+)** |

Before: CSP with no script control and no `default-src`, so the CSP test fails (−25), giving roughly 85 (B+).

## Input caps

- Party size: `/api/departures` and `/api/checkout` reject more than 50 travellers (`MAX_PARTY`) with 400.
- Analytics: the 1 KB body limit now applies while the body streams in (`checkoutInput(request, 1024)`), so a chunked
  2 KB body with no `Content-Length` gets 413.

Tests: `tests/security-headers.test.mjs` (51 → 400 for both routes, chunked 2 KB → 413, Worker headers, hashing).
