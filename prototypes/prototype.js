const design = document.querySelector('#design');
// Only follow same-site relative paths from the design picker.
design?.addEventListener('change', () => {
  if (/^\.?\/?[\w./-]+$/.test(design.value) && !design.value.startsWith('//')) window.location.assign(design.value);
});

const finder = document.querySelector('#finder');
finder?.addEventListener('submit', event => {
  event.preventDefault();
  const query = new FormData(finder);
  const filters = ['destination', 'month', 'budget'].filter(key => query.has(key) && query.get(key) !== 'all');
  let visibleTours = 0;
  for (const tour of document.querySelectorAll('[data-destination]')) {
    tour.hidden = filters.some(key => tour.dataset[key] !== query.get(key));
    if (!tour.hidden) visibleTours++;
  }
  const status = document.querySelector('#selection');
  status.textContent = visibleTours ? '' : document.documentElement.lang === 'th' ? 'ไม่มีทัวร์ตรงกับตัวกรอง' : 'No tours match these filters.';
  if (visibleTours && query.get('date')) {
    document.querySelector('#selection').textContent = document.documentElement.lang === 'th'
      ? 'ดูปลายทางที่เลือกได้ด้านล่าง ต้นแบบนี้ยังไม่มีข้อมูลรอบเดินทางจริง'
      : 'The selected destinations are below. Live departures are unavailable in this prototype.';
  }
  document.querySelector('#tours').scrollIntoView();
});

for (const link of document.querySelectorAll('.tour-link')) {
  link.addEventListener('click', () => {
    const details = document.querySelector(link.hash);
    if (details) details.open = true;
  });
}


if (location.protocol !== 'file:') import('./assets/moments/moments.js').catch(console.error);
const requestForm = document.querySelector('#private-request');
requestForm?.addEventListener('submit', event => {
  event.preventDefault();
  const { group, travelers, budget } = Object.fromEntries(new FormData(requestForm));
  const preview = document.querySelector('#inquiry-preview');
  preview.textContent = document.documentElement.lang === 'th'
    ? `ขอสอบถามทัวร์สำหรับ${group} จำนวน ${travelers} คน งบ ${budget} บาทต่อคน คัดลอกข้อความนี้ไปส่งใน LINE ได้ครับ`
    : `I'd like a trip for ${group}, ${travelers} travelers, with a budget of THB ${budget} per person. Copy this message into LINE to send it.`;
});
