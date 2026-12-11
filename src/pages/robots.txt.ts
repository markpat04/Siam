import { siteUrl } from '../lib/publication.mjs';

// Private flows (booking results, proposals) stay crawlable so crawlers can read their noindex.
const privatePaths = ['/admin/', '/api/'];

// AI search and answer engines that fetch pages to cite them in results, named so the policy is explicit.
// A crawler obeys only the group that names it, so each group repeats the private-path rules.
const aiSearchCrawlers = ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot'];

const group = (agent: string) => [
  `User-agent: ${agent}`,
  'Allow: /',
  ...privatePaths.map(path => `Disallow: ${path}`),
  '',
];

export function GET() {
  const body = [
    '# AI search crawlers: allowed, so answers can cite and link to our tours.',
    ...aiSearchCrawlers.flatMap(group),
    // Training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot) fall under the default group below.
    // Whether to opt out of model training is a business decision, tracked in #96.
    '# Everyone else, including model-training crawlers (see #96).',
    ...group('*'),
    `Sitemap: ${new URL('/sitemap.xml', siteUrl).href}`,
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
