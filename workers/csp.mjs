// Content-Security-Policy for every response. Inline scripts are allowed only by their SHA-256 hash, which
// scripts/csp-hashes.mjs computes from the built pages after `astro build` and writes to csp-hashes.mjs (bundled
// into the Worker) and dist/_headers (static assets the Worker never sees).
import { ga4Enabled, scriptHashes } from './csp-hashes.mjs';

const turnstile = 'https://challenges.cloudflare.com';

// Google Analytics 4 (src/lib/ga4.mjs): gtag.js and its collection endpoints, as Google documents them.
// Allowed only when the build had a GA4 Measurement ID; otherwise no Google origin is in the policy.
export const ga4Sources = {
  script: ['https://www.googletagmanager.com'],
  connect: ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com'],
};

/** The browser origins a Supabase project URL is reached on: REST/Auth over HTTP(S), Realtime over WS(S). */
export function supabaseSources(url) {
  if (!url) return [];
  try {
    const { protocol, host } = new URL(url);
    if (protocol !== 'https:' && protocol !== 'http:') return [];
    return [`${protocol}//${host}`, `${protocol === 'https:' ? 'wss' : 'ws'}://${host}`];
  } catch {
    return [];
  }
}

/**
 * @param {object} [options]
 * @param {string[]} [options.hashes] 'sha256-…' sources for the site's inline scripts.
 * @param {string[]} [options.connect] Extra connect-src sources (the Supabase project).
 * @param {string} [options.nonce] Per-response nonce. No page script uses it: Cloudflare copies it onto the
 *   scripts it injects at the edge (JavaScript Detections), which cannot be hashed because they change per request.
 * @param {boolean} [options.upgrade] Add upgrade-insecure-requests (HTTPS only; local http dev would break).
 * @param {boolean} [options.ga4] Allow Google Analytics 4. Defaults to whether the build had a Measurement ID.
 */
export function contentSecurityPolicy({
  hashes = scriptHashes,
  connect = [],
  nonce,
  upgrade = true,
  ga4 = ga4Enabled,
} = {}) {
  const analytics = ga4 ? ga4Sources : { script: [], connect: [] };
  const directives = [
    ["default-src 'self'"],
    [
      "script-src 'self'",
      ...hashes.map(hash => `'${hash}'`),
      ...(nonce ? [`'nonce-${nonce}'`] : []),
      turnstile,
      ...analytics.script,
    ],
    // Thousands of style="" attributes in the page templates; styles cannot run code.
    ["style-src 'self' 'unsafe-inline'"],
    // Staff can publish tour photos from any public HTTPS host (src/lib/tours.mjs imageUrl).
    ["img-src 'self' data: https:"],
    ["font-src 'self'"],
    ["connect-src 'self'", ...connect, ...analytics.connect],
    [`frame-src ${turnstile}`],
    ["form-action 'self'"],
    ["frame-ancestors 'none'"],
    ["base-uri 'self'"],
    ["object-src 'none'"],
    ...(upgrade ? [['upgrade-insecure-requests']] : []),
  ];
  return directives.map(parts => parts.join(' ')).join('; ');
}

/** The policy written to dist/_headers for static assets, where the Supabase origin is not known. */
export function staticContentSecurityPolicy(hashes = scriptHashes, ga4 = ga4Enabled) {
  return contentSecurityPolicy({ hashes, ga4, connect: ['https://*.supabase.co', 'wss://*.supabase.co'] });
}
