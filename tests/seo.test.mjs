import assert from 'node:assert/strict';
import { test } from 'node:test';
import { breadcrumbs, clip, importedTourSeo, jsonLd, tourTrip } from '../src/lib/seo.mjs';

const tour = {
  code: 'ZEGHKG-FD001',
  name: 'ฮ่องกง 3 วัน 2 คืน',
  highlight: 'ไหว้พระวัดแชกงหมิว',
  image: 'https://img.example/hk.jpg',
  pdf: null,
  countries: ['ฮ่องกง'],
  tags: [],
  days: 3,
  nights: 2,
  itinerary: [{ day: 1, highlight: 'กรุงเทพ - ฮ่องกง' }],
  periods: [],
};

test('a tour with prices is a Product with a THB aggregate offer', () => {
  const trip = tourTrip({
    path: '/itravels/X/',
    name: 'X',
    description: 'd',
    images: [],
    sku: 'X',
    locale: 'th',
    prices: [17900, 15900],
  });
  assert.deepEqual(trip['@type'], ['Product', 'TouristTrip']);
  assert.equal(trip.offers.lowPrice, 15900);
  assert.equal(trip.offers.highPrice, 17900);
  assert.equal(trip.offers.offerCount, 2);
  assert.equal(trip.offers.priceCurrency, 'THB');
});

test('a tour without prices stays a TouristTrip and makes no offer', () => {
  const trip = tourTrip({
    path: '/tour/x/',
    name: 'X',
    description: 'd',
    images: [],
    sku: 'id',
    locale: 'en',
    prices: [],
  });
  assert.equal(trip['@type'], 'TouristTrip');
  assert.equal(trip.offers, undefined);
});

test('imported tour description names the lowest price and stays within meta length', () => {
  const seo = importedTourSeo({ ...tour, highlight: 'ก'.repeat(300) }, [15900, 17900]);
  assert.ok(seo.description.length <= 155);
  assert.match(importedTourSeo(tour, [17900, 15900]).description, /ราคาเริ่มต้น 15,900 บาท/);
  assert.deepEqual(
    seo.structured[1].itemListElement.map(item => item.position),
    [1, 2, 3],
  );
});

test('breadcrumb items are absolute URLs', () => {
  const list = breadcrumbs([
    { name: 'Home', path: '/' },
    { name: 'Tours', path: '/tours' },
  ]);
  assert.ok(list.itemListElement.every(item => item.item.startsWith('http')));
});

test('JSON-LD cannot close its script element', () => {
  assert.ok(!jsonLd({ name: '</script><script>alert(1)</script>' }).includes('</script>'));
});

test('clip keeps short text and cuts long text on a word boundary', () => {
  assert.equal(clip('  short   text '), 'short text');
  assert.equal(clip('aaaa bbbb cccc', 12), 'aaaa bbbb…');
});

test('offers say LimitedAvailability when few seats are left', () => {
  const offer = seats => importedTourSeo(tour, [15900], undefined, seats).structured[0].offers.availability;
  assert.equal(offer(4), 'https://schema.org/LimitedAvailability');
  assert.equal(offer(40), 'https://schema.org/InStock');
  assert.equal(offer(null), 'https://schema.org/InStock');
});
