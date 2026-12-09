import { siteUrl } from '../lib/publication.mjs';

// Private flows (booking results, proposals) stay crawlable so crawlers can read their noindex.
const privatePaths = ['/admin/', '/api/'];

export function GET() {
  const body = [
    'User-agent: *',
    'Allow: /',
    ...privatePaths.map(path => `Disallow: ${path}`),
    '',
    `Sitemap: ${new URL('/sitemap.xml', siteUrl).href}`,
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
