import { importedTours } from '../../lib/itravels.mjs';
import { depositCatalog } from '../../lib/deposit.mjs';

// Read by the Worker through its ASSETS binding to price deposits server-side.
export function GET() {
  return Response.json(depositCatalog(importedTours, {
    percent: process.env.SIAM_DEPOSIT_PERCENT,
    hours: process.env.SIAM_SUPPLIER_CONFIRM_HOURS,
  }));
}
