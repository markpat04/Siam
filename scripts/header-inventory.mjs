// Lists every link inside each page's <header> (href + accessible name, in order) for all built storefront pages.
// Used to prove a header restyle keeps navigation identical: node scripts/header-inventory.mjs > before.json
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? 'dist';
const skip = /^(admin|itravels|_astro|assets)\b/;
const pages = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(root, path).replaceAll('\\', '/');
    if (skip.test(rel)) continue;
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith('.html')) pages.push(rel);
  }
})(root);

/** Visible text of a fragment, skipping aria-hidden elements; reads tokens instead of rewriting the HTML. */
const text = html => {
  const words = [];
  let hidden = 0;
  for (const [, close, attrs, chars] of html.matchAll(/<(\/?)[a-z][\w-]*([^>]*)>|([^<]+)/gi)) {
    if (chars !== undefined) {
      if (!hidden) words.push(chars);
    } else if (close) {
      if (hidden) hidden--;
    } else if (hidden || attrs.includes('aria-hidden="true"')) {
      if (!attrs.trim().endsWith('/')) hidden++;
    }
  }
  return words.join(' ').replace(/\s+/g, ' ').trim();
};
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '';
const out = {};
for (const page of pages.sort()) {
  const html = readFileSync(join(root, page), 'utf8').replace(/<template[\s\S]*?<\/template>/gi, '');
  const headers = html.match(/<header\b[\s\S]*?<\/header>/gi) ?? [];
  out[page] = headers.map(header =>
    [...header.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map(([, tag, inner]) => [
      attr(tag, 'href'),
      attr(tag, 'aria-label') || attr(tag, 'title') || text(inner),
    ]),
  );
}
console.log(JSON.stringify(out, null, 1));
