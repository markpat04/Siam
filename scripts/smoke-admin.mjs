import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createTestHarness } from 'wrangler';
import { tourPath } from '../src/lib/tours.mjs';

const { SIAM_SUPABASE_URL, SIAM_SUPABASE_PUBLISHABLE_KEY, SIAM_SUPABASE_SECRET_KEY } = process.env;
const evidence = process.env.SIAM_HOSTED_EVIDENCE_DIR;
const hosted = Boolean(evidence);
const database = new URL(SIAM_SUPABASE_URL);
assert.equal(database.hostname, hosted ? 'ovqejzknhfffnytkxkcx.supabase.co' : '127.0.0.1');
if (hosted) await mkdir(evidence, { recursive: true });
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(SIAM_SUPABASE_URL, SIAM_SUPABASE_SECRET_KEY, options);
const staff = createClient(SIAM_SUPABASE_URL, SIAM_SUPABASE_PUBLISHABLE_KEY, options);
const slug = `admin-smoke-${randomUUID()}`;
const login = { email: `${slug}@example.com`, password: randomUUID() };
const directory = await mkdtemp(join(tmpdir(), 'siam-tour-'));
const snapshot = join(directory, 'tours.json');
const artifactDirectory = join(directory, 'storefront');
const config = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
const admin = hosted ? null : worker(config.assets.directory);
const site = hosted ? new URL(process.env.SIAM_SITE_URL) : (await admin.listen()).url;
if (hosted) assert.equal(site.origin, 'https://siam-staging.mark254741.workers.dev');
const browser = await chromium.launch(
  process.env.SIAM_BROWSER_CHANNEL
    ? {
        channel: process.env.SIAM_BROWSER_CHANNEL,
      }
    : {},
);
const context = await browser.newContext(
  hosted
    ? {
        recordVideo: { dir: evidence, size: { width: 1280, height: 720 } },
      }
    : {},
);
const page = await context.newPage();
page.setDefaultTimeout(10000);
const { user } = checked(
  await service.auth.admin.createUser({
    ...login,
    email_confirm: true,
    app_metadata: { siam_role: 'staff' },
  }),
);

try {
  checked(await staff.auth.signInWithPassword(login));
  assert.equal(checked(await staff.rpc('can_manage_tours')), false);
  assert.equal((await staff.from('tours').insert({ slug })).error?.code, '42501');

  const factor = checked(await staff.auth.mfa.enroll({ factorType: 'totp' }));
  checked(await staff.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  assert.equal(checked(await staff.rpc('can_manage_tours')), true);
  await staff.auth.signOut();

  let tourImage = 'https://example.com/siam-tour.webp';
  if (hosted) {
    tourImage = new URL('/assets/img/tour-fuji.jpg', site).href;
  }
  await page.goto(new URL('/admin/', site).href);
  await page.locator('#signin').getByLabel('Email', { exact: true }).fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const otp = page.getByLabel('Six-digit authenticator code');
  if (hosted)
    await otp.evaluate(input => {
      input.style.webkitTextSecurity = 'disc';
    });
  await otp.fill(totp(factor.totp.secret));
  await page.getByRole('button', { name: 'Verify code' }).click();
  await page.getByRole('heading', { name: 'Edit draft' }).waitFor();
  await page.locator('#slug').fill(slug);
  await page.locator('#th-title').fill('เที่ยวอ่าวพังงา');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await status('Draft saved.');
  assert.equal(
    (await exportSnapshot()).some(tour => tour.slug === slug),
    false,
  );
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await status(/Complete both languages/);

  const details = {
    th: {
      title: 'เที่ยวอ่าวพังงา',
      destination: 'อ่าวพังงา',
      description: 'ทัวร์อ่าวพังงาหนึ่งวัน',
      itinerary: 'ล่องเรือตอนเช้า',
      pickup: 'โรงแรม',
      inclusions: 'อาหารกลางวัน',
      cancellation: 'ยกเลิกล่วงหน้า 24 ชั่วโมง',
      seoTitle: 'ทัวร์พังงา',
      seoDescription: 'เที่ยวอ่าวพังงากับ Siam',
    },
    en: {
      title: "Siam's Phang Nga Bay & Islands tour",
      destination: 'Phang Nga',
      description: 'A day on the bay',
      itinerary: 'Morning cruise',
      pickup: 'Hotel',
      inclusions: 'Lunch',
      cancellation: 'Cancel 24 hours in advance',
      seoTitle: 'Visit Phang Nga',
      seoDescription: 'Sail the bay with Siam',
    },
  };
  for (const [locale, fields] of Object.entries(details)) {
    for (const [field, value] of Object.entries(fields)) await page.locator(`#${locale}-${field}`).fill(value);
  }
  await page.getByRole('button', { name: 'Add image' }).click();
  if (!hosted)
    await page.route('https://example.com/siam-*.webp', route =>
      route.fulfill({
        path: 'prototypes/assets/img/photo-f111793521-500.webp',
      }),
    );
  await page.getByLabel('Image URL', { exact: true }).fill(tourImage);
  if (!hosted) await page.getByLabel('Mobile image URL (optional)').fill('https://example.com/siam-mobile.webp');
  await page.getByLabel('Thai image description').fill('เรือในอ่าวพังงา');
  await page.getByLabel('English image description').fill('Boat in Phang Nga Bay');
  await page.getByRole('button', { name: 'Preview draft' }).click();
  await page.getByRole('heading', { name: details.th.title }).waitFor();
  await page.getByRole('heading', { name: details.en.title }).waitFor();
  await page.getByRole('img', { name: 'Boat in Phang Nga Bay' }).waitFor();
  if (hosted) await page.screenshot({ path: join(evidence, 'admin-preview.png'), fullPage: true });

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await status(hosted ? /Storefront build queued/ : /Changes saved. Deployment could not be queued/);
  const published = (await exportSnapshot()).find(tour => tour.slug === slug);
  assert.deepEqual(published.published.en, details.en);
  assert.equal(published.published.th.title, details.th.title);
  await page.locator('#departure-editor').getByLabel('Travel date', { exact: true }).fill('2099-06-15');
  await page.getByLabel('Seat capacity').fill('6');
  await page.getByLabel('Adult price (THB)').fill('1500.50');
  await page.getByLabel('Child price (THB)').fill('750.25');
  await page.getByLabel('Open for booking').check();
  await page.getByRole('button', { name: 'Save departure' }).click();
  await status('Departure saved.');
  await checkRoutes(200);

  await page.getByRole('button', { name: 'Hide tour' }).click();
  await status(hosted ? /Storefront build queued/ : /Changes saved. Deployment could not be queued/);
  assert.equal(
    (await exportSnapshot()).some(tour => tour.slug === slug),
    false,
  );
  await checkRoutes(404);
  console.info(
    `Verified ${hosted ? 'hosted' : 'local'} Admin MFA, draft, validation, bilingual preview, published storefront and hide.`,
  );
} finally {
  await context.close();
  await browser.close();
  await admin?.close();
  await service.auth.admin.deleteUser(user.id);
  await service.from('tours').delete().eq('slug', slug);
  await rm(directory, { recursive: true, force: true });
}

function checked(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

async function status(message) {
  await page.locator('#status').filter({ hasText: message }).waitFor();
}

function run(args) {
  execFileSync(process.execPath, args, {
    env: {
      ...process.env,
      SIAM_TOURS_FILE: snapshot,
      SIAM_SITE_URL: site.origin,
      SIAM_ARTIFACT_DIR: artifactDirectory,
    },
    stdio: 'inherit',
  });
}

async function exportSnapshot() {
  run(['scripts/export-tours.mjs']);
  return JSON.parse(await readFile(snapshot, 'utf8'));
}

async function checkRoutes(status) {
  if (hosted) {
    const storefront = await page.context().newPage();
    try {
      for (const locale of ['th', 'en']) {
        const url = new URL(tourPath(locale, slug), site);
        const deadline = Date.now() + 10 * 60 * 1000;
        for (;;) {
          const response = await storefront.request.get(url.href, { headers: { 'Cache-Control': 'no-cache' } });
          if (response.status() === status) break;
          assert.ok(Date.now() < deadline, `Timed out waiting for HTTP ${status} at ${url.href}`);
          await new Promise(resolve => setTimeout(resolve, 10000));
        }
        const response = await storefront.goto(url.href);
        assert.equal(response.status(), status);
        if (status === 200) {
          if (locale === 'en') await checkHostedCustomer(storefront);
          await storefront.screenshot({ path: join(evidence, `storefront-${locale}.png`), fullPage: true });
          await storefront.setViewportSize({ width: 390, height: 844 });
          await storefront.screenshot({ path: join(evidence, `storefront-${locale}-mobile.png`), fullPage: true });
          await storefront.setViewportSize({ width: 1280, height: 720 });
        }
      }
      const home = await storefront.goto(site.href);
      assert.equal(home.status(), 200);
      const card = storefront.locator(`#published-tours a[href="${tourPath('th', slug)}"]`);
      if (status === 200) {
        await card.waitFor();
        await storefront.screenshot({ path: join(evidence, 'v5-published-home.png'), fullPage: true });
      } else assert.equal(await card.count(), 0);
    } finally {
      await storefront.close();
    }
    return;
  }
  run(['node_modules/astro/bin/astro.mjs', 'build', '--outDir', artifactDirectory]);
  run(['scripts/smoke-storefront.mjs']);
  const storefront = worker(artifactDirectory);
  let customerId;
  try {
    const address = (await storefront.listen()).url;
    for (const locale of ['th', 'en']) {
      const path = tourPath(locale, slug);
      const detail = await storefront.fetch(path);
      assert.equal(detail.status, status, path);
      if (status === 200) {
        const buyer = await context.newPage();
        await buyer.goto(new URL(path, address).href);
        await buyer.locator('[name="adults"]').fill('2');
        await buyer.locator('[name="children"]').fill('1');
        await buyer.getByRole('button', { name: locale === 'th' ? 'เช็กราคา' : 'Check price' }).click();
        await buyer.getByText(/3,751\.25/).waitFor();
        if (locale === 'en') {
          await buyer.getByRole('button', { name: 'Select departure' }).click();
          const email = `buyer-${randomUUID()}@example.com`;
          await buyer.getByLabel('Email address').fill(email);
          await buyer.getByRole('button', { name: 'Send sign-in email' }).click();
          const codeField = buyer.getByLabel('Email code');
          await codeField.waitFor();
          const mail = await inboxCode(email);
          await codeField.fill(mail === '000000' ? '111111' : '000000');
          await buyer.getByRole('button', { name: 'Verify email' }).click();
          await buyer.getByText('Invalid or expired code. Try again.').waitFor();
          await buyer.reload();
          await codeField.fill(mail);
          const verified = buyer.waitForResponse(
            response => response.url() === new URL('/auth/v1/verify', database).href && response.ok(),
          );
          await buyer.getByRole('button', { name: 'Verify email' }).click();
          const verifiedUser = (await (await verified).json()).user;
          assert.equal(verifiedUser.email, email);
          customerId = verifiedUser.id;
          await buyer.getByText('Signed in', { exact: true }).waitFor();
          await buyer.reload();
          await buyer.getByText('Signed in', { exact: true }).waitFor();
          await buyer.getByText('2099-06-15 · 2 adults · 1 child', { exact: true }).waitFor();
        }
        await buyer.close();
      }
    }
  } finally {
    await storefront.close();
    if (customerId) checked(await service.auth.admin.deleteUser(customerId));
  }
}

// Generated codes exercise hosted verification without sending mail. SMTP delivery
// and the configured email templates still require a separate delivery check.
async function checkHostedCustomer(buyer) {
  const email = `buyer-${randomUUID()}@example.com`;
  let customerId;
  let linkCustomerId;
  let code;
  const endpoint = new URL('/auth/v1/otp', database).href;
  await buyer.route(endpoint, async route => {
    assert.equal(route.request().postDataJSON().email, email);
    const generated = checked(await service.auth.admin.generateLink({ type: 'magiclink', email }));
    customerId = generated.user.id;
    code = generated.properties.email_otp;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  try {
    await buyer.locator('[name="adults"]').fill('2');
    await buyer.locator('[name="children"]').fill('1');
    await buyer.getByRole('button', { name: 'Check price' }).click();
    await buyer.getByText(/3,751\.25/).waitFor();
    await buyer.getByRole('button', { name: 'Select departure' }).click();
    await buyer.getByLabel('Email address').fill(email);
    await buyer.getByRole('button', { name: 'Send sign-in email' }).click();
    const codeField = buyer.getByLabel('Email code');
    await codeField.waitFor();
    await codeField.evaluate(input => {
      input.style.webkitTextSecurity = 'disc';
    });
    await codeField.fill(code === '000000' ? '111111' : '000000');
    await buyer.getByRole('button', { name: 'Verify email' }).click();
    await buyer.getByText('Invalid or expired code. Try again.').waitFor();
    await buyer.reload();
    await codeField.evaluate(input => {
      input.style.webkitTextSecurity = 'disc';
    });
    await codeField.fill(code);
    await buyer.getByRole('button', { name: 'Verify email' }).click();
    await buyer.getByText('Signed in', { exact: true }).waitFor();
    await buyer.reload();
    await buyer.getByText('Signed in', { exact: true }).waitFor();
    await buyer.getByText('2099-06-15 · 2 adults · 1 child', { exact: true }).waitFor();
    const linkEmail = `buyer-link-${randomUUID()}@example.com`;
    const selectionUrl = buyer.url();
    const link = checked(
      await service.auth.admin.generateLink({
        type: 'magiclink',
        email: linkEmail,
        options: { redirectTo: selectionUrl },
      }),
    );
    linkCustomerId = link.user.id;
    await buyer.goto(link.properties.action_link);
    await buyer.getByText('Signed in', { exact: true }).waitFor();
    await buyer.getByText('2099-06-15 · 2 adults · 1 child', { exact: true }).waitFor();
    assert.equal(
      new URL(buyer.url()).searchParams.get('departure'),
      new URL(selectionUrl).searchParams.get('departure'),
    );
    console.info(
      'Verified hosted customer OTP verification and selection resume using a generated code; email delivery was bypassed.',
    );
  } finally {
    await buyer.unroute(endpoint);
    if (customerId) checked(await service.auth.admin.deleteUser(customerId));
    if (linkCustomerId) checked(await service.auth.admin.deleteUser(linkCustomerId));
  }
}

function worker(directory) {
  return createTestHarness({
    workers: [
      {
        config: {
          ...config,
          vars: { SIAM_SUPABASE_URL, SIAM_SUPABASE_PUBLISHABLE_KEY },
          assets: { ...config.assets, directory },
        },
      },
    ],
  });
}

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

async function inboxCode(email) {
  const inbox = new URL('/api/v1/search', process.env.SIAM_MAILPIT_URL ?? 'http://127.0.0.1:54324');
  assert.equal(inbox.hostname, '127.0.0.1');
  inbox.searchParams.set('query', `to:${email}`);
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages } = await (await fetch(inbox)).json();
    if (messages?.length) {
      const message = await (await fetch(new URL(`/api/v1/message/${messages[0].ID}`, inbox))).json();
      const match = message.Text.match(/\b(\d{6,10})\b/);
      assert.ok(match, 'The delivered email must display its OTP');
      return match[1];
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('The OTP email did not arrive.');
}
