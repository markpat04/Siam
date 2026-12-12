// Google Analytics 4, loaded only after the visitor allows analytics (see analytics-client.mjs).
// The Measurement ID comes from PUBLIC_GA4_MEASUREMENT_ID at build time; without it nothing loads.

/** @param {unknown} value */
export function validGa4Id(value) {
  return typeof value === 'string' && /^G-[A-Z0-9]{4,16}$/.test(value) ? value : null;
}

export const ga4MeasurementId = validGa4Id(import.meta.env?.PUBLIC_GA4_MEASUREMENT_ID);

// Only the path and utm_* survive: query strings and fragments can hold sign-in codes,
// access tokens or booking details, which must never reach Google.
/** @param {string} href */
export function safePageUrl(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) if (/^utm_[a-z]{1,16}$/.test(key)) kept.append(key, value.slice(0, 100));
  const query = kept.toString();
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
}

let started = null;
let loaded = false;

/** Starts gtag.js once. Call only after consent. @param {string | null} id */
export function startGa4(id) {
  if (!id || started) return false;
  started = id;
  window[`ga-disable-${id}`] = false;
  if (loaded) {
    // Consent given again after a withdrawal on the same page: gtag.js is already here.
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    return true;
  }
  loaded = true;
  window.dataLayer ||= [];
  // gtag.js reads the Arguments object itself, so this must stay a classic function.
  window.gtag = function gtag() {
    // biome-ignore lint/complexity/noArguments: gtag.js requires the Arguments object.
    window.dataLayer.push(arguments);
  };
  window.gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'granted',
  });
  window.gtag('js', new Date());
  window.gtag('config', id, {
    page_location: safePageUrl(location.href),
    page_referrer: document.referrer ? safePageUrl(document.referrer) : undefined,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.append(script);
  return true;
}

/** @param {string} name @param {Record<string, unknown>} params */
export function ga4Event(name, params) {
  if (!started) return;
  window.gtag('event', name, Object.fromEntries(Object.entries(params).filter(([, v]) => v != null)));
}

/** Stops collection and removes the _ga cookies on this host and every parent domain. */
export function stopGa4(id = started) {
  // Without a Measurement ID GA4 never ran on this site, so there is nothing to stop or clear.
  if (!id) return;
  window[`ga-disable-${id}`] = true;
  if (started) window.gtag('consent', 'update', { analytics_storage: 'denied' });
  started = null;
  const parts = location.hostname.split('.');
  const domains = [''];
  for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join('.')}`);
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (!/^_ga(_|$)/.test(name)) continue;
    // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing in older Safari and Firefox, and deletion must reach every visitor.
    for (const domain of domains) document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
  }
}
