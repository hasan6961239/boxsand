// صالتي — نسخة العرض: بيانات العرض. تُزرع كلها عبر واجهة الخادم الحقيقي، كما يفعل التطبيق
// ولوحة الصالة ولوحة المطوّرين، فتبقى الحالات والمبالغ والتواريخ كما يحسبها الخادم نفسه.
//
// The server reads the time from Date.now() and from nothing else. Each call is
// made "at" the moment it would have happened (a booking two months ago, its
// receipt, the hall's answer, the night of the event…), so every stored time
// and every rule that depends on "today" is the server's own. Date.now is
// steered only while seed() runs and is given back at the end, even on failure.

import { ACCOUNTS } from './engine.js';

const DAY = 86_400_000;
const MIN = 60_000;
const ZONE = 'Africa/Tripoli';
/** The password of the demo's phone accounts and staff accounts. */
const PASSWORD = 'Nakheel@2026';
const BANK_ID = 'pm-nakheel-bank';

/* ───────────── small helpers ───────────── */

/** A seeded random number generator (mulberry32): the same demo on every run. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const prevMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

/** Milliseconds the halls' clock is ahead of UTC at this instant. */
function zoneOffset(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(now / 1000) * 1000;
}

/**
 * Moves the clock the server reads. `set(t)` puts "now" at t, never later than
 * the real now; time then runs on from there, so calls keep their order.
 */
function timeMachine() {
  const original = Date.now;
  const realNow = () => original.call(Date);
  let offset = 0;
  return {
    realNow,
    start() {
      Date.now = () => realNow() + offset;
    },
    stop() {
      Date.now = original;
      offset = 0;
    },
    set(t) {
      offset = Math.min(t, realNow() - 20_000) - realNow();
    },
    present() {
      offset = 0;
    },
  };
}

/* ───────────── the halls ───────────── */

const NAKHEEL = {
  name: 'قاعة النخيل',
  city: 'misrata',
  area: 'الزروق',
  address: 'الزروق، شارع الشط قرب دوران الزروق',
  audience: 'both',
  capacity: 450,
  settings: {
    about:
      'قاعة النخيل من أعرق قاعات المناسبات في مصراتة: قاعة رئيسية تتسع لـ450 ضيفاً بتصميم عصري وإضاءة ذكية، وقسم منفصل للنساء بمدخل خاص، ' +
      'وكوشة ملكية تُجهَّز على ذوقكم، ومطبخ مجهّز وفريق ضيافة متكامل يرافقكم من استقبال أول ضيف حتى آخر الليل.',
    notes: 'الدخول من البوابة الرئيسية على شارع الشط. موقف خاص يتسع لـ120 سيارة. يُسمح بإحضار الحلويات من الخارج بالتنسيق مع الإدارة.',
    cancellation: 'العربون يُسترجع كاملاً عند الإلغاء قبل 30 يوماً من الموعد، ونصفه قبل 14 يوماً، ولا يُسترجع بعد ذلك. يمكن تغيير الموعد مرة واحدة دون رسوم حسب التوفر.',
    accent: 'emerald',
    amenities: [
      'generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'lighting', 'screens', 'cctv', 'wifi',
      'restrooms', 'stage', 'catering', 'tables', 'photo', 'waiters', 'private_entrance', 'women_staff', 'security',
    ],
    extraAmenities: ['ممر زفة مضاء', 'قسم نسائي بمدخل خاص', 'غرفة تجهيز للعريس'],
    phone: '0913456720',
    whatsapp: '0913456720',
    deposit: 1000,
    holdHours: 48,
    workFrom: 540,
    workTo: 1380,
    specialDays: [4, 5],
    periods: [
      { name: 'صباحية', from: 600, to: 900, price: 3500, specialPrice: 4000 },
      { name: 'مسائية', from: 1080, to: 1410, price: 6000, specialPrice: 7000 },
    ],
    payments: [
      { id: BANK_ID, kind: 'bank', provider: 'مصرف الجمهورية — فرع الزروق', holder: 'قاعة النخيل للمناسبات', number: '0012-004587-001' },
      { id: 'pm-nakheel-wallet', kind: 'wallet', provider: 'سداد', holder: 'قاعة النخيل', number: '0913456720' },
    ],
    published: true,
  },
};

/** Occasions priced separately: [name, morning price, morning special, evening price, evening special] (0: the period's own price). */
const EVENT_TYPES = [
  ['عرس', 4000, 4500, 6500, 7500],
  ['خطوبة', 0, 0, 5500, 6500],
  ['حنّة', 0, 0, 5000, 6000],
  ['تخرّج', 3000, 3500, 5000, 5500],
  ['عقيقة', 3000, 3500, 0, 0],
  ['مناسبة عائلية', 0, 0, 0, 0],
];

const CONTRACT = [
  '1. يُثبَّت الحجز بعد دفع العربون، ويُخصم العربون من قيمة الفاتورة.',
  '2. يُسدَّد باقي المبلغ كاملاً قبل بداية المناسبة أو في ليلتها.',
  '3. العربون يُسترجع كاملاً عند الإلغاء قبل 30 يوماً من الموعد، ونصفه قبل 14 يوماً، ولا يُسترجع بعد ذلك.',
  '4. الزبون مسؤول عن أي تلف في أثاث القاعة أو معداتها أثناء المناسبة.',
  '5. تنتهي المناسبة المسائية الساعة 11:30 ليلاً، وكل ساعة إضافية تُحسب بـ500 د.ل.',
  '6. يُمنع إطلاق الألعاب النارية داخل القاعة وفي ساحتها.',
].join('\n');

/** The other halls, for the developers' dashboard. `renew`: [day, months, amount, note] in order. */
const OTHER_HALLS = [
  {
    key: 'yasmin', name: 'قصر الياسمين', city: 'tripoli', area: 'جنزور', address: 'جنزور، الطريق الساحلي قرب دوران جنزور', audience: 'both', capacity: 900, created: -182,
    owner: { email: 'owner@yasmin.ly', name: 'عبد الحكيم الترهوني' }, seen: -1,
    settings: {
      about: 'قاعتان منفصلتان للرجال والنساء بمدخلين مستقلين، ديكور كلاسيكي وثريات كريستال، وموقف يتسع لأكثر من 200 سيارة مع حراسة.',
      notes: 'تتوفر خدمة صف السيارات ليلة العرس.',
      cancellation: 'العربون لا يُسترجع عند الإلغاء قبل أقل من 21 يوماً من الموعد.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'security', 'access', 'valet', 'elevator'],
      periods: [
        { name: 'نهارية', from: 720, to: 1020, price: 6000, specialPrice: 7000 },
        { name: 'سهرة', from: 1080, to: 60, price: 9500, specialPrice: 11500 },
      ],
      specialDays: [4, 5, 6], deposit: 2000, holdHours: 72, phone: '0921234560', whatsapp: '0921234560', accent: 'gold', capacity: 900,
      payments: [{ kind: 'bank', provider: 'مصرف التجارة والتنمية — فرع جنزور', holder: 'شركة قصر الياسمين للمناسبات', number: '0045-221870-002' }],
      published: true, featured: true,
    },
    renew: [
      [-175, 1, 450, 'اشتراك شهري — نقداً'], [-147, 1, 450, 'اشتراك شهري'], [-118, 1, 450, 'اشتراك شهري'],
      [-88, 1, 450, 'اشتراك شهري'], [-57, 1, 450, 'اشتراك شهري — تحويل'], [-27, 1, 450, 'اشتراك شهري — تحويل'],
    ],
  },
  {
    key: 'zuhur', name: 'صالة الزهور', city: 'misrata', area: 'زاوية المحجوب', address: 'زاوية المحجوب، قرب الطريق الساحلي', audience: 'women', capacity: 450, created: -214,
    owner: { email: 'owner@zuhur.ly', name: 'نوال المحجوب' }, seen: -2,
    settings: {
      about: 'صالة نسائية واسعة بسقف خشبي مرتفع وإضاءة دافئة، كوشة جاهزة وغرفة خاصة للعروس، ومطبخ مجهّز للضيافة ومولّد يعمل تلقائياً.',
      notes: 'الدخول من البوابة الشرقية. يُسمح بإحضار الضيافة من الخارج.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'women_staff'],
      periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 5500, specialPrice: 6500 }],
      deposit: 1000, holdHours: 48, phone: '0913887401', whatsapp: '0913887401', accent: 'wine',
      payments: [
        { kind: 'bank', provider: 'مصرف الجمهورية — فرع مصراتة', holder: 'صالة الزهور للمناسبات', number: '0012-123456-001' },
        { kind: 'wallet', provider: 'سداد', holder: 'صالة الزهور', number: '0913887401' },
      ],
      published: true,
    },
    renew: [[-205, 12, 3000, 'اشتراك سنوي — تحويل مصرفي']],
  },
  {
    key: 'waha', name: 'صالة الواحة', city: 'zliten', area: 'وسط المدينة', address: 'زليتن، الطريق الرئيسي بجانب المسجد الكبير', audience: 'men', capacity: 700, created: -18,
    owner: { email: 'owner@waha.ly', name: 'مفتاح الزليتني' }, seen: -1,
    settings: {
      about: 'صالة رجالية كبيرة مناسبة للولائم واستقبال الضيوف، بمطبخ خارجي واسع. الحجز بالساعة حسب حاجتكم.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'sound', 'prayer', 'security'],
      bookingMode: 'hourly', hourly: { openFrom: 600, openTo: 0, price: 600, specialPrice: 800, minHours: 3 },
      deposit: 700, holdHours: 24, phone: '0925660032', accent: 'teal',
      payments: [{ kind: 'bank', provider: 'مصرف شمال أفريقيا — زليتن', holder: 'صالة الواحة', number: '0067-778899-005' }],
      published: true,
    },
    trialDays: 12,
  },
  {
    key: 'andalus', name: 'قاعة الأندلس', city: 'benghazi', area: 'الفويهات', address: 'الفويهات، شارع دبي', audience: 'both', capacity: 600, created: -166,
    owner: { email: 'owner@andalus.ly', name: 'فتحي العبيدي' }, seen: -9,
    settings: {
      about: 'قاعة أنيقة في قلب بنغازي بطابع أندلسي، أقواس وزخارف ونافورة في المدخل، وقسم خاص للنساء.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'lighting', 'photo'],
      periods: [{ name: 'مسائية', from: 1140, to: 60, price: 7000, specialPrice: 8500 }],
      deposit: 1500, holdHours: 48, phone: '0947120455', whatsapp: '0947120455', accent: 'navy',
      payments: [{ kind: 'bank', provider: 'مصرف الوحدة — فرع الفويهات', holder: 'قاعة الأندلس', number: '0031-554210-007' }],
      published: true,
    },
    renew: [[-160, 3, 1350, 'ثلاثة أشهر — نقداً'], [-71, 2, 900, 'شهران — تحويل']],
  },
];

/** [name, phone, Google e-mail (null: a phone account with a password), signed up (day), last seen (day)]. */
const CUSTOMERS = [
  ['مريم الشريف', '0925550111', null, -96, -2],
  ['يوسف الكيلاني', '0915550166', null, -88, -1],
  ['سالم الزروق', '0925550187', 'salem.zarrouk@example.com', -71, -4],
  ['هدى المنتصر', '0945550123', null, -54, -3],
  ['عبد الله الشامي', '0915550134', null, -41, -1],
  ['فاطمة السويحلي', '0925550142', null, -33, 0],
  ['عائشة الفيتوري', '0915550178', 'aisha.fitouri@example.com', -29, -2],
  ['أحمد بن عمران', '0945550190', null, -24, 0],
  ['سارة القماطي', '0925550109', null, -19, 0],
  ['محمد الدرسي', '0915550155', 'm.aldersi@example.com', -15, -1],
  ['نورية التاجوري', '0925550163', null, -13, -1],
  ['إبراهيم بادي', '0945550147', null, -8, 0],
  ['ريم العريبي', '0915550120', null, -6, 0],
  ['علي الحصادي', '0925550198', 'ali.alhasadi@example.com', -3, -1],
  ['أسماء الدبيب', '0945550104', null, -2, 0],
  ['عمر المحجوب', '0915550182', null, -2, -1],
];

const STAFF = [
  { key: 'manager', name: 'مصطفى العربي', phone: '0913201145', job: 'manager', pay: 'monthly', salary: 2500, username: 'mustafa.nakheel', perms: ['bookings', 'decide', 'manual', 'food', 'staff'], notes: 'مشرف الصالة ليلة المناسبات' },
  { key: 'reception', name: 'أسماء الصغير', phone: '0925301122', job: 'reception', pay: 'monthly', salary: 1400, username: 'asmaa.desk', perms: ['bookings', 'manual'] },
  { key: 'accountant', name: 'سعاد الورفلي', phone: '0945117730', job: 'accountant', pay: 'monthly', salary: 1800, username: 'suad.accounts', perms: ['bookings', 'accounts'] },
  { key: 'w1', name: 'عبد السلام الغرياني', phone: '0915640021', job: 'waiter', pay: 'event', wage: 100 },
  { key: 'w2', name: 'حنان الككلي', phone: '0925640022', job: 'waiter', pay: 'event', wage: 120, notes: 'مضيفة — قسم النساء' },
  { key: 'w3', name: 'زينب الفلاح', phone: '0945640023', job: 'waiter', pay: 'event', wage: 120, notes: 'مضيفة' },
  { key: 'kitchen', name: 'منصور الشريف', phone: '0915640024', job: 'kitchen', pay: 'daily', wage: 150, notes: 'طبّاخ الكبسة والضيافة' },
  { key: 'cleaner', name: 'حسن الدوكالي', phone: '0925640025', job: 'cleaning', pay: 'daily', wage: 80 },
  { key: 'guard', name: 'جمعة الطاهر', phone: '0915640026', job: 'security', pay: 'daily', wage: 100, notes: 'حارس البوابة والموقف' },
];
const CREWS = {
  wedding: ['w1', 'w2', 'w3', 'kitchen', 'cleaner', 'guard'],
  evening: ['w1', 'w2', 'cleaner', 'guard'],
  women: ['w2', 'w3', 'cleaner', 'guard'],
  morning: ['w2', 'w3', 'cleaner'],
};

/** key: [name, category, unit, price, cost, from the caterer, shown on the hall's page]. */
const MENU = {
  dinner: ['عشاء لحم ضأن مع الأرز', 'main', 'person', 30, 22, true, true],
  kabsa: ['كبسة دجاج', 'main', 'tray', 120, 85, false, true],
  starters: ['مقبلات وسلطات', 'starter', 'person', 6, 3, true, true],
  sweets: ['حلويات ليبية مشكّلة', 'sweets', 'tray', 150, 100, false, true],
  cake: ['كيكة العرس (طابقان)', 'sweets', 'piece', 450, 300, false, false],
  coffee: ['قهوة عربية وشاي', 'hospitality', 'person', 3, 1, false, true],
  juice: ['عصائر طبيعية', 'drinks', 'person', 4, 2, false, true],
  water: ['مياه معدنية للمناسبة', 'drinks', 'event', 300, 200, false, false],
  bukhoor: ['بخور وعطور', 'hospitality', 'event', 150, 80, false, false],
};
/** When each dish is ready and goes out: [arrive, serve] for an evening event; mornings are shifted. */
const SERVE = { coffee: [1080, 1110], juice: [1110, 1140], bukhoor: [1080, 1100], starters: [1230, 1275], dinner: [1230, 1290], kabsa: [1230, 1290], sweets: [1320, 1350], cake: [1335, 1365], water: [1050, 1080] };

/** key: [name, unit, keep at least, counted at the start, purchases [day, qty, paid, supplier]]. */
const STORE = {
  rice: ['رز', 'كيلو', 20, 40, [[-30, 50, 475, 'مخازن الخير للمواد الغذائية']]],
  sugar: ['سكر', 'كيلو', 15, 30, [[-18, 50, 190, 'مخازن الخير للمواد الغذائية']]],
  coffee: ['قهوة', 'كيلو', 4, 6, [[-28, 10, 680, 'محمصة الأصيل'], [-9, 6, 410, 'محمصة الأصيل']]],
  tea: ['شاي', 'علبة', 10, 15, [[-18, 24, 240, 'مخازن الخير للمواد الغذائية']]],
  water: ['مياه معدنية', 'كرتونة', 40, 60, [[-30, 120, 600, 'مصنع مياه النبع'], [-10, 100, 500, 'مصنع مياه النبع']]],
  tissues: ['مناديل', 'كرتونة', 5, 8, [[-20, 10, 150, 'مستلزمات النور']]],
  cups: ['أكواب ورقية', 'كرتونة', 6, 6, [[-27, 10, 260, 'مستلزمات النور']]],
  coal: ['فحم للمباخر', 'كيس', 8, 12, [[-12, 20, 300, 'سوق الفحم']]],
  oil: ['زيت طهي', 'لتر', 15, 30, []],
  plates: ['أطباق بلاستيك', 'كرتونة', 4, 5, [[-4, 6, 210, 'مستلزمات النور']]],
};

/** [day, group, type ('*' = the hall's own type), amount, paid to, note, booking key]. */
const EXPENSES = [
  [-43, 'products', 'catering', 8800, 'مطابخ الوليمة للمناسبات', 'عشاء عرس الفيتوري', 'p1'],
  [-34, 'other', 'rent', 4000, 'مالك المبنى', 'إيجار شهر'],
  [-33, 'other', 'electricity', 1150, 'الشركة العامة للكهرباء', 'فاتورة الشهر الماضي'],
  [-31, 'equipment', 'sound', 850, 'محل الأمل للصوتيات', 'صيانة سماعتين ومكسر صوت'],
  [-29, 'products', 'cleaning', 320, 'مخازن النظافة', 'مواد تنظيف وتعقيم'],
  [-27, 'other', 'fuel', 600, 'محطة وقود الزروق', 'وقود المولّد'],
  [-25, 'products', 'catering', 8360, 'مطابخ الوليمة للمناسبات', 'عشاء عرس الزروق', 'p6'],
  [-24, 'products', 'flowers', 650, 'مشتل الياسمين', 'ورد طبيعي للكوشة'],
  [-23, 'staff', 'casual', 450, 'عمال باليومية', 'ثلاثة عمال إضافيين لترتيب القاعة'],
  [-21, 'equipment', 'furniture', 2400, 'معرض الأثاث الحديث', '40 كرسياً جديداً'],
  [-19, 'other', 'marketing', 500, 'إعلانات فيسبوك وإنستغرام', 'إعلان ممول لموسم الأعراس'],
  [-16, 'equipment', 'generator', 14500, 'شركة الطاقة للمولدات', 'مولّد احتياطي جديد'],
  [-17, 'products', 'disposables', 410, 'مستلزمات النور', 'أطباق وأكواب للاستعمال مرة'],
  [-14, 'products', 'catering', 9900, 'مطابخ الوليمة للمناسبات', 'عشاء عرس المنتصر', 'p8'],
  [-13, 'other', 'water', 180, 'جهاز المياه والصرف الصحي', 'فاتورة المياه'],
  [-11, 'staff', 'staff-meals', 240, 'مطعم الشاطئ', 'وجبات العمال ليلة العرس'],
  [-9, 'other', 'maintenance', 1500, 'شركة التبريد المتحدة', 'صيانة التكييف المركزي'],
  [-7, 'products', 'hospitality', 900, 'حلويات السلطان', 'حلويات وبسكويت للضيافة'],
  [-6, 'products', '*', 180, 'عطارة الحاج علي', 'بخور وعود للمناسبات'],
  [-5, 'other', 'internet', 120, 'شركة الاتصالات', 'باقة الإنترنت الشهرية'],
  [-4, 'other', 'fuel', 650, 'محطة وقود الزروق', 'وقود المولّد'],
  [-3, 'equipment', 'decor', 1200, 'ورشة الكوشات الحديثة', 'تجديد خلفية الكوشة'],
  [-2, 'other', 'fees', 300, 'بلدية مصراتة', 'تجديد رخصة النشاط'],
  [-1, 'products', 'catering', 3000, 'مطابخ الوليمة للمناسبات', 'دفعة مقدمة لعشاء عرس اليوم', 'today'],
];

const BANKS = ['مصرف الوحدة', 'المصرف التجاري الوطني', 'مصرف التجارة والتنمية', 'مصرف شمال أفريقيا', 'مصرف الصحاري'];
const HALL_BANK = 'مصرف الجمهورية';

/**
 * The bookings of قاعة النخيل. `near`: the day wanted (the nearest free day of
 * a fitting weekday is taken); `who`: a customer (app) or [name, phone] (typed
 * in by the hall); `created`: the day it was booked. See book() for the rest.
 */
const BOOKINGS = [
  // Today and tomorrow first: they are fixed.
  {
    key: 'today', near: 0, span: 0, P: 'E', src: 'manual', type: 'عرس', guests: 420, who: ['فرج القماطي', '0925551211'], created: -32,
    notes: 'العروس من عائلة الككلي. الزفة بعد صلاة العشاء.',
    card: { amount: 2500, method: 'transfer', day: -32, from: 'المصرف التجاري الوطني' },
    contacts: [['سالم القماطي', '0915551212'], ['عمر القماطي', '0945551213']],
    req: [['كوشة ملكية مع خلفية ورد', 1, 'كوشة', 1500], ['إضاءة ليزر وشاشة عرض', 1, 'ليلة', 600], ['تصوير فيديو وفوتوغراف', 1, 'ليلة', 1200], ['كراسي إضافية', 50, 'كرسي', 5], ['ورد طبيعي للطاولات', 42, 'طاولة', 15]],
    goods: { by: ['سالم القماطي', 'أخ العريس', '0915551212'], lines: [['صناديق ضيافة العروس', 3, 'صندوق'], ['مزهريات كريستال', 8, 'قطعة'], ['سماعة إضافية للفرقة', 2, 'قطعة']] },
    order: 'تجهيز الكوشة الملكية قبل العصر، ترتيب 42 طاولة دائرية بمفارش ذهبية، تشغيل التكييف قبل المغرب بساعة، واستلام أغراض أهل العروس وتسجيلها.',
    food: [['dinner'], ['starters'], ['juice'], ['coffee'], ['sweets', 30], ['cake', 1]],
    crew: 'wedding', charges: [[-1, 'تزيين مدخل القاعة بالورد', 400]],
    pays: [[-10, 8000, 'transfer', 'الدفعة الثانية', 'مصرف الوحدة'], [0, 6000, 'cash', 'دفعة يوم العرس']],
    invoice: true,
  },
  {
    key: 'tomorrow', near: 1, span: 0, P: 'E', src: 'app', type: 'عرس', guests: 380, who: 5, created: -30,
    contacts: [['خالد السويحلي', '0915551220'], ['نادية السويحلي', '0925551221']],
    // The food comes from the family; the hall's kitchen heats, plates and serves it.
    brings: [
      [1110, 1260, [['عشاء: كسكسي ورز باللحم', 14, 'صينية', 'يحتاج تسخين قبل التقديم'], ['سلطات ومقبلات', 40, 'صحن', '']]],
      [1110, 1200, [['عصير طبيعي', 8, 'كرتونة', ''], ['مياه', 12, 'كرتونة', ''], ['حلويات ليبية', 450, 'قطعة', 'تُرتَّب على صواني الصالة']]],
      [1200, 1350, [['كيكة العرس', null, '', 'تُقدَّم بعد الزفة مباشرة']]],
    ],
    // ...and the coffee and juice from the hall, on the bill.
    food: [['coffee'], ['juice']],
    crew: 'wedding', pays: [[-8, 3000, 'transfer', 'دفعة ثانية', 'مصرف الصحاري']],
  },

  // Past events, last month and this month.
  {
    key: 'p1', near: -44, P: 'E', src: 'manual', type: 'عرس', guests: 400, who: ['ناصر الفيتوري', '0925551201'], created: -80,
    card: { amount: 2000, method: 'transfer', day: -80, from: 'مصرف الوحدة' }, contacts: [['عادل الفيتوري', '0915551202'], ['خالد الفيتوري', '0945551203']],
    food: [['dinner'], ['juice'], ['coffee'], ['sweets', 25]], crew: 'wedding', actual: 385,
    pays: [[-50, 5000, 'cash', 'الدفعة الثانية']], rest: { day: 0, method: 'cheque', note: 'تسوية الحساب ليلة العرس — صك' },
  },
  {
    key: 'p2', near: -40, P: 'M', src: 'app', type: 'تخرّج', guests: 150, who: 0, created: -75,
    food: [['coffee'], ['juice'], ['sweets', 8]], crew: 'morning', rest: { day: 0, method: 'cash' }, rate: 5,
  },
  {
    key: 'p3', near: -37, P: 'E', src: 'app', type: 'خطوبة', guests: 250, who: 1, created: -62,
    food: [['coffee'], ['juice'], ['sweets', 12], ['cake', 1]], crew: 'evening',
    pays: [[-45, 2000, 'transfer', 'دفعة من الحساب', 'مصرف التجارة والتنمية']], rest: { day: 0, method: 'cash' }, rate: 4,
  },
  {
    key: 'p4', near: -33, P: 'E', src: 'manual', type: 'عرس', guests: 420, who: ['محمود السويسي', '0925551204'], created: -70,
    card: { amount: 1500, method: 'cash', day: -70 }, contacts: [['منيرة السويسي', '0915551205']],
    req: [['كوشة ملكية', 1, 'كوشة', 1500], ['إضاءة ليزر', 1, 'ليلة', 600], ['تصوير فيديو وفوتوغراف', 1, 'ليلة', 1200], ['كراسي إضافية', 40, 'كرسي', 5]],
    goods: { by: ['منيرة السويسي', 'أم العريس', '0915551205'], lines: [['صواني تقديم فضية', 10, 'صينية'], ['مزهريات', 6, 'قطعة'], ['سجادة الزفة', 1, 'قطعة']], back: ['منيرة السويسي', 'حسن الدوكالي'] },
    order: 'تجهيز الكوشة الملكية وترتيب الطاولات، وتسليم أغراض أهل العريس للمخزن بعد العرس.',
    food: [['kabsa', 80], ['starters'], ['juice'], ['coffee'], ['sweets', 25]], crew: 'wedding', actual: 410,
    charges: [[-33, 'خصم خاص للعائلة', -500]], pays: [[-48, 4000, 'transfer', 'الدفعة الثانية', 'مصرف الوحدة']], rest: { day: 1, method: 'transfer', from: 'مصرف الوحدة' },
    store: [['water', 12], ['coffee', 1.5], ['cups', 2], ['tissues', 2], ['rice', 20], ['oil', 6]],
  },
  {
    key: 'p6', near: -26, P: 'E', src: 'app', type: 'عرس', guests: 380, who: 2, created: -60,
    contacts: [['مختار الزروق', '0915551206']],
    food: [['dinner'], ['juice'], ['coffee'], ['sweets', 20], ['water', 1]], crew: 'wedding', actual: 372,
    charges: [[-26, 'ساعة إضافية بعد منتصف الليل', 500]],
    pays: [[-35, 6000, 'transfer', 'دفعة من الحساب', 'مصرف الصحاري']], rest: { day: 1, method: 'cash', leave: 1000 },
    store: [['water', 10], ['coffee', 1], ['sugar', 3], ['tea', 2], ['tissues', 2]],
  },
  {
    key: 'p7', near: -22, P: 'E', src: 'manual', type: 'حنّة', guests: 200, who: ['رحاب الكيلاني', '0945551206'], created: -40,
    card: { amount: 1000, method: 'cash', day: -40 },
    food: [['sweets', 15], ['juice'], ['coffee'], ['bukhoor', 1]], crew: 'women', rest: { day: 0, method: 'cash', leave: 800 },
    store: [['water', 6], ['coal', 3], ['sugar', 2]],
  },
  {
    key: 'p8', near: -15, P: 'E', src: 'manual', type: 'عرس', guests: 450, who: ['طارق المنتصر', '0925551207'], created: -58,
    contacts: [['أنور المنتصر', '0915551208'], ['سالمة المنتصر', '0945551209']], req: [['تصوير فيديو وفوتوغراف', 1, 'ليلة', 1000]],
    food: [['dinner'], ['starters'], ['juice'], ['coffee'], ['sweets', 25], ['water', 1]], crew: 'wedding', actual: 452,
    pays: [[-30, 7000, 'transfer', 'الدفعة الثانية', 'المصرف التجاري الوطني']], rest: { day: 0, method: 'cheque', note: 'باقي الحساب — صك' },
    store: [['water', 15], ['coffee', 2], ['cups', 3], ['tissues', 3], ['tea', 3]],
  },
  {
    key: 'p9', near: -12, P: 'E', src: 'app', type: 'خطوبة', guests: 300, who: 3, created: -45,
    food: [['coffee'], ['juice'], ['sweets', 15], ['cake', 1]], crew: 'evening', rest: { day: 0, method: 'transfer', from: 'مصرف الوحدة' }, rate: 5,
    store: [['water', 8], ['coffee', 1], ['tissues', 2]],
  },
  {
    key: 'p10', near: -8, P: 'M', src: 'manual', type: 'مناسبة عائلية', guests: 100, who: ['منصور بن عمران', '0915551210'], created: -20, price: 3000,
    card: { amount: 3000, method: 'cash', day: -20 }, food: [['coffee'], ['juice']], crew: 'morning', rest: { day: 0, method: 'cash' },
    store: [['water', 3], ['sugar', 1]],
  },
  {
    key: 'p11', near: -5, P: 'E', src: 'manual', type: 'عرس', guests: 430, who: ['أيمن الدرسي', '0925551211'], created: -50,
    card: { amount: 2000, method: 'transfer', day: -50, from: 'مصرف التجارة والتنمية' }, contacts: [['فوزي الدرسي', '0915551212']],
    req: [['كوشة ملكية', 1, 'كوشة', 1500], ['شاشة عرض كبيرة', 1, 'ليلة', 400], ['فرقة زفة تقليدية', 1, 'ليلة', 1200]],
    food: [['kabsa', 85], ['juice'], ['coffee'], ['sweets', 20]], crew: 'wedding', actual: 441,
    damage: [['كسر طاولة زجاج وأربعة كراسي ذهبية', 420, 250, 'اتفقنا مع أهل العريس على نصيبهم'], ['ثريا صغيرة في المدخل', 180, 0, '']],
    pays: [[-20, 6000, 'transfer', 'الدفعة الثانية', 'مصرف التجارة والتنمية']], rest: { day: 0, method: 'transfer', from: 'مصرف التجارة والتنمية', leave: 2000 }, invoice: true,
    store: [['water', 12], ['coffee', 1.5], ['sugar', 2], ['cups', 2], ['tissues', 3], ['rice', 22], ['oil', 7]],
  },
  {
    key: 'p12', near: -2, span: 0, P: 'E', src: 'app', type: 'عرس', guests: 400, who: 4, created: -38,
    contacts: [['عبد الرحيم الشامي', '0915551213']],
    food: [['coffee'], ['juice'], ['sweets', 20]], crew: 'wedding', actual: 395, pays: [[-6, 3000, 'cash', 'دفعة نقدية']],
    store: [['water', 10], ['coffee', 1.5], ['tissues', 3]],
  },
  {
    key: 'p13', near: -1, span: 0, P: 'M', src: 'manual', type: 'تخرّج', guests: 180, who: ['جمال التومي', '0945551214'], created: -25,
    notes: 'حفل تخرّج دفعة كلية الهندسة.', food: [['coffee'], ['juice']], crew: 'morning', rest: { day: 0, method: 'cash' },
    store: [['water', 4], ['tissues', 1]],
  },

  // Coming events.
  { key: 'u3', near: 3, span: 1, P: 'M', prefer: [0, 1, 2, 3], src: 'manual', type: 'تخرّج', guests: 160, who: ['نجاة الزوي', '0915551215'], created: -6, notes: 'حفل تخرّج روضة الأزهار.' },
  { key: 'u4', near: 3, span: 1, P: 'E', src: 'app', type: 'خطوبة', guests: 260, who: 6, created: -21, brings: [[1140, 1230, [['حلويات وبسكويت', 300, 'قطعة', ''], ['عصير', 5, 'كرتونة', ''], ['قهوة عربية', 3, 'ترمس', '']]]] },
  {
    key: 'u5', near: 5, P: 'E', src: 'manual', type: 'عرس', guests: 450, who: ['حمزة الشامي', '0925551216'], created: -40,
    card: { amount: 3000, method: 'transfer', day: -40, from: 'مصرف الوحدة' }, contacts: [['بشير الشامي', '0915551217']],
    req: [['كوشة ملكية', 1, 'كوشة', 1500], ['تصوير فيديو وفوتوغراف', 1, 'ليلة', 1200]], food: [['dinner'], ['juice'], ['coffee']],
  },
  { key: 'u11', near: 15, P: 'E', src: 'app', type: 'عرس', guests: 350, who: 10, created: -12, flow: 'rejected', note: 'نعتذر، الموعد محجوز مسبقاً بحجز هاتفي لم يُسجَّل في التطبيق. سنرجّع لك العربون كاملاً.' },
  { key: 'u12', near: 17, P: 'M', src: 'app', type: 'عقيقة', guests: 120, who: 9, created: -9, flow: 'cancelled' },
  {
    key: 'u13', near: 19, P: 'E', prefer: [4, 5], src: 'manual', days: ['حنّة', 'عرس'], type: 'عرس', guests: 380, who: ['صالح المحجوب', '0915551218'], created: -26,
    notes: 'ليلة الحنّة ثم العرس في الليلة التالية.', card: { amount: 3000, method: 'transfer', day: -26, from: 'مصرف شمال أفريقيا' }, contacts: [['عمر المحجوب', '0925551219']],
  },
  { key: 'expired', near: 22, P: 'M', src: 'app', type: 'مناسبة عائلية', guests: 90, who: 1, created: -6, flow: 'expired' },
  { key: 'u14', near: 24, P: 'E', src: 'manual', type: 'عرس', guests: 430, who: ['أنور التاجوري', '0925551222'], created: -15, price: 6800, notes: 'سعر متفق عليه مع الإدارة.', card: { amount: 2000, method: 'cash', day: -15 } },
  { key: 'u15', near: 30, P: 'M', src: 'app', type: 'عقيقة', guests: 130, who: 13, created: -2 },
  { key: 'u17', near: 47, P: 'E', src: 'app', type: 'عرس', guests: 420, who: 15, created: -2 },

  // Requests that just came in (minutes ago): waiting for the hall's answer, and one not paid yet.
  { key: 'u9', near: 8, P: 'E', src: 'app', type: 'عرس', guests: 350, who: 11, fresh: { created: 300 }, flow: 'pending' },
  { key: 'u6', near: 6, P: 'M', prefer: [0, 1, 2, 3, 6], src: 'app', type: 'تخرّج', guests: 150, who: 8, fresh: { created: 180, receipt: 12 }, flow: 'review' },
  { key: 'u7', near: 10, P: 'E', src: 'app', type: 'عرس', guests: 400, who: 7, fresh: { created: 1440, receipt: 24 }, flow: 'review' },
  { key: 'u8', near: 13, P: 'E', src: 'app', type: 'خطوبة', guests: 280, who: 12, fresh: { created: 55, receipt: 5 }, flow: 'review' },
];

/** App bookings at the other halls. `period`: index in the hall's periods; `hours`: hourly halls. */
const OTHER_BOOKINGS = [
  { hall: 'yasmin', day: -20, period: 1, who: 6, created: -27, type: 'عرس', guests: 650, rate: 5 },
  { hall: 'yasmin', day: 12, period: 0, who: 9, created: -14, type: 'خطوبة', guests: 300 },
  { hall: 'zuhur', day: 10, period: 0, who: 8, created: -18, type: 'حنّة', guests: 250 },
  { hall: 'waha', day: -9, hours: [1080, 1380], who: 4, created: -16, type: 'وليمة', guests: 350, rate: 4 },
  { hall: 'waha', day: 6, hours: [780, 1020], who: 10, created: -1, type: 'عزومة', guests: 200 },
  { hall: 'andalus', day: 15, period: 0, who: 3, created: -30, type: 'عرس', guests: 500 },
  { hall: 'andalus', day: -18, period: 0, who: 2, created: -50, type: 'عرس', guests: 480, rate: 5 },
  { hall: 'zuhur', day: 20, period: 0, who: 14, fresh: { created: 130 }, type: 'عرس', guests: 400, flow: 'pending' },
  { hall: 'yasmin', day: 25, period: 1, who: 15, fresh: { created: 200, receipt: 45 }, type: 'عرس', guests: 700, flow: 'review' },
];

/** Customers opening a hall's number: [customer, day, kind, hall]. */
const CONTACTS = [
  [10, -13, 'reveal', 'nakheel'], [9, -10, 'reveal', 'nakheel'], [12, -6, 'reveal', 'nakheel'], [12, -6, 'whatsapp', 'nakheel'],
  [8, -4, 'call', 'nakheel'], [15, -3, 'call', 'nakheel'], [7, -2, 'reveal', 'nakheel'], [11, -1, 'reveal', 'nakheel'],
  [14, -1, 'whatsapp', 'nakheel'], [3, -31, 'reveal', 'andalus'], [6, -28, 'reveal', 'yasmin'], [8, -19, 'call', 'zuhur'],
  [12, -5, 'reveal', 'zuhur'], [13, -2, 'reveal', 'yasmin'], [10, -2, 'whatsapp', 'waha'],
];

/* ───────────── seeding ───────────── */

/**
 * Fills a fresh database with the demo through the server's own API.
 * `call(method, path, body, token)` answers parsed JSON and throws on an error;
 * `today` is the date in Tripoli. Returns what the demo keeps (JSON).
 */
export async function seed(ctx) {
  const clock = timeMachine();
  clock.start();
  try {
    return await plant(ctx, clock);
  } finally {
    clock.stop();
  }
}

async function plant({ call, sql, today }, clock) {
  const rnd = random(20261219);
  const T0 = Date.parse(`${today}T00:00:00Z`) - zoneOffset(clock.realNow());
  /** Puts the server's clock at `day` (from today), h:m in Tripoli. */
  const at = (day, h = 12, m = 0) => clock.set(T0 + day * DAY + (h * 60 + m) * MIN);
  const ago = (minutes) => clock.set(clock.realNow() - minutes * MIN);
  const iso = (n) => addDays(today, n);
  const int = (n) => Math.floor(rnd() * n);
  const digits = (n) => Array.from({ length: n }, () => int(10)).join('');
  const reference = () => `${int(9) + 1}${digits(5)}`;

  /* ── the developers ── */
  at(-230, 9);
  await call('POST', '/api/auth/dev', ACCOUNTS.admin);
  clock.present();
  const admin = (await call('POST', '/api/auth/dev', ACCOUNTS.admin)).token;
  at(-150, 11);
  await call('PUT', '/api/admin/settings', { supportWhatsapp: '0913330110', supportPhone: '0913330110', supportEmail: 'support@salati.ly', phoneLogin: true }, admin);

  /** The developers add a hall and link its owner's account to it. */
  async function openHall(spec) {
    at(spec.created, 10);
    const hall = await call('POST', '/api/admin/halls', { name: spec.name, cityId: spec.city, area: spec.area, address: spec.address, audience: spec.audience, capacity: spec.capacity }, admin);
    at(spec.created, 10, 25);
    const owner = await call('POST', '/api/auth/dev', spec.owner);
    at(spec.created, 10, 40);
    await call('POST', `/api/admin/halls/${hall.id}/members`, { userId: owner.user.id }, admin);
    return { id: hall.id, ownerId: owner.user.id };
  }
  async function renew(hallId, list) {
    for (const [day, months, amount, note] of list) {
      at(day, 11, 30);
      await call('POST', `/api/admin/halls/${hallId}/renew`, { months, amount, note }, admin);
    }
  }

  /* ── قاعة النخيل and its owner ── */
  const made = await openHall({ ...NAKHEEL, created: -140, owner: ACCOUNTS.owner });
  const H = made.id;
  const url = `/api/owner/halls/${H}`;
  clock.present();
  const owner = (await call('POST', '/api/auth/dev', ACCOUNTS.owner)).token;
  at(-139, 12);
  let hall = await call('PATCH', url, NAKHEEL.settings, owner);
  const period = {};
  for (const p of hall.periods) period[p.from < 720 ? 'M' : 'E'] = p;
  at(-139, 12, 20);
  hall = await call(
    'PATCH',
    url,
    {
      options: { eventPricing: true, multiDay: true },
      eventTypes: EVENT_TYPES.map(([name, m, ms, e, es]) => ({
        name,
        prices: [
          ...(m ? [{ periodId: period.M.id, price: m, specialPrice: ms }] : []),
          ...(e ? [{ periodId: period.E.id, price: e, specialPrice: es }] : []),
        ],
      })),
    },
    owner,
  );
  const eventTypes = Object.fromEntries(hall.eventTypesAll.map((t) => [t.name, t.id]));
  // Monthly after its trial, then the yearly plan a few days ago.
  await renew(H, [
    [-125, 1, 400, 'أول شهر بعد التجربة'], [-97, 1, 400, 'اشتراك شهري'], [-68, 1, 400, 'اشتراك شهري'], [-38, 1, 400, 'اشتراك شهري'],
    [-4, 12, 3600, 'ترقية إلى الاشتراك السنوي — تحويل مصرفي'],
  ]);
  at(-100, 9);
  await call('PATCH', `/api/admin/halls/${H}`, { featured: true }, admin);
  at(-100, 12);
  await call('PATCH', `${url}/accounts/settings`, { contractTerms: CONTRACT }, owner);
  at(-10, 10);
  await call('PATCH', url, {
    options: { offers: true },
    offers: [{ title: 'عرض الشتاء للصباحية', kind: 'percent', value: 10, from: iso(-10), to: iso(60), weekdays: [0, 1, 2, 3], periodId: period.M.id }],
  }, owner);

  /* ── the other halls ── */
  const halls = { nakheel: { id: H } };
  for (const spec of OTHER_HALLS) {
    const x = await openHall(spec);
    clock.present();
    x.token = (await call('POST', '/api/auth/dev', spec.owner)).token;
    at(spec.created, 11);
    const full = await call('PATCH', `/api/admin/halls/${x.id}`, spec.settings, admin);
    halls[spec.key] = { id: x.id, name: spec.name, periods: full.periods, spec, token: x.token };
    if (spec.renew) await renew(x.id, spec.renew);
    if (spec.trialDays) {
      at(spec.created, 11, 10);
      await call('PATCH', `/api/admin/halls/${x.id}`, { plan: 'trial', planUntil: iso(spec.trialDays) }, admin);
    }
  }

  /* ── customers, each with the phone they use the app on ── */
  const customers = [];
  const google = [];
  const appVersions = ['1.2.0', '1.3.0', '1.3.1'];
  for (const [i, [name, phone, email, joined, seen]] of CUSTOMERS.entries()) {
    at(joined, 9 + (i % 8), (i * 17) % 60);
    const platform = email ? 'ios' : 'android';
    const device = { installId: `${platform}-${digits(14)}`, platform, appVersion: appVersions[Math.min(2, Math.floor((joined + 100) / 40))] };
    let first;
    if (email) {
      first = await call('POST', '/api/auth/dev', { email, name });
      await call('PATCH', '/api/me', { phone }, first.token);
    } else {
      first = await call('POST', '/api/auth/phone/register', { name, phone, password: PASSWORD });
    }
    await call('POST', '/api/devices', device, first.token);
    // The last time they opened the app: the session the demo keeps (valid 90 days from then).
    if (seen === 0) ago(30 + i * 6);
    else at(seen, 11 + (i % 10), (i * 13) % 60);
    const last = email ? await call('POST', '/api/auth/dev', { email, name }) : await call('POST', '/api/auth/phone/login', { phone, password: PASSWORD });
    await call('POST', '/api/devices', { ...device, appVersion: '1.3.1' }, last.token);
    customers.push({ name, phone, email, password: email ? null : PASSWORD, token: last.token, id: last.user.id });
    if (email) google.push(last.user.id);
  }
  // Phones that opened the app without signing in.
  for (let i = 0; i < 6; i++) {
    at(-40 + i * 7, 13 + i, 5);
    await call('POST', '/api/devices', { installId: `${i % 3 ? 'android' : 'ios'}-${digits(14)}`, platform: i % 3 ? 'android' : 'ios', appVersion: '1.3.0' });
  }

  /* ── the hall's employees ── */
  const staff = {};
  for (const [i, s] of STAFF.entries()) {
    at(s.key === 'w3' ? -52 : -115, 10, i * 6);
    const body = { name: s.name, phone: s.phone, job: s.job, wage: s.wage ?? 0, notes: s.notes ?? '' };
    if (s.username) Object.assign(body, { username: s.username, password: PASSWORD, perms: s.perms });
    const row = await call('POST', `${url}/staff`, body, owner);
    staff[s.key] = row.id;
    if (s.pay !== 'event') await call('PATCH', `${url}/accounts/payroll/staff/${row.id}`, { payType: s.pay, wage: s.wage ?? 0, salary: s.salary ?? 0 }, owner);
  }

  /* ── the kitchen's menu and its caterer ── */
  at(-110, 13);
  const caterer = await call('POST', `${url}/food/caterers`, { name: 'مطابخ الوليمة للمناسبات', phone: '0925447120', notes: 'يورّد العشاء ساخناً قبل التقديم بساعة.' }, owner);
  const menu = {};
  for (const [key, [name, category, unit, price, cost, outside, shown]] of Object.entries(MENU)) {
    const item = await call('POST', `${url}/food/menu`, { name, category, unit, price, cost, catererId: outside ? caterer.id : null, public: shown }, owner);
    menu[key] = item.id;
  }

  /* ── the store: what was there, then what was bought ── */
  const store = {};
  at(-40, 10);
  for (const [key, [name, unit, keep]] of Object.entries(STORE)) {
    store[key] = (await call('POST', `${url}/store`, { name, unit, minQty: keep }, owner)).id;
  }
  at(-36, 10);
  for (const [key, [, , , counted]] of Object.entries(STORE)) {
    await call('POST', `${url}/store/moves`, { itemId: store[key], kind: 'in', qty: counted, date: iso(-36), note: 'الموجود عند الجرد الأول' }, owner);
  }
  const purchases = Object.entries(STORE).flatMap(([key, [, , , , list]]) => list.map((p) => [key, ...p])).sort((a, b) => a[1] - b[1]);
  for (const [key, day, qty, cost, party] of purchases) {
    at(day, 11, 15);
    await call('POST', `${url}/store/moves`, { itemId: store[key], kind: 'in', qty, cost, party, date: iso(day), note: 'شراء' }, owner);
  }

  /* ── a second store by the kitchen, stocked from the main one ── */
  at(-3, 9, 20);
  const places = await call('POST', `${url}/store/places`, { name: 'مخزن المطبخ' }, owner);
  const main = places.find((p) => p.main).id;
  const kitchen = places.find((p) => p.name === 'مخزن المطبخ').id;
  for (const [key, qty, note] of [['rice', 10, 'لعشاء نهاية الأسبوع'], ['oil', 5, ''], ['coffee', 2, ''], ['sugar', 5, ''], ['tea', 3, '']]) {
    await call('POST', `${url}/store/transfers`, { itemId: store[key], from: main, to: kitchen, qty, note }, owner);
  }

  /* ── suppliers: invoices with their items, paid as the money comes ── */
  at(-13, 10);
  const supplier = {};
  for (const [key, name, phone, supplies, notes] of [
    ['food', 'مخازن الخير للمواد الغذائية', '0925550710', 'رز، زيت، سكر، شاي', 'يوصّل للصالة صباح الأحد.'],
    ['cool', 'ورشة النور للتكييف والكهرباء', '0915550820', 'صيانة المكيفات والمولد', ''],
  ]) supplier[key] = (await call('POST', `${url}/accounts/suppliers`, { name, phone, supplies, notes }, owner)).id;
  for (const [key, day, number, lines, pays] of [
    ['cool', -12, 'N-311', [{ name: 'غسيل وتعبئة غاز 6 مكيفات', qty: 6, unit: 'مكيف', unitPrice: 75, grp: 'other', type: 'maintenance' }, { name: 'تغيير فلاتر المولد', qty: 1, unit: '', unitPrice: 200, grp: 'other', type: 'maintenance' }], [[-12, 650]]],
    ['food', -6, 'F-2087', [{ itemId: store.oil, qty: 24, unit: 'لتر', unitPrice: 9.5 }, { itemId: store.sugar, qty: 40, unit: 'كيلو', unitPrice: 3.75 }, { itemId: store.tea, qty: 12, unit: 'علبة', unitPrice: 10 }], [[-6, 200], [-2, 100]]],
  ]) {
    at(day, 11, 40);
    const inv = await call('POST', `${url}/accounts/purchases`, { supplierId: supplier[key], number, date: iso(day), lines }, owner);
    for (const [on, amount] of pays) {
      at(on, 12, 30);
      await call('POST', `${url}/accounts/suppliers/${supplier[key]}/payments`, { invoiceId: inv.id ?? inv.invoice?.id, amount, method: 'cash', date: iso(on) }, owner);
    }
  }

  /* ── the daily register starts with the cash counted that day ── */
  at(-35, 9);
  await call('PATCH', `${url}/accounts/settings`, { cashOpening: 35000, cashOpeningDate: iso(-35) }, owner);
  at(-34, 9, 30);
  const ownType = await call('POST', `${url}/accounts/expense-types`, { grp: 'products', name: 'بخور وعطور' }, owner);

  /* ── the calendar: which day each booking gets (on copies: the lists above stay as written) ── */
  const plan = BOOKINGS.map((s) => ({ ...s }));
  const others = OTHER_BOOKINGS.map((s) => ({ ...s }));
  const used = new Set();
  const closedDays = new Set();
  const free = (d, P) => !closedDays.has(d) && !used.has(`${d}${P}`);
  function place(spec) {
    const span = spec.span ?? 3;
    const length = spec.days ? spec.days.length : 1;
    const past = spec.near < 0;
    const prefer = spec.prefer ?? (spec.P === 'M' ? [6, 0, 1, 2, 3] : spec.type === 'عرس' ? [3, 4, 5, 6] : [2, 3, 4, 5]);
    const tries = [0];
    for (let k = 1; k <= span; k++) tries.push(k, -k);
    for (const strict of [true, false]) {
      for (const k of tries) {
        const d = spec.near + k;
        if (past ? d + length - 1 > -1 : spec.span === 0 ? false : d < 1) continue;
        if (!Array.from({ length }, (_, j) => free(d + j, spec.P)).every(Boolean)) continue;
        if (strict && span > 0 && !prefer.includes(weekday(iso(d + length - 1)))) continue;
        for (let j = 0; j < length; j++) used.add(`${d + j}${spec.P}`);
        return d;
      }
    }
    throw new Error(`demo seed: no free day for ${spec.key}`);
  }
  for (const spec of plan.filter((s) => s.span === 0)) spec.day = place(spec);
  // A day closed for maintenance next week, on a quiet weekday.
  let blockDay = 7;
  for (let d = 6; d <= 10; d++) if ([0, 1, 2].includes(weekday(iso(d))) && free(d, 'M') && free(d, 'E')) { blockDay = d; break; }
  closedDays.add(blockDay);
  for (const spec of plan.filter((s) => s.span !== 0)) spec.day = place(spec);

  /* ── a booking, from the first call to the night of the event ── */
  const bank = () => BANKS[int(BANKS.length)];
  const transfer = (from) => ({ bankFrom: from ?? bank(), bankTo: HALL_BANK, reference: `TRX-${digits(6)}` });
  const byKey = {};

  async function appBooking(spec, hallId, slot, c) {
    const body = { hallId, date: iso(spec.day), ...slot, eventType: spec.type, guests: spec.guests, customerName: c.name, customerPhone: c.phone, notes: spec.notes };
    if (hallId === H) body.guestsKind = spec.type === 'عقيقة' ? 'men' : 'women';
    return call('POST', '/api/bookings', body, c.token);
  }

  async function book(spec) {
    const P = period[spec.P];
    const date = iso(spec.day);
    const day = spec.day;
    const start = P.from;
    const end = P.to > P.from ? P.to : P.to + 1440;
    let b;
    if (spec.src === 'manual') {
      at(spec.created, 11, 5 + int(45));
      const body = {
        periodId: P.id, eventTypeId: eventTypes[spec.type], eventType: spec.type, guests: spec.guests,
        customerName: spec.who[0], customerPhone: spec.who[1], notes: spec.notes, status: 'confirmed',
      };
      if (spec.days) body.days = spec.days.map((type, j) => ({ date: iso(day + j), eventTypeId: eventTypes[type], eventType: type }));
      else body.date = date;
      if (spec.contacts) body.contacts = spec.contacts.map(([name, phone]) => ({ name, phone }));
      if (spec.price) body.price = spec.price;
      if (spec.card) {
        body.card = true;
        const p = spec.card;
        body.paid = { amount: p.amount, method: p.method, date: iso(p.day), ...(p.method === 'transfer' ? transfer(p.from) : {}) };
      }
      b = await call('POST', `${url}/bookings`, body, owner);
    } else {
      const c = customers[spec.who];
      at(spec.created, 19, 30 + int(20));
      b = await appBooking(spec, H, { periodId: P.id, eventTypeId: eventTypes[spec.type] }, c);
      if (spec.flow === 'expired') return b;
      at(spec.created, 20, 5 + int(15));
      await call('POST', `/api/bookings/${b.id}/receipt`, { reference: reference(), methodId: BANK_ID }, c.token);
      if (spec.flow === 'rejected') {
        at(spec.created, 21, 0);
        b = await call('POST', `/api/owner/bookings/${b.id}/decision`, { decision: 'reject', note: spec.note }, owner);
        at(spec.created + 2, 12, 30);
        return call('POST', `/api/owner/bookings/${b.id}/refunded`, undefined, owner);
      }
      if (spec.flow === 'cancelled') {
        at(spec.created, 20, 50);
        return call('POST', `/api/bookings/${b.id}/cancel`, undefined, c.token);
      }
      at(spec.created, 20, 45 + int(10));
      b = await call('POST', `/api/owner/bookings/${b.id}/decision`, { decision: 'confirm' }, owner);
    }
    byKey[spec.key] = b;
    const before = (d) => Math.min(day, Math.max(spec.created, d));
    const card = `${url}/card/${b.id}`;
    const account = `${url}/accounts/bookings/${b.id}`;

    if (spec.contacts && spec.src === 'app') {
      at(before(spec.created + 1), 13);
      await call('PATCH', card, { contacts: spec.contacts.map(([name, phone]) => ({ name, phone })) }, owner);
    }
    if (spec.req) {
      at(before(spec.created + 2), 12, 10);
      await call('PUT', `${card}/requirements`, { items: spec.req.map(([name, qty, unit, price]) => ({ name, qty, unit, price })) }, owner);
    }
    let food = null;
    if (spec.food) {
      at(before(Math.max(day - 6, spec.created + 1)), 13, 15);
      const shift = spec.P === 'M' ? start - 1080 : 0;
      const lines = spec.food.map(([key, qty]) => ({ itemId: menu[key], ...(qty ? { qty } : {}), arriveMin: SERVE[key][0] + shift, serveMin: SERVE[key][1] + shift }));
      food = await call('POST', `${url}/food/bookings/${b.id}/lines`, { lines }, owner);
    }
    if (spec.brings) {
      at(before(Math.max(day - 5, spec.created + 1)), 13, 40);
      for (const [arriveMin, serveMin, items] of spec.brings) {
        await call('POST', `${url}/food/bookings/${b.id}/customer-food`, { arriveMin, serveMin, items: items.map(([name, qty, unit, note]) => ({ name, qty, unit, note })) }, owner);
      }
    }
    let shifts = null;
    if (spec.crew) {
      at(before(Math.max(day - 3, spec.created + 1)), 16);
      shifts = await call('POST', `${url}/shifts`, { bookingId: b.id, staffIds: CREWS[spec.crew].map((k) => staff[k]), task: spec.P === 'M' ? 'الفترة الصباحية' : 'ليلة المناسبة' }, owner);
    }
    if (spec.order) {
      at(day - 1, 18, 30);
      await call('POST', `${card}/work-orders`, { supervisor: STAFF[0].name, note: spec.order }, owner);
    }
    if (spec.goods) {
      const [person, role, phone] = spec.goods.by;
      at(day, 12, 30);
      const goods = await call('POST', `${card}/goods`, { kind: 'in', personName: person, personRole: role, personPhone: phone, date, lines: spec.goods.lines.map(([name, qty, unit]) => ({ name, qty, unit })) }, owner);
      if (spec.goods.back && day + 1 <= 0) {
        at(day + 1, 11);
        await call('POST', `${card}/goods`, { kind: 'out', personName: spec.goods.back[0], staffName: spec.goods.back[1], date: iso(day + 1), lines: goods.items.map((x) => ({ itemId: x.id, qty: x.qty })) }, owner);
      }
    }
    for (const [d, label, amount] of spec.charges ?? []) {
      at(d, 14);
      await call('POST', `${account}/charges`, { label, amount }, owner);
    }
    for (const [d, amount, method, note, from] of spec.pays ?? []) {
      at(d, 13, 20);
      await call('POST', `${account}/payments`, { kind: 'in', amount, method, date: iso(d), note, ...(method === 'transfer' ? transfer(from) : {}) }, owner);
    }

    if (day < 0) {
      // The night itself: who came, what went out, what the store gave.
      for (const s of shifts ?? []) {
        if (s.date !== date) continue;
        const r = rnd();
        const status = r < 0.03 ? 'absent' : r < 0.14 ? 'late' : 'present';
        at(day, 0, start - 40 + (status === 'late' ? 55 : int(15)));
        await call('PATCH', `${url}/shifts/${s.id}`, status === 'absent' ? { status, note: 'اعتذر لظرف عائلي' } : { status }, owner);
        if (status === 'absent') continue;
        at(day, 0, end + 15 + int(15));
        await call('PATCH', `${url}/shifts/${s.id}`, { checkOut: true, paid: day <= -4 }, owner);
      }
      for (const l of food?.lines ?? []) {
        at(day, 0, l.serveMin ?? start + 60);
        await call('PATCH', `${url}/food/lines/${l.id}`, { status: 'served' }, owner);
      }
      if (spec.actual) {
        at(day, 0, end - 60);
        await call('PATCH', `${url}/food/bookings/${b.id}`, { guestsActual: spec.actual }, owner);
      }
      for (const [key, qty] of spec.store ?? []) {
        at(day, 0, start - 120);
        const kitchen = key === 'rice' || key === 'oil';
        await call('POST', `${url}/store/moves`, { itemId: store[key], kind: 'out', qty, bookingId: b.id, date, party: kitchen ? STAFF[6].name : 'الضيافة', note: kitchen ? 'للمطبخ' : 'ليلة المناسبة' }, owner);
      }
      for (const [what, cost, customerShare, note] of spec.damage ?? []) {
        at(day + 1, 10, 30);
        await call('POST', `${account}/damages`, { what, cost, customerShare, note }, owner);
      }
      if (spec.rest) {
        at(day + spec.rest.day, spec.rest.day ? 12 : 0, spec.rest.day ? 0 : end + 5);
        const due = (await call('GET', account, undefined, owner)).totals.remaining - (spec.rest.leave ?? 0);
        if (due > 0) {
          const m = spec.rest.method;
          await call('POST', `${account}/payments`, { kind: 'in', amount: due, method: m, date: iso(day + spec.rest.day), note: spec.rest.note ?? 'باقي الحساب', ...(m === 'transfer' ? transfer(spec.rest.from) : {}) }, owner);
        }
      }
      if (spec.rate) {
        at(day + 1, 11, 20);
        await call('POST', `/api/bookings/${b.id}/rate`, { stars: spec.rate }, customers[spec.who].token);
      }
    }
    if (spec.invoice) {
      at(day, 0, day < 0 ? end + 10 : 1050);
      await call('POST', `${account}/invoice`, undefined, owner);
    }
    return b;
  }

  for (const spec of plan.filter((s) => !s.fresh)) await book(spec);
  at(-20, 10);
  await call('POST', `${url}/blocks`, { date: iso(blockDay), blocked: true, reason: 'صيانة دورية للتكييف والإضاءة' }, owner);

  /* ── the other halls' customers ── */
  for (const spec of others.filter((s) => !s.fresh)) {
    const x = halls[spec.hall];
    const c = customers[spec.who];
    at(spec.created, 18, 10 + int(30));
    const slot = spec.hours ? { from: spec.hours[0], to: spec.hours[1] } : { periodId: x.periods[spec.period].id };
    let b = await appBooking(spec, x.id, slot, c);
    at(spec.created, 18, 50 + int(8));
    b = await call('POST', `/api/bookings/${b.id}/receipt`, { reference: reference() }, c.token);
    at(spec.created, 19, 15 + int(25));
    await call('POST', `/api/owner/bookings/${b.id}/decision`, { decision: 'confirm' }, x.token);
    if (spec.rate && spec.day < 0) {
      at(spec.day + 1, 13);
      await call('POST', `/api/bookings/${b.id}/rate`, { stars: spec.rate }, c.token);
    }
  }

  /* ── the hall's money outside the bookings ── */
  for (const [day, grp, type, amount, party, note, key] of EXPENSES) {
    at(day, 15, int(50));
    await call('POST', `${url}/accounts/expenses`, { grp, type: type === '*' ? ownType.id : type, amount, date: iso(day), party, note, bookingId: key ? byKey[key].id : undefined }, owner);
  }
  for (const [day, amount, note] of [[-20, 25000, 'تحويل أرباح الشهر إلى حساب المالك'], [-6, 30000, 'سحب شخصي']]) {
    at(day, 21);
    await call('POST', `${url}/accounts/withdrawals`, { amount, date: iso(day), note }, owner);
  }
  // Pay: last month's salaries paid at the start of this month, advances, bonuses and a deduction.
  const month = today.slice(0, 7);
  const last = prevMonth(month);
  const dayIn = (date) => Math.min(0, daysBetween(today, date));
  const entries = [
    [`${last}-12`, 'w1', 'advance', 150, last, 'سلفة'],
    [`${last}-20`, 'kitchen', 'bonus', 200, last, 'مكافأة عرسين في أسبوع واحد'],
    [`${month}-01`, 'manager', 'payment', 2500, last, 'راتب الشهر الماضي'],
    [`${month}-01`, 'reception', 'payment', 1400, last, 'راتب الشهر الماضي'],
    [`${month}-01`, 'accountant', 'payment', 1800, last, 'راتب الشهر الماضي'],
    [`${month}-05`, 'reception', 'advance', 300, month, 'سلفة'],
    [`${month}-08`, 'cleaner', 'deduction', 50, month, 'غياب يوم دون إذن'],
    [today, 'manager', 'bonus', 250, month, 'مكافأة موسم الأعراس'],
  ];
  for (const [date, who, kind, amount, m, note] of entries) {
    const d = dayIn(date);
    at(d, 12, 30);
    await call('POST', `${url}/accounts/payroll/entries`, { staffId: staff[who], kind, amount, date: iso(d), month: m, note }, owner);
  }

  /* ── the developers' side ── */
  for (const [who, day, kind, hallKey] of CONTACTS) {
    at(day, 17 + (who % 5), (who * 7) % 60);
    await call('POST', `/api/halls/${halls[hallKey].id}/contact`, { kind }, customers[who].token);
  }
  at(-3, 12);
  await call('POST', '/api/admin/broadcasts', {
    audience: 'owners',
    title: 'جديد في صالتي: دفتر اليومية',
    body: 'أضفنا دفتر اليومية وإقفال الصندوق والرواتب في حسابات صالتكم. افتحوا «الحسابات» من لوحة الصالة، ولأي استفسار راسلونا على واتساب الدعم.',
  }, admin);
  // Each owner's last visit.
  const ownerTokens = {};
  for (const spec of OTHER_HALLS) {
    at(spec.seen, 10, 20);
    const t = await call('POST', '/api/auth/dev', spec.owner);
    ownerTokens[spec.key] = t.token;
    google.push(t.user.id);
    await call('POST', '/api/devices', { installId: `android-${digits(14)}`, platform: 'android', appVersion: '1.3.1' }, t.token);
  }
  await call('POST', '/api/devices', { installId: `android-${digits(14)}`, platform: 'android', appVersion: '1.3.1' }, owner);
  // The employees who use the app.
  for (const [s, day] of [[STAFF[0], -1], [STAFF[1], 0], [STAFF[2], -2]]) {
    if (day === 0) ago(200);
    else at(day, 9, 40);
    await call('POST', '/api/auth/staff', { username: s.username, password: PASSWORD });
  }

  /* ── the days the cash was counted: the register agrees, once short by 50 ── */
  for (const [day, short, note] of [[-20, 0, 'مطابق'], [-10, 0, 'مطابق'], [-3, 50, 'نقص 50 د.ل في الفكة']]) {
    at(day, 23, 40);
    const { expected } = await call('POST', `${url}/accounts/closes`, { date: iso(day), counted: 0 }, owner);
    await call('POST', `${url}/accounts/closes`, { date: iso(day), counted: expected - short, note }, owner);
  }

  /* ── the last hours, in the order they happened; the owner has read everything up to an hour and a half ago ── */
  const moments = [];
  for (const spec of [...plan, ...others].filter((s) => s.fresh)) {
    moments.push({ ago: spec.fresh.created, run: async () => {
      const c = customers[spec.who];
      if (spec.hall) {
        const x = halls[spec.hall];
        spec.booking = await appBooking(spec, x.id, { periodId: x.periods[spec.period].id }, c);
      } else {
        spec.booking = await appBooking(spec, H, { periodId: period[spec.P].id, eventTypeId: eventTypes[spec.type] }, c);
      }
    } });
    if (spec.fresh.receipt) {
      moments.push({ ago: spec.fresh.receipt, run: () => call('POST', `/api/bookings/${spec.booking.id}/receipt`, { reference: reference(), ...(spec.hall ? {} : { methodId: BANK_ID }) }, customers[spec.who].token) });
    }
  }
  moments.push({ ago: 40, run: () => call('POST', `/api/halls/${H}/contact`, { kind: 'call' }, customers[14].token) });
  // Two customers ask the price of an occasion the hall does not list: one was answered, one is waiting.
  const openDay = (from) => { let d = from; while (!free(d, 'M') || closedDays.has(d)) d++; return d; };
  const askPrice = (who, eventName, guests, day, notes) => call('POST', '/api/price-requests', {
    hallId: H, date: iso(day), periodId: period.M.id, eventName, guests, guestsKind: 'men', customerName: customers[who].name, customerPhone: customers[who].phone, notes,
  }, customers[who].token);
  const askedDay = openDay(24);
  moments.push({
    ago: 200,
    run: async () => {
      const r = await askPrice(13, 'حفل تكريم', 180, askedDay);
      await call('POST', `/api/owner/price-requests/${r.id}/answer`, { price: 3200, note: 'السعر يشمل المنصة والصوتيات' }, owner);
    },
  });
  moments.push({ ago: 25, run: () => askPrice(14, 'ملتقى عائلي', 220, openDay(askedDay + 1), 'نحتاج شاشة عرض كبيرة') });
  moments.push({ ago: 90, run: () => call('POST', '/api/notices/read', undefined, owner) });
  moments.sort((a, b) => b.ago - a.ago);
  for (const m of moments) {
    ago(m.ago);
    await m.run();
  }

  // The developers' dashboard names how each account signs in. The API makes
  // e-mail accounts only through Google (or the development sign-in used here).
  for (const id of google) {
    sql("UPDATE users SET provider = 'google', provider_sub = ? WHERE id = ? AND provider = 'dev'", [`1${digits(20)}`, id]);
  }

  return {
    version: 1,
    seededOn: today,
    tokens: { admin, owner },
    hallId: H,
    hallName: NAKHEEL.name,
    periods: { morning: period.M.id, evening: period.E.id },
    paymentMethodId: BANK_ID,
    customers,
    staff: STAFF.filter((s) => s.username).map((s) => ({ name: s.name, job: s.job, username: s.username, password: PASSWORD })),
    otherHalls: OTHER_HALLS.map((s) => ({ id: halls[s.key].id, name: s.name, owner: s.owner.email, token: ownerTokens[s.key] })),
    nextIndex: 0,
  };
}

/* ───────────── a new request, on the demo's button ───────────── */

const REQUESTS = [
  ['عرس', 'evening', 380],
  ['تخرّج', 'morning', 160],
  ['خطوبة', 'evening', 260],
  ['عقيقة', 'morning', 120],
  ['عرس', 'evening', 420],
  ['مناسبة عائلية', 'morning', 110],
];

/**
 * «وصول طلب حجز من زبون»: the next customer books the next free date 1–6 weeks
 * ahead through the app and sends the deposit receipt, so the hall finds a new
 * request waiting for its answer. Updates state.nextIndex (and a token that had to be renewed).
 */
export async function simulateRequest({ call, today }, state) {
  const people = state.customers.filter((c) => c.password);
  const n = state.nextIndex ?? 0;
  const [type, part, guests] = REQUESTS[n % REQUESTS.length];
  const hall = await call('GET', `/api/halls/${state.hallId}`);
  const wanted = hall.periods.filter((p) => (part === 'morning' ? p.from < 720 : p.from >= 720));
  const order = [...wanted, ...hall.periods.filter((p) => !wanted.includes(p))];
  const days = await call('GET', `/api/halls/${state.hallId}/availability?from=${addDays(today, 7)}&to=${addDays(today, 42)}`);
  const first = (n * 4) % days.length;
  let slot = null;
  for (let k = 0; k < days.length && !slot; k++) {
    const d = days[(first + k) % days.length];
    const p = order.find((x) => d.periods[x.id] === 'free');
    if (p) slot = { date: d.date, period: p };
  }
  if (!slot) throw new Error('لا يوجد موعد متاح خلال الأسابيع القادمة.');
  const eventType = hall.eventTypes.find((t) => t.name === type);
  let refused = null;
  for (let k = 0; k < people.length; k++) {
    const c = people[(n + k) % people.length];
    // A session lasts 90 days; after that the customer signs in again with their phone and password.
    if (!(await call('GET', '/api/me', undefined, c.token))) {
      c.token = (await call('POST', '/api/auth/phone/login', { phone: c.phone, password: c.password })).token;
    }
    let b;
    try {
      b = await call('POST', '/api/bookings', {
        hallId: state.hallId, date: slot.date, periodId: slot.period.id, eventType: type, eventTypeId: eventType?.id, guests, customerName: c.name, customerPhone: c.phone,
      }, c.token);
    } catch (e) {
      // This customer may already hold two unpaid dates or have booked often today: the next one asks.
      refused = e;
      continue;
    }
    await call('POST', `/api/bookings/${b.id}/receipt`, { reference: String(100000 + ((n * 7919 + 4243) % 900000)), methodId: state.paymentMethodId }, c.token);
    state.nextIndex = n + 1;
    return { bookingId: b.id, customerName: c.name, date: slot.date, slotLabel: slot.period.name };
  }
  throw refused ?? new Error('تعذّر إرسال طلب جديد الآن.');
}
