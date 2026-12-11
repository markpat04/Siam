import { buildLedger, readLedger } from './freshness.mjs';
import { importedTourPath, importedTours } from './itravels.mjs';

/** The previously deployed ledger, computed once per build and shared by /sitemap.xml and /freshness.json. */
export const previousLedger = readLedger();
export const ledger = buildLedger(importedTours, importedTourPath, previousLedger);

/**
 * The date an imported tour page last changed. The sitemap's <lastmod>, the page's JSON-LD dateModified and
 * its visible "updated" line all read this, so they never disagree. Unknown until a previous ledger exists
 * to compare against (see src/lib/freshness.mjs).
 * @param {string} path
 */
export function importedLastmod(path) {
  return previousLedger ? ledger[path]?.lastmod : undefined;
}

/** @param {{ publishedAt?: string }} tour */
export function publishedLastmod(tour) {
  return tour.publishedAt?.slice(0, 10);
}
