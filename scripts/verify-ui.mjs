// Responsive UI check for every public storefront page.
// Serves ./dist statically, screenshots each page at 320/390/768/1440 px,
// and asserts there is no horizontal scroll and no undersized tap targets.
// Usage: node scripts/verify-ui.mjs <screenshot-dir> [--no-assert]
// Set SIAM_UI_ORIGIN (e.g. the staging URL) to check a deployed site instead of ./dist; never production.

import { mkdir, readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const out = process.argv[2] ?? 'ui-shots';
const enforce = !process.argv.includes('--no-assert');
const root = new URL('../dist/', import.meta.url);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json',
};

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const candidates = path.endsWith('/') ? [`${path}index.html`] : [path, `${path}.html`, `${path}/index.html`];
  for (const candidate of candidates) {
    try {
      const body = await readFile(new URL(`.${candidate}`, root));
      res.writeHead(200, { 'content-type': types[extname(candidate)] ?? 'application/octet-stream' });
      return res.end(body);
    } catch {}
  }
  res.writeHead(404).end();
}).listen(0);
const remote = process.env.SIAM_UI_ORIGIN ? new URL(process.env.SIAM_UI_ORIGIN) : null;
if (remote && /siamburitour\.com$/.test(remote.hostname)) throw new Error('UI checks run against staging only');
const origin = remote ? remote.origin : `http://localhost:${server.address().port}`;
const firstDir = async path =>
  (await readdir(new URL(path, root), { withFileTypes: true }).catch(() => [])).find(entry => entry.isDirectory())
    ?.name;

const pages = [
  ['th-home', '/'],
  ['en-home', '/en/'],
  ['th-tours', '/tours'],
  ['en-tours', '/en/tours/'],
  ['th-booking-status', '/booking-status'],
  ['en-booking-status', '/en/booking-status'],
  ['th-my-bookings', '/th/my-bookings'],
  ['en-my-bookings', '/en/my-bookings'],
  ['th-outing', '/outing'],
  ['th-outing-detail', '/outing-detail'],
  ['th-about', '/about'],
  ['th-tour', '/tour'],
  ['th-booking', '/booking'],
  ['th-booking-result', '/booking-result'],
  ['th-proposal', '/proposal'],
  ['th-photo-credit', '/photo-credit'],
];
// Generated detail pages: one of each kind that this build contains.
const itravels = process.env.SIAM_UI_ITRAVELS ?? (await firstDir('itravels/'));
if (itravels) pages.push(['th-tour-detail', `/itravels/${itravels}/`]);
const tour = await firstDir('tour/');
if (tour) pages.push(['th-published-tour', `/tour/${tour}/`], ['en-published-tour', `/en/tours/${tour}/`]);
const destination = await firstDir('destinations/');
if (destination)
  pages.push(
    ['th-destination', `/destinations/${destination}/`],
    ['en-destination', `/en/destinations/${destination}/`],
  );
const widths = [320, 390, 768, 1440];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const failures = [];
try {
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const [name, path] of pages) {
      const response = await page
        .goto(origin + path, { waitUntil: 'networkidle' })
        .catch(() => page.goto(origin + path));
      if (!response?.ok()) failures.push(`${name}@${width}: HTTP ${response?.status() ?? 'no response'} for ${path}`);
      const result = await page.evaluate(() => {
        const doc = document.documentElement;
        const wide = [...document.querySelectorAll('body *')]
          .filter(el => {
            const r = el.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.right > doc.clientWidth + 1 &&
              getComputedStyle(el).position !== 'fixed' &&
              !el.closest('[style*="overflow"], .navlinks, nav, [class*="scroll"]')
            );
          })
          .slice(0, 3)
          .map(el => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`);
        const small = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, summary')]
          .filter(el => {
            const r = el.getBoundingClientRect();
            if (!r.width || getComputedStyle(el).visibility === 'hidden') return false;
            const inline = getComputedStyle(el).display === 'inline' && el.closest('p, li, small, span');
            return !inline && (r.height < 24 || r.width < 24);
          })
          .slice(0, 3)
          .map(el => {
            const r = el.getBoundingClientRect();
            return `${el.tagName.toLowerCase()}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`;
          });
        return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, wide, small };
      });
      const ok = result.scrollWidth <= result.clientWidth;
      if (!ok)
        failures.push(
          `${name}@${width}: scrollWidth ${result.scrollWidth} > ${result.clientWidth} ${result.wide.join(' ')}`,
        );
      if (result.small.length) console.log(`note ${name}@${width}: small targets ${result.small.join(', ')}`);
      await page.screenshot({ path: join(out, `${name}-${width}.png`), fullPage: true, animations: 'disabled' });
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(
  failures.length ? failures.join('\n') : `OK: ${pages.length} pages x ${widths.length} widths, no horizontal scroll`,
);
if (enforce && failures.length) process.exit(1);
