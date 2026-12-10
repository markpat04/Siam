// One source of truth for which Thai page has which English twin.
// Thai lives at the site root and English under /en/ (Google: separate URL per language, reciprocal hreflang).

/** @typedef {'th' | 'en'} Locale */
export const locales = /** @type {const} */ (['th', 'en']);

/** Fixed storefront pages, as [thai, english]. Dynamic pages (tours, destinations) build their pairs from tours.mjs/destinations.mjs. */
export const pagePairs = /** @type {const} */ ([
  ['/', '/en/'],
  ['/tours', '/en/tours/'],
  ['/about', '/en/about'],
  ['/outing', '/en/outing'],
  ['/outing-detail', '/en/outing-detail'],
  ['/booking-status', '/en/booking-status'],
]);

const strip = (/** @type {string} */ path) => (path.length > 1 ? path.replace(/\/$/, '') : path);

/**
 * Both language versions of a fixed page, given either one.
 * @param {string} path
 * @returns {{ th?: string, en?: string }}
 */
export function alternatesFor(path) {
  const pair = pagePairs.find(([th, en]) => strip(th) === strip(path) || strip(en) === strip(path));
  return pair ? { th: pair[0], en: pair[1] } : {};
}

/** English is the fallback for searchers whose language we do not serve; our main customers are international. */
export function xDefault(/** @type {{ th?: string, en?: string }} */ alternates) {
  return alternates.en ?? alternates.th;
}

/** Labels for the switch that leads to `target`. */
export const switchLabel = { th: 'ไทย', en: 'English' };
