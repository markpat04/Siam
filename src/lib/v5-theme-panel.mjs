/** Placeholder cards in siamburi-v5/index.html's theme panel, in order. */
const placeholders = [
  { name: 'มูไต้หวัน ขอคู่ที่วัดหลงซาน ไหว้เทพเจ้าแห่งความรัก', meta: 'ไต้หวัน · 5 วัน 4 คืน', price: '฿15,900', image: 'assets/img/mu-longshan.jpg' },
  { name: 'เกียวโต มูทะลุประตูแดง ศาลเจ้าจิ้งจอกฟูชิมิ อินาริ', meta: 'ญี่ปุ่น · 5 วัน 3 คืน', price: '฿22,900', image: 'assets/img/mu-inari.jpg' },
  { name: 'ไหว้พระ 9 วัด เสริมดวงรับปีใหม่ (One Day)', meta: 'ในประเทศ · 1 วัน', price: '฿1,290', image: 'assets/img/wat-ratchanatda.jpg' },
];

export const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** Replace text the template must contain; throw if it is missing so template edits cannot fail silently. */
export function must(source, search, replacement) {
  if (!source.includes(search)) throw new Error(`Siamburi V5 template no longer contains: ${search.slice(0, 80)}`);
  return source.replace(search, () => replacement);
}

/**
 * Server-render the theme panel's tour cards from real tours. A placeholder card with no tour behind it is
 * removed, so the page never shows the template's sample tours, prices or photos.
 * @param {string} section the theme panel markup, after tour.html links became /tours
 * @param {Array<[string, string, string, string, string, string | null, number]>} tours [title, meta, price, bg, path, image, seats]
 */
export function fillThemePanel(section, tours) {
  let index = 0;
  return section.replace(/<a class="card"[\s\S]*?<\/a>/g, card => {
    const placeholder = placeholders[index];
    const tour = tours[index++];
    if (!tour || !placeholder) return '';
    card = must(card, 'class="card" href="/tours"', `class="card" href="${escapeHtml(tour[4])}"`);
    card = must(card, placeholder.name, escapeHtml(tour[0]));
    card = must(card, `>${placeholder.meta}</span>`, `>${escapeHtml(tour[1])}</span>`);
    card = must(card, placeholder.price, `฿${escapeHtml(tour[2])}`);
    return tour[5] ? must(card, placeholder.image, escapeHtml(tour[5]))
      : card.replace(new RegExp(`<img[^>]*src="${placeholder.image.replaceAll('.', '\.')}"[^>]*>`), '');
  });
}
