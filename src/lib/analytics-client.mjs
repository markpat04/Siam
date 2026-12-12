import { ga4Event, ga4MeasurementId, startGa4, stopGa4 } from './ga4.mjs';

const key = 'siam-analytics-consent';
const visitorKey = 'siam-analytics-visitor';
const endpoint = '/api/analytics/events';
let visitor = null;
let seq = 0;

export function consented() {
  return localStorage.getItem(key) === 'yes';
}
export function setAnalyticsConsent(value) {
  localStorage.setItem(key, value ? 'yes' : 'no');
  if (value) startGa4(ga4MeasurementId);
  else {
    stopGa4(ga4MeasurementId);
    const id = localStorage.getItem(visitorKey);
    if (id)
      void fetch(endpoint, {
        method: 'DELETE',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitor_id: id }),
      });
    localStorage.removeItem(visitorKey);
    visitor = null;
  }
}

/** Where a recommendation sat: page path and zero-based slot among sibling tour cards. */
export function placement(element) {
  const siblings = element.parentElement
    ? [...element.parentElement.children].filter(node => node.hasAttribute('data-tour-id'))
    : [];
  const position = siblings.indexOf(element);
  return { position: position < 0 ? null : position };
}

/**
 * @param {string} event_type
 * @param {string | null} [tour_id]
 * @param {{ position?: number | null, results?: number | null }} [detail]
 */
export function recordEvent(event_type, tour_id = null, detail = {}) {
  if (!consented()) return;
  visitor ||= localStorage.getItem(visitorKey) || crypto.randomUUID();
  localStorage.setItem(visitorKey, visitor);
  const campaign = new URL(location.href).searchParams.get('utm_campaign');
  const safeCampaign = campaign && /^[a-zA-Z0-9_-]{1,64}$/.test(campaign) ? campaign : null;
  const body = JSON.stringify({
    event_id: crypto.randomUUID(),
    seq: seq++ % 100000,
    visitor_id: visitor,
    consent: true,
    event_type,
    tour_id,
    page: location.pathname.replace(/[^A-Za-z0-9/_.%-]/g, '').slice(0, 128),
    position: detail.position ?? null,
    results: detail.results ?? null,
    source: safeCampaign ? 'campaign' : 'site',
    campaign: safeCampaign,
  });
  // Impressions stay first-party only: they are many per page and GA4 counts page views itself.
  if (event_type !== 'impression')
    ga4Event(event_type, { tour_id, position: detail.position, results: detail.results });
  // sendBeacon is fire-and-forget, survives navigation and never blocks input handling.
  if (navigator.sendBeacon?.(endpoint, new Blob([body], { type: 'application/json' }))) return;
  void fetch(endpoint, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body,
  }).catch(() => {});
}

if (typeof document !== 'undefined') {
  const banner = document.getElementById('analytics-consent');
  if (banner && !localStorage.getItem(key)) banner.hidden = false;
  if (consented()) startGa4(ga4MeasurementId);
  document.getElementById('analytics-preferences')?.addEventListener('click', () => {
    if (banner) banner.hidden = false;
  });
  banner?.addEventListener('click', event => {
    const choice = event.target.closest?.('[data-analytics-choice]');
    if (!choice) return;
    setAnalyticsConsent(choice.dataset.analyticsChoice === 'yes');
    banner.hidden = true;
  });
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[data-analytics-event]');
    if (link)
      recordEvent(
        link.dataset.analyticsEvent,
        link.dataset.tourId || null,
        link.dataset.analyticsEvent === 'tour_click' ? placement(link) : {},
      );
  });
  const cards = document.querySelectorAll('[data-analytics-impression]');
  if (cards.length && 'IntersectionObserver' in window) {
    // One shared observer; each card reports once, at least half visible.
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          recordEvent('impression', entry.target.dataset.tourId || null, placement(entry.target));
        }
      },
      { threshold: 0.5 },
    );
    cards.forEach(card => observer.observe(card));
  }
}
