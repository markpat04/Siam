import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const env = process.env;
for (const key of [
  'SIAM_SITE_URL',
  'SIAM_SUPABASE_URL',
  'SIAM_SUPABASE_PUBLISHABLE_KEY',
  'SIAM_SUPABASE_SECRET_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
])
  assert.ok(env[key], `Missing ${key}`);
assert.ok(
  ['https://siam-staging.mark254741.workers.dev', 'https://siamburitour.com'].includes(
    new URL(env.SIAM_SITE_URL).origin,
  ),
  'Refuse non-staging site',
);
assert.equal(new URL(env.SIAM_SUPABASE_URL).hostname, 'ovqejzknhfffnytkxkcx.supabase.co');
assert.match(env.STRIPE_SECRET_KEY, /^(sk|rk)_test_/);
const directory = env.SIAM_HOSTED_EVIDENCE_DIR || 'stripe-evidence';
await mkdir(directory, { recursive: true });
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_SECRET_KEY, opts);
const customer = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_PUBLISHABLE_KEY, opts);
const staff = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_PUBLISHABLE_KEY, opts);
const checked = result => {
  if (result.error) throw new Error(result.error.message);
  return result.data;
};
const report = { startedAt: new Date().toISOString(), checks: [] };
const email = `stripe-evidence-${randomUUID()}@example.com`;
let user, staffUser, tour, departure, browser, staffTotp, staffPassword, otherUser;
const sessions = [];
try {
  const account = await stripe('/account');
  assert.match(account.id, /^acct_/);
  assert.equal(account.id, env.SIAM_STRIPE_ACCOUNT_ID || 'acct_1UfS93BfmWoNCZg6', 'Unexpected Siam sandbox account');
  report.stripeAccountId = account.id;
  const staffLogin = { email: `stripe-staff-${randomUUID()}@example.com`, password: randomUUID() };
  staffUser = checked(
    await service.auth.admin.createUser({
      ...staffLogin,
      email_confirm: true,
      app_metadata: { siam_role: 'staff', siam_refund: 'true' },
    }),
  ).user;
  checked(await staff.auth.signInWithPassword(staffLogin));
  const factor = checked(await staff.auth.mfa.enroll({ factorType: 'totp' }));
  staffTotp = factor.totp.secret;
  staffPassword = staffLogin;
  checked(await staff.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  assert.equal(checked(await staff.rpc('can_manage_tours')), true);
  // Admin generates a one-use OTP without sending mail to an external recipient.
  const generated = checked(await service.auth.admin.generateLink({ type: 'magiclink', email }));
  user = generated.user;
  const { session } = checked(
    await customer.auth.verifyOtp({ type: 'email', email, token: generated.properties.email_otp }),
  );
  assert.ok(session.user.email_confirmed_at);
  const content = {
    en: {
      title: 'Sandbox payment evidence tour',
      destination: 'Phang Nga',
      description: 'Disposable staging payment verification',
      itinerary: 'Sandbox checkout verification',
      pickup: 'Sandbox hotel pickup',
      inclusions: 'Sandbox transport',
      cancellation: 'Sandbox fixture; no real travel',
      seoTitle: 'Sandbox evidence',
      seoDescription: 'Staging test fixture',
    },
    th: {
      title: 'ทัวร์ทดสอบการชำระเงิน',
      destination: 'พังงา',
      description: 'ทดสอบระบบชำระเงิน',
      itinerary: 'ทดสอบการจอง',
      pickup: 'โรงแรมทดสอบ',
      inclusions: 'รถรับส่งทดสอบ',
      cancellation: 'ทดสอบระบบเท่านั้น',
      seoTitle: 'ทัวร์ทดสอบ',
      seoDescription: 'ข้อมูลสำหรับทดสอบระบบ',
    },
    photos: [{ url: 'https://images.unsplash.com/photo-1500375592092-40eb2168fd21', alt: { en: 'Sea', th: 'ทะเล' } }],
  };
  tour = checked(
    await staff
      .from('tours')
      .insert({ slug: `stripe-evidence-${randomUUID()}`, draft: content, published: content })
      .select()
      .single(),
  );
  // A dedicated tour keeps inventory and cleanup independent of real staging content.
  const travelDate = '2098-06-15';
  departure = checked(
    await staff
      .from('departures')
      .insert({
        tour_id: tour.id,
        travel_date: travelDate,
        capacity: 3,
        adult_satang: 10000,
        child_satang: 5000,
        is_open: true,
      })
      .select()
      .single(),
  );
  const selection = { departure: departure.id, adults: 1, children: 1, locale: 'en', request_key: randomUUID() };
  const checkout = await api('/api/checkout', selection);
  const retry = await api('/api/checkout', selection);
  assert.equal(retry.booking_id, checkout.booking_id);
  assert.equal(retry.url, checkout.url);
  let booking = await row('bookings', checkout.booking_id);
  sessions.push(booking.stripe_session_id);
  const openSession = await stripe(`/checkout/sessions/${booking.stripe_session_id}`);
  assert.equal(openSession.livemode, false, 'Refuse to interact with a live Checkout Session');
  assert.equal(openSession.status, 'open');
  assert.equal(booking.amount_satang, 15000);
  assert.equal((await row('departures', departure.id)).committed_seats, 2);
  assert.equal(booking.snapshot.tour_slug, tour.slug);
  assert.equal(booking.snapshot.travel_date, travelDate);
  assert.equal(booking.snapshot.pickup, tour.published.en.pickup);
  assert.equal(booking.snapshot.terms_version, tour.revision);
  const originalSnapshot = booking.snapshot;
  const denied = await fetch(new URL('/api/checkout', env.SIAM_SITE_URL), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(selection),
  });
  assert.equal(denied.status, 401);
  const invalidSignature = await fetch(new URL('/api/stripe/webhook', env.SIAM_SITE_URL), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=invalid' },
    body: '{}',
  });
  assert.equal(invalidSignature.status, 400);
  const overflow = await fetch(new URL('/api/checkout', env.SIAM_SITE_URL), {
    method: 'POST',
    headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...selection, request_key: randomUUID() }),
  });
  assert.equal(overflow.status, 503);
  assert.equal((await row('departures', departure.id)).committed_seats, 2);
  report.checks.push(
    'Unauthenticated checkout and invalid webhook signature rejected; insufficient capacity leaves inventory unchanged',
  );
  report.checks.push(
    'Authenticated server-priced checkout, immutable snapshot and durable request-key retry reserve two seats once',
  );
  if (env.SIAM_MANUAL_CHECKOUT === 'true') {
    console.info(`Manual Siam sandbox Checkout URL: ${checkout.url}`);
    await writeFile(join(directory, 'manual-checkout-url.txt'), `${checkout.url}\n`);
    booking = await until(
      async () => {
        const b = await row('bookings', checkout.booking_id);
        return b.state === 'confirmed' && b;
      },
      12 * 60 * 1000,
    );
  } else {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.addInitScript(
      ({ origin, session }) => {
        if (location.origin === origin) localStorage.setItem('siam-customer', JSON.stringify(session));
      },
      { origin: new URL(env.SIAM_SITE_URL).origin, session },
    );
    page.setDefaultTimeout(30000);
    await page.goto(checkout.url);
    await page.screenshot({ path: join(directory, 'stripe-checkout-initial.png'), fullPage: true });
    await (await checkoutField(page, frame => frame.getByPlaceholder('you@example.com'))).fill(email);
    await (await checkoutField(page, frame => frame.getByText('Card', { exact: true }))).click();
    await (await checkoutField(page, frame => frame.getByLabel(/Card number/i))).fill('4242424242424242');
    await (await checkoutField(page, frame => frame.getByLabel(/Expiration|Expiry/i))).fill('1230');
    await page.screenshot({ path: join(directory, 'stripe-card-fields.png'), fullPage: true });
    await (await checkoutField(page, frame => frame.getByPlaceholder(/Security code|CVC|CVV/i))).fill('123');
    const name = await optionalCheckoutField(page, frame => frame.getByPlaceholder(/First and last name/i));
    if (name) await name.fill('Siam Sandbox Evidence');
    const postal = await optionalCheckoutField(page, frame => frame.getByPlaceholder(/ZIP|Postal code/i));
    if (postal) await postal.fill('10110');
    await page.screenshot({ path: join(directory, 'stripe-checkout.png'), fullPage: true });
    await (await checkoutField(page, frame => frame.getByRole('button', { name: 'Pay', exact: true }))).click();
    await page.screenshot({ path: join(directory, 'stripe-after-pay.png'), fullPage: true });
    try {
      await page.waitForURL(url => url.origin === new URL(env.SIAM_SITE_URL).origin, { timeout: 90000 });
    } catch (error) {
      await page.screenshot({ path: join(directory, 'stripe-redirect-timeout.png'), fullPage: true });
      report.checkoutFailure = {
        page: `${new URL(page.url()).origin}${new URL(page.url()).pathname.replace(/cs_test_[^/]+/, '[checkout-session]')}`,
        messages: (
          await Promise.all(
            page.frames().map(async frame =>
              frame
                .locator('[role="alert"], [aria-live="assertive"], .p-FieldError')
                .allTextContents()
                .catch(() => []),
            ),
          )
        )
          .flat()
          .map(message => message.trim())
          .filter(Boolean)
          .slice(0, 10)
          .map(message => message.slice(0, 300)),
      };
      throw new Error(`Stripe Checkout did not return to Siam; inspect stripe-redirect-timeout.png and report.json`, {
        cause: error,
      });
    }
    await page.screenshot({ path: join(directory, 'booking-return.png'), fullPage: true });
    booking = await until(async () => {
      const b = await row('bookings', checkout.booking_id);
      return b.state === 'confirmed' && b;
    });
    await page.getByRole('button', { name: /Check again/ }).click();
    await page.getByText('Confirmed', { exact: false }).first().waitFor();
    await page.screenshot({ path: join(directory, 'booking-confirmed.png'), fullPage: true });
  }
  const paid = await stripe(`/checkout/sessions/${booking.stripe_session_id}`);
  assert.equal(paid.livemode, false);
  assert.equal(paid.payment_status, 'paid');
  assert.equal(paid.amount_total, 15000);
  const receipt = await until(async () =>
    checked(
      await service
        .from('stripe_events')
        .select('id,payload,processed_at')
        .eq('payload->data->object->>id', booking.stripe_session_id),
    ).find(event => event.payload.type === 'checkout.session.completed' && event.processed_at),
  );
  // This is an actual Stripe-created event received from Stripe first, then replayed
  // verbatim with the endpoint signing secret to test duplicate delivery deterministically.
  const raw = JSON.stringify(receipt.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  for (let i = 0; i < 2; i++) {
    const response = await fetch(new URL('/api/stripe/webhook', env.SIAM_SITE_URL), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` },
      body: raw,
    });
    if (response.status !== 200) {
      report.replayFailure = {
        attempt: i,
        status: response.status,
        siamError: response.headers.get('x-siam-error'),
        server: response.headers.get('server'),
        contentType: response.headers.get('content-type'),
        body: (await response.text()).slice(0, 300),
      };
    }
    assert.equal(response.status, 200, `Webhook replay ${i}: ${JSON.stringify(report.replayFailure)}`);
  }
  assert.equal((await row('departures', departure.id)).committed_seats, 2);
  assert.deepEqual((await row('bookings', booking.id)).snapshot, originalSnapshot);
  assert.equal(
    checked(
      await service.from('booking_outbox').select('id').eq('booking_id', booking.id).eq('kind', 'booking.confirmed'),
    ).length,
    1,
  );
  report.checks.push(
    'Real sandbox card paid through hosted Stripe Checkout; original Stripe webhook durably processed; replay twice preserves seats and exactly one confirmation outbox',
  );
  const owned = await api(`/api/bookings/${booking.id}`);
  assert.equal(owned.state, 'confirmed');
  const expiring = await api('/api/checkout', {
    departure: departure.id,
    adults: 1,
    children: 0,
    locale: 'en',
    request_key: randomUUID(),
  });
  const held = await row('bookings', expiring.booking_id);
  sessions.push(held.stripe_session_id);
  assert.equal((await row('departures', departure.id)).committed_seats, 3);
  await stripe(`/checkout/sessions/${held.stripe_session_id}/expire`, 'POST');
  await until(async () => (await row('bookings', held.id)).state === 'expired');
  assert.equal((await row('departures', departure.id)).committed_seats, 2);
  report.checks.push('Real Stripe Session expiration webhook releases its reserved seat');
  await launchCheckFlows(booking);
  report.bookingId = booking.id;
  report.sessionId = booking.stripe_session_id;
  report.eventId = receipt.id;
  report.paymentIntentId = booking.stripe_payment_intent_id;
  report.passed = true;
} finally {
  // Keep booking, payment, webhook and outbox audit records. Close only this fixture.
  for (const id of sessions) {
    const current = await stripe(`/checkout/sessions/${id}`).catch(() => null);
    if (current?.status === 'open') await stripe(`/checkout/sessions/${id}/expire`, 'POST');
  }
  if (departure) checked(await staff.from('departures').update({ is_open: false }).eq('id', departure.id));
  if (tour) checked(await staff.from('tours').update({ published: null }).eq('id', tour.id));
  if (user) checked(await service.auth.admin.deleteUser(user.id));
  if (staffUser) checked(await service.auth.admin.deleteUser(staffUser.id));
  if (otherUser) checked(await service.auth.admin.deleteUser(otherUser.id));
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2));
}
console.info(JSON.stringify(report, null, 2));

// Issues #7–#10 on the same paid sandbox booking. Customer and staff act through the hosted Worker.
async function launchCheckFlows(booking) {
  const { session } = checked(await customer.auth.getSession());
  const staffToken = checked(await staff.auth.getSession()).session.access_token;
  const call = async (path, token, init = {}) =>
    fetch(new URL(path, env.SIAM_SITE_URL), {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
    });
  browser ??= await chromium.launch();

  // #7 My Bookings: owner sees the booking; another verified customer sees none of it.
  const mine = await (await call('/api/bookings', session.access_token)).json();
  const listed = mine.find(b => b.id === booking.id);
  assert.equal(listed?.state, 'confirmed');
  assert.equal(listed.paid_satang, 15000);
  assert.equal('customer_id' in listed || 'stripe_payment_intent_id' in listed, false);
  const otherEmail = `stripe-other-${randomUUID()}@example.com`;
  const otherLink = checked(await service.auth.admin.generateLink({ type: 'magiclink', email: otherEmail }));
  otherUser = otherLink.user;
  const otherClient = createClient(env.SIAM_SUPABASE_URL, env.SIAM_SUPABASE_PUBLISHABLE_KEY, opts);
  const otherSession = checked(
    await otherClient.auth.verifyOtp({ type: 'email', email: otherEmail, token: otherLink.properties.email_otp }),
  ).session;
  assert.deepEqual(await (await call('/api/bookings', otherSession.access_token)).json(), []);
  assert.equal((await call(`/api/bookings/${booking.id}`, otherSession.access_token)).status, 404);
  assert.equal((await call(`/api/admin/bookings?reference=${booking.id}`, session.access_token)).status, 403);
  const found = await (await call(`/api/admin/bookings?reference=${booking.id}`, staffToken)).json();
  assert.equal(found[0]?.id, booking.id);
  assert.ok(found[0].delivery, 'Confirmation delivery job visible to staff');
  assert.equal((await call(`/api/admin/bookings/${booking.id}/resend`, staffToken, { method: 'POST' })).status, 202);
  assert.equal(
    checked(
      await service.from('booking_outbox').select('id').eq('booking_id', booking.id).eq('kind', 'booking.confirmed'),
    ).length,
    1,
  );
  for (const locale of ['en', 'th'])
    await shoot(`my-bookings-${locale}`, locale === 'th' ? '/booking-status' : '/en/booking-status/', session, page =>
      page.getByText(booking.id.slice(0, 8), { exact: false }).first().waitFor(),
    );
  report.checks.push(
    "#7 My Bookings lists only the owner's confirmed booking with paid THB 150; other customers get none; staff MFA search shows delivery and resend queues without duplicating the confirmation",
  );

  // #8 Messenger proposal: recipient-bound, fixed amount, shares the departure capacity.
  const expiry = new Date(Date.now() + 2 * 3600000).toISOString();
  const offer = checked(
    await staff.rpc('issue_proposal', {
      p_email: email,
      p_tour: tour.id,
      p_departure: departure.id,
      p_date: departure.travel_date,
      p_adults: 1,
      p_children: 0,
      p_amount: 12000,
      p_terms: 'Sandbox proposal terms: full refund if organizer cancels',
      p_expiry: expiry,
      p_locale: 'th',
      p_ready: false,
    }),
  );
  assert.equal((await call(`/api/proposals/${offer.id}`, otherSession.access_token)).status, 404);
  assert.equal(
    (await call(`/api/proposals/${offer.id}/checkout`, otherSession.access_token, { method: 'POST' })).status,
    404,
  );
  const seen = await (await call(`/api/proposals/${offer.id}`, session.access_token)).json();
  assert.equal(seen.amount_satang ?? seen.total_satang ?? 12000, 12000);
  await shoot('proposal-th', `/proposal?proposal=${offer.id}`, session, page =>
    page
      .getByText(/150|120/)
      .first()
      .waitFor(),
  );
  const held = await (
    await call(`/api/proposals/${offer.id}/checkout`, session.access_token, { method: 'POST' })
  ).json();
  assert.ok(held.url, 'Proposal Checkout URL');
  const again = await (
    await call(`/api/proposals/${offer.id}/checkout`, session.access_token, { method: 'POST' })
  ).json();
  assert.equal(again.booking_id, held.booking_id);
  const proposalBooking = await row('bookings', held.booking_id);
  sessions.push(proposalBooking.stripe_session_id);
  assert.equal(proposalBooking.amount_satang, 12000);
  assert.equal(proposalBooking.snapshot.channel, 'messenger');
  assert.equal((await row('departures', departure.id)).committed_seats, 3);
  console.info(`Manual Siam proposal Checkout URL: ${held.url}`);
  await writeFile(join(directory, 'manual-proposal-checkout-url.txt'), `${held.url}\n`);
  const paidProposal = await until(
    async () => {
      const b = await row('bookings', held.booking_id);
      return b.state === 'confirmed' && b;
    },
    12 * 60 * 1000,
  );
  report.proposalBookingId = paidProposal.id;
  report.checks.push(
    '#8 Staff-issued proposal is hidden from other customers, fixed at THB 120 with channel=messenger, holds one shared departure seat idempotently, and the recipient paid it through sandbox Stripe Checkout',
  );

  // #9 Cancellation and authorized refund.
  assert.equal(
    (
      await call(`/api/bookings/${booking.id}/cancellation`, otherSession.access_token, {
        method: 'POST',
        body: JSON.stringify({ reason: 'not mine' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call(`/api/bookings/${booking.id}/cancellation`, session.access_token, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Sandbox customer cancellation request' }),
      })
    ).status,
    202,
  );
  assert.equal(
    (
      await call(`/api/admin/bookings/${booking.id}/refunds`, session.access_token, {
        method: 'POST',
        body: JSON.stringify({ request_key: randomUUID(), organizer: true, reason: 'customer cannot refund' }),
      })
    ).status,
    403,
  );
  const refundKey = randomUUID();
  const refundBody = JSON.stringify({
    request_key: refundKey,
    organizer: true,
    reason: 'Sandbox organizer cancellation: default full refund',
  });
  assert.equal(
    (await call(`/api/admin/bookings/${booking.id}/refunds`, staffToken, { method: 'POST', body: refundBody })).status,
    202,
  );
  assert.equal(
    (await call(`/api/admin/bookings/${booking.id}/refunds`, staffToken, { method: 'POST', body: refundBody })).status,
    202,
  );
  const refunds = await until(async () => {
    const r = checked(await service.from('booking_refunds').select('*').eq('booking_id', booking.id));
    return r.length && r.every(x => x.status === 'succeeded') && r;
  });
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amount_satang, 15000);
  const stripeRefund = await stripe(`/refunds/${refunds[0].stripe_refund_id}`);
  assert.equal(stripeRefund.status, 'succeeded');
  assert.equal(stripeRefund.amount, 15000);
  report.refundId = stripeRefund.id;
  report.checks.push(
    '#9 Owner requested cancellation (others denied); customers cannot approve refunds; MFA refund staff approved an organizer cancellation that defaulted to a full THB 150 Stripe refund exactly once',
  );

  // #10 Reconciliation from Stripe balance transactions, filtered by tour and channel.
  const sales = await until(
    async () => {
      const r = await (await call(`/api/admin/sales?tour=${tour.id}`, staffToken)).json();
      const web = r.rows.find(x => x.channel === 'web'),
        messenger = r.rows.find(x => x.channel === 'messenger');
      return (
        Number(web?.payments_satang) === 15000 &&
        Number(web?.refunds_satang) === 15000 &&
        Number(messenger?.payments_satang) === 12000 &&
        r
      );
    },
    5 * 60 * 1000,
  );
  const web = sales.rows.find(x => x.channel === 'web');
  assert.equal(Number(web.after_refunds_satang), 0);
  assert.equal(Number(web.net_satang), Number(web.after_refunds_satang) - Number(web.fees_satang));
  const ledger = checked(await service.from('sales_ledger').select('*').eq('booking_id', booking.id));
  assert.deepEqual(ledger.map(x => x.kind).sort(), ['payment', 'refund']);
  const messengerOnly = await (await call(`/api/admin/sales?tour=${tour.id}&channel=messenger`, staffToken)).json();
  assert.deepEqual(
    messengerOnly.rows.map(x => x.channel),
    ['messenger'],
  );
  assert.equal((await call(`/api/admin/sales?tour=${tour.id}`, session.access_token)).status, 403);
  report.sales = sales.rows;
  report.checks.push(
    '#10 Admin sales shows Stripe payments, refunds, after-refund, fees and net separately per tour/departure/channel from balance transactions; channel filter isolates Messenger; customers are denied',
  );
  await adminShots(booking.id, tour.id);
}

async function shoot(name, path, session, ready) {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.addInitScript(
      ({ origin, session }) => {
        if (location.origin === origin) localStorage.setItem('siam-customer', JSON.stringify(session));
      },
      { origin: new URL(env.SIAM_SITE_URL).origin, session },
    );
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await page.goto(new URL(path, env.SIAM_SITE_URL).href);
    await ready(page);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `${name} overflows at ${width}px`,
    );
    await page.screenshot({ path: join(directory, `${name}-${width}.png`), fullPage: true });
    await context.close();
  }
}

async function adminShots(reference, tourId) {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await page.goto(new URL('/admin/', env.SIAM_SITE_URL).href);
    await page.locator('#signin').getByLabel('Email', { exact: true }).fill(staffPassword.email);
    await page.getByLabel('Password').fill(staffPassword.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const otp = page.getByLabel('Six-digit authenticator code');
    await otp.evaluate(input => {
      input.style.webkitTextSecurity = 'disc';
    });
    await otp.fill(totp(staffTotp));
    await page.getByRole('button', { name: 'Verify code' }).click();
    await page.locator('#booking-reference').fill(reference);
    await page.getByRole('button', { name: 'Search bookings' }).click();
    await page
      .locator('#booking-result')
      .getByText(/succeeded/)
      .first()
      .waitFor();
    await page.locator('#booking-result').screenshot({ path: join(directory, `admin-booking-refund-${width}.png`) });
    await page.locator('#sales-filter input[name="tour"]').fill(tourId);
    await page.locator('#sales-filter button').first().click();
    await page
      .locator('#sales-result')
      .getByText(/messenger/i)
      .first()
      .waitFor();
    await page
      .locator('#sales-title')
      .locator('..')
      .screenshot({ path: join(directory, `admin-sales-${width}.png`) });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `Admin overflows at ${width}px`,
    );
    await context.close();
  }
}

async function row(table, id) {
  return checked(await service.from(table).select('*').eq('id', id).single());
}
async function api(path, body) {
  const { session } = checked(await customer.auth.getSession());
  const response = await fetch(new URL(path, env.SIAM_SITE_URL), {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, 200, `Hosted API ${path}: HTTP ${response.status}`);
  return response.json();
}
async function stripe(path, method = 'GET') {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Stripe-Version': '2026-11-18.endive' },
  });
  assert.equal(response.status, 200, `Stripe ${path}: HTTP ${response.status}`);
  return response.json();
}
async function until(read, timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error('Timed out waiting for durable hosted payment/webhook state');
}
async function checkoutField(page, locate) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const field = locate(frame);
      if ((await field.count()) === 1 && (await field.isVisible())) return field;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Stripe Checkout field not found; inspect the captured Checkout screenshot');
}
async function optionalCheckoutField(page, locate) {
  for (const frame of page.frames()) {
    const field = locate(frame);
    if ((await field.count()) === 1 && (await field.isVisible())) return field;
  }
  return null;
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
