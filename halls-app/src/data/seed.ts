/**
 * DEMO DATA ONLY. Hall names, phone numbers, prices and bank accounts below are
 * invented placeholders so the app can be explored before a backend exists.
 * None of it describes a real business.
 */
import { addDays, isWeekend, todayISO, weekday } from './dates';
import type { Block, Booking, City, Hall, ISO, User } from './types';

export const CITIES: City[] = [
  { id: 'misrata', name: 'مصراتة', live: true },
  { id: 'tripoli', name: 'طرابلس', live: false },
  { id: 'benghazi', name: 'بنغازي', live: false },
  { id: 'zliten', name: 'زليتن', live: false },
];

const evening = (price: number, weekendPrice: number) => ({
  id: 'eve',
  label: 'مسائي',
  from: '18:00',
  to: '00:00',
  price,
  weekendPrice,
});

const daytime = (price: number, weekendPrice: number) => ({
  id: 'day',
  label: 'نهاري',
  from: '12:00',
  to: '17:00',
  price,
  weekendPrice,
});

const CANCEL_STD =
  'العربون غير مسترد إذا تم الإلغاء قبل أقل من 30 يوماً من الموعد. يمكن تغيير التاريخ مرة واحدة حسب الأيام المتاحة.';

export const HALLS: Hall[] = [
  {
    id: 'h1',
    name: 'صالة الزهور',
    cityId: 'misrata',
    area: 'زاوية المحجوب',
    address: 'زاوية المحجوب، بالقرب من الطريق الساحلي',
    audience: 'women',
    capacity: 450,
    photos: [
      require('../../assets/demo/h1a.jpg'),
      require('../../assets/demo/h1b.jpg'),
      require('../../assets/demo/h1c.jpg'),
      require('../../assets/demo/h1d.jpg'),
    ],
    about:
      'صالة نسائية واسعة بسقف خشبي مرتفع وإضاءة دافئة. تتوفر كوشة جاهزة وغرفة خاصة للعروس، مع مطبخ مجهّز للضيافة ومولّد كهربائي يعمل تلقائياً.',
    amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer'],
    slots: [evening(5500, 6500)],
    deposit: 1000,
    holdHours: 48,
    phone: '0910000001',
    whatsapp: '0910000001',
    rating: 4.7,
    ratingCount: 128,
    payments: [
      { id: 'p1', kind: 'bank', provider: 'مصرف الجمهورية — فرع مصراتة', holder: 'صالة الزهور للمناسبات', number: '0000-123456-001' },
      { id: 'p2', kind: 'wallet', provider: 'سداد', holder: 'صالة الزهور', number: '0910000001' },
    ],
    cancellation: CANCEL_STD,
    published: true,
    featured: true,
    ownerId: 'u-owner',
  },
  {
    id: 'h2',
    name: 'قصر الياسمين',
    cityId: 'misrata',
    area: 'شارع طرابلس',
    address: 'شارع طرابلس، مقابل الحديقة العامة',
    audience: 'both',
    capacity: 900,
    photos: [
      require('../../assets/demo/h2a.jpg'),
      require('../../assets/demo/h2b.jpg'),
      require('../../assets/demo/h2c.jpg'),
    ],
    about:
      'قاعتان منفصلتان للرجال والنساء بمدخلين مستقلين. ديكور كلاسيكي وثريات كريستال، وموقف يتسع لأكثر من 200 سيارة مع حراسة.',
    amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'security', 'access'],
    slots: [evening(9500, 11500)],
    deposit: 2000,
    holdHours: 72,
    phone: '0920000002',
    whatsapp: '0920000002',
    rating: 4.8,
    ratingCount: 214,
    payments: [
      { id: 'p1', kind: 'bank', provider: 'مصرف التجارة والتنمية', holder: 'شركة قصر الياسمين', number: '0000-654321-002' },
    ],
    cancellation: CANCEL_STD,
    published: true,
    featured: true,
    ownerId: 'u-seed-owner-2',
  },
  {
    id: 'h3',
    name: 'صالة اللؤلؤة',
    cityId: 'misrata',
    area: 'الغيران',
    address: 'الغيران، الشارع الرئيسي',
    audience: 'women',
    capacity: 350,
    photos: [
      require('../../assets/demo/h3a.jpg'),
      require('../../assets/demo/h3b.jpg'),
      require('../../assets/demo/h3c.jpg'),
    ],
    about:
      'صالة أنيقة بحجم متوسط تناسب الخطوبة والحنّة والمناسبات العائلية. منصة بيضاء بإضاءة قابلة للتغيير، وفترتان في اليوم.',
    amenities: ['generator', 'ac', 'parking', 'bridal', 'kosha', 'sound', 'kids'],
    slots: [daytime(3200, 3800), evening(4500, 5200)],
    deposit: 800,
    holdHours: 48,
    phone: '0940000003',
    rating: 4.5,
    ratingCount: 76,
    payments: [
      { id: 'p1', kind: 'bank', provider: 'مصرف الوحدة', holder: 'صالة اللؤلؤة', number: '0000-112233-003' },
      { id: 'p2', kind: 'wallet', provider: 'موبي كاش', holder: 'صالة اللؤلؤة', number: '0940000003' },
    ],
    cancellation: CANCEL_STD,
    published: true,
    ownerId: 'u-seed-owner-3',
  },
  {
    id: 'h4',
    name: 'صالة الأندلس',
    cityId: 'misrata',
    area: 'قصر أحمد',
    address: 'قصر أحمد، طريق الميناء',
    audience: 'both',
    capacity: 600,
    photos: [
      require('../../assets/demo/h4a.jpg'),
      require('../../assets/demo/h4b.jpg'),
      require('../../assets/demo/h4c.jpg'),
    ],
    about:
      'قاعة رخامية بأعمدة وثريات، مع إطلالة على حديقة خارجية تصلح للتصوير. قسم للرجال وقسم للنساء بتجهيز كامل.',
    amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'access'],
    slots: [evening(7000, 8500)],
    deposit: 1500,
    holdHours: 48,
    phone: '0910000004',
    whatsapp: '0910000004',
    rating: 4.6,
    ratingCount: 152,
    payments: [
      { id: 'p1', kind: 'bank', provider: 'مصرف الصحارى', holder: 'صالة الأندلس', number: '0000-445566-004' },
    ],
    cancellation: CANCEL_STD,
    published: true,
    featured: true,
    ownerId: 'u-seed-owner-4',
  },
  {
    id: 'h5',
    name: 'صالة الواحة',
    cityId: 'misrata',
    area: 'طمينة',
    address: 'طمينة، بجانب المسجد الكبير',
    audience: 'men',
    capacity: 700,
    photos: [
      require('../../assets/demo/h5a.jpg'),
      require('../../assets/demo/h5b.jpg'),
      require('../../assets/demo/h5c.jpg'),
    ],
    about:
      'صالة رجالية كبيرة مناسبة للولائم واستقبال الضيوف، بمطبخ خارجي واسع ومكان مخصص للذبائح والطهي.',
    amenities: ['generator', 'ac', 'parking', 'kitchen', 'sound', 'prayer', 'security'],
    slots: [daytime(3000, 3500), evening(4000, 5000)],
    deposit: 700,
    holdHours: 24,
    phone: '0920000005',
    rating: 4.3,
    ratingCount: 58,
    payments: [
      { id: 'p1', kind: 'bank', provider: 'مصرف شمال أفريقيا', holder: 'صالة الواحة', number: '0000-778899-005' },
    ],
    cancellation: CANCEL_STD,
    published: true,
    ownerId: 'u-seed-owner-5',
  },
  {
    id: 'h6',
    name: 'صالة التاج',
    cityId: 'misrata',
    area: 'الرملة',
    address: 'الرملة، شارع المدارس',
    audience: 'women',
    capacity: 500,
    photos: [
      require('../../assets/demo/h6b.jpg'),
      require('../../assets/demo/h6a.jpg'),
      require('../../assets/demo/h6c.jpg'),
    ],
    about:
      'صالة نسائية حديثة بإضاءة كريستال وطاولات دائرية، مع ركن خاص للأطفال ومدخل مستقل للعروس.',
    amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'kids', 'security'],
    slots: [evening(6000, 7200)],
    deposit: 1200,
    holdHours: 48,
    phone: '0940000006',
    whatsapp: '0940000006',
    rating: 4.6,
    ratingCount: 93,
    payments: [
      { id: 'p1', kind: 'bank', provider: 'مصرف الجمهورية — فرع مصراتة', holder: 'صالة التاج', number: '0000-998877-006' },
      { id: 'p2', kind: 'wallet', provider: 'سداد', holder: 'صالة التاج', number: '0940000006' },
    ],
    cancellation: CANCEL_STD,
    published: true,
    ownerId: 'u-seed-owner-6',
  },
];

export const DEMO_CUSTOMER: User = {
  id: 'u-demo',
  name: 'محمد سالم',
  email: 'demo@example.com',
  phone: '0910000010',
  provider: 'google',
  isGuest: false,
  hallIds: [],
};

export const DEMO_OWNER: User = {
  id: 'u-owner',
  name: 'إدارة صالة الزهور',
  email: 'owner@example.com',
  phone: '0910000001',
  provider: 'email',
  isGuest: false,
  hallIds: ['h1'],
};

const NAMES = [
  'عائشة الفيتوري',
  'فاطمة بن رمضان',
  'مريم الشريف',
  'خديجة المنتصر',
  'سالم الزروق',
  'عبد الله التير',
  'أسماء السويحلي',
  'هدى بالحاج',
  'يوسف الكيلاني',
  'إبراهيم القاضي',
  'نجاة المحجوب',
  'زينب أبوشعالة',
];

/** Small deterministic PRNG so the demo calendar is stable between launches. */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const POPULARITY: Record<string, number> = { h1: 0.95, h2: 1.1, h3: 0.75, h4: 0.9, h5: 0.6, h6: 0.85 };

export function slotPrice(hall: Hall, slotId: string, date: ISO): number {
  const s = hall.slots.find((x) => x.id === slotId) ?? hall.slots[0];
  return isWeekend(date) ? s.weekendPrice : s.price;
}

let codeCounter = 0;
export function makeCode(seed: string): string {
  const r = rng(`${seed}-${codeCounter++}`);
  return `FR-${Math.floor(10000 + r() * 89999)}`;
}

/** Bookings by other (fictional) customers, so calendars look lived-in. */
export function seedBookings(now: number): { bookings: Booking[]; blocks: Block[] } {
  const today = todayISO();
  const bookings: Booking[] = [];
  const blocks: Block[] = [];

  for (const hall of HALLS) {
    for (let i = 1; i <= 150; i++) {
      const date = addDays(today, i);
      const wd = weekday(date);
      for (const slot of hall.slots) {
        const r = rng(`${hall.id}|${date}|${slot.id}`);
        let p = wd === 4 ? 0.82 : wd === 5 ? 0.72 : wd === 6 ? 0.34 : 0.13;
        p *= POPULARITY[hall.id] ?? 0.8;
        if (slot.id === 'day') p *= 0.45;
        if (i > 70) p *= 0.55;
        if (i > 110) p *= 0.5;
        const roll = r();
        if (roll > p) {
          if (r() < 0.012) blocks.push({ hallId: hall.id, date, slotId: null, reason: 'صيانة' });
          continue;
        }
        const kind = r();
        const status = i <= 40 && kind < 0.13 ? 'tentative' : i <= 40 && kind < 0.2 ? 'review' : 'confirmed';
        const price = slotPrice(hall, slot.id, date);
        const createdAt = now - Math.floor(r() * 20 * 86_400_000) - 3_600_000;
        const manual = r() < 0.3;
        bookings.push({
          id: `s-${hall.id}-${date}-${slot.id}`,
          code: `FR-${Math.floor(10000 + r() * 89999)}`,
          hallId: hall.id,
          userId: manual ? null : `u-seed-${Math.floor(r() * 40)}`,
          date,
          slotId: slot.id,
          status,
          eventType: ['عرس', 'عرس', 'عرس', 'خطوبة', 'حنّة', 'فاتحة'][Math.floor(r() * 6)],
          guests: Math.round((hall.capacity * (0.45 + r() * 0.5)) / 10) * 10,
          customerName: NAMES[Math.floor(r() * NAMES.length)],
          customerPhone: `09${1 + Math.floor(r() * 2)}${Math.floor(1000000 + r() * 8999999)}`,
          price,
          deposit: hall.deposit,
          createdAt: status === 'confirmed' ? createdAt : now - Math.floor(r() * 20 * 3_600_000),
          expiresAt: status === 'tentative' ? now + Math.floor((4 + r() * (hall.holdHours - 6)) * 3_600_000) : null,
          receipt:
            status === 'review'
              ? { reference: `${Math.floor(100000 + r() * 899999)}`, methodId: hall.payments[0].id, at: now - Math.floor(r() * 5 * 3_600_000) }
              : undefined,
          source: manual ? 'manual' : 'app',
        });
      }
    }
  }
  return { bookings, blocks };
}

/** A believable history for the demo customer, so "حجوزاتي" is not empty. */
export function seedDemoCustomerBookings(now: number, taken: Set<string>): Booking[] {
  const today = todayISO();
  const firstFree = (hallId: string, slotId: string, start: number, wantWeekend: boolean) => {
    for (let i = start; i < start + 60; i++) {
      const d = addDays(today, i);
      if (wantWeekend && !isWeekend(d)) continue;
      if (!taken.has(`${hallId}|${d}|${slotId}`)) return d;
    }
    return addDays(today, start);
  };
  const h2 = HALLS[1];
  const h1 = HALLS[0];
  const h4 = HALLS[3];
  const confirmedDate = firstFree('h2', 'eve', 24, true);
  const holdDate = firstFree('h1', 'eve', 12, true);
  const pastDate = addDays(today, -38);
  const base = {
    userId: DEMO_CUSTOMER.id,
    customerName: DEMO_CUSTOMER.name,
    customerPhone: DEMO_CUSTOMER.phone!,
    source: 'app' as const,
  };
  return [
    {
      ...base,
      id: 'd-hold',
      code: 'FR-48213',
      hallId: 'h1',
      date: holdDate,
      slotId: 'eve',
      status: 'tentative',
      eventType: 'خطوبة',
      guests: 250,
      price: slotPrice(h1, 'eve', holdDate),
      deposit: h1.deposit,
      createdAt: now - 17 * 3_600_000,
      expiresAt: now + 31 * 3_600_000 + 12 * 60_000,
    },
    {
      ...base,
      id: 'd-confirmed',
      code: 'FR-30977',
      hallId: 'h2',
      date: confirmedDate,
      slotId: 'eve',
      status: 'confirmed',
      eventType: 'عرس',
      guests: 600,
      price: slotPrice(h2, 'eve', confirmedDate),
      deposit: h2.deposit,
      createdAt: now - 9 * 86_400_000,
      expiresAt: null,
      receipt: { reference: '774120', methodId: 'p1', at: now - 9 * 86_400_000 + 5 * 3_600_000 },
    },
    {
      ...base,
      id: 'd-past',
      code: 'FR-11852',
      hallId: 'h4',
      date: pastDate,
      slotId: 'eve',
      status: 'confirmed',
      eventType: 'فاتحة',
      guests: 300,
      price: slotPrice(h4, 'eve', pastDate),
      deposit: h4.deposit,
      createdAt: now - 70 * 86_400_000,
      expiresAt: null,
      receipt: { reference: '551093', methodId: 'p1', at: now - 69 * 86_400_000 },
    },
  ];
}

/** Receipts waiting in the demo owner's inbox, so the review flow can be tried. */
export function seedOwnerInbox(now: number, taken: Set<string>): Booking[] {
  const today = todayISO();
  const hall = HALLS[0];
  const out: Booking[] = [];
  const people = [
    { name: 'هدى بالحاج', phone: '0925550142', ref: '602718', event: 'عرس', guests: 400, from: 16 },
    { name: 'إبراهيم القاضي', phone: '0915550187', ref: '598304', event: 'خطوبة', guests: 220, from: 30 },
  ];
  for (const [i, p] of people.entries()) {
    let date = addDays(today, p.from);
    for (let n = 0; n < 40 && taken.has(`${hall.id}|${date}|eve`); n++) date = addDays(date, 1);
    taken.add(`${hall.id}|${date}|eve`);
    out.push({
      id: `s-inbox-${i}`,
      code: `FR-${72140 + i * 913}`,
      hallId: hall.id,
      userId: `u-seed-inbox-${i}`,
      date,
      slotId: 'eve',
      status: 'review',
      eventType: p.event,
      guests: p.guests,
      customerName: p.name,
      customerPhone: p.phone,
      price: slotPrice(hall, 'eve', date),
      deposit: hall.deposit,
      createdAt: now - (20 + i * 9) * 3_600_000,
      expiresAt: null,
      receipt: { reference: p.ref, methodId: hall.payments[i % hall.payments.length].id, at: now - (2 + i * 5) * 3_600_000 },
      source: 'app',
    });
  }
  return out;
}
