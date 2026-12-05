import { readFileSync } from 'node:fs';

/** @typedef {{ code: string, start: string, end: string, available: number | null, status: string, adultPrice: number | null }} ImportedPeriod */
/** @typedef {{ code: string, name: string, highlight: string, image: string | null, pdf: string | null, countries: string[], days: number | null, nights: number | null, itinerary: { day: number, highlight: string }[], periods: ImportedPeriod[] }} ImportedTour */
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
