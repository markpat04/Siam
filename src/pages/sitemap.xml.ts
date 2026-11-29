import { destinations, destinationPath } from '../lib/destinations.mjs';
import { publishedTours, siteUrl } from '../lib/publication.mjs';
import { tourPath } from '../lib/tours.mjs';
import { storefrontPages } from '../lib/storefront-pages';

export function GET() {
  const paths = [
    ...storefrontPages.filter(page => page.indexable).map(page => page.path),
    '/en/', '/en/tours/',
    ...(['th', 'en'] as const).flatMap(locale => [
      ...destinations(publishedTours).map(group => destinationPath(locale, group.key)),
      ...publishedTours.map(tour => tourPath(locale, tour.slug)),
    ]),
  ];
  const urls = paths.map(path => `<url><loc>${new URL(path, siteUrl).href}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`, {
    headers: { 'Content-Type': 'application/xml' },
  });
}
