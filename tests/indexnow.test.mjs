import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedUrls, parseSitemap, submissionBodies, validKey } from '../scripts/indexnow.mjs';

const site = 'https://siam.example';
const xml = entries =>
  `<?xml version="1.0"?><urlset>${entries
    .map(([loc, lastmod]) => `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`)
    .join('')}</urlset>`;

test('parses loc and lastmod, decoding entities', () => {
  const urls = parseSitemap(xml([[`${site}/a?x=1&amp;y=2`, '2026-12-01'], [`${site}/b`]]));
  assert.deepEqual(
    [...urls],
    [
      [`${site}/a?x=1&y=2`, '2026-12-01'],
      [`${site}/b`, ''],
    ],
  );
});

test('only new and changed URLs are submitted', () => {
  const before = xml([
    [`${site}/same`, '2026-12-01'],
    [`${site}/changed`, '2026-12-01'],
    [`${site}/gone`, '2026-12-01'],
    [`${site}/nodate`],
  ]);
  const after = xml([
    [`${site}/same`, '2026-12-01'],
    [`${site}/changed`, '2026-12-10'],
    [`${site}/new`, '2026-12-10'],
    [`${site}/nodate`],
  ]);
  assert.deepEqual(changedUrls(before, after), [`${site}/changed`, `${site}/new`]);
});

test('an unchanged sitemap submits nothing', () => {
  const same = xml([[`${site}/a`, '2026-12-01']]);
  assert.deepEqual(changedUrls(same, same), []);
});

test('with no previous sitemap every URL is new', () => {
  assert.deepEqual(changedUrls('', xml([[`${site}/a`], [`${site}/b`]])), [`${site}/a`, `${site}/b`]);
});

test('key validation follows the IndexNow format', () => {
  assert.ok(validKey('abcd1234-EFGH'));
  assert.ok(!validKey('short'));
  assert.ok(!validKey('has space 12345'));
  assert.ok(!validKey(undefined));
});

test('submissions stay on the site host and point at the key file', () => {
  const [body] = submissionBodies([`${site}/a`, 'https://other.example/b'], 'abcd1234', site);
  assert.deepEqual(body, {
    host: 'siam.example',
    key: 'abcd1234',
    keyLocation: `${site}/indexnow-key.txt`,
    urlList: [`${site}/a`],
  });
  assert.deepEqual(submissionBodies([], 'abcd1234', site), []);
});
