import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { releasedTours, tourPath } from '../src/lib/tours.mjs';

const { SIAM_TOURS_FILE, SIAM_RELEASE_ID, SIAM_SITE_URL, SIAM_ARTIFACT_DIR = 'dist' } = process.env;
const live = process.argv.includes('--live');

async function read(path) {
  if (live) {
    const response = await fetch(new URL(path, SIAM_SITE_URL), {
      headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200, path);
    return response.text();
  }
  const local = path.endsWith('/') ? `${path}index.html` : path;
  return readFile(join(SIAM_ARTIFACT_DIR, local), 'utf8');
}

for (const page of ['index', 'tours', 'tour', 'booking', 'booking-status', 'outing', 'outing-detail', 'about']) {
  const source = await readFile(`siamburi-v5/${page}.html`, 'utf8');
  assert.equal(await read(page === 'index' ? '/' : `/${page}.html`), source, `V5 page: ${page}`);
}
assert.match(await read('/assets/css/site.css'), /@media/);

const expected = SIAM_TOURS_FILE ? releasedTours.parse(JSON.parse(await readFile(SIAM_TOURS_FILE, 'utf8'))) : [];
const release = JSON.parse(await read('/release.json'));
assert.equal(release.release, SIAM_RELEASE_ID ?? 'local');
assert.deepEqual(release.tours, expected.map(({ slug }) => slug));
const sitemap = await read('/sitemap.xml');
for (const locale of ['th', 'en']) {
  const catalogue = await read(`/${locale}/`);
  assert.match(catalogue, new RegExp(`<html lang="${locale}"`));
  for (const { slug, published } of expected) {
    const path = tourPath(locale, slug);
    const detail = await read(path);
    assert.ok(catalogue.includes(path), `Catalogue links to ${path}`);
    assert.ok(sitemap.includes(new URL(path, SIAM_SITE_URL ?? 'http://localhost:8787').href), `Sitemap includes ${path}`);
    assert.ok(detail.includes('application/ld+json'));
    assert.ok(detail.includes('hreflang="th"'));
    assert.ok(detail.includes('hreflang="en"'));
    assert.ok(detail.includes(escapeText(published[locale].title)), `Tour title appears on ${path}`);
    if (published.photos[0].smallUrl) assert.ok(detail.includes('srcset='));
    assert.ok(detail.includes(`alt="${escapeAttribute(published.photos[0].alt[locale])}"`), `Tour image description appears on ${path}`);
  }
}
assert.match(await read('/admin/'), /Siam tour Admin/);
if (live) {
  const denied = await fetch(new URL('/api/admin/tour-release', SIAM_SITE_URL), { method: 'POST' });
  assert.equal(denied.status, 401);
  const config = await fetch(new URL('/api/admin/config', SIAM_SITE_URL));
  assert.equal(config.status, 200);
  assert.ok((await config.json()).key);
}

function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

function escapeText(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
