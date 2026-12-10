import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  analyze,
  compareRows,
  fetchReportData,
  renderReport,
  reportWindows,
  signServiceAccountJwt,
} from '../scripts/gsc-report.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/gsc-search-analytics.json', import.meta.url), 'utf8'));
const windows = reportWindows(new Date('2026-12-10T12:00:00Z'));

function fakeFetch({ aiStatus = 200 } = {}) {
  const calls = [];
  const impl = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const period = body.startDate === windows.current.startDate ? 'current' : 'previous';
    if (body.scope === 'generativeAi') {
      if (aiStatus !== 200) return new Response('{}', { status: aiStatus });
      return Response.json(fixture[period].ai);
    }
    return Response.json(fixture[period][body.dimensions[0]]);
  };
  return { impl, calls };
}

test('report windows cover two adjacent 7-day ranges ending after the data lag', () => {
  assert.deepEqual(windows, {
    current: { startDate: '2026-12-01', endDate: '2026-12-07' },
    previous: { startDate: '2026-11-24', endDate: '2026-11-30' },
  });
});

test('compareRows joins on key and computes click and position deltas', () => {
  const [row] = compareRows(fixture.current.query.rows, fixture.previous.query.rows);
  assert.equal(row.clicksDelta, 40);
  assert.ok(Math.abs(row.positionDelta - -0.8) < 1e-9);
  const newRow = compareRows(fixture.current.query.rows, fixture.previous.query.rows)[2];
  assert.equal(newRow.previousClicks, 0);
  assert.equal(newRow.positionDelta, null);
});

test('analyze finds risers, fallers (including vanished rows) and low-CTR pages', async () => {
  const { impl } = fakeFetch();
  const data = await fetchReportData({ token: 't', siteUrl: 'sc-domain:siam.example', windows, fetchImpl: impl });
  const result = analyze(data);
  assert.equal(result.topQueries[0].key, 'ทัวร์เชียงใหม่');
  assert.deepEqual(
    result.risers.map(r => [r.key, r.clicksDelta]),
    [
      ['ทัวร์เชียงใหม่', 40],
      ['https://siam.example/tours/chiang-mai', 40],
      ['phuket island | hopping', 5],
      ['https://siam.example/tours/phuket', 2],
    ],
  );
  assert.deepEqual(
    result.fallers.map(r => [r.key, r.clicksDelta]),
    [
      ['https://siam.example/tours/bangkok', -25],
      ['bangkok day tour', -20],
      ['krabi tour', -15],
    ],
  );
  assert.deepEqual(
    result.lowCtrPages.map(r => r.key),
    ['https://siam.example/tours/bangkok', 'https://siam.example/tours/phuket'],
  );
  assert.equal(result.totals.current.clicks, 162);
  assert.equal(result.generativeAi.totals.current.clicks, 12);
});

test('generative AI slice is requested with scope=generativeAi and skipped gracefully when rejected', async () => {
  const { impl, calls } = fakeFetch({ aiStatus: 400 });
  const data = await fetchReportData({ token: 't', siteUrl: 'sc-domain:siam.example', windows, fetchImpl: impl });
  assert.equal(calls.filter(c => c.scope === 'generativeAi').length, 2);
  assert.equal(data.generativeAi, null);
  const markdown = renderReport(analyze(data), { siteUrl: 'sc-domain:siam.example', windows });
  assert.match(markdown, /not available/);
});

test('other API failures are not swallowed', async () => {
  const { impl } = fakeFetch({ aiStatus: 500 });
  await assert.rejects(fetchReportData({ token: 't', siteUrl: 's', windows, fetchImpl: impl }), /HTTP 500/);
});

test('renderReport produces Thai-headed Markdown with escaped table cells', async () => {
  const { impl } = fakeFetch();
  const data = await fetchReportData({ token: 't', siteUrl: 'sc-domain:siam.example', windows, fetchImpl: impl });
  const markdown = renderReport(analyze(data), { siteUrl: 'sc-domain:siam.example', windows });
  assert.match(markdown, /^# รายงาน Search Console รายสัปดาห์ — 2026-12-01 → 2026-12-07/);
  assert.match(markdown, /Clicks: \*\*162\*\* \(\+17, 11\.7%\)/);
  assert.match(markdown, /phuket island \\\| hopping/);
  assert.match(markdown, /## AI Overviews \/ AI Mode/);
  assert.match(markdown, /\| https:\/\/siam\.example\/tours\/chiang-mai \| 12 \| 600 \| 2\.0% \|/);
});

test('service-account JWT is a verifiable RS256 token for the read-only scope', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = signServiceAccountJwt(
    { client_email: 'bot@p.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) },
    1000,
  );
  const [header, claims, signature] = jwt.split('.');
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${header}.${claims}`);
  assert.ok(verifier.verify(publicKey, signature, 'base64url'));
  const payload = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(payload.scope, 'https://www.googleapis.com/auth/webmasters.readonly');
  assert.equal(payload.exp, 4600);
});
