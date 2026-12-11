import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const origin = new URL(process.env.SIAM_SITE_URL || 'https://siam-staging.mark254741.workers.dev');
assert.equal(origin.protocol, 'https:');
const path = process.env.SIAM_LOAD_PATH || '/';
assert.ok(path.startsWith('/') && !path.startsWith('//'));
const phases = (process.env.SIAM_LOAD_PHASES || '100,250,500,1000').split(',').map(Number);
assert.ok(phases.every(count => Number.isInteger(count) && count > 0 && count <= 1000));
const url = new URL(path, origin);
const report = { origin: origin.origin, path: url.pathname, started_at: new Date().toISOString(), phases: [] };

for (const count of phases) {
  const start = performance.now();
  const samples = await Promise.all(
    Array.from({ length: count }, async () => {
      const began = performance.now();
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(15000),
          headers: { 'Cache-Control': 'no-cache' },
        });
        await response.arrayBuffer();
        return { ms: performance.now() - began, status: response.status };
      } catch (error) {
        return { ms: performance.now() - began, error: error.name || 'NetworkError' };
      }
    }),
  );
  const sorted = samples.map(sample => sample.ms).sort((a, b) => a - b);
  const statuses = Object.fromEntries(
    [...new Set(samples.map(sample => sample.status || sample.error))].map(status => [
      status,
      samples.filter(sample => (sample.status || sample.error) === status).length,
    ]),
  );
  const result = {
    concurrent: count,
    total_ms: Math.round(performance.now() - start),
    p50_ms: Math.round(sorted[Math.ceil(count * 0.5) - 1]),
    p95_ms: Math.round(sorted[Math.ceil(count * 0.95) - 1]),
    statuses,
  };
  report.phases.push(result);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (Object.keys(statuses).some(status => status !== '200')) break;
}
report.finished_at = new Date().toISOString();
if (process.env.SIAM_LOAD_REPORT) await writeFile(process.env.SIAM_LOAD_REPORT, `${JSON.stringify(report, null, 2)}\n`);
if (report.phases.at(-1)?.concurrent !== phases.at(-1)) process.exitCode = 1;
