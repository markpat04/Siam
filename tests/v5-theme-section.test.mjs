import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';
import { themes } from '../src/lib/v5-home-content.mjs';

const page = await readFile('src/pages/index.astro', 'utf8');

test('theme picker uses the 3D theme illustrations', async () => {
  for (const id of ['mu', 'history', 'food', 'nature', 'shop']) {
    assert.equal(themes.find(theme => theme.id === id)?.illo, `theme-${id}.jpg`);
    await access(`siamburi-v5/assets/img/theme-${id}.jpg`);
  }
});

test('theme panel tour cards stack on phones so Thai names stay readable', () => {
  const mobile = page.match(/@media\(max-width:640px\)\{([\s\S]*?)\n {2}\}/)?.[1] ?? '';
  assert.match(mobile, /\.themepanel a\.card\{[^}]*flex-wrap:wrap/);
  assert.match(mobile, /\.themepanel a\.card>span:first-child\{[^}]*width:100%/);
});

test('home page is rendered by components, not by patching the prototype template', async () => {
  assert.doesNotMatch(page, /SiamburiV5|siamburi-v5\/index\.html|dc-core|morphdom/);
  const script = await readFile('src/scripts/v5-home.ts', 'utf8');
  assert.doesNotMatch(script, /dc-core|morphdom|DCLogic/);
});
