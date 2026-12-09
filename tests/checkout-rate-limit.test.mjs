import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('checkout rate counter is shared, resets after a minute, prunes old rows, and is service-only', async () => {
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    await db.exec(
      await readFile(new URL('../supabase/migrations/20261129000001_checkout_rate_limit.sql', import.meta.url), 'utf8'),
    );
    const customer = '00000000-0000-4000-8000-000000000001';
    await db.exec('set role service_role');
    const attempt = async () =>
      (await db.query('select public.allow_checkout_attempt($1) as allowed', [customer])).rows[0].allowed;
    for (let i = 0; i < 20; i++) assert.equal(await attempt(), true);
    assert.equal(await attempt(), false);
    assert.equal(await attempt(), false);
    await db.exec(
      "reset role; update public.checkout_attempt_limits set window_started = now() - interval '61 seconds'; set role service_role",
    );
    assert.equal(await attempt(), true);
    await db.exec(
      "reset role; insert into public.checkout_attempt_limits values ('00000000-0000-4000-8000-000000000002', now() - interval '2 days', 20); set role service_role",
    );
    assert.equal(await attempt(), true);
    await db.exec('reset role');
    assert.equal(
      (await db.query('select count(*)::int as count from public.checkout_attempt_limits')).rows[0].count,
      1,
    );
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(attempt(), /permission denied/);
      await assert.rejects(db.query('select * from public.checkout_attempt_limits'), /permission denied/);
      await db.exec('reset role');
    }
  } finally {
    await db.close();
  }
});
