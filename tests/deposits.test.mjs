import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  depositCatalog as buildCatalog,
  confirmHours,
  depositCapacity,
  depositPercent,
  depositQuote,
} from '../src/lib/deposit.mjs';
import { confirmationMessage } from '../workers/bookings.mjs';
import { depositRoute, depositSelection } from '../workers/deposits.mjs';

const today = '2027-01-01';
const period = {
  code: 'P1',
  start: '2027-02-01',
  end: '2027-02-05',
  status: 'AVAILABLE',
  available: 8,
  adultPrice: 19999.5,
};

test('deposit is 30% by default, rounded up to whole baht, never above the total', () => {
  assert.equal(depositPercent(undefined), 30);
  assert.equal(depositPercent('150'), 30);
  assert.equal(depositPercent('50'), 50);
  assert.equal(confirmHours(undefined), 24);
  assert.deepEqual(depositQuote(period, 2, 30, today), {
    total_satang: 3999900,
    deposit_satang: 1200000,
    balance_satang: 2799900,
  });
  assert.equal(depositQuote(period, 1, 100, today).balance_satang, 0);
});

test('deposits refuse sold-out, unpriced, imminent and oversized selections', () => {
  assert.equal(depositCapacity(period, today), 8);
  assert.equal(depositCapacity({ ...period, available: 50 }, today), 20);
  for (const patch of [
    { status: 'FULL' },
    { available: 0 },
    { adultPrice: null },
    { adultPrice: 0 },
    { start: '2027-01-03' },
  ])
    assert.equal(depositQuote({ ...period, ...patch }, 1, 30, today), null);
  assert.equal(depositQuote(period, 9, 30, today), null);
  assert.equal(depositQuote(period, 0, 30, today), null);
  assert.equal(depositQuote(period, 1.5, 30, today), null);
});

const catalog = buildCatalog([{ code: 'T1', name: 'ทัวร์ญี่ปุ่น', periods: [period] }], { percent: '30', hours: '12' });

test('the Worker prices from the deployed catalog and ignores any client price', () => {
  const input = {
    tour: 'T1',
    period: 'P1',
    travellers: 2,
    request_key: crypto.randomUUID(),
    locale: 'th',
    amount: 1,
    price: 1,
  };
  const selection = depositSelection(catalog, input, ' Guest@Example.com ', today);
  assert.equal(selection.amount, 1200000);
  assert.equal(selection.snapshot.customer_email, 'guest@example.com');
  assert.equal(selection.snapshot.deposit.confirm_hours, 12);
  assert.equal(selection.snapshot.deposit.total_satang, 3999900);
  for (const patch of [
    { tour: 'NOPE' },
    { period: 'P9' },
    { tour: '__proto__' },
    { travellers: 99 },
    { request_key: 'x' },
    { locale: 'fr' },
  ])
    assert.equal(depositSelection(catalog, { ...input, ...patch }, 'a@b.co', today), null);
});

test('deposit route rejects unauthenticated and unknown methods before pricing', async () => {
  const env = {
    SIAM_SUPABASE_URL: 'https://db.invalid',
    SIAM_SUPABASE_SECRET_KEY: 'sb_secret_x',
    STRIPE_SECRET_KEY: 'sk_test',
    SIAM_PUBLIC_ORIGIN: 'https://siam.test',
  };
  assert.equal(await depositRoute(new Request('https://siam.test/api/checkout'), env), null);
  assert.equal((await depositRoute(new Request('https://siam.test/api/itravels/deposit'), env)).status, 405);
  assert.equal(
    (await depositRoute(new Request('https://siam.test/api/itravels/deposit', { method: 'POST', body: '{}' }), env))
      .status,
    401,
  );
});

test('deposit confirmation email promises the phone check and full refund', () => {
  const message = confirmationMessage({
    id: 'b',
    currency: 'thb',
    amount_satang: 1200000,
    snapshot: {
      locale: 'th',
      travel_date: period.start,
      tour: { th: { title: 'ทัวร์' } },
      deposit: { confirm_hours: 24 },
    },
  });
  assert.match(message.subject, /มัดจำ/);
  assert.match(message.text, /24 ชั่วโมง/);
  assert.match(message.text, /คืนเงินมัดจำเต็มจำนวน/);
});

const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
const migrations = new URL('../supabase/migrations/', import.meta.url);
for (const name of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(name, migrations), 'utf8'));
const customer = '00000000-0000-4000-8000-0000000000c1';
async function claims(role) {
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({
      sub: '00000000-0000-4000-8000-0000000000a1',
      aal: 'aal2',
      app_metadata: { siam_role: 'staff', siam_refund: role === 'refund' },
    }),
  ]);
}
async function hold(key, travellers = 2) {
  const selection = depositSelection(
    catalog,
    { tour: 'T1', period: 'P1', travellers, request_key: key, locale: 'th' },
    'guest@example.com',
    today,
  );
  return (
    await db.query('select * from public.hold_itravels_deposit($1,$2,$3,$4,$5,$6)', [
      customer,
      key,
      travellers,
      'th',
      selection.amount,
      selection.snapshot,
    ])
  ).rows[0];
}
async function pay(id) {
  await db.query('select public.settle_booking($1,$2,$3,$4)', [id, `cs_${id}`, `pi_${id}`, 'paid']);
}

test('a deposit hold is idempotent, holds no Siam inventory and settles as awaiting confirmation', async () => {
  const key = '00000000-0000-4000-8000-0000000000d1';
  const first = await hold(key);
  assert.equal(Number(first.amount_satang), 1200000);
  assert.equal(first.departure_id, null);
  assert.equal(first.supplier_status, 'awaiting_supplier_confirmation');
  assert.equal(first.snapshot.channel, 'itravels_deposit');
  assert.equal((await hold(key)).id, first.id);
  await assert.rejects(hold(key, 3), /different selection/);
  await assert.rejects(
    db.query('select public.hold_itravels_deposit($1,gen_random_uuid(),1,$2,1,$3)', [customer, 'th', first.snapshot]),
    /Invalid deposit/,
  );
  await pay(first.id);
  const paid = (await db.query('select * from bookings where id=$1', [first.id])).rows[0];
  assert.equal(paid.state, 'confirmed');
  assert.equal(paid.supplier_status, 'awaiting_supplier_confirmation');
});

test('staff confirm seats; only refund staff can mark unavailable, which reserves a full refund', async () => {
  const confirmed = await hold('00000000-0000-4000-8000-0000000000d2');
  const full = await hold('00000000-0000-4000-8000-0000000000d3', 1);
  await assert.rejects(
    db.query('select public.confirm_itravels_deposit($1,$2)', [confirmed.id, 'note']),
    /MFA staff|Paid deposit/,
  );
  await pay(confirmed.id);
  await pay(full.id);
  await claims('staff');
  await assert.rejects(db.query('select public.confirm_itravels_deposit($1,$2)', [confirmed.id, ' ']), /note required/);
  const ok = (await db.query('select * from public.confirm_itravels_deposit($1,$2)', [confirmed.id, 'Khun A 10:00']))
    .rows[0];
  assert.equal(ok.supplier_status, 'supplier_confirmed');
  assert.equal(
    (await db.query('select * from public.confirm_itravels_deposit($1,$2)', [confirmed.id, 'again'])).rows[0]
      .supplier_note,
    'Khun A 10:00',
  );
  const key = '00000000-0000-4000-8000-0000000000e1';
  await assert.rejects(
    db.query('select public.mark_itravels_deposit_unavailable($1,$2,$3)', [full.id, key, 'Full']),
    /Refund authority/,
  );
  await claims('refund');
  await assert.rejects(
    db.query('select public.mark_itravels_deposit_unavailable($1,$2,$3)', [confirmed.id, key, 'Full']),
    /awaiting confirmation/,
  );
  const refund = (
    await db.query('select * from public.mark_itravels_deposit_unavailable($1,$2,$3)', [full.id, key, 'Supplier full'])
  ).rows[0];
  assert.equal(Number(refund.amount_satang), 600000);
  assert.equal(refund.status, 'reserved');
  assert.equal(
    (
      await db.query('select * from public.mark_itravels_deposit_unavailable($1,$2,$3)', [
        full.id,
        key,
        'Supplier full',
      ])
    ).rows[0].id,
    refund.id,
  );
  const row = (await db.query('select supplier_status, cancelled_at from bookings where id=$1', [full.id])).rows[0];
  assert.equal(row.supplier_status, 'supplier_unavailable');
  assert.ok(row.cancelled_at);
  await assert.rejects(db.query('select public.confirm_itravels_deposit($1,$2)', [full.id, 'late']), /Paid deposit/);
});
