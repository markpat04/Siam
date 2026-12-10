import { availablePeriods, importedTourPath, importedTours, tourThemes, tripThemes } from './itravels.mjs';
import { publishedTours } from './publication.mjs';
import { tourPath } from './tours.mjs';

const money = new Intl.NumberFormat('en-US');
const candidates = importedTours
  .map(tour => {
    const periods = availablePeriods(tour).sort((a, b) => a.start.localeCompare(b.start));
    const prices = periods.map(period => period.adultPrice).filter(price => price !== null);
    return { tour, periods, price: prices.length ? Math.min(...prices) : null, first: periods[0] };
  })
  .filter(item => item.first && item.price !== null);

function choose(predicate, used = new Set()) {
  return (
    candidates.find(item => predicate(item.tour) && !used.has(item.tour.code)) ??
    candidates.find(item => predicate(item.tour)) ??
    null
  );
}

function summary(item) {
  const { tour, first, price } = item;
  return {
    code: tour.code,
    title: tour.name,
    country: tour.countries.join(', '),
    days: tour.days && tour.nights !== null ? `${tour.days} วัน ${tour.nights} คืน` : `${tour.days ?? '?'} วัน`,
    price: money.format(price),
    period: first.start,
    available: first.available,
    image: tour.image,
    path: importedTourPath(tour.code),
  };
}

const destinations = [
  ['japan', 'ญี่ปุ่น'],
  ['korea', 'เกาหลีใต้'],
  ['china', 'จีน'],
  ['vietnam', 'เวียดนาม'],
  ['taiwan', 'ไต้หวัน'],
  ['europe', 'สวิตเซอร์แลนด์|ออสเตรีย|เยอรมนี|ฝรั่งเศส|อิตาลี'],
];
const used = new Set();
export const homeTours = destinations
  .map(([key, country]) => {
    const matched = choose(tour => tour.countries.some(name => new RegExp(country).test(name)), used);
    const item = matched ?? candidates.find(candidate => !used.has(candidate.tour.code));
    if (!item) return null;
    used.add(item.tour.code);
    const actualKey = item.tour.countries.some(name => new RegExp(country).test(name))
      ? key
      : (destinations.find(([, pattern]) => item.tour.countries.some(name => new RegExp(pattern).test(name)))?.[0] ??
        'other');
    return {
      ...summary(item),
      id: item.tour.code,
      key: actualKey,
      badge: item.first.available <= 6 ? `เหลือ ${item.first.available} ที่นั่ง` : '',
      place: item.tour.countries[0],
      bg: '#FFD3AE',
      air: 'สอบถามเที่ยวบิน',
    };
  })
  .filter(Boolean);

export const homeThemes = Object.fromEntries(
  tripThemes.map(theme => {
    const matches = candidates.filter(item => tourThemes(item.tour).includes(theme.id));
    const chosen = (
      matches.length
        ? matches
        : theme.id === 'family'
          ? candidates.filter(item => item.tour.days && item.tour.days <= 5)
          : candidates
    ).slice(0, 3);
    return [
      theme.id,
      chosen.map(item => {
        const data = summary(item);
        return [
          data.title,
          `${data.country} · ${data.days}`,
          data.price,
          '#FFEBDB',
          data.path,
          data.image,
          data.available,
        ];
      }),
    ];
  }),
);

export const homeHero = [
  ['japan', 'FUJI', 'ฟูจิ, ญี่ปุ่น', 'assets/img/tour-fuji.jpg', 'center 30%'],
  ['korea', 'NAMI', 'นามิ, เกาหลี', 'assets/img/tour-nami.jpg', 'center 40%'],
  ['taiwan', 'JIUFEN', 'จิ่วเฟิ่น, ไต้หวัน', 'assets/img/tour-jiufen.jpg', 'center 45%'],
  ['europe', 'JUNGFRAU', 'ยุงเฟรา, สวิส', 'assets/img/tour-jungfrau.jpg', 'center 35%'],
].map(([key, word, place, img, pos]) => {
  const pattern = destinations.find(([id]) => id === key)?.[1] ?? '';
  const match = homeTours.find(
    tour => tour.key === key && tour.country.split(', ').some(name => new RegExp(pattern).test(name)),
  );
  const fallback = importedTours.find(tour => tour.countries.some(name => new RegExp(pattern).test(name)));
  return {
    word,
    place,
    img,
    pos,
    code: match?.code ?? fallback?.code ?? '',
    title: match?.title ?? fallback?.name ?? '',
    country: match?.country ?? fallback?.countries.join(', ') ?? '',
    tplace: match?.place ?? fallback?.countries[0] ?? '',
    days: match?.days ?? (fallback?.days ? `${fallback.days} วัน` : ''),
    price: match?.price ?? '',
    priceLabel: match?.price ? `เริ่มต้น ฿${match.price}` : 'สอบถามราคา',
    air: 'สอบถามเที่ยวบิน',
    seats: match?.badge || 'สอบถามที่นั่ง',
    path: match?.path ?? (fallback ? importedTourPath(fallback.code) : '/tours'),
  };
});

const realDeals = candidates
  .filter(item => item.first.available > 0)
  .slice(0, 3)
  .map(item => {
    const data = summary(item);
    return {
      tag: 'รอบเดินทาง',
      title: data.title,
      detail: `เดินทาง ${data.period} · เหลือ ${data.available} ที่นั่ง`,
      price: data.price,
      was: '',
      path: data.path,
    };
  });
export const homeDeals = realDeals.length
  ? realDeals
  : [
      {
        tag: 'สอบถามทัวร์',
        title: 'ทักทีมเพื่อเลือกทริป',
        detail: 'ทีมช่วยตรวจรอบ ราคา และที่นั่ง',
        price: 'สอบถาม',
        was: '',
        path: '/tours',
      },
    ];

// English hero: the same four photos with English place names. Imported iTravels tours only have Thai names, so the
// glass card shows published tours with English content instead, or points to the English catalogue when there are none.
const heroPlacesEn = ['Mt Fuji, Japan', 'Nami Island, Korea', 'Jiufen, Taiwan', 'Jungfrau, Switzerland'];
export const homeHeroEn = homeHero.map((slide, i) => {
  const tour = publishedTours.length ? publishedTours[i % publishedTours.length] : null;
  return {
    ...slide,
    place: heroPlacesEn[i],
    code: tour ? 'Featured tour' : 'Siamburi Travel Tour',
    title: tour ? tour.published.en.title : 'Browse all our tours',
    country: tour ? tour.published.en.destination : 'Asia · Europe · Africa',
    tplace: tour ? 'TAT 11/08790' : 'Thailand',
    days: 'Book via Messenger',
    price: '',
    priceLabel: tour ? 'View tour' : 'See prices',
    air: 'Ask about flights',
    seats: 'Ask about seats',
    path: tour ? tourPath('en', tour.slug) : '/en/tours/',
  };
});
