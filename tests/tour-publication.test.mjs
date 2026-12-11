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
try {
  for (const [aal, role] of [
    ['aal1', 'staff'],
    ['aal2', 'customer'],
  ]) {
    await login(aal, role);
    assert.equal((await db.query('select public.can_manage_tours() as allowed')).rows[0].allowed, false);
    await assert.rejects(
      db.query("insert into public.tours(slug, draft) values ('blocked', '{}')"),
      /row.level security/,
    );
  }

  await login('aal2', 'staff');
  assert.equal((await db.query('select public.can_manage_tours() as allowed')).rows[0].allowed, true);
  await assert.rejects(
    db.query("insert into public.tours(slug, draft, published) values ('invalid', '{}', '{}')"),
    /violates check constraint/,
  );
  await db.query("insert into public.tours(slug, draft) values ('sea-trip', $1)", [draft]);
  await assert.rejects(
    db.query("update public.tours set published = '{\"th\":{}}' where slug = 'sea-trip'"),
    /violates check constraint/,
  );
  const malformed = { ...draft, photos: [{ ...photos[0], url: 'https://user:pass@example.com/photo.webp' }] };
  await assert.rejects(
    db.query("update public.tours set published = $1 where slug = 'sea-trip'", [malformed]),
    /violates check constraint/,
  );
  await db.query("update public.tours set published = draft where slug = 'sea-trip'");
  await db.query("insert into public.tours(slug, draft, published) values ('itravels-cvz349', $1, $1)", [draft]);
  await db.exec('reset role');
  await db.exec(await readFile(new URL('20261205000001_itravels_proposal_tours.sql', migrations), 'utf8'));
  await db.exec(await readFile(new URL('20261209000001_tour_published_at.sql', migrations), 'utf8'));
  const publishedAt = async () =>
    (await db.query("select published_at from public.tours where slug = 'sea-trip'")).rows[0].published_at;
  const backfilled = await publishedAt();
  assert.ok(backfilled instanceof Date);
  await db.query("update public.tours set draft = '{}' where slug = 'sea-trip'");
  assert.deepEqual(await publishedAt(), backfilled, 'a draft edit is not a publication');
  await db.exec('reset role; set role service_role');
  assert.deepEqual(
    (await db.query('select id, slug, published from public.tours where published is not null order by slug')).rows.map(
      ({ slug, published }) => ({ slug, published }),
    ),
    [
      { slug: 'itravels-cvz349', published: draft },
      { slug: 'sea-trip', published: draft },
    ],
  );
  assert.deepEqual(
    (await db.query('select public.tour_publication_snapshot() as tours')).rows[0].tours.map(({ slug }) => slug),
    ['sea-trip'],
  );
  assert.equal(
    new Date(
      (await db.query('select public.tour_publication_snapshot() as tours')).rows[0].tours[0].publishedAt,
    ).getTime(),
    backfilled.getTime(),
  );

  await login('aal2', 'staff');
  await db.query("update public.tours set published = null where slug = 'sea-trip'");
  await db.exec('reset role; set role service_role');
  assert.deepEqual((await db.query('select public.tour_publication_snapshot() as tours')).rows[0].tours, []);
  await db.exec('reset role; set role anon');
  await assert.rejects(db.query('select draft from public.tours'), /permission denied/);
} finally {
  await db.close();
}
