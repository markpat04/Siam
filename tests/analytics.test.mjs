import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticsRoute } from '../workers/analytics.mjs';

const visitor_id = '80d7eea8-eae1-4e64-bf78-fb9f8cf8a02d';
const tour_id = '8469342c-5080-42e6-a531-d75052b0559a';
const env = { SIAM_SUPABASE_URL: 'https://example.supabase.co', SIAM_SUPABASE_SERVICE_ROLE_KEY: 'secret' };
const request = (body, method = 'POST') =>
  new Request('https://siam.test/api/analytics/events', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('records only allowlisted, consented pseudonymous fields', async () => {
  const previous = globalThis.fetch;
  let row;
  globalThis.fetch = async (_url, init) => {
    row = JSON.parse(init.body);
    return new Response(null, { status: 201 });
  };
  try {
    assert.equal(
      (
        await analyticsRoute(
          request({ visitor_id, tour_id, event_type: 'impression', consent: true, email: 'private@example.com' }),
          env,
        )
      ).status,
      204,
    );
    assert.deepEqual(row, {
      visitor_id,
      event_type: 'impression',
      consent: true,
      tour_id,
      campaign: null,
      source: 'site',
      event_id: null,
      seq: null,
      page: null,
      position: null,
      results: null,
    });
    assert.equal(
      (await analyticsRoute(request({ visitor_id, event_type: 'purchase', consent: true }), env)).status,
      400,
    );
    assert.equal(
      (await analyticsRoute(request({ visitor_id, event_type: 'search', consent: false }), env)).status,
      400,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('deletion uses the visitor ID without exposing privileged credentials', async () => {
  const previous = globalThis.fetch;
  let payload;
  globalThis.fetch = async (url, init) => {
    payload = { url: String(url), body: JSON.parse(init.body) };
    return new Response(null, { status: 204 });
  };
  try {
    assert.equal((await analyticsRoute(request({ visitor_id }, 'DELETE'), env)).status, 204);
    assert.match(payload.url, /delete_analytics_visitor/);
    assert.deepEqual(payload.body, { p_visitor: visitor_id });
  } finally {
    globalThis.fetch = previous;
  }
});

test('records recommendation context idempotently by client event id', async () => {
  const previous = globalThis.fetch;
  let call;
  globalThis.fetch = async (url, init) => {
    call = { url: String(url), prefer: init.headers.Prefer, row: JSON.parse(init.body) };
    return new Response(null, { status: 201 });
  };
  const event_id = 'f3b1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  try {
    const ok = await analyticsRoute(
      request({
        visitor_id,
        tour_id,
        event_id,
        seq: 3,
        page: '/en/tours/',
        position: 2,
        event_type: 'tour_click',
        consent: true,
      }),
      env,
    );
    assert.equal(ok.status, 204);
    assert.match(call.url, /on_conflict=event_id/);
    assert.match(call.prefer, /resolution=ignore-duplicates/);
    assert.deepEqual(call.row, {
      visitor_id,
      event_type: 'tour_click',
      consent: true,
      tour_id,
      campaign: null,
      source: 'site',
      event_id,
      seq: 3,
      page: '/en/tours/',
      position: 2,
      results: null,
    });
    for (const bad of [
      { event_id: 'nope' },
      { seq: -1 },
      { position: 1.5 },
      { position: 1000 },
      { results: '3' },
      { page: 'https://evil.test/' },
      { page: '/a?email=x@y.z' },
    ])
      assert.equal(
        (await analyticsRoute(request({ visitor_id, event_type: 'impression', consent: true, ...bad }), env)).status,
        400,
        JSON.stringify(bad),
      );
  } finally {
    globalThis.fetch = previous;
  }
});

test('upstream failure surfaces as 502 instead of silently dropping', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 500 });
  try {
    assert.equal((await analyticsRoute(request({ visitor_id, event_type: 'search', consent: true }), env)).status, 502);
  } finally {
    globalThis.fetch = previous;
  }
});
