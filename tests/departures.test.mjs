import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  grant usage on schema auth to authenticated;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select current_setting('request.jwt.claims', true)::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select (auth.jwt()->>'sub')::uuid $$;
`);
const migrations = new URL('../supabase/migrations/', import.meta.url);
const { readdir } = await import('node:fs/promises');
const migration = (await readdir(migrations)).find(name => name.endsWith('_tour_publication.sql'));
await db.exec(await readFile(new URL(migration, migrations), 'utf8'));
const staffId = '00000000-0000-4000-8000-000000000001';

async function login(aal, siam_role) {
  await db.exec('reset role; set role authenticated');
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: staffId, aal, app_metadata: { siam_role } }),
  ]);
}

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
const photos = [{ url: 'https://example.com/photo.webp', alt: { th: 'อ่าวพังงา', en: 'Phang Nga Bay' } }];
const draft = { th: { ...description, title: 'เที่ยวอ่าวพังงา' }, en: description, photos };
const departureMigration = (await readdir(migrations)).find(name => name.endsWith('_departures.sql'));
if (departureMigration) await db.exec(await readFile(new URL(departureMigration, migrations), 'utf8'));
try {
  await login('aal2', 'staff');
  const { id } = (
    await db.query("insert into public.tours(slug,published) values ('sea-trip',$1) returning id", [draft])
  ).rows[0];
  await db.query(
    'insert into public.departures(tour_id,travel_date,capacity,adult_satang,child_satang,is_open) values ($1,current_date+7,6,150050,75025,true)',
    [id],
  );
  await db.exec('reset role; set role anon');
  const quotes = await db.query('select * from public.departure_quotes($1,2,1)', [id]);
  assert.equal(Number(quotes.rows[0].total_satang), 375125);
  assert.equal(quotes.rows[0].available_seats, 6);
  assert.equal(quotes.rows[0].bookable, true);
  await assert.rejects(db.query('select * from public.departures'), /permission denied/);
  await assert.rejects(db.query('select * from public.departure_quotes($1,0,0)', [id]), /Invalid passenger count/);
  await db.exec('reset role; set role service_role; update public.departures set committed_seats = 4');
  await login('aal2', 'staff');
  await assert.rejects(db.exec('update public.departures set capacity=3'), /check constraint/);
  await assert.rejects(db.exec('update public.departures set committed_seats=0'), /permission denied/);
  await db.exec('update public.departures set adult_satang=160000');
  const revised = (await db.query('select * from public.departure_quotes($1,2,1)', [id])).rows[0];
  assert.equal(revised.bookable, false);
  assert.equal(revised.available_seats, 2);
  assert.equal(Number(revised.total_satang), 395025);
  await db.exec('update public.departures set is_open=false');
  assert.equal((await db.query('select * from public.departure_quotes($1,1,0)', [id])).rows.length, 0);
  const audit = (await db.query('select actor, changes from public.departure_audit order by event_id desc limit 1'))
    .rows[0];
  assert.equal(audit.actor, staffId);
  assert.equal(audit.changes.is_open, false);
} finally {
  await db.close();
}
