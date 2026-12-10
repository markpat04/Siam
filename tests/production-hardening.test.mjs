import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../workers/admin.mjs';
import { passesTurnstile } from '../workers/turnstile.mjs';

const tour = '00000000-0000-4000-8000-000000000001';
const env = { SIAM_SUPABASE_URL: 'https://db.example', SIAM_SUPABASE_PUBLISHABLE_KEY: 'pk' };

test('every worker response carries security headers', async () => {
  const response = await worker.fetch(new Request(`https://siam.example/api/departures?tour=${tour}&adults=-1`), {});
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('departure quotes are read once from the database, then served from the edge cache', async t => {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async request => store.get(request.url)?.clone(),
      put: async (request, response) => void store.set(request.url, response),
    },
  };
  t.after(() => delete globalThis.caches);
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    reads += 1;
    return Response.json([{ id: 'departure' }]);
  });
  const pending = [];
  const ctx = { waitUntil: promise => pending.push(promise) };
  const url = `https://siam.example/api/departures?tour=${tour}&adults=2&children=0`;
  const first = await worker.fetch(new Request(url), env, ctx);
  await Promise.all(pending);
  const second = await worker.fetch(new Request(url), env, ctx);
  assert.deepEqual(await first.json(), [{ id: 'departure' }]);
  assert.deepEqual(await second.json(), [{ id: 'departure' }]);
  assert.equal(reads, 1);
  assert.equal(second.headers.get('cache-control'), 'no-store');
});

test('Turnstile is skipped without a secret and enforced with one', async t => {
  assert.equal(await passesTurnstile({}, undefined), true);
  assert.equal(await passesTurnstile({ TURNSTILE_SECRET_KEY: 's' }, undefined), false);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }));
  assert.equal(await passesTurnstile({ TURNSTILE_SECRET_KEY: 's' }, 'token'), true);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false }));
  assert.equal(await passesTurnstile({ TURNSTILE_SECRET_KEY: 's' }, 'token'), false);
});
