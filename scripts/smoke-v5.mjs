import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const site = new URL(process.env.SIAM_SITE_URL);
const destination = process.env.SIAM_DESIGN_EVIDENCE_DIR;
const pages = [
  ['home', '/'],
  ['tours', '/tours'],
  ['booking-status', '/booking-status'],
  ['bookings-en', '/en/booking-status/'],
  ['proposal', '/proposal'],
  ['outing', '/outing'],
  ['about', '/about'],
];

await mkdir(destination, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [device, viewport] of Object.entries({
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 },
  })) {
    const context = await browser.newContext({
      viewport,
      reducedMotion: 'reduce',
      ...(device === 'desktop' ? { recordVideo: { dir: destination, size: { width: 1280, height: 800 } } } : {}),
    });
    const page = await context.newPage();
    try {
      for (const [name, path] of pages) {
        const url = new URL(path, site);
        const response = await page.goto(url.href, { waitUntil: 'networkidle' });
        assert.equal(response.status(), 200, path);
        assert.equal(await page.locator('html').getAttribute('lang'), name === 'bookings-en' ? 'en' : 'th', path);
        if (name === 'home') {
          const hero = page.locator('section[aria-label="ปลายทางแนะนำ"] img[srcset]');
          await hero.first().waitFor();
          assert.match(await hero.first().evaluate(image => image.currentSrc), /\.(?:avif|webp)$/);
        }
        for (const link of await page
          .locator('link[rel="stylesheet"], script[src], img[src]')
          .evaluateAll(elements => elements.map(element => element.src || element.href))) {
          if (new URL(link).origin !== site.origin) continue;
          const asset = await page.request.get(link);
          assert.ok(asset.ok(), `Could not load ${new URL(link).pathname} on ${path}`);
        }
        await page.screenshot({
          path: join(destination, `${device}-${name}.png`),
          animations: 'disabled',
          fullPage: true,
        });
      }
      if (device === 'desktop') {
        await page.goto(site.href);
        await page.locator('a[href="tours.html"]:visible').first().click();
        await page.waitForURL(url => /^\/tours(?:\.html)?\/?$/.test(url.pathname));
        const published = page.locator('#published-tours a[href^="/tour/"]:visible').first();
        if (await published.count()) {
          await published.click();
          await page.waitForURL(url => /^\/tour\/[a-z0-9-]+\/?$/.test(url.pathname));
          await page.screenshot({ path: join(destination, 'desktop-published-tour.png'), animations: 'disabled' });
        } else {
          await page.getByText('ขณะนี้ยังไม่มีทัวร์ที่เปิดจอง').first().waitFor();
        }
        await page.goto(new URL('/booking-status', site).href);
        await page.getByRole('heading', { name: 'การจองของฉัน' }).waitFor();
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
