import { readFileSync } from 'node:fs';

/** @typedef {{ code: string, start: string, end: string, available: number | null, status: string, adultPrice: number | null, originalAdultPrice: number | null }} ImportedPeriod */
/** @typedef {{ code: string, name: string, highlight: string, image: string | null, pdf: string | null, countries: string[], tags: string[], days: number | null, nights: number | null, itinerary: { day: number, highlight: string }[], periods: ImportedPeriod[] }} ImportedTour */
/** @type {ImportedTour[]} */
export const importedTours = process.env.SIAM_ITRAVELS_FILE
  ? JSON.parse(readFileSync(process.env.SIAM_ITRAVELS_FILE, 'utf8'))
  : [];

export function importedTourPath(code) {
  return `/itravels/${encodeURIComponent(code)}/`;
}

export function importedInquiryLink(code, periodCode) {
  const reference = periodCode ? `ITRAVELS-${code}-${periodCode}` : `ITRAVELS-${code}`;
  return `https://m.me/SIAMBURITRAVELTOUR?ref=${encodeURIComponent(reference)}`;
}

export const tripThemes = [
  {
    id: 'mu',
    name: 'สายมู',
    description: 'วัด ศาลเจ้า และที่เที่ยวสายศรัทธา',
    icon: '/assets/img/lotus.svg',
    pattern: /วัด|ศาลเจ้า|ไหว้|ขอพร|มูเตลู|พระพุทธ/i,
  },
  {
    id: 'history',
    name: 'ประวัติศาสตร์',
    description: 'โบราณสถานและเรื่องราวของเมือง',
    icon: '/assets/img/temple.svg',
    pattern: /ประวัติศาสตร์|โบราณ|ปราสาท|พิพิธภัณฑ์|พระราชวัง|กำแพงเมือง/i,
  },
  {
    id: 'food',
    name: 'สายกิน',
    description: 'อาหาร ตลาด และรสชาติท้องถิ่น',
    icon: '/assets/img/bowl.svg',
    pattern: /อาหาร|บุฟเฟต์|ตลาด|ชิม|สตรีทฟู้ด|ซีฟู้ด/i,
  },
  {
    id: 'nature',
    name: 'วิวสวย ถ่ายรูป',
    description: 'ภูเขา ทะเล และธรรมชาติ',
    icon: '/assets/img/mountain.svg',
    pattern: /ภูเขา|ทะเล|น้ำตก|ธรรมชาติ|หิมะ|สวนดอกไม้|ทะเลสาบ/i,
  },
  {
    id: 'shop',
    name: 'สายช้อป',
    description: 'ย่านการค้าและแหล่งช้อป',
    icon: '/assets/img/bag.svg',
    pattern: /ช้อป|shopping|เอาท์เล็ต|ห้างสรรพสินค้า|ดิวตี้ฟรี/i,
  },
  {
    id: 'family',
    name: 'เที่ยวสบาย ครอบครัว',
    description: 'ทริปสำหรับทุกวัย',
    icon: '/assets/img/van.svg',
    pattern: /ครอบครัว|เด็ก|ผู้สูงอายุ|เที่ยวสบาย|ไม่เร่งรีบ/i,
  },
];

/** @param {ImportedTour} tour @returns {ImportedPeriod[]} */
export function availablePeriods(
  tour,
  today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()),
) {
  return tour.periods.filter(period => period.status === 'AVAILABLE' && period.available > 0 && period.start >= today);
}

/** @param {ImportedTour} tour */
export function tourThemes(tour) {
  const source = [tour.name, tour.highlight, ...(tour.tags ?? []), ...tour.itinerary.map(day => day.highlight)].join(
    ' ',
  );
  return tripThemes.filter(theme => theme.pattern.test(source)).map(theme => theme.id);
}
