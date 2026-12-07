import { destinations, destinationPath } from '../lib/destinations.mjs';
import { publishedTours, siteUrl } from '../lib/publication.mjs';
import { tourPath } from '../lib/tours.mjs';
import { importedTours, importedTourPath } from '../lib/itravels.mjs';
import { storefrontPages } from '../lib/storefront-pages';

type Entry = { th?: string; en?: string };

const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const absolute = (path: string) => escape(new URL(path, siteUrl).href);

/** Every indexable page, grouped with its other-language version so each URL can list its hreflang alternates. */
export function sitemapEntries(): Entry[] {
  const english: Record<string, string> = { '/': '/en/', '/tours': '/en/tours/' };
  return [
    ...storefrontPages.filter(page => page.indexable).map(page => ({ th: page.path, en: english[page.path] })),
    ...importedTours.map(tour => ({ th: importedTourPath(tour.code) })),
    ...destinations(publishedTours).map(group => ({ th: destinationPath('th', group.key), en: destinationPath('en', group.key) })),
    ...publishedTours.map(tour => ({ th: tourPath('th', tour.slug), en: tourPath('en', tour.slug) })),
  ];
}

export function GET() {
  // Pages are regenerated on every release, so the build date is when their content last changed.
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = sitemapEntries().flatMap(entry => {
    const languages = (['th', 'en'] as const).filter(code => entry[code]);
    const links = languages.length > 1
      ? [...languages.map(code => `<xhtml:link rel="alternate" hreflang="${code}" href="${absolute(entry[code]!)}"/>`),
        `<xhtml:link rel="alternate" hreflang="x-default" href="${absolute(entry.th ?? entry.en!)}"/>`].join('')
      : '';
    return languages.map(code => `<url><loc>${absolute(entry[code]!)}</loc><lastmod>${lastmod}</lastmod>${links}</url>`);
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`, {
    headers: { 'Content-Type': 'application/xml' },
  });
}
