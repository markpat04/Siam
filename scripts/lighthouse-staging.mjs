// Lighthouse lab audit of every public page type on staging (never production).
// Usage: node scripts/lighthouse-staging.mjs [outDir]
// Needs Chrome and network access for `npx lighthouse`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const origin = new URL(process.env.SIAM_SITE_URL || 'https://siam-staging.mark254741.workers.dev');
assert.ok(!/siamburitour\.com$/.test(origin.hostname), 'Lighthouse audits run against staging only');
const outDir = process.argv[2] || 'lighthouse-reports'; // raw reports are large; commit only summary.json
mkdirSync(outDir, { recursive: true });
const runs = Number(process.env.SIAM_LH_RUNS || 3);

export const pages = (
  process.env.SIAM_LH_PAGES ||
  [
    'home-th=/',
    'home-en=/en/',
    'tours-th=/tours',
    'tours-en=/en/tours/',
    'tour-detail-th=/itravels/AEK190/',
    'outing-detail-th=/outing-detail',
    'booking-th=/booking',
    'my-bookings-th=/booking-status',
    'my-bookings-en=/en/booking-status/',
  ].join(',')
)
  .split(',')
  .map(entry => {
    const [name, path] = entry.split('=');
    return { name, path };
  });

const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const rows = [];
for (const page of pages)
  for (const formFactor of ['mobile', 'desktop']) {
    const samples = [];
    for (let run = 0; run < runs; run++) {
      const file = join(outDir, `${page.name}-${formFactor}-${run}.json`);
      execFileSync(
        'npx',
        [
          '-y',
          'lighthouse@12.8.2',
          new URL(page.path, origin).href,
          '--quiet',
          '--chrome-flags=--headless=new',
          '--only-categories=performance',
          '--output=json',
          `--output-path=${file}`,
          ...(formFactor === 'desktop' ? ['--preset=desktop'] : []),
        ],
        { stdio: 'inherit', shell: process.platform === 'win32' },
      );
      const report = JSON.parse(readFileSync(file, 'utf8'));
      samples.push({
        score: Math.round(report.categories.performance.score * 100),
        fcp: report.audits['first-contentful-paint'].numericValue,
        lcp: report.audits['largest-contentful-paint'].numericValue,
        tbt: report.audits['total-blocking-time'].numericValue,
        cls: report.audits['cumulative-layout-shift'].numericValue,
      });
    }
    const pick = key => median(samples.map(sample => sample[key]));
    const row = {
      page: page.name,
      path: page.path,
      formFactor,
      runs,
      score: pick('score'),
      fcp_ms: Math.round(pick('fcp')),
      lcp_ms: Math.round(pick('lcp')),
      tbt_ms: Math.round(pick('tbt')),
      cls: Number(pick('cls').toFixed(3)),
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
writeFileSync(
  join(outDir, 'summary.json'),
  `${JSON.stringify({ origin: origin.origin, at: new Date().toISOString(), rows }, null, 2)}\n`,
);
const failing = rows.filter(
  row => row.score < (row.formFactor === 'mobile' ? 90 : 95) || row.lcp_ms > 2500 || row.cls > 0.1,
);
if (failing.length) {
  console.error('Below target:', failing.map(row => `${row.page}/${row.formFactor}`).join(', '));
  process.exitCode = 1;
}
