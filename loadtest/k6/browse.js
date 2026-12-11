// Browse load: home page, one tour page, and the departures quote API.
// Env: BASE_URL (default http://127.0.0.1:8787), TOUR_SLUG, TOUR_ID (uuid), PEAK_RPS (default 500).
import { check } from 'k6';
import http from 'k6/http';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:8787';
const SLUG = __ENV.TOUR_SLUG;
const TOUR = __ENV.TOUR_ID;
const PEAK = Number(__ENV.PEAK_RPS || 500);
if (!SLUG || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(TOUR || '')) {
  throw new Error('Set TOUR_SLUG and TOUR_ID (uuid)');
}

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 2000,
      stages: [
        { target: PEAK, duration: '1m' },
        { target: PEAK, duration: '3m' },
        { target: 0, duration: '30s' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const pick = Math.random();
  let res;
  if (pick < 0.3) res = http.get(`${BASE}/`, { tags: { name: 'home' } });
  else if (pick < 0.6) res = http.get(`${BASE}/tour/${SLUG}/`, { tags: { name: 'tour' } });
  // /api/departures: GET only; tour must be a uuid, adults/children 1-5 digits, total 1..10000.
  else res = http.get(`${BASE}/api/departures?tour=${TOUR}&adults=2&children=0`, { tags: { name: 'departures' } });
  check(res, { 'status 200': r => r.status === 200 });
}
