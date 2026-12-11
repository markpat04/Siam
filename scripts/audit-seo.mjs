// Audits the built storefront in dist/ for on-page SEO: unique titles of at most 65 characters and descriptions,
// canonical + reciprocal hreflang, Open Graph/Twitter tags, valid JSON-LD, dateModified matching sitemap lastmod,
// no internal links to *.html, sitemap, robots (AI search crawlers allowed) and /llms.txt.
// Usage: node scripts/audit-seo.mjs [distDir]
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const problems = [];
const fail = (page, message) => problems.push(`${page}: ${message}`);

async function htmlFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(entry => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '_astro' || entry.name === 'assets' ? [] : htmlFiles(path);
      return entry.name.endsWith('.html') ? [path] : [];
    }),
  );
  return nested.flat();
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const tags = (html, pattern) => [...html.matchAll(pattern)].map(match => match[0]);
// &amp; last, so "&amp;quot;" decodes to "&quot;" rather than '"'.
const decode = value => value?.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

// Longest title search results show in full; tour titles are clipped to fit (src/lib/seo.mjs).
const titleMax = 65;
const robots = await readFile(join(dist, 'robots.txt'), 'utf8').catch(() => '');
const siteOrigin = new URL(robots.match(/^Sitemap: (\S+)$/m)?.[1] ?? 'http://invalid').origin;
// Pages must link to clean URLs (/tours, not tours.html): a *.html link costs crawlers and visitors a redirect.
const htmlLinks = [];
// Links another open ticket still has to clean up, as "page href". Remove an entry once its fix lands.
const pendingHtmlLinks = new Set([
  // Home hero button in src/components/home/Hero.astro, rewritten in the UX ticket (#93).
  '/index.html tours.html',
]);
const internalHtmlLink = href => {
  const local = href.startsWith(siteOrigin) ? href.slice(siteOrigin.length) : href;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(local)) return false;
  return /\.html$/i.test(local.split(/[?#]/)[0]);
};

const pages = [];
for (const file of await htmlFiles(dist)) {
  const html = await readFile(file, 'utf8');
  const name = `/${relative(dist, file).split(sep).join('/')}`;
  for (const [, raw] of html.matchAll(/\shref="([^"]*)"/gi)) {
    const href = decode(raw);
    if (internalHtmlLink(href) && !pendingHtmlLinks.has(`${name} ${href}`)) htmlLinks.push(`${name}: ${href}`);
  }
  const head = (html.match(/<head>([\s\S]*?)<\/head>/i)?.[1] ?? html).replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  if (/http-equiv="refresh"/.test(head)) continue; // locale redirect stubs
  const robots = tags(head, /<meta name="robots"[^>]*>/g)
    .map(tag => attr(tag, 'content'))
    .join();
  if (name.startsWith('/admin/') || name === '/photo-credit.html') continue;
  const noindex = robots.includes('noindex');
  const canonical = tags(head, /<link rel="canonical"[^>]*>/g).map(tag => attr(tag, 'href'));
  const alternates = Object.fromEntries(
    tags(head, /<link rel="alternate" hreflang[^>]*>/g).map(tag => [attr(tag, 'hreflang'), attr(tag, 'href')]),
  );
  const meta = (key, value) =>
    decode(attr(tags(head, new RegExp(`<meta ${key}="${value}"[^>]*>`, 'g'))[0] ?? '', 'content'));
  pages.push({
    name,
    noindex,
    canonical: canonical[0],
    alternates,
    lang: html.match(/<html[^>]*\blang="([^"]+)"/)?.[1],
    title: decode(head.match(/<title>([^<]*)<\/title>/)?.[1]?.trim()),
    description: meta('name', 'description'),
    og: { title: meta('property', 'og:title'), image: meta('property', 'og:image'), url: meta('property', 'og:url') },
    twitter: meta('name', 'twitter:card'),
    jsonLd: tags(html, /<script type="application\/ld\+json">[\s\S]*?<\/script\s*>/gi).map(tag =>
      tag.replace(/^<script[^>]*>|<\/script\s*>$/gi, ''),
    ),
    lcpImages: tags(html, /<img\b[^>]*fetchpriority="high"[^>]*>/g),
    lazyAboveFold: tags(html, /<img\b[^>]*fetchpriority="high"[^>]*loading="lazy"[^>]*>/g),
    blockingFonts: tags(head, /<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/g).filter(
      tag => /rel="stylesheet"/.test(tag) && !/media="print"/.test(tag),
    ),
  });
}

const indexable = pages.filter(page => !page.noindex);

/** Every indexable page has exactly one <h1>; copies inside <template> (client-side re-render sources) do not count. */
async function checkOneH1(list) {
  for (const page of list) {
    const html = await readFile(join(dist, ...page.name.slice(1).split('/')), 'utf8');
    const count = (html.replace(/<template\b[\s\S]*?<\/template>/gi, '').match(/<h1[\s>]/gi) ?? []).length;
    if (count !== 1) fail(page.name, `has ${count} <h1> elements (expected 1)`);
  }
}
await checkOneH1(indexable);
const byCanonical = new Map(indexable.map(page => [page.canonical, page]));
const seen = { title: new Map(), description: new Map() };
const types = new Set();

for (const page of indexable) {
  if (!page.title) fail(page.name, 'missing <title>');
  else if (page.title.length > titleMax) fail(page.name, `title is ${page.title.length} chars (max ${titleMax})`);
  if (!page.description) fail(page.name, 'missing meta description');
  for (const key of ['title', 'description']) {
    const value = page[key];
    if (value && seen[key].has(value)) fail(page.name, `duplicate ${key} with ${seen[key].get(value)}`);
    seen[key].set(value, page.name);
  }
  if (page.description && page.description.length > 170)
    fail(page.name, `description is ${page.description.length} chars`);
  if (!page.canonical?.startsWith('http')) fail(page.name, 'missing absolute canonical');
  if (!page.alternates['x-default']) fail(page.name, 'missing hreflang x-default');
  if (!page.alternates[page.lang]) fail(page.name, `missing self hreflang ${page.lang}`);
  else if (page.alternates[page.lang] !== page.canonical) fail(page.name, 'self hreflang differs from canonical');
  for (const [language, href] of Object.entries(page.alternates)) {
    if (language === 'x-default' || href === page.canonical) continue;
    const other = byCanonical.get(href);
    if (!other) fail(page.name, `hreflang ${language} points to ${href}, which is not an indexable page`);
    else if (other.alternates[page.lang] !== page.canonical)
      fail(page.name, `hreflang ${language} is not reciprocated by ${other.name}`);
  }
  if (!page.og.title || !page.og.image?.startsWith('http') || page.og.url !== page.canonical)
    fail(page.name, 'incomplete Open Graph tags');
  if (page.twitter !== 'summary_large_image') fail(page.name, 'missing twitter:card');
  if (!page.jsonLd.length) fail(page.name, 'no JSON-LD');
  for (const source of page.jsonLd) {
    let data;
    try {
      data = JSON.parse(source);
    } catch (error) {
      fail(page.name, `invalid JSON-LD: ${error.message}`);
      continue;
    }
    for (const node of data['@graph'] ?? [data]) {
      [node['@type']].flat().forEach(type => types.add(type));
      if (node.dateModified) page.dateModified = node.dateModified;
      if ([node['@type']].flat().includes('Product')) {
        const offer = node.offers;
        if (!offer?.priceCurrency || !(offer.lowPrice > 0) || !offer.availability)
          fail(page.name, 'Product without a complete offer');
      }
      if (node['@type'] === 'BreadcrumbList' && node.itemListElement.some(item => !item.item?.startsWith('http')))
        fail(page.name, 'breadcrumb item without an absolute URL');
    }
  }
  if (page.lazyAboveFold.length) fail(page.name, 'LCP image is lazy-loaded');
  if (page.blockingFonts.length) fail(page.name, 'render-blocking Google Fonts stylesheet');
}

const sitemap = await readFile(join(dist, 'sitemap.xml'), 'utf8').catch(() => '');
const sitemapUrls = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => decode(match[1])));
// lastmod is optional, but when present it must be a real date: a build date on every URL teaches crawlers to ignore it.
for (const [, value] of sitemap.matchAll(/<lastmod>([^<]*)<\/lastmod>/g))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('/sitemap.xml', `invalid lastmod ${value}`);
for (const page of indexable) if (!sitemapUrls.has(page.canonical)) fail('/sitemap.xml', `missing ${page.canonical}`);
for (const url of sitemapUrls)
  if (!byCanonical.has(url)) fail('/sitemap.xml', `lists ${url}, which is not an indexable page`);
// A page's JSON-LD dateModified and its sitemap <lastmod> come from the same freshness data and must agree.
const lastmods = new Map(
  [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?/g)].map(match => [
    decode(match[1]),
    match[2],
  ]),
);
for (const page of indexable)
  if (lastmods.get(page.canonical) !== page.dateModified)
    fail(
      page.name,
      `JSON-LD dateModified ${page.dateModified} differs from sitemap lastmod ${lastmods.get(page.canonical)}`,
    );
if (!/^Sitemap: https?:\/\/\S+\/sitemap\.xml$/m.test(robots)) fail('/robots.txt', 'missing Sitemap line');
// AI search crawlers each get a group that allows the site, so AI answers can cite and link to it.
const robotGroups = robots.split(/\n\s*\n/).map(group => group.split('\n').filter(line => !line.startsWith('#')));
for (const agent of ['*', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot']) {
  const group = robotGroups.find(lines => lines.includes(`User-agent: ${agent}`));
  if (!group?.includes('Allow: /') || group.includes('Disallow: /'))
    fail('/robots.txt', `no group allowing User-agent: ${agent}`);
}

// /llms.txt (llmstxt.org): an H1, a blockquote summary, and exactly the tour pages the sitemap lists.
const llms = await readFile(join(dist, 'llms.txt'), 'utf8').catch(() => '');
const isTourPage = url => /^\/(?:itravels|tour|en\/tours)\/[^/]+\/$/.test(new URL(url).pathname);
const llmsTours = new Set(
  [...(llms.split(/^## Tours$/m)[1] ?? '').matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(match => match[1]),
);
if (!llms.trim()) fail('/llms.txt', 'missing or empty');
else {
  if (!/^# \S/.test(llms)) fail('/llms.txt', 'does not start with an H1');
  if (!/^> \S/m.test(llms)) fail('/llms.txt', 'missing blockquote summary');
  for (const url of sitemapUrls) if (isTourPage(url) && !llmsTours.has(url)) fail('/llms.txt', `missing tour ${url}`);
  for (const url of llmsTours)
    if (!sitemapUrls.has(url)) fail('/llms.txt', `lists ${url}, which is not in the sitemap`);
}
for (const link of htmlLinks) fail(link, 'internal link to *.html; use the clean path');

console.log(
  `Indexable pages: ${indexable.length}, noindex pages: ${pages.length - indexable.length}, sitemap URLs: ${sitemapUrls.size}`,
);
console.log(`JSON-LD types: ${[...types].sort().join(', ')}`);
console.log(
  `Longest title: ${Math.max(0, ...indexable.map(page => page.title?.length ?? 0))} chars, llms.txt tours: ${llmsTours.size}, internal *.html links: ${htmlLinks.length}`,
);
if (problems.length) {
  console.error(problems.map(problem => `✗ ${problem}`).join('\n'));
  process.exit(1);
}
console.log('✓ SEO audit passed');
