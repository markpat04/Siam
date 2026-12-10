import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { alternatesFor, pagePairs, xDefault } from '../src/lib/i18n.mjs';

test('either language version of a fixed page finds both', () => {
  assert.deepEqual(alternatesFor('/about'), { th: '/about', en: '/en/about' });
  assert.deepEqual(alternatesFor('/en/about'), { th: '/about', en: '/en/about' });
  assert.deepEqual(alternatesFor('/en/tours'), { th: '/tours', en: '/en/tours/' });
  assert.deepEqual(alternatesFor('/nowhere'), {});
});

test('English is x-default, Thai only when there is no English twin', () => {
  assert.equal(xDefault({ th: '/', en: '/en/' }), '/en/');
  assert.equal(xDefault({ th: '/itravels/X/' }), '/itravels/X/');
});

test('every English page sits under /en/ and every Thai page outside it', () => {
  for (const [th, en] of pagePairs) {
    assert.ok(en.startsWith('/en/'), en);
    assert.ok(!th.startsWith('/en/'), th);
  }
});

test('storefront pages agree with the route map', () => {
  const source = readFileSync(new URL('../src/lib/storefront-pages.ts', import.meta.url), 'utf8');
  for (const [, path, en] of source.matchAll(/path: '([^']+)', en: '([^']+)'/g)) {
    assert.deepEqual(alternatesFor(path), { th: path, en }, path);
  }
});

// Runs against a build (npm run build) when one exists: hreflang must never point at a missing page.
const dist = new URL('../dist/', import.meta.url);
test('every built page that links to a language twin has that twin built', { skip: !existsSync(dist) }, () => {
  const file = path => {
    const clean = path.replace(/^\//, '');
    return [`${clean}index.html`, `${clean}.html`, `${clean}/index.html`].map(f => new URL(f, dist)).find(existsSync);
  };
  for (const [th, en] of pagePairs) {
    const thFile = file(th);
    if (!thFile) continue;
    const html = readFileSync(thFile, 'utf8');
    if (!html.includes(`hreflang="en"`)) continue;
    assert.ok(file(en), `${th} links to ${en}, which was not built`);
    const enHtml = readFileSync(file(en), 'utf8');
    assert.match(enHtml, /<html lang="en"/, en);
    assert.match(enHtml, /data-lang-switch="th"/, `${en} has a switch back to Thai`);
  }
});
