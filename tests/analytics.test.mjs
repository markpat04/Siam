import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsRoute } from '../workers/analytics.mjs';

const visitor_id = '80d7eea8-eae1-4e64-bf78-fb9f8cf8a02d';
const tour_id = '8469342c-5080-42e6-a531-d75052b0559a';
const env = { SIAM_SUPABASE_URL: 'https://example.supabase.co', SIAM_SUPABASE_SERVICE_ROLE_KEY: 'secret' };
const request = (body, method = 'POST') => new Request('https://siam.test/api/analytics/events', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('records only allowlisted, consented pseudonymous fields', async () => {
  const previous = globalThis.fetch;
  let row;
  globalThis.fetch = async (_url, init) => { row = JSON.parse(init.body); return new Response(null, { status: 201 }); };
  try {
    assert.equal((await analyticsRoute(request({ visitor_id, tour_id, event_type: 'impression', consent: true, email: 'private@example.com' }), env)).status, 204);
    assert.deepEqual(row, { visitor_id, event_type: 'impression', consent: true, tour_id, campaign: null, source: 'site' });
    assert.equal((await analyticsRoute(request({ visitor_id, event_type: 'purchase', consent: true }), env)).status, 400);
    assert.equal((await analyticsRoute(request({ visitor_id, event_type: 'search', consent: false }), env)).status, 400);
  } finally { globalThis.fetch = previous; }
});

test('deletion uses the visitor ID without exposing privileged credentials', async () => {
  const previous = globalThis.fetch;
  let payload;
  globalThis.fetch = async (url, init) => { payload = { url: String(url), body: JSON.parse(init.body) }; return new Response(null, { status: 204 }); };
  try {
    assert.equal((await analyticsRoute(request({ visitor_id }, 'DELETE'), env)).status, 204);
    assert.match(payload.url, /delete_analytics_visitor/);
    assert.deepEqual(payload.body, { p_visitor: visitor_id });
  } finally { globalThis.fetch = previous; }
});
