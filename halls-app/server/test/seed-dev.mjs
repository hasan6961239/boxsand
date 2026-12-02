// Fills a LOCAL development server with sample halls, owners and bookings, by
// calling the same API the app and the dashboard use. Needs DEV_LOGIN=true,
// so it cannot run against production.
//
//   npx wrangler d1 migrations apply farahna --local
//   npx wrangler dev            (in another terminal)
//   node test/seed-dev.mjs [http://localhost:8787]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:8787';
const photos = join(dirname(fileURLToPath(import.meta.url)), '../../assets/demo');

async function call(method, path, { token, json, bytes } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (json !== undefined) headers['content-type'] = 'application/json';
  if (bytes) headers['content-type'] = 'image/jpeg';
  const res = await fetch(base + path, { method, headers, body: bytes ?? (json !== undefined ? JSON.stringify(json) : undefined) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const login = async (email, name) => (await call('POST', '/api/auth/dev', { json: { email, name } })).token;

const cfg = await call('GET', '/api/config');
if (!cfg.devLogin) throw new Error('This server does not allow development sign-in; refusing to seed it.');

const tripoli = () => new Date(Date.now() + 2 * 3_600_000);
const day = (offset) => {
  const d = tripoli();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const nextDow = (dow, after) => {
  let i = after;
  while (new Date(`${day(i)}T00:00:00Z`).getUTCDay() !== dow) i++;
  return day(i);
};

const admin = await login('admin@example.com', 'مشرف التطبيق');
if ((await call('GET', '/api/admin/halls', { token: admin })).length) {
  console.log('Already seeded; nothing to do.');
  process.exit(0);
}

const HALLS = [
  {
    name: 'صالة الزهور', area: 'زاوية المحجوب', address: 'زاوية المحجوب، بالقرب من الطريق الساحلي', audience: 'women', capacity: 450, pics: ['h1a', 'h1b', 'h1c', 'h1d'],
    settings: {
      about: 'صالة نسائية واسعة بسقف خشبي مرتفع وإضاءة دافئة. تتوفر كوشة جاهزة وغرفة خاصة للعروس، مع مطبخ مجهّز للضيافة ومولّد كهربائي يعمل تلقائياً.',
      notes: 'الدخول من البوابة الشرقية. يُسمح بإحضار الضيافة من الخارج.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer'],
      periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 5500, specialPrice: 6500 }],
      deposit: 1000, holdHours: 48, phone: '0910000001', whatsapp: '0910000001', accent: 'wine',
      payments: [{ kind: 'bank', provider: 'مصرف الجمهورية — فرع مصراتة', holder: 'صالة الزهور للمناسبات', number: '0000-123456-001' }, { kind: 'wallet', provider: 'سداد', holder: 'صالة الزهور', number: '0910000001' }],
    },
    admin: { featured: true },
  },
  {
    name: 'قصر الياسمين', area: 'شارع طرابلس', address: 'شارع طرابلس، مقابل الحديقة العامة', audience: 'both', capacity: 900, pics: ['h2a', 'h2b', 'h2c'],
    settings: {
      about: 'قاعتان منفصلتان للرجال والنساء بمدخلين مستقلين. ديكور كلاسيكي وثريات كريستال، وموقف يتسع لأكثر من 200 سيارة مع حراسة.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'security', 'access'],
      periods: [{ name: 'نهاري', from: 720, to: 1020, price: 6000, specialPrice: 7000 }, { name: 'سهرة', from: 1080, to: 60, price: 9500, specialPrice: 11500 }],
      specialDays: [4, 5, 6],
      deposit: 2000, holdHours: 72, phone: '0920000002', accent: 'gold',
      payments: [{ kind: 'bank', provider: 'مصرف التجارة والتنمية', holder: 'شركة قصر الياسمين', number: '0000-654321-002' }],
    },
    admin: { featured: true, plan: 'monthly', planUntil: day(45) },
  },
  {
    name: 'صالة الواحة', area: 'طمينة', address: 'طمينة، بجانب المسجد الكبير', audience: 'men', capacity: 700, pics: ['h5a', 'h5b', 'h5c'],
    settings: {
      about: 'صالة رجالية كبيرة مناسبة للولائم واستقبال الضيوف، بمطبخ خارجي واسع. الحجز بالساعة حسب حاجتك.',
      amenities: ['generator', 'ac', 'parking', 'kitchen', 'sound', 'prayer', 'security'],
      bookingMode: 'hourly', hourly: { openFrom: 600, openTo: 0, price: 600, specialPrice: 800, minHours: 3 },
      deposit: 700, holdHours: 24, phone: '0920000005', accent: 'emerald',
      payments: [{ kind: 'bank', provider: 'مصرف شمال أفريقيا', holder: 'صالة الواحة', number: '0000-778899-005' }],
    },
    admin: {},
  },
];

const made = [];
for (const spec of HALLS) {
  const hall = await call('POST', '/api/admin/halls', { token: admin, json: { name: spec.name, area: spec.area, address: spec.address, audience: spec.audience, capacity: spec.capacity } });
  for (const pic of spec.pics) await call('POST', `/api/owner/halls/${hall.id}/photos`, { token: admin, bytes: readFileSync(join(photos, `${pic}.jpg`)) });
  made.push(await call('PATCH', `/api/admin/halls/${hall.id}`, { token: admin, json: { ...spec.settings, ...spec.admin, published: true } }));
  console.log('hall:', spec.name);
}
const [zuhur, yasmin, waha] = made;

const owner = await login('owner@example.com', 'سالم — صالة الزهور');
const ownerId = (await call('GET', '/api/me', { token: owner })).id;
// One account manages all three, so the hall side can be tried in both booking modes.
// (A hall nobody manages takes no deposits.)
for (const hall of made) await call('POST', `/api/admin/halls/${hall.id}/members`, { token: admin, json: { userId: ownerId } });

const people = [
  ['aisha@example.com', 'عائشة الفيتوري', '0925550142'],
  ['salem@example.com', 'سالم الزروق', '0915550187'],
  ['mariam@example.com', 'مريم الشريف', '0945550111'],
  ['yousef@example.com', 'يوسف الكيلاني', '0925550166'],
];
const tokens = [];
for (const [email, name, phone] of people) {
  const t = await login(email, name);
  await call('PATCH', '/api/me', { token: t, json: { phone } });
  tokens.push(t);
}
const book = (t, i, hall, extra) =>
  call('POST', '/api/bookings', { token: t, json: { hallId: hall.id, customerName: people[i][1], customerPhone: people[i][2], eventType: 'عرس', guests: 350, ...extra } });

const p0 = zuhur.periods[0].id;
// confirmed, waiting for the hall, waiting for the deposit, rejected with refund due
const b1 = await book(tokens[0], 0, zuhur, { date: nextDow(4, 6), periodId: p0 });
await call('POST', `/api/bookings/${b1.id}/receipt`, { token: tokens[0], json: { reference: '602718' } });
await call('POST', `/api/owner/bookings/${b1.id}/decision`, { token: owner, json: { decision: 'confirm' } });
const b2 = await book(tokens[1], 1, zuhur, { date: nextDow(5, 6), periodId: p0, eventType: 'خطوبة', guests: 220 });
await call('POST', `/api/bookings/${b2.id}/receipt`, { token: tokens[1], json: { reference: '598304' } });
await book(tokens[2], 2, zuhur, { date: nextDow(6, 6), periodId: p0, eventType: 'حنّة', guests: 180 });
const b4 = await book(tokens[3], 3, zuhur, { date: nextDow(4, 13), periodId: p0 });
await call('POST', `/api/bookings/${b4.id}/receipt`, { token: tokens[3], json: { reference: '441190' } });
await call('POST', `/api/owner/bookings/${b4.id}/decision`, { token: owner, json: { decision: 'reject', note: 'لم يصل المبلغ إلى الحساب' } });
await call('POST', `/api/owner/halls/${zuhur.id}/bookings`, { token: owner, json: { date: nextDow(4, 20), periodId: p0, customerName: 'خالد الأمين', customerPhone: '0925551234', status: 'confirmed' } });
await call('POST', `/api/owner/halls/${zuhur.id}/blocks`, { token: owner, json: { date: nextDow(1, 6), blocked: true, reason: 'صيانة' } });
// other halls
const b5 = await book(tokens[0], 0, yasmin, { date: nextDow(4, 6), periodId: yasmin.periods[1].id, guests: 600 });
await call('POST', `/api/bookings/${b5.id}/receipt`, { token: tokens[0], json: { reference: '774120' } });
await call('POST', `/api/owner/bookings/${b5.id}/decision`, { token: owner, json: { decision: 'confirm' } });
await book(tokens[1], 1, waha, { date: nextDow(5, 6), from: 1080, to: 1380, eventType: 'عشاء', guests: 400 });
// who opened which number
await call('POST', `/api/halls/${zuhur.id}/contact`, { token: tokens[2], json: { kind: 'reveal' } });
await call('POST', `/api/halls/${yasmin.id}/contact`, { token: tokens[3], json: { kind: 'reveal' } });
await call('POST', `/api/halls/${yasmin.id}/contact`, { token: tokens[3], json: { kind: 'whatsapp' } });
await call('POST', '/api/devices', { json: { installId: 'seed-device-0001', platform: 'android', appVersion: '0.2.0' } });
await call('POST', '/api/devices', { token: tokens[0], json: { installId: 'seed-device-0002', platform: 'android', appVersion: '0.2.0' } });

console.log('Seeded. Sign in as admin@example.com (dashboard), owner@example.com (hall owner) or aisha@example.com (customer).');
