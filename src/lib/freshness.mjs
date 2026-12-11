// Honest sitemap <lastmod>: a URL's date moves only when the data shown on its page changes.
// Each build publishes /freshness.json ({ path: { hash, lastmod } }). The next build reads the previously
// deployed ledger (SIAM_FRESHNESS_FILE) and keeps the old date while the hash is unchanged. Build time is never used.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { availablePeriods } from './itravels.mjs';

/** @typedef {Record<string, { hash: string, lastmod: string }>} Ledger */

export function bangkokDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** A stable hash of everything an imported tour page renders: text, image, itinerary and the bookable periods (dates, seats, prices). */
export function importedTourFingerprint(tour, today = bangkokDate()) {
  const data = {
    name: tour.name,
    highlight: tour.highlight,
    image: tour.image,
    pdf: tour.pdf,
    countries: tour.countries,
    tags: tour.tags,
    days: tour.days,
    nights: tour.nights,
    itinerary: tour.itinerary,
    periods: availablePeriods(tour, today).map(p => [
      p.code,
      p.start,
      p.end,
      p.available,
      p.status,
      p.adultPrice,
      p.originalAdultPrice,
    ]),
  };
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
}

/**
 * Date the page last changed: the previous date when the hash matches, today when it changed or is new.
 * With no previous ledger at all (first deploy) the date is unknown, so lastmod is left out rather than guessed.
 * @param {Ledger | null} previous
 */
export function resolveLastmod(path, hash, previous, today = bangkokDate()) {
  if (!previous) return undefined;
  const before = previous[path];
  return before && before.hash === hash && /^\d{4}-\d{2}-\d{2}$/.test(before.lastmod) ? before.lastmod : today;
}

/** @returns {Ledger | null} */
export function readLedger(file = process.env.SIAM_FRESHNESS_FILE) {
  if (!file) return null;
  try {
    const ledger = JSON.parse(readFileSync(file, 'utf8'));
    return ledger && typeof ledger === 'object' && !Array.isArray(ledger) ? ledger : null;
  } catch {
    return null;
  }
}

/** @param {{ code: string }[]} tours @param {(code: string) => string} pathOf @returns {Ledger} */
export function buildLedger(tours, pathOf, previous, today = bangkokDate()) {
  /** @type {Ledger} */
  const ledger = {};
  for (const tour of tours) {
    const path = pathOf(tour.code);
    const hash = importedTourFingerprint(tour, today);
    const lastmod = resolveLastmod(path, hash, previous, today);
    // On the first deploy the sitemap omits lastmod, but the ledger records the date the data was first seen.
    ledger[path] = { hash, lastmod: lastmod ?? today };
  }
  return ledger;
}
