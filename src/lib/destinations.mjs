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
  return `/${locale}/destinations/${key}/`;
}

export function inquiryLink(account, locale, tour) {
  if (!account) return undefined;
  if (!/^@[a-z0-9._-]+$/i.test(account)) throw new Error('Invalid SIAM_LINE_OA_ID');
  const label = locale === 'th' ? 'สอบถามทัวร์' : 'Tour inquiry';
  const message = `${label}: ${tour.published[locale].title} (${tour.id})`;
  return `https://line.me/R/oaMessage/${encodeURIComponent(account)}/?${encodeURIComponent(message)}`;
}
