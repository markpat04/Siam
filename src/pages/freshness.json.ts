import { ledger } from '../lib/sitemap-freshness.mjs';

/** Per-page data hashes and change dates; the next build reads this back to keep sitemap lastmod honest. */
export function GET() {
  return new Response(JSON.stringify(ledger), { headers: { 'Content-Type': 'application/json' } });
}
