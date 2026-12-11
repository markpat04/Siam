import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../workers/admin.mjs';

test('cancellation requires authentication before reading booking data', async () => {
  const response = await worker.fetch(
    new Request('https://siam.test/api/bookings/00000000-0000-4000-8000-000000000001/cancellation', {
      method: 'POST',
      body: '{}',
    }),
    {},
  );
  assert.equal(response.status, 401);
});

import { reconcileRefunds, refundRoute } from '../workers/refunds.mjs';

const env = {
  SIAM_SUPABASE_URL: 'https://db.test',
  SIAM_SUPABASE_PUBLISHABLE_KEY: 'public',
  SIAM_SUPABASE_SECRET_KEY: 'secret',
  SIAM_STRIPE_SECRET_KEY: 'sk_test',
  SIAM_PUBLIC_ORIGIN: 'https://siam.test',
  SIAM_STRIPE_WEBHOOK_SECRET: 'whsec_test',
};
const id = '00000000-0000-4000-8000-000000000001';
test('owner cancellation forwards verified bearer and ignores a forged customer identity', async () => {
  const original = fetch;
  let call;
  globalThis.fetch = async (url, options) => {
    call = { url: String(url), options };
    return Response.json({ id });
  };
  try {
    const r = await refundRoute(
      new Request(`https://siam.test/api/bookings/${id}/cancellation`, {
        method: 'POST',
        headers: { Authorization: 'Bearer customer' },
        body: JSON.stringify({ reason: 'Please cancel', customer_id: 'other' }),
      }),
      env,
    );
    assert.equal(r.status, 202);
    assert.equal(call.options.headers.authorization, 'Bearer customer');
    assert.deepEqual(JSON.parse(call.options.body), { p_booking: id, p_reason: 'Please cancel' });
  } finally {
    globalThis.fetch = original;
  }
});
test('ordinary staff denial never contacts Stripe', async () => {
  const original = fetch;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    return new Response(null, { status: 403 });
  };
  try {
    const r = await refundRoute(
      new Request(`https://siam.test/api/admin/bookings/${id}/refunds`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ordinary-staff' },
        body: JSON.stringify({ reason: 'Cancel', request_key: id, amount_satang: 500, organizer: false }),
      }),
      env,
    );
    assert.equal(r.status, 403);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('approve_booking_refund'));
  } finally {
    globalThis.fetch = original;
  }
});
test('ambiguous Stripe submission retains durable reservation and retries identical amount and identity', async () => {
  const original = fetch;
  const sends = [];
  const settlements = [];
  const reservation = {
    id,
    booking_id: id,
    status: 'reserved',
    payment_intent_id: 'pi_test',
    amount_satang: 600,
    created_at: new Date().toISOString(),
  };
  let fail = true;
  globalThis.fetch = async (url, options) => {
    const path = String(url);
    if (path.includes('booking_refunds?')) return Response.json([reservation]);
    if (path === 'https://api.stripe.com/v1/refunds') {
      sends.push(options);
      if (fail) {
        fail = false;
        throw new Error('timeout');
      }
      return Response.json({ id: 're_test' });
    }
    if (path.endsWith('refunds/re_test'))
      return Response.json({
        id: 're_test',
        payment_intent: 'pi_test',
        amount: 600,
        currency: 'thb',
        status: 'pending',
        metadata: { siam_refund_id: id },
      });
    if (path.includes('settle_booking_refund')) {
      settlements.push(JSON.parse(options.body));
      return Response.json({});
    }
    throw new Error(path);
  };
  try {
    await reconcileRefunds(env);
    assert.equal(settlements.length, 0);
    await reconcileRefunds(env);
    assert.equal(sends.length, 2);
    assert.equal(sends[0].body, sends[1].body);
    assert.equal(sends[0].headers['Idempotency-Key'], sends[1].headers['Idempotency-Key']);
    assert.equal(settlements[0].p_status, 'pending');
    assert.equal(settlements[0].p_amount, 600);
  } finally {
    globalThis.fetch = original;
  }
});
test('signed refund webhook persists receipt then reconciles current Stripe status instead of stale event status', async () => {
  const original = fetch;
  const calls = [];
  let work;
  const event = { id: 'evt_refund', type: 'refund.updated', data: { object: { id: 're_test', status: 'pending' } } };
  const raw = JSON.stringify(event),
    now = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('whsec_test'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${now}.${raw}`));
  const signature = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options?.body });
    if (String(url).includes('refunds/re_test'))
      return Response.json({
        id: 're_test',
        payment_intent: 'pi_test',
        amount: 600,
        currency: 'thb',
        status: 'succeeded',
        metadata: { siam_refund_id: id },
      });
    return Response.json({});
  };
  try {
    const request = body =>
      new Request('https://siam.test/api/stripe/webhook', {
        method: 'POST',
        headers: { 'stripe-signature': `t=${now},v1=${signature}` },
        body,
      });
    assert.equal(
      (
        await worker.fetch(request(`${raw} `), env, {
          waitUntil: p => {
            work = p;
          },
        })
      ).status,
      400,
    );
    assert.equal(calls.length, 0);
    assert.equal(
      (
        await worker.fetch(request(raw), env, {
          waitUntil: p => {
            work = p;
          },
        })
      ).status,
      200,
    );
    await work;
    assert.ok(calls[0].url.includes('stripe_events?on_conflict=id'));
    const settle = calls.find(c => c.url.includes('settle_booking_refund'));
    assert.equal(JSON.parse(settle.body).p_status, 'succeeded');
  } finally {
    globalThis.fetch = original;
  }
});
