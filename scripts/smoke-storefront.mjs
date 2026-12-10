import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { destinationPath, destinations } from '../src/lib/destinations.mjs';
import { importedInquiryLink, importedTourPath } from '../src/lib/itravels.mjs';
import { releasedTours, tourPath } from '../src/lib/tours.mjs';
import { homeTours } from '../src/lib/v5-home-data.mjs';

const {
  SIAM_TOURS_FILE,
  SIAM_ITRAVELS_FILE,
  SIAM_RELEASE_ID,
  SIAM_SITE_URL,
  SIAM_SMOKE_URL,
  SIAM_ARTIFACT_DIR = 'dist',
} = process.env;
const live = process.argv.includes('--live');

async function read(path) {
  if (live) {
    const response = await fetch(new URL(path, SIAM_SMOKE_URL ?? SIAM_SITE_URL), {
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200, path);
    return response.text();
  }
  const local = path.endsWith('/') ? `${path}index.html` : path;
  return readFile(join(SIAM_ARTIFACT_DIR, local), 'utf8');
}

const site = SIAM_SITE_URL ?? 'http://localhost:8787';
const pages = [
  ['index', '/', true],
  ['tours', '/tours', true],
  ['outing', '/outing', true],
  ['outing-detail', '/outing-detail', true],
  ['about', '/about', true],
];
const sitemap = await read('/sitemap.xml');
for (const [name, path, indexable] of pages) {
  const source = await readFile(`siamburi-v5/${name}.html`, 'utf8');
  const html = await read(name === 'index' ? '/' : `/${name}.html`);
  assert.ok(html.includes(source.match(/<title>[^<]+<\/title>/)[0]), `Preserves V5 title on ${path}`);
  assert.ok(html.includes('href="https://m.me/SIAMBURITRAVELTOUR"'), `Facebook chat link on ${path}`);
  assert.ok(!html.includes('https://line.me/'), `Retired contact link on ${path}`);
  const canonical = new URL(path, site).href;
  assert.ok(html.includes(`rel="canonical" href="${canonical}"`));
  assert.equal(sitemap.includes(`<loc>${canonical}</loc>`), indexable);
  if (!indexable) assert.match(html, /name="robots" content="noindex,follow"/);
}
const home = await read('/');
assert.match(home, /"@type":"WebSite"/);
assert.ok(home.includes('id="themes"'));
// The home page is rendered by Astro components (#48); it must not fall back to the hydrated V5 template engine.
assert.ok(
  !home.includes('window.__SIAM_REAL_HOME') && !home.includes('dc-core.js'),
  'home page ships the retired template engine',
);
assert.ok(!home.includes('มูไต้หวัน ขอคู่ที่วัดหลงซาน'));
assert.ok(!home.includes('SBT-JP01'));
// Responsive optimised hero. It has no priority boost: LCP is the headline text (#13).
const hero = home.match(/<img\b[^>]*sizes="max\(100vw, 150vh\)"[^>]*>/)?.[0] ?? '';
assert.match(hero, /\bsrcset="[^"]+\.(?:avif|webp) \d+w/, 'hero has a responsive srcset');
assert.match(hero, /\bsrc="[^"]+\.(?:avif|webp)"/, 'hero src is optimised');
assert.ok(!/<link rel="preload" as="image"/.test(home), 'home hero must not be preloaded');
assert.match(await read('/assets/css/site.css'), /@media/);
assert.ok(!home.includes('href="/th/#tours"'));
const bookingStatus = await read('/booking-status.html');
assert.ok(bookingStatus.includes('การจองของฉัน'));
assert.ok(bookingStatus.includes('id="bookings"'));
assert.ok(!bookingStatus.includes('SBT-2570-0142'));
const englishBookings = await read('/en/booking-status.html');
assert.ok(englishBookings.includes('lang="en"'));
assert.ok(englishBookings.includes('My bookings'));

const expected = SIAM_TOURS_FILE ? releasedTours.parse(JSON.parse(await readFile(SIAM_TOURS_FILE, 'utf8'))) : [];
const imported = SIAM_ITRAVELS_FILE ? JSON.parse(await readFile(SIAM_ITRAVELS_FILE, 'utf8')) : [];
const release = JSON.parse(await read('/release.json'));
assert.equal(release.release, SIAM_RELEASE_ID ?? 'local');
assert.deepEqual(
  release.tours,
  expected.map(({ slug }) => slug),
);
if (expected.length) {
  for (const { slug } of expected) {
    const detail = await read(`/tour/${slug}/`);
    assert.ok(detail.includes('รอบเดินทางและราคา'));
    assert.ok(detail.includes('rel="canonical"'));
  }
}
if (imported.length) {
  const catalogue = await read('/tours.html');
  assert.ok(!home.includes('ทัวร์ทดสอบ: มูไต้หวัน'));
  assert.ok(!catalogue.includes('ขณะนี้ยังไม่มีทัวร์ที่เปิดจอง'));
  assert.ok(!catalogue.includes('<h2 class="h" style="font-size:22px;margin:0 0 8px">ทัวร์จาก iTravels</h2>'));
  assert.equal(catalogue.match(/<article class="card[^"]*" data-imported-tour/g)?.length, imported.length);
  assert.ok(!home.includes('height: 1305px'), 'Featured tours must grow with real content');
  for (const tour of imported) {
    const path = importedTourPath(tour.code);
    assert.ok(catalogue.includes(path), `Catalogue links to ${path}`);
    assert.ok(sitemap.includes(new URL(path, site).href), `Sitemap includes ${path}`);
  }
  for (const tour of homeTours) assert.ok(home.includes(tour.path), `Home links to featured ${tour.code}`);
  // Featured tour cards are the only articles with data-key (src/components/home/Tours.astro).
  assert.equal(
    home.match(/<article class="card" data-key=/g)?.length ?? 0,
    homeTours.length,
    'one featured card per home tour',
  );
  for (const tour of live ? imported.slice(0, 2) : imported) {
    const detail = await read(importedTourPath(tour.code));
    assert.ok(
      detail.includes(importedInquiryLink(tour.code).replaceAll('&', '&amp;')),
      `Facebook inquiry for ${tour.code}`,
    );
    // Supplier tours take only a deposit; seats are confirmed by phone before the balance is charged.
    assert.ok(
      !detail.includes('/api/checkout'),
      `Supplier tour ${tour.code} cannot charge in full before staff confirmation`,
    );
    assert.ok(detail.includes('หากที่นั่งเต็มคืนเงินมัดจำเต็มจำนวน'), `Deposit refund promise on ${tour.code}`);
  }
}
for (const locale of ['th', 'en']) {
  const catalogue = await read(locale === 'th' ? '/tours.html' : '/en/tours/');
  assert.match(catalogue, new RegExp(`<html lang="${locale}"`));
  for (const group of destinations(expected)) {
    const path = destinationPath(locale, group.key);
    assert.ok(catalogue.includes(path));
    const destination = await read(path);
    assert.ok(destination.includes(`rel="canonical" href="${new URL(path, site).href}"`));
    assert.ok(sitemap.includes(`<loc>${new URL(path, site).href}</loc>`));
    for (const tour of group.tours) assert.ok(destination.includes(tourPath(locale, tour.slug)));
  }
  for (const { id, slug, published } of expected) {
    const path = tourPath(locale, slug);
    const detail = await read(path);
    assert.ok(catalogue.includes(path), `Catalogue links to ${path}`);
    assert.ok(
      sitemap.includes(new URL(path, SIAM_SITE_URL ?? 'http://localhost:8787').href),
      `Sitemap includes ${path}`,
    );
    assert.ok(detail.includes(`href="https://m.me/SIAMBURITRAVELTOUR?ref=${id}"`));
    assert.match(detail, new RegExp(`<code\\b[^>]*>${id}</code>`));
    assert.ok(detail.includes('application/ld+json'));
    assert.ok(detail.includes('hreflang="th"'));
    assert.ok(detail.includes('hreflang="en"'));
    assert.ok(detail.includes(escapeText(published[locale].title)), `Tour title appears on ${path}`);
    if (published.photos[0].smallUrl) assert.ok(detail.includes('srcset='));
    assert.ok(
      detail.includes(`alt="${escapeAttribute(published.photos[0].alt[locale])}"`),
      `Tour image description appears on ${path}`,
    );
  }
}
assert.match(await read('/admin/'), /Siam tour Admin/);
if (live) {
  const denied = await fetch(new URL('/api/admin/tour-release', SIAM_SMOKE_URL ?? SIAM_SITE_URL), { method: 'POST' });
  assert.equal(denied.status, 401);
  const config = await fetch(new URL('/api/admin/config', SIAM_SMOKE_URL ?? SIAM_SITE_URL));
  assert.equal(config.status, 200);
  assert.ok((await config.json()).key);
}

function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

function escapeText(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
