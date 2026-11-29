import test from 'node:test';
import assert from 'node:assert/strict';
import { ledgerEntry, salesRoute } from '../workers/sales.mjs';

test('balance transaction preserves separate gross, fee and net', () => {
  const row = ledgerEntry({ id: 'txn_1', amount: -2500, fee: 0, net: -2500, currency: 'thb', created: 1700000000 }, 'refund', 'booking');
  assert.equal(row.amount_satang, -2500);
  assert.equal(row.fee_satang, 0);
  assert.equal(row.net_satang, -2500);
  assert.throws(() => ledgerEntry({ id: 'txn_1', amount: 100, fee: 3, net: 100, currency: 'thb', created: 1700000000 }, 'payment', 'booking'));
});

test('sales requires staff bearer and validates private departure filter', async () => {
  const env = { SIAM_SUPABASE_URL: 'https://example.supabase.co', SIAM_SUPABASE_PUBLISHABLE_KEY: 'key' };
  assert.equal((await salesRoute(new Request('https://test/api/admin/sales'), env)).status, 401);
  assert.equal((await salesRoute(new Request('https://test/api/admin/sales?departure=bad', { headers: { authorization: 'Bearer token' } }), env)).status, 400);
  const previous = globalThis.fetch;
  globalThis.fetch = async request => String(request).includes('can_manage_tours') ? Response.json(false) : Response.json([]);
  try { assert.equal((await salesRoute(new Request('https://test/api/admin/sales?departure=private', { headers: { authorization: 'Bearer token' } }), env)).status, 403); }
  finally { globalThis.fetch = previous; }
});
