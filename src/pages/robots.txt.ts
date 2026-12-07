import { siteUrl } from '../lib/publication.mjs';

const privatePaths = ['/admin/', '/api/', '/booking-result', '/proposal'];

export function GET() {
  const body = ['User-agent: *', 'Allow: /', ...privatePaths.map(path => `Disallow: ${path}`), '', `Sitemap: ${new URL('/sitemap.xml', siteUrl).href}`, ''].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
