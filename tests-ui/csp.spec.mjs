// Every built page runs under the Worker's Content-Security-Policy with zero violations (issue #91).
// By default the policy is added to each page response from scripts/serve-dist.mjs, built exactly as the Worker
// builds it. Set SIAM_CSP_SITE (for example http://127.0.0.1:4402 from `npx wrangler dev --port 4402`) to load the
// pages from the real Worker and check the header it sends instead.

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { contentSecurityPolicy, supabaseSources } from '../workers/csp.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const site = process.env.SIAM_CSP_SITE;
const policy = contentSecurityPolicy({
  connect: supabaseSources('https://example.supabase.co'),
  nonce: 'cGxheXdyaWdodA==',
  upgrade: false,
});

function pages(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return pages(path);
    if (!entry.name.endsWith('.html')) return [];
    const url = `/${relative(dist, path).replaceAll('\\', '/')}`;
    return [url.endsWith('/index.html') ? url.slice(0, -'index.html'.length) : url.slice(0, -'.html'.length)];
  });
}

test.describe('content security policy', () => {
  test.skip(({ isMobile }) => isMobile, 'The policy does not depend on the viewport; desktop covers every page.');

  for (const path of pages(dist).sort()) {
    test(`${path} runs without CSP violations`, async ({ page, baseURL }) => {
      const violations = [];
      page.on('console', message => {
        if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(`console: ${message.text()}`);
      });
      await page.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', event =>
          window.__cspViolations.push(`${event.effectiveDirective} blocked ${event.blockedURI || 'inline'}`),
        );
      });
      if (!site)
        await page.route('**/*', async route => {
          if (route.request().resourceType() !== 'document') return route.continue();
          const response = await route.fetch();
          await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
        });
      const response = await page.goto(new URL(path, site ?? baseURL).href, { waitUntil: 'networkidle' });
      expect(response?.status(), `${path} loads`).toBeLessThan(400);
      if (site) {
        const header = response.headers()['content-security-policy'] ?? '';
        expect(header).toMatch(/script-src 'self' 'sha256-/);
        expect(header.match(/script-src[^;]*/)[0]).not.toContain('unsafe-inline');
      }
      // Run scroll-linked scripts and the speculation rules (prefetch on hover) before reading the report.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const link = page.locator('a[href^="/"]:visible').first();
      if (await link.count()) await link.hover().catch(() => {});
      await page.waitForTimeout(300);
      violations.push(...(await page.evaluate(() => window.__cspViolations)));
      expect(violations).toEqual([]);
    });
  }
});
