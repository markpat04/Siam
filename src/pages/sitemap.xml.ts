import { destinationPath, destinations } from '../lib/destinations.mjs';
import { importedTourPath, importedTours } from '../lib/itravels.mjs';
import { publishedTours, siteUrl } from '../lib/publication.mjs';
import { ledger, previousLedger } from '../lib/sitemap-freshness.mjs';
import { storefrontPages } from '../lib/storefront-pages';
import { tourPath } from '../lib/tours.mjs';

type Entry = { th?: string; en?: string; lastmod?: string };

const escapeXml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const absolute = (path: string) => escapeXml(new URL(path, siteUrl).href);

/** Every indexable page, grouped with its other-language version so each URL can list its hreflang alternates. */
export function sitemapEntries(): Entry[] {
  const english: Record<string, string> = { '/': '/en/', '/tours': '/en/tours/' };
  return [
    ...storefrontPages.filter(page => page.indexable).map(page => ({ th: page.path, en: english[page.path] })),
    ...importedTours.map(tour => {
      const path = importedTourPath(tour.code);
      // Only published once a previous ledger exists to compare against (see src/lib/freshness.mjs).
      return { th: path, lastmod: previousLedger ? ledger[path]?.lastmod : undefined };
    }),
    ...destinations(publishedTours).map(group => ({
      th: destinationPath('th', group.key),
      en: destinationPath('en', group.key),
    })),
    ...publishedTours.map(tour => ({
      th: tourPath('th', tour.slug),
      en: tourPath('en', tour.slug),
      lastmod: tour.publishedAt?.slice(0, 10),
    })),
  ];
}

export function GET() {
  const urls = sitemapEntries().flatMap(entry => {
    const languages = (['th', 'en'] as const).filter(code => entry[code]);
    const links =
      languages.length > 1
        ? [
            ...languages.map(
              code => `<xhtml:link rel="alternate" hreflang="${code}" href="${absolute(entry[code]!)}"/>`,
            ),
            `<xhtml:link rel="alternate" hreflang="x-default" href="${absolute(entry.th ?? entry.en!)}"/>`,
          ].join('')
        : '';
    return languages.map(
      code =>
        `<url><loc>${absolute(entry[code]!)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ''}${links}</url>`,
    );
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`,
    {
      headers: { 'Content-Type': 'application/xml' },
    },
  );
}
