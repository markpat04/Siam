#!/usr/bin/env node
// Gate for the unattended daily data deploy: refuse a fresh iTravels export that looks broken.
//   node scripts/validate-itravels.mjs <export.json> [previous-freshness.json]
// The previous ledger (live /freshness.json) gives the live tour count; a drop of more than 30% aborts.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const MAX_DROP = 0.3;
const isDate = value =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const priceOk = value => value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0);
const seatsOk = value => value === null || (Number.isInteger(value) && value >= 0);

/** @returns {string[]} problems; empty means the export may be deployed */
export function validateExport(tours, liveCount = null) {
  if (!Array.isArray(tours)) return ['export is not an array'];
  const problems = [];
  if (tours.length === 0) problems.push('export has no tours');
  if (liveCount && tours.length < liveCount * (1 - MAX_DROP))
    problems.push(`tour count fell from ${liveCount} to ${tours.length} (more than ${MAX_DROP * 100}%)`);
  const codes = new Set();
  tours.forEach((tour, i) => {
    const at = `tour[${i}]${tour?.code ? ` ${tour.code}` : ''}`;
    if (!tour || typeof tour !== 'object') return problems.push(`${at}: not an object`);
    if (typeof tour.code !== 'string' || !tour.code) problems.push(`${at}: missing code`);
    else if (codes.has(tour.code)) problems.push(`${at}: duplicate code`);
    else codes.add(tour.code);
    if (typeof tour.name !== 'string' || !tour.name.trim()) problems.push(`${at}: missing name`);
    for (const key of ['countries', 'tags', 'itinerary', 'periods'])
      if (!Array.isArray(tour[key])) problems.push(`${at}: ${key} is not an array`);
    for (const period of Array.isArray(tour.periods) ? tour.periods : []) {
      const p = `${at} period ${period?.code ?? '?'}`;
      if (!isDate(period?.start) || !isDate(period?.end)) problems.push(`${p}: invalid dates`);
      else if (period.end < period.start) problems.push(`${p}: ends before it starts`);
      if (!priceOk(period?.adultPrice) || !priceOk(period?.originalAdultPrice))
        problems.push(`${p}: price must be positive`);
      if (!seatsOk(period?.available)) problems.push(`${p}: invalid seat count`);
      if (typeof period?.status !== 'string') problems.push(`${p}: missing status`);
    }
  });
  return problems;
}

export function liveTourCount(ledger) {
  if (!ledger || typeof ledger !== 'object') return null;
  const count = Object.keys(ledger).filter(path => path.startsWith('/itravels/')).length;
  return count || null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [exportFile, ledgerFile] = process.argv.slice(2);
  const tours = JSON.parse(await readFile(exportFile, 'utf8'));
  const ledger = ledgerFile ? await readFile(ledgerFile, 'utf8').then(JSON.parse, () => null) : null;
  const problems = validateExport(tours, liveTourCount(ledger));
  if (problems.length) {
    console.error(`iTravels export rejected:\n- ${problems.slice(0, 50).join('\n- ')}`);
    process.exit(1);
  }
  console.log(`iTravels export OK: ${tours.length} tours (live: ${liveTourCount(ledger) ?? 'unknown'}).`);
}
