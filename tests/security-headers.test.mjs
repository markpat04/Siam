import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  blockedInlineCode,
  executable,
  hashesModule,
  inlineScripts,
  scanSite,
  scriptHash,
  withPolicy,
} from '../scripts/csp-hashes.mjs';
import worker, { withSecurityHeaders } from '../workers/admin.mjs';
import { analyticsRoute } from '../workers/analytics.mjs';
import { checkoutRoute } from '../workers/checkout.mjs';
import { contentSecurityPolicy, supabaseSources } from '../workers/csp.mjs';

const tour = '00000000-0000-4000-8000-000000000001';

test('party size 51 is rejected by /api/departures before the database', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const env = { SIAM_SUPABASE_URL: 'https://db.example', SIAM_SUPABASE_PUBLISHABLE_KEY: 'pk' };
  const response = await worker.fetch(
    new Request(`https://siam.example/api/departures?tour=${tour}&adults=40&children=11`),
    env,
  );
  assert.equal(response.status, 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test('party size 51 is rejected by checkout before Turnstile, holds or Stripe', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const env = {
    SIAM_SUPABASE_URL: 'https://db.test',
    SIAM_SUPABASE_PUBLISHABLE_KEY: 'public',
    SIAM_SUPABASE_SECRET_KEY: 'secret',
    STRIPE_SECRET_KEY: 'sandbox',
    SIAM_PUBLIC_ORIGIN: 'https://siam.test',
  };
  const request = new Request('https://siam.test/api/checkout', {
    method: 'POST',
    headers: { authorization: 'Bearer session' },
    body: JSON.stringify({ departure: tour, request_key: tour, adults: 51, children: 0 }),
  });
  assert.equal((await checkoutRoute(request, env, {})).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test('a chunked 2 KB analytics body without Content-Length is refused with 413', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const env = { SIAM_SUPABASE_URL: 'https://example.supabase.co', SIAM_SUPABASE_SERVICE_ROLE_KEY: 'secret' };
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1024).fill(32));
      controller.enqueue(new Uint8Array(1024).fill(32));
      controller.close();
    },
  });
  const request = new Request('https://siam.test/api/analytics/events', { method: 'POST', body, duplex: 'half' });
  assert.equal(request.headers.get('content-length'), null);
  assert.equal((await analyticsRoute(request, env)).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

test('the Worker sends HSTS preload, COOP, CORP and a hash-based CSP without unsafe-inline scripts', () => {
  const page = withSecurityHeaders(new Response('<p>hi</p>', { headers: { 'Content-Type': 'text/html' } }), {
    supabaseUrl: 'https://abc.supabase.co',
  });
  assert.equal(page.headers.get('strict-transport-security'), 'max-age=63072000; includeSubDomains; preload');
  assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(page.headers.get('cross-origin-resource-policy'), 'same-origin');
  const csp = page.headers.get('content-security-policy');
  const scriptSrc = csp.match(/script-src [^;]*/)[0];
  assert.doesNotMatch(scriptSrc, /unsafe-inline|unsafe-eval/);
  assert.match(scriptSrc, /'nonce-[A-Za-z0-9+/=]{24}'/);
  assert.match(csp, /connect-src 'self' https:\/\/abc\.supabase\.co wss:\/\/abc\.supabase\.co;/);
  for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"])
    assert.ok(csp.includes(directive), directive);
  assert.match(csp, /upgrade-insecure-requests$/);
  const api = withSecurityHeaders(Response.json({}), { https: false });
  assert.doesNotMatch(api.headers.get('content-security-policy'), /nonce|upgrade-insecure-requests/);
});

test('supabaseSources maps a project URL to its HTTP and WebSocket origins', () => {
  assert.deepEqual(supabaseSources('http://127.0.0.1:54321/'), ['http://127.0.0.1:54321', 'ws://127.0.0.1:54321']);
  assert.deepEqual(supabaseSources('javascript:alert(1)'), []);
  assert.deepEqual(supabaseSources('not a url'), []);
  assert.deepEqual(supabaseSources(undefined), []);
});

test('csp-hashes hashes executable inline scripts only, with CRLF normalised like the HTML parser', async () => {
  const html =
    '<script>a()</script><script type="module">b()</script><script type="speculationrules">{}</script>' +
    '<script type="application/ld+json">{}</script><script src="/x.js"></script>';
  const scripts = inlineScripts(html);
  assert.deepEqual(
    scripts.map(s => s.type),
    ['', 'module', 'speculationrules', 'application/ld+json'],
  );
  assert.deepEqual(
    scripts.map(s => executable(s.type)),
    [true, true, true, false],
  );
  assert.equal(scriptHash('a()\r\nb()'), scriptHash('a()\nb()'));
  assert.equal(scriptHash(''), 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
  assert.deepEqual(blockedInlineCode('<template><a onClick="{{x}}"></a></template><!-- <b onclick=x> -->'), []);
  assert.equal(blockedInlineCode('<button onclick="go()">').length, 1);
  // The tokenizer ends a script at any whitespace-separated end tag, which a naive regex would miss.
  assert.deepEqual(
    inlineScripts('<script>x()</script\t\n bar><script>y()</script>').map(s => s.text),
    ['x()', 'y()'],
  );
  assert.equal(blockedInlineCode('<a href="javascript:void(0)">').length, 1);
  const dir = await mkdtemp(join(tmpdir(), 'csp-'));
  try {
    await writeFile(join(dir, 'index.html'), html);
    const { hashes, inventory } = await scanSite(dir);
    assert.equal(hashes.length, 3);
    assert.deepEqual(inventory, { pages: 1, executable: 3, data: 1 });
    assert.match(hashesModule(hashes), /export const scriptHashes = \[\n {2}'sha256-/);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('withPolicy replaces only the /* block CSP line in _headers', async () => {
  const source = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
  const policy = contentSecurityPolicy({ hashes: ['sha256-abc'] });
  const updated = withPolicy(source, policy);
  assert.ok(updated.includes(`  Content-Security-Policy: ${policy}`));
  assert.equal(updated.split('\n').length, source.split(/\r?\n/).length);
  assert.throws(() => withPolicy('/x\n  A: b', policy), /no Content-Security-Policy/);
});

test('npm run build regenerates the CSP script hashes after astro build', async () => {
  // Without this step the Worker ships hashes from the last commit, and any page whose inline script
  // changes (for example the catalogue script, which embeds tour data) is blocked by the policy.
  const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(scripts.build, /^astro build && node scripts\/csp-hashes\.mjs\b/);
});

test('Google Analytics origins are in the policy only for a GA4 build', () => {
  const without = contentSecurityPolicy({ hashes: [], ga4: false });
  assert.ok(!/google/.test(without), 'no Google origin without a Measurement ID');
  const policy = contentSecurityPolicy({ hashes: [], ga4: true });
  // Compare whole sources, not substrings: a host can only be allowed by an exact source token.
  const sources = name =>
    new Set(
      policy
        .split('; ')
        .find(d => d.startsWith(`${name} `))
        .split(' ')
        .slice(1),
    );
  assert.ok(sources('script-src').has('https://www.googletagmanager.com'));
  for (const origin of ['https://*.google-analytics.com', 'https://*.analytics.google.com'])
    assert.ok(sources('connect-src').has(origin), origin);
  assert.match(hashesModule([], true), /export const ga4Enabled = true;/);
  assert.match(hashesModule([]), /export const ga4Enabled = false;/);
});
