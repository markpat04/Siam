import { writeFile } from 'node:fs/promises';

const { ITRAVELS_API_TOKEN, SIAM_ITRAVELS_FILE } = process.env;
if (!ITRAVELS_API_TOKEN || !SIAM_ITRAVELS_FILE) throw new Error('Configure ITRAVELS_API_TOKEN and SIAM_ITRAVELS_FILE.');
const origin = 'https://api.itravels.center';

async function get(path) {
  const response = await fetch(new URL(path, origin), {
    headers: { 'itravels-secret': ITRAVELS_API_TOKEN },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`iTravels returned HTTP ${response.status} for ${new URL(path, origin).pathname}`);
  return response.json();
}

async function all(path) {
  const items = [];
  for (let offset = 0; ; offset += 100) {
    const page = await get(`${path}?limit=100&offset=${offset}`);
    if (!Array.isArray(page.items) || !Number.isInteger(page.count)) throw new Error('Invalid iTravels page');
    items.push(...page.items);
    if (!page.has_more) {
      if (items.length !== page.count) throw new Error('iTravels catalog changed during export; retry');
      return items;
    }
    if (page.items.length === 0 || offset > 10000) throw new Error('iTravels pagination did not advance');
  }
}

function plain(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&') // last, so "&amp;lt;" stays "&lt;" instead of becoming "<"
    .replace(/\s+/g, ' ')
    .trim();
}

function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function price(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

const programs = await all('/api/v2/programs/');
const periods = await all('/api/v2/periods/');
const byProgram = new Map();
for (const period of periods) {
  const id = period.program_id;
  if (!byProgram.has(id)) byProgram.set(id, []);
  byProgram.get(id).push(period);
}

const results = [];
for (const program of programs) {
  if (!/^[A-Za-z0-9-]{1,60}$/.test(program.code ?? '')) throw new Error('Invalid iTravels program code');
  const detail = await get(`/api/v2/programs/${encodeURIComponent(program.code)}/`);
  const rows = (byProgram.get(program.id) ?? [])
    .map(period => ({
      code: String(period.code ?? ''),
      start: String(period.date_start ?? ''),
      end: String(period.date_end ?? ''),
      available: Number.isInteger(period.seat_available) ? period.seat_available : null,
      status: String(period.status ?? ''),
      adultPrice: price(period.prices?.find(item => item.type === 'ADULT')?.price ?? period.final_price),
      originalAdultPrice: price(
        period.prices?.find(item => item.type === 'ADULT')?.price_before_discount ?? period.original_price,
      ),
    }))
    .filter(period => /^\d{4}-\d{2}-\d{2}$/.test(period.start));
  rows.sort((a, b) => a.start.localeCompare(b.start));
  results.push({
    code: program.code,
    name: plain(detail.name || program.name),
    highlight: plain(detail.highlight),
    image: https(detail.banner_url || program.banner_url),
    pdf: https(detail.pdf_url || program.pdf_url),
    countries: (detail.countries ?? []).map(country => plain(country.name)).filter(Boolean),
    tags: (detail.tags ?? []).map(tag => plain(tag.name)).filter(Boolean),
    days: Number.isInteger(detail.day) ? detail.day : null,
    nights: Number.isInteger(detail.night) ? detail.night : null,
    itinerary: (detail.itinerary ?? [])
      .map(day => ({ day: day.day, highlight: plain(day.highlight) }))
      .filter(day => day.highlight),
    periods: rows,
  });
}
results.sort((a, b) => a.code.localeCompare(b.code));
if (results.length === 0) throw new Error('iTravels returned an empty catalog; refusing to publish');
await writeFile(SIAM_ITRAVELS_FILE, JSON.stringify(results));
console.info(`Exported ${results.length} iTravels tours and ${periods.length} periods`);
