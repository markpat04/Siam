// /llms.txt (https://llmstxt.org): a plain-Markdown brief for AI assistants. It lists the same tours the
// sitemap does, from the same build data, so answers can cite a live tour page with its length and price.
import { confirmHours, depositPercent } from '../lib/deposit.mjs';
import { availablePeriods, importedTourPath, importedTours } from '../lib/itravels.mjs';
import { publishedTours } from '../lib/publication.mjs';
import { absoluteUrl, brand, contact, foundingYear, organization, tatLicence } from '../lib/seo.mjs';
import { tourPath } from '../lib/tours.mjs';

/** Link text cannot contain brackets or line breaks. */
const text = (value: string) => value.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
const link = (name: string, path: string) => `[${text(name)}](${absoluteUrl(path)})`;
const baht = (value: number) => `฿${value.toLocaleString('en-US')}`;

function importedLine(tour: (typeof importedTours)[number]) {
  const prices = availablePeriods(tour)
    .map(period => period.adultPrice)
    .filter((price): price is number => Number.isFinite(price) && (price ?? 0) > 0);
  const facts = [
    tour.countries.length ? tour.countries.join(', ') : null,
    tour.days ? `${tour.days} วัน${tour.nights !== null ? ` ${tour.nights} คืน` : ''} (${tour.days} days)` : null,
    prices.length ? `ราคาเริ่มต้น ${baht(Math.min(...prices))} / from ${baht(Math.min(...prices))}` : 'ราคา: สอบถาม',
    `รหัส ${tour.code}`,
  ].filter(Boolean);
  return `- ${link(tour.name, importedTourPath(tour.code))}: ${facts.join(' · ')}`;
}

function publishedLine(tour: (typeof publishedTours)[number]) {
  const { th, en } = tour.published;
  return `- ${link(th.title, tourPath('th', tour.slug))}: ${text(th.destination)} · English: ${link(en.title, tourPath('en', tour.slug))}`;
}

export function GET() {
  const address = organization().address;
  const percent = depositPercent(process.env.SIAM_DEPOSIT_PERCENT);
  const hours = confirmHours(process.env.SIAM_SUPPLIER_CONFIRM_HOURS);
  const body = [
    `# ${brand.th} (${brand.en})`,
    '',
    `> บริษัทนำเที่ยวในกรุงเทพฯ ก่อตั้งปี ${Number(foundingYear) + 543} (ค.ศ. ${foundingYear}) จัดทัวร์ต่างประเทศ ทัวร์ในประเทศ และ Outing บริษัท ราคาชัด ที่นั่งชัด ใบอนุญาตประกอบธุรกิจนำเที่ยวเลขที่ ${tatLicence}`,
    `> ${brand.en} is a licensed Bangkok tour operator founded in ${foundingYear}, running tours across Thailand, Asia and Europe and company outings, with clear prices in THB.`,
    '',
    `- ใบอนุญาตประกอบธุรกิจนำเที่ยว (TAT licence): ${tatLicence}`,
    `- โทร (Phone): ${contact.telephone}`,
    `- อีเมล (Email): ${contact.email}`,
    `- Facebook: ${contact.facebook}`,
    `- Messenger: ${contact.messenger}`,
    `- ที่อยู่ (Address): ${address.streetAddress} ${address.addressLocality} ${address.postalCode}`,
    '',
    '## Key pages',
    '',
    `- ${link('หน้าแรก', '/')}: ทัวร์แนะนำ ธีมทริป และ Outing บริษัท`,
    `- ${link('ทัวร์ทั้งหมด', '/tours')}: ทุกโปรแกรมที่เปิดขาย พร้อมรอบเดินทางและราคา`,
    `- ${link('Outing บริษัท', '/outing')}: ทริปสัมมนาและ Team Building สำหรับองค์กร`,
    `- ${link('เกี่ยวกับเรา', '/about')}: ประวัติบริษัท ใบอนุญาต และช่องทางติดต่อ`,
    `- ${link('สถานะการจอง', '/booking-status')}: ตรวจสอบการจองและการชำระเงิน`,
    `- ${link('English home', '/en/')}: the site in English`,
    `- ${link('All tours (English)', '/en/tours/')}: tours with English pages`,
    '',
    '## Booking policy',
    '',
    `- ทัวร์จาก iTravels: ชำระมัดจำ ${percent}% ผ่านบัตรหรือ PromptPay (Stripe) ทีมงานโทรยืนยันที่นั่งกับผู้จัดภายใน ${hours} ชั่วโมง หากที่นั่งเต็มคืนเงินมัดจำเต็มจำนวน`,
    `- iTravels tours: pay a ${percent}% deposit by card or PromptPay (Stripe); staff confirm seats with the operator within ${hours} hours, and refund the full deposit if the tour is full.`,
    '',
    '## Tours',
    '',
    ...publishedTours.map(publishedLine),
    ...importedTours.map(importedLine),
    ...(publishedTours.length + importedTours.length ? [] : ['- ขณะนี้ยังไม่มีทัวร์ที่เปิดจอง / No tours on sale right now.']),
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
