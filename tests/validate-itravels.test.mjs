import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { liveTourCount, validateExport } from '../scripts/validate-itravels.mjs';

const tours = JSON.parse(readFileSync(new URL('./fixtures/seo-itravels.json', import.meta.url), 'utf8'));

test('the fixture export is valid', () => {
  assert.deepEqual(validateExport(tours, 2), []);
});

test('rejects a non-array or empty export', () => {
  assert.deepEqual(validateExport({}), ['export is not an array']);
  assert.deepEqual(validateExport([]), ['export has no tours']);
});

test('rejects a tour count drop of more than 30%', () => {
  assert.match(validateExport(tours, 3).join(), /fell from 3 to 2/);
  assert.deepEqual(validateExport(tours, 2), []);
  assert.deepEqual(validateExport(tours, null), []);
});

test('rejects bad prices, dates, seats and duplicates', () => {
  const bad = structuredClone(tours);
  bad[0].periods[0].adultPrice = 0;
  bad[0].periods[1].start = '2027-13-40';
  bad[0].periods[1].available = -1;
  bad[1].code = bad[0].code;
  const problems = validateExport(bad).join('\n');
  assert.match(problems, /price must be positive/);
  assert.match(problems, /invalid dates/);
  assert.match(problems, /invalid seat count/);
  assert.match(problems, /duplicate code/);
});

test('counts live tours from the freshness ledger', () => {
  assert.equal(liveTourCount({ '/itravels/A/': {}, '/itravels/B/': {}, '/other': {} }), 2);
  assert.equal(liveTourCount(null), null);
  assert.equal(liveTourCount({}), null);
});
