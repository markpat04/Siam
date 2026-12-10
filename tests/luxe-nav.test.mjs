import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { samePage } from '../src/scripts/luxe-nav.ts';

test('samePage ignores .html, index and trailing slashes', () => {
  assert.ok(samePage('/tours.html', '/tours'));
  assert.ok(samePage('/en/tours/', '/en/tours'));
  assert.ok(samePage('/index.html', '/'));
  assert.ok(samePage('/en/index.html', '/en/'));
  assert.ok(!samePage('/outing', '/outing-detail'));
});

test('header inventory lists links in order with accessible names', () => {
  const out = JSON.parse(execFileSync(process.execPath, ['scripts/header-inventory.mjs', 'tests/fixtures/header-inventory'], { encoding: 'utf8' }));
  assert.deepEqual(out['page.html'], [[['/tours', 'ทัวร์'], ['tel:0863187103', 'โทร 086-318-7103'], ['tours.html', 'ทัวร์ที่บันทึกไว้']]]);
});
