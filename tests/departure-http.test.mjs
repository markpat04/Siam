import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../workers/admin.mjs';

test('live departure request rejects invalid passenger input before accessing the database', async () => {
  const response = await worker.fetch(
    new Request('https://siam.example/api/departures?tour=00000000-0000-4000-8000-000000000001&adults=-1'),
    {},
  );
  assert.equal(response.status, 400);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
