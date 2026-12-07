import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fillThemePanel, must } from '../src/lib/v5-theme-panel.mjs';

const template = (await readFile('siamburi-v5/index.html', 'utf8')).replaceAll('href="tour.html"', 'href="/tours"');
const section = template.match(/<div class="themepanel"[\s\S]*?(?=<!-- TOURS -->)/)[0];
const tour = (n, image = `https://img.example/${n}.webp`) => [`Tour ${n}`, `Japan · ${n} days`, `${n}0,000`, '#FFEBDB', `/itravels/T${n}/`, image, 9];

test('theme cards link to and show the real tours', () => {
  const html = fillThemePanel(section, [tour(1), tour(2), tour(3)]);
  assert.deepEqual([...html.matchAll(/<a class="card" href="([^"]+)"/g)].map(m => m[1]), ['/itravels/T1/', '/itravels/T2/', '/itravels/T3/']);
  for (const text of ['Tour 3', 'Japan · 2 days', '฿10,000', 'https://img.example/3.webp']) assert.ok(html.includes(text), text);
  for (const sample of ['วัดหลงซาน', '฿22,900', 'ในประเทศ · 1 วัน', 'mu-inari.jpg']) assert.ok(!html.includes(sample), sample);
});

test('placeholder cards without a real tour are removed, not shown as sample tours', () => {
  const html = fillThemePanel(section, [tour(1, null)]);
  assert.equal([...html.matchAll(/<a class="card"/g)].length, 1);
  assert.ok(!html.includes('ศาลเจ้าจิ้งจอก') && !html.includes('mu-longshan.jpg'));
  assert.equal(fillThemePanel(section, []).includes('<a class="card"'), false);
});

test('a template change that removes an anchor fails the build', () => {
  assert.throws(() => must('<p>x</p>', 'href="/tours"', ''), /no longer contains/);
});
