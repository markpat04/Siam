import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { samePage } from '../src/scripts/luxe-nav.ts';

test('samePage ignores .html, index and trailing slashes', () => {
  assert.ok(samePage('/tours.html', '/tours'));
  assert.ok(samePage('/en/tours/', '/en/tours'));
  assert.ok(samePage('/index.html', '/'));
  assert.ok(samePage('/en/index.html', '/en/'));
  assert.ok(!samePage('/outing', '/outing-detail'));
});

test('header inventory lists links in order with accessible names', () => {
  const out = JSON.parse(
    execFileSync(process.execPath, ['scripts/header-inventory.mjs', 'tests/fixtures/header-inventory'], {
      encoding: 'utf8',
    }),
  );
  assert.deepEqual(out['page.html'], [
    [
      ['/tours', 'ทัวร์'],
      ['tel:0863187103', 'โทร 086-318-7103'],
      ['tours.html', 'ทัวร์ที่บันทึกไว้'],
    ],
  ]);
});

test('currentLink skips in-page anchors and other origins', async () => {
  const { currentLink } = await import('../src/scripts/luxe-nav.ts');
  const here = { pathname: '/tours', origin: 'https://siamburitour.com' };
  const link = href => {
    const url = new URL(href, 'https://siamburitour.com');
    return { pathname: url.pathname, hash: url.hash, origin: url.origin, href };
  };
  assert.equal(currentLink([link('/#cruise'), link('/tours.html'), link('/about')], here)?.href, '/tours.html');
  assert.equal(currentLink([link('/tours#published-tours')], here), undefined);
  assert.equal(currentLink([link('https://m.me/x')], here), undefined);
});

test('header and tab bar keep the storefront destinations in order', async () => {
  const { luxeHeaderHtml, luxeTabbarHtml } = await import('../src/lib/luxe-header.mjs');
  const hrefs = html => [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs(luxeHeaderHtml({ locale: 'th', paths: { th: '/', en: '/en/' } })), [
    '/',
    '/tours',
    '/outing',
    '/#cruise',
    '/about',
    '/tours',
    '/booking-status',
    'https://m.me/SIAMBURITRAVELTOUR',
    'https://www.facebook.com/SIAMBURITRAVELTOUR',
    'tel:0863187103',
    '/tours',
    '/',
    '/en/',
  ]);
  assert.match(luxeHeaderHtml({ locale: 'th', paths: {} }), /data-saved-count/);
  assert.deepEqual(hrefs(luxeTabbarHtml('en')), [
    '/en/tours/',
    '/en/outing',
    '/en/#cruise',
    '/en/about',
    'https://m.me/SIAMBURITRAVELTOUR',
    'tel:0863187103',
  ]);
});
