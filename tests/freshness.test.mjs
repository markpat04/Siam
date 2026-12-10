import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildLedger, importedTourFingerprint, resolveLastmod } from '../src/lib/freshness.mjs';
import { importedTourPath } from '../src/lib/itravels.mjs';

const tours = JSON.parse(readFileSync(new URL('./fixtures/seo-itravels.json', import.meta.url), 'utf8'));
const today = '2026-12-10';
const path = importedTourPath(tours[0].code);
const clone = value => structuredClone(value);

test('the fingerprint is stable for the same data and ignores build time', () => {
  assert.equal(importedTourFingerprint(tours[0], today), importedTourFingerprint(clone(tours[0]), today));
});

test('price, seat and period changes change the fingerprint', () => {
  const base = importedTourFingerprint(tours[0], today);
  for (const change of [
    t => {
      t.periods[0].adultPrice = 14900;
    },
    t => {
      t.periods[1].available = 2;
    },
    t => {
      t.periods.push({ ...t.periods[0], code: 'P3', start: '2027-05-10', end: '2027-05-12' });
    },
  ]) {
    const tour = clone(tours[0]);
    change(tour);
    assert.notEqual(importedTourFingerprint(tour, today), base);
  }
});

test('a period expiring changes the fingerprint because it leaves the page', () => {
  assert.notEqual(importedTourFingerprint(tours[0], today), importedTourFingerprint(tours[0], '2027-03-11'));
});

test('lastmod keeps the previous date while data is unchanged and moves when it changes', () => {
  const first = buildLedger(tours, importedTourPath, null, '2026-12-01');
  assert.equal(resolveLastmod(path, first[path].hash, first, today), '2026-12-01');
  assert.equal(resolveLastmod(path, 'different', first, today), today);
  assert.equal(resolveLastmod('/itravels/NEW/', 'x', first, today), today);
  const repriced = clone(tours);
  repriced[0].periods[0].adultPrice = 14900;
  const second = buildLedger(repriced, importedTourPath, first, today);
  assert.equal(second[path].lastmod, today);
  assert.equal(second[importedTourPath(tours[1].code)].lastmod, '2026-12-01');
});

test('with no previous ledger lastmod is omitted instead of guessed', () => {
  assert.equal(resolveLastmod(path, 'x', null, today), undefined);
});

test('a corrupt previous date is not carried forward', () => {
  const first = buildLedger(tours, importedTourPath, null, today);
  first[path].lastmod = 'yesterday';
  assert.equal(resolveLastmod(path, first[path].hash, first, today), today);
});
