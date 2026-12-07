import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const template = await readFile('siamburi-v5/index.html', 'utf8');
const layout = await readFile('src/layouts/SiamburiV5.astro', 'utf8');

test('theme picker uses the 3D theme illustrations', async () => {
  for (const id of ['mu', 'history', 'food', 'nature', 'shop']) {
    assert.match(template, new RegExp(`${id}: 'assets/img/theme-${id}\\.jpg'`));
    await access(`siamburi-v5/assets/img/theme-${id}.jpg`);
  }
});

test('theme panel tour cards stack on phones so Thai names stay readable', () => {
  const mobile = layout.match(/@media\(max-width:640px\)\{([\s\S]*?)\n  \}/)?.[1] ?? '';
  assert.match(mobile, /\.themepanel a\.card\{[^}]*flex-wrap:wrap/);
  assert.match(mobile, /\.themepanel a\.card>span:first-child\{[^}]*width:100%/);
});
