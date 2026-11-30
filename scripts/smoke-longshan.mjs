import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const site = 'https://siam-staging.mark254741.workers.dev';
const slug = 'mu-taiwan-longshan-test';
const release = await (await fetch(`${site}/release.json`, { cache: 'no-store' })).json();
assert.ok(release.tours.includes(slug), 'Longshan test tour is not in the deployed snapshot');
const videoDirectory = await mkdtemp(join(tmpdir(), 'siam-longshan-video-'));
const browser = await chromium.launch();
try {
  await mkdir('docs/evidence/staging-v5', { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 },
    recordVideo: { dir: videoDirectory, size: { width: 1280, height: 900 } } });
  const page = await context.newPage();
  const home = await page.goto(`${site}/tours#published-tours`);
  assert.equal(home.status(), 200);
  const card = page.locator(`#published-tours a[href="/tour/${slug}/"]`);
  await card.waitFor();
  await card.click();
  assert.equal(new URL(page.url()).pathname, `/tour/${slug}/`);
  await page.getByRole('heading', { name: /มูไต้หวัน ขอคู่ที่วัดหลงซาน/ }).waitFor();
  const image = page.locator(`img[src="${site}/assets/img/mu-longshan.jpg"]`);
  await image.waitFor();
  const messenger = page.getByRole('link', { name: /Messenger|สอบถาม/ }).last();
  assert.match(await messenger.getAttribute('href'), /facebook\.com|m\.me/);
  await page.locator('[name="adults"]').fill('2');
  await page.locator('[name="children"]').fill('1');
  await page.getByRole('button', { name: 'เช็กราคา' }).click();
  await page.getByText(/3,751\.25/).waitFor();
  await page.getByText(/2027-02-14/).waitFor();
  await page.screenshot({ path: 'docs/evidence/staging-v5/longshan-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'docs/evidence/staging-v5/longshan-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'เลือกรอบเดินทาง' }).click();
  await page.getByLabel('อีเมล', { exact: true }).waitFor();
  await page.screenshot({ path: 'docs/evidence/staging-v5/longshan-signin.png', fullPage: true });
  await context.close();
  await page.video().saveAs('docs/evidence/staging-v5/longshan-navigation.webm');
  console.info(`Verified ${page.url()} with THB 3,751.25 quote, Messenger link and email sign-in entry.`);
} finally {
  await browser.close();
  await rm(videoDirectory, { recursive: true, force: true });
}
