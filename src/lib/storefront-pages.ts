export const storefrontPages = [
  { id: 'index', path: '/', indexable: true },
  { id: 'tours', path: '/tours', indexable: true },
  { id: 'tour', path: '/tour', indexable: false },
  { id: 'booking', path: '/booking', indexable: false },
  { id: 'booking-status', path: '/booking-status', indexable: false },
  { id: 'outing', path: '/outing', indexable: true },
  { id: 'outing-detail', path: '/outing-detail', indexable: true },
  { id: 'about', path: '/about', indexable: true },
] as const;
