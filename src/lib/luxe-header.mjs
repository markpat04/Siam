// The storefront top bar and phone tab bar (issue #82), as HTML strings so the Astro pages and the raw V5
// templates (SiamburiV5.astro swaps every <header> in them) render exactly the same markup.
import { languageSwitchHtml } from './i18n.mjs';

/** @typedef {'th' | 'en'} Locale */

const PHONE = '0863187103';
const PHONE_LABEL = '086-318-7103';
const MESSENGER = 'https://m.me/SIAMBURITRAVELTOUR';
const FACEBOOK = 'https://www.facebook.com/SIAMBURITRAVELTOUR';

/** Thin line icons drawn for the glass bar; all use currentColor. */
const icon = {
  heart:
    '<path d="M12 20.3s-7.6-4.5-9.1-9.4C1.8 7.4 4 4.2 7.3 4.2c2 0 3.6 1.1 4.7 2.8 1.1-1.7 2.7-2.8 4.7-2.8 3.3 0 5.5 3.2 4.4 6.7-1.5 4.9-9.1 9.4-9.1 9.4z"/>',
  bag: '<path d="M5.5 8h13l-1 12.2a1 1 0 0 1-1 .8h-9a1 1 0 0 1-1-.8z"/><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5"/>',
  chat: '<path d="M12 3.5c-4.9 0-8.5 3.4-8.5 7.9 0 2.4 1.1 4.6 2.9 6l-.4 3.1 2.9-1.5c1 .3 2 .4 3.1.4 4.9 0 8.5-3.4 8.5-8s-3.6-7.9-8.5-7.9z"/><path d="m7.8 13.4 3-3.2 2.2 1.8 3.2-3.2"/>',
  facebook:
    '<path d="M14.5 8.2h2.3V4.6h-2.6c-2.8 0-4.3 1.7-4.3 4.4v2.2H7.4v3.5h2.5v6.8h3.6v-6.8h2.7l.5-3.5h-3.2V9.4c0-.8.4-1.2 1-1.2z"/>',
  phone:
    '<path d="M6.3 3.8h2.9l1.5 4.1-2 1.3a12 12 0 0 0 6.1 6.1l1.3-2 4.1 1.5v2.9a2 2 0 0 1-2.2 2A16.8 16.8 0 0 1 4.3 6a2 2 0 0 1 2-2.2z"/>',
  tours: '<path d="M3 13.5 21 6l-4.5 14-4.7-5.2z"/><path d="m11.8 14.8-.8 5.2 2.8-3"/>',
  outing:
    '<circle cx="9" cy="8.5" r="2.8"/><circle cx="16.8" cy="9.6" r="2.2"/><path d="M3.8 19.5c.4-3.1 2.6-5 5.2-5s4.8 1.9 5.2 5"/><path d="M15 14.6c2.6-.3 4.8 1.3 5.2 4.4"/>',
  cruise:
    '<path d="M3 15.5h18l-2.4 3.6a2 2 0 0 1-1.7.9H7.1a2 2 0 0 1-1.7-.9z"/><path d="M6 15.5V11h12v4.5"/><path d="M9 11V7.5h6V11M12 7.5V4"/>',
  about: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.4"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
const svg = (name, size = 20) =>
  `<svg class="lx-ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon[name]}</svg>`;

/** @param {Locale} locale */
export function storefrontLinks(locale) {
  const th = locale === 'th';
  const root = th ? '/' : '/en/';
  return {
    home: root,
    tours: th ? '/tours' : '/en/tours/',
    published: th ? '/tours#published-tours' : '/en/tours/#published-tours',
    outing: th ? '/outing' : '/en/outing',
    cruise: `${root}#cruise`,
    about: th ? '/about' : '/en/about',
    bookings: th ? '/booking-status' : '/en/booking-status',
  };
}

/**
 * The glass top bar. `overlay` floats it over a full-bleed hero; otherwise it reserves its own height.
 * @param {{ locale: Locale, paths: { th?: string, en?: string }, overlay?: boolean, publishedLink?: boolean }} options
 */
export function luxeHeaderHtml({ locale, paths, overlay = false, publishedLink = false }) {
  const th = locale === 'th';
  const l = storefrontLinks(locale);
  const menu = [
    [l.tours, th ? 'ทัวร์' : 'Tours'],
    [l.outing, th ? 'Outing บริษัท' : 'Company outings'],
    [l.cruise, th ? 'ล่องเรือ' : 'River cruises'],
    [l.about, th ? 'เกี่ยวกับเรา' : 'About us'],
    ...(publishedLink ? [[l.published, th ? 'ทัวร์ที่เปิดให้บริการ' : 'Available tours']] : []),
  ];
  const tool = (href, label, name, extra = '') =>
    `<a class="lx-tool lx-${name}" href="${href}" aria-label="${label}" title="${label}"${extra}>${svg(name)}</a>`;
  return `<header class="lx${overlay ? ' lx-overlay' : ''}" data-luxe-header><div class="lx-pill">
<a class="lx-logo" href="${l.home}" aria-label="${th ? 'Siamburi — หน้าแรก' : 'Siamburi — Home'}"><img src="/assets/img/logo-mark-white2.svg" alt="Siamburi" width="120" height="26"></a>
<nav class="lx-menu" aria-label="${th ? 'เมนูหลัก' : 'Main menu'}">${menu.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
<div class="lx-tools">
<a class="lx-tool lx-heart" href="${l.tours}" title="${th ? 'ทัวร์ที่บันทึกไว้' : 'Saved tours'}">${svg('heart')}<span class="lx-count" data-saved-count aria-hidden="true">0</span></a>
${tool(l.bookings, th ? 'การจองของฉัน' : 'My bookings', 'bag')}
${tool(MESSENGER, th ? 'แชทกับเราทาง Messenger' : 'Chat with us on Messenger', 'chat')}
${tool(FACEBOOK, th ? 'Facebook สยามบุรี' : 'Siamburi on Facebook', 'facebook')}
${tool(`tel:${PHONE}`, `${th ? 'โทร' : 'Call'} ${PHONE_LABEL}`, 'phone')}
</div>
<a class="lx-cta" href="${l.tours}">${th ? 'วางแผนทริป' : 'Plan a trip'}${svg('arrow', 16)}</a>
${languageSwitchHtml(locale, paths, 'lx-lang')}
</div></header>`;
}

/** Phone-only bottom tab bar: the same destinations as the top menu plus chat and call. @param {Locale} locale */
export function luxeTabbarHtml(locale) {
  const th = locale === 'th';
  const l = storefrontLinks(locale);
  const tab = (href, label, name, cls = '') =>
    `<a class="lx-tab${cls}" href="${href}">${svg(name, 22)}<span>${label}</span></a>`;
  return `<nav class="quickbar lx-tabbar" aria-label="${th ? 'ทางลัด' : 'Shortcuts'}"><span class="lx-tab-ind" aria-hidden="true"></span>${[
    tab(l.tours, th ? 'ทัวร์' : 'Tours', 'tours'),
    tab(l.outing, 'Outing', 'outing'),
    tab(l.cruise, th ? 'ล่องเรือ' : 'Cruises', 'cruise'),
    tab(l.about, th ? 'เกี่ยวกับ' : 'About', 'about'),
    tab(MESSENGER, th ? 'แชท' : 'Chat', 'chat'),
    tab(`tel:${PHONE}`, th ? 'โทร' : 'Call', 'phone', ' lx-call'),
  ].join('')}</nav>`;
}
