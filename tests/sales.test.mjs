import assert from 'node:assert/strict';
import test from 'node:test';
import { ledgerEntry, salesRoute } from '../workers/sales.mjs';

test('balance transaction preserves separate gross, fee and net', () => {
  const row = ledgerEntry(
    { id: 'txn_1', amount: -2500, fee: 0, net: -2500, currency: 'thb', created: 1700000000 },
    'refund',
    'booking',
  );
  assert.equal(row.amount_satang, -2500);
  assert.equal(row.fee_satang, 0);
  assert.equal(row.net_satang, -2500);
  assert.throws(() =>
    ledgerEntry(
      { id: 'txn_1', amount: 100, fee: 3, net: 100, currency: 'thb', created: 1700000000 },
      'payment',
      'booking',
    ),
  );
});

test('sales requires staff bearer and validates private departure filter', async () => {
  const env = { SIAM_SUPABASE_URL: 'https://example.supabase.co', SIAM_SUPABASE_PUBLISHABLE_KEY: 'key' };
  assert.equal((await salesRoute(new Request('https://test/api/admin/sales'), env)).status, 401);
  assert.equal(
    (
      await salesRoute(
        new Request('https://test/api/admin/sales?departure=bad', { headers: { authorization: 'Bearer token' } }),
        env,
      )
    ).status,
    400,
  );
  const previous = globalThis.fetch;
  globalThis.fetch = async request =>
    String(request).includes('can_manage_tours') ? Response.json(false) : Response.json([]);
  try {
    assert.equal(
      (
        await salesRoute(
          new Request('https://test/api/admin/sales?departure=private', { headers: { authorization: 'Bearer token' } }),
          env,
        )
      ).status,
      403,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('cron reconciles only a bounded batch of unreconciled bookings and one unsettled payout', async () => {
  const { reconcileSales, SALES_BATCH } = await import('../workers/sales.mjs');
  const env = {
    SIAM_SUPABASE_URL: 'https://db.test',
    SIAM_SUPABASE_SECRET_KEY: 'sb_secret_x',
    STRIPE_SECRET_KEY: 'sk_test_x',
  };
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    url = String(url);
    calls.push({ url, method: options.method ?? 'GET' });
    if (url.includes('sales_pending_bookings')) return Response.json([]);
    if (url.includes('/v1/payouts'))
      return Response.json({
        data: [
          { id: 'po_done', currency: 'thb', amount: 100, status: 'paid', arrival_date: 1 },
          { id: 'po_new', currency: 'thb', amount: 200, status: 'paid', arrival_date: 2 },
        ],
      });
    if (url.includes('sales_payouts?select')) return Response.json([{ stripe_payout_id: 'po_done', status: 'paid' }]);
    if (url.includes('/v1/balance_transactions'))
      return Response.json({
        data: [
          { id: 'txn_a', type: 'charge' },
          { id: 'txn_b', type: 'refund' },
          { id: 'txn_c', type: 'payout' },
        ],
        has_more: false,
      });
    return new Response(null, { status: 201 });
  };
  try {
    await reconcileSales(env);
  } finally {
    globalThis.fetch = previous;
  }
  assert.ok(SALES_BATCH <= 5);
  assert.match(calls[0].url, new RegExp(`sales_pending_bookings.*limit=${SALES_BATCH}`));
  assert.ok(
    calls.every(c => !c.url.includes('po_done')),
    'settled payout is skipped',
  );
  const patches = calls.filter(c => c.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.match(decodeURIComponent(patches[0].url), /in\.\(txn_a,txn_b\)/);
  assert.ok(calls.length <= 8, `subrequests ${calls.length}`);
});
