import { writeFileSync, existsSync } from 'node:fs';

const photos = [
  ['10283874', 'ภูเขาไฟฟูจิจากทะเลสาบคาวากุจิโกะ', 'Mount Fuji from Lake Kawaguchi'],
  ['111793521', 'อ่าวพังงา', 'Phang Nga Bay'],
  ['111796884', 'เกาะยาวน้อย', 'Koh Yao Noi'],
  ['111796873', 'เขาหินปูนที่เกาะยาวน้อย', 'Limestone cliffs near Koh Yao Noi'],
  ['111796870', 'ลากูนเกาะห้อง', 'Koh Hong lagoon'],
  ['111796865', 'ต้นปาล์มที่เกาะยาวน้อย', 'Palms on Koh Yao Noi'],
  ['18513562', 'อุทยานแห่งชาติอ่าวพังงา', 'Ao Phang Nga National Park'],
];
const designs = [
  ['reference','แบบอ้างอิง Siamburi','Siamburi-inspired','โทนส้ม ทัวร์เด่น และตัวกรองปลายทาง เดือน และงบ',0,'#fff5e9','#241e1a','#9e330d','sans'],
  ['classic','หน้าร้านคลาสสิก','Classic storefront','ภาพกว้างและทางเข้ารายการชัดเจน',1,'#f8f5ed','#202c27','#194d3b','serif'],
  ['journal','สมุดเดินทาง','Travel journal','ตัวพิมพ์แบบนิตยสารกับภาพแนวตั้ง',5,'#f3eddd','#352c24','#784221','serif'],
  ['search','ค้นหาก่อน','Search first','ตัวเลือกปลายทางอยู่กลางจอ',3,'#f5f7f5','#152f2a','#07564b','sans'],
  ['atlas','แผนที่ปลายทาง','Destination index','เข้าทัวร์ตามสถานที่จากรายการด้านข้าง',6,'#f3f4eb','#272d21','#47592d','sans'],
  ['coast','ชายฝั่งอันดามัน','Andaman coast','ภาพเต็มแนวกว้างและข้อความเป็นแถบด้านล่าง',4,'#f1f7f7','#183039','#18536b','serif'],
  ['concierge','ปรึกษาก่อนเดินทาง','Private trip desk','แยกทางเลือกค้นหารอบกับสอบถามตั้งแต่หน้าแรก',2,'#f8f2e8','#382726','#793a32','serif'],
  ['gallery','แกลเลอรีปลายทาง','Destination gallery','ภาพคู่ขนาดต่างกันให้เห็นลักษณะปลายทาง',3,'#fbf6ed','#332921','#7a482b','serif'],
  ['departures','ทัวร์ตามวันเดินทาง','Departure finder','ปฏิทินและจำนวนคนอยู่ในหน้าหลัก',1,'#eef5ee','#242e26','#28513c','sans'],
  ['minimal','หน้าร้านมินิมอล','Minimal storefront','ข้อความอยู่บนภาพแนวนอนกรอบโปร่ง',2,'#fcfaf6','#272722','#3c4438','sans'],
  ['postcard','โปสการ์ดจากพังงา','Postcards from Phang Nga','ภาพเด่นตรงกลางกับรายการแบบแถว',6,'#f8eedc','#34281f','#77401f','serif'],
];
const path = (design, index, lang) => design[0] === 'reference' && lang === 'th' ? 'index.html' : design[0] + (lang === 'en' ? '-en' : '') + '.html';
const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
function termFilters(t) {
  return `<label>${t('เดือนเดินทาง','Travel month')}<select name="month"><option value="all">${t('ทุกเดือน','All months')}</option><option value="jan">${t('มกราคม','January')}</option><option value="feb">${t('กุมภาพันธ์','February')}</option></select></label><label>${t('งบต่อคน','Budget per traveler')}<select name="budget"><option value="all">${t('ทุกงบ','Any budget')}</option><option value="low">${t('ต่ำกว่า ฿15,000','Under ฿15,000')}</option><option value="mid">฿15,000–30,000</option></select></label>`;
}
function picture(index, lang, high = false, wide = false) {
  const [id, thai, english] = photos[index];
  const base = 'assets/img/photo-f' + id;
  if (!existsSync(base + '-500.webp')) throw new Error('Missing image ' + base);
  const variants = ['-500','-960','-1280'].filter(size => existsSync(base + size + '.webp'));
  const srcset = variants.map(size => base + size + '.webp ' + size.slice(1) + 'w').join(', ');
  return `<img src="${base}-500.webp" srcset="${srcset}" sizes="${high ? '(max-width: 650px) 94vw, (max-width: 1000px) 90vw, 1150px' : wide ? '(max-width: 650px) 94vw, 700px' : '(max-width: 650px) 90vw, 400px'}" width="${index === 5 ? 600 : 900}" height="${index === 5 ? 900 : 600}" alt="${escape(lang === 'th' ? thai : english)}" data-source="stand-in" data-subject="${escape(english)}" ${high ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
}
for (const [index, design] of designs.entries()) {
  for (const lang of ['th','en']) {
    const [slug, th, en, , hero, bg, ink, accent, type] = design;
    const t = (a,b) => lang === 'th' ? a : b;
    const title = t(th,en);
    const other = t('en','th');
    const heading = slug === 'reference' ? t('ทัวร์ต่างประเทศและในไทย','Tours in Thailand and abroad') : t('ทัวร์อ่าวพังงา','Phang Nga Bay tours');
    const sub = t('เลือกปลายทาง ดูรอบเดินทาง หรือสอบถามทีมงานเรื่องทัวร์ส่วนตัว','Choose a destination, check departures or ask our team about a private trip.');
    const options = slug === 'reference' ? [[0,'japan','feb','mid'],[1,'bay','jan','low'],[4,'hong','feb','low']] : [[1,'bay'],[2,'yao'],[4,'hong']];
    const links = options.map(([p,id]) => `<a href="#${id}">${photos[p][lang === 'th' ? 1 : 2]} <span aria-hidden="true">↗</span></a>`).join('');
    const filters = `<form id="finder"><label>${t('ปลายทาง','Destination')}<select name="destination"><option value="all">${t('ทุกปลายทาง','All destinations')}</option>${options.map(([p,id]) => `<option value="${id}">${photos[p][lang === 'th' ? 1 : 2]}</option>`).join('')}</select></label>${slug === 'reference' ? termFilters(t) : ''}${slug === 'departures' ? `<label>${t('วันเดินทาง','Travel date')}<input name="date" type="date"></label><label>${t('ผู้เดินทาง','Travelers')}<input name="people" type="number" min="1" value="2" required></label>` : ''}<button class="button">${t('ค้นหาทัวร์','Find tours')}</button></form>`;
    const action = `<a class="button" href="#tours">${t('ดูทัวร์','Find tours')}</a>`;
    const heroAction = ['reference','search','departures'].includes(slug) ? filters : slug === 'atlas' ? `<nav class="index-links" aria-label="${t('ปลายทาง','Destinations')}">${links}</nav>` : action;
    const copy = `<div class="hero-copy hero-text"><h1>${heading}</h1><p>${sub}</p>${heroAction}${slug === 'reference' ? `<a class="inquiry" href="#private">${t('สอบถามทาง LINE','Ask about LINE inquiries')} ↗</a>` : ''}</div>`;
    const heroMedia = `<figure class="hero-photo">${picture(hero,lang,true)}${slug === 'reference' ? `<a class="featured-trip" href="#japan">${t('ทัวร์ญี่ปุ่น · ภูเขาไฟฟูจิ','Japan tour · Mount Fuji')} <span aria-hidden="true">↗</span></a>` : ''}</figure>`;
    const secondary = photos.findIndex((_, i) => i > 0 && i !== hero && !options.some(([p]) => p === i));
    const cards = options.map(([p,id,month,budget]) => `<article class="tour" id="${id}" data-destination="${id}" data-month="${month ?? ''}" data-budget="${budget ?? ''}"><a class="tour-link" href="#trip-${id}"><figure>${picture(p === hero && p === 1 ? 6 : p,lang)}</figure><h3>${photos[p][lang === 'th' ? 1 : 2]} <span aria-hidden="true">↗</span></h3></a><details id="trip-${id}"><summary>${t('ดูรายละเอียดการจอง','See booking details')}</summary><p>${t('รอบ ราคา และที่ว่างจะแสดงเมื่อเชื่อมระบบจองของ Siam','Departures, prices and availability will appear once Siam booking is connected.')}</p></details></article>`).join('');
    writeFileSync(path(design,index,lang), `<!doctype html>
<html lang="${lang}" data-type="service" data-radius="soft" data-buttons="solid" data-motion="on" data-design="${slug}" style="--page:${bg};--ink:${ink};--accent:${accent};--display:${type === 'serif' ? 'Georgia,serif' : 'system-ui,sans-serif'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="page-type" content="service"><meta name="site-kind" content="other"><meta name="description" content="${sub}"><meta property="og:title" content="${heading} | Siam"><meta property="og:description" content="${sub}"><meta property="og:image" content="assets/img/photo-f${photos[hero][0]}-960.webp"><meta name="theme-color" content="${bg}"><title>Siam · ${title}</title><link rel="stylesheet" href="assets/motion/motion.css"><link rel="stylesheet" href="styles.css"><script>document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700)</script><script defer src="prototype.js"></script></head>
<body>
<a class="skip" href="#main">${t('ข้ามไปเนื้อหา','Skip to content')}</a>
<header class="site-header nav"><div class="wrap top"><a class="brand" href="#main">siam<span>.</span></a><nav class="top-links" aria-label="${t('เมนูหลัก','Main navigation')}"><a href="#tours">${t('ทัวร์','Tours')}</a><a href="#private">${t('ทัวร์ส่วนตัว','Private trips')}</a></nav><div class="tools"><a class="lang" href="${path(design,index,other)}" hreflang="${other}">${other.toUpperCase()}</a></div></div></header>
<main id="main"><section class="hero" data-enter><div class="wrap hero-grid">${copy}${heroMedia}${slug === 'gallery' ? `<figure class="hero-extra">${picture(5,lang)}</figure>` : ''}${slug === 'concierge' ? `<aside class="hero-side"><a href="#private">${t('สอบถามทัวร์ส่วนตัว','Ask about a private trip')} ↗</a></aside>` : ''}</div></section>
<section id="tours" class="section"><div class="wrap"><h2>${t('ปลายทางและทัวร์','Destinations and tours')}</h2><p id="selection" role="status"></p><div class="tours">${cards}</div></div></section>
<section id="private" class="section closing"><div class="wrap close-grid"><div><h2>${t('ทัวร์ส่วนตัว','Private trips')}</h2><p>${t('แจ้งวันเดินทาง จำนวนคน และสถานที่ที่อยากไป เพื่อให้ทีมช่วยจัดข้อเสนอ','Share your dates, party size and places you want to visit so the team can prepare a proposal.')}</p>${slug === 'reference' ? `<form id="private-request"><label>${t('ประเภทกลุ่ม','Group type')}<select name="group"><option>${t('ครอบครัว','Family')}</option><option>${t('เพื่อน','Friends')}</option><option>${t('บริษัท','Company')}</option><option>${t('โรงเรียน','School')}</option></select></label><label>${t('จำนวนคน','Travelers')}<input name="travelers" type="number" min="1" required></label><label>${t('งบต่อคน (บาท)','Budget per person (THB)')}<input name="budget" type="number" min="1" inputmode="numeric" required></label><button type="submit" class="button">${t('เตรียมข้อความสอบถาม','Prepare an inquiry')}</button><p id="inquiry-preview" role="status"></p></form><a class="inquiry" href="https://line.me/ti/p/MB_h090i9g">${t('เปิดแชต LINE','Open LINE chat')} ↗</a>` : ''}<details><summary>${t('ดูขั้นตอนสอบถาม','See inquiry steps')}</summary><p>${t('เมื่อเปิดขาย คุณจะสอบถามผ่าน LINE และรับข้อเสนอสำหรับชำระบนเว็บไซต์','When bookings open, you can ask via LINE and receive a proposal to pay on the website.')}</p></details>${slug !== 'reference' ? `<a class="button inquiry" href="https://line.me/ti/p/MB_h090i9g">${t('เปิดแชต LINE','Open LINE chat')}</a>` : ''}</div><figure data-moment="picture-develops">${picture(secondary,lang,false,true)}</figure></div></section></main>
<footer class="closing-footer"><div class="wrap foot"><a class="brand" href="#main">siam<span>.</span></a><a href="credits.html">Photographs via Wikimedia Commons</a></div></footer>
</body></html>`);
  }
}
writeFileSync('compare.html', `<!doctype html><html lang="th" data-design="compare" style="--page:#f8f5ed;--ink:#202c27;--accent:#194d3b;--display:Georgia,serif"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Siam · เลือกแบบเว็บไซต์</title><link rel="stylesheet" href="styles.css"></head><body><header class="site-header nav"><div class="wrap top"><a class="brand" href="index.html">siam<span>.</span></a><a href="https://claude.ai/artifact/84UA3FswfaM24jEZURmtG4#custom">เปิดต้นแบบ Claude ↗</a></div></header><main class="wrap compare"><h1>เลือกแบบเว็บไซต์ Siam</h1><p>เปิดต้นแบบแล้วสลับแบบหรือเปลี่ยนภาษาได้จากแถบด้านบน</p><div class="compare-grid">${designs.map((d,i)=>`<a href="${path(d,i,'th')}" class="compare-card" style="--card-tone:${d[4+1]};--card-ink:${d[6]};--card-accent:${d[7]}"><div class="thumbnail thumb-${d[0]}"><div aria-hidden="true"><b>siam.</b><i></i><i></i><em></em></div>${picture(d[4],'th')}</div><div class="compare-title"><h2>${d[1]}</h2><span aria-hidden="true">↗</span></div><p>${d[3]}</p></a>`).join('')}</div></main><footer class="closing-footer"><div class="wrap foot"><a href="credits.html">Photographs via Wikimedia Commons</a></div></footer></body></html>`);


