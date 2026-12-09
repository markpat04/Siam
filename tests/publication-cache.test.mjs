import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import worker from '../workers/admin.mjs';

for (const configFile of ['wrangler.jsonc', 'wrangler.production.jsonc']) {
  test(`${configFile} sends public pages and release metadata through the deployed Worker`, async () => {
    const config = JSON.parse(await readFile(new URL(`../${configFile}`, import.meta.url), 'utf8'));
    assert.deepEqual(config.assets.run_worker_first, ['/*', '!/assets/*', '!/_astro/*']);
    assert.equal(config.cache.enabled, false);
  });
}

test('public asset requests resolve against the active deployment', async () => {
  for (const release of ['old-release', 'new-release']) {
    const seen = [];
    const env = {
      ASSETS: {
        fetch: async request => {
          seen.push(new URL(request.url).pathname);
          return new Response(release, { headers: { 'Content-Type': 'text/html' } });
        },
      },
    };
    for (const path of ['/release.json', '/', '/tour/example/', '/sitemap.xml']) {
      const response = await worker.fetch(new Request(`https://siam.example${path}`), env, {});
      assert.equal(await response.text(), release);
      assert.equal(
        response.headers.get('cache-control'),
        path === '/release.json' ? 'no-store' : 'public, max-age=0, must-revalidate',
      );
    }
    assert.deepEqual(seen, ['/release.json', '/', '/tour/example/', '/sitemap.xml']);
  }
});

test('private pages are never stored', async () => {
  const env = {
    ASSETS: { fetch: async () => new Response('page', { headers: { 'Content-Type': 'text/html', ETag: '"v1"' } }) },
  };
  for (const path of [
    '/admin/',
    '/booking',
    '/booking.html',
    '/booking-status',
    '/booking-result',
    '/proposal',
    '/en/booking-status/',
  ]) {
    const response = await worker.fetch(new Request(`https://siam.example${path}`), env, {});
    assert.equal(response.headers.get('cache-control'), 'no-store', path);
  }
  for (const path of ['/bookings-guide', '/tours', '/proposals-info']) {
    const response = await worker.fetch(new Request(`https://siam.example${path}`), env, {});
    assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate', path);
    assert.match(response.headers.get('etag'), /^W\/"[0-9a-f]{32}"$/);
  }
});

test('public pages answer a matching If-None-Match with 304 and change ETag when the page changes', async () => {
  let page = 'release one';
  const env = { ASSETS: { fetch: async () => new Response(page, { headers: { 'Content-Type': 'text/html' } }) } };
  const get = headers => worker.fetch(new Request('https://siam.example/tours', { headers }), env, {});
  const first = await get({});
  const etag = first.headers.get('etag');
  assert.equal(await first.text(), 'release one');
  const repeat = await get({ 'If-None-Match': etag });
  assert.equal(repeat.status, 304);
  assert.equal(await repeat.text(), '');
  page = 'release two';
  const changed = await get({ 'If-None-Match': etag.slice(2) });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('etag'), etag);
  assert.equal(await changed.text(), 'release two');
});
