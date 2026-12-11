import { analyticsRoute, purgeAnalytics } from './analytics.mjs';
import { analyticsReportRoute } from './analytics-report.mjs';
import { bookingRoute, deliverConfirmations } from './bookings.mjs';
import { checkoutRoute, MAX_PARTY, reconcileCheckouts } from './checkout.mjs';
import { contentSecurityPolicy, supabaseSources } from './csp.mjs';
import { depositRoute } from './deposits.mjs';
import { proposalRoute } from './proposals.mjs';
import { reconcileRefunds, refundRoute } from './refunds.mjs';
import { reconcileSales, salesRoute } from './sales.mjs';

const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
// Pages that show one customer's booking, proposal or admin data.
const privatePage =
  /^\/(?:admin|booking|booking-status|booking-result|proposal|en\/booking-status|(?:th|en)\/my-bookings)(?:[/.]|$)/;

const DEPARTURES_TTL_S = 5;
// Applied to every Worker response (HTML pages always come through the Worker: run_worker_first in wrangler.jsonc).
// Static assets get the same set from public/_headers; scripts/csp-hashes.mjs writes the CSP there and in csp-hashes.mjs.
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  // Stripe Checkout and Supabase sign-in are full-page redirects, not popups, so same-origin breaks neither.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
function nonce() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}
/**
 * @param {Response} response
 * @param {{ supabaseUrl?: string, https?: boolean }} [options] The Supabase project is runtime config
 *   (/api/customer/config), so connect-src names its exact origin rather than every *.supabase.co project.
 */
export function withSecurityHeaders(response, { supabaseUrl, https = true } = {}) {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(securityHeaders)) secured.headers.set(name, value);
  const html = secured.headers.get('content-type')?.startsWith('text/html');
  secured.headers.set(
    'Content-Security-Policy',
    contentSecurityPolicy({ connect: supabaseSources(supabaseUrl), nonce: html ? nonce() : undefined, upgrade: https }),
  );
  return secured;
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      Promise.allSettled([
        reconcileCheckouts(env),
        deliverConfirmations(env),
        reconcileRefunds(env),
        reconcileSales(env),
        purgeAnalytics(env),
      ]),
    );
  },
  async fetch(request, env, ctx) {
    return withSecurityHeaders(await handle(request, env, ctx), {
      supabaseUrl: env.SIAM_SUPABASE_URL,
      https: new URL(request.url).protocol === 'https:',
    });
  },
};

async function handle(request, env, ctx) {
  {
    const legacyPath = new URL(request.url).pathname;
    if (request.method === 'GET' || request.method === 'HEAD') {
      const tour = legacyPath.match(/^\/th\/tours\/([a-z0-9-]+)\/?$/);
      const destination = legacyPath.match(/^\/th\/destinations\/([a-z0-9-]+)\/?$/);
      const target = tour
        ? `/tour/${tour[1]}/`
        : destination
          ? `/destinations/${destination[1]}/`
          : /^\/th\/?$/.test(legacyPath)
            ? '/'
            : /^\/th\/my-bookings\/?$/.test(legacyPath)
              ? '/booking-status'
              : /^\/en\/my-bookings\/?$/.test(legacyPath)
                ? '/en/booking-status'
                : null;
      if (target) return Response.redirect(new URL(target, request.url), 301);
    }
    const analytics = await analyticsRoute(request, env);
    if (analytics) return analytics;
    const analyticsReport = await analyticsReportRoute(request, env);
    if (analyticsReport) return analyticsReport;
    const sales = await salesRoute(request, env);
    if (sales) return sales;
    const refund = await refundRoute(request, env);
    if (refund) return refund;
    const bookings = await bookingRoute(request, env);
    if (bookings) return bookings;
    const proposal = await proposalRoute(request, env);
    if (proposal) return proposal;
    const deposit = await depositRoute(request, env);
    if (deposit) return deposit;
    const checkout = await checkoutRoute(request, env, ctx);
    if (checkout) return checkout;
    const { pathname } = new URL(request.url);
    const supabaseUrl = env.SIAM_SUPABASE_URL;
    const publishableKey = env.SIAM_SUPABASE_PUBLISHABLE_KEY;
    if (pathname === '/api/departures') {
      if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...noStore, Allow: 'GET' } });
      const params = new URL(request.url).searchParams;
      const tour = params.get('tour') ?? '';
      const adults = params.get('adults') ?? '1';
      const children = params.get('children') ?? '0';
      if (
        !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(tour) ||
        !/^\d{1,5}$/.test(adults) ||
        !/^\d{1,5}$/.test(children) ||
        Number(adults) + Number(children) < 1 ||
        Number(adults) + Number(children) > MAX_PARTY
      ) {
        return new Response(null, { status: 400, headers: noStore });
      }
      if (!supabaseUrl || !publishableKey) return new Response(null, { status: 503, headers: noStore });
      // Peak load: share one database read per tour and party size for a few seconds across visitors.
      // Safe because checkout re-checks seats under a row lock before it holds any.
      const cache = globalThis.caches?.default;
      const cacheKey = new Request(
        `https://departures.cache/${tour.toLowerCase()}/${Number(adults)}/${Number(children)}`,
      );
      const cached = await cache?.match(cacheKey);
      if (cached) return new Response(cached.body, { headers: { ...noStore, 'Content-Type': 'application/json' } });
      try {
        const quotes = await fetch(new URL('/rest/v1/rpc/departure_quotes', supabaseUrl), {
          method: 'POST',
          headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_tour: tour, p_adults: Number(adults), p_children: Number(children) }),
        });
        if (!quotes.ok) return new Response(null, { status: 502, headers: noStore });
        const body = JSON.stringify(await quotes.json());
        ctx?.waitUntil?.(
          cache?.put(
            cacheKey,
            new Response(body, {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${DEPARTURES_TTL_S}` },
            }),
          ) ?? Promise.resolve(),
        );
        return new Response(body, { headers: { ...noStore, 'Content-Type': 'application/json' } });
      } catch {
        return new Response(null, { status: 502, headers: noStore });
      }
    }
    if (['/api/admin/config', '/api/customer/config'].includes(pathname) && request.method === 'GET') {
      if (!supabaseUrl || !publishableKey) return new Response(null, { status: 503, headers: noStore });
      return Response.json(
        { url: supabaseUrl, key: publishableKey, turnstile: env.TURNSTILE_SITE_KEY || null },
        { headers: noStore },
      );
    }
    if (pathname === '/api/admin/tour-release' && request.method === 'POST') {
      const authorization = request.headers.get('authorization');
      if (!authorization?.startsWith('Bearer ')) return new Response(null, { status: 401, headers: noStore });
      if (!supabaseUrl || !publishableKey || !env.SIAM_RELEASE_TOKEN || !env.SIAM_RELEASE_REF) {
        return new Response(null, { status: 503, headers: noStore });
      }
      try {
        const access = await fetch(new URL('/rest/v1/rpc/can_manage_tours', supabaseUrl), {
          method: 'POST',
          headers: { apikey: publishableKey, authorization, 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (access.status >= 500) return new Response(null, { status: 502, headers: noStore });
        if (!access.ok || (await access.json()) !== true) return new Response(null, { status: 403, headers: noStore });
        const dispatch = await fetch(
          'https://api.github.com/repos/markpat04/Siam/actions/workflows/tour-staging.yml/dispatches',
          {
            method: 'POST',
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${env.SIAM_RELEASE_TOKEN}`,
              'Content-Type': 'application/json',
              'User-Agent': 'Siam-Tour-Admin',
            },
            body: JSON.stringify({ ref: env.SIAM_RELEASE_REF }),
          },
        );
        return new Response(null, { status: dispatch.ok ? 202 : 502, headers: noStore });
      } catch {
        return new Response(null, { status: 502, headers: noStore });
      }
    }
    if (pathname.startsWith('/api/admin/')) return new Response(null, { status: 404, headers: noStore });
    const asset = await env.ASSETS.fetch(request);
    if (
      pathname !== '/release.json' &&
      pathname !== '/sitemap.xml' &&
      !asset.headers.get('content-type')?.startsWith('text/html')
    )
      return asset;
    if (pathname === '/release.json' || privatePage.test(pathname) || asset.status !== 200) {
      const response = new Response(asset.body, asset);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }
    // Public pages revalidate on every visit, so a release shows up at once while repeat visits get a 304 and
    // back/forward navigation can use the bfcache. The assets binding sends no ETag for HTML, so derive one
    // from the page bytes. It is a weak ETag because Cloudflare drops strong ETags when it compresses HTML.
    const body = await asset.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
    const tag = `"${[...digest.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('')}"`;
    const headers = new Headers(asset.headers);
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('ETag', `W/${tag}`);
    const ifNoneMatch = request.headers.get('if-none-match') ?? '';
    if (ifNoneMatch.split(',').some(candidate => candidate.trim().replace(/^W\//, '') === tag)) {
      headers.delete('Content-Length');
      return new Response(null, { status: 304, headers });
    }
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
  }
}
