import { checkoutInput } from './checkout.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const types = new Set(['impression', 'tour_click', 'search', 'availability', 'messenger_click']);
const noStore = { 'Cache-Control': 'no-store' };
const MAX_BODY = 1024;

const int = (value, max) => value == null || (Number.isInteger(value) && value >= 0 && value <= max);
const pagePattern = /^\/[A-Za-z0-9/_.%-]{0,127}$/;

async function db(env, path, method, body, prefer = 'return=minimal') {
  const response = await fetch(new URL(`/rest/v1/${path}`, env.SIAM_SUPABASE_URL), {
    method,
    headers: {
      apikey: env.SIAM_SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SIAM_SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: prefer,
    },
    body: body && JSON.stringify(body),
  });
  return response;
}

export async function analyticsRoute(request, env) {
  const path = new URL(request.url).pathname;
  if (path !== '/api/analytics/events') return null;
  if (!env.SIAM_SUPABASE_URL || !env.SIAM_SUPABASE_SERVICE_ROLE_KEY)
    return new Response(null, { status: 503, headers: noStore });
  if (request.method !== 'POST' && request.method !== 'DELETE')
    return new Response(null, { status: 405, headers: { ...noStore, Allow: 'POST, DELETE' } });
  if (Number(request.headers.get('content-length')) > MAX_BODY)
    return new Response(null, { status: 413, headers: noStore });
  // Content-Length is optional (chunked bodies), so the limit is also enforced while the body streams in.
  const parsed = await checkoutInput(request, MAX_BODY);
  if (parsed.status) return new Response(null, { status: parsed.status, headers: noStore });
  const { input } = parsed;
  if (!uuid.test(input.visitor_id)) return new Response(null, { status: 400, headers: noStore });
  if (request.method === 'DELETE') {
    const result = await db(env, 'rpc/delete_analytics_visitor', 'POST', { p_visitor: input.visitor_id });
    return new Response(null, { status: result.ok ? 204 : 502, headers: noStore });
  }
  if (
    input.consent !== true ||
    !types.has(input.event_type) ||
    (input.tour_id != null && !uuid.test(input.tour_id)) ||
    (input.campaign != null && !/^[a-zA-Z0-9_-]{1,64}$/.test(input.campaign)) ||
    (input.source != null && !['site', 'campaign', 'messenger'].includes(input.source)) ||
    (input.event_id != null && !uuid.test(input.event_id)) ||
    !int(input.seq, 100000) ||
    !int(input.position, 999) ||
    !int(input.results, 1000) ||
    (input.page != null && (typeof input.page !== 'string' || !pagePattern.test(input.page)))
  )
    return new Response(null, { status: 400, headers: noStore });
  const row = {
    visitor_id: input.visitor_id,
    event_type: input.event_type,
    consent: true,
    tour_id: input.tour_id ?? null,
    campaign: input.campaign ?? null,
    source: input.source ?? 'site',
    event_id: input.event_id ?? null,
    seq: input.seq ?? null,
    page: input.page ?? null,
    position: input.position ?? null,
    results: input.results ?? null,
  };
  // A retried beacon carries the same event_id; the duplicate is ignored rather than counted twice.
  const result = await db(
    env,
    'analytics_events?on_conflict=event_id',
    'POST',
    row,
    'return=minimal,resolution=ignore-duplicates',
  );
  return new Response(null, { status: result.ok ? 204 : 502, headers: noStore });
}

export async function purgeAnalytics(env) {
  if (!env.SIAM_SUPABASE_URL || !env.SIAM_SUPABASE_SERVICE_ROLE_KEY) return;
  const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();
  const result = await db(env, `analytics_events?occurred_at=lt.${encodeURIComponent(cutoff)}`, 'DELETE');
  if (!result.ok) throw new Error('Analytics retention purge failed');
}
