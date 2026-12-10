#!/usr/bin/env node
// Submit only new or changed sitemap URLs to IndexNow (https://www.indexnow.org/documentation).
//
//   node scripts/indexnow.mjs write-key            -> writes public/indexnow-key.txt from INDEXNOW_KEY (before build)
//   node scripts/indexnow.mjs submit <previous.xml> -> diffs dist/sitemap.xml against the previously deployed sitemap
//
// INDEXNOW_KEY is a GitHub secret (8-128 chars of a-z, A-Z, 0-9, '-'). It is never committed:
// public/indexnow-key.txt is git-ignored and written only in the deploy job.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const KEY_PATH = '/indexnow-key.txt';
const decode = value =>
  value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');

/** @returns {Map<string, string>} loc -> lastmod ('' when absent) */
export function parseSitemap(xml) {
  const urls = new Map();
  for (const [, body] of String(xml ?? '').matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = body.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (loc) urls.set(decode(loc.trim()), body.match(/<lastmod>([^<]*)<\/lastmod>/)?.[1]?.trim() ?? '');
  }
  return urls;
}

/** URLs that are new, or whose lastmod changed (including gaining or losing one). Removed URLs are not submitted. */
export function changedUrls(previousXml, nextXml) {
  const before = parseSitemap(previousXml);
  return [...parseSitemap(nextXml)]
    .filter(([loc, lastmod]) => !before.has(loc) || before.get(loc) !== lastmod)
    .map(([loc]) => loc);
}

export function validKey(key) {
  return typeof key === 'string' && /^[A-Za-z0-9-]{8,128}$/.test(key);
}

/** IndexNow accepts up to 10,000 URLs per request, all on one host. */
export function submissionBodies(urls, key, siteUrl) {
  const host = new URL(siteUrl).host;
  const own = urls.filter(url => new URL(url).host === host);
  const bodies = [];
  for (let i = 0; i < own.length; i += 10_000)
    bodies.push({ host, key, keyLocation: new URL(KEY_PATH, siteUrl).href, urlList: own.slice(i, i + 10_000) });
  return bodies;
}

async function main([command, previousFile]) {
  const key = process.env.INDEXNOW_KEY;
  if (!validKey(key)) {
    console.log('IndexNow skipped: INDEXNOW_KEY is not set or invalid.');
    return;
  }
  if (command === 'write-key') {
    await writeFile(new URL(`../public${KEY_PATH}`, import.meta.url), key);
    return;
  }
  if (command !== 'submit' || !previousFile)
    throw new Error('Usage: indexnow.mjs write-key | submit <previous-sitemap.xml>');
  const siteUrl = process.env.SIAM_SITE_URL;
  if (!siteUrl) throw new Error('SIAM_SITE_URL is required');
  const previous = await readFile(previousFile, 'utf8').catch(() => '');
  if (!previous) console.log('No previous sitemap: every URL counts as new.');
  const next = await readFile(new URL('../dist/sitemap.xml', import.meta.url), 'utf8');
  const urls = changedUrls(previous, next);
  console.log(`IndexNow: ${urls.length} new or changed URL(s).`);
  for (const body of submissionBodies(urls, key, siteUrl)) {
    const response = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    // 200/202 accepted; anything else is reported but never fails the deploy.
    console.log(`IndexNow responded HTTP ${response.status} for ${body.urlList.length} URL(s).`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2));
