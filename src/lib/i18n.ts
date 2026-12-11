// One source of truth for which Thai page has which English twin.
// Thai lives at the site root and English under /en/ (Google: separate URL per language, reciprocal hreflang).

export type Locale = 'th' | 'en';
export const locales = ['th', 'en'] as const satisfies readonly Locale[];

/** The URL of each language version of one page. */
export interface Alternates {
  th?: string;
  en?: string;
}

/** Fixed storefront pages, as [thai, english]. Dynamic pages (tours, destinations) build their pairs from tours.ts/destinations.mjs. */
export const pagePairs = [
  ['/', '/en/'],
  ['/tours', '/en/tours/'],
  ['/about', '/en/about'],
  ['/outing', '/en/outing'],
  ['/outing-detail', '/en/outing-detail'],
  ['/booking-status', '/en/booking-status'],
] as const;

const strip = (path: string): string => (path.length > 1 ? path.replace(/\/$/, '') : path);

/** Both language versions of a fixed page, given either one. */
export function alternatesFor(path: string): Alternates {
  const pair = pagePairs.find(([th, en]) => strip(th) === strip(path) || strip(en) === strip(path));
  return pair ? { th: pair[0], en: pair[1] } : {};
}

/** English is the fallback for searchers whose language we do not serve; our main customers are international. */
export function xDefault(alternates: Alternates): string | undefined {
  return alternates.en ?? alternates.th;
}

const names: Record<Locale, string> = { th: 'ไทย', en: 'English' };
const globe =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>';

/**
 * The language switch: a TH | EN segmented pill, current language highlighted.
 * Plain links (no script) so crawlers and no-JS visitors can follow them. The luxe header (luxe-header.mjs)
 * injects it as a string.
 * @param current language of the page being rendered
 * @param paths the page in each language; a missing language links to its tour list
 * @param className extra classes for placement
 */
export function languageSwitchHtml(current: Locale, paths: Alternates, className = ''): string {
  const label = current === 'th' ? 'เลือกภาษา' : 'Choose language';
  const items = locales
    .map(code => {
      const active = code === current;
      const href = paths[code] ?? (code === 'en' ? '/en/tours/' : '/tours');
      const attrs = active ? 'aria-current="page"' : `data-lang-switch="${code}"`;
      // Accessible name starts with the visible "TH"/"EN" (WCAG 2.5.3), then the full language name.
      return `<a href="${href}" hreflang="${code}" lang="${code}" title="${names[code]}" ${attrs}>${code.toUpperCase()}<span class="langswitch-name"> ${names[code]}</span></a>`;
    })
    .join('');
  return `<nav class="${`langswitch ${className}`.trim()}" aria-label="${label}">${globe}${items}</nav>`;
}
