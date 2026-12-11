import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticsReportRoute, googleAccessToken } from '../workers/analytics-report.mjs';

const env = {
  SIAM_SUPABASE_URL: 'https://example.supabase.co',
  SIAM_SUPABASE_PUBLISHABLE_KEY: 'public',
  SIAM_SUPABASE_SERVICE_ROLE_KEY: 'secret',
};
test('report rejects anonymous and nonstaff callers before reading events', async () => {
  assert.equal((await analyticsReportRoute(new Request('https://siam.test/api/admin/analytics'), env)).status, 401);
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json(false);
  };
  try {
    const result = await analyticsReportRoute(
      new Request('https://siam.test/api/admin/analytics', { headers: { Authorization: 'Bearer user' } }),
      env,
    );
    assert.equal(result.status, 403);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test('report timestamps first-party counts and labels unconfigured Google sources', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async url =>
    String(url).includes('can_manage_tours')
      ? Response.json(true)
      : Response.json([{ event_type: 'impression' }, { event_type: 'messenger_click' }]);
  try {
    const result = await analyticsReportRoute(
      new Request('https://siam.test/api/admin/analytics', { headers: { Authorization: 'Bearer staff' } }),
      env,
    );
    const report = await result.json();
    assert.equal(report.funnel.impression, 1);
    assert.equal(report.funnel.messenger_click, 1);
    assert.equal(report.ga4.status, 'unconfigured');
    assert.ok(report.refreshed_at);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Google service account signs a fresh token assertion', async () => {
  const keys = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString('base64')}\n-----END PRIVATE KEY-----`;
  const previous = globalThis.fetch;
  let assertion;
  globalThis.fetch = async (_url, init) => {
    assertion = new URLSearchParams(init.body).get('assertion');
    return Response.json({ access_token: 'fresh-token' });
  };
  try {
    assert.equal(
      await googleAccessToken({
        GOOGLE_SERVICE_ACCOUNT_EMAIL: 'analytics@example.test',
        GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: pem,
      }),
      'fresh-token',
    );
    const [header, claims, signature] = assertion.split('.');
    assert.equal(JSON.parse(Buffer.from(claims, 'base64url').toString()).iss, 'analytics@example.test');
    assert.equal(JSON.parse(Buffer.from(header, 'base64url').toString()).alg, 'RS256');
    assert.equal(
      await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        keys.publicKey,
        Buffer.from(signature, 'base64url'),
        new TextEncoder().encode(`${header}.${claims}`),
      ),
      true,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('recommendation slots report impressions, clicks and CTR by position', async () => {
  const { recommendationSlots } = await import('../workers/analytics-report.mjs');
  const rows = [
    { event_type: 'impression', page: '/', position: 1 },
    { event_type: 'impression', page: '/', position: 0 },
    { event_type: 'impression', page: '/', position: 0 },
    { event_type: 'tour_click', page: '/', position: 0 },
    { event_type: 'impression', page: '/tours', position: 0 },
    { event_type: 'search', position: null },
    { event_type: 'impression', position: null },
  ];
  assert.deepEqual(recommendationSlots(rows), [
    { page: '/', position: 0, impressions: 2, clicks: 1, ctr: 0.5 },
    { page: '/', position: 1, impressions: 1, clicks: 0, ctr: 0 },
    { page: '/tours', position: 0, impressions: 1, clicks: 0, ctr: 0 },
  ]);
});
