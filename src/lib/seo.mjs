import { destinationPath, destinations } from './destinations.mjs';
import { availablePeriods, importedTourPath, importedTours } from './itravels.mjs';
import { publishedTours, siteUrl } from './publication.mjs';
import { importedLastmod, publishedLastmod } from './sitemap-freshness.mjs';
import { tourImageSet, tourPath } from './tours.mjs';

export const brand = { th: 'สยามบุรี ทราเวล ทัวร์', en: 'Siamburi Travel Tour' };
/** Short brand for page titles, where every character counts. */
export const shortBrand = 'สยามบุรี';
/** Longest page title the SEO audit accepts; search results cut titles beyond roughly this length. */
export const titleMax = 65;
export const foundingYear = '2005';
export const tatLicence = '11/08790';
export const contact = {
  telephone: '+66-86-318-7103',
  email: 'siamburitour@hotmail.com',
  facebook: 'https://www.facebook.com/SIAMBURITRAVELTOUR',
  messenger: 'https://m.me/SIAMBURITRAVELTOUR',
};
/** 512 px PNG rendered from the favicon: Google needs a raster logo of at least 112 px. */
export const logoPath = '/assets/img/siamburi-logo-512.png';

/** @param {string} path */
export const absoluteUrl = path => new URL(path, siteUrl).href;

/** Serialise JSON-LD so it is safe inside a <script> element. */
export function jsonLd(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

/**
 * Lowest to highest adult price of the imported departures on sale, e.g. "฿15,900–฿17,900".
 * Without priced departures it falls back to a relative "฿฿".
 * @param {import('./itravels.mjs').ImportedTour[]} tours
 */
export function priceRange(tours = importedTours) {
  const prices = tours
    .flatMap(tour => availablePeriods(tour).map(period => period.adultPrice))
    .filter(price => Number.isFinite(price) && price > 0);
  if (!prices.length) return '฿฿';
  const baht = value => `฿${value.toLocaleString('en-US')}`;
  const [low, high] = prices.reduce(
    ([min, max], price) => [Math.min(min, price), Math.max(max, price)],
    [Infinity, -Infinity],
  );
  return low === high ? baht(low) : `${baht(low)}–${baht(high)}`;
}

let storePriceRange;

export function organization() {
  storePriceRange ??= priceRange();
  return {
    '@type': 'TravelAgency',
    '@id': absoluteUrl('/#organization'),
    name: brand.th,
    alternateName: brand.en,
    url: absoluteUrl('/'),
    logo: { '@type': 'ImageObject', url: absoluteUrl(logoPath), width: 512, height: 512 },
    image: absoluteUrl(logoPath),
    foundingDate: foundingYear,
    areaServed: { '@type': 'Country', name: 'Thailand' },
    priceRange: storePriceRange,
    telephone: contact.telephone,
    email: contact.email,
    address: {
      '@type': 'PostalAddress',
      streetAddress: '825/131 ถ.ประชาอุทิศ แขวงทุ่งครุ เขตทุ่งครุ',
      addressLocality: 'กรุงเทพฯ',
      postalCode: '10140',
      addressCountry: 'TH',
    },
    // Only profiles that describe the business; Messenger is a contact channel, not a profile.
    sameAs: [contact.facebook],
    identifier: { '@type': 'PropertyValue', propertyID: 'TAT licence', value: tatLicence },
  };
}

/** @param {'th' | 'en'} locale */
export function website(locale) {
  return {
    '@type': 'WebSite',
    '@id': absoluteUrl(locale === 'th' ? '/#website' : '/en/#website'),
    name: brand[locale],
    url: absoluteUrl(locale === 'th' ? '/' : '/en/'),
    inLanguage: locale,
    publisher: { '@id': absoluteUrl('/#organization') },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${absoluteUrl('/tours')}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** @param {{ name: string, path: string }[]} items */
export function breadcrumbs(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/** At or below this many seats left across all departures, offers say LimitedAvailability. */
export const lowSeats = 10;

/**
 * Tour structured data. A tour with known prices is also a Product with an AggregateOffer,
 * which makes it eligible for price rich results; without prices it stays a TouristTrip.
 * @param {{ path: string, name: string, description: string, images: string[], sku: string, locale: 'th' | 'en',
 *   prices?: number[], validUntil?: string, seats?: number | null, itinerary?: string[], destinations?: string[],
 *   departures?: { code: string, start: string, price: number | null, seats: number | null }[] }} tour
 */
export function tourTrip(tour) {
  const url = absoluteUrl(tour.path);
  const prices = (tour.prices ?? []).filter(price => Number.isFinite(price) && price > 0);
  const trip = {
    '@type': prices.length ? ['Product', 'TouristTrip'] : 'TouristTrip',
    '@id': `${url}#trip`,
    name: tour.name,
    description: tour.description,
    url,
    image: tour.images,
    provider: { '@id': absoluteUrl('/#organization') },
  };
  if (prices.length) {
    Object.assign(trip, {
      sku: tour.sku,
      brand: { '@type': 'Brand', name: brand.th },
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'THB',
        lowPrice: Math.min(...prices),
        highPrice: Math.max(...prices),
        offerCount: prices.length,
        // Seats left at build time; a nearly full tour must not promise open stock until the next release.
        availability: `https://schema.org/${tour.seats != null && tour.seats <= lowSeats ? 'LimitedAvailability' : 'InStock'}`,
        ...(tour.validUntil ? { priceValidUntil: tour.validUntil } : {}),
        url,
        seller: { '@id': absoluteUrl('/#organization') },
        ...(tour.departures?.length
          ? { offers: tour.departures.filter(d => d.price).map(d => departureOffer(url, d)) }
          : {}),
      },
    });
  } else {
    Object.assign(trip, { identifier: tour.sku });
  }
  const stops = tour.itinerary?.length ? tour.itinerary : (tour.destinations ?? []);
  if (stops.length) {
    trip.itinerary = {
      '@type': 'ItemList',
      itemListElement: stops.map((name, index) => ({ '@type': 'ListItem', position: index + 1, name })),
    };
  }
  return trip;
}

/** One bookable departure. Seats at build time decide the stock state. */
function departureOffer(url, departure) {
  const seats = departure.seats;
  const state = seats === 0 ? 'SoldOut' : seats != null && seats <= lowSeats ? 'LimitedAvailability' : 'InStock';
  return {
    '@type': 'Offer',
    price: departure.price,
    priceCurrency: 'THB',
    availability: `https://schema.org/${state}`,
    availabilityStarts: departure.start,
    priceValidUntil: departure.start,
    url: `${url}?period=${encodeURIComponent(departure.code)}`,
    seller: { '@id': absoluteUrl('/#organization') },
  };
}

/** @param {{ name: string, path: string }[]} items */
export function itemList(items) {
  return {
    '@type': 'ItemList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: absoluteUrl(item.path),
    })),
  };
}

/**
 * Destination landing page: breadcrumbs plus the list of tours on it.
 * @param {{ key: string, names: { th: string, en: string }, tours: any[] }} group
 * @param {'th' | 'en'} locale
 */
export function destinationSeo(group, locale) {
  const th = locale === 'th';
  const name = group.names[locale];
  const title = th
    ? `ทัวร์${name} ${group.tours.length} โปรแกรม | ${brand.th}`
    : `${name} tours (${group.tours.length}) | ${brand.en}`;
  const titles = group.tours
    .slice(0, 3)
    .map(tour => tour.published[locale].title)
    .join(th ? ', ' : '; ');
  const description = th
    ? `รวมทัวร์${name} ${group.tours.length} โปรแกรม เช่น ${titles} สอบถามรอบเดินทางและราคากับ${brand.th}`
    : `${name} tours from ${brand.en} (${group.tours.length} ${group.tours.length === 1 ? 'itinerary' : 'itineraries'}), including ${titles}. Ask us about dates and prices.`;
  const path = destinationPath(locale, group.key);
  return {
    path,
    title,
    description,
    image: group.tours[0]?.published.photos[0].url,
    structured: [
      breadcrumbs([
        { name: th ? 'หน้าแรก' : 'Home', path: th ? '/' : '/en/' },
        { name: th ? 'ทัวร์ทั้งหมด' : 'All tours', path: th ? '/tours' : '/en/tours/' },
        { name: th ? `ทัวร์${name}` : `Tours in ${name}`, path },
      ]),
      itemList(group.tours.map(tour => ({ name: tour.published[locale].title, path: tourPath(locale, tour.slug) }))),
    ],
  };
}

const wordSegments = new Intl.Segmenter('th', { granularity: 'word' });
const graphemeSegments = new Intl.Segmenter('th', { granularity: 'grapheme' });

/** The longest run of whole segments that fits in `room` UTF-16 units. */
function fit(text, segmenter, room) {
  let out = '';
  for (const { segment } of segmenter.segment(text)) {
    if (out.length + segment.length > room) break;
    out += segment;
  }
  return out.trimEnd();
}

/**
 * Trim text to at most `max` characters (as String#length counts them), ending in "…" when cut.
 * Thai has no spaces between words, so it cuts on a dictionary word boundary, and never inside a
 * grapheme, which would strand a vowel or tone mark.
 */
export function clip(text, max = 155) {
  const clean = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= max) return clean;
  const room = max - 1;
  const words = fit(clean, wordSegments, room);
  return `${words.length > room * 0.6 ? words : fit(clean, graphemeSegments, room)}…`;
}

const lengthPhrase = /\s*\d+\s*วัน(?:\s*\d+\s*คืน)?/;

/**
 * Page title of an imported tour, at most titleMax characters: "<name> <days>วัน<nights>คืน | สยามบุรี".
 * The trip length moves to the end so clipping a long supplier name never drops it.
 * @param {import('./itravels.mjs').ImportedTour} tour
 * @param {boolean} [withCode] add the tour code, to tell apart tours whose titles would otherwise match
 */
export function importedTourTitle(tour, withCode = false) {
  const length = tour.days ? `${tour.days}วัน${tour.nights ? `${tour.nights}คืน` : ''}` : '';
  const name = (tour.days ? tour.name.replace(lengthPhrase, ' ') : tour.name).replace(/\s+/g, ' ').trim();
  const tail = `${length ? ` ${length}` : ''}${withCode ? ` ${tour.code}` : ''} | ${shortBrand}`;
  return `${clip(name || tour.code, titleMax - tail.length)}${tail}`;
}

/**
 * Unique titles for a set of imported tours: tours that would share a title carry their code.
 * @param {import('./itravels.mjs').ImportedTour[]} tours
 * @returns {Map<string, string>} tour code to title
 */
export function importedTourTitles(tours) {
  const plain = new Map(tours.map(tour => [tour.code, importedTourTitle(tour)]));
  const counts = new Map();
  for (const title of plain.values()) counts.set(title, (counts.get(title) ?? 0) + 1);
  return new Map(
    tours.map(tour => {
      const title = plain.get(tour.code);
      return [tour.code, counts.get(title) > 1 ? importedTourTitle(tour, true) : title];
    }),
  );
}

let builtTitles;

/**
 * The page that carries a tour. Its change date lives here: Product and TouristTrip are not
 * CreativeWorks, so schema.org gives them no dateModified.
 * @param {{ path: string, name: string, locale: 'th' | 'en', dateModified?: string }} page
 */
export function tourPage({ path, name, locale, dateModified }) {
  const url = absoluteUrl(path);
  return {
    '@type': 'ItemPage',
    '@id': url,
    url,
    name,
    inLanguage: locale,
    isPartOf: { '@id': absoluteUrl(locale === 'th' ? '/#website' : '/en/#website') },
    mainEntity: { '@id': `${url}#trip` },
    ...(dateModified ? { dateModified } : {}),
  };
}

/**
 * @param {import('./itravels.mjs').ImportedTour} tour
 * @param {number[]} prices adult prices of the departures still on sale
 * @param {string} [validUntil] start date of the last departure on sale; the offer expires after it
 * @param {number | null} [seats] seats left across the departures on sale
 * @param {{ code: string, start: string, price: number | null, seats: number | null }[]} [departures]
 * @param {string} [dateModified] the date the page's data last changed; the same date as its sitemap lastmod
 */
export function importedTourSeo(
  tour,
  prices,
  validUntil,
  seats = null,
  departures = [],
  dateModified = importedLastmod(importedTourPath(tour.code)),
) {
  const path = importedTourPath(tour.code);
  builtTitles ??= importedTourTitles(importedTours);
  const length = tour.days ? ` ${tour.days} วัน${tour.nights !== null ? ` ${tour.nights} คืน` : ''}` : '';
  const from = prices.length ? ` ราคาเริ่มต้น ${Math.min(...prices).toLocaleString('en-US')} บาท` : '';
  const facts = `ทัวร์${tour.countries.join(' ')}${length}${from} รหัส ${tour.code}`;
  return {
    title: builtTitles.get(tour.code) ?? importedTourTitle(tour),
    description: clip(tour.highlight ? `${tour.highlight} · ${facts}` : `${facts} สอบถามรอบเดินทางกับ${brand.th}`),
    structured: [
      tourTrip({
        path,
        name: tour.name,
        description: tour.highlight || tour.name,
        locale: 'th',
        sku: tour.code,
        images: tour.image ? [tour.image] : [],
        prices,
        validUntil,
        seats,
        departures,
        destinations: tour.countries,
        itinerary: tour.itinerary.map(day => `วันที่ ${day.day}: ${day.highlight}`),
      }),
      tourPage({ path, name: tour.name, locale: 'th', dateModified }),
      breadcrumbs([
        { name: 'หน้าแรก', path: '/' },
        { name: 'ทัวร์ทั้งหมด', path: '/tours' },
        { name: tour.name, path },
      ]),
    ],
  };
}

export const cardImageSizes = '(max-width: 850px) 100vw, 400px';
export const detailImageSizes = '(max-width: 850px) 100vw, 60vw';

/**
 * SEO inputs shared by the Thai and English pages of a published tour.
 * @param {{ id: string, slug: string, published: any }} tour
 * @param {'th' | 'en'} locale
 */
export function publishedTourSeo(tour, locale) {
  const content = tour.published[locale];
  const path = tourPath(locale, tour.slug);
  const photo = tour.published.photos[0];
  const group = destinations(publishedTours).find(item => item.tours.some(other => other.id === tour.id));
  const labels =
    locale === 'th'
      ? { home: 'หน้าแรก', homePath: '/', all: 'ทัวร์ทั้งหมด', allPath: '/tours', group: name => `ทัวร์${name}` }
      : { home: 'Home', homePath: '/en/', all: 'All tours', allPath: '/en/tours/', group: name => `Tours in ${name}` };
  return {
    path,
    photo,
    preload: { src: photo.url, srcset: tourImageSet(photo), sizes: detailImageSizes },
    structured: [
      tourTrip({
        path,
        name: content.title,
        description: content.description,
        locale,
        sku: tour.id,
        images: tour.published.photos.map(({ url }) => url),
        destinations: [content.destination],
      }),
      tourPage({ path, name: content.title, locale, dateModified: publishedLastmod(tour) }),
      breadcrumbs([
        { name: labels.home, path: labels.homePath },
        { name: labels.all, path: labels.allPath },
        ...(group ? [{ name: labels.group(group.names[locale]), path: destinationPath(locale, group.key) }] : []),
        { name: content.title, path },
      ]),
    ],
  };
}

/** @param {object[]} nodes */
export function graph(nodes) {
  return { '@context': 'https://schema.org', '@graph': nodes };
}

/**
 * Questions buyers ask before paying a deposit, answered only from facts this site knows.
 * Rendered visibly on the tour page; the same items feed FAQPage markup.
 * @param {import('./itravels.mjs').ImportedTour} tour
 * @param {{ lowest: number | null, departures: string[], percent: number, hours: number }} facts
 */
export function tourFaq(tour, facts) {
  const thaiDate = iso =>
    new Date(`${iso}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  const items = [];
  if (facts.lowest !== null)
    items.push({
      question: `ทัวร์${tour.countries.join(' ')}โปรแกรมนี้ราคาเริ่มต้นเท่าไร`,
      answer: `ราคาเริ่มต้น ${facts.lowest.toLocaleString('en-US')} บาทต่อท่าน ราคาแต่ละรอบต่างกันตามวันเดินทาง`,
    });
  if (tour.days)
    items.push({
      question: 'ทริปนี้ใช้เวลากี่วัน',
      answer: `${tour.days} วัน${tour.nights !== null ? ` ${tour.nights} คืน` : ''} ดูโปรแกรมรายวันได้ในหัวข้อโปรแกรมเดินทาง`,
    });
  if (facts.departures.length)
    items.push({
      question: 'มีรอบเดินทางวันไหนบ้าง',
      answer: `มี ${facts.departures.length} รอบที่ยังเปิดขาย: ${facts.departures.map(thaiDate).join(', ')}`,
    });
  items.push(
    {
      question: 'ต้องจ่ายเงินเท่าไรตอนจอง',
      answer: `ชำระมัดจำ ${facts.percent}% ของยอดรวมผ่านบัตรหรือ PromptPay (Stripe) ส่วนที่เหลือชำระหลังยืนยันที่นั่ง`,
    },
    {
      question: 'ถ้าที่นั่งเต็มหลังจ่ายมัดจำแล้วทำอย่างไร',
      answer: `ทีมงานโทรยืนยันที่นั่งกับผู้จัดภายใน ${facts.hours} ชั่วโมง หากที่นั่งเต็มจะคืนเงินมัดจำเต็มจำนวน`,
    },
  );
  return items;
}

/** @param {{ question: string, answer: string }[]} items */
export function faqPage(items) {
  return {
    '@type': 'FAQPage',
    mainEntity: items.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}
