import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { tourContent } from '../src/lib/tours.mjs';

const { SIAM_SITE_URL, SIAM_SUPABASE_URL, SIAM_SUPABASE_PUBLISHABLE_KEY, SIAM_SUPABASE_SECRET_KEY } = process.env;
assert.equal(new URL(SIAM_SITE_URL).origin, 'https://siam-staging.mark254741.workers.dev');
assert.equal(new URL(SIAM_SUPABASE_URL).hostname, 'ovqejzknhfffnytkxkcx.supabase.co');
assert.ok(SIAM_SUPABASE_PUBLISHABLE_KEY && SIAM_SUPABASE_SECRET_KEY);

const slug = 'mu-taiwan-longshan-test';
const photo = new URL('/assets/img/mu-longshan.jpg', SIAM_SITE_URL).href;
const published = tourContent.parse({
  th: {
    title: 'ทัวร์ทดสอบ: มูไต้หวัน ขอคู่ที่วัดหลงซาน ไหว้เทพเจ้าแห่งความรัก',
    destination: 'ไทเป ไต้หวัน',
    description: 'โปรแกรมตัวอย่างเพื่อทดลองระบบจองและชำระเงิน ข้อมูลวันเดินทางและราคาเป็นข้อมูลทดสอบ',
    itinerary: 'เยี่ยมชมวัดหลงซานและย่านใกล้เคียง (กำหนดการตัวอย่าง)',
    pickup: 'จุดนัดพบตัวอย่าง: สถานีรถไฟฟ้า Longshan Temple ทางออก 1',
    inclusions: 'รายการตัวอย่างสำหรับทดสอบระบบ ไม่มีบริการเดินทางจริง',
    cancellation: 'ทัวร์ทดสอบเท่านั้น โปรดอย่าชำระด้วยบัตรจริง',
    seoTitle: 'ทัวร์ทดสอบมูไต้หวัน วัดหลงซาน | Siamburi',
    seoDescription: 'ทดสอบการเลือกทัวร์ รอบเดินทาง และชำระเงิน sandbox ของ Siamburi',
  },
  en: {
    title: 'Test tour: Longshan Temple, Taipei',
    destination: 'Taipei, Taiwan',
    description: 'Sample itinerary for testing booking and sandbox payment. Dates and prices are test data.',
    itinerary: 'Visit Longshan Temple and nearby streets (sample itinerary).',
    pickup: 'Sample meeting point: Longshan Temple MRT Exit 1.',
    inclusions: 'Test data only; no actual travel service is provided.',
    cancellation: 'Test tour only. Do not use a real payment card.',
    seoTitle: 'Test Longshan Temple tour | Siamburi',
    seoDescription: 'Try selecting a tour, departure and sandbox payment on Siamburi.',
  },
  photos: [{ url: photo, alt: { th: 'วัดหลงซาน ไทเป', en: 'Longshan Temple, Taipei' } }],
});

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(SIAM_SUPABASE_URL, SIAM_SUPABASE_SECRET_KEY, options);
const staff = createClient(SIAM_SUPABASE_URL, SIAM_SUPABASE_PUBLISHABLE_KEY, options);
const login = { email: `staging-seed-${randomUUID()}@example.com`, password: randomUUID() };
const { user } = checked(await service.auth.admin.createUser({
  ...login, email_confirm: true, app_metadata: { siam_role: 'staff' },
}));

try {
  checked(await staff.auth.signInWithPassword(login));
  const factor = checked(await staff.auth.mfa.enroll({ factorType: 'totp' }));
  checked(await staff.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  assert.equal(checked(await staff.rpc('can_manage_tours')), true);

  const existing = checked(await staff.from('tours').select('id,revision').eq('slug', slug).maybeSingle());
  let tour;
  if (existing) {
    tour = checked(await staff.from('tours').update({ draft: published, published })
      .eq('id', existing.id).eq('revision', existing.revision).select('id').single());
  } else {
    tour = checked(await staff.from('tours').insert({ slug, draft: published, published }).select('id').single());
  }

  const date = '2027-02-14';
  const departure = checked(await staff.from('departures').select('id').eq('tour_id', tour.id)
    .eq('travel_date', date).maybeSingle());
  if (departure) {
    checked(await staff.from('departures').update({ capacity: 20, adult_satang: 150050,
      child_satang: 75025, is_open: true }).eq('id', departure.id));
  } else {
    checked(await staff.from('departures').insert({ tour_id: tour.id, travel_date: date,
      capacity: 20, adult_satang: 150050, child_satang: 75025, is_open: true }));
  }

  const quote = checked(await staff.rpc('departure_quotes', { p_tour: tour.id, p_adults: 2, p_children: 1 }));
  assert.equal(quote.find(row => row.travel_date === date)?.total_satang, 375125);
  const session = checked(await staff.auth.getSession()).session;
  const build = await fetch(new URL('/api/admin/tour-release', SIAM_SITE_URL), {
    method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` },
  });
  assert.equal(build.status, 202, `Could not queue staging rebuild: ${await build.text()}`);
  console.info(`Published staging sample ${slug}; rebuild queued. Tour ID ${tour.id}; departure ${date}.`);
} finally {
  await staff.auth.signOut();
  checked(await service.auth.admin.deleteUser(user.id));
}

function checked(result) {
  if (result.error) throw new Error(`${result.error.message} (${result.error.code ?? 'unknown'})`);
  return result.data;
}

function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const character of secret.replaceAll('=', '').toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = digest.at(-1) & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
