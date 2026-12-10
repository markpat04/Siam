// Screenshots pages of a running build at desktop and mobile widths, logging lang and language-switch target.
// Usage: node scripts/screenshot-pages.mjs <outDir> <port> /path ...
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out, port, ...paths] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, 'desktop'], [390, 844, 'mobile']]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
  for (const p of paths) {
    const res = await page.goto(`http://localhost:${port}${p}`, { waitUntil: 'load', timeout: 30000 }).catch(e => null);
    const name = (p.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home');
    await page.waitForTimeout(800); await page.screenshot({ path: `${out}/${name}-${tag}.png` });
    const lang = await page.evaluate(() => document.documentElement.lang).catch(() => '?');
    const sw = await page.locator('a[hreflang]').first().getAttribute('href').catch(() => null);
    console.log(tag, p, res?.status(), 'lang=' + lang, 'switch=' + sw);
  }
}
await browser.close();
