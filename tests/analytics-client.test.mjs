import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map();
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.location = { href: 'https://siam.test/en/tours/?utm_campaign=songkran&email=a@b.c', pathname: '/en/tours/' };
const beacons = [];
Object.defineProperty(globalThis, 'navigator', {
  value: {
    sendBeacon: (url, blob) => {
      beacons.push({ url, blob });
      return true;
    },
  },
  configurable: true,
});
const { recordEvent, setAnalyticsConsent, placement } = await import('../src/lib/analytics-client.mjs');

test('nothing is sent without consent', () => {
  recordEvent('impression');
  assert.equal(beacons.length, 0);
});

test('consented events go by beacon with stable visitor, unique ids and ordered seq', async () => {
  setAnalyticsConsent(true);
  recordEvent('impression', null, { position: 0 });
  recordEvent('tour_click', null, { position: 0 });
  const [a, b] = await Promise.all(beacons.map(x => x.blob.text().then(JSON.parse)));
  assert.equal(beacons[0].url, '/api/analytics/events');
  assert.equal(a.visitor_id, b.visitor_id);
  assert.notEqual(a.event_id, b.event_id);
  assert.equal(b.seq, a.seq + 1);
  assert.equal(a.page, '/en/tours/');
  assert.equal(a.campaign, 'songkran');
  assert.ok(!JSON.stringify(a).includes('@'), 'no contact data leaks from the URL');
});

test('withdrawing consent deletes server rows and forgets the visitor', () => {
  const previous = globalThis.fetch;
  let deleted;
  globalThis.fetch = async (_url, init) => {
    deleted = init;
    return new Response(null, { status: 204 });
  };
  try {
    setAnalyticsConsent(false);
    assert.equal(deleted.method, 'DELETE');
    assert.equal(store.get('siam-analytics-visitor'), undefined);
  } finally {
    globalThis.fetch = previous;
  }
});

test('placement is the slot among sibling tour cards', () => {
  const card = id => ({ hasAttribute: name => name === 'data-tour-id' && id != null });
  const cards = [card('a'), card(null), card('b')];
  const parent = { children: cards };
  for (const c of cards) c.parentElement = parent;
  assert.deepEqual(placement(cards[2]), { position: 1 });
  assert.deepEqual(placement({ parentElement: null }), { position: null });
});
