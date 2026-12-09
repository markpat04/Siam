import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
const migrations = new URL('../supabase/migrations/', import.meta.url);
for (const name of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(name, migrations), 'utf8'));
const owner = '00000000-0000-4000-8000-000000000001';
const booking = '00000000-0000-4000-8000-000000000002';
async function claims(role = 'staff', aal = 'aal2', sub = owner) {
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({
      sub,
      aal,
      app_metadata: { siam_role: role === 'refund_staff' ? 'staff' : role, siam_refund: role === 'refund_staff' },
      email: 'owner@example.com',
      email_verified: true,
    }),
  ]);
}
test('refund authority is separate from ordinary staff and requires MFA', async () => {
  await claims();
  assert.equal((await db.query('select public.can_refund_bookings() as allowed')).rows[0].allowed, false);
  await claims('refund_staff', 'aal1');
  assert.equal((await db.query('select public.can_refund_bookings() as allowed')).rows[0].allowed, false);
  await claims('refund_staff');
  assert.equal((await db.query('select public.can_refund_bookings() as allowed')).rows[0].allowed, true);
});
await claims('refund_staff');
await db.exec(`insert into public.tours(id,slug) values('00000000-0000-4000-8000-000000000010','refund-fixture');
insert into public.departures(id,tour_id,travel_date,capacity,committed_seats,adult_satang,child_satang)
values('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000010','2027-01-01',2,2,500,0);
insert into public.bookings(id,customer_id,request_key,departure_id,adults,children,quantity,amount_satang,state,stripe_payment_intent_id,snapshot)
values('${booking}','${owner}',gen_random_uuid(),'00000000-0000-4000-8000-000000000011',2,0,2,1000,'confirmed','pi_refund','{"cancellation":"24 hours","terms_version":1}');`);
test('owner request, partial approval, failed settlement and duplicate events preserve inventory and available money', async () => {
  await claims('customer', 'aal1', '00000000-0000-4000-8000-000000000099');
  await assert.rejects(
    db.query('select public.request_booking_cancellation($1,$2)', [booking, 'Please cancel']),
    /Owner required/,
  );
  await claims('customer');
  await db.query('select public.request_booking_cancellation($1,$2)', [booking, 'Please cancel']);
  await claims('staff');
  await assert.rejects(
    db.query('select public.approve_booking_refund($1,gen_random_uuid(),600,false,$2)', [booking, 'Agreed terms']),
    /Refund authority/,
  );
  await claims('refund_staff');
  const key = '00000000-0000-4000-8000-000000000020';
  const approve = () =>
    db.query('select * from public.approve_booking_refund($1,$2,600,false,$3)', [booking, key, 'Agreed terms']);
  const first = (await approve()).rows[0];
  assert.equal((await approve()).rows[0].id, first.id);
  await assert.rejects(
    db.query('select public.approve_booking_refund($1,gen_random_uuid(),500,false,$2)', [booking, 'Other']),
    /exceeds/,
  );
  assert.equal((await db.query('select committed_seats from departures')).rows[0].committed_seats, 0);
  const settle = status =>
    db.query('select * from public.settle_booking_refund($1,$2,600,$3,$4,$5,$6)', [
      're_failed',
      'pi_refund',
      'thb',
      status,
      first.id,
      'lost_or_stolen_card',
    ]);
  await settle('failed');
  await settle('failed');
  await settle('pending');
  assert.equal((await db.query('select status from booking_refunds where id=$1', [first.id])).rows[0].status, 'failed');
  const full = (
    await db.query('select * from public.approve_booking_refund($1,gen_random_uuid(),null,true,$2)', [
      booking,
      'Organizer canceled',
    ])
  ).rows[0];
  assert.equal(Number(full.amount_satang), 1000);
  assert.equal((await db.query('select committed_seats from departures')).rows[0].committed_seats, 0);
  assert.equal(full.terms_snapshot.terms_version, 1);
});

test('sales_pending_bookings lists paid bookings until payment and every succeeded refund are in the ledger', async () => {
  const pending = async () => (await db.query('select id from public.sales_pending_bookings')).rows.map(r => r.id);
  assert.deepEqual(await pending(), [booking]);
  await db.query(`insert into public.sales_ledger values('txn_pay',$1,null,'payment',1000,40,960,'thb',now())`, [
    booking,
  ]);
  const succeeded = Number(
    (await db.query(`select count(*) from booking_refunds where booking_id=$1 and status='succeeded'`, [booking]))
      .rows[0].count,
  );
  for (let i = 0; i < succeeded; i++)
    await db.query(`insert into public.sales_ledger values($2,$1,null,'refund',-1,0,-1,'thb',now())`, [
      booking,
      `txn_ref${i}`,
    ]);
  assert.deepEqual(await pending(), []);
  await db.query(
    `update booking_refunds set status='succeeded', stripe_refund_id='re_new' where id=(select id from booking_refunds where booking_id=$1 and status<>'succeeded' limit 1)`,
    [booking],
  );
  assert.deepEqual(await pending(), [booking]);
  await db.query(`insert into public.sales_ledger values('txn_ref_new',$1,null,'refund',-1,0,-1,'thb',now())`, [
    booking,
  ]);
  await db.query(`insert into public.sales_discrepancies(booking_id,reason) values($1,'Charge differs')`, [booking]);
  assert.deepEqual(await pending(), [booking]);
});
test('sales_report groups direct checkout bookings under the web channel', async () => {
  await db.query(`update bookings set snapshot = snapshot || '{"channel":"direct"}' where id=$1`, [booking]);
  const rows = (await db.query('select channel from public.sales_report')).rows;
  assert.deepEqual(
    rows.map(r => r.channel),
    ['web'],
  );
});
test.after(async () => db.close());
