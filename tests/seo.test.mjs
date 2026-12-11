import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  breadcrumbs,
  clip,
  faqPage,
  importedTourSeo,
  importedTourTitle,
  importedTourTitles,
  jsonLd,
  logoPath,
  organization,
  priceRange,
  titleMax,
  tourFaq,
  tourTrip,
} from '../src/lib/seo.mjs';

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
    seo.structured.find(node => node['@type'] === 'BreadcrumbList').itemListElement.map(item => item.position),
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

test('each departure on sale is its own THB offer with its seat state', () => {
  const departures = [
    { code: 'P1', start: '2027-03-10', price: 15900, seats: 8 },
    { code: 'P2', start: '2027-04-10', price: 17900, seats: 0 },
  ];
  const offers = importedTourSeo(tour, [15900, 17900], '2027-04-10', 8, departures).structured[0].offers.offers;
  assert.deepEqual(
    offers.map(o => [o['@type'], o.price, o.priceCurrency, o.availability, o.availabilityStarts]),
    [
      ['Offer', 15900, 'THB', 'https://schema.org/LimitedAvailability', '2027-03-10'],
      ['Offer', 17900, 'THB', 'https://schema.org/SoldOut', '2027-04-10'],
    ],
  );
  assert.ok(offers[0].url.endsWith('/itravels/ZEGHKG-FD001/?period=P1'));
});

test('the agency lists its Bangkok address, licence and social profiles', () => {
  const org = organization();
  assert.equal(org.address.addressLocality, 'กรุงเทพฯ');
  assert.equal(org.address.postalCode, '10140');
  assert.equal(org.address.addressCountry, 'TH');
  assert.equal(org.identifier.value, '11/08790');
  assert.deepEqual(org.sameAs, ['https://www.facebook.com/SIAMBURITRAVELTOUR']);
});

test('the agency has the properties Google recommends for a local business', () => {
  const org = organization();
  assert.equal(org.foundingDate, '2005');
  assert.ok(org.logo.url.endsWith(logoPath) && org.logo.url.endsWith('.png'));
  assert.ok(org.logo.width >= 112 && org.logo.height >= 112);
  assert.ok(org.image.startsWith('http'));
  assert.equal(org.areaServed['@type'], 'Country');
  assert.ok(org.priceRange);
  assert.ok(org.sameAs.every(url => !url.includes('m.me')));
});

test('price range spans the imported departures on sale and falls back without prices', () => {
  const period = (adultPrice, start = '2099-01-01') => ({
    code: String(adultPrice),
    start,
    end: start,
    available: 5,
    status: 'AVAILABLE',
    adultPrice,
    originalAdultPrice: null,
  });
  assert.equal(priceRange([]), '฿฿');
  assert.equal(priceRange([{ ...tour, periods: [period(17900), period(15900)] }]), '฿15,900–฿17,900');
  assert.equal(priceRange([{ ...tour, periods: [period(15900), period(9000, '2000-01-01')] }]), '฿15,900');
});

test('clip never splits a Thai grapheme and prefers a word boundary', () => {
  const thai = 'ญี่ปุ่นโตเกียวฟูจิคาวากุจิโกะชมใบไม้เปลี่ยนสีเที่ยวเต็มอิ่มพักออนเซ็น';
  for (let max = 5; max < thai.length; max++) {
    const cut = clip(thai, max);
    assert.ok(cut.length <= max, `${max}: ${cut}`);
    // A cut that ends in a combining mark's base keeps the mark: the kept text is a prefix made of whole graphemes.
    const kept = cut.slice(0, -1);
    const graphemes = [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(thai)].map(g => g.segment);
    let prefix = '';
    for (const grapheme of graphemes) {
      if (prefix.length >= kept.length) break;
      prefix += grapheme;
    }
    assert.equal(prefix, kept, `cut inside a grapheme at ${max}`);
  }
  assert.equal(clip('ไหว้พระขอพรเกียวโต', 8), 'ไหว้พระ…');
});

test('imported tour titles stay within 65 characters and keep the trip length', () => {
  const long = {
    ...tour,
    name: 'ญี่ปุ่น โตเกียว ฟูจิ คาวากุจิโกะ ชมใบไม้เปลี่ยนสี เที่ยวเต็มอิ่ม พักออนเซ็น 1 คืน 6 วัน 4 คืน บินไทย',
    days: 6,
    nights: 4,
  };
  const title = importedTourTitle(long);
  assert.ok(title.length <= titleMax, `${title.length}: ${title}`);
  assert.match(title, / 6วัน4คืน \| สยามบุรี$/);
  assert.match(title, /…/);
  assert.equal(importedTourTitle(tour), 'ฮ่องกง 3วัน2คืน | สยามบุรี');
  assert.equal(importedTourTitle({ ...tour, days: null, nights: null }), 'ฮ่องกง 3 วัน 2 คืน | สยามบุรี');
  assert.equal(importedTourTitle({ ...tour, nights: 0, days: 1, name: 'ทัวร์อยุธยา 1 วัน' }), 'ทัวร์อยุธยา 1วัน | สยามบุรี');
  assert.equal(importedTourSeo(long, []).title, title);
});

test('tours that would share a title carry their code', () => {
  const twin = { ...tour, code: 'ZEGHKG-FD002' };
  const titles = importedTourTitles([
    tour,
    twin,
    { ...tour, code: 'OTHER', name: 'มาเก๊า 2 วัน 1 คืน', days: 2, nights: 1 },
  ]);
  assert.equal(titles.get('ZEGHKG-FD001'), 'ฮ่องกง 3วัน2คืน ZEGHKG-FD001 | สยามบุรี');
  assert.equal(titles.get('ZEGHKG-FD002'), 'ฮ่องกง 3วัน2คืน ZEGHKG-FD002 | สยามบุรี');
  assert.equal(titles.get('OTHER'), 'มาเก๊า 2วัน1คืน | สยามบุรี');
  assert.ok([...titles.values()].every(title => title.length <= titleMax));
});

test('the tour page carries dateModified and points at the trip', () => {
  const seo = importedTourSeo(tour, [15900], undefined, null, [], '2026-12-01');
  const page = seo.structured.find(node => node['@type'] === 'ItemPage');
  const trip = seo.structured.find(node => [node['@type']].flat().includes('TouristTrip'));
  assert.equal(page.dateModified, '2026-12-01');
  assert.equal(page.mainEntity['@id'], trip['@id']);
  assert.equal(page.url, trip.url);
  const unknown = importedTourSeo(tour, [15900], undefined, null, [], undefined);
  assert.equal(unknown.structured.find(node => node['@type'] === 'ItemPage').dateModified, undefined);
});

test('tour FAQ answers come from the tour facts and the deposit policy', () => {
  const faq = tourFaq(tour, { lowest: 15900, departures: ['2027-03-10', '2027-04-10'], percent: 30, hours: 24 });
  const text = faq.map(item => `${item.question} ${item.answer}`).join('\n');
  assert.match(text, /มัดจำ 30%/);
  assert.match(text, /24 ชั่วโมง/);
  assert.match(text, /คืนเงินมัดจำเต็มจำนวน/);
  assert.match(text, /15,900/);
  assert.match(text, /3 วัน 2 คืน/);
  assert.equal(faqPage(faq)['@type'], 'FAQPage');
  assert.equal(faqPage(faq).mainEntity[0].acceptedAnswer['@type'], 'Answer');
});

test('tour FAQ leaves out price and dates it does not know', () => {
  const text = tourFaq(tour, { lowest: null, departures: [], percent: 30, hours: 24 })
    .map(item => item.question)
    .join('\n');
  assert.doesNotMatch(text, /ราคา/);
  assert.doesNotMatch(text, /รอบเดินทาง/);
});
