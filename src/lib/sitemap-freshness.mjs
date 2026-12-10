import { buildLedger, readLedger } from './freshness.mjs';
import { importedTourPath, importedTours } from './itravels.mjs';

/** The previously deployed ledger, computed once per build and shared by /sitemap.xml and /freshness.json. */
export const previousLedger = readLedger();
export const ledger = buildLedger(importedTours, importedTourPath, previousLedger);
