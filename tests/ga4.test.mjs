import assert from 'node:assert/strict';
import test from 'node:test';

const appended = [];
const cookies = new Set(['_ga', '_ga_ABC123', 'siam_keep']);
const writes = [];
globalThis.window = globalThis;
globalThis.location = {
  href: 'https://siamburitour.com/en/tours/?code=secret&utm_source=line#access_token=x',
  hostname: 'www.siamburitour.com',
};
globalThis.document = {
  referrer: 'https://siamburitour.com/my-bookings/?token=abc',
  head: { append: node => appended.push(node) },
  createElement: () => ({}),
  get cookie() {
    return [...cookies].map(name => `${name}=1`).join('; ');
  },
  set cookie(value) {
    writes.push(value);
  },
};
const { validGa4Id, safePageUrl, startGa4, stopGa4, ga4Event } = await import('../src/lib/ga4.mjs');

test('only well-formed Measurement IDs are accepted', () => {
  assert.equal(validGa4Id('G-ABC123XYZ'), 'G-ABC123XYZ');
  for (const bad of [undefined, '', 'UA-123-1', 'G-abc', 'G-"><script>', 123]) assert.equal(validGa4Id(bad), null);
});

test('page URLs keep the path and utm_* only', () => {
  assert.equal(safePageUrl(location.href), 'https://siamburitour.com/en/tours/?utm_source=line');
  assert.equal(safePageUrl('https://siamburitour.com/a?token=1#x'), 'https://siamburitour.com/a');
  assert.equal(safePageUrl('not a url'), undefined);
});

test('nothing loads without an ID, and events before start are dropped', () => {
  assert.equal(startGa4(null), false);
  ga4Event('tour_click', { tour_id: 't' });
  assert.equal(appended.length, 0);
  assert.equal(globalThis.dataLayer, undefined);
});

test('start loads gtag.js once with ads denied and stripped URLs', () => {
  assert.equal(startGa4('G-ABC123'), true);
  assert.equal(startGa4('G-ABC123'), false);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-ABC123');
  const calls = globalThis.dataLayer.map(args => [...args]);
  const consent = calls.find(c => c[0] === 'consent');
  assert.deepEqual(consent[2], {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'granted',
  });
  const config = calls.find(c => c[0] === 'config')[2];
  assert.equal(config.page_location, 'https://siamburitour.com/en/tours/?utm_source=line');
  assert.equal(config.page_referrer, 'https://siamburitour.com/my-bookings/');
  assert.equal(config.allow_google_signals, false);
});

test('events drop empty params', () => {
  ga4Event('tour_click', { tour_id: 't1', position: 0, results: null });
  assert.deepEqual([...globalThis.dataLayer.at(-1)], ['event', 'tour_click', { tour_id: 't1', position: 0 }]);
});

test('stop denies storage, disables the tag and clears _ga cookies on every parent domain', () => {
  stopGa4();
  assert.equal(globalThis['ga-disable-G-ABC123'], true);
  assert.deepEqual([...globalThis.dataLayer.at(-1)], ['consent', 'update', { analytics_storage: 'denied' }]);
  assert.ok(writes.includes('_ga=; Max-Age=0; path=/; domain=.siamburitour.com'));
  assert.ok(writes.includes('_ga_ABC123=; Max-Age=0; path=/; domain=.www.siamburitour.com'));
  assert.ok(writes.includes('_ga=; Max-Age=0; path=/'));
  assert.ok(!writes.some(w => w.startsWith('siam_keep')));
  const before = globalThis.dataLayer.length;
  ga4Event('tour_click', { tour_id: 't' });
  assert.equal(globalThis.dataLayer.length, before);
});

test('allowing again on the same page re-grants without a second script', () => {
  assert.equal(startGa4('G-ABC123'), true);
  assert.equal(appended.length, 1);
  assert.equal(globalThis['ga-disable-G-ABC123'], false);
  assert.deepEqual([...globalThis.dataLayer.at(-1)], ['consent', 'update', { analytics_storage: 'granted' }]);
});
