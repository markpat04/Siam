// Fixed home page copy that used to live inside the template engine's logic in siamburi-v5/index.html.
// Tour-driven content (hero, tour cards, theme tours, deals) comes from v5-home-data.mjs.

export const themes = [
  {
    id: 'mu',
    name: 'สายมู',
    tagline: 'ขอพรให้ปัง ไหว้ให้ครบ\nเรื่องงาน เงิน และความรัก\n',
    illo: 'theme-mu.jpg',
    keys: ['ไหว้ขอพร', 'เครื่องรางมงคล', 'ไม่เร่งรีบ'],
    pace: 'ชิล เดินน้อย',
    fit: 'สายบุญ วัยทำงาน คนอยากเริ่มต้นใหม่',
  },
  {
    id: 'history',
    name: 'ประวัติศาสตร์',
    tagline: 'ย้อนเวลา เดินบนเรื่องเล่า',
    illo: 'theme-history.jpg',
    keys: ['ไกด์เล่าเชิงลึก', 'ค่าเข้ารวมแล้ว', 'เหมาะทัศนศึกษา'],
    pace: 'ปานกลาง เดินในโบราณสถาน',
    fit: 'สายความรู้ ครอบครัวมีลูก โรงเรียน',
  },
  {
    id: 'food',
    name: 'สายกิน',
    tagline: 'ทริปนี้ไม่มีไดเอท',
    illo: 'theme-food.jpg',
    keys: ['มื้อพิเศษประจำเมือง', 'สตรีทฟู้ด', 'ตลาดเช้า'],
    pace: 'ชิล เน้นมื้อ',
    fit: 'เพื่อนกลุ่มเล็ก คู่รัก นักรีวิว',
  },
  {
    id: 'nature',
    name: 'วิวสวย ถ่ายรูป',
    tagline: 'เก็บวิวสวยลงฟีด',
    illo: 'theme-nature.jpg',
    keys: ['ไปตอนแสงสวย', 'ไกด์ช่วยถ่ายรูป', 'ซีซั่นพิเศษ'],
    pace: 'ปานกลาง–ลุย ตื่นเช้า',
    fit: 'สายคอนเทนต์ คู่รัก คนรักธรรมชาติ',
  },
  {
    id: 'shop',
    name: 'สายช้อป',
    tagline: 'กระเป๋าไม่ว่าง ใจไม่ว่าง',
    illo: 'theme-shop.jpg',
    keys: ['อิสระเยอะ', 'เอาท์เล็ต', 'โรงแรมใกล้ย่านช้อป'],
    pace: 'ชิล อิสระเยอะ',
    fit: 'เพื่อนสาว ๆ คนชอบแบรนด์',
  },
  {
    id: 'family',
    name: 'เที่ยวสบาย ครอบครัว',
    tagline: 'พาพ่อแม่เที่ยว ไม่เหนื่อย',
    illo: 'van.svg',
    keys: ['เดินน้อย', 'ไม่ย้ายโรงแรมบ่อย', 'ดูแลผู้สูงวัย'],
    pace: 'ชิลที่สุด',
    fit: 'ครอบครัว ผู้สูงอายุ เด็กเล็ก',
  },
];

export const destinationChips = [
  ['all', 'ทั้งหมด'],
  ['japan', 'ญี่ปุ่น'],
  ['korea', 'เกาหลี'],
  ['china', 'จีน'],
  ['taiwan', 'ไต้หวัน'],
  ['vietnam', 'เวียดนาม'],
  ['europe', 'ยุโรป'],
];

export const outings = [
  {
    tag: 'ยอดฮิต',
    name: 'เขาใหญ่ Team Building + สัมมนา',
    days: '2 วัน 1 คืน',
    desc: 'อากาศดี ใกล้ กทม. ห้องสัมมนาในรีสอร์ต ต่อด้วยกิจกรรมละลายพฤติกรรมช่วงบ่าย',
    acts: ['สัมมนาครึ่งวัน', 'Walk Rally', 'ปาร์ตี้ธีมค่ำ'],
    size: '30–150 คน',
    place: 'เขาใหญ่',
    photo: 'out-khaoyai.jpg',
    bg: '#FFB27A',
  },
  {
    tag: 'ทะเล',
    name: 'ระยอง–เกาะเสม็ด Beach Outing',
    days: '2 วัน 1 คืน',
    desc: 'เหมาเรือข้ามเกาะ กิจกรรมชายหาด และงานเลี้ยงริมทะเลตอนค่ำ',
    acts: ['Beach Games', 'เหมาเรือ', 'BBQ ริมทะเล'],
    size: '20–100 คน',
    place: 'เกาะเสม็ด',
    photo: 'out-samet.jpg',
    bg: '#C9A6F2',
  },
  {
    tag: 'ธรรมชาติ',
    name: 'กาญจนบุรี ล่องแพ + Walk Rally',
    days: '2 วัน 1 คืน',
    desc: 'พักแพริมแม่น้ำ แข่ง Walk Rally ตามจุดประวัติศาสตร์ ได้ทั้งสนุกและสามัคคี',
    acts: ['ล่องแพ', 'Walk Rally', 'CSR'],
    size: '20–80 คน',
    place: 'แพริมแม่น้ำแคว',
    photo: 'out-kanchanaburi.jpg',
    bg: '#FFC24B',
  },
  {
    tag: 'ใกล้ กทม.',
    name: 'พัทยา Car Rally + Gala Dinner',
    days: '2 วัน 1 คืน',
    desc: 'แข่ง Car Rally ไขปริศนาตามเส้นทาง ปิดท้ายงานเลี้ยงประกาศรางวัล',
    acts: ['Car Rally', 'สัมมนา', 'Gala Dinner'],
    size: '40–200 คน',
    place: 'พัทยา',
    photo: 'out-pattaya.jpg',
    bg: '#FF8A4C',
  },
  {
    tag: 'CSR',
    name: 'หัวหิน–ชะอำ สัมมนา + ปลูกป่าชายเลน',
    days: '3 วัน 2 คืน',
    desc: 'สัมมนาประจำปีพร้อมกิจกรรม CSR ที่ได้ภาพสวยไว้ทำรายงานความยั่งยืน',
    acts: ['สัมมนา', 'ปลูกป่าชายเลน', 'Team Activity'],
    size: '30–150 คน',
    place: 'ป่าชายเลน',
    photo: 'out-mangrove.jpg',
    bg: '#FFD3AE',
  },
  {
    tag: 'One Day',
    name: 'ดินเนอร์ล่องเรือเจ้าพระยา เหมาลำ',
    days: '1 คืน',
    desc: 'งานเลี้ยงขอบคุณพนักงานหรือลูกค้า ไม่ต้องเดินทางไกล จัดธีมและพิธีกรได้',
    acts: ['เหมาลำ', 'ดนตรีสด', 'พิธีกร'],
    size: '30–300 คน',
    place: 'เรือดินเนอร์',
    photo: 'cruise-dinner.jpg',
    bg: '#FF6B1A',
  },
];

export const cruises = [
  {
    name: 'White Orchid River Cruise',
    rounds: 'Sunset · Dinner',
    pier: 'เอเชียทีค / ICONSIAM',
    food: 'บุฟเฟต์ไทย-นานาชาติ + เบียร์ฟรีโฟลว์',
    vibe: 'คาบาเรต์โชว์ คึกคัก',
    suits: 'กลุ่มเพื่อน, Outing บริษัท',
    price: 899,
    sunset: 'Sunset เริ่ม ฿699',
    badge: 'คุ้มสุดสำหรับกรุ๊ป',
    tags: ['budget', 'company'],
  },
  {
    name: 'Meridian Cruise',
    rounds: 'Sunset · Dinner',
    pier: 'ICONSIAM',
    food: 'บุฟเฟต์นานาชาติ',
    vibe: 'การแสดงสด ผ่านวัดอรุณฯ',
    suits: 'ครอบครัวมีเด็ก (มีราคาเด็ก)',
    price: 899,
    sunset: 'Sunset เริ่ม ฿599',
    badge: '',
    tags: ['budget', 'family'],
  },
  {
    name: 'Chao Phraya Princess',
    rounds: 'Sunset · Dinner',
    pier: 'ICONSIAM / เจริญนคร 61',
    food: 'บุฟเฟต์นานาชาติ มีรอบบุฟเฟต์อินเดีย',
    vibe: 'ดนตรีสด บรรยากาศสนุก',
    suits: 'มือใหม่, ลูกค้าต่างชาติ',
    price: 950,
    sunset: 'Sunset เริ่ม ฿750',
    badge: '',
    tags: ['budget', 'family'],
  },
  {
    name: 'Grand Pearl Cruise',
    rounds: 'Dinner',
    pier: 'ริเวอร์ซิตี้',
    food: 'บุฟเฟต์จัดเต็ม',
    vibe: 'เรือลำใหญ่ รองรับกรุ๊ปใหญ่',
    suits: 'กรุ๊ปบริษัท, ครอบครัว',
    price: 1300,
    sunset: 'รอบดินเนอร์',
    badge: '',
    tags: ['company', 'family'],
  },
  {
    name: 'Wonderful Pearl Cruise',
    rounds: 'Dinner',
    pier: 'ริเวอร์ซิตี้',
    food: 'บุฟเฟต์ มีเมนูญี่ปุ่น',
    vibe: 'ดนตรีสด + รำไทย เรือใหม่',
    suits: 'คู่รัก, รับรองลูกค้าองค์กร',
    price: 1650,
    sunset: 'รอบดินเนอร์',
    badge: 'พรีเมียมยอดนิยม',
    tags: ['couple', 'company'],
  },
  {
    name: 'Manohra Cruise',
    rounds: 'Dinner',
    pier: '[ยืนยันท่าเรือ]',
    food: 'เซ็ตเมนูเสิร์ฟที่โต๊ะ',
    vibe: 'เงียบ เป็นส่วนตัว',
    suits: 'คู่รัก, ครบรอบ, VIP',
    price: 3350,
    sunset: 'รอบดินเนอร์',
    badge: '',
    tags: ['couple'],
  },
];
export const cruiseChips = [
  ['all', 'ทั้งหมด'],
  ['budget', 'ไม่เกิน ฿1,000'],
  ['company', 'กรุ๊ปบริษัท'],
  ['family', 'ครอบครัว'],
  ['couple', 'คู่รัก'],
];
export const cruisePax = 20;

export const groups = [
  ['family', 'ครอบครัว'],
  ['friends', 'เพื่อน'],
  ['company', 'บริษัท / สัมมนา'],
  ['school', 'โรงเรียน / ทัศนศึกษา'],
];

export const services = [
  { name: 'สัมมนา / CSR', desc: 'จัดงานสัมมนาพร้อมกิจกรรมเพื่อสังคม', icon: 'M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6' },
  { name: 'Walk Rally / Car Rally', desc: 'กิจกรรมทีมบิลดิ้งสำหรับองค์กร', icon: 'M5 21V4M5 4h11l-2 4 2 4H5' },
  { name: 'ล่องเรือ Dinner Cruise', desc: 'ดินเนอร์ล่องเจ้าพระยา', icon: 'M3 17l2 4h14l2-4zM6 17V9h12v8M12 9V4' },
  {
    name: 'เช่ารถตู้ / รถบัส',
    desc: 'พร้อมคนขับ ทั่วประเทศ',
    icon: 'M4 17V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11zM4 11h16M7 20v-3M17 20v-3',
  },
  { name: 'จองตั๋วเครื่องบิน', desc: 'ในประเทศและต่างประเทศ', icon: 'M2 16l20-6-3-3-6 2-6-5-2 1 4 6-4 1-2-2-2 1z' },
  { name: 'ทัศนศึกษา', desc: 'ทริปเรียนรู้สำหรับโรงเรียน/มหาวิทยาลัย', icon: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5' },
  { name: 'ออกแบบโปรแกรม', desc: 'จัดทริปตามงบที่ลูกค้ากำหนด', icon: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3' },
  {
    name: 'ทัวร์ในประเทศ',
    desc: 'กรุ๊ปส่วนตัวทุกภาค',
    icon: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  },
];

export const formatNumber = n => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// English copy for /en/, in the same order and shape as the Thai lists above. Ids, images, prices and tags are
// shared, so only the words differ between the two home pages.
const themeCopyEn = {
  mu: {
    name: 'Temples & blessings',
    tagline: 'Make a wish, pay your respects\nfor work, wealth and love\n',
    keys: ['Temple blessings', 'Lucky charms', 'Unhurried pace'],
    pace: 'Relaxed, little walking',
    fit: 'merit-makers, working professionals, anyone wanting a fresh start',
  },
  history: {
    name: 'History',
    tagline: 'Step back in time, walk through the stories',
    keys: ['In-depth guiding', 'Entrance fees included', 'Great for study trips'],
    pace: 'Moderate, walking around historic sites',
    fit: 'curious minds, families with children, schools',
  },
  food: {
    name: 'Food lovers',
    tagline: 'No diets on this trip',
    keys: ['Signature local meals', 'Street food', 'Morning markets'],
    pace: 'Relaxed, built around meals',
    fit: 'small groups of friends, couples, food reviewers',
  },
  nature: {
    name: 'Scenery & photos',
    tagline: 'Views worth posting',
    keys: ['Timed for the best light', 'Guide helps with photos', 'Special seasons'],
    pace: 'Moderate to active, early starts',
    fit: 'content creators, couples, nature lovers',
  },
  shop: {
    name: 'Shopping',
    tagline: 'Full bags, happy hearts',
    keys: ['Plenty of free time', 'Outlets', 'Hotels near shopping districts'],
    pace: 'Relaxed, lots of free time',
    fit: 'groups of friends, brand lovers',
  },
  family: {
    name: 'Easy family trips',
    tagline: 'Take your parents along, without wearing them out',
    keys: ['Little walking', 'Fewer hotel changes', 'Care for older travellers'],
    pace: 'The most relaxed',
    fit: 'families, older travellers, young children',
  },
};
const themesEn = themes.map(theme => ({ ...theme, ...themeCopyEn[theme.id] }));

const destinationChipsEn = [
  ['all', 'All'],
  ['japan', 'Japan'],
  ['korea', 'Korea'],
  ['china', 'China'],
  ['taiwan', 'Taiwan'],
  ['vietnam', 'Vietnam'],
  ['europe', 'Europe'],
];

const outingCopyEn = [
  {
    tag: 'Most popular',
    name: 'Khao Yai Team Building + Seminar',
    days: '2 days 1 night',
    desc: 'Cool air close to Bangkok, a seminar room at the resort, then team-bonding activities in the afternoon.',
    acts: ['Half-day seminar', 'Walk Rally', 'Themed evening party'],
    size: '30–150 people',
    place: 'Khao Yai',
  },
  {
    tag: 'Beach',
    name: 'Rayong–Koh Samet Beach Outing',
    days: '2 days 1 night',
    desc: 'A chartered boat to the island, beach activities and a seaside party in the evening.',
    acts: ['Beach Games', 'Chartered boat', 'Beach BBQ'],
    size: '20–100 people',
    place: 'Koh Samet',
  },
  {
    tag: 'Nature',
    name: 'Kanchanaburi Rafting + Walk Rally',
    days: '2 days 1 night',
    desc: 'Stay on a riverside raft house and race a Walk Rally between historic sites: fun and team spirit in one.',
    acts: ['River rafting', 'Walk Rally', 'CSR'],
    size: '20–80 people',
    place: 'River Kwai raft house',
  },
  {
    tag: 'Near Bangkok',
    name: 'Pattaya Car Rally + Gala Dinner',
    days: '2 days 1 night',
    desc: 'A Car Rally solving clues along the route, finished with an awards dinner.',
    acts: ['Car Rally', 'Seminar', 'Gala Dinner'],
    size: '40–200 people',
    place: 'Pattaya',
  },
  {
    tag: 'CSR',
    name: 'Hua Hin–Cha-am Seminar + Mangrove Planting',
    days: '3 days 2 nights',
    desc: 'An annual seminar with a CSR activity that gives you great photos for your sustainability report.',
    acts: ['Seminar', 'Mangrove planting', 'Team Activity'],
    size: '30–150 people',
    place: 'Mangrove forest',
  },
  {
    tag: 'One Day',
    name: 'Private Chao Phraya Dinner Cruise Charter',
    days: '1 evening',
    desc: 'A thank-you party for staff or clients without travelling far, with your own theme and MC.',
    acts: ['Private charter', 'Live music', 'MC'],
    size: '30–300 people',
    place: 'Dinner cruise',
  },
];
const outingsEn = outings.map((outing, i) => ({ ...outing, ...outingCopyEn[i] }));

const cruiseCopyEn = [
  {
    pier: 'Asiatique / ICONSIAM',
    food: 'Thai-international buffet + free-flow beer',
    vibe: 'Lively cabaret show',
    suits: 'Groups of friends, company outings',
    sunset: 'Sunset from ฿699',
    badge: 'Best value for groups',
  },
  {
    pier: 'ICONSIAM',
    food: 'International buffet',
    vibe: 'Live show, sails past Wat Arun',
    suits: 'Families with children (child prices available)',
    sunset: 'Sunset from ฿599',
    badge: '',
  },
  {
    pier: 'ICONSIAM / Charoen Nakhon 61',
    food: 'International buffet, with an Indian buffet sailing',
    vibe: 'Live music, fun atmosphere',
    suits: 'First-timers, international guests',
    sunset: 'Sunset from ฿750',
    badge: '',
  },
  {
    pier: 'River City',
    food: 'Full buffet',
    vibe: 'Large boat that fits big groups',
    suits: 'Company groups, families',
    sunset: 'Dinner sailing',
    badge: '',
  },
  {
    pier: 'River City',
    food: 'Buffet with Japanese dishes',
    vibe: 'Live music + Thai dance, new boat',
    suits: 'Couples, corporate hospitality',
    sunset: 'Dinner sailing',
    badge: 'Popular premium choice',
  },
  {
    pier: '[Pier to be confirmed]',
    food: 'Set menu served at your table',
    vibe: 'Quiet and private',
    suits: 'Couples, anniversaries, VIP',
    sunset: 'Dinner sailing',
    badge: '',
  },
];
const cruisesEn = cruises.map((cruise, i) => ({ ...cruise, ...cruiseCopyEn[i] }));

const cruiseChipsEn = [
  ['all', 'All'],
  ['budget', 'Up to ฿1,000'],
  ['company', 'Company groups'],
  ['family', 'Families'],
  ['couple', 'Couples'],
];

const groupsEn = [
  ['family', 'Family'],
  ['friends', 'Friends'],
  ['company', 'Company / seminar'],
  ['school', 'School / study trip'],
];

const serviceCopyEn = [
  ['Seminars / CSR', 'Seminars combined with community activities'],
  ['Walk Rally / Car Rally', 'Team-building activities for organisations'],
  ['Dinner Cruise', 'Dinner cruises on the Chao Phraya River'],
  ['Van / bus hire', 'With driver, anywhere in Thailand'],
  ['Flight tickets', 'Domestic and international'],
  ['Study trips', 'Learning trips for schools and universities'],
  ['Custom itineraries', 'Trips planned around your budget'],
  ['Tours within Thailand', 'Private groups to every region'],
];
const servicesEn = services.map((service, i) => ({ ...service, name: serviceCopyEn[i][0], desc: serviceCopyEn[i][1] }));

/** Every fixed home page list, by locale. The Thai entries are the exports above, unchanged. */
export const homeCopy = {
  th: { themes, destinationChips, outings, cruises, cruiseChips, groups, services },
  en: {
    themes: themesEn,
    destinationChips: destinationChipsEn,
    outings: outingsEn,
    cruises: cruisesEn,
    cruiseChips: cruiseChipsEn,
    groups: groupsEn,
    services: servicesEn,
  },
};
