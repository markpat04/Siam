import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutRoute, clearSoldOutCache } from '../workers/checkout.mjs';

const id = '00000000-0000-4000-8000-000000000001';
const user = { id, email: 'customer@example.test', email_confirmed_at: '2026-11-28T00:00:00Z', is_anonymous: false };
const env = {
  SIAM_SUPABASE_URL: 'https://db.test',
  SIAM_SUPABASE_PUBLISHABLE_KEY: 'public',
  SIAM_SUPABASE_SECRET_KEY: 'secret',
  STRIPE_SECRET_KEY: 'sandbox',
  SIAM_PUBLIC_ORIGIN: 'https://siam.test',
};
const selection = { departure: id, request_key: id, adults: 1, children: 0 };
function request(path = '/api/checkout', body = JSON.stringify(selection)) {
  return new Request(`https://siam.test${path}`, {
    method: path === '/api/checkout' ? 'POST' : 'GET',
    headers: { authorization: 'Bearer session' },
    ...(path === '/api/checkout' ? { body } : {}),
  });
}

test('checkout and booking reads reject unconfirmed, anonymous, and malformed auth users before privileged calls', async () => {
  const original = globalThis.fetch;
  try {
    for (const account of [
      null,
      {},
      { ...user, email_confirmed_at: null },
      { ...user, email_confirmed_at: 'invalid' },
      { ...user, email: '' },
      { ...user, is_anonymous: true },
      { ...user, is_anonymous: undefined },
    ]) {
      let calls = 0;
      globalThis.fetch = async url => {
        calls++;
        assert.equal(new URL(url).pathname, '/auth/v1/user');
        return Response.json(account);
      };
      for (const path of ['/api/checkout', `/api/bookings/${id}`]) {
        const response = await checkoutRoute(request(path), env, {});
        assert.equal(response.status, 403);
      }
      assert.equal(calls, 2);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test('verified customer read scopes the service query to the authenticated owner', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      if (new URL(url).pathname === '/auth/v1/user') return Response.json(user);
      assert.equal(new URL(url).searchParams.get('customer_id'), `eq.${id}`);
      return Response.json([{ id, state: 'held' }]);
    };
    assert.equal((await checkoutRoute(request(`/api/bookings/${id}`), env, {})).status, 200);
  } finally {
    globalThis.fetch = original;
  }
});

test('invalid or oversized checkout JSON returns client errors before inventory and Stripe', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      assert.equal(new URL(url).pathname, '/auth/v1/user');
      return Response.json(user);
    };
    for (const body of ['null', '[]', '{', JSON.stringify({ ...selection, locale: 'invalid' })])
      assert.equal((await checkoutRoute(request('/api/checkout', body), env, {})).status, 400);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(3000));
        controller.enqueue(new Uint8Array(3000));
        controller.close();
      },
    });
    const oversized = new Request('https://siam.test/api/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer session' },
      body: stream,
      duplex: 'half',
    });
    assert.equal((await checkoutRoute(oversized, env, {})).status, 413);
  } finally {
    globalThis.fetch = original;
  }
});

test('shared checkout rate limit denies attempts before holds or Stripe requests', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      if (new URL(url).pathname === '/auth/v1/user') return Response.json(user);
      assert.equal(new URL(url).pathname, '/rest/v1/rpc/checkout_hold');
      assert.equal(JSON.parse(options.body).p_customer, id);
      return Response.json({ status: 'limited' });
    };
    const response = await checkoutRoute(request(), env, {});
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), '60');
  } finally {
    globalThis.fetch = original;
  }
});

test('verified customer checkout consumes shared limit before reserving inventory and returns the open session', async () => {
  const original = globalThis.fetch;
  const calls = [];
  const holdUntil = new Date(Date.now() + 1800000).toISOString();
  try {
    globalThis.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === '/auth/v1/user') return Response.json(user);
      if (path.endsWith('/checkout_hold')) {
        assert.equal(JSON.parse(options.body).p_customer, user.id);
        return Response.json({
          status: 'ok',
          booking: { id, stripe_session_id: 'cs_test', hold_until: holdUntil, amount_satang: 150050, currency: 'thb' },
        });
      }
      assert.equal(path, '/v1/checkout/sessions/cs_test');
      return Response.json({
        id: 'cs_test',
        mode: 'payment',
        client_reference_id: id,
        metadata: { booking_id: id },
        amount_total: 150050,
        currency: 'thb',
        status: 'open',
        url: 'https://checkout.stripe.com/test',
      });
    };
    const response = await checkoutRoute(request(), env, {});
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      booking_id: id,
      url: 'https://checkout.stripe.com/test',
      hold_until: holdUntil,
    });
    assert.deepEqual(calls, ['/auth/v1/user', '/rest/v1/rpc/checkout_hold', '/v1/checkout/sessions/cs_test']);
  } finally {
    globalThis.fetch = original;
  }
});

test('sold-out departure is cached briefly so repeat checkouts skip auth and the database', async () => {
  const original = globalThis.fetch;
  const calls = [];
  clearSoldOutCache();
  try {
    globalThis.fetch = async url => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === '/auth/v1/user') return Response.json(user);
      assert.equal(path, '/rest/v1/rpc/checkout_hold');
      return Response.json({ status: 'error', message: 'Departure unavailable' });
    };
    assert.equal((await checkoutRoute(request(), env, {})).status, 503);
    const cached = await checkoutRoute(request(), env, {});
    assert.equal(cached.status, 503);
    assert.match(cached.headers.get('Server-Timing') ?? '', /soldout/);
    assert.deepEqual(calls, ['/auth/v1/user', '/rest/v1/rpc/checkout_hold']);
  } finally {
    globalThis.fetch = original;
    clearSoldOutCache();
  }
});
