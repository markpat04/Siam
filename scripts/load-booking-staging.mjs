// Peak booking load test against STAGING only (Stripe test mode): many verified customers
// race for a small disposable departure through the hosted Worker's /api/checkout.
// Proves no overselling and reports latency percentiles.
//
// Env: SIAM_SITE_URL, SIAM_SUPABASE_URL, SIAM_SUPABASE_PUBLISHABLE_KEY, SIAM_SUPABASE_SECRET_KEY, STRIPE_SECRET_KEY
// Tuning: SIAM_LOAD_CUSTOMERS (50; 50 x 20 = 1,000 simultaneous checkouts), SIAM_LOAD_PER_CUSTOMER (20, the per-customer limit per minute),
//         SIAM_LOAD_CAPACITY (20 seats), SIAM_LOAD_P95_MS (5000), SIAM_LOAD_REPORT (path for the JSON report).
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createClient } from '@supabase/supabase-js';

const env = process.env;
for (const key of [
  'SIAM_SITE_URL',
  'SIAM_SUPABASE_URL',
  'SIAM_SUPABASE_PUBLISHABLE_KEY',
  'SIAM_SUPABASE_SECRET_KEY',
  'STRIPE_SECRET_KEY',
])
  assert.ok(env[key], `Missing ${key}`);
const site = new URL(env.SIAM_SITE_URL);
assert.equal(site.origin, 'https://siam-staging.mark254741.workers.dev', 'Load tests run against staging only');
assert.equal(
  new URL(env.SIAM_SUPABASE_URL).hostname,
  'ovqejzknhfffnytkxkcx.supabase.co',
  'Unexpected Supabase project',
);
assert.match(env.STRIPE_SECRET_KEY, /^(sk|rk)_test_/, 'Stripe test mode only');

const customers = int('SIAM_LOAD_CUSTOMERS', 50, 1, 100);
const perCustomer = int('SIAM_LOAD_PER_CUSTOMER', 20, 1, 20);
const capacity = int('SIAM_LOAD_CAPACITY', 20, 1, 500);
const p95Budget = int('SIAM_LOAD_P95_MS', 5000, 100, 60000);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_SECRET_KEY, opts);
const staff = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_PUBLISHABLE_KEY, opts);
const checked = result => {
  if (result.error) throw new Error(result.error.message);
  return result.data;
};
const report = {
  site: site.origin,
  startedAt: new Date().toISOString(),
  customers,
  perCustomer,
  capacity,
  p95BudgetMs: p95Budget,
};
const users = [];
let tour, departure;

try {
  const staffLogin = { email: `load-staff-${randomUUID()}@example.com`, password: randomUUID() };
  const staffUser = checked(
    await service.auth.admin.createUser({ ...staffLogin, email_confirm: true, app_metadata: { siam_role: 'staff' } }),
  ).user;
  users.push(staffUser.id);
  checked(await staff.auth.signInWithPassword(staffLogin));
  const factor = checked(await staff.auth.mfa.enroll({ factorType: 'totp' }));
  checked(await staff.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));

  const text = {
    title: 'Load test departure',
    destination: 'Phang Nga',
    description: 'Disposable staging load test',
    itinerary: 'Load test',
    pickup: 'Load test',
    inclusions: 'Load test',
    cancellation: 'Staging fixture; no real travel',
    seoTitle: 'Load test',
    seoDescription: 'Staging load test fixture',
  };
  const content = {
    en: text,
    th: text,
    photos: [{ url: 'https://images.unsplash.com/photo-1500375592092-40eb2168fd21', alt: { en: 'Sea', th: 'ทะเล' } }],
  };
  tour = checked(
    await staff
      .from('tours')
      .insert({ slug: `load-test-${randomUUID()}`, draft: content, published: content })
      .select()
      .single(),
  );
  departure = checked(
    await staff
      .from('departures')
      .insert({
        tour_id: tour.id,
        travel_date: '2098-07-01',
        capacity,
        adult_satang: 10000,
        child_satang: 5000,
        is_open: true,
      })
      .select()
      .single(),
  );

  // Verified customers. Sign-ins are sequential with backoff so Auth rate limits are not part of the measurement.
  const tokens = [];
  for (let i = 0; i < customers; i++) {
    const email = `load-${randomUUID()}@example.com`;
    const generated = checked(await service.auth.admin.generateLink({ type: 'magiclink', email }));
    users.push(generated.user.id);
    const client = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_PUBLISHABLE_KEY, opts);
    tokens.push(
      await retry(
        async () =>
          checked(await client.auth.verifyOtp({ type: 'email', email, token: generated.properties.email_otp })).session
            .access_token,
      ),
    );
  }

  // Peak: every request leaves at once. Each is a distinct booking attempt for one adult.
  const attempts = tokens.flatMap(token => Array.from({ length: perCustomer }, () => token));
  const started = performance.now();
  const results = await Promise.all(
    attempts.map(async token => {
      const began = performance.now();
      try {
        const response = await fetch(new URL('/api/checkout', site), {
          method: 'POST',
          signal: AbortSignal.timeout(30000),
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            departure: departure.id,
            adults: 1,
            children: 0,
            locale: 'en',
            request_key: randomUUID(),
          }),
        });
        let body = null;
        if (response.ok) body = await response.json();
        else await response.arrayBuffer();
        const stages = Object.fromEntries(
          (response.headers.get('server-timing') ?? '')
            .split(',')
            .map(part => /^\s*(\w+);dur=(\d+)/.exec(part))
            .filter(Boolean)
            .map(([, name, ms]) => [name, Number(ms)]),
        );
        return {
          ms: performance.now() - began,
          status: response.status,
          booking: body?.booking_id,
          url: body?.url,
          stages,
        };
      } catch (error) {
        return { ms: performance.now() - began, status: error.name || 'NetworkError' };
      }
    }),
  );
  report.wallMs = Math.round(performance.now() - started);
  report.requests = results.length;
  report.statuses = tally(results.map(result => result.status));
  report.latencyMs = percentiles(results.map(result => result.ms));
  report.successLatencyMs = percentiles(results.filter(result => result.status === 200).map(result => result.ms));
  // Worker-side stage durations (Server-Timing): where the time goes under contention.
  const stageNames = [...new Set(results.flatMap(result => Object.keys(result.stages ?? {})))];
  report.serverStagesMs = Object.fromEntries(
    stageNames.map(name => [name, percentiles(results.map(result => result.stages?.[name]).filter(Number.isFinite))]),
  );

  const won = results.filter(result => result.status === 200);
  const rows = checked(
    await service.from('bookings').select('id,state,quantity,stripe_session_id').eq('departure_id', departure.id),
  );
  const after = checked(
    await service.from('departures').select('capacity,committed_seats').eq('id', departure.id).single(),
  );
  report.bookings = tally(rows.map(row => row.state));
  report.committedSeats = after.committed_seats;
  report.sessionsCreated = rows.filter(row => row.stripe_session_id).length;

  assert.equal(
    new Set(won.map(result => result.booking)).size,
    won.length,
    'every successful checkout is a distinct booking',
  );
  assert.ok(
    won.every(result => typeof result.url === 'string' && result.url.startsWith('https://checkout.stripe.com/')),
    'each winner gets a Stripe Checkout URL',
  );
  assert.ok(after.committed_seats <= after.capacity, `oversold: ${after.committed_seats} > ${after.capacity}`);
  assert.equal(
    rows.reduce((sum, row) => sum + row.quantity, 0),
    after.committed_seats,
    'committed seats match booking rows',
  );
  assert.equal(won.length, after.capacity, 'every seat sold exactly once under contention');
  assert.ok(
    results.every(result => [200, 503].includes(result.status)),
    `unexpected statuses ${JSON.stringify(report.statuses)}`,
  );
  assert.ok(report.latencyMs.p95 <= p95Budget, `p95 ${report.latencyMs.p95} ms exceeds ${p95Budget} ms`);
  assert.ok(
    report.successLatencyMs.p95 <= p95Budget,
    `successful checkout p95 ${report.successLatencyMs.p95} ms exceeds ${p95Budget} ms`,
  );
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.error = error.message;
  process.exitCode = 1;
} finally {
  // Close the fixture: expire the test Checkout Sessions so holds release, then hide the tour and remove users.
  // Each step is independent so one failure never hides the report.
  const cleanup = async (name, step) => {
    try {
      await step();
    } catch (error) {
      report.cleanupErrors ??= [];
      report.cleanupErrors.push(`${name}: ${error.message}`);
    }
  };
  if (departure) {
    await cleanup('expire sessions', async () => {
      const rows = checked(await service.from('bookings').select('stripe_session_id').eq('departure_id', departure.id));
      for (const { stripe_session_id: id } of rows)
        if (id) await stripe(`/checkout/sessions/${id}/expire`, 'POST').catch(() => {});
    });
    await cleanup('close departure', async () =>
      checked(await staff.from('departures').update({ is_open: false }).eq('id', departure.id)),
    );
  }
  if (tour)
    await cleanup('unpublish tour', async () =>
      checked(await staff.from('tours').update({ published: null }).eq('id', tour.id)),
    );
  for (const id of users) await cleanup('delete user', async () => checked(await service.auth.admin.deleteUser(id)));
  report.finishedAt = new Date().toISOString();
  if (env.SIAM_LOAD_REPORT) await writeFile(env.SIAM_LOAD_REPORT, `${JSON.stringify(report, null, 2)}\n`);
  console.info(JSON.stringify(report, null, 2));
}

function int(name, fallback, min, max) {
  const value = env[name] === undefined ? fallback : Number(env[name]);
  assert.ok(Number.isInteger(value) && value >= min && value <= max, `${name} must be an integer ${min}-${max}`);
  return value;
}
function tally(values) {
  return Object.fromEntries([...new Set(values)].map(value => [value, values.filter(item => item === value).length]));
}
function percentiles(values) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b),
    at = q => Math.round(sorted[Math.ceil(sorted.length * q) - 1]);
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: Math.round(sorted.at(-1)) };
}
async function retry(run) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= 6 || !/rate limit|429/i.test(error.message)) throw error;
      await new Promise(resolve => setTimeout(resolve, 2 ** attempt * 2000));
    }
  }
}
async function stripe(path, method = 'GET') {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Stripe-Version': '2026-11-18.endive' },
  });
  if (!response.ok) throw new Error(`Stripe ${path}: HTTP ${response.status}`);
  return response.json();
}
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret].map(character => alphabet.indexOf(character).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(chunk => Number.parseInt(chunk, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
