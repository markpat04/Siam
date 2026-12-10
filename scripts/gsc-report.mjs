#!/usr/bin/env node
// Weekly Google Search Console report: last 7 days vs the previous 7 days.
// Env: GSC_SERVICE_ACCOUNT_JSON (service-account key JSON), GSC_SITE_URL (e.g. "sc-domain:example.com"
// or "https://example.com/"). Optional: GSC_REPORT_OUT (write Markdown to this file instead of stdout).
// Uses plain fetch + RS256 JWT signing via node:crypto (no Google SDK).
import { createSign } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
// Search Console data is finalised with a ~2-3 day lag.
export const DATA_LAG_DAYS = 3;
const LOW_CTR = 0.02;

const base64url = input => Buffer.from(input).toString('base64url');

export function signServiceAccountJwt(account, nowSeconds = Math.floor(Date.now() / 1000)) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(account.private_key, 'base64url')}`;
}

export async function getAccessToken(account, fetchImpl = fetch) {
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: signServiceAccountJwt(account),
    }),
  });
  if (!response.ok) throw new Error(`Google token exchange failed: HTTP ${response.status}`);
  return (await response.json()).access_token;
}

const isoDate = date => date.toISOString().slice(0, 10);
const addDays = (date, days) => new Date(date.getTime() + days * 86_400_000);

export function reportWindows(today = new Date()) {
  const end = addDays(new Date(`${isoDate(today)}T00:00:00Z`), -DATA_LAG_DAYS);
  return {
    current: { startDate: isoDate(addDays(end, -6)), endDate: isoDate(end) },
    previous: { startDate: isoDate(addDays(end, -13)), endDate: isoDate(addDays(end, -7)) },
  };
}

export async function querySearchAnalytics({ token, siteUrl, body, fetchImpl = fetch }) {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = new Error(`Search Analytics query failed: HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return (await response.json()).rows ?? [];
}

/** Joins current and previous rows on their first key and computes deltas. */
export function compareRows(currentRows, previousRows) {
  const previous = new Map(previousRows.map(row => [row.keys[0], row]));
  return currentRows.map(row => {
    const before = previous.get(row.keys[0]);
    return {
      key: row.keys[0],
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      previousClicks: before?.clicks ?? 0,
      clicksDelta: row.clicks - (before?.clicks ?? 0),
      positionDelta: before?.position != null && row.position != null ? row.position - before.position : null,
    };
  });
}

export function summarize(currentRows, previousRows) {
  const total = rows => {
    const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
    const impressions = rows.reduce((sum, row) => sum + row.impressions, 0);
    return { clicks, impressions, ctr: impressions ? clicks / impressions : 0 };
  };
  return { current: total(currentRows), previous: total(previousRows) };
}

export function analyze({ queries, previousQueries, pages, previousPages, generativeAi = null }, limit = 10) {
  const queryRows = compareRows(queries, previousQueries);
  const pageRows = compareRows(pages, previousPages);
  const byClicks = (a, b) => b.clicks - a.clicks || b.impressions - a.impressions;
  const movers = [...queryRows, ...pageRows.map(row => ({ ...row, isPage: true }))];
  // Rows that vanished entirely this week also count as fallers.
  const currentKeys = new Set([...queries, ...pages].map(row => row.keys[0]));
  for (const [rows, isPage] of [
    [previousQueries, false],
    [previousPages, true],
  ]) {
    for (const row of rows) {
      if (!currentKeys.has(row.keys[0]) && row.clicks > 0) {
        movers.push({ key: row.keys[0], clicks: 0, previousClicks: row.clicks, clicksDelta: -row.clicks, isPage });
      }
    }
  }
  const medianCtr = median(pageRows.map(row => row.ctr));
  return {
    totals: summarize(pages, previousPages),
    topQueries: [...queryRows].sort(byClicks).slice(0, limit),
    topPages: [...pageRows].sort(byClicks).slice(0, limit),
    risers: movers
      .filter(row => row.clicksDelta > 0)
      .sort((a, b) => b.clicksDelta - a.clicksDelta)
      .slice(0, limit),
    fallers: movers
      .filter(row => row.clicksDelta < 0)
      .sort((a, b) => a.clicksDelta - b.clicksDelta)
      .slice(0, limit),
    lowCtrPages: pageRows
      .filter(row => row.impressions >= 100 && row.ctr < Math.max(LOW_CTR, medianCtr / 2))
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, limit),
    generativeAi,
  };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const num = value => Math.round(value).toLocaleString('en-US');
const pct = value => `${(value * 100).toFixed(1)}%`;
const pos = value => (value == null ? '—' : value.toFixed(1));
const signed = value => (value > 0 ? `+${num(value)}` : num(value));
const cell = text => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
const change = (now, before) => (before ? ` (${signed(now - before)}, ${pct((now - before) / before)})` : '');

function table(headers, rows) {
  if (!rows.length) return '_ไม่มีข้อมูล (no data)_\n';
  return [
    `| ${headers.join(' | ')} |`,
    `|${headers.map(() => ' --- ').join('|')}|`,
    ...rows.map(r => `| ${r.map(cell).join(' | ')} |`),
  ]
    .join('\n')
    .concat('\n');
}

const metricRows = rows => rows.map(r => [r.key, num(r.clicks), num(r.impressions), pct(r.ctr), pos(r.position)]);
const METRIC_HEADERS = ['', 'Clicks', 'Impressions', 'CTR', 'Position'];

export function renderReport(analysis, { siteUrl, windows }) {
  const { current, previous } = analysis.totals;
  const lines = [
    `# รายงาน Search Console รายสัปดาห์ — ${windows.current.startDate} → ${windows.current.endDate}`,
    '',
    `Property: \`${siteUrl}\` · compared with ${windows.previous.startDate} → ${windows.previous.endDate}`,
    '',
    '## ภาพรวม (Overview)',
    '',
    `- Clicks: **${num(current.clicks)}**${change(current.clicks, previous.clicks)}`,
    `- Impressions: **${num(current.impressions)}**${change(current.impressions, previous.impressions)}`,
    `- CTR: **${pct(current.ctr)}** (previous ${pct(previous.ctr)})`,
    '',
    '## คำค้นยอดนิยม (Top queries)',
    '',
    table(['Query', ...METRIC_HEADERS.slice(1)], metricRows(analysis.topQueries)),
    '## หน้ายอดนิยม (Top pages)',
    '',
    table(['Page', ...METRIC_HEADERS.slice(1)], metricRows(analysis.topPages)),
    '## ขาขึ้น / ขาลง (Biggest risers and fallers by clicks)',
    '',
    '### ขาขึ้น (Risers)',
    '',
    table(
      ['Query / page', 'Clicks', 'Change'],
      analysis.risers.map(r => [r.key, num(r.clicks), signed(r.clicksDelta)]),
    ),
    '### ขาลง (Fallers)',
    '',
    table(
      ['Query / page', 'Clicks', 'Change'],
      analysis.fallers.map(r => [r.key, num(r.clicks), signed(r.clicksDelta)]),
    ),
    '## โอกาสปรับปรุง CTR (High impressions, low CTR)',
    '',
    'Pages with ≥100 impressions and CTR below 2% (or below half the site median, if higher). Review title and meta description.',
    '',
    table(['Page', ...METRIC_HEADERS.slice(1)], metricRows(analysis.lowCtrPages)),
    '## AI Overviews / AI Mode (generative AI)',
    '',
  ];
  const ai = analysis.generativeAi;
  if (!ai) {
    lines.push('_ไม่มีข้อมูล generative AI จาก API ในสัปดาห์นี้ (not available for this property or API)._', '');
  } else {
    const { current: aiNow, previous: aiBefore } = ai.totals;
    lines.push(
      `- Clicks: **${num(aiNow.clicks)}**${change(aiNow.clicks, aiBefore.clicks)}`,
      `- Impressions: **${num(aiNow.impressions)}**${change(aiNow.impressions, aiBefore.impressions)}`,
      `- CTR: **${pct(aiNow.ctr)}** (previous ${pct(aiBefore.ctr)})`,
      '',
      'Top pages cited in generative AI features (the API reports no position or query breakdown here):',
      '',
      table(
        ['Page', 'Clicks', 'Impressions', 'CTR'],
        ai.topPages.map(r => [r.key, num(r.clicks), num(r.impressions), pct(r.ctr)]),
      ),
    );
  }
  lines.push('<sub>Generated by `scripts/gsc-report.mjs` (.github/workflows/gsc-weekly.yml).</sub>', '');
  return lines.join('\n');
}

export async function fetchReportData({ token, siteUrl, windows, fetchImpl = fetch, rowLimit = 250 }) {
  const run = (window, dimension, extra = {}) =>
    querySearchAnalytics({
      token,
      siteUrl,
      fetchImpl,
      body: { ...window, dimensions: [dimension], type: 'web', rowLimit, dataState: 'final', ...extra },
    });
  const [queries, previousQueries, pages, previousPages] = await Promise.all([
    run(windows.current, 'query'),
    run(windows.previous, 'query'),
    run(windows.current, 'page'),
    run(windows.previous, 'page'),
  ]);
  let generativeAi = null;
  try {
    // scope=generativeAi (Search Console API, Dec 2026): AI Overviews + AI Mode clicks/impressions/CTR, page-level only.
    const [aiPages, aiPreviousPages] = await Promise.all([
      run(windows.current, 'page', { scope: 'generativeAi' }),
      run(windows.previous, 'page', { scope: 'generativeAi' }),
    ]);
    generativeAi = {
      totals: summarize(aiPages, aiPreviousPages),
      topPages: compareRows(aiPages, aiPreviousPages)
        .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
        .slice(0, 10),
    };
  } catch (error) {
    if (error.status !== 400 && error.status !== 404) throw error;
    console.warn(`Generative AI slice unavailable (HTTP ${error.status}); skipping.`);
  }
  return { queries, previousQueries, pages, previousPages, generativeAi };
}

async function main() {
  const { GSC_SERVICE_ACCOUNT_JSON: keyJson, GSC_SITE_URL: siteUrl, GSC_REPORT_OUT: out } = process.env;
  if (!keyJson || !siteUrl) {
    console.error('GSC_SERVICE_ACCOUNT_JSON and GSC_SITE_URL must be set. Run scripts/gsc-setup-wizard.sh first.');
    process.exit(2);
  }
  const token = await getAccessToken(JSON.parse(keyJson));
  const windows = reportWindows();
  const markdown = renderReport(analyze(await fetchReportData({ token, siteUrl, windows })), { siteUrl, windows });
  if (out) await writeFile(out, markdown);
  else process.stdout.write(markdown);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
