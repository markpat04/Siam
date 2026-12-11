export const storefrontPages = [
  { id: 'index', path: '/', en: '/en/', indexable: true },
  { id: 'tours', path: '/tours', en: '/en/tours/', indexable: true },
  { id: 'booking-status', path: '/booking-status', en: '/en/booking-status', indexable: false },
  { id: 'outing', path: '/outing', en: '/en/outing', indexable: true },
  { id: 'outing-detail', path: '/outing-detail', en: '/en/outing-detail', indexable: true },
  { id: 'about', path: '/about', en: '/en/about', indexable: true },
] as const;
