import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(
  `create role anon; create role authenticated; create role service_role bypassrls; create schema auth; grant usage on schema auth to authenticated; create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$; create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;`,
);
for (const name of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort())
  await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'));
const staff = '00000000-0000-4000-8000-000000000001',
  customer = '00000000-0000-4000-8000-000000000002';
await db.query(`select set_config('request.jwt.claims',$1,false)`, [
  JSON.stringify({ sub: staff, aal: 'aal2', app_metadata: { siam_role: 'staff' } }),
]);
await db.exec('set role authenticated');
const description = {
  title: 'Sea trip',
  destination: 'Phang Nga',
  description: 'A day on the bay',
  itinerary: 'Morning cruise',
  pickup: 'Hotel',
  inclusions: 'Lunch',
  cancellation: '24 hours',
  seoTitle: 'Phang Nga tour',
  seoDescription: 'Sail the bay',
};
const photos = [
  {
    url: 'https://example.com/photo.webp',
    alt: { th: 'อ่าวพังงา', en: 'Phang Nga Bay' },
  },
];
const draft = {
  th: { ...description, title: 'เที่ยวอ่าวพังงา' },
  en: description,
  photos,
};

const tour = (await db.query(`insert into tours(slug,published) values ('proposal',$1) returning id`, [draft])).rows[0];
const departure = (
  await db.query(
    `insert into departures(tour_id,travel_date,capacity,adult_satang,child_satang,is_open) values ($1,current_date+7,2,10000,0,true) returning id`,
    [tour.id],
  )
).rows[0];
const issue = async (departureId = departure.id, ready = false, expiry = '2099-01-01') =>
  (
    await db.query(
      `select * from issue_proposal($1,$2,$3,current_date+7,1,0,25000,'Agreed cancellation terms',$4,'en',$5)`,
      ['guest@example.com', tour.id, departureId, expiry, ready],
    )
  ).rows[0];
try {
  await assert.rejects(issue(null, false), /readiness/);
  const p = await issue();
  await db.exec('reset role; set role service_role');
  const hold = (id = p.id, email = 'guest@example.com', confirmed = true) =>
    db.query(`select * from hold_proposal($1,$2,$3,$4)`, [id, customer, email, confirmed]);
  await assert.rejects(hold(p.id, 'other@example.com'), /recipient/);
  await assert.rejects(hold(p.id, 'guest@example.com', false), /recipient/);
  await db.exec('reset role');
  await db.query(
    "update tours set published = jsonb_set(published, '{en,pickup}', '\"Changed after issue\"') where id = $1",
    [tour.id],
  );
  await db.exec('set role service_role');
  const pair = await Promise.all([hold(), hold()]);
  assert.equal(pair[0].rows[0].snapshot.pickup, 'Hotel');
  assert.equal(pair[0].rows[0].snapshot.tour.en.pickup, 'Hotel');
  assert.equal(pair[0].rows[0].id, pair[1].rows[0].id);
  assert.equal(Number(pair[0].rows[0].amount_satang), 25000);
  assert.equal(pair[0].rows[0].snapshot.channel, 'messenger');
  assert.equal(pair[0].rows[0].snapshot.locale, 'en');
  assert.equal(pair[0].rows[0].snapshot.cancellation, 'Agreed cancellation terms');
  await db.exec('reset role; set role authenticated');
  const expired = await issue(departure.id, false, '2000-01-01').catch(() => null);
  assert.equal(expired, null);
  const second = await issue();
  const third = await issue();
  const privateOffer = await issue(null, true);
  await db.exec('reset role; set role service_role');
  await db.query("update proposals set expires_at=now()-interval '1 second' where id=$1", [third.id]);
  await assert.rejects(hold(third.id), /expired/);
  const secondBooking = (await hold(second.id)).rows[0];
  assert.notEqual(secondBooking.id, pair[0].rows[0].id);
  await assert.rejects(
    db.query('select * from hold_booking($1,$2,$3,1,0)', [
      customer,
      '00000000-0000-4000-8000-000000000009',
      departure.id,
    ]),
    /unavailable/,
  );

  await db.exec('reset role; set role service_role');
  assert.equal((await hold(privateOffer.id)).rows[0].departure_id, null);
  await db.query("update proposals set expires_at = now() - interval '1 second' where id = $1", [p.id]);
  await assert.rejects(hold(), /expired/);
  await db.query("update bookings set stripe_session_id = 'cs_existing' where proposal_id = $1", [p.id]);
  assert.equal((await hold()).rows[0].id, pair[0].rows[0].id);
  console.log('Proposal recipient, duplicate hold, snapshot, expiry and private readiness passed');
} finally {
  await db.close();
}
