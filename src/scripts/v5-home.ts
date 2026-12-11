// Interactive parts of the server-rendered home page (src/pages/index.astro). Everything here enhances markup
// that is already complete without JavaScript.
import {
  chip,
  groupChip,
  heroButton,
  heroDash,
  heroImage,
  heroLayer,
  heroProgress,
  heroWord,
  outingNav,
  outingTrack,
  themeButton,
  themeIconBox,
} from '../lib/v5-home-styles.mjs';

const all = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) =>
  [...root.querySelectorAll<T>(selector)] as T[];
const press = (buttons: HTMLElement[], active: HTMLElement, style: (on: boolean) => string) =>
  buttons.forEach(button => {
    const on = button === active;
    button.setAttribute('aria-pressed', String(on));
    button.style.cssText = style(on);
  });

// Hero carousel: advances every 6 s (9 s with reduced motion); picking a destination restarts the timer.
const picks = all('[data-hero-pick]');
if (picks.length) {
  const layers = all('[data-hero-layer]');
  const words = all('[data-hero-word]');
  const tour = document.querySelector<HTMLAnchorElement>('[data-hero-tour]')!;
  const progress = document.querySelector<HTMLElement>('[data-hero-progress]')!;
  let current = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const show = (index: number) => {
    current = index;
    layers.forEach((layer, i) => {
      const on = i === index;
      const image = layer.querySelector('img')!;
      layer.style.cssText = heroLayer(on);
      image.style.cssText = heroImage(image.dataset.pos, on);
      if (on) image.loading = 'eager';
    });
    words.forEach((word, i) => {
      word.style.cssText = heroWord(i === index);
    });
    picks.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index));
      button.style.cssText = heroButton(i === index);
      (button.lastElementChild as HTMLElement).style.cssText = heroDash(i === index);
    });
    const data = picks[index].dataset;
    tour.href = data.path!;
    for (const field of all('[data-f]', tour)) field.textContent = data[field.dataset.f!] ?? '';
    // Replay the card's soft entrance so the new tour reads as a change, not a jump.
    tour.classList.remove('is-swapping');
    void tour.offsetWidth;
    tour.classList.add('is-swapping');
    progress.style.cssText = heroProgress(index);
  };
  // Reduced motion keeps autoplay but slower; the CSS then crossfades without zoom or slide-up.
  const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 9000 : 6000;
  const hero = document.querySelector<HTMLElement>('#hero')!;
  let paused = false;
  const start = () => {
    clearInterval(timer);
    if (!paused && !document.hidden) timer = setInterval(() => show((current + 1) % picks.length), delay);
  };
  const pause = (on: boolean) => {
    paused = on;
    start();
  };
  picks.forEach((button, i) =>
    button.addEventListener('click', () => {
      show(i);
      start();
    }),
  );
  // Pause while the visitor points at or tabs into the hero, and while the tab is hidden.
  hero.addEventListener('pointerenter', event => event.pointerType === 'mouse' && pause(true));
  hero.addEventListener('pointerleave', () => pause(false));
  hero.addEventListener('focusin', () => pause(true));
  hero.addEventListener('focusout', event => !hero.contains(event.relatedTarget as Node) && pause(false));
  document.addEventListener('visibilitychange', start);
  start();
}

// Search: send only the filters that are set, and land on the catalogue list.
document.querySelector<HTMLFormElement>('#search')?.addEventListener('submit', event => {
  event.preventDefault();
  const params = new URLSearchParams();
  for (const [key, value] of new FormData(event.target as HTMLFormElement)) if (value) params.set(key, String(value));
  location.href = `/tours${params.size ? `?${params}` : ''}#itravels-tours`;
});

// Theme switcher: every theme's panel is rendered; show the chosen one.
const themeButtons = all('[data-theme]');
themeButtons.forEach(button =>
  button.addEventListener('click', () => {
    themeButtons.forEach(other => {
      const on = other === button;
      other.setAttribute('aria-checked', String(on));
      other.style.cssText = themeButton(on);
      (other.firstElementChild as HTMLElement).style.cssText = themeIconBox(on);
      other.querySelector<HTMLElement>('[data-theme-pointer]')!.hidden = !on;
    });
    for (const panel of all('[data-theme-panel]')) panel.hidden = panel.dataset.themePanel !== button.dataset.theme;
  }),
);

// Recommended tours: destination filter and saved tours (kept in localStorage).
const destChips = all('[data-dest]');
destChips.forEach(button =>
  button.addEventListener('click', () => {
    press(destChips, button, chip);
    const cards = all('#tours article[data-key]');
    cards.forEach(card => {
      card.hidden = button.dataset.dest !== 'all' && card.dataset.key !== button.dataset.dest;
    });
    document.querySelector<HTMLElement>('[data-no-tours]')!.hidden = cards.some(card => !card.hidden);
  }),
);
const savedKey = 'siam-saved-tours';
let saved: Record<string, boolean> = {};
try {
  saved = JSON.parse(localStorage.getItem(savedKey) || '{}');
} catch {}
const english = document.documentElement.lang === 'en';
const drawSaved = () => {
  for (const button of all('[data-save]')) {
    const on = !!saved[button.dataset.save!];
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute(
      'aria-label',
      english ? (on ? 'Remove from saved tours' : 'Save this tour') : on ? 'นำออกจากที่บันทึกไว้' : 'บันทึกทัวร์นี้',
    );
    button.querySelector('svg')!.setAttribute('fill', on ? '#B93C0B' : 'none');
  }
  const count = document.querySelector('[data-saved-count]');
  if (count) count.textContent = String(Object.values(saved).filter(Boolean).length);
};
all('[data-save]').forEach(button =>
  button.addEventListener('click', () => {
    saved = { ...saved, [button.dataset.save!]: !saved[button.dataset.save!] };
    try {
      localStorage.setItem(savedKey, JSON.stringify(saved));
    } catch {}
    drawSaved();
  }),
);
drawSaved();

// Outing packages: previous / next slide the track one card at a time.
const track = document.querySelector<HTMLElement>('[data-outing-track]');
if (track) {
  const max = Number(track.dataset.max);
  const [prev, next] = all('[data-outing-step]');
  let index = 0;
  const draw = () => {
    track.style.cssText = outingTrack(index);
    prev.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index >= max));
    prev.style.cssText = outingNav(index > 0);
    next.style.cssText = outingNav(index < max);
  };
  for (const button of [prev, next])
    button.addEventListener('click', () => {
      index = Math.min(max, Math.max(0, index + Number(button.dataset.outingStep)));
      draw();
    });
}

// Cruise comparison: group size updates every row's total; chips filter the rows.
let pax = Number(document.querySelector('[data-pax]')?.textContent ?? 20);
all('[data-pax-step]').forEach(button =>
  button.addEventListener('click', () => {
    pax = Math.min(300, Math.max(1, pax + Number(button.dataset.paxStep)));
    for (const label of all('[data-pax]')) label.textContent = String(pax);
    for (const total of all('[data-cruise-price]'))
      total.textContent = `฿${(Number(total.dataset.cruisePrice) * pax).toLocaleString('en-US')}`;
  }),
);
const cruiseChips = all('[data-cruise-filter]');
cruiseChips.forEach(button =>
  button.addEventListener('click', () => {
    press(cruiseChips, button, chip);
    const filter = button.dataset.cruiseFilter!;
    for (const row of all('tr[data-tags]'))
      row.hidden = filter !== 'all' && !row.dataset.tags!.split(' ').includes(filter);
  }),
);

// Deals: cycle through the rendered deal cards.
const deals = all('[data-deal]');
let deal = 0;
document.querySelector('[data-next-deal]')?.addEventListener('click', () => {
  deal = (deal + 1) % deals.length;
  deals.forEach((card, i) => {
    card.hidden = i !== deal;
  });
  document.querySelector('[data-deal-no]')!.textContent = String(deal + 1);
});

// Custom trip: who is travelling.
const groupChips = all('[data-group]');
groupChips.forEach(button => button.addEventListener('click', () => press(groupChips, button, groupChip)));

// Floating "Ask our team" button: shown only once the hero and its tour card have scrolled out of view.
const ask = document.querySelector<HTMLElement>('.ask-float');
const heroArea = document.getElementById('hero');
if (ask && heroArea) {
  new IntersectionObserver(([entry]) => ask.classList.toggle('is-on', !entry.isIntersecting)).observe(heroArea);
} else ask?.classList.add('is-on');
