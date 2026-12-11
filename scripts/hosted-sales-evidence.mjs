// #10 hosted evidence on already-paid sandbox bookings: Admin sales API and screenshots.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const env = process.env;
const site = new URL(env.SIAM_SITE_URL);
assert.ok(
  ['https://siam-staging.mark254741.workers.dev', 'https://siamburitour.com'].includes(site.origin),
  'Refuse non-staging site',
);
const tour = env.SIAM_DIAG_TOUR,
  refundBooking = env.SIAM_DIAG_BOOKING;
assert.match(tour, /^[\da-f-]{36}$/);
assert.match(refundBooking, /^[\da-f-]{36}$/);
const dir = env.SIAM_HOSTED_EVIDENCE_DIR || 'sales-evidence';
await mkdir(dir, { recursive: true });
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_SECRET_KEY, opts);
const staff = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_PUBLISHABLE_KEY, opts);
const checked = r => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};
const login = { email: `sales-staff-${randomUUID()}@example.com`, password: randomUUID() };
const report = { checks: [] };
let staffUser, browser;
try {
  staffUser = checked(
    await service.auth.admin.createUser({
      ...login,
      email_confirm: true,
      app_metadata: { siam_role: 'staff', siam_refund: 'true' },
    }),
  ).user;
  checked(await staff.auth.signInWithPassword(login));
  const factor = checked(await staff.auth.mfa.enroll({ factorType: 'totp' }));
  checked(await staff.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  const token = checked(await staff.auth.getSession()).session.access_token;
  const get = async (q, t = token) =>
    fetch(new URL(`/api/admin/sales?${q}`, site), { headers: { authorization: `Bearer ${t}` } });
  const all = await (await get(`tour=${tour}`)).json();
  const web = all.rows.find(r => r.channel === 'web'),
    messenger = all.rows.find(r => r.channel === 'messenger');
  assert.equal(Number(web.payments_satang), 15000);
  assert.equal(Number(web.refunds_satang), 15000);
  assert.equal(Number(web.after_refunds_satang), 0);
  assert.equal(Number(web.net_satang), Number(web.after_refunds_satang) - Number(web.fees_satang));
  assert.equal(Number(messenger.payments_satang), 12000);
  assert.equal(Number(messenger.refunds_satang), 0);
  assert.ok(Number(messenger.fees_satang) > 0);
  assert.deepEqual(
    (await (await get(`tour=${tour}&channel=web`)).json()).rows.map(r => r.channel),
    ['web'],
  );
  assert.deepEqual(
    (await (await get(`tour=${tour}&channel=messenger`)).json()).rows.map(r => r.channel),
    ['messenger'],
  );
  assert.deepEqual((await (await get(`tour=${tour}&departure=${web.departure_id}`)).json()).rows.length, 2);
  assert.equal((await fetch(new URL(`/api/admin/sales?tour=${tour}`, site))).status, 401);
  report.rows = all.rows;
  report.discrepancies = all.discrepancies.length;
  report.checks.push(
    '#10 Admin sales from Stripe balance transactions: web 150 paid / 150 refunded / 0 after refunds, fees and net separate; messenger 120 paid with fees; tour, departure and channel filters isolate rows; unauthenticated denied',
  );
  browser = await chromium.launch();
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await page.goto(new URL('/admin/', site).href);
    await page.locator('#signin').getByLabel('Email', { exact: true }).fill(login.email);
    await page.getByLabel('Password').fill(login.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const otp = page.getByLabel('Six-digit authenticator code');
    await otp.evaluate(input => {
      input.style.webkitTextSecurity = 'disc';
    });
    await otp.fill(totp(factor.totp.secret));
    await page.getByRole('button', { name: 'Verify code' }).click();
    await page.locator('#booking-reference').fill(refundBooking);
    await page.getByRole('button', { name: 'Search bookings' }).click();
    await page
      .locator('#booking-result')
      .getByText(/succeeded/)
      .first()
      .waitFor();
    await page.locator('#booking-result').screenshot({ path: join(dir, `admin-booking-refund-${width}.png`) });
    await page.locator('#sales-filter input[name="tour"]').fill(tour);
    await page.locator('#sales-filter button').first().click();
    await page.locator('#sales-result').getByText('messenger').first().waitFor();
    await page
      .locator('#sales-title')
      .locator('..')
      .screenshot({ path: join(dir, `admin-sales-${width}.png`) });
    report[`overflow${width}`] = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await context.close();
  }
  report.checks.push('Admin booking refund status and sales table captured at 390px and 1440px');
  report.passed = true;
} finally {
  await browser?.close();
  if (staffUser) checked(await service.auth.admin.deleteUser(staffUser.id));
  await writeFile(join(dir, 'report.json'), JSON.stringify(report, null, 2));
}
console.info(JSON.stringify(report, null, 2));
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret].map(character => alphabet.indexOf(character).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(chunk => Number.parseInt(chunk, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
