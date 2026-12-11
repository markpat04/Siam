// Browser side of LuxeNav.astro: motion and state for the glass top bar and the phone tab bar.

interface Card {
  match: string;
  label: string;
  note: string;
  img: string;
}

const CURTAIN_FLAG = 'luxe-curtain';
const SAVED_KEY = 'siam-saved-tours';
const hoverDesktop = () => matchMedia('(hover: hover) and (min-width: 861px)').matches;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Same page, ignoring .html, a trailing slash and index. */
export function samePage(a: string, b: string): boolean {
  const norm = (path: string) =>
    path
      .replace(/\/index(\.html)?$/, '/')
      .replace(/\.html$/, '')
      .replace(/\/+$/, '') || '/';
  return norm(a) === norm(b);
}

/** The link for the page being viewed: same path and no in-page #hash. */
export function currentLink<T extends { pathname: string; hash: string; origin: string }>(
  links: T[],
  here: { pathname: string; origin: string },
): T | undefined {
  return links.find(link => !link.hash && link.origin === here.origin && samePage(link.pathname, here.pathname));
}

function rollLabel(link: HTMLAnchorElement) {
  if (link.children.length || !link.textContent?.trim()) return;
  const label = link.textContent.trim();
  const roll = document.createElement('span');
  roll.className = 'luxe-roll';
  const front = document.createElement('span');
  front.textContent = label;
  const back = document.createElement('span');
  back.textContent = label;
  back.setAttribute('aria-hidden', 'true');
  roll.append(front, back);
  link.replaceChildren(roll);
}

/** A sliding pill under the current item that follows the pointer. */
function glide(nav: HTMLElement, links: HTMLAnchorElement[], indicator: HTMLElement, current?: HTMLAnchorElement) {
  const moveTo = (link?: HTMLAnchorElement) => {
    if (!link) {
      indicator.style.opacity = '0';
      return;
    }
    indicator.style.opacity = '1';
    indicator.style.width = `${link.offsetWidth}px`;
    indicator.style.transform = `translateX(${link.offsetLeft}px)`;
  };
  const rest = () => {
    for (const link of links) link.classList.toggle('luxe-on', link === current);
    moveTo(current);
  };
  for (const link of links) {
    link.addEventListener('mouseenter', () => {
      if (!hoverDesktop()) return;
      for (const other of links) other.classList.toggle('luxe-on', other === link);
      moveTo(link);
    });
  }
  nav.addEventListener('mouseleave', rest);
  nav.addEventListener('focusout', event => {
    if (!nav.contains(event.relatedTarget as Node)) rest();
  });
  // Place without animating, then let later moves glide.
  indicator.style.transition = 'none';
  rest();
  requestAnimationFrame(() => indicator.style.removeProperty('transition'));
  addEventListener('resize', rest);
  document.fonts?.ready.then(rest);
}

function enhanceHeader(header: HTMLElement) {
  header.dataset.luxe = '1';
  const nav = header.querySelector<HTMLElement>('.lx-menu');
  if (nav) {
    const links = [...nav.querySelectorAll<HTMLAnchorElement>(':scope > a')];
    const indicator = document.createElement('span');
    indicator.className = 'luxe-ind';
    indicator.setAttribute('aria-hidden', 'true');
    nav.prepend(indicator);
    for (const link of links) rollLabel(link);
    glide(nav, links, indicator, currentLink(links, location));
    setupFlyout(links);
  }
  const tools = [...header.querySelectorAll<HTMLAnchorElement>('.lx-tool:not(.lx-heart)')];
  currentLink(tools, location)?.classList.add('luxe-on');
  // Clear glass over the hero; frosted white once the page moves.
  const light = () => header.classList.toggle('lx-light', scrollY > 24);
  light();
  addEventListener('scroll', light, { passive: true });
}

function enhanceTabbar(bar: HTMLElement) {
  bar.dataset.luxe = '1';
  const links = [...bar.querySelectorAll<HTMLAnchorElement>('.lx-tab:not(.lx-call)')];
  const indicator = bar.querySelector<HTMLElement>('.lx-tab-ind');
  if (indicator) glide(bar, links, indicator, currentLink(links, location));
}

/** Saved-tour badge: same storage as the home page's save buttons; hidden at zero. */
function syncSaved() {
  for (const badge of document.querySelectorAll<HTMLElement>('.lx-count[data-saved-count]')) {
    if (!badge.dataset.synced) {
      badge.dataset.synced = '1';
      try {
        const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || '{}') as Record<string, boolean>;
        badge.textContent = String(Object.values(saved).filter(Boolean).length);
      } catch {}
    }
    const empty = (badge.textContent ?? '0').trim() === '0';
    if (badge.hasAttribute('data-empty') !== empty) badge.toggleAttribute('data-empty', empty);
  }
}

function setupFlyout(links: HTMLAnchorElement[]) {
  const source = document.getElementById('luxe-flyout');
  const tours = links.find(link => /\/tours(\/|\.html)?$/.test(link.pathname) && !link.hash);
  if (!source || !tours) return;
  const cards: Card[] = JSON.parse(source.dataset.luxeCards ?? '[]');
  const target = (match: string) => (match === 'tours' ? tours : links.find(link => link.href.includes(match)));
  const items = cards.flatMap(card => {
    const link = target(card.match);
    return link ? [{ ...card, href: link.getAttribute('href') ?? link.href }] : [];
  });
  if (items.length < 2) return;

  document.querySelector('.luxe-flyout')?.remove();
  const panel = document.createElement('div');
  panel.className = 'luxe-flyout';
  panel.id = 'luxe-flyout-panel';
  for (const item of items) {
    const a = document.createElement('a');
    a.href = item.href;
    const ph = document.createElement('span');
    ph.className = 'luxe-ph';
    const img = document.createElement('img');
    img.src = item.img;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    ph.append(img);
    const title = document.createElement('b');
    title.textContent = item.label;
    const note = document.createElement('small');
    note.textContent = item.note;
    a.append(ph, title, note);
    panel.append(a);
  }
  document.body.append(panel);
  tours.setAttribute('aria-controls', panel.id);
  tours.setAttribute('aria-expanded', 'false');

  let timer: number | undefined;
  const open = () => {
    if (!hoverDesktop()) return;
    clearTimeout(timer);
    const box = tours.getBoundingClientRect();
    const width = panel.offsetWidth;
    const left = Math.min(Math.max(16, box.left + box.width / 2 - width / 2), innerWidth - width - 16);
    panel.style.left = `${left}px`;
    panel.style.top = `${box.bottom + 18}px`;
    panel.classList.add('open');
    tours.setAttribute('aria-expanded', 'true');
  };
  const close = () => {
    panel.classList.remove('open');
    tours.setAttribute('aria-expanded', 'false');
  };
  const later = () => {
    timer = window.setTimeout(close, 180);
  };
  tours.addEventListener('mouseenter', open);
  tours.addEventListener('focus', open);
  tours.addEventListener('mouseleave', later);
  tours.addEventListener('blur', event => {
    if (!panel.contains(event.relatedTarget as Node)) later();
  });
  panel.addEventListener('mouseenter', () => clearTimeout(timer));
  panel.addEventListener('mouseleave', later);
  panel.addEventListener('focusout', event => {
    if (!panel.contains(event.relatedTarget as Node) && event.relatedTarget !== tours) later();
  });
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && panel.classList.contains('open')) {
      close();
      tours.focus();
    }
  });
  addEventListener('scroll', close, { passive: true });
}

function curtain() {
  const el = document.createElement('div');
  el.className = 'luxe-curtain in';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
  document.body.append(el);
}

let listening = false;
function listenForLanguage() {
  if (listening) return;
  listening = true;
  document.addEventListener('click', event => {
    const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[data-lang-switch]');
    if (!link) return;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (reducedMotion()) return;
    event.preventDefault();
    curtain();
    addEventListener(
      'pageswap',
      swap => (swap as Event & { viewTransition?: { skipTransition(): void } }).viewTransition?.skipTransition(),
      { once: true },
    );
    try {
      sessionStorage.setItem(CURTAIN_FLAG, '1');
    } catch {}
    setTimeout(() => location.assign(link.href), 460);
  });
}

export function enhanceAll() {
  listenForLanguage();
  for (const header of document.querySelectorAll<HTMLElement>('header[data-luxe-header]:not([data-luxe])'))
    enhanceHeader(header);
  for (const bar of document.querySelectorAll<HTMLElement>('nav.lx-tabbar:not([data-luxe])')) enhanceTabbar(bar);
  syncSaved();
}
