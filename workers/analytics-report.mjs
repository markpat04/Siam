const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const encode = value => b64url(new TextEncoder().encode(JSON.stringify(value)));
export async function googleAccessToken(env) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) return null;
  const pem = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const raw = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', raw, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const claim = { iss: env.GOOGLE_SERVICE_ACCOUNT_EMAIL, scope: 'https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 };
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claim)}`;
  const signature = b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))));
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` });
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) throw new Error(`Google OAuth returned ${response.status}`);
  const data = await response.json();
  if (typeof data.access_token !== 'string') throw new Error('Google OAuth returned no access token');
  return data.access_token;
}
async function google(url, token, body) {
  const result = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!result.ok) throw new Error(`Google API returned ${result.status}`);
  return result.json();
}
/** Impressions, clicks and click-through rate per recommendation slot. */
export function recommendationSlots(rows) {
  const slots = new Map();
  for (const row of rows) {
    if (row.position == null || (row.event_type !== 'impression' && row.event_type !== 'tour_click')) continue;
    const slot = slots.get(row.position) ?? { position: row.position, impressions: 0, clicks: 0 };
    if (row.event_type === 'impression') slot.impressions++; else slot.clicks++;
    slots.set(row.position, slot);
  }
  return [...slots.values()].sort((a, b) => a.position - b.position)
    .map(slot => ({ ...slot, ctr: slot.impressions ? Math.round(slot.clicks / slot.impressions * 1000) / 1000 : null }));
}
export async function analyticsReportRoute(request, env) {
  if (new URL(request.url).pathname !== '/api/admin/analytics') return null;
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ') || !env.SIAM_SUPABASE_URL || !env.SIAM_SUPABASE_PUBLISHABLE_KEY || !env.SIAM_SUPABASE_SERVICE_ROLE_KEY)
    return new Response(null, { status: 401, headers });
  const access = await fetch(new URL('/rest/v1/rpc/can_manage_tours', env.SIAM_SUPABASE_URL), { method: 'POST', headers: { apikey: env.SIAM_SUPABASE_PUBLISHABLE_KEY, authorization, 'Content-Type': 'application/json' }, body: '{}' });
  if (!access.ok || await access.json() !== true) return new Response(null, { status: 403, headers });
  const now = new Date().toISOString();
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const events = await fetch(new URL(`/rest/v1/analytics_events?select=event_type,occurred_at,tour_id,source,campaign,position&occurred_at=gte.${encodeURIComponent(since)}&order=occurred_at.desc&limit=10000`, env.SIAM_SUPABASE_URL), { headers: { apikey: env.SIAM_SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SIAM_SUPABASE_SERVICE_ROLE_KEY}` } });
  if (!events.ok) return new Response(null, { status: 502, headers });
  const rows = await events.json();
  const funnel = Object.fromEntries(['impression','tour_click','search','availability','messenger_click','purchase','refund'].map(type => [type, rows.filter(row => row.event_type === type).length]));
  const report = { refreshed_at: now, window_start: since, funnel, recommendations: recommendationSlots(rows), event_limit_reached: rows.length === 10000,
    ga4: { status: 'unconfigured' }, search_console: { status: 'unconfigured' } };
  let token = null;
  try { token = await googleAccessToken(env); }
  catch (error) {
    report.ga4 = { status: 'error', message: error.message };
    report.search_console = { status: 'error', message: error.message };
  }
  if (token && env.GA4_PROPERTY_ID) {
    try {
      report.ga4 = { status: 'ok', refreshed_at: now, data: await google(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(env.GA4_PROPERTY_ID)}:runReport`, token, { dateRanges: [{ startDate: '30daysAgo', endDate: 'today' }], dimensions: [{ name: 'date' }], metrics: [{ name: 'sessions' }, { name: 'keyEvents' }] }) };
    } catch (error) { report.ga4 = { status: 'error', message: error.message }; }
  }
  if (token && env.SEARCH_CONSOLE_SITE_URL) {
    try {
      report.search_console = { status: 'ok', refreshed_at: now, data: await google(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(env.SEARCH_CONSOLE_SITE_URL)}/searchAnalytics/query`, token, { startDate: since.slice(0, 10), endDate: now.slice(0, 10), dimensions: ['date'], rowLimit: 1000 }) };
    } catch (error) { report.search_console = { status: 'error', message: error.message }; }
  }
  return Response.json(report, { headers });
}
