// Checkout contention: N users POST /api/checkout for the SAME departure at once.
// Goal: prove zero overbooking.
//
// STAGING ONLY. Never run against production: it creates real holds and Stripe sessions.
//
// Env: BASE_URL (default http://127.0.0.1:8787), DEPARTURE_ID (uuid), TOKENS_FILE (JSON array of
// Supabase access tokens for confirmed, non-anonymous users), VUS (default 1000), ADULTS (default 1).
// Tokens are reused round-robin if fewer than VUS; the per-customer rate limit will then show up as "limited".
//
// Afterwards, seats sold must never exceed capacity (and should equal it if demand > capacity):
//   select id, capacity, committed_seats, committed_seats <= capacity as ok
//   from departures where id = '<DEPARTURE_ID>';
// The table also has check (committed_seats between 0 and capacity).
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import http from 'k6/http';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:8787';
const DEPARTURE = __ENV.DEPARTURE_ID;
const VUS = Number(__ENV.VUS || 1000);
const ADULTS = Number(__ENV.ADULTS || 1);
const tokens = JSON.parse(open(__ENV.TOKENS_FILE));
if (!DEPARTURE || !Array.isArray(tokens) || tokens.length === 0) throw new Error('Set DEPARTURE_ID and TOKENS_FILE');

const ok = new Counter('checkout_ok');
// The worker returns 503 for both "Departure unavailable" (sold out) and other failures,
// so "unavailable" here means 503; check worker logs (mark: soldout / failed) to split them.
const unavailable = new Counter('checkout_unavailable');
const limited = new Counter('checkout_limited');
const error = new Counter('checkout_error');

export const options = {
  scenarios: {
    rush: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, maxDuration: '2m' },
  },
  thresholds: { checkout_error: ['count==0'] },
};

export default function () {
  const token = tokens[(__VU - 1) % tokens.length];
  const res = http.post(
    `${BASE}/api/checkout`,
    JSON.stringify({ departure: DEPARTURE, request_key: uuidv4(), adults: ADULTS, children: 0, locale: 'en' }),
    { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, timeout: '60s' },
  );
  if (res.status === 200) ok.add(1);
  else if (res.status === 503) unavailable.add(1);
  else if (res.status === 429) limited.add(1);
  else error.add(1);
  check(res, { 'expected status': r => [200, 429, 503].includes(r.status) });
}
