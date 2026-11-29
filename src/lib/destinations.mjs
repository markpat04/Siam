import { createHash } from 'node:crypto';

export function destinations(tours) {
  const groups = new Map();
  for (const tour of tours) {
    const names = { th: tour.published.th.destination, en: tour.published.en.destination };
    const key = createHash('sha256').update(JSON.stringify(names)).digest('hex').slice(0, 20);
    if (!groups.has(key)) groups.set(key, { key, names, tours: [] });
    groups.get(key).tours.push(tour);
  }
  return [...groups.values()];
}

export function destinationPath(locale, key) {
  return locale === 'th' ? `/destinations/${key}/` : `/en/destinations/${key}/`;
}

export function inquiryLink(tourId) {
  return `https://m.me/SIAMBURITRAVELTOUR?ref=${encodeURIComponent(tourId)}`;
}
