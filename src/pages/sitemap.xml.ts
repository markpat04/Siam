import { publishedTours, siteUrl } from '../lib/publication.mjs';
import { localeSchema, tourPath } from '../lib/tours.mjs';

export function GET() {
  const paths = localeSchema.options.flatMap(locale => [
    `/${locale}/`,
    ...publishedTours.map(tour => tourPath(locale, tour.slug)),
  ]);
  const urls = paths.map(path => `<url><loc>${new URL(path, siteUrl).href}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`, {
    headers: { 'Content-Type': 'application/xml' },
  });
}
