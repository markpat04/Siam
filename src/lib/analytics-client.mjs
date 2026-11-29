const key = 'siam-analytics-consent';
const visitorKey = 'siam-analytics-visitor';
let visitor = null;

export function consented() { return localStorage.getItem(key) === 'yes'; }
export function setAnalyticsConsent(value) {
  localStorage.setItem(key, value ? 'yes' : 'no');
  if (!value) {
    const id = localStorage.getItem(visitorKey);
    if (id) void fetch('/api/analytics/events', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitor_id: id }) });
    localStorage.removeItem(visitorKey);
    visitor = null;
  }
}
/** @param {string} event_type @param {string | null} [tour_id] */
export function recordEvent(event_type, tour_id = null) {
  if (!consented()) return;
  visitor ||= localStorage.getItem(visitorKey) || crypto.randomUUID();
  localStorage.setItem(visitorKey, visitor);
  const campaign = new URL(location.href).searchParams.get('utm_campaign');
  const safeCampaign = campaign && /^[a-zA-Z0-9_-]{1,64}$/.test(campaign) ? campaign : null;
  void fetch('/api/analytics/events', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitor_id: visitor, consent: true, event_type, tour_id,
      source: safeCampaign ? 'campaign' : 'site', campaign: safeCampaign }) });
}

if (typeof document !== 'undefined') {
  const banner = document.getElementById('analytics-consent');
  if (banner && !localStorage.getItem(key)) banner.hidden = false;
  document.getElementById('analytics-preferences')?.addEventListener('click', () => { if (banner) banner.hidden = false; });
  banner?.addEventListener('click', event => {
    const choice = event.target.closest?.('[data-analytics-choice]');
    if (!choice) return;
    setAnalyticsConsent(choice.dataset.analyticsChoice === 'yes');
    banner.hidden = true;
  });
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[data-analytics-event]');
    if (link) recordEvent(link.dataset.analyticsEvent, link.dataset.tourId || null);
  });
  document.querySelectorAll('[data-analytics-impression]').forEach(element => {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        recordEvent('impression', element.dataset.tourId || null);
        observer.disconnect();
      }
    });
    observer.observe(element);
  });
}
