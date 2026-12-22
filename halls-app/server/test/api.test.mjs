// End-to-end checks of the API on a local Workers runtime (Miniflare) with a
// real D1 database. Run with: npm test
import { Miniflare } from 'miniflare';
import { generateKeyPairSync, createSign, createVerify } from 'node:crypto';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const GOOGLE_AUD = 'test-client.apps.googleusercontent.com';

/* ───────────── a stand-in for Google's key server ───────────── */

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function googleToken(claims, { key = privateKey, kid = 'test-key' } = {}) {
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const payload = b64({ iss: 'https://accounts.google.com', aud: GOOGLE_AUD, exp: Math.floor(Date.now() / 1000) + 600, email_verified: true, ...claims });
  const sig = createSign('RSA-SHA256').update(`${head}.${payload}`).sign(key).toString('base64url');
  return `${head}.${payload}.${sig}`;
}

/** A Sign in with Apple identity token, signed with the test key Apple's key list hands out here. */
const APPLE_AUD = 'ly.salati.app';
const nonceHash = (raw) => createHash('sha256').update(raw).digest('hex');
function appleToken(claims, { key = privateKey } = {}) {
  const head = b64({ alg: 'RS256', kid: 'test-key', typ: 'JWT' });
  const payload = b64({ iss: 'https://appleid.apple.com', aud: APPLE_AUD, exp: Math.floor(Date.now() / 1000) + 600, email_verified: 'true', ...claims });
  const sig = createSign('RSA-SHA256').update(`${head}.${payload}`).sign(key).toString('base64url');
  return `${head}.${payload}.${sig}`;
}

/* ───────────── a stand-in for Resala (SMS codes) ───────────── */

const RESALA_PIN = '246810';
const resalaSent = [];
async function fakeResala(request) {
  const url = new URL(request.url);
  if (request.headers.get('authorization') !== 'Bearer rsl_test') return Response.json({ status: 403, type: 'Forbidden', message: 'malformed jwt token' }, { status: 403 });
  if (url.pathname === '/api/v1/pins' && request.method === 'POST') {
    const { phone } = await request.json();
    if (phone === '218940000000') return Response.json({ status: 400, type: 'InsufficientCredit', message: 'رصيدك غير كافٍ' }, { status: 400 });
    if (!/^2189[1-4]\d{7}$/.test(phone)) return Response.json({ status: 422, type: 'InputValidation', message: 'خطأ', errors: { phone: ['رقم غير صالح'] } }, { status: 422 });
    resalaSent.push({ phone, test: url.searchParams.get('test'), len: url.searchParams.get('len') });
    return Response.json({ id: `pin-${resalaSent.length}`, pin: RESALA_PIN, code: '218', region: 'LY', number: phone.slice(3), content: `رمز التحقق: ${RESALA_PIN} - Salati`, hit_count: 0, created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z', user: { name: 'صاحب الحساب', phone: '218910000001' }, sender_name: 'Resala' }, { status: 201 });
  }
  if (url.pathname === '/api/v1/sent-view') {
    return Response.json({ data: resalaSent.map((m, i) => ({ id: `m${i}`, code: '218', region: 'LY', number: m.phone.slice(3), content: `رمز التحقق: ${RESALA_PIN} - Salati`, source: 'pin', status: 'delivered', pages: 1, env: 'production', created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z' })), meta: { total: resalaSent.length, per_page: 12, current_page: 1, last_page: 1 } });
  }
  return Response.json({ status: 404, type: 'NotFound', message: 'not found' }, { status: 404 });
}

/* ───────────── a stand-in for Firebase Cloud Messaging ───────────── */

const fcmKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const FCM_ACCOUNT = JSON.stringify({
  project_id: 'test-project',
  client_email: 'push@test-project.iam.gserviceaccount.com',
  private_key: fcmKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const fcm = { tokenRequests: 0, badAuth: 0, checks: 0, refuse: false, sent: [] };

async function fakeGoogleCloud(request) {
  if (request.url === 'https://oauth2.googleapis.com/token') {
    fcm.tokenRequests++;
    const assertion = new URLSearchParams(await request.text()).get('assertion') ?? '';
    const [head, payload, sig] = assertion.split('.');
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString() || '{}');
    const signed = createVerify('RSA-SHA256').update(`${head}.${payload}`).verify(fcmKeys.publicKey, Buffer.from(sig ?? '', 'base64url'));
    const right = signed && claims.iss === 'push@test-project.iam.gserviceaccount.com' && claims.aud === 'https://oauth2.googleapis.com/token' && String(claims.scope).includes('firebase.messaging');
    if (!right) {
      fcm.badAuth++;
      return new Response('unauthorized', { status: 401 });
    }
    return Response.json({ access_token: 'fake-access-token', expires_in: 3600 });
  }
  if (request.url === 'https://fcm.googleapis.com/v1/projects/test-project/messages:send') {
    if (request.headers.get('authorization') !== 'Bearer fake-access-token') return new Response('no', { status: 401 });
    const { message, validate_only: only } = await request.json();
    if (only) {
      fcm.checks++;
      return fcm.refuse ? Response.json({ error: { status: 'PERMISSION_DENIED' } }, { status: 403 }) : Response.json({ name: 'projects/test-project/messages/fake' });
    }
    if (message.token === 'dead-token') return Response.json({ error: { status: 'NOT_FOUND' } }, { status: 404 });
    fcm.sent.push(message);
    return Response.json({ name: 'projects/test-project/messages/1' });
  }
  return null;
}

function runtime(bindings) {
  return new Miniflare({
    modules: true,
    scriptPath: join(here, '../dist/index.js'),
    // The dashboard's files sit next to the bundle as text modules (see wrangler.jsonc).
    modulesRules: [{ type: 'Text', include: ['**/*.html', '**/*.css', '**/*.js.txt'] }, { type: 'Data', include: ['**/*.woff2', '**/*.png'] }],
    compatibilityDate: '2026-08-01',
    d1Databases: ['DB'],
    kvNamespaces: ['FILES'],
    bindings: { TIMEZONE: 'Africa/Tripoli', ...bindings },
    async outboundService(request) {
      if (request.url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
      if (request.url === 'https://appleid.apple.com/auth/keys') return Response.json({ keys: [jwk] });
      if (request.url.startsWith('https://dev.resala.ly/api/v1/')) return fakeResala(request);
      return (await fakeGoogleCloud(request)) ?? new Response('blocked in tests', { status: 502 });
    },
  });
}

const mf = runtime({ DEV_LOGIN: 'true', ADMIN_EMAILS: 'admin@example.com', GOOGLE_WEB_CLIENT_ID: GOOGLE_AUD, FCM_SERVICE_ACCOUNT: FCM_ACCOUNT, PASSWORD_PEPPER: 'test-pepper', APPLE_CLIENT_IDS: APPLE_AUD });
const db = await mf.getD1Database('DB');
const migrations = join(here, '../migrations');
const schema = readdirSync(migrations)
  .sort()
  .flatMap((file) =>
    readFileSync(join(migrations, file), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('--'))
      .join('\n')
      .split(/;\s*\n/)
      .map((stmt) => stmt.trim())
      .filter(Boolean),
  );
for (const stmt of schema) await db.prepare(stmt).run();

/* ───────────── helpers ───────────── */

let passed = 0;
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}
const eq = (actual, expected, what = 'value') => {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
const ok = (cond, what) => {
  if (!cond) throw new Error(what);
};

async function call(m, method, path, { token, json, bytes, type, form, ip } = {}) {
  const headers = {};
  if (ip) headers['cf-connecting-ip'] = ip;
  if (token) headers.authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (bytes) {
    headers['content-type'] = type;
    body = bytes;
  } else if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  const res = await m.dispatchFetch(`http://farahna.test${path}`, { method, headers, body, redirect: 'manual' });
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, headers: res.headers };
}
const api = (method, path, opts) => call(mf, method, path, opts);
/** Calls that are expected to work. */
async function good(method, path, opts) {
  const r = await api(method, path, opts);
  if (r.status !== 200) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
/** Calls that must be refused with a given status and error code. */
async function refused(method, path, opts, status, code) {
  const r = await api(method, path, opts);
  if (r.status !== status || (code && r.data?.error?.code !== code)) {
    throw new Error(`${method} ${path}: expected ${status} ${code ?? ''}, got ${r.status} ${JSON.stringify(r.data)}`);
  }
}
const login = async (email, name) => (await good('POST', '/api/auth/dev', { json: { email, name } })).token;

// Dates in the halls' time zone (UTC+2, no daylight saving).
const tripoli = () => new Date(Date.now() + 2 * 3_600_000);
const iso = (d) => d.toISOString().slice(0, 10);
const tripoliIso = () => iso(tripoli());
const addDaysIso = (day, n) => iso(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000));
const today = iso(tripoli());
function nextDow(dow, afterDays = 2) {
  const d = tripoli();
  d.setUTCDate(d.getUTCDate() + afterDays);
  while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
  return iso(d);
}
const THU = nextDow(4);
const MON = nextDow(1);
const TUE = nextDow(2);
const WED = nextDow(3);
const SAT = nextDow(6, 9);
const SUN = nextDow(0, 16);

const admin = await login('admin@example.com', 'المشرف');
const owner = await login('owner@example.com', 'صاحب الصالة');
const otherOwner = await login('other@example.com', 'صاحب صالة أخرى');
const A = await login('a@example.com', 'أحمد التجريبي');
const B = await login('b@example.com', 'بشير التجريبي');
const C = await login('c@example.com', 'جمال التجريبي');
const idOf = async (token) => (await good('GET', '/api/me', { token })).id;

const person = { customerName: 'اسم الزبون', customerPhone: '0912345678', eventType: 'عرس', guests: 300 };
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0xff, 0xd9]);

let hall; // booked by periods
let hall2; // booked by the hour
let period;

console.log('\nSetting up halls (admin)');
await check('only an admin reaches the dashboard API', async () => {
  await refused('GET', '/api/admin/overview', { token: A }, 403, 'FORBIDDEN');
  await refused('GET', '/api/admin/users', {}, 401, 'AUTH');
  await good('GET', '/api/admin/overview', { token: admin });
});
await check('an admin creates a hall; it starts hidden', async () => {
  hall = await good('POST', '/api/admin/halls', { token: admin, json: { name: 'صالة الاختبار', area: 'وسط المدينة', audience: 'women', capacity: 400 } });
  eq(hall.published, false, 'published');
  eq((await good('GET', '/api/halls?city=misrata')).length, 0, 'public list');
  await refused('GET', `/api/halls/${hall.id}`, { token: A }, 404, 'NOT_FOUND');
});
await check('a hall cannot be shown to customers before it can be booked and paid', async () => {
  await refused('PATCH', `/api/admin/halls/${hall.id}`, { token: admin, json: { published: true, deposit: 1000, phone: '0910000001' } }, 400, 'NO_PAYMENT');
});
await check('the admin fills in periods, deposit and payment account, then publishes', async () => {
  hall = await good('PATCH', `/api/admin/halls/${hall.id}`, {
    token: admin,
    json: {
      deposit: 1000,
      phone: '0910000001',
      whatsapp: '0910000001',
      holdHours: 48,
      workFrom: 0,
      workTo: 1440,
      periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 5500, specialPrice: 6500 }],
      payments: [{ kind: 'bank', provider: 'مصرف الجمهورية', holder: 'صالة الاختبار', number: '000-123' }],
      published: true,
    },
  });
  eq(hall.published, true, 'published');
  eq(hall.periods.length, 1, 'periods');
  period = hall.periods[0];
  eq(period.name, 'يوم كامل', 'the placeholder period was replaced');
});
await check('the admin makes an account the owner of the hall; that account now manages it', async () => {
  eq((await good('GET', '/api/me', { token: owner })).hallIds.length, 0, 'before');
  await good('POST', `/api/admin/halls/${hall.id}/members`, { token: admin, json: { userId: await idOf(owner) } });
  eq((await good('GET', '/api/me', { token: owner })).hallIds[0], hall.id, 'after');
  eq((await good('GET', '/api/owner/halls', { token: owner })).length, 1, 'owner halls');
  ok((await good('GET', '/api/notices', { token: owner })).some((n) => n.title === 'أصبحت مديراً لصالة'), 'owner was not told');
});
await check('a second hall, sold by the hour', async () => {
  hall2 = await good('POST', '/api/admin/halls', { token: admin, json: { name: 'صالة الساعات', area: 'الرملة', audience: 'men', capacity: 300 } });
  hall2 = await good('PATCH', `/api/admin/halls/${hall2.id}`, {
    token: admin,
    json: {
      bookingMode: 'hourly',
      hourly: { openFrom: 600, openTo: 0, price: 500, specialPrice: 700, minHours: 3 },
      deposit: 500,
      phone: '0920000002',
      payments: [{ kind: 'wallet', provider: 'سداد', holder: 'صالة الساعات', number: '0920000002' }],
      published: true,
    },
  });
  eq(hall2.bookingMode, 'hourly', 'mode');
  await good('POST', `/api/admin/halls/${hall2.id}/members`, { token: admin, json: { userId: await idOf(otherOwner) } });
});

console.log('\nBrowsing without an account');
await check('visitors see published halls, with no phone number in the data', async () => {
  const list = await good('GET', '/api/halls?city=misrata');
  eq(list.length, 2, 'halls');
  ok(!('phone' in list[0]) && !('payments' in list[0]) && !('whatsapp' in list[0]), 'contact details leaked');
  const one = await good('GET', `/api/halls/${hall.id}`);
  ok(!('phone' in one), 'phone leaked on hall page');
  eq(list.find((h) => h.id === hall.id).fromPrice, 5500, 'from price');
  eq(list.find((h) => h.id === hall2.id).fromPrice, 1500, 'hourly from price = minimum hours');
});
await check('the audience filter keeps mixed halls and drops the others', async () => {
  eq((await good('GET', '/api/halls?city=misrata&audience=women')).length, 1, 'women');
});
await check('visitors can read the calendar but cannot book', async () => {
  const days = await good('GET', `/api/halls/${hall.id}/availability?from=${THU}&to=${THU}`);
  eq(days[0].state, 'free', 'state');
  await refused('POST', '/api/bookings', { json: { hallId: hall.id, date: THU, periodId: period.id, ...person } }, 401, 'AUTH');
});
await check('a visitor cannot open a hall number; it takes an account', async () => {
  await refused('POST', `/api/halls/${hall.id}/contact`, { json: {} }, 401, 'AUTH');
});

console.log('\nBooking a period');
let bookingA;
await check('a customer places a tentative booking with a hold deadline', async () => {
  bookingA = await good('POST', '/api/bookings', { token: A, json: { hallId: hall.id, date: THU, periodId: period.id, ...person } });
  eq(bookingA.status, 'tentative', 'status');
  // Two days, or until the event begins when that comes first.
  const begins = Date.parse(`${THU}T00:00:00Z`) + period.from * 60_000 - 2 * 3_600_000;
  ok(bookingA.expiresAt > Date.now() + 47 * 3_600_000 || bookingA.expiresAt === begins, 'hold deadline');
  eq(bookingA.slotLabel, 'يوم كامل', 'label');
});
await check('the price is worked out by the server: Thursday is a special-price day', async () => {
  eq(bookingA.price, 6500, 'price');
  eq(bookingA.deposit, 1000, 'deposit');
});
await check('an ordinary weekday gets the ordinary price', async () => {
  const b = await good('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: MON, periodId: period.id, ...person } });
  eq(b.price, 5500, 'price');
});
await check('the same slot cannot be booked twice', async () => {
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: THU, periodId: period.id, ...person } }, 409, 'SLOT_TAKEN');
});
await check('two requests for one slot at the same instant: exactly one wins', async () => {
  const results = await Promise.all(
    [B, C].map((token) => api('POST', '/api/bookings', { token, json: { hallId: hall.id, date: SUN, periodId: period.id, ...person } })),
  );
  eq(results.filter((r) => r.status === 200).length, 1, 'winners');
  eq(results.filter((r) => r.status === 409).length, 1, 'losers');
  const winner = results.find((r) => r.status === 200);
  await good('POST', `/api/bookings/${winner.data.id}/cancel`, { token: winner.data.userId === (await idOf(B)) ? B : C });
});
await check('past dates, bad phone numbers and unknown periods are refused', async () => {
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: '2020-01-01', periodId: period.id, ...person } }, 400, 'PAST');
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: TUE, periodId: period.id, ...person, customerPhone: '12345' } }, 400, 'BAD_PHONE');
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: TUE, periodId: 'nope', ...person } }, 400, 'BAD_SLOT');
});
await check('one account cannot hold more than two unpaid dates', async () => {
  await good('POST', '/api/bookings', { token: C, json: { hallId: hall.id, date: TUE, periodId: period.id, ...person } });
  await good('POST', '/api/bookings', { token: C, json: { hallId: hall.id, date: WED, periodId: period.id, ...person } });
  await refused('POST', '/api/bookings', { token: C, json: { hallId: hall.id, date: SAT, periodId: period.id, ...person } }, 409, 'TOO_MANY_HOLDS');
});

console.log('\nPrivacy');
await check("a customer sees their own bookings and cannot open anyone else's", async () => {
  eq((await good('GET', '/api/bookings', { token: A })).length, 1, "A's list");
  await refused('GET', `/api/bookings/${bookingA.id}`, { token: B }, 404, 'NOT_FOUND');
  await refused('POST', `/api/bookings/${bookingA.id}/cancel`, { token: B }, 404, 'NOT_FOUND');
  await refused('POST', `/api/bookings/${bookingA.id}/receipt`, { token: B, json: { reference: '1' } }, 404, 'NOT_FOUND');
});
await check('the calendar shows a taken day as a state, with no customer data', async () => {
  const [day] = await good('GET', `/api/halls/${hall.id}/availability?from=${THU}&to=${THU}`);
  eq(day.state, 'tentative', 'state');
  eq(Object.keys(day).sort().join(), 'busy,date,periods,state', 'fields');
});
await check('where to send the deposit is shown to the booking’s customer and the hall, on the booking only', async () => {
  const mine = await good('GET', `/api/bookings/${bookingA.id}`, { token: A });
  eq(mine.payments[0].number, '000-123', 'account number');
  eq((await good('GET', `/api/bookings/${bookingA.id}`, { token: owner })).customerPhone, '0912345678', 'hall sees the customer');
});

console.log('\nRevealing the hall number');
await check('revealing the number returns it, records who did, and tells the hall once a day', async () => {
  const before = (await good('GET', '/api/notices', { token: owner })).length;
  const first = await good('POST', `/api/halls/${hall.id}/contact`, { token: A, json: { kind: 'reveal' } });
  eq(first.phone, '0910000001', 'phone');
  await good('POST', `/api/halls/${hall.id}/contact`, { token: A, json: { kind: 'call' } });
  const notices = await good('GET', '/api/notices', { token: owner });
  eq(notices.length, before + 1, 'one notice, not two');
  ok(notices[0].body.includes('أحمد التجريبي'), 'the notice names the customer');
  const log = await good('GET', `/api/owner/halls/${hall.id}/contacts`, { token: owner });
  eq(log.length, 2, 'both events are logged');
  eq(log[0].name, 'أحمد التجريبي', 'who');
  eq((await good('GET', '/api/admin/contacts', { token: admin })).length, 2, 'admin sees them too');
  await refused('GET', `/api/owner/halls/${hall.id}/contacts`, { token: A }, 404, 'NOT_FOUND');
});

console.log('\nDeposit, ringing and the hall’s answer');
await check('an empty receipt is refused', async () => {
  await refused('POST', `/api/bookings/${bookingA.id}/receipt`, { token: A, json: { reference: '  ' } }, 400, 'EMPTY');
});
await check('a receipt photo can be attached by the customer and read by the hall, nobody else', async () => {
  await refused('POST', `/api/bookings/${bookingA.id}/receipt-image`, { token: A, bytes: new Uint8Array([1, 2, 3]), type: 'application/pdf' }, 415, 'BAD_FILE');
  await refused('POST', `/api/bookings/${bookingA.id}/receipt-image`, { token: A, bytes: jpeg, type: 'text/html' }, 415, 'BAD_FILE');
  const up = await good('POST', `/api/bookings/${bookingA.id}/receipt-image`, { token: A, bytes: jpeg, type: 'image/jpeg' });
  eq(up.key, `receipts/${bookingA.id}`, 'one fixed place per booking');
  bookingA = await good('POST', `/api/bookings/${bookingA.id}/receipt`, { token: A, json: { reference: '884512', imageKey: up.key } });
  const img = await api('GET', `/api/bookings/${bookingA.id}/receipt-image`, { token: owner });
  eq(img.status, 200, 'hall reads image');
  eq(new Uint8Array(img.data).length, jpeg.length, 'bytes');
  eq(bookingA.receipt.file, 'image', 'said to be a photo');
  eq((await api('GET', `/api/bookings/${bookingA.id}/receipt-image`, { token: B })).status, 404, 'stranger');
  eq((await api('GET', `/files/${up.key}`)).status, 404, 'receipts are not on the public file route');
});
await check('sending the receipt starts the hall’s one-hour clock and rings its staff', async () => {
  eq(bookingA.status, 'review', 'status');
  eq(bookingA.expiresAt, null, 'the payment clock stopped');
  const left = bookingA.respondBy - Date.now();
  ok(left > 58 * 60_000 && left <= 60 * 60_000 + 1000, `respondBy is ${Math.round(left / 60000)} min away, expected 60`);
  const ring = (await good('GET', '/api/notices', { token: owner })).find((n) => n.kind === 'ring');
  ok(ring && ring.bookingId === bookingA.id, 'no ring notice for the hall');
});
await check('outside working hours the one-hour clock waits for the hall to open', async () => {
  // A working window that opens two hours from now. Late in the evening that
  // window starts after midnight or runs across it, which is allowed.
  const nowMin = tripoli().getUTCHours() * 60 + tripoli().getUTCMinutes();
  const from = (nowMin + 120) % 1440;
  await good('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { workFrom: from, workTo: (from + 240) % 1440 } });
  const mine = (await good('GET', '/api/bookings', { token: B })).find((b) => b.date === MON);
  const sent = await good('POST', `/api/bookings/${mine.id}/receipt`, { token: B, json: { reference: '55' } });
  const expected = 120 + 60;
  const actual = (sent.respondBy - Date.now()) / 60_000;
  ok(Math.abs(actual - expected) < 2, `clock ends in ${actual.toFixed(1)} min, expected about ${expected}`);
  await good('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { workFrom: 0, workTo: 1440 } });
});
await check('only the hall’s own staff can answer', async () => {
  await refused('POST', `/api/owner/bookings/${bookingA.id}/decision`, { token: A, json: { decision: 'confirm' } }, 404, 'NOT_FOUND');
  await refused('POST', `/api/owner/bookings/${bookingA.id}/decision`, { token: otherOwner, json: { decision: 'confirm' } }, 404, 'NOT_FOUND');
  await refused('GET', `/api/owner/halls/${hall.id}/bookings`, { token: otherOwner }, 404, 'NOT_FOUND');
});
await check('the hall accepts: the day is booked and the customer is told', async () => {
  const done = await good('POST', `/api/owner/bookings/${bookingA.id}/decision`, { token: owner, json: { decision: 'confirm' } });
  eq(done.status, 'confirmed', 'status');
  eq(done.respondBy, null, 'clock cleared');
  eq((await good('GET', `/api/halls/${hall.id}/availability?from=${THU}&to=${THU}`))[0].state, 'booked', 'calendar');
  ok((await good('GET', '/api/notices', { token: A })).some((n) => n.title === 'تم تأكيد حجزك'), 'customer was not told');
});
await check('a confirmed booking cannot be cancelled from the customer side', async () => {
  await refused('POST', `/api/bookings/${bookingA.id}/cancel`, { token: A }, 409, 'CONFIRMED');
});
await check('the hall rejects a paid request: the deposit is flagged for return until the hall says it went back', async () => {
  const mine = (await good('GET', '/api/bookings', { token: B })).find((b) => b.date === MON);
  const rejected = await good('POST', `/api/owner/bookings/${mine.id}/decision`, { token: owner, json: { decision: 'reject', note: 'لم يصل المبلغ' } });
  eq(rejected.status, 'rejected', 'status');
  eq(rejected.refundDue, true, 'refund due');
  eq((await good('GET', '/api/admin/overview', { token: admin })).refundsDue, 1, 'dashboard counts it');
  eq((await good('GET', `/api/halls/${hall.id}/availability?from=${MON}&to=${MON}`))[0].state, 'free', 'the day is free again');
  await refused('POST', `/api/owner/bookings/${mine.id}/refunded`, { token: A }, 404, 'NOT_FOUND');
  const back = await good('POST', `/api/owner/bookings/${mine.id}/refunded`, { token: owner });
  eq(back.refundDue, false, 'cleared');
  ok(back.refundedAt > 0, 'refund time recorded');
  ok((await good('GET', '/api/notices', { token: B })).some((n) => n.title === 'أُرجع العربون'), 'customer told about refund');
});
await check('a request the hall never answers is cancelled when its hour runs out, with the deposit owed back', async () => {
  const mine = (await good('GET', '/api/bookings', { token: C })).find((b) => b.date === TUE);
  await good('POST', `/api/bookings/${mine.id}/receipt`, { token: C, json: { reference: '777' } });
  await db.prepare('UPDATE bookings SET respond_by = ? WHERE id = ?').bind(Date.now() - 1000, mine.id).run();
  const worker = await mf.getWorker();
  await worker.scheduled({ cron: '*/5 * * * *' });
  const after = await good('GET', `/api/bookings/${mine.id}`, { token: C });
  eq(after.status, 'cancelled', 'status');
  eq(after.closedBy, 'system', 'closed by');
  eq(after.refundDue, true, 'refund due');
  ok((await good('GET', '/api/notices', { token: C })).some((n) => n.title.includes('لم تردّ الصالة')), 'customer was not told');
  ok((await good('GET', '/api/notices', { token: owner })).some((n) => n.title === 'أُلغي حجز لعدم الرد'), 'hall was not told');
  ok((await good('GET', '/api/admin/audit', { token: admin })).some((a) => a.action === 'booking.unanswered'), 'not in the audit log');
});
await check('a customer who cancels after paying is owed the deposit', async () => {
  const b = await good('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: SAT, periodId: period.id, ...person } });
  await good('POST', `/api/bookings/${b.id}/receipt`, { token: B, json: { reference: '90' } });
  const gone = await good('POST', `/api/bookings/${b.id}/cancel`, { token: B });
  eq(gone.refundDue, true, 'refund due');
  await good('POST', `/api/owner/bookings/${b.id}/refunded`, { token: owner });
});

console.log('\nUnpaid holds');
await check('a lapsed hold stops blocking at once, and the next customer can take the day', async () => {
  const mine = (await good('GET', '/api/bookings', { token: C })).find((b) => b.date === WED);
  await db.prepare('UPDATE bookings SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, mine.id).run();
  eq((await good('GET', `/api/halls/${hall.id}/availability?from=${WED}&to=${WED}`))[0].state, 'free', 'calendar before any clean-up ran');
  await refused('POST', `/api/bookings/${mine.id}/receipt`, { token: C, json: { reference: '1' } }, 409, 'EXPIRED');
  const taken = await good('POST', '/api/bookings', { token: A, json: { hallId: hall.id, date: WED, periodId: period.id, ...person } });
  eq(taken.status, 'tentative', 'new booking');
  eq((await good('GET', `/api/bookings/${mine.id}`, { token: C })).status, 'expired', 'old booking');
  await good('POST', `/api/bookings/${taken.id}/cancel`, { token: A });
});

console.log('\nHall owner tools');
await check('a phone booking typed in by the hall takes the slot like any other', async () => {
  const b = await good('POST', `/api/owner/halls/${hall.id}/bookings`, { token: owner, json: { date: SAT, periodId: period.id, customerName: 'زبون هاتفي', customerPhone: '0925551234', status: 'confirmed' } });
  eq(b.status, 'confirmed', 'status');
  eq(b.source, 'manual', 'source');
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: SAT, periodId: period.id, ...person } }, 409, 'SLOT_TAKEN');
  await refused('POST', `/api/owner/halls/${hall.id}/bookings`, { token: A, json: { date: SUN, periodId: period.id, customerName: 'x y z', customerPhone: '0925551234' } }, 404, 'NOT_FOUND');
});
await check('a day with a live booking cannot be closed; a free day can, and then refuses bookings', async () => {
  await refused('POST', `/api/owner/halls/${hall.id}/blocks`, { token: owner, json: { date: SAT, blocked: true } }, 409, 'HAS_BOOKING');
  await good('POST', `/api/owner/halls/${hall.id}/blocks`, { token: owner, json: { date: SUN, blocked: true, reason: 'صيانة' } });
  eq((await good('GET', `/api/halls/${hall.id}/availability?from=${SUN}&to=${SUN}`))[0].state, 'blocked', 'calendar');
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: SUN, periodId: period.id, ...person } }, 409, 'SLOT_TAKEN');
  await good('POST', `/api/owner/halls/${hall.id}/blocks`, { token: owner, json: { date: SUN, blocked: false } });
  eq((await good('GET', `/api/halls/${hall.id}/availability?from=${SUN}&to=${SUN}`))[0].state, 'free', 'reopened');
});
await check('the owner renames the period, changes its hours and prices, and adds a second one', async () => {
  const saved = await good('PATCH', `/api/owner/halls/${hall.id}`, {
    token: owner,
    json: {
      periods: [
        { id: period.id, name: 'سهرة', from: 1080, to: 0, price: 6000, specialPrice: 7000 },
        { name: 'نهاري', from: 720, to: 1020, price: 3000, specialPrice: 3500 },
      ],
    },
  });
  eq(saved.periods.length, 2, 'periods');
  eq(saved.periods[0].name, 'سهرة', 'renamed');
  eq(saved.periods[0].from, 1080, 'hours');
  const day = (await good('GET', `/api/halls/${hall.id}/availability?from=${SUN}&to=${SUN}`))[0];
  eq(day.state, 'free', 'both free');
  eq(Object.keys(day.periods).length, 2, 'two period states');
  eq((await good('GET', `/api/bookings/${bookingA.id}`, { token: A })).slotLabel, 'يوم كامل', 'an old booking keeps the name it was sold under');
});
await check('the owner chooses which weekdays carry the special price', async () => {
  await good('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { specialDays: [6] } });
  const day = await good('POST', `/api/owner/halls/${hall.id}/bookings`, { token: owner, json: { date: nextDow(6, 23), periodId: period.id, customerName: 'سبت خاص', customerPhone: '0925551234' } });
  eq(day.price, 7000, 'Saturday is special now');
  const thu = await good('POST', `/api/owner/halls/${hall.id}/bookings`, { token: owner, json: { date: nextDow(4, 23), periodId: period.id, customerName: 'خميس عادي', customerPhone: '0925551234' } });
  eq(thu.price, 6000, 'Thursday is ordinary now');
});
await check('retiring the last period of a visible hall is refused; hiding the hall first is allowed', async () => {
  await refused('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { periods: [] } }, 400, 'NO_PERIODS');
});
await check('an owner changes their own hall only, and cannot feature it or change its plan', async () => {
  const saved = await good('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { deposit: 1200, accent: 'emerald', notes: 'الدخول من البوابة الشرقية', featured: true, plan: 'yearly', name: 'اسم مسروق' } });
  eq(saved.deposit, 1200, 'deposit');
  eq(saved.accent, 'emerald', 'accent');
  eq(saved.featured, false, 'featured ignored');
  eq(saved.plan, 'trial', 'plan ignored');
  eq(saved.name, 'صالة الاختبار', 'name ignored');
  await refused('PATCH', `/api/owner/halls/${hall.id}`, { token: otherOwner, json: { deposit: 1 } }, 404, 'NOT_FOUND');
  await refused('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { accent: 'neon' } }, 400, 'BAD_INPUT');
});
await check('the owner adds a gallery photo; anyone can load it; the owner can remove it', async () => {
  const photo = await good('POST', `/api/owner/halls/${hall.id}/photos`, { token: owner, bytes: jpeg, type: 'image/jpeg' });
  const page = await good('GET', `/api/halls/${hall.id}`);
  eq(page.photos[0].url, photo.url, 'on the public page');
  const file = await api('GET', photo.url);
  eq(file.status, 200, 'file status');
  eq(file.headers.get('content-type'), 'image/jpeg', 'type');
  await refused('POST', `/api/owner/halls/${hall.id}/photos`, { token: A, bytes: jpeg, type: 'image/jpeg' }, 404, 'NOT_FOUND');
  await good('DELETE', `/api/owner/halls/${hall.id}/photos/${photo.id}`, { token: owner });
  eq((await good('GET', `/api/halls/${hall.id}`)).photos.length, 0, 'removed');
  eq((await api('GET', photo.url)).status, 404, 'file gone');
});
await check('the hall\'s logo: one picture the owner replaces or removes, shown to anyone, behind its switch', async () => {
  eq((await good('GET', `/api/halls/${hall.id}`)).logo, null, 'none at first');
  await refused('POST', `/api/owner/halls/${hall.id}/logo`, { token: A, bytes: jpeg, type: 'image/jpeg' }, 404, 'NOT_FOUND');
  await refused('POST', `/api/owner/halls/${hall.id}/logo`, { token: owner, bytes: jpeg, type: 'image/gif' }, 415, 'BAD_IMAGE');
  const first = await good('POST', `/api/owner/halls/${hall.id}/logo`, { token: owner, bytes: jpeg, type: 'image/png' });
  ok(/^\/files\/halls\/.+\/logo-/.test(first.logo), 'stored with the hall\'s files');
  eq((await good('GET', `/api/halls/${hall.id}`)).logo, first.logo, 'on the public page');
  eq((await api('GET', first.logo)).headers.get('content-type'), 'image/png', 'served');
  const second = await good('POST', `/api/owner/halls/${hall.id}/logo`, { token: owner, bytes: jpeg, type: 'image/jpeg' });
  ok(second.logo !== first.logo, 'replaced');
  eq((await api('GET', first.logo)).status, 404, 'the old file is gone');
  await good('PATCH', `/api/admin/halls/${hall.id}`, { token: admin, json: { features: { hallLogo: false } } });
  eq((await good('GET', `/api/halls/${hall.id}`)).logo, null, 'hidden while switched off');
  await refused('POST', `/api/owner/halls/${hall.id}/logo`, { token: owner, bytes: jpeg, type: 'image/png' }, 403, 'NOT_ALLOWED');
  await good('PATCH', `/api/admin/halls/${hall.id}`, { token: admin, json: { features: { hallLogo: true } } });
  eq((await good('GET', `/api/halls/${hall.id}`)).logo, second.logo, 'back when switched on');
  eq((await good('DELETE', `/api/owner/halls/${hall.id}/logo`, { token: owner })).logo, null, 'removed');
  eq((await good('GET', `/api/halls/${hall.id}`)).logo, null, 'gone from the page');
  eq((await api('GET', second.logo)).status, 404, 'its file too');
});
await check('a hidden hall disappears for customers but its owner can still open it', async () => {
  await good('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { published: false } });
  eq((await good('GET', '/api/halls?city=misrata')).length, 1, 'public list');
  await refused('GET', `/api/halls/${hall.id}`, { token: A }, 404, 'NOT_FOUND');
  await good('GET', `/api/halls/${hall.id}`, { token: owner });
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall.id, date: SUN, periodId: period.id, ...person } }, 404, 'NOT_FOUND');
  await good('PATCH', `/api/owner/halls/${hall.id}`, { token: owner, json: { published: true } });
});

console.log('\nBooking by the hour');
let hourly;
await check('a customer books a stretch of hours; the price is hours × rate', async () => {
  hourly = await good('POST', '/api/bookings', { token: A, json: { hallId: hall2.id, date: THU, from: 1080, to: 1320, ...person } });
  eq(hourly.price, 4 * 700, 'Thursday rate');
  eq(hourly.from, 1080, 'from');
  eq(hourly.to, 1320, 'to');
  const mon = await good('POST', `/api/owner/halls/${hall2.id}/bookings`, { token: otherOwner, json: { date: MON, from: 600, to: 780, customerName: 'ثلاث ساعات', customerPhone: '0925551234' } });
  eq(mon.price, 3 * 500, 'weekday rate');
});
await check('the deposit is never more than the rent itself', async () => {
  // 3 hours at 500 is 1,500; with a deposit of 2,000 the whole rent is the deposit.
  await good('PATCH', `/api/owner/halls/${hall2.id}`, { token: otherOwner, json: { deposit: 2000 } });
  const short = await good('POST', `/api/owner/halls/${hall2.id}/bookings`, { token: otherOwner, json: { date: TUE, from: 600, to: 780, customerName: 'حجز قصير', customerPhone: '0925551234' } });
  eq(short.price, 1500, 'price');
  eq(short.deposit, 1500, 'deposit capped at the price');
  await good('POST', `/api/owner/bookings/${short.id}/decision`, { token: otherOwner, json: { decision: 'cancel' } });
  await good('PATCH', `/api/owner/halls/${hall2.id}`, { token: otherOwner, json: { deposit: 500 } });
});
await check('overlapping hours are refused; touching hours are fine', async () => {
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall2.id, date: THU, from: 1200, to: 1380, ...person } }, 409, 'SLOT_TAKEN');
  await refused('POST', '/api/bookings', { token: B, json: { hallId: hall2.id, date: THU, from: 960, to: 1140, ...person } }, 409, 'SLOT_TAKEN');
  const before = await good('POST', '/api/bookings', { token: B, json: { hallId: hall2.id, date: THU, from: 840, to: 1080, ...person } });
  eq(before.status, 'tentative', 'the stretch right before');
});
await check('too short, outside opening hours, or not on the hour: refused', async () => {
  await refused('POST', '/api/bookings', { token: C, json: { hallId: hall2.id, date: THU, from: 1320, to: 1440, ...person } }, 400, 'TOO_SHORT');
  await refused('POST', '/api/bookings', { token: C, json: { hallId: hall2.id, date: TUE, from: 480, to: 720, ...person } }, 400, 'BAD_HOURS');
  await refused('POST', '/api/bookings', { token: C, json: { hallId: hall2.id, date: TUE, from: 630, to: 870, ...person } }, 400, 'BAD_HOURS');
});
await check('the hourly calendar lists the taken stretches and whether a bookable gap is left', async () => {
  const [day] = await good('GET', `/api/halls/${hall2.id}/availability?from=${THU}&to=${THU}`);
  eq(day.busy.length, 2, 'stretches');
  eq(day.busy[0].from, 840, 'first from');
  eq(day.busy[1].to, 1320, 'second to');
  eq(day.state, 'partial', '10:00–14:00 is still bookable');
  await good('POST', `/api/owner/halls/${hall2.id}/bookings`, { token: otherOwner, json: { date: THU, from: 600, to: 840, customerName: 'يملأ الصباح', customerPhone: '0925551234' } });
  const [full] = await good('GET', `/api/halls/${hall2.id}/availability?from=${THU}&to=${THU}`);
  ok(full.state === 'tentative' || full.state === 'booked', `only 2 hours are left, below the 3-hour minimum, yet state is ${full.state}`);
});
await check('the free-halls count per date matches the calendars', async () => {
  const counts = await good('GET', `/api/free-counts?city=misrata&dates=${THU},${SUN}`);
  eq(counts[THU], 0, 'Thursday: both taken');
  eq(counts[SUN], 2, 'Sunday: both free');
  const list = await good('GET', `/api/halls?city=misrata&date=${SUN}`);
  ok(list.every((h) => h.freeOnDate === true), 'freeOnDate');
});

console.log('\nFavourites, devices, ratings');
await check('favourites toggle per account', async () => {
  eq((await good('POST', `/api/favorites/${hall.id}`, { token: A })).length, 1, 'added');
  eq((await good('GET', '/api/favorites', { token: B })).length, 0, 'someone else');
  eq((await good('POST', `/api/favorites/${hall.id}`, { token: A })).length, 0, 'removed');
});
await check('app installs are counted, signed in or not', async () => {
  await good('POST', '/api/devices', { json: { installId: 'install-0001', platform: 'android', appVersion: '0.2.0' } });
  await good('POST', '/api/devices', { json: { installId: 'install-0001', platform: 'android', appVersion: '0.2.0' } });
  await good('POST', '/api/devices', { token: A, json: { installId: 'install-0002', platform: 'android', appVersion: '0.2.0' } });
  const o = await good('GET', '/api/admin/overview', { token: admin });
  eq(o.devices.total, 2, 'devices');
  eq(o.devices.notSignedIn, 1, 'not signed in');
});
await check('a hall can be rated only after the event, and the average follows', async () => {
  await refused('POST', `/api/bookings/${bookingA.id}/rate`, { token: A, json: { stars: 5 } }, 409, 'STATE');
  await db.prepare("UPDATE bookings SET date = '2026-01-01' WHERE id = ?").bind(bookingA.id).run();
  await good('POST', `/api/bookings/${bookingA.id}/rate`, { token: A, json: { stars: 3 } });
  await good('POST', `/api/bookings/${bookingA.id}/rate`, { token: A, json: { stars: 5 } });
  const page = await good('GET', `/api/halls/${hall.id}`);
  eq(page.rating, 5, 'rating');
  eq(page.ratingCount, 1, 'count');
});

console.log('\nDashboard');
await check('the dashboard lists accounts with their e-mail and the halls they manage', async () => {
  const { users } = await good('GET', '/api/admin/users', { token: admin });
  eq(users.length, 6, 'accounts');
  const o = users.find((u) => u.email === 'owner@example.com');
  eq(o.halls, 'صالة الاختبار', 'owner halls');
  eq((await good('GET', '/api/admin/users?q=b%40example', { token: admin })).users.length, 1, 'search');
});
await check('the dashboard lists every hall with its owners and booking figures', async () => {
  const halls = await good('GET', '/api/admin/halls', { token: admin });
  const h = halls.find((x) => x.id === hall.id);
  eq(h.members[0].email, 'owner@example.com', 'owner');
  ok(h.stats.confirmed >= 3, 'confirmed count');
  eq(h.phone, '0910000001', 'admin sees the phone');
});
await check('the dashboard filters bookings by hall and status', async () => {
  const all = await good('GET', `/api/admin/bookings?hall=${hall2.id}`, { token: admin });
  ok(all.bookings.every((b) => b.hallName === 'صالة الساعات'), 'hall filter');
  const confirmed = await good('GET', '/api/admin/bookings?status=confirmed', { token: admin });
  ok(confirmed.bookings.length > 0 && confirmed.bookings.every((b) => b.status === 'confirmed'), 'status filter');
});
await check('the admin sets a hall’s plan and features it', async () => {
  const saved = await good('PATCH', `/api/admin/halls/${hall.id}`, { token: admin, json: { featured: true, plan: 'monthly', planUntil: '2027-01-31', commissionPct: 5 } });
  eq(saved.featured, true, 'featured');
  eq(saved.plan, 'monthly', 'plan');
});
await check('a suspended hall drops out of what customers see', async () => {
  await good('PATCH', `/api/admin/halls/${hall2.id}`, { token: admin, json: { plan: 'suspended' } });
  eq((await good('GET', '/api/halls?city=misrata')).length, 1, 'public list');
  await good('PATCH', `/api/admin/halls/${hall2.id}`, { token: admin, json: { plan: 'trial' } });
});
await check('a hall with bookings cannot be deleted; an empty one can', async () => {
  await refused('DELETE', `/api/admin/halls/${hall.id}`, { token: admin }, 409, 'HAS_BOOKINGS');
  const empty = await good('POST', '/api/admin/halls', { token: admin, json: { name: 'صالة فارغة' } });
  await good('DELETE', `/api/admin/halls/${empty.id}`, { token: admin });
});
await check('removing an owner takes the hall away from that account', async () => {
  await good('DELETE', `/api/admin/halls/${hall2.id}/members/${await idOf(otherOwner)}`, { token: admin });
  eq((await good('GET', '/api/me', { token: otherOwner })).hallIds.length, 0, 'hall ids');
  await refused('GET', `/api/owner/halls/${hall2.id}/bookings`, { token: otherOwner }, 404, 'NOT_FOUND');
});
await check('blocking an account signs it out everywhere; an admin cannot block or demote themselves', async () => {
  const cId = await idOf(C);
  await good('PATCH', `/api/admin/users/${cId}`, { token: admin, json: { blocked: true } });
  eq(await good('GET', '/api/me', { token: C }), null, 'session gone');
  await refused('POST', '/api/auth/dev', { json: { email: 'c@example.com' } }, 403, 'BLOCKED');
  const me = await idOf(admin);
  await refused('PATCH', `/api/admin/users/${me}`, { token: admin, json: { blocked: true } }, 409, 'SELF');
  await refused('PATCH', `/api/admin/users/${me}`, { token: admin, json: { role: 'customer' } }, 409, 'SELF');
  await refused('PATCH', `/api/admin/users/${cId}`, { token: A, json: { role: 'admin' } }, 403, 'FORBIDDEN');
});

console.log('\nAccounts');
await check('profile edits validate the phone number', async () => {
  await refused('PATCH', '/api/me', { token: A, json: { phone: '123' } }, 400, 'BAD_PHONE');
  eq((await good('PATCH', '/api/me', { token: A, json: { name: 'أحمد', phone: '092-5550000' } })).phone, '0925550000', 'normalised');
});
await check('signing out ends the session', async () => {
  const t = await login('temp@example.com');
  await good('POST', '/api/auth/logout', { token: t });
  eq(await good('GET', '/api/me', { token: t }), null, 'me');
});
await check('deleting an account removes personal data, frees held dates, keeps confirmed bookings detached', async () => {
  const hold = await good('POST', '/api/bookings', { token: A, json: { hallId: hall.id, date: SUN, periodId: period.id, ...person } });
  const aId = await idOf(A);
  await good('DELETE', '/api/me', { token: A });
  eq(await good('GET', '/api/me', { token: A }), null, 'session');
  eq((await db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').bind(aId).first()).n, 0, 'user row');
  eq((await db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE user_id = ?').bind(aId).first()).n, 0, 'bookings still linked');
  eq((await db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE id = ?').bind(hold.id).first()).n, 0, 'unpaid hold removed');
  const kept = await db.prepare('SELECT status, user_id FROM bookings WHERE id = ?').bind(bookingA.id).first();
  eq(kept.status, 'confirmed', 'confirmed booking kept');
  eq(kept.user_id, null, 'detached');
  eq((await good('GET', `/api/halls/${hall.id}/availability?from=${SUN}&to=${SUN}`))[0].periods[period.id], 'free', 'held date freed');
});

console.log('\nGoogle sign-in');
await check('a genuine Google token for our app signs the user in and creates the account', async () => {
  const r = await good('POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-1', email: 'Real.User@gmail.com', name: 'مستخدم حقيقي' }) } });
  eq(r.user.email, 'real.user@gmail.com', 'email');
  eq(r.user.role, 'customer', 'role');
  eq((await good('GET', '/api/me', { token: r.token })).name, 'مستخدم حقيقي', 'session works');
  const again = await good('POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-1', email: 'real.user@gmail.com', name: 'مستخدم حقيقي' }) } });
  eq(again.user.id, r.user.id, 'same account on the second sign-in');
});
await check('a token issued for another app is refused', async () => {
  await refused('POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-2', email: 'x@gmail.com', aud: 'someone-else.apps.googleusercontent.com' }) } }, 401, 'BAD_TOKEN');
});
await check('expired, forged and tampered tokens are refused', async () => {
  await refused('POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-3', exp: Math.floor(Date.now() / 1000) - 60 }) } }, 401, 'BAD_TOKEN');
  const { privateKey: stranger } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  await refused('POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-4' }, { key: stranger }) } }, 401, 'BAD_TOKEN');
  const real = googleToken({ sub: 'g-5', email: 'victim@gmail.com' }).split('.');
  const swapped = `${real[0]}.${b64({ iss: 'https://accounts.google.com', aud: GOOGLE_AUD, exp: 9999999999, sub: 'admin', email: 'admin@example.com', email_verified: true })}.${real[2]}`;
  await refused('POST', '/api/auth/google', { json: { idToken: swapped } }, 401, 'BAD_TOKEN');
  await refused('POST', '/api/auth/google', { json: { idToken: 'not-a-token' } }, 401, 'BAD_TOKEN');
});
await check('an unverified Google e-mail never grants the admin role', async () => {
  const r = await good('POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-6', email: 'admin@example.com', email_verified: false }) } });
  eq(r.user.email, null, 'unverified e-mail is not stored');
  eq(r.user.role, 'customer', 'role');
});

console.log('\nGoogle sign-in through the browser');
const challengeOf = (verifier) => createHash('sha256').update(verifier).digest('base64url');
const VERIFIER = 'the-app-keeps-this-secret-to-itself-0123456789';
/** Runs steps 1 and 2 and returns the address the browser is finally sent to. */
async function browserFlow({ returnTo = 'farahna://auth', verifier = VERIFIER, claims = {}, tamperNonce = false } = {}) {
  const start = await api('GET', `/api/auth/google/start?challenge=${challengeOf(verifier)}&return=${encodeURIComponent(returnTo)}`);
  if (start.status !== 302) return { start };
  const google = new URL(start.headers.get('location'));
  const nonce = tamperNonce ? 'someone-elses-nonce' : google.searchParams.get('nonce');
  const back = await api('POST', '/api/auth/google/callback', {
    form: { state: google.searchParams.get('state'), id_token: googleToken({ sub: 'g-browser', email: 'browser.user@gmail.com', name: 'داخل من المتصفح', nonce, ...claims }) },
  });
  return { start, google, back, location: back.headers.get('location') };
}
await check('the app is sent to Google with our client id, our callback, and a one-time state and nonce', async () => {
  const { start, google } = await browserFlow();
  eq(start.status, 302, 'status');
  eq(google.origin + google.pathname, 'https://accounts.google.com/o/oauth2/v2/auth', 'where');
  eq(google.searchParams.get('client_id'), GOOGLE_AUD, 'client id');
  eq(google.searchParams.get('redirect_uri'), 'http://farahna.test/api/auth/google/callback', 'callback');
  eq(google.searchParams.get('response_type'), 'id_token', 'response type');
  ok(google.searchParams.get('state').length > 20 && google.searchParams.get('nonce').length > 20, 'state and nonce');
});
await check('after Google answers, the app gets a one-time code and trades it for a session', async () => {
  const { back, location } = await browserFlow();
  eq(back.status, 303, 'status');
  ok(location.startsWith('farahna://auth?code='), `sent to ${location}`);
  const code = new URL(location).searchParams.get('code');
  const r = await good('POST', '/api/auth/exchange', { json: { code, verifier: VERIFIER } });
  eq(r.user.email, 'browser.user@gmail.com', 'email');
  eq((await good('GET', '/api/me', { token: r.token })).name, 'داخل من المتصفح', 'session works');
  await refused('POST', '/api/auth/exchange', { json: { code, verifier: VERIFIER } }, 400, 'BAD_CODE');
});
await check('a stolen code is useless without the secret of the app that started the sign-in, and is burned', async () => {
  const { location } = await browserFlow();
  const code = new URL(location).searchParams.get('code');
  await refused('POST', '/api/auth/exchange', { json: { code, verifier: 'a-guess-by-another-app' } }, 400, 'BAD_CODE');
  await refused('POST', '/api/auth/exchange', { json: { code, verifier: VERIFIER } }, 400, 'BAD_CODE');
});
await check('a Google token that is not the answer to this sign-in is refused', async () => {
  const { back, location } = await browserFlow({ tamperNonce: true });
  eq(back.status, 400, 'status');
  eq(location, null, 'no redirect');
  const other = await api('POST', '/api/auth/google/callback', { form: { state: 'made-up-state', id_token: googleToken({ sub: 'g-x' }) } });
  eq(other.status, 400, 'unknown state');
});
await check('the browser can only be sent back to the app or to this site', async () => {
  for (const bad of ['https://evil.example/steal', '//evil.example', 'otherapp://auth', 'farahna://auth.evil']) {
    const { start } = await browserFlow({ returnTo: bad });
    eq(start.status, 400, `return=${bad}`);
  }
  const { location } = await browserFlow({ returnTo: '/' });
  ok(location.startsWith('/?code='), `dashboard return was ${location}`);
});
await check('a blocked account cannot come back in through the browser', async () => {
  const { location } = await browserFlow({ claims: { sub: 'g-blocked', email: 'blocked@gmail.com' } });
  const r = await good('POST', '/api/auth/exchange', { json: { code: new URL(location).searchParams.get('code'), verifier: VERIFIER } });
  await good('PATCH', `/api/admin/users/${r.user.id}`, { token: admin, json: { blocked: true } });
  const again = await browserFlow({ claims: { sub: 'g-blocked', email: 'blocked@gmail.com' } });
  eq(again.back.status, 400, 'refused at the callback');
});
await check('the server says whether Google sign-in is available', async () => {
  eq((await good('GET', '/api/config')).googleReady, true, 'configured server');
});

console.log('\nPhone notifications and the ring');
await check('nothing was pushed while no phone had registered for notifications', async () => {
  eq(fcm.sent.length, 0, 'messages so far');
});
const ringOwner = await login('ring.owner@example.com', 'صاحب الرنّة');
const ringCustomer = await login('ring.customer@example.com', 'زبون الرنّة');
let ringHall;
let ringBooking;
await check('a receipt rings the hall’s phones on the loud channel; a dead phone is dropped', async () => {
  ringHall = await good('POST', '/api/admin/halls', { token: admin, json: { name: 'صالة الرنّة' } });
  ringHall = await good('PATCH', `/api/admin/halls/${ringHall.id}`, {
    token: admin,
    json: { deposit: 500, capacity: 300, phone: '0910000009', workFrom: 0, workTo: 1440, periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 4000, specialPrice: 5000 }], payments: [{ kind: 'bank', provider: 'مصرف', holder: 'الصالة', number: '1' }], published: true },
  });
  await good('POST', `/api/admin/halls/${ringHall.id}/members`, { token: admin, json: { userId: await idOf(ringOwner) } });
  await good('POST', '/api/devices', { token: ringOwner, json: { installId: 'owner-install-1', platform: 'android', appVersion: '0.2.0', pushToken: 'owner-phone' } });
  await good('POST', '/api/devices', { token: ringOwner, json: { installId: 'owner-install-2', platform: 'android', appVersion: '0.2.0', pushToken: 'dead-token' } });
  await good('POST', '/api/devices', { token: ringCustomer, json: { installId: 'customer-install', platform: 'android', appVersion: '0.2.0', pushToken: 'customer-phone' } });
  fcm.sent.length = 0;
  ringBooking = await good('POST', '/api/bookings', { token: ringCustomer, json: { hallId: ringHall.id, date: MON, periodId: ringHall.periods[0].id, ...person } });
  eq(fcm.sent.filter((m) => m.token === 'owner-phone' && m.data.kind === 'info').length, 1, 'quiet notice about the new hold');
  await good('POST', `/api/bookings/${ringBooking.id}/receipt`, { token: ringCustomer, json: { reference: '4242' } });
  const ring = fcm.sent.find((m) => m.data.kind === 'ring');
  ok(ring, 'no ring was sent');
  eq(ring.token, 'owner-phone', 'to whom');
  eq(ring.android.notification.channel_id, 'ring', 'channel');
  eq(ring.android.priority, 'HIGH', 'priority');
  eq(ring.data.bookingId, ringBooking.id, 'booking id');
  eq((await db.prepare("SELECT push_token FROM devices WHERE install_id = 'owner-install-2'").first()).push_token, null, 'dead phone forgotten');
  eq(fcm.badAuth, 0, 'the server signed in to Google correctly');
});
await check('the ring repeats every minute while the request waits', async () => {
  const worker = await mf.getWorker();
  const before = fcm.sent.filter((m) => m.data.kind === 'ring').length;
  await worker.scheduled({ cron: '* * * * *' });
  await worker.scheduled({ cron: '* * * * *' });
  eq(fcm.sent.filter((m) => m.data.kind === 'ring').length, before + 2, 'rings');
  eq(fcm.tokenRequests, 1, 'the Google access token is reused, not fetched for every message');
});
await check('outside the hall’s working hours its phones stay quiet', async () => {
  const nowMin = tripoli().getUTCHours() * 60 + tripoli().getUTCMinutes();
  const from = (nowMin + 120) % 1440;
  await good('PATCH', `/api/owner/halls/${ringHall.id}`, { token: ringOwner, json: { workFrom: from, workTo: (from + 240) % 1440 } });
  const before = fcm.sent.length;
  await (await mf.getWorker()).scheduled({ cron: '* * * * *' });
  eq(fcm.sent.length, before, 'messages');
  await good('PATCH', `/api/owner/halls/${ringHall.id}`, { token: ringOwner, json: { workFrom: 0, workTo: 1440 } });
});
await check('once the hall answers, the customer’s phone is told and the ringing stops', async () => {
  fcm.sent.length = 0;
  await good('POST', `/api/owner/bookings/${ringBooking.id}/decision`, { token: ringOwner, json: { decision: 'confirm' } });
  const told = fcm.sent.find((m) => m.token === 'customer-phone');
  ok(told && told.notification.title === 'تم تأكيد حجزك', 'customer was not pushed');
  eq(told.android.notification.channel_id, 'default', 'channel');
  fcm.sent.length = 0;
  await (await mf.getWorker()).scheduled({ cron: '* * * * *' });
  eq(fcm.sent.length, 0, 'rings after the answer');
});

console.log('\nAfter the security review');
/** A hall customers can see and book, managed by the given account. */
async function openHall(name, ownerToken) {
  let h = await good('POST', '/api/admin/halls', { token: admin, json: { name } });
  h = await good('PATCH', `/api/admin/halls/${h.id}`, {
    token: admin,
    json: { deposit: 500, capacity: 300, phone: '0910000009', periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 4000, specialPrice: 5000 }], payments: [{ kind: 'bank', provider: 'مصرف', holder: 'الصالة', number: '1' }], published: true },
  });
  if (ownerToken) await good('POST', `/api/admin/halls/${h.id}/members`, { token: admin, json: { userId: await idOf(ownerToken) } });
  return h;
}
const hold = (token, h, date) => good('POST', '/api/bookings', { token, json: { hallId: h.id, date, periodId: h.periods[0].id, ...person } });

await check('a sign-in can only return to the app link or the dashboard, spelled exactly', async () => {
  for (const bad of ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '/%09/evil.example', '/admin', '/?x=1', ' /', '/ ', 'farahna://auth/', 'farahna://auth?x=1', 'FARAHNA://auth', '/\\evil.example', '/@evil.example', '/.evil.example', 'farahna://auth\t']) {
    const { start } = await browserFlow({ returnTo: bad });
    eq(start.status, 400, `return=${JSON.stringify(bad)}`);
  }
});
await check('a code tried without its secret is burned as well', async () => {
  const { location } = await browserFlow({ claims: { sub: 'g-burn', email: 'burn@gmail.com' } });
  const code = new URL(location).searchParams.get('code');
  await refused('POST', '/api/auth/exchange', { json: { code } }, 400, 'BAD_CODE');
  await refused('POST', '/api/auth/exchange', { json: { code, verifier: VERIFIER } }, 400, 'BAD_CODE');
});

const sOwner = await login('s.owner@example.com', 'مدير الصالة الموقوفة');
const sCustomer = await login('s.customer@example.com', 'زبون قديم');
const sStranger = await login('s.stranger@example.com', 'زبون جديد');
let sHall;
await check('a hall the admin suspends is closed to customers by every door, not only the list', async () => {
  sHall = await openHall('صالة ستُوقف', sOwner);
  const held = await hold(sCustomer, sHall, TUE);
  await good('POST', `/api/favorites/${sHall.id}`, { token: sCustomer });
  await good('PATCH', `/api/admin/halls/${sHall.id}`, { token: admin, json: { plan: 'suspended' } });
  eq((await api('GET', `/api/halls/${sHall.id}`)).status, 404, 'page');
  eq((await api('GET', `/api/halls/${sHall.id}/availability?from=${TUE < WED ? TUE : WED}&to=${TUE < WED ? WED : TUE}`)).status, 404, 'calendar');
  await refused('POST', '/api/bookings', { token: sStranger, json: { hallId: sHall.id, date: WED, periodId: sHall.periods[0].id, ...person } }, 404, 'NOT_FOUND');
  await refused('POST', `/api/halls/${sHall.id}/contact`, { token: sStranger, json: {} }, 404, 'NOT_FOUND');
  await refused('POST', `/api/favorites/${sHall.id}`, { token: sStranger }, 404, 'NOT_FOUND');
  // Its own staff still reach it, and a customer keeps what they already have.
  eq((await api('GET', `/api/halls/${sHall.id}`, { token: sOwner })).status, 200, 'staff');
  eq((await good('GET', `/api/bookings/${held.id}`, { token: sCustomer })).payments.length, 0, 'no account to pay into while it is off');
  await refused('POST', `/api/bookings/${held.id}/receipt`, { token: sCustomer, json: { reference: '1' } }, 409, 'HALL_CLOSED');
  ok((await good('POST', `/api/halls/${sHall.id}/contact`, { token: sCustomer, json: {} })).phone, 'someone with a booking there may still call');
  eq((await good('POST', `/api/favorites/${sHall.id}`, { token: sCustomer })).includes(sHall.id), false, 'taking it off the list still works');
  await good('PATCH', `/api/admin/halls/${sHall.id}`, { token: admin, json: { plan: 'trial' } });
  eq((await api('GET', `/api/halls/${sHall.id}`)).status, 200, 'back');
  eq((await good('GET', `/api/bookings/${held.id}`, { token: sCustomer })).payments.length, 1, 'accounts shown again');
});
await check('a hidden hall keeps its calendar and its number to itself', async () => {
  await good('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json: { published: false } });
  eq((await api('GET', `/api/halls/${sHall.id}/availability?from=${TUE < WED ? TUE : WED}&to=${TUE < WED ? WED : TUE}`)).status, 404, 'calendar');
  await refused('POST', `/api/halls/${sHall.id}/contact`, { token: sStranger, json: {} }, 404, 'NOT_FOUND');
  await good('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json: { published: true } });
});
await check('a phone number is refused in any text customers read; prices, dates and times are not', async () => {
  const patch = (json) => api('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json });
  for (const about of ['للحجز اتصل على 0910000001', 'واتساب ٠٩١٠٠٠٠٠٠١', 'هاتف 091-000 00 01', 'رقمنا +218 91 000 0001', 'أرضي 051 261 2345', 'اتصل 910000001']) {
    eq((await patch({ about })).data?.error?.code, 'PHONE_IN_TEXT', about);
  }
  eq((await patch({ notes: 'جوال 0 9 2 1 2 3 4 5 6 7' })).data?.error?.code, 'PHONE_IN_TEXT', 'notes');
  eq((await patch({ periods: [{ name: 'اتصل 0921234567', from: 840, to: 0, price: 4000 }] })).data?.error?.code, 'PHONE_IN_TEXT', 'period name');
  const fine = 'السعر من 9500 - 11500 د.ل، والسعة 1200 ضيف. مغلق من 2026-12-10 إلى 10/12/2027، والدوام 10:00-22:00.';
  eq((await patch({ about: fine })).status, 200, 'ordinary numbers');
});
await check('working hours may cross midnight, but not be shorter than four hours', async () => {
  await refused('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json: { workFrom: 600, workTo: 839 } }, 400, 'SHORT_HOURS');
  await refused('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json: { workFrom: 1380, workTo: 120 } }, 400, 'SHORT_HOURS');
  const h = await good('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json: { workFrom: 960, workTo: 120 } });
  eq(h.workFrom, 960, 'from');
  eq(h.workTo, 120, 'to, on the next day');
  eq((await good('PATCH', `/api/owner/halls/${sHall.id}`, { token: sOwner, json: { workFrom: 0, workTo: 1440 } })).workTo, 0, 'around the clock');
});

let paidHold;
await check('a corrected receipt does not restart the hall’s hour and does not ring again', async () => {
  paidHold = await hold(sStranger, sHall, WED);
  const first = await good('POST', `/api/bookings/${paidHold.id}/receipt`, { token: sStranger, json: { reference: '100' } });
  const rings = async () => (await good('GET', '/api/notices', { token: sOwner })).filter((n) => n.kind === 'ring' && n.bookingId === paidHold.id).length;
  eq(await rings(), 1, 'rang once');
  const again = await good('POST', `/api/bookings/${paidHold.id}/receipt`, { token: sStranger, json: { reference: '101' } });
  eq(again.respondBy, first.respondBy, 'the deadline did not move');
  eq(again.receipt.reference, '101', 'the correction is stored');
  eq(await rings(), 1, 'no second ring');
});
await check('a receipt photo has one place, replaced on re-upload, and a limit', async () => {
  const up = () => api('POST', `/api/bookings/${paidHold.id}/receipt-image`, { token: sStranger, bytes: jpeg, type: 'image/jpeg' });
  for (let i = 0; i < 5; i++) eq((await up()).status, 200, `upload ${i + 1}`);
  eq((await up()).data?.error?.code, 'TOO_MANY', 'the sixth');
  await refused('POST', `/api/bookings/${paidHold.id}/receipt`, { token: sStranger, json: { imageKey: `receipts/${bookingA.id}` } }, 400, 'BAD_IMAGE');
  const files = await (await mf.getKVNamespace('FILES')).list({ prefix: `receipts/${paidHold.id}` });
  eq(files.keys.length, 1, 'stored objects for this booking');
});
await check('a receipt can be a PDF, kept and served as one, and only to the hall', async () => {
  const payer = await login('s.pdf@example.com', 'زبون بملف');
  const b = await hold(payer, sHall, MON);
  const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
  const up = await good('POST', `/api/bookings/${b.id}/receipt-image`, { token: payer, bytes: pdf, type: 'application/pdf' });
  const sent = await good('POST', `/api/bookings/${b.id}/receipt`, { token: payer, json: { imageKey: up.key } });
  eq(sent.status, 'review', 'the PDF alone is enough');
  eq(sent.receipt.file, 'pdf', 'said to be a PDF');
  eq(sent.receipt.hasImage, true, 'older apps still see an attachment');
  const file = await api('GET', `/api/bookings/${b.id}/receipt-image`, { token: sOwner });
  eq(file.status, 200, 'the hall reads it');
  eq(file.headers.get('content-type'), 'application/pdf', 'type');
  ok((file.headers.get('content-disposition') ?? '').startsWith('attachment'), 'never shown as a page of the site');
  eq(new Uint8Array(file.data).length, pdf.length, 'bytes');
  eq((await api('GET', `/api/bookings/${b.id}/receipt-image`, { token: sStranger })).status, 404, 'stranger');
});
await check('the contact log records each customer once an hour, and only their own booking', async () => {
  const before = (await good('GET', `/api/owner/halls/${sHall.id}/contacts`, { token: sOwner })).length;
  const fresh = await login('s.caller@example.com', 'متصل');
  await good('POST', `/api/halls/${sHall.id}/contact`, { token: fresh, json: { kind: 'reveal', bookingId: paidHold.id } });
  await good('POST', `/api/halls/${sHall.id}/contact`, { token: fresh, json: { kind: 'reveal' } });
  await good('POST', `/api/halls/${sHall.id}/contact`, { token: fresh, json: { kind: 'call' } });
  eq((await good('GET', `/api/owner/halls/${sHall.id}/contacts`, { token: sOwner })).length, before + 2, 'one reveal and one call');
  const row = await db.prepare("SELECT booking_id FROM contact_events WHERE user_id = ? AND kind = 'reveal'").bind(await idOf(fresh)).first();
  eq(row.booking_id, null, 'a booking that is not theirs is not attached');
});
await check('a phone hears about an account only while it is signed in', async () => {
  const pushed = () => fcm.sent.filter((m) => m.token === 's-phone').length;
  const token = await login('s.phone@example.com', 'صاحب هاتف');
  await good('POST', '/api/devices', { token, json: { installId: 's-install-0001', platform: 'android', appVersion: '0.2.0', pushToken: 's-phone' } });
  // Without a session, an install's name alone changes nothing about who it belongs to.
  await good('POST', '/api/devices', { json: { installId: 's-install-0001', platform: 'android', appVersion: '0.2.0', pushToken: 'someone-elses-phone' } });
  eq((await db.prepare("SELECT push_token FROM devices WHERE install_id = 's-install-0001'").first()).push_token, 's-phone', 'token kept');
  const b1 = await hold(token, sHall, SAT);
  const before = pushed();
  await good('POST', `/api/owner/bookings/${b1.id}/decision`, { token: sOwner, json: { decision: 'confirm' } });
  eq(pushed(), before + 1, 'told while signed in');
  const b2 = await hold(token, sHall, SUN);
  await good('POST', '/api/auth/logout', { token });
  await good('POST', `/api/owner/bookings/${b2.id}/decision`, { token: sOwner, json: { decision: 'reject' } });
  eq(pushed(), before + 1, 'silent after signing out');
});
await check('a trial notification goes to one’s own phones, on either channel, and only so often', async () => {
  const token = await login('trial.phone@example.com', 'صاحب تجربة');
  await refused('POST', '/api/devices/test', { json: {} }, 401);
  eq((await good('POST', '/api/devices/test', { token, json: {} })).sent, 0, 'no phone yet');
  await good('POST', '/api/devices', { token, json: { installId: 'trial-install-1', platform: 'android', appVersion: '0.6.0', pushToken: 'trial-phone' } });
  fcm.sent.length = 0;
  eq((await good('POST', '/api/devices/test', { token, json: {} })).sent, 1, 'one phone');
  eq((await good('POST', '/api/devices/test', { token, json: { ring: true } })).sent, 1, 'the ring');
  eq(fcm.sent.map((m) => `${m.token}:${m.android.notification.channel_id}`).join(), 'trial-phone:default,trial-phone:ring', 'to whom, on which channel');
  for (let i = 0; i < 7; i++) await good('POST', '/api/devices/test', { token, json: {} });
  await refused('POST', '/api/devices/test', { token, json: {} }, 429, 'TOO_MANY');
});
await check('the dashboard says whether notifications can go out, without sending one', async () => {
  await refused('GET', '/api/admin/push', { token: sOwner }, 403, 'FORBIDDEN');
  fcm.sent.length = 0;
  const r = await good('GET', '/api/admin/push', { token: admin });
  eq(r.state, 'ready', 'state');
  ok(r.phones >= 1, 'phones that would be reached');
  ok(!JSON.stringify(r).includes('PRIVATE') && !JSON.stringify(r).includes('iam.gserviceaccount'), 'the key stays on the server');
  eq(fcm.sent.length, 0, 'nothing sent');
  fcm.refuse = true;
  eq((await good('GET', '/api/admin/push', { token: admin })).state, 'refused', 'the project does not allow it');
  fcm.refuse = false;
  const cut = JSON.parse(FCM_ACCOUNT);
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  for (const [key, state] of [
    [undefined, 'off'],
    ['{"type": "service_account", ', 'bad-key'],
    [JSON.stringify({ ...cut, private_key: cut.private_key.slice(0, 400) }), 'bad-key'],
    [JSON.stringify({ ...cut, private_key: other }), 'bad-key'],
  ]) {
    const rt = runtime({ DEV_LOGIN: 'true', ADMIN_EMAILS: 'admin@example.com', ...(key ? { FCM_SERVICE_ACCOUNT: key } : {}) });
    const rtDb = await rt.getD1Database('DB');
    await rtDb.batch(schema.map((stmt) => rtDb.prepare(stmt)));
    const { token } = (await call(rt, 'POST', '/api/auth/dev', { json: { email: 'admin@example.com' } })).data;
    eq((await call(rt, 'GET', '/api/admin/push', { token })).data.state, state, `state for ${String(key).slice(0, 12)}`);
    await rt.dispose();
  }
});
await check('deleting an account tells the hall about a deposit it now owes back', async () => {
  const leaver = await login('s.leaver@example.com', 'راحل');
  const b = await hold(leaver, sHall, THU);
  await good('POST', `/api/bookings/${b.id}/receipt`, { token: leaver, json: { reference: '77' } });
  await good('DELETE', '/api/me', { token: leaver });
  const kept = (await good('GET', `/api/owner/halls/${sHall.id}/bookings`, { token: sOwner })).find((x) => x.id === b.id);
  eq(kept.status, 'cancelled', 'status');
  eq(kept.refundDue, true, 'deposit owed back');
  eq(kept.customerPhone, '0912345678', 'the hall can still reach them');
  ok((await good('GET', '/api/notices', { token: sOwner })).some((n) => n.bookingId === b.id && n.title.includes('حذف الزبون حسابه')), 'the hall was not told');
  ok((await good('GET', '/api/admin/audit', { token: admin })).some((a) => a.action === 'booking.account_deleted' && a.target === b.id && a.actor === 'deleted' && a.email === 's.leaver@example.com'), 'audit');
});
await check('the only manager of a visible hall cannot vanish; a hall left with nobody is hidden', async () => {
  await refused('DELETE', '/api/me', { token: sOwner }, 409, 'SOLE_MANAGER');
  const r = await good('DELETE', `/api/admin/halls/${sHall.id}/members/${await idOf(sOwner)}`, { token: admin });
  eq(r.hidden, true, 'hidden');
  eq((await api('GET', `/api/halls/${sHall.id}`)).status, 404, 'gone for customers');
});
await check('an admin named in the server configuration cannot be demoted from the dashboard', async () => {
  // (Nobody can demote themselves, so a second admin, made by hand, tries.)
  const second = await login('s.admin2@example.com', 'مشرف ثانٍ');
  await good('PATCH', `/api/admin/users/${await idOf(second)}`, { token: admin, json: { role: 'admin' } });
  await refused('PATCH', `/api/admin/users/${await idOf(admin)}`, { token: second, json: { role: 'customer' } }, 409, 'ADMIN_BY_CONFIG');
  // The one made by hand can be: the list has no say over that account.
  await good('PATCH', `/api/admin/users/${await idOf(second)}`, { token: admin, json: { role: 'customer' } });
  const audit = await good('GET', '/api/admin/audit', { token: admin });
  ok(audit.some((a) => a.actor === 'account' && a.email === 'admin@example.com'), 'actors are named by e-mail');
  ok(audit.every((a) => a.actor !== 'system' || a.by === 'النظام'), 'the system is only ever the system');
});

console.log('\nSubscriptions, invites and amenities');
let pHall;
await check('a new hall saves with an empty deposit and capacity while hidden; a refusal names the field', async () => {
  pHall = await good('POST', '/api/admin/halls', { token: admin, json: { name: 'صالة الاشتراك' } });
  const saved = await good('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { deposit: 0, capacity: 0, holdHours: 24, hourly: { minHours: 0, price: '' } } });
  eq(saved.deposit, 0, 'deposit');
  const bad = await api('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { holdHours: 0 } });
  eq(bad.status, 400, 'status');
  ok(bad.data.error.message.includes('مهلة تحويل العربون'), `message names the field: ${bad.data.error.message}`);
  const noCapacity = await api('PATCH', `/api/admin/halls/${pHall.id}`, {
    token: admin,
    json: { deposit: 300, phone: '0910000009', payments: [{ kind: 'bank', provider: 'مصرف', holder: 'الصالة', number: '1' }], periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 3000 }], published: true },
  });
  eq(noCapacity.data?.error?.code, 'NO_CAPACITY', 'capacity is needed to publish');
  // One save is one transaction: the refused one stored nothing, so everything is sent again.
  pHall = await good('PATCH', `/api/admin/halls/${pHall.id}`, {
    token: admin,
    json: { capacity: 250, deposit: 300, phone: '0910000009', payments: [{ kind: 'bank', provider: 'مصرف', holder: 'الصالة', number: '1' }], periods: [{ name: 'يوم كامل', from: 840, to: 0, price: 3000 }], published: true },
  });
  eq(pHall.published, true, 'published');
});
await check('a monthly plan has a price; when its date passes the hall disappears until it is renewed', async () => {
  const yesterday = iso(new Date(tripoli().getTime() - 86_400_000));
  const nextMonth = iso(new Date(tripoli().getTime() + 30 * 86_400_000));
  const h = await good('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { plan: 'monthly', planPrice: 150, planUntil: yesterday } });
  eq(h.planPrice, 150, 'price');
  const listed = async () => (await good('GET', '/api/halls?city=misrata')).some((x) => x.id === pHall.id);
  eq(await listed(), false, 'gone from the list');
  eq((await api('GET', `/api/halls/${pHall.id}`)).status, 404, 'page closed to visitors');
  const someone = await login('p.customer@example.com', 'زبون الاشتراك');
  await refused('POST', '/api/bookings', { token: someone, json: { hallId: pHall.id, date: WED, periodId: pHall.periods[0].id, ...person } }, 404, 'NOT_FOUND');
  const row = (await good('GET', '/api/admin/halls', { token: admin })).find((x) => x.id === pHall.id);
  eq(row.planEnded, true, 'the dashboard sees it ended');
  await good('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { planUntil: nextMonth } });
  eq(await listed(), true, 'back after renewal');
});
await check('an e-mail invited before it has an account becomes the hall\'s manager at its first sign-in', async () => {
  eq((await good('POST', `/api/admin/halls/${pHall.id}/invites`, { token: admin, json: { email: 'New.Owner@Example.com' } })).invited, true, 'invited');
  eq((await good('GET', '/api/admin/halls', { token: admin })).find((x) => x.id === pHall.id).invites[0].email, 'new.owner@example.com', 'pending, lower-case');
  const token = await login('new.owner@example.com', 'صاحب جديد');
  eq((await good('GET', '/api/me', { token })).hallIds.includes(pHall.id), true, 'linked at sign-in');
  eq((await good('GET', '/api/admin/halls', { token: admin })).find((x) => x.id === pHall.id).invites.length, 0, 'invite used up');
  // An address that already has an account is linked at once.
  const known = await login('p.known@example.com', 'صاحب حساب');
  const r = await good('POST', `/api/admin/halls/${pHall.id}/invites`, { token: admin, json: { email: 'p.known@example.com' } });
  eq(r.linked, true, 'linked now');
  eq((await good('GET', '/api/me', { token: known })).hallIds.includes(pHall.id), true, 'that account manages it');
  await refused('POST', `/api/admin/halls/${pHall.id}/invites`, { token: admin, json: { email: 'not-an-email' } }, 400, 'BAD_EMAIL');
  await refused('POST', `/api/admin/halls/${pHall.id}/invites`, { token: known, json: { email: 'x@example.com' } }, 403);
});
await check('more amenities, and amenities a hall writes itself', async () => {
  const h = await good('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { amenities: ['wifi', 'stage', 'women_staff', 'made-up'], extraAmenities: ['  شاشة LED عملاقة ', 'شاشة LED عملاقة', 'x', 'نافورة'] } });
  eq(JSON.stringify(h.amenities), JSON.stringify(['wifi', 'stage', 'women_staff']), 'known ids only');
  eq(JSON.stringify(h.extraAmenities), JSON.stringify(['شاشة LED عملاقة', 'نافورة']), 'trimmed, short ones and repeats dropped');
  eq(JSON.stringify((await good('GET', `/api/halls/${pHall.id}`)).extraAmenities), JSON.stringify(['شاشة LED عملاقة', 'نافورة']), 'customers see them');
  await refused('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { extraAmenities: ['اتصل 0912345678'] } }, 400, 'PHONE_IN_TEXT');
  await refused('PATCH', `/api/admin/halls/${pHall.id}`, { token: admin, json: { extraAmenities: Array.from({ length: 13 }, (_, i) => `مرفق ${i + 1}`) } }, 400, 'BAD_INPUT');
});

console.log('\nThe developers\' dashboard');
await check('an account that manages a hall cannot book as a customer', async () => {
  await refused('POST', '/api/bookings', { token: owner, json: { hallId: hall2.id, date: SUN, from: 600, to: 780, ...person } }, 403, 'OWNER_ACCOUNT');
});
await check('the dashboard is served by the Worker; unknown API paths stay JSON', async () => {
  const page = await mf.dispatchFetch('http://farahna.test/');
  eq(page.status, 200, 'page');
  ok((await page.text()).includes('<script type="module" src="/app.js">'), 'the page loads its script');
  const deep = await mf.dispatchFetch('http://farahna.test/halls/123');
  eq(deep.headers.get('content-type'), 'text/html; charset=utf-8', 'any other path is the page');
  await deep.arrayBuffer();
  const js = await mf.dispatchFetch('http://farahna.test/app.js');
  ok(js.headers.get('content-type').startsWith('text/javascript'), 'script type');
  ok((await js.text()).includes('function h(tag'), 'script body');
  const hallJs = await mf.dispatchFetch('http://farahna.test/hall.js');
  ok(hallJs.headers.get('content-type').startsWith('text/javascript'), 'the hall page script type');
  ok((await hallJs.text()).includes('export async function startHallPanel'), 'the hall page script body');
  const css = await mf.dispatchFetch('http://farahna.test/styles.css');
  ok(css.headers.get('content-type').startsWith('text/css'), 'styles type');
  await css.arrayBuffer();
  for (const path of ['/privacy', '/terms', '/delete-account', '/app']) {
    const r = await mf.dispatchFetch(`http://farahna.test${path}`);
    eq(r.status, 200, path);
    ok((await r.text()).includes('<html lang="ar" dir="rtl">'), `${path} is a public page`);
  }
  const missing = await api('GET', '/api/no-such-thing');
  eq(missing.status, 404, 'unknown API path');
  eq(missing.data?.error?.code, 'NOT_FOUND', 'answered as JSON');
});

console.log('\nThe dashboard: figures, money, corrections, settings and messages');
const dOwner = await login('d.owner@example.com', 'صاحب صالة اللوحة');
const dHall = await openHall('صالة اللوحة', dOwner);
const dCustomer = await login('d.customer@example.com', 'زبون اللوحة');
await check('figures and charts cover each day of the period, for admins only', async () => {
  const s = await good('GET', '/api/admin/stats?days=30', { token: admin });
  eq(s.series.length, 30, 'one point per day');
  eq(s.series.at(-1).date, s.to, 'ends today');
  ok(s.totals.users >= 3, 'accounts counted');
  ok(s.halls.total >= 2 && s.halls.open >= 1, 'halls counted');
  ok(s.series.reduce((n, d) => n + d.bookings, 0) >= 1, 'bookings drawn on their days');
  eq(s.revenue.length, 12, 'a year of months');
  await refused('GET', '/api/admin/stats', { token: dOwner }, 403, 'FORBIDDEN');
});
let payment;
await check('renewing records the money and extends the subscription from its end', async () => {
  await good('PATCH', `/api/admin/halls/${dHall.id}`, { token: admin, json: { planUntil: addDaysIso(tripoliIso(), 10) } });
  const r = await good('POST', `/api/admin/halls/${dHall.id}/renew`, { token: admin, json: { months: 1, amount: 150, note: 'نقداً' } });
  const expected = new Date(`${addDaysIso(tripoliIso(), 10)}T00:00:00Z`);
  expected.setUTCMonth(expected.getUTCMonth() + 1);
  eq(r.until, expected.toISOString().slice(0, 10), 'a month after the current end, not after today');
  eq(r.hall.plan, 'monthly', 'plan');
  const p = await good('GET', '/api/admin/payments', { token: admin });
  payment = p.payments.find((x) => x.hallId === dHall.id);
  ok(payment && payment.amount === 150 && payment.note === 'نقداً', 'the payment is in the log');
  ok((await good('GET', '/api/admin/stats', { token: admin })).money.revenueAll >= 150, 'counted as revenue');
  await refused('POST', `/api/admin/halls/${dHall.id}/renew`, { token: admin, json: { months: 5, amount: 1 } }, 400, 'BAD_INPUT');
  await refused('POST', `/api/admin/halls/${dHall.id}/renew`, { token: dOwner, json: { months: 1, amount: 1 } }, 403, 'FORBIDDEN');
});
await check('a payment recorded by mistake can be taken out of the log', async () => {
  await good('DELETE', `/api/admin/payments/${payment.id}`, { token: admin });
  ok(!(await good('GET', '/api/admin/payments', { token: admin })).payments.some((x) => x.id === payment.id), 'gone');
});
await check('an admin moves a booking only to a free time, and both sides are told', async () => {
  const d1 = nextDow(1, 30);
  const d2 = nextDow(2, 30);
  const d3 = nextDow(3, 30);
  const a = await hold(dCustomer, dHall, d1);
  await hold(dCustomer, dHall, d2);
  await refused('PATCH', `/api/admin/bookings/${a.id}`, { token: admin, json: { date: d2 } }, 409, 'SLOT_TAKEN');
  const moved = await good('PATCH', `/api/admin/bookings/${a.id}`, { token: admin, json: { date: d3, price: 3500 } });
  eq(moved.date, d3, 'moved');
  eq(moved.price, 3500, 'repriced');
  ok((await good('GET', '/api/notices', { token: dCustomer })).some((n) => n.title === 'تعديل على حجزك'), 'the customer is told');
  ok((await good('GET', '/api/notices', { token: dOwner })).some((n) => n.title === 'تعديل على حجز'), 'the hall is told');
  await refused('PATCH', `/api/admin/bookings/${a.id}`, { token: admin, json: { date: '2020-01-01' } }, 400, 'PAST');
  const found = await good('GET', `/api/admin/bookings?q=${encodeURIComponent(moved.code)}`, { token: admin });
  eq(found.bookings.length, 1, 'found by its number');
  const byPhone = await good('GET', `/api/admin/bookings?q=${person.customerPhone.slice(1)}&hall=${dHall.id}`, { token: admin });
  eq(byPhone.bookings.length, 2, 'found by the phone, typed without its 0');
  await refused('PATCH', `/api/admin/bookings/${a.id}`, { token: dOwner, json: { date: d1 } }, 403, 'FORBIDDEN');
});
await check('accounts can be filtered, looked at in full, and deleted (not one\'s own)', async () => {
  const owners = (await good('GET', '/api/admin/users?filter=owners', { token: admin })).users;
  ok(owners.length >= 1 && owners.every((u) => u.halls), 'owners only');
  const leaving = await login('d.leaving@example.com', 'يغادر');
  const id = await idOf(leaving);
  await hold(leaving, dHall, nextDow(4, 30));
  const full = await good('GET', `/api/admin/users/${id}`, { token: admin });
  eq(full.bookings.length, 1, 'their bookings');
  await good('DELETE', `/api/admin/users/${id}`, { token: admin });
  eq((await api('GET', `/api/admin/users/${id}`, { token: admin })).status, 404, 'gone');
  eq((await api('GET', '/api/me', { token: leaving })).data, null, 'signed out');
  await refused('DELETE', `/api/admin/users/${await idOf(admin)}`, { token: admin }, 409, 'SELF');
});
await check('support contacts set in the dashboard reach the app through its configuration', async () => {
  await refused('PUT', '/api/admin/settings', { token: admin, json: { supportWhatsapp: '12ab' } }, 400, 'BAD_PHONE');
  await good('PUT', '/api/admin/settings', { token: admin, json: { supportWhatsapp: '0912345670', supportEmail: 'Help@Example.com' } });
  const cfg = await good('GET', '/api/config');
  eq(cfg.support.whatsapp, '0912345670', 'whatsapp');
  eq(cfg.support.email, 'help@example.com', 'email');
  await refused('PUT', '/api/admin/settings', { token: dOwner, json: { supportPhone: '0912345670' } }, 403, 'FORBIDDEN');
});
await check('a city can be prepared hidden and then opened to customers', async () => {
  await good('POST', '/api/admin/cities', { token: admin, json: { id: 'sabha', name: 'سبها' } });
  eq((await good('GET', '/api/cities')).find((x) => x.id === 'sabha')?.live, false, 'hidden at first');
  await good('PATCH', '/api/admin/cities/sabha', { token: admin, json: { live: true } });
  eq((await good('GET', '/api/cities')).find((x) => x.id === 'sabha')?.live, true, 'open');
  await refused('POST', '/api/admin/cities', { token: admin, json: { id: 'sabha', name: 'سبها' } }, 409, 'EXISTS');
});
await check('a hall is found by its name however the customer spells it', async () => {
  const find = async (q) => (await good('GET', `/api/halls?city=misrata&q=${encodeURIComponent(q)}`)).map((h) => h.id);
  ok((await find('اللوحة')).includes(dHall.id), 'as written');
  ok((await find('اللوحه')).includes(dHall.id), 'ه for ة');
  ok((await find('قاعة اللوحة')).includes(dHall.id), 'another word for hall');
  ok((await find('اللَّوحة')).includes(dHall.id), 'with diacritics');
  eq((await find('لا توجد صالة بهذا الاسم')).length, 0, 'nothing matches');
});
await check('a message to hall owners reaches owners only', async () => {
  const r = await good('POST', '/api/admin/broadcasts', { token: admin, json: { audience: 'owners', title: 'تحديث للصالات', body: 'نسخة جديدة من التطبيق متاحة.' } });
  ok(r.sent >= 1, 'sent to owners');
  ok((await good('GET', '/api/notices', { token: dOwner })).some((n) => n.title === 'تحديث للصالات'), 'an owner has it');
  ok(!(await good('GET', '/api/notices', { token: dCustomer })).some((n) => n.title === 'تحديث للصالات'), 'a customer does not');
  eq((await good('GET', '/api/admin/broadcasts', { token: admin }))[0].sent, r.sent, 'logged with its count');
  await refused('POST', '/api/admin/broadcasts', { token: admin, json: { audience: 'all', title: '', body: 'x' } }, 400, 'BAD_INPUT');
});

console.log('\nSign-in with a phone number and a password');
// Off until the developers switch it on.
await good('PUT', '/api/admin/settings', { token: admin, json: { phoneLogin: true } });
const reg = (json, ip = '10.0.0.1') => api('POST', '/api/auth/phone/register', { json, ip });
const signInPhone = (json, ip = '10.0.0.2') => api('POST', '/api/auth/phone/login', { json, ip });
let phoneToken;
const googleUser = await login('p.google@example.com', 'حساب جوجل');
await check('a phone account needs a full name, a Libyan number and a password that is not easy', async () => {
  eq((await reg({ name: 'سالم', phone: '0915550001', password: 'goodpass1' })).data.error.code, 'BAD_NAME', 'one word');
  eq((await reg({ name: 'سالم المصراتي', phone: '12345', password: 'goodpass1' })).data.error.code, 'BAD_PHONE', 'not a Libyan number');
  eq((await reg({ name: 'سالم المصراتي', phone: '0915550001', password: 'short' })).data.error.code, 'WEAK_PASSWORD', 'too short');
  eq((await reg({ name: 'سالم المصراتي', phone: '0915550001', password: '12345678' })).data.error.code, 'WEAK_PASSWORD', 'too easy');
  const r = await reg({ name: 'سالم المصراتي', phone: '+218 91 555 0001', password: 'Wedding-2027' });
  eq(r.status, 200, 'created');
  phoneToken = r.data.token;
  eq(r.data.user.provider, 'phone', 'provider');
  eq(r.data.user.phone, '0915550001', 'number stored in one form');
  const row = await db.prepare("SELECT password_hash FROM users WHERE provider = 'phone' AND provider_sub = '0915550001'").first();
  ok(row.password_hash.startsWith('pbkdf2-sha256$30000$') && !row.password_hash.includes('Wedding'), 'only a hash is stored');
  eq((await reg({ name: 'شخص آخر', phone: '0915550001', password: 'Another-123' })).status, 409, 'the number is taken');
});
await check('the right number and password sign in; a wrong one does not say which part was wrong', async () => {
  const bad = await signInPhone({ phone: '0915550001', password: 'wrong-pass' });
  eq(bad.status, 401, 'wrong password');
  eq(bad.data.error.code, 'BAD_LOGIN', 'code');
  eq((await signInPhone({ phone: '0915559999', password: 'Wedding-2027' })).data.error.code, 'BAD_LOGIN', 'unknown number, same answer');
  const good1 = await signInPhone({ phone: '091 555 0001', password: 'Wedding-2027' });
  eq(good1.status, 200, 'signed in');
  eq((await good('GET', '/api/me', { token: good1.data.token })).name, 'سالم المصراتي', 'the account');
});
await check('five wrong passwords lock the number for a while, even with the right one after', async () => {
  await reg({ name: 'هدى الزوي', phone: '0925550002', password: 'Right-pass-9' }, '10.0.0.3');
  for (let i = 0; i < 5; i++) eq((await signInPhone({ phone: '0925550002', password: `wrong-${i}-x` }, `10.1.0.${i}`)).status, 401, `wrong ${i + 1}`);
  eq((await signInPhone({ phone: '0925550002', password: 'Right-pass-9' }, '10.2.0.1')).status, 429, 'locked');
});
await check('sign-ups from one address are limited', async () => {
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await reg({ name: `زبون رقم ${i}`, phone: `09455500${10 + i}`, password: 'Fine-pass-1' }, '10.9.9.9')).status);
  eq(codes.slice(0, 5).every((c) => c === 200), true, 'the first five');
  eq(codes[5], 429, 'the sixth');
});
await check('a phone account changes its password; its other phones are signed out', async () => {
  const other = (await signInPhone({ phone: '0915550001', password: 'Wedding-2027' }, '10.0.0.7')).data.token;
  await refused('POST', '/api/me/password', { token: phoneToken, json: { current: 'nope-nope', next: 'Brand-new-1' } }, 401, 'BAD_PASSWORD');
  await good('POST', '/api/me/password', { token: phoneToken, json: { current: 'Wedding-2027', next: 'Brand-new-1' } });
  eq((await api('GET', '/api/me', { token: other })).data, null, 'the other phone is signed out');
  ok((await api('GET', '/api/me', { token: phoneToken })).data, 'this one stays');
  eq((await signInPhone({ phone: '0915550001', password: 'Brand-new-1' }, '10.0.0.8')).status, 200, 'the new password works');
  await refused('POST', '/api/me/password', { token: googleUser, json: { current: 'x', next: 'Brand-new-1' } }, 400, 'NOT_PHONE');
  await refused('PATCH', '/api/me', { token: phoneToken, json: { phone: '0919999999' } }, 400, 'PHONE_IS_LOGIN');
});
await check('an admin gives a forgotten phone account a new password; its sessions end', async () => {
  const id = await idOf(phoneToken);
  await refused('POST', `/api/admin/users/${id}/password`, { token: googleUser, json: { password: 'Reset-pass-1' } }, 403, 'FORBIDDEN');
  await good('POST', `/api/admin/users/${id}/password`, { token: admin, json: { password: 'Reset-pass-1' } });
  eq((await api('GET', '/api/me', { token: phoneToken })).data, null, 'signed out everywhere');
  eq((await signInPhone({ phone: '0915550001', password: 'Reset-pass-1' }, '10.0.0.9')).status, 200, 'the new password works');
  await refused('POST', `/api/admin/users/${await idOf(googleUser)}/password`, { token: admin, json: { password: 'Reset-pass-1' } }, 400, 'NOT_PHONE');
});
await check('the developers switch phone sign-in off for everyone: no way in, no new account, the app is told', async () => {
  eq((await good('GET', '/api/config')).phoneLogin, true, 'on, as switched on for the tests above');
  await refused('PUT', '/api/admin/settings', { token: googleUser, json: { phoneLogin: false } }, 403, 'FORBIDDEN');
  eq((await good('PUT', '/api/admin/settings', { token: admin, json: { phoneLogin: false } })).settings.phoneLogin, '', 'off');
  eq((await good('GET', '/api/config')).phoneLogin, false, 'the app shows it as soon');
  const known = { phone: '0915550001', password: 'Reset-pass-1' };
  await refused('POST', '/api/auth/phone/login', { json: known, ip: '10.0.7.1' }, 403, 'PHONE_OFF');
  await refused('POST', '/api/auth/phone/register', { json: { name: 'سالم القاضي', phone: '0915550077', password: 'Good-pass-1' }, ip: '10.0.7.1' }, 403, 'PHONE_OFF');
  await refused('POST', '/api/auth/phone/code', { json: { phone: '0915550077', purpose: 'register' }, ip: '10.0.7.1' }, 403, 'PHONE_OFF');
  await refused('POST', '/api/auth/phone/reset', { json: { ...known, code: '123456' }, ip: '10.0.7.1' }, 403, 'PHONE_OFF');
  await good('PUT', '/api/admin/settings', { token: admin, json: { supportEmail: '' } });
  eq((await good('GET', '/api/config')).phoneLogin, false, 'still off after another setting is saved');
  await good('PUT', '/api/admin/settings', { token: admin, json: { phoneLogin: true } });
  eq((await signInPhone(known, '10.0.7.2')).status, 200, 'back when switched on');
});

console.log('\nSign in with Apple');
await check('an Apple identity token for this app, answering this sign-in, opens an account named by the app', async () => {
  const raw = 'nonce-for-this-sign-in-1';
  const r = await good('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'apple-1', email: 'x7@privaterelay.appleid.com', nonce: nonceHash(raw) }), nonce: raw, name: 'ريم الفيتوري' } });
  eq(r.user.provider, 'apple', 'provider');
  eq(r.user.name, 'ريم الفيتوري', 'the name Apple gave the app');
  eq(r.user.email, 'x7@privaterelay.appleid.com', 'the e-mail Apple vouches for');
  const again = await good('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'apple-1', nonce: nonceHash('second') }), nonce: 'second' } });
  eq(again.user.id, r.user.id, 'the same account the next time');
  eq(again.user.name, 'ريم الفيتوري', 'the name is kept when Apple sends none');
  eq((await good('GET', '/api/config')).appleReady, true, 'the app is told Apple is on');
});
await check('a token for another app, an old one, a replayed one or a forged one is refused', async () => {
  const raw = 'n-2';
  await refused('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'a-2', aud: 'com.other.app', nonce: nonceHash(raw) }), nonce: raw } }, 401, 'BAD_TOKEN');
  await refused('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'a-3', exp: Math.floor(Date.now() / 1000) - 60, nonce: nonceHash(raw) }), nonce: raw } }, 401, 'BAD_TOKEN');
  await refused('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'a-4', nonce: nonceHash('the-real-one') }), nonce: 'another' } }, 401, 'BAD_TOKEN');
  await refused('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'a-5', iss: 'https://accounts.google.com', nonce: nonceHash(raw) }), nonce: raw } }, 401, 'BAD_TOKEN');
  const { privateKey: stranger } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  await refused('POST', '/api/auth/apple', { json: { idToken: appleToken({ sub: 'a-6', nonce: nonceHash(raw) }, { key: stranger }), nonce: raw } }, 401, 'BAD_TOKEN');
});

console.log('\nVerification codes by SMS (Resala)');
// A server with the Resala key: phone accounts are confirmed by a code.
const codesRt = runtime({ DEV_LOGIN: 'true', ADMIN_EMAILS: 'admin@example.com', PASSWORD_PEPPER: 'pepper', RESALA_API_KEY: 'rsl_test' });
const codesDb = await codesRt.getD1Database('DB');
for (const stmt of schema) await codesDb.prepare(stmt).run();
await codesDb.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('phoneLogin', '\"on\"', 0)").run();
const capi = (method, path, opts) => call(codesRt, method, path, opts);
const cgood = async (method, path, opts) => {
  const r = await capi(method, path, opts);
  if (r.status !== 200) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const cerr = async (method, path, opts, status, code) => {
  const r = await capi(method, path, opts);
  eq(r.status, status, `${path} status`);
  eq(r.data?.error?.code, code, `${path} code`);
};
await check('codes are announced only where the key is set, and sent without the code in the answer', async () => {
  eq((await cgood('GET', '/api/config')).phoneCodes, true, 'on');
  eq((await good('GET', '/api/config')).phoneCodes, false, 'off without the key');
  const r = await cgood('POST', '/api/auth/phone/code', { json: { phone: '0911112222', purpose: 'register' }, ip: '10.3.0.1' });
  eq(r.resendIn, 60, 'wait before another');
  ok(!JSON.stringify(r).includes(RESALA_PIN), 'the code is not in the answer');
  eq(resalaSent.at(-1).phone, '218911112222', 'sent to 218…');
  eq(resalaSent.at(-1).len, '6', 'six digits');
  await cerr('POST', '/api/auth/phone/code', { json: { phone: '0911112222', purpose: 'register' }, ip: '10.3.0.1' }, 429, 'WAIT');
});
await check('an account needs the right code; a code works once', async () => {
  const form = { name: 'سالم القاضي', phone: '0911112222', password: 'Good-pass-1' };
  await cerr('POST', '/api/auth/phone/register', { json: form, ip: '10.3.0.2' }, 400, 'BAD_CODE');
  await cerr('POST', '/api/auth/phone/register', { json: { ...form, code: '111111' }, ip: '10.3.0.2' }, 400, 'BAD_CODE');
  const made = await cgood('POST', '/api/auth/phone/register', { json: { ...form, code: RESALA_PIN }, ip: '10.3.0.2' });
  eq(made.user.phone, '0911112222', 'created');
  await cerr('POST', '/api/auth/phone/code', { json: { phone: '0911112222', purpose: 'register' }, ip: '10.3.0.3' }, 409, 'PHONE_TAKEN');
  await cerr('POST', '/api/auth/phone/code', { json: { phone: '0921119999', purpose: 'reset' }, ip: '10.3.0.3' }, 404, 'NO_ACCOUNT');
});
await check('a forgotten password is replaced with a code sent to the number', async () => {
  const old = (await cgood('POST', '/api/auth/phone/login', { json: { phone: '0911112222', password: 'Good-pass-1' }, ip: '10.3.0.4' })).token;
  await cgood('POST', '/api/auth/phone/code', { json: { phone: '0911112222', purpose: 'reset' }, ip: '10.3.0.4' });
  const r = await cgood('POST', '/api/auth/phone/reset', { json: { phone: '0911112222', code: RESALA_PIN, password: 'New-pass-22' }, ip: '10.3.0.4' });
  ok(r.token, 'signed in');
  eq((await capi('GET', '/api/me', { token: old })).data, null, 'older sessions end');
  eq((await capi('POST', '/api/auth/phone/login', { json: { phone: '0911112222', password: 'New-pass-22' }, ip: '10.3.0.5' })).status, 200, 'the new password works');
  await cerr('POST', '/api/auth/phone/reset', { json: { phone: '0911112222', code: RESALA_PIN, password: 'Other-pass-3' }, ip: '10.3.0.5' }, 400, 'NO_CODE');
});
await check('five wrong codes use up a code', async () => {
  await cgood('POST', '/api/auth/phone/code', { json: { phone: '0931113333', purpose: 'register' }, ip: '10.3.0.6' });
  const form = { name: 'هالة المصراتي', phone: '0931113333', password: 'Good-pass-1' };
  for (let i = 0; i < 5; i++) await cerr('POST', '/api/auth/phone/register', { json: { ...form, code: `00000${i}` }, ip: '10.3.0.6' }, 400, 'BAD_CODE');
  await cerr('POST', '/api/auth/phone/register', { json: { ...form, code: RESALA_PIN }, ip: '10.3.0.6' }, 429, 'CODE_LOCKED');
});
await check('numbers Resala cannot reach are refused before anything is spent', async () => {
  const before = resalaSent.length;
  await cerr('POST', '/api/auth/phone/code', { json: { phone: '0951234567', purpose: 'register' }, ip: '10.3.0.7' }, 400, 'NOT_REACHABLE');
  eq(resalaSent.length, before, 'nothing sent');
});
await check('when the Resala account cannot send, the person is told and the developers are alerted', async () => {
  const admin2 = (await cgood('POST', '/api/auth/dev', { json: { email: 'admin@example.com' } })).token;
  await cerr('POST', '/api/auth/phone/code', { json: { phone: '0940000000', purpose: 'register' }, ip: '10.3.0.8' }, 503, 'SMS_UNAVAILABLE');
  ok((await cgood('GET', '/api/notices', { token: admin2 })).some((n) => n.title === 'رسائل التحقق متوقفة'), 'admin alerted');
});
await check('the day\'s ceiling stops sending', async () => {
  const day = new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
  await codesDb.prepare('INSERT INTO sms_daily (day, sent) VALUES (?, 300) ON CONFLICT(day) DO UPDATE SET sent = 300').bind(day).run();
  await cerr('POST', '/api/auth/phone/code', { json: { phone: '0914445555', purpose: 'register' }, ip: '10.3.0.9' }, 503, 'SMS_LIMIT');
  await codesDb.prepare('UPDATE sms_daily SET sent = 3 WHERE day = ?').bind(day).run();
});
await check('the dashboard shows the texts sent, with the codes hidden', async () => {
  const admin2 = (await cgood('POST', '/api/auth/dev', { json: { email: 'admin@example.com' } })).token;
  const r = await cgood('GET', '/api/admin/sms', { token: admin2 });
  eq(r.enabled, true, 'on');
  ok(r.messages.length >= 1, 'messages listed');
  ok(r.messages.every((m) => !m.content.includes(RESALA_PIN)), 'codes hidden');
  eq(r.messages[0].to.startsWith('09'), true, 'numbers as people write them');
});
await codesRt.dispose();

console.log('\nPrices by occasion, periods switched off, offers, several days');
const eOwner = await login('e.owner@example.com', 'صاحب صالة الأسعار');
const eHall = await openHall('صالة الأسعار', eOwner);
const eCust = await login('e.c1@example.com', 'زبون الأسعار');
const eCust2 = await login('e.c2@example.com', 'زبون الأسعار الثاني');
const eCust3 = await login('e.c3@example.com', 'زبون الأسعار الثالث');
// Plain weekdays (not Thursday or Friday, the special days), far enough not to meet the other tests.
const plain = (n) => {
  let d = addDaysIso(today, n);
  while ([4, 5].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDaysIso(d, 1);
  return d;
};
/** The next plain weekday at least two days after this one. */
const plainAfter = (d) => plain(Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) + 2);
const D1 = plain(40);
const D2 = plainAfter(D1);
const D3 = plainAfter(D2);
const D4 = plainAfter(D3);
const D5 = plainAfter(plainAfter(D4));
const D6 = plainAfter(D5);
const ownerOf = (h) => good('GET', `/api/owner/halls/${h.id}`, { token: eOwner });
const patchE = (json) => good('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json });
let eTypes;

await check('a hall starts with one price for every occasion; the owner turns occasion prices on and gets the usual occasions', async () => {
  let h = await ownerOf(eHall);
  eq(h.allowed.eventPricing, true, 'allowed by default');
  eq(h.options.eventPricing, false, 'off until the owner turns it on');
  eq((await good('GET', `/api/halls/${eHall.id}`)).eventTypes.length, 0, 'no occasions shown');
  h = await patchE({ options: { eventPricing: true } });
  eq(h.eventTypesAll.map((t) => t.name).join('،'), 'عرس،خطوبة،حنّة،فاتحة،تخرّج،عقيقة،مناسبة أخرى', 'usual occasions');
  eTypes = Object.fromEntries(h.eventTypesAll.map((t) => [t.name, t.id]));
  const pid = h.periods[0].id;
  h = await patchE({
    eventTypes: h.eventTypesAll.map((t) => ({ id: t.id, name: t.name, prices: t.name === 'عرس' ? [{ periodId: pid, price: 7000, specialPrice: 8000 }] : [] })),
  });
  const pub = await good('GET', `/api/halls/${eHall.id}`);
  eq(pub.features.eventPricing, true, 'on');
  eq(pub.eventTypes.length, 7, 'occasions shown');
  eq(pub.eventPrices.length, 1, 'one priced occasion');
  eq(pub.eventPrices[0].price, 7000, 'wedding price');
  eq(pub.fromPrice, 4000, 'from price is still the lowest');
  eq(pub.toPrice, 8000, 'and the dearest: a wedding on a special day');
});
await check('the customer writes the deposit: at least the hall\'s, at most the rent; and says who the guests are', async () => {
  const pid = eHall.periods[0].id;
  const day = plain(150);
  const base = { hallId: eHall.id, date: day, periodId: pid, ...person, eventTypeId: eTypes['عرس'] };
  const cust = await login('steps.cust@example.com', 'زبون الخطوات');
  eq((await good('GET', `/api/halls/${eHall.id}`)).openDeposit, true, 'the app is told');
  await refused('POST', '/api/bookings', { token: cust, json: { ...base, deposit: 499 } }, 400, 'LOW_DEPOSIT');
  await refused('POST', '/api/bookings', { token: cust, json: { ...base, deposit: 7001 } }, 400, 'HIGH_DEPOSIT');
  const b = await good('POST', '/api/bookings', { token: cust, json: { ...base, deposit: 3000, guestsKind: 'women' } });
  eq(b.deposit, 3000, 'as written');
  eq(b.guestsKind, 'women', 'who comes');
  await good('POST', `/api/bookings/${b.id}/cancel`, { token: cust });
  const plainOne = await good('POST', '/api/bookings', { token: cust, json: base });
  eq(plainOne.deposit, 500, 'an older app, which sends none, gets the least');
  eq(plainOne.guestsKind, null, 'not asked');
  await good('POST', `/api/bookings/${plainOne.id}/cancel`, { token: cust });
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { openDeposit: false } } });
  const fixed = await good('POST', '/api/bookings', { token: cust, json: { ...base, deposit: 3000 } });
  eq(fixed.deposit, 500, 'switched off: the hall\'s fixed deposit');
  await good('POST', `/api/bookings/${fixed.id}/cancel`, { token: cust });
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { openDeposit: true } } });
});
await check('the customer is reminded once of what is left to pay, as many days before as the hall says', async () => {
  const pid = eHall.periods[0].id;
  const cust = await login('rest.cust@example.com', 'زبون الباقي');
  const day = plain(180);
  const b = await good('POST', '/api/bookings', { token: cust, json: { hallId: eHall.id, date: day, periodId: pid, ...person, eventTypeId: eTypes['عرس'], deposit: 2000 } });
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: eOwner, json: { decision: 'confirm' } });
  const worker = await mf.getWorker();
  // Libya is two hours ahead of UTC: 09:00 UTC is 11 in the morning there.
  const run = (before, hour = '09:00') => worker.scheduled({ cron: '* * * * *', scheduledTime: new Date(`${addDaysIso(day, -before)}T${hour}:00Z`) });
  const told = async () => (await good('GET', '/api/notices', { token: cust })).filter((n) => n.title === 'تذكير بالمبلغ الباقي');
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { remindDays: 31 } }, 400, 'BAD_INPUT');
  await patchE({ remindDays: 5 });
  eq((await ownerOf(eHall)).remindDays, 5, 'kept');
  await run(6);
  eq((await told()).length, 0, 'too early');
  await run(5, '03:00');
  eq((await told()).length, 0, 'not at five in the morning');
  await run(5);
  await run(4);
  const list = await told();
  eq(list.length, 1, 'once');
  ok(list[0].body.includes('5,000'), 'rent less the deposit');
  eq(list[0].bookingId, b.id, 'opens the booking');
  // A hall that wants none, and a hall the developers switched it off for.
  const remindable = () => db.prepare('UPDATE bookings SET reminded_at = NULL WHERE id = ?').bind(b.id).run();
  await patchE({ remindDays: 0 });
  await remindable();
  await run(2);
  eq((await told()).length, 1, 'the hall wants none');
  await patchE({ remindDays: 3 });
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { restReminder: false } } });
  await run(2);
  eq((await told()).length, 1, 'switched off');
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { restReminder: true } } });
  // Paid in full: nothing to say.
  await remindable();
  await good('POST', `/api/owner/halls/${eHall.id}/accounts/bookings/${b.id}/payments`, { token: eOwner, json: { kind: 'in', amount: 5000, method: 'cash', date: today } });
  await run(1);
  eq((await told()).length, 1, 'paid in full');
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: eOwner, json: { decision: 'cancel' } });
});
await check('the deposit after a confirmed booking is called off: it stays, unless the hall chooses to give it back', async () => {
  const pid = eHall.periods[0].id;
  const cust = await login('kept.cust@example.com', 'زبون العربون');
  const book = async (day) => {
    const b = await good('POST', '/api/bookings', { token: cust, json: { hallId: eHall.id, date: day, periodId: pid, ...person, eventTypeId: eTypes['عرس'], deposit: 1500 } });
    await good('POST', `/api/bookings/${b.id}/receipt`, { token: cust, json: { reference: 'K-1' } });
    return b;
  };
  const say = (b, json) => good('POST', `/api/owner/bookings/${b.id}/decision`, { token: eOwner, json });
  const last = async () => (await good('GET', '/api/notices', { token: cust }))[0].body;
  // Kept by default, with the customer told so; the hall may still give it back later.
  let b = await book(plain(185));
  await say(b, { decision: 'confirm' });
  let out = await say(b, { decision: 'cancel', note: 'بطلب من الزبون' });
  eq(`${out.refundDue}:${out.depositKept}`, 'false:true', 'nothing owed');
  ok((await last()).includes('بطلب من الزبون. العربون لا يُرجَع'), 'said plainly');
  await refused('POST', `/api/owner/bookings/${b.id}/missing`, { token: eOwner }, 409, 'STATE');
  out = await good('POST', `/api/owner/bookings/${b.id}/refunded`, { token: eOwner });
  ok(out.refundedAt && !out.depositKept, 'given back all the same');
  await refused('POST', `/api/owner/bookings/${b.id}/refunded`, { token: eOwner }, 409, 'STATE');
  // The hall says at once that it will give it back.
  b = await book(plain(185));
  await say(b, { decision: 'confirm' });
  out = await say(b, { decision: 'cancel', refund: true });
  eq(`${out.refundDue}:${out.depositKept}`, 'true:false', 'owed, as the hall chose');
  await good('POST', `/api/owner/bookings/${b.id}/refunded`, { token: eOwner });
  // Turned down because the money never came: no debt, and nothing in the accounts.
  b = await book(plain(185));
  out = await say(b, { decision: 'reject', received: false });
  eq(`${out.status}:${out.refundDue}:${out.depositMissing}:${out.depositKept}`, 'rejected:false:true:false', 'no debt');
  ok((await last()).startsWith('لم يصل العربون إلى حساب الصالة. إن كنت قد حوّلته'), 'the customer knows what to do');
  const a = await good('GET', `/api/owner/halls/${eHall.id}/accounts/bookings/${b.id}`, { token: eOwner });
  eq(`${a.totals.paid}:${a.totals.remaining}:${a.depositOwed}`, '0:0:0', 'no money came');
  // Turned down with the money in: owed back. If it turns out it never came, the hall says so.
  b = await book(plain(185));
  out = await say(b, { decision: 'reject', received: true });
  eq(out.refundDue, true, 'owed');
  out = await good('POST', `/api/owner/bookings/${b.id}/missing`, { token: eOwner });
  eq(`${out.refundDue}:${out.depositMissing}`, 'false:true', 'nothing came after all');
  await refused('POST', `/api/owner/bookings/${b.id}/missing`, { token: cust }, 404, 'NOT_FOUND');
});
await check('what is left on a booking is the accounts\' figure: extras added, payments taken off, for the customer and the hall alike', async () => {
  const pid = eHall.periods[0].id;
  const cust = await login('left.cust@example.com', 'زبون الحساب');
  const b = await good('POST', '/api/bookings', { token: cust, json: { hallId: eHall.id, date: plain(190), periodId: pid, ...person, eventTypeId: eTypes['عرس'], deposit: 2000 } });
  eq(b.account, null, 'no account before it is confirmed');
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: eOwner, json: { decision: 'confirm' } });
  const url = `/api/owner/halls/${eHall.id}/accounts/bookings/${b.id}`;
  await good('POST', `${url}/charges`, { token: eOwner, json: { label: 'ساعة إضافية', amount: 300 } });
  await good('POST', `${url}/payments`, { token: eOwner, json: { kind: 'in', amount: 4000, method: 'cash', date: today } });
  const mine = await good('GET', `/api/bookings/${b.id}`, { token: cust });
  eq(JSON.stringify(mine.account), JSON.stringify({ extras: 300, paid: 4000, rest: 1300 }), 'what the customer sees');
  eq((await good('GET', '/api/bookings', { token: cust }))[0].account.rest, 1300, 'in the list too');
  eq((await good('GET', `/api/owner/halls/${eHall.id}/bookings`, { token: eOwner })).find((x) => x.id === b.id).account.rest, 1300, 'what the hall sees');
  eq((await good('GET', url, { token: eOwner })).totals.remaining, 1300, 'and what its accounts say');
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: eOwner, json: { decision: 'cancel' } });
});
await check('customers book until the day before the event; the hall itself may still fill today; no deadline outlasts the event', async () => {
  const pid = eHall.periods[0].id;
  const cust = await login('late.cust@example.com', 'زبون اليوم');
  const tomorrow = addDaysIso(today, 1);
  const base = { hallId: eHall.id, periodId: pid, ...person, eventTypeId: eTypes['عرس'] };
  await refused('POST', '/api/bookings', { token: cust, json: { ...base, date: today } }, 400, 'TOO_LATE');
  await refused('POST', '/api/price-requests', { token: cust, json: { ...base, date: today, eventName: 'حفل تكريم' } }, 400, 'TOO_LATE');
  const seen = async (token) => (await good('GET', `/api/halls/${eHall.id}/availability?from=${today}&to=${tomorrow}`, { token })).map((d) => d.state).join();
  eq(await seen(cust), 'past,free', 'today is closed to customers');
  eq(await seen(undefined), 'past,free', 'and to visitors');
  eq(await seen(eOwner), 'free,free', 'open to the hall');
  eq((await good('GET', '/api/halls')).find((h) => h.id === eHall.id).nextFree, tomorrow, 'the next free day is tomorrow');
  await patchE({ holdHours: 72 });
  const b = await good('POST', '/api/bookings', { token: cust, json: { ...base, date: tomorrow } });
  const begins = Date.parse(`${tomorrow}T00:00:00Z`) + eHall.periods[0].from * 60_000 - 2 * 3_600_000;
  ok(b.expiresAt <= begins, 'the hold ends when the event begins, at the latest');
  const sent = await good('POST', `/api/bookings/${b.id}/receipt`, { token: cust, json: { reference: 'L-1' } });
  ok(sent.respondBy <= begins, 'and so does the hall\'s time to answer');
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: eOwner, json: { decision: 'reject', received: false } });
  await patchE({ holdHours: eHall.holdHours });
  const own = await good('POST', `/api/owner/halls/${eHall.id}/bookings`, { token: eOwner, json: { date: today, periodId: pid, customerName: 'زبون حضر اليوم', customerPhone: '0913334444', eventTypeId: eTypes['عرس'] } });
  eq(own.status, 'confirmed', 'the hall fills today itself');
  await good('POST', `/api/owner/bookings/${own.id}/decision`, { token: eOwner, json: { decision: 'cancel' } });
});
await check('an occasion may ask for its own least deposit; the others ask for the hall\'s', async () => {
  const pid = eHall.periods[0].id;
  const cust = await login('own.cust@example.com', 'زبون العرس');
  const all = (await ownerOf(eHall)).eventTypesAll;
  const save = (deposit) => patchE({ eventTypes: all.map((t) => ({ ...t, ...(t.name === 'عرس' ? { deposit } : {}) })) });
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { eventTypes: all.map((t) => ({ ...t, deposit: -5 })) } }, 400, 'BAD_INPUT');
  await save(1200);
  const pub = await good('GET', `/api/halls/${eHall.id}`);
  eq(pub.eventTypes.find((t) => t.name === 'عرس').deposit, 1200, 'the app is told');
  eq(pub.eventTypes.find((t) => t.name === 'خطوبة').deposit, null, 'the hall\'s for the rest');
  const base = { hallId: eHall.id, date: plain(150), periodId: pid, ...person };
  await refused('POST', '/api/bookings', { token: cust, json: { ...base, eventTypeId: eTypes['عرس'], deposit: 1000 } }, 400, 'LOW_DEPOSIT');
  let b = await good('POST', '/api/bookings', { token: cust, json: { ...base, eventTypeId: eTypes['عرس'] } });
  eq(b.deposit, 1200, 'a wedding');
  await good('POST', `/api/bookings/${b.id}/cancel`, { token: cust });
  b = await good('POST', '/api/bookings', { token: cust, json: { ...base, eventTypeId: eTypes['خطوبة'] } });
  eq(b.deposit, 500, 'an engagement');
  await good('POST', `/api/bookings/${b.id}/cancel`, { token: cust });
  // An app that does not know of it leaves it; the developers can switch it off.
  await patchE({ eventTypes: all.map(({ deposit, ...t }) => t) });
  eq((await ownerOf(eHall)).eventTypesAll.find((t) => t.name === 'عرس').deposit, 1200, 'left as it was');
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { eventDeposit: false } } });
  b = await good('POST', '/api/bookings', { token: cust, json: { ...base, eventTypeId: eTypes['عرس'] } });
  eq(b.deposit, 500, 'switched off: the hall\'s');
  await good('POST', `/api/bookings/${b.id}/cancel`, { token: cust });
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { eventDeposit: true } } });
  await save(null);
  eq((await ownerOf(eHall)).eventTypesAll.find((t) => t.name === 'عرس').deposit, null, 'emptied');
});
await check('an occasion without a price: the customer asks, the hall answers, the customer books at that price', async () => {
  const pid = eHall.periods[0].id;
  const day = plain(160);
  const cust = await login('asks.cust@example.com', 'زبونة السعر');
  const other = await login('asks.other@example.com', 'زبون آخر');
  const ask = { hallId: eHall.id, date: day, periodId: pid, ...person, eventName: 'حفل تكريم', guests: 120, guestsKind: 'men' };
  await refused('POST', '/api/price-requests', { json: ask }, 401, 'AUTH');
  await refused('POST', '/api/price-requests', { token: cust, json: { ...ask, eventName: 'x' } }, 400, 'BAD_EVENT');
  await refused('POST', '/api/price-requests', { token: cust, json: { ...ask, date: '2020-01-01' } }, 400, 'PAST');
  await refused('POST', '/api/price-requests', { token: eOwner, json: ask }, 403, 'OWNER_ACCOUNT');
  const r = await good('POST', '/api/price-requests', { token: cust, json: ask });
  eq([r.status, r.price, r.eventName, r.guestsKind].join('|'), 'pending||حفل تكريم|men', 'waits for the hall');
  ok((await good('GET', '/api/notices', { token: eOwner })).some((n) => n.requestId === r.id), 'the hall is told');
  await refused('GET', `/api/price-requests/${r.id}`, { token: other }, 404, 'NOT_FOUND');
  await refused('POST', `/api/price-requests/${r.id}/book`, { token: cust, json: {} }, 409, 'STATE');
  await refused('POST', `/api/owner/price-requests/${r.id}/answer`, { token: other, json: { price: 1 } }, 404, 'NOT_FOUND');
  await refused('POST', `/api/owner/price-requests/${r.id}/answer`, { token: eOwner, json: { price: 0 } }, 400, 'BAD_INPUT');
  eq((await good('GET', `/api/owner/halls/${eHall.id}/price-requests`, { token: eOwner }))[0].id, r.id, 'in the hall\'s list');
  eq((await good('POST', `/api/owner/price-requests/${r.id}/answer`, { token: eOwner, json: { price: 2500, note: 'يشمل الزينة' } })).status, 'priced', 'answered');
  const mine = (await good('GET', '/api/price-requests', { token: cust })).find((x) => x.id === r.id);
  eq([mine.price, mine.minDeposit, mine.note].join('|'), '2500|500|يشمل الزينة', 'the customer sees it');
  ok((await good('GET', '/api/notices', { token: cust })).some((n) => n.requestId === r.id), 'and is told');
  await refused('POST', `/api/price-requests/${r.id}/book`, { token: other, json: {} }, 404, 'NOT_FOUND');
  await refused('POST', `/api/price-requests/${r.id}/book`, { token: cust, json: { deposit: 100 } }, 400, 'LOW_DEPOSIT');
  const b = await good('POST', `/api/price-requests/${r.id}/book`, { token: cust, json: { deposit: 1000 } });
  eq([b.price, b.deposit, b.eventType, b.guests, b.guestsKind, b.status].join('|'), '2500|1000|حفل تكريم|120|men|tentative', 'booked as asked, at the hall\'s price');
  await refused('POST', `/api/price-requests/${r.id}/book`, { token: cust, json: {} }, 409, 'STATE');
  await refused('POST', `/api/owner/price-requests/${r.id}/answer`, { token: eOwner, json: { price: 9000 } }, 409, 'STATE');
  // The time is taken now, for asking as for booking.
  await refused('POST', '/api/price-requests', { token: other, json: ask }, 409, 'SLOT_TAKEN');
  const second = await good('POST', '/api/price-requests', { token: other, json: { ...ask, date: plain(170) } });
  eq((await good('POST', `/api/owner/price-requests/${second.id}/answer`, { token: eOwner, json: { decline: true, note: 'نعتذر' } })).status, 'declined', 'the hall may decline');
  await good('POST', `/api/price-requests/${second.id}/cancel`, { token: other });
  eq((await good('GET', '/api/price-requests', { token: other })).length, 0, 'and the customer may take it back');
  await good('POST', `/api/bookings/${b.id}/cancel`, { token: cust });
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { askPrice: false } } });
  await refused('POST', '/api/price-requests', { token: other, json: { ...ask, date: plain(170) } }, 403, 'NOT_ALLOWED');
  eq((await good('GET', `/api/halls/${eHall.id}`)).askPrice, false, 'the app hides it');
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { askPrice: true } } });
});
await check('the booking costs what its occasion costs, on special days too; an occasion without its own price costs the period', async () => {
  const pid = eHall.periods[0].id;
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: 'gone' } }, 400, 'BAD_EVENT');
  const wed = await good('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['عرس'] } });
  eq(wed.price, 7000, 'wedding');
  eq(wed.listPrice, 7000, 'no offer');
  eq(wed.eventType, 'عرس', 'occasion name kept');
  eq(wed.eventTypeId, eTypes['عرس'], 'occasion id kept');
  eq(wed.deposit, 500, 'deposit');
  await good('POST', `/api/bookings/${wed.id}/cancel`, { token: eCust });
  // An app that only knows occasion names is matched by name; a name the hall does not list costs the general price.
  const thu = nextDow(4, 40);
  const special = await good('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: thu, periodId: pid, ...person, eventType: 'عرس' } });
  eq(special.price, 8000, 'special-day wedding');
  await good('POST', `/api/bookings/${special.id}/cancel`, { token: eCust });
  const unknown = await good('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventType: 'عيد ميلاد' } });
  eq(unknown.price, 4000, 'general price');
  eq(unknown.eventTypeId, null, 'no occasion of the hall');
  await good('POST', `/api/bookings/${unknown.id}/cancel`, { token: eCust });
  const eng = await good('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['خطوبة'] } });
  eq(eng.price, 4000, 'engagement at the period price');
  await good('POST', `/api/bookings/${eng.id}/cancel`, { token: eCust });
});
await check('the developers can withhold occasion prices from a hall; its owner cannot turn them back on', async () => {
  let h = await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { eventPricing: false } } });
  eq(h.allowed.eventPricing, false, 'withheld');
  eq(h.allowed.offers, true, 'the rest stays');
  const pub = await good('GET', `/api/halls/${eHall.id}`);
  eq(pub.features.eventPricing, false, 'off for customers');
  eq(pub.eventTypes.length, 0, 'no occasions');
  const b = await good('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D1, periodId: eHall.periods[0].id, ...person, eventType: 'عرس' } });
  eq(b.price, 4000, 'one price again');
  await good('POST', `/api/bookings/${b.id}/cancel`, { token: eCust });
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { options: { eventPricing: true } } }, 403, 'NOT_ALLOWED');
  h = await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { eventPricing: true } } });
  eq((await good('GET', `/api/halls/${eHall.id}`)).features.eventPricing, true, 'back, as the owner left it');
});
await check('a period switched off stays with its prices but cannot be booked by customers; the hall can still use it', async () => {
  const h0 = await ownerOf(eHall);
  let h = await patchE({ periods: [...h0.periods, { name: 'مسائية', from: 1080, to: 1380, price: 3000, specialPrice: 3500, enabled: false }] });
  const evening = h.periods.find((p) => p.name === 'مسائية');
  eq(evening.enabled, false, 'kept, off');
  const pub = await good('GET', `/api/halls/${eHall.id}`);
  ok(!pub.periods.some((p) => p.id === evening.id), 'hidden from customers');
  const [day] = await good('GET', `/api/halls/${eHall.id}/availability?from=${D2}&to=${D2}`);
  ok(!(evening.id in day.periods), 'not in the calendar');
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D2, periodId: evening.id, ...person, eventTypeId: eTypes['عرس'] } }, 400, 'BAD_SLOT');
  const manual = await good('POST', `/api/owner/halls/${eHall.id}/bookings`, { token: eOwner, json: { date: D2, periodId: evening.id, customerName: 'زبون هاتفي', customerPhone: '0913334444', eventType: 'عشاء' } });
  eq(manual.price, 3000, 'the hall books it at its price');
  await good('POST', `/api/owner/bookings/${manual.id}/decision`, { token: eOwner, json: { decision: 'cancel' } });
  // An app that does not know the switch keeps it as it was.
  h = await patchE({ periods: h.periods.map(({ enabled, ...p }) => p) });
  eq(h.periods.find((p) => p.id === evening.id).enabled, false, 'still off');
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { periods: h.periods.map((p) => ({ ...p, enabled: false })) } }, 400, 'NO_PERIODS');
  h = await patchE({ periods: h.periods.map((p) => ({ ...p, enabled: true })) });
  ok((await good('GET', `/api/halls/${eHall.id}`)).periods.some((p) => p.id === evening.id), 'on again');
  await patchE({ periods: h.periods.map((p) => ({ ...p, enabled: p.id !== evening.id })) });
});
await check('offers lower the price on their dates, weekdays, period and occasion only; the lowest wins', async () => {
  const pid = eHall.periods[0].id;
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { offers: [{ title: 'خطأ', kind: 'percent', value: 95, from: D1, to: D3 }] } }, 400, 'BAD_INPUT');
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { offers: [{ title: 'خطأ', kind: 'amount', value: 100, from: D3, to: D1 }] } }, 400, 'BAD_DATE');
  const h = await patchE({
    options: { offers: true },
    offers: [
      { title: 'عرض الشتاء', kind: 'percent', value: 25, from: D1, to: D1 },
      { title: 'سعر خاص', kind: 'price', value: 2500, from: D1, to: D1, eventTypeId: eTypes['خطوبة'] },
      { title: 'انتهى', kind: 'amount', value: 1000, from: addDaysIso(today, -10), to: addDaysIso(today, -1) },
      { title: 'يوم آخر', kind: 'amount', value: 1000, from: D1, to: D1, weekdays: [(new Date(`${D1}T00:00:00Z`).getUTCDay() + 1) % 7] },
    ],
  });
  eq(h.offersAll.length, 4, 'all kept for the owner');
  const pub = await good('GET', `/api/halls/${eHall.id}`);
  eq(pub.offers.map((o) => o.title).sort().join('،'), ['سعر خاص', 'عرض الشتاء', 'يوم آخر'].sort().join('،'), 'running offers shown, the past one not');
  const wed = await good('POST', '/api/bookings', { token: eCust2, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['عرس'] } });
  eq(wed.listPrice, 7000, 'before the offer');
  eq(wed.price, 5250, '25% off');
  eq(wed.deposit, 500, 'deposit unchanged');
  await good('POST', `/api/bookings/${wed.id}/cancel`, { token: eCust2 });
  const eng = await good('POST', '/api/bookings', { token: eCust2, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['خطوبة'] } });
  eq(eng.price, 2500, 'the occasion\'s set price beats 25% off 4000');
  await good('POST', `/api/bookings/${eng.id}/cancel`, { token: eCust2 });
  const other = await good('POST', '/api/bookings', { token: eCust2, json: { hallId: eHall.id, date: D2, periodId: pid, ...person, eventTypeId: eTypes['عرس'] } });
  eq(other.price, 7000, 'no offer on another day');
  await good('POST', `/api/bookings/${other.id}/cancel`, { token: eCust2 });
  await patchE({ options: { offers: false } });
  eq((await good('GET', `/api/halls/${eHall.id}`)).offers.length, 0, 'turned off: none shown');
  const off = await good('POST', '/api/bookings', { token: eCust2, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['عرس'] } });
  eq(off.price, 7000, 'turned off: full price');
  await good('POST', `/api/bookings/${off.id}/cancel`, { token: eCust2 });
  // An offer cannot name an occasion taken off the list in the same save; nothing of that save is kept.
  const types = (await ownerOf(eHall)).eventTypesAll;
  await refused(
    'PATCH',
    `/api/owner/halls/${eHall.id}`,
    {
      token: eOwner,
      json: {
        eventTypes: types.filter((t) => t.name !== 'عقيقة').map((t) => ({ id: t.id, name: t.name, prices: t.prices })),
        offers: [{ title: 'للعقيقة', kind: 'amount', value: 100, from: D1, to: D1, eventTypeId: eTypes['عقيقة'] }],
      },
    },
    400,
    'BAD_INPUT',
  );
  eq((await ownerOf(eHall)).eventTypesAll.length, 7, 'the occasion is still there');
});

await check('a hall may keep its taken days to itself: customers see none of them, its staff do, a taken day is still refused', async () => {
  const pid = eHall.periods[0].id;
  const state = async (token) => (await good('GET', `/api/halls/${eHall.id}/availability?from=${D1}&to=${D1}`, token ? { token } : {}))[0].periods[pid];
  const listed = async () => (await good('GET', `/api/halls?date=${D1}`)).find((h) => h.id === eHall.id);
  const taken = await good('POST', '/api/bookings', { token: eCust2, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['عرس'] } });
  eq(await state(), 'tentative', 'shown while the switch is off');
  ok((await listed()).nextFree, 'the nearest free day is told');
  await patchE({ options: { hideDays: true } });
  eq((await good('GET', `/api/halls/${eHall.id}`)).features.hideDays, true, 'announced');
  eq(await state(), 'free', 'a visitor sees an open day');
  eq(await state(eCust2), 'free', 'so does a customer');
  eq(await state(eOwner), 'tentative', 'the hall sees what is there');
  const card = await listed();
  eq(card.nextFree, null, 'no nearest free day');
  eq(card.freeOnDate, true, 'may be asked for');
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D1, periodId: pid, ...person, eventTypeId: eTypes['عرس'] } }, 409, 'SLOT_TAKEN');
  const past = await good('GET', `/api/halls/${eHall.id}/availability?from=${addDaysIso(today, -1)}&to=${today}`);
  ok(past.every((d) => d.state === 'past'), 'days gone by stay so');
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { hideDays: false } } });
  eq(await state(), 'tentative', 'not allowed by the developers: shown again');
  await refused('PATCH', `/api/owner/halls/${eHall.id}`, { token: eOwner, json: { options: { hideDays: true } } }, 403, 'NOT_ALLOWED');
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { hideDays: true } } });
  await patchE({ options: { hideDays: false } });
  await good('POST', `/api/bookings/${taken.id}/cancel`, { token: eCust2 });
});

let group;
await check('several days in one booking need the hall to take them; the days are checked', async () => {
  const pid = eHall.periods[0].id;
  const days = [{ date: D1, eventTypeId: eTypes['حنّة'] }, { date: D2, eventTypeId: eTypes['عرس'] }];
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, periodId: pid, ...person, days } }, 400, 'NO_MULTI_DAY');
  await patchE({ options: { multiDay: true } });
  eq((await good('GET', `/api/halls/${eHall.id}`)).features.multiDay, true, 'announced');
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, periodId: pid, ...person, days: [{ date: D1, eventTypeId: eTypes['عرس'] }, { date: D1, eventTypeId: eTypes['عرس'] }] } }, 400, 'SAME_DAY');
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, periodId: pid, ...person, days: [{ date: D1, eventTypeId: eTypes['عرس'] }, { date: addDaysIso(D1, 20), eventTypeId: eTypes['عرس'] }] } }, 400, 'GROUP_SPAN');
  const eight = Array.from({ length: 8 }, (_, i) => ({ date: addDaysIso(D1, i), eventTypeId: eTypes['عرس'] }));
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, periodId: pid, ...person, days: eight } }, 400, 'TOO_MANY_DAYS');
});
await check('a booking of three days is three dates held together, each priced for its occasion, listed once for its customer', async () => {
  const pid = eHall.periods[0].id;
  const before = (await good('GET', '/api/notices', { token: eOwner })).length;
  group = await good('POST', '/api/bookings', {
    token: eCust,
    json: {
      hallId: eHall.id,
      periodId: pid,
      ...person,
      days: [{ date: D3, eventTypeId: eTypes['عرس'] }, { date: D1, eventTypeId: eTypes['حنّة'] }, { date: D2, eventTypeId: eTypes['عرس'] }],
    },
  });
  eq(group.date, D1, 'led by its first day');
  eq(group.groupId, group.id, 'its id names the group');
  eq(group.group.days.map((d) => d.date).join(','), [D1, D2, D3].join(','), 'days in order');
  eq(group.group.days.map((d) => d.eventType).join(','), 'حنّة,عرس,عرس', 'occasion per day');
  eq(group.group.price, 4000 + 7000 + 7000, 'total');
  eq(group.group.deposit, 1500, 'a deposit per day');
  const mine = await good('GET', '/api/bookings', { token: eCust });
  eq(mine.filter((b) => b.status === 'tentative').length, 1, 'listed once');
  const hallSide = (await good('GET', `/api/owner/halls/${eHall.id}/bookings`, { token: eOwner })).filter((b) => b.groupId === group.id);
  eq(hallSide.length, 3, 'the hall sees each day');
  ok(hallSide.every((b) => b.group && b.group.days.length === 3), 'each day knows its booking');
  const calendar = await good('GET', `/api/halls/${eHall.id}/availability?from=${D1}&to=${D3}`);
  eq(calendar.filter((d) => d.date === D1 || d.date === D2 || d.date === D3).map((d) => d.state).join(','), 'tentative,tentative,tentative', 'all three held');
  const notices = await good('GET', '/api/notices', { token: eOwner });
  eq(notices.length - before, 1, 'one notice to the hall');
  ok(notices[0].body.includes('3 أيام'), 'the notice says how many days');
});
await check('a booking of several days counts as one hold', async () => {
  const single = await good('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D5, periodId: eHall.periods[0].id, ...person, eventTypeId: eTypes['عرس'] } });
  await refused('POST', '/api/bookings', { token: eCust, json: { hallId: eHall.id, date: D6, periodId: eHall.periods[0].id, ...person, eventTypeId: eTypes['عرس'] } }, 409, 'TOO_MANY_HOLDS');
  await good('POST', `/api/bookings/${single.id}/cancel`, { token: eCust });
});
await check('when one of the days is taken, none is booked', async () => {
  const pid = eHall.periods[0].id;
  const r = await api('POST', '/api/bookings', { token: eCust2, json: { hallId: eHall.id, periodId: pid, ...person, days: [{ date: D4, eventTypeId: eTypes['عرس'] }, { date: D3, eventTypeId: eTypes['عرس'] }] } });
  eq(r.status, 409, `refused: ${JSON.stringify(r.data)}`);
  eq(r.data.error.code, 'SLOT_TAKEN', 'code');
  ok(r.data.error.message.includes('لم يُحجز أي يوم'), 'says nothing was booked');
  const left = (await good('GET', `/api/owner/halls/${eHall.id}/bookings`, { token: eOwner })).filter((b) => b.date === D4 && ['tentative', 'review', 'confirmed'].includes(b.status));
  eq(left.length, 0, 'the free day was not kept');
  eq((await good('GET', `/api/halls/${eHall.id}/availability?from=${D4}&to=${D4}`))[0].state, 'free', 'still free');
});
await check('one receipt sent from any day covers every day; the hall\'s answer from any day applies to all', async () => {
  const second = group.group.days[1].id;
  const sent = await good('POST', `/api/bookings/${second}/receipt`, { token: eCust, json: { reference: 'TRX-GROUP' } });
  eq(sent.id, group.id, 'answered with the first day');
  eq(sent.group.days.map((d) => d.status).join(','), 'review,review,review', 'all sent');
  const third = group.group.days[2].id;
  const done = await good('POST', `/api/owner/bookings/${third}/decision`, { token: eOwner, json: { decision: 'confirm' } });
  eq(done.group.days.map((d) => d.status).join(','), 'confirmed,confirmed,confirmed', 'all confirmed');
  const told = (await good('GET', '/api/notices', { token: eCust })).filter((n) => n.title === 'تم تأكيد حجزك');
  eq(told.length, 1, 'the customer is told once');
  eq(told[0].bookingId, group.id, 'about the first day');
  // A cancellation by the hall covers every day, and the deposit is owed back once per booking.
  const cancelled = await good('POST', `/api/owner/bookings/${group.id}/decision`, { token: eOwner, json: { decision: 'cancel', note: 'صيانة', refund: true } });
  eq(cancelled.group.days.map((d) => d.status).join(','), 'cancelled,cancelled,cancelled', 'all cancelled');
  ok(cancelled.refundDue, 'deposit owed');
  const refunded = await good('POST', `/api/owner/bookings/${third}/refunded`, { token: eOwner });
  ok(!refunded.refundDue, 'returned');
  const rows = (await good('GET', `/api/owner/halls/${eHall.id}/bookings`, { token: eOwner })).filter((b) => b.groupId === group.id);
  ok(rows.every((b) => !b.refundDue && b.refundedAt), 'every day marked returned');
});
await check('a hold of several days lapses whole, with one notice', async () => {
  const pid = eHall.periods[0].id;
  const g = await good('POST', '/api/bookings', { token: eCust3, json: { hallId: eHall.id, periodId: pid, ...person, days: [{ date: D1, eventTypeId: eTypes['عرس'] }, { date: D2, eventTypeId: eTypes['عرس'] }] } });
  await db.prepare('UPDATE bookings SET expires_at = ? WHERE group_id = ?').bind(Date.now() - 1000, g.id).run();
  await (await mf.getWorker()).scheduled({ cron: '* * * * *' });
  const after = await good('GET', `/api/bookings/${g.id}`, { token: eCust3 });
  eq(after.group.days.map((d) => d.status).join(','), 'expired,expired', 'both lapsed');
  eq((await good('GET', '/api/notices', { token: eCust3 })).filter((n) => n.title === 'انتهت مهلة الحجز المبدئي').length, 1, 'one notice');
});
await check('a customer cancelling any day cancels the booking', async () => {
  const pid = eHall.periods[0].id;
  const g = await good('POST', '/api/bookings', { token: eCust3, json: { hallId: eHall.id, periodId: pid, ...person, days: [{ date: D1, eventTypeId: eTypes['عرس'] }, { date: D2, eventTypeId: eTypes['عرس'] }] } });
  const c = await good('POST', `/api/bookings/${g.group.days[1].id}/cancel`, { token: eCust3 });
  eq(c.group.days.map((d) => d.status).join(','), 'cancelled,cancelled', 'both cancelled');
  eq((await good('GET', `/api/halls/${eHall.id}/availability?from=${D2}&to=${D2}`))[0].state, 'free', 'free again');
});
await check('the developers can stop a hall taking several days at once', async () => {
  await good('PATCH', `/api/admin/halls/${eHall.id}`, { token: admin, json: { features: { multiDay: false } } });
  eq((await good('GET', `/api/halls/${eHall.id}`)).features.multiDay, false, 'off for customers');
  await refused('POST', '/api/bookings', { token: eCust3, json: { hallId: eHall.id, periodId: eHall.periods[0].id, ...person, days: [{ date: D1, eventTypeId: eTypes['عرس'] }, { date: D2, eventTypeId: eTypes['عرس'] }] } }, 400, 'NO_MULTI_DAY');
  eq((await ownerOf(eHall)).options.multiDay, true, 'the owner\'s own switch is kept');
});

console.log('\nEmployees: accounts, permissions, shifts and attendance');
const wOwner = await login('w.owner@example.com', 'صاحب صالة الموظفين');
const wHall = await openHall('صالة الموظفين', wOwner);
const wCust = await login('w.c1@example.com', 'زبون صالة الموظفين');
const W1 = plain(70);
const W2 = plainAfter(W1);
const W3 = plainAfter(W2);
const staffUrl = `/api/owner/halls/${wHall.id}/staff`;
const shiftsUrl = `/api/owner/halls/${wHall.id}/shifts`;
const staffLogin = async (username, password, ip) => (await good('POST', '/api/auth/staff', { json: { username, password }, ip })).token;
const wStaff = {};
let wDesk, wBoss, wWaiter, wDecider;

await check('the owner keeps employees: some only on record, some with a username and password; permissions are tidied', async () => {
  wStaff.cook = await good('POST', staffUrl, { token: wOwner, json: { name: 'سالم الطباخ', job: 'kitchen', wage: 80, phone: '0921112233' } });
  eq(wStaff.cook.username, null, 'a record only');
  eq(wStaff.cook.phone, '0921112233', 'phone');
  wStaff.desk = await good('POST', staffUrl, { token: wOwner, json: { name: 'هدى الاستقبال', job: 'reception', perms: ['manual', 'nonsense'], username: 'Huda.Desk', password: 'desk-pass-1' } });
  eq(wStaff.desk.username, 'huda.desk', 'username kept in small letters');
  eq(wStaff.desk.perms.join(','), 'bookings,manual', 'adding bookings brings seeing them; unknown names dropped');
  wStaff.boss = await good('POST', staffUrl, { token: wOwner, json: { name: 'علي المدير', job: 'manager', perms: ['bookings', 'staff', 'settings'], username: 'ali.boss', password: 'boss-pass-1' } });
  wStaff.waiter = await good('POST', staffUrl, { token: wOwner, json: { name: 'مراد النادل', job: 'waiter', wage: 50, username: 'murad', password: 'waiter-pass' } });
  wStaff.decider = await good('POST', staffUrl, { token: wOwner, json: { name: 'نوري الحجوزات', job: 'reception', perms: ['decide'], username: 'nouri', password: 'nouri-pass' } });
  await refused('POST', staffUrl, { token: wOwner, json: { name: 'مكرر', username: 'HUDA.desk', password: 'other-pass-1' } }, 409, 'USERNAME_TAKEN');
  await refused('POST', staffUrl, { token: wOwner, json: { name: 'ضعيف', username: 'weak.one', password: '12345678' } }, 400, 'WEAK_PASSWORD');
  await refused('POST', staffUrl, { token: wOwner, json: { name: 'عربي', username: 'أحمد', password: 'good-pass-1' } }, 400, 'BAD_USERNAME');
  await refused('POST', staffUrl, { token: wOwner, json: { name: 'x' } }, 400, 'BAD_NAME');
  const list = await good('GET', staffUrl, { token: wOwner });
  eq(list.length, 5, 'five employees');
  await refused('GET', staffUrl, { token: owner }, 404, 'NOT_FOUND');
  await refused('GET', staffUrl, { token: wCust }, 404, 'NOT_FOUND');
});

await check('an employee signs in with the username and password; the account knows its hall, job and permissions', async () => {
  await refused('POST', '/api/auth/staff', { json: { username: 'huda.desk', password: 'wrong-pass' }, ip: '10.9.0.1' }, 401, 'BAD_LOGIN');
  await refused('POST', '/api/auth/staff', { json: { username: 'nobody.here', password: 'desk-pass-1' }, ip: '10.9.0.1' }, 401, 'BAD_LOGIN');
  wDesk = await staffLogin('HUDA.DESK', 'desk-pass-1', '10.9.0.1');
  const me = await good('GET', '/api/me', { token: wDesk });
  eq(me.provider, 'staff', 'provider');
  eq(me.hallIds.join(), wHall.id, 'the one hall');
  eq(me.staff.hallId, wHall.id, 'staff hall');
  eq(me.staff.hallName, 'صالة الموظفين', 'hall name');
  eq(me.staff.job, 'reception', 'job');
  eq(me.staff.perms.join(','), 'bookings,manual', 'perms');
  eq((await good('GET', '/api/me', { token: wOwner })).staff, null, 'an owner is not an employee');
  eq((await good('GET', '/api/owner/halls', { token: wDesk })).map((h) => h.id).join(), wHall.id, 'listed as their hall');
  wBoss = await staffLogin('ali.boss', 'boss-pass-1');
  wWaiter = await staffLogin('murad', 'waiter-pass');
  wDecider = await staffLogin('nouri', 'nouri-pass');
});

await check('five wrong passwords lock a username for a while', async () => {
  await good('POST', staffUrl, { token: wOwner, json: { name: 'للقفل', username: 'lock.me', password: 'lock-pass-1' } });
  for (let i = 0; i < 5; i++) await refused('POST', '/api/auth/staff', { json: { username: 'lock.me', password: `bad-${i}-pass` }, ip: `10.9.1.${i}` }, 401, 'BAD_LOGIN');
  await refused('POST', '/api/auth/staff', { json: { username: 'lock.me', password: 'lock-pass-1' }, ip: '10.9.1.9' }, 429, 'TOO_MANY');
});

await check('each employee reaches only what the owner allowed', async () => {
  // Reception: sees and adds bookings, closes days; does not answer requests, change the hall or see the staff.
  eq(Array.isArray(await good('GET', `/api/owner/halls/${wHall.id}/bookings`, { token: wDesk })), true, 'bookings');
  const manual = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wDesk, json: { date: W1, periodId: wHall.periods[0].id, customerName: 'زبون بالهاتف', customerPhone: '0925550001', status: 'confirmed' } });
  wStaff.booking = manual;
  await good('POST', `/api/owner/halls/${wHall.id}/blocks`, { token: wDesk, json: { date: W3, blocked: true } });
  await good('POST', `/api/owner/halls/${wHall.id}/blocks`, { token: wDesk, json: { date: W3, blocked: false } });
  await refused('POST', `/api/owner/bookings/${manual.id}/decision`, { token: wDesk, json: { decision: 'cancel' } }, 403, 'NO_PERMISSION');
  await refused('PATCH', `/api/owner/halls/${wHall.id}`, { token: wDesk, json: { about: 'تجربة' } }, 403, 'NO_PERMISSION');
  await refused('GET', staffUrl, { token: wDesk }, 403, 'NO_PERMISSION');
  eq((await good('GET', `/api/bookings/${manual.id}`, { token: wDesk })).customerPhone, '0925550001', 'opens a booking of the hall');
  // A waiter with no permissions: the hall and their own days, nothing else.
  eq((await good('GET', `/api/owner/halls/${wHall.id}`, { token: wWaiter })).id, wHall.id, 'the hall');
  await refused('GET', `/api/owner/halls/${wHall.id}/bookings`, { token: wWaiter }, 403, 'NO_PERMISSION');
  await refused('GET', `/api/bookings/${manual.id}`, { token: wWaiter }, 404, 'NOT_FOUND');
  await refused('GET', `/api/owner/halls/${wHall.id}/contacts`, { token: wWaiter }, 403, 'NO_PERMISSION');
  // Nobody reaches another hall.
  await refused('GET', `/api/owner/halls/${hall.id}`, { token: wBoss }, 404, 'NOT_FOUND');
  await refused('GET', `/api/owner/halls/${hall.id}/bookings`, { token: wDesk }, 404, 'NOT_FOUND');
});

await check('an employee allowed to change the hall cannot change where customers send money', async () => {
  const h = await good('PATCH', `/api/owner/halls/${wHall.id}`, { token: wBoss, json: { about: 'صالة واسعة' } });
  eq(h.about, 'صالة واسعة', 'saved');
  await refused('PATCH', `/api/owner/halls/${wHall.id}`, { token: wBoss, json: { payments: [{ kind: 'bank', provider: 'مصرف', holder: 'علي', number: '999' }] } }, 403, 'NO_PERMISSION');
  eq((await good('GET', `/api/owner/halls/${wHall.id}`, { token: wOwner })).payments[0].number, '1', 'payment account unchanged');
});

await check('a manager may keep the record-only staff; accounts and permissions stay with the owner', async () => {
  const helper = await good('POST', staffUrl, { token: wBoss, json: { name: 'عامل نظافة', job: 'cleaning' } });
  eq(helper.perms.length, 0, 'no permissions');
  await good('PATCH', `${staffUrl}/${helper.id}`, { token: wBoss, json: { wage: 40 } });
  await refused('POST', staffUrl, { token: wBoss, json: { name: 'بحساب', username: 'by.boss', password: 'boss-made-1' } }, 403, 'NO_PERMISSION');
  await refused('PATCH', `${staffUrl}/${helper.id}`, { token: wBoss, json: { perms: ['bookings'] } }, 403, 'NO_PERMISSION');
  await refused('PATCH', `${staffUrl}/${wStaff.desk.id}`, { token: wBoss, json: { wage: 10 } }, 403, 'NO_PERMISSION');
  await refused('PATCH', `${staffUrl}/${wStaff.boss.id}`, { token: wBoss, json: { wage: 10 } }, 403, 'NO_PERMISSION');
  await good('DELETE', `${staffUrl}/${helper.id}`, { token: wBoss });
});

await check('an employee allowed to answer requests hears the ring and can accept', async () => {
  let b = await good('POST', '/api/bookings', { token: wCust, json: { hallId: wHall.id, date: W2, periodId: wHall.periods[0].id, ...person } });
  b = await good('POST', `/api/bookings/${b.id}/receipt`, { token: wCust, json: { reference: '5521' } });
  ok((await good('GET', '/api/notices', { token: wDecider })).some((n) => n.kind === 'ring' && n.bookingId === b.id), 'the employee was rung');
  ok((await good('GET', '/api/notices', { token: wOwner })).some((n) => n.kind === 'ring' && n.bookingId === b.id), 'the owner too');
  eq((await good('GET', '/api/notices', { token: wDesk })).some((n) => n.bookingId === b.id), false, 'not reception, who cannot answer');
  const done = await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: wDecider, json: { decision: 'confirm' } });
  eq(done.status, 'confirmed', 'accepted');
  wStaff.paid = done;
});

await check('employee accounts do not book as customers, and their details stay with the owner', async () => {
  await refused('POST', '/api/bookings', { token: wWaiter, json: { hallId: hall.id, date: W2, periodId: hall.periods[0].id, ...person } }, 403, 'OWNER_ACCOUNT');
  await refused('PATCH', '/api/me', { token: wWaiter, json: { name: 'اسم آخر' } }, 400, 'STAFF_ACCOUNT');
});

await check('an employee changes their own password; the owner can set a new one, which signs every phone out', async () => {
  const second = await staffLogin('murad', 'waiter-pass');
  await good('POST', '/api/me/password', { token: wWaiter, json: { current: 'waiter-pass', next: 'waiter-pass-2' } });
  eq(await good('GET', '/api/me', { token: second }), null, 'the other phone is out');
  eq((await good('GET', '/api/me', { token: wWaiter })).staff.job, 'waiter', 'this phone stays in');
  await good('PATCH', `${staffUrl}/${wStaff.waiter.id}`, { token: wOwner, json: { password: 'set-by-owner' } });
  eq(await good('GET', '/api/me', { token: wWaiter }), null, 'signed out');
  wWaiter = await staffLogin('murad', 'set-by-owner');
});

await check('a stopped employee is out at once and cannot sign in until started again', async () => {
  await good('PATCH', `${staffUrl}/${wStaff.desk.id}`, { token: wOwner, json: { active: false } });
  eq(await good('GET', '/api/me', { token: wDesk }), null, 'signed out');
  await refused('POST', '/api/auth/staff', { json: { username: 'huda.desk', password: 'desk-pass-1' } }, 403, 'STAFF_OFF');
  await good('PATCH', `${staffUrl}/${wStaff.desk.id}`, { token: wOwner, json: { active: true } });
  wDesk = await staffLogin('huda.desk', 'desk-pass-1');
});

await check('the owner changes what an employee may do; it applies on the next request', async () => {
  await good('PATCH', `${staffUrl}/${wStaff.desk.id}`, { token: wOwner, json: { perms: ['bookings'] } });
  await refused('POST', `/api/owner/halls/${wHall.id}/blocks`, { token: wDesk, json: { date: W3, blocked: true } }, 403, 'NO_PERMISSION');
  eq((await good('GET', '/api/me', { token: wDesk })).staff.perms.join(), 'bookings', 'the account says so');
  await good('PATCH', `${staffUrl}/${wStaff.desk.id}`, { token: wOwner, json: { perms: ['manual'] } });
});

let wShifts;
await check('employees are put on a booking, once each; a closed booking takes nobody', async () => {
  wShifts = await good('POST', shiftsUrl, { token: wBoss, json: { bookingId: wStaff.booking.id, staffIds: [wStaff.cook.id, wStaff.waiter.id], task: 'خدمة العشاء' } });
  eq(wShifts.length, 2, 'two on it');
  eq(wShifts.every((s) => s.date === W1 && s.status === 'planned'), true, 'on the booking date, planned');
  eq(wShifts.find((s) => s.staffId === wStaff.cook.id).wage, 80, 'the employee\'s usual wage');
  eq(wShifts[0].booking.customerName, 'زبون بالهاتف', 'with the booking');
  const again = await good('POST', shiftsUrl, { token: wBoss, json: { bookingId: wStaff.booking.id, staffIds: [wStaff.cook.id, wStaff.boss.id] } });
  eq(again.length, 3, 'one more, the cook not twice');
  const cancelled = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: W3, periodId: wHall.periods[0].id, customerName: 'سيُلغى', customerPhone: '0925550002', status: 'confirmed' } });
  await good('POST', `/api/owner/bookings/${cancelled.id}/decision`, { token: wOwner, json: { decision: 'cancel' } });
  await refused('POST', shiftsUrl, { token: wBoss, json: { bookingId: cancelled.id, staffIds: [wStaff.cook.id] } }, 409, 'STATE');
  await refused('POST', shiftsUrl, { token: wBoss, json: { bookingId: wStaff.paid.id, staffIds: ['someone-else'] } }, 400, 'BAD_INPUT');
  const day = await good('POST', shiftsUrl, { token: wBoss, json: { date: W3, staffIds: [wStaff.cook.id], task: 'تنظيف بعد المناسبة', wage: 30 } });
  eq(day.length, 1, 'a day with no booking');
  eq(day[0].booking, null, 'no booking');
  eq(day[0].wage, 30, 'wage given');
  await refused('POST', shiftsUrl, { token: wDesk, json: { date: W3, staffIds: [wStaff.cook.id] } }, 403, 'NO_PERMISSION');
  eq((await good('GET', `${shiftsUrl}?bookingId=${wStaff.booking.id}`, { token: wOwner })).length, 3, 'listed by booking');
  eq((await good('GET', `${shiftsUrl}?from=${W1}&to=${W3}`, { token: wOwner })).length, 4, 'listed by dates');
});

await check('attendance: present stamps the time, leaving needs coming first, absent clears both', async () => {
  const cook = wShifts.find((s) => s.staffId === wStaff.cook.id);
  const waiter = wShifts.find((s) => s.staffId === wStaff.waiter.id);
  await refused('PATCH', `${shiftsUrl}/${cook.id}`, { token: wBoss, json: { checkOut: true } }, 400, 'STATE');
  let s = await good('PATCH', `${shiftsUrl}/${cook.id}`, { token: wBoss, json: { status: 'present' } });
  ok(s.checkIn > Date.now() - 60_000, 'checked in now');
  s = await good('PATCH', `${shiftsUrl}/${cook.id}`, { token: wBoss, json: { checkOut: true } });
  ok(s.checkOut >= s.checkIn, 'checked out');
  s = await good('PATCH', `${shiftsUrl}/${waiter.id}`, { token: wBoss, json: { status: 'late', note: 'تأخر نصف ساعة' } });
  eq(s.status, 'late', 'late');
  s = await good('PATCH', `${shiftsUrl}/${waiter.id}`, { token: wBoss, json: { status: 'absent' } });
  eq(s.checkIn, null, 'cleared');
  await good('PATCH', `${shiftsUrl}/${waiter.id}`, { token: wBoss, json: { status: 'present' } });
  await refused('PATCH', `${shiftsUrl}/${waiter.id}`, { token: wBoss, json: { status: 'sleeping' } }, 400, 'BAD_INPUT');
});

await check('wages owed add up per employee; only the owner or the accountant marks them paid', async () => {
  let cook = (await good('GET', staffUrl, { token: wOwner })).find((s) => s.id === wStaff.cook.id);
  eq(cook.shifts, 1, 'one day worked');
  eq(cook.due, 80, 'owed for it (the planned day is not owed yet)');
  const shift = wShifts.find((s) => s.staffId === wStaff.cook.id);
  await refused('PATCH', `${shiftsUrl}/${shift.id}`, { token: wBoss, json: { paid: true } }, 403, 'NO_PERMISSION');
  await good('PATCH', `${shiftsUrl}/${shift.id}`, { token: wOwner, json: { paid: true } });
  cook = (await good('GET', staffUrl, { token: wOwner })).find((s) => s.id === wStaff.cook.id);
  eq(cook.due, 0, 'nothing owed');
  await refused('DELETE', `${shiftsUrl}/${shift.id}`, { token: wOwner }, 409, 'PAID');
  await refused('DELETE', `${staffUrl}/${wStaff.cook.id}`, { token: wOwner }, 409, 'HAS_SHIFTS');
});

await check('an employee sees their own days of work, without the customer\'s number', async () => {
  const mine = await good('GET', '/api/staff/shifts', { token: wWaiter });
  eq(mine.length, 1, 'one day');
  eq(mine[0].task, 'خدمة العشاء', 'task');
  eq(mine[0].booking.customerName, 'زبون بالهاتف', 'whose event');
  eq(JSON.stringify(mine).includes('0925550001'), false, 'no phone number');
  eq((await good('GET', '/api/staff/shifts', { token: wOwner })).length, 0, 'an owner has none');
});

await check('taking away a login deletes the account; the record and its days stay, and the name is free again', async () => {
  const s = await good('PATCH', `${staffUrl}/${wStaff.waiter.id}`, { token: wOwner, json: { removeLogin: true } });
  eq(s.username, null, 'no login');
  eq(await good('GET', '/api/me', { token: wWaiter }), null, 'signed out');
  await refused('POST', '/api/auth/staff', { json: { username: 'murad', password: 'set-by-owner' } }, 401, 'BAD_LOGIN');
  eq((await good('GET', `${shiftsUrl}?bookingId=${wStaff.booking.id}`, { token: wOwner })).some((t) => t.staffId === wStaff.waiter.id), true, 'days kept');
  const back = await good('PATCH', `${staffUrl}/${wStaff.waiter.id}`, { token: wOwner, json: { username: 'murad', password: 'new-login-1' } });
  eq(back.username, 'murad', 'a login again');
  wWaiter = await staffLogin('murad', 'new-login-1');
});

await check('with the system withheld by the developers, employees are out and the staff pages close', async () => {
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { erp: false } } });
  const me = await good('GET', '/api/me', { token: wDesk });
  eq(me.staff, null, 'no hall');
  eq(me.hallIds.length, 0, 'no hall ids');
  await refused('GET', `/api/owner/halls/${wHall.id}/bookings`, { token: wDesk }, 404, 'NOT_FOUND');
  await refused('POST', '/api/auth/staff', { json: { username: 'ali.boss', password: 'boss-pass-1' } }, 403, 'STAFF_OFF');
  await refused('GET', staffUrl, { token: wOwner }, 403, 'ERP_OFF');
  eq((await good('GET', '/api/notices', { token: wDecider })).length >= 0, true, 'still answers');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { erp: true } } });
  eq((await good('GET', '/api/me', { token: wDesk })).staff.hallId, wHall.id, 'back');
});


await check('the developers see an employee account for what it is, and do not make it an owner or an admin', async () => {
  const id = await idOf(wDesk);
  const list = await good('GET', '/api/admin/users?filter=staff', { token: admin });
  ok(list.users.some((u) => u.id === id && u.worksAt === 'صالة الموظفين'), 'listed as an employee of the hall');
  ok(!(await good('GET', '/api/admin/users?filter=customers', { token: admin })).users.some((u) => u.id === id), 'not as a customer');
  const one = await good('GET', `/api/admin/users/${id}`, { token: admin });
  eq(one.user.username, 'huda.desk', 'username');
  eq(one.worksAt.name, 'صالة الموظفين', 'hall');
  await refused('POST', `/api/admin/halls/${hall.id}/members`, { token: admin, json: { userId: id } }, 409, 'STAFF_ACCOUNT');
  await refused('PATCH', `/api/admin/users/${id}`, { token: admin, json: { role: 'admin' } }, 409, 'STAFF_ACCOUNT');
  const log = await good('GET', '/api/admin/audit', { token: admin });
  ok(log.some((r) => r.by === 'هدى الاستقبال (@huda.desk)'), 'the log names the employee and the username');
});

console.log('\nFood and hospitality: the menu, caterers, each event\'s food and the store');
const foodUrl = `/api/owner/halls/${wHall.id}/food`;
const storeUrl = `/api/owner/halls/${wHall.id}/store`;
const food = {};
let wCook;
const F1 = plainAfter(W3);

await check('the kitchen is reached with the food permission; others are refused', async () => {
  const cook = await good('PATCH', `${staffUrl}/${wStaff.cook.id}`, { token: wOwner, json: { username: 'salem.cook', password: 'cook-pass-1', perms: ['food'] } });
  eq(cook.perms.join(','), 'food', 'food only');
  wCook = await staffLogin('salem.cook', 'cook-pass-1');
  eq((await good('GET', `${foodUrl}/menu`, { token: wCook })).items.length, 0, 'an empty menu');
  await refused('GET', `${foodUrl}/menu`, { token: wDesk }, 403, 'NO_PERMISSION');
  await refused('GET', storeUrl, { token: wBoss }, 403, 'NO_PERMISSION');
  await refused('GET', `${foodUrl}/menu`, { token: wCust }, 404, 'NOT_FOUND');
  await refused('GET', `/api/owner/halls/${hall.id}/food/menu`, { token: wCook }, 404, 'NOT_FOUND');
  // The kitchen does not see the bookings themselves.
  await refused('GET', `/api/owner/halls/${wHall.id}/bookings`, { token: wCook }, 403, 'NO_PERMISSION');
});

await check('the menu: dishes from the kitchen or a caterer, prices for the customer and costs for the hall', async () => {
  food.caterer = await good('POST', `${foodUrl}/caterers`, { token: wCook, json: { name: 'مطبخ الأفراح', phone: '0913334455' } });
  eq(food.caterer.phone, '0913334455', 'phone');
  await refused('POST', `${foodUrl}/caterers`, { token: wCook, json: { name: 'رقم خطأ', phone: '12' } }, 400, 'BAD_PHONE');
  await refused('POST', `${foodUrl}/caterers`, { token: wCook, json: { name: '  مطبخ الأفراح ' } }, 409, 'NAME_TAKEN');
  food.kuskus = await good('POST', `${foodUrl}/menu`, { token: wCook, json: { name: 'كسكسي باللحم', category: 'main', unit: 'person', price: 25, cost: 15, public: true } });
  food.juice = await good('POST', `${foodUrl}/menu`, { token: wCook, json: { name: 'عصير طبيعي', category: 'drinks', unit: 'person', price: 3, cost: 1, catererId: food.caterer.id, public: true } });
  food.cake = await good('POST', `${foodUrl}/menu`, { token: wOwner, json: { name: 'كيكة العرس', category: 'sweets', unit: 'event', price: 400, cost: 250, catererId: food.caterer.id } });
  const odd = await good('POST', `${foodUrl}/menu`, { token: wCook, json: { name: 'صنف غريب', category: 'pizza', unit: 'box' } });
  eq(odd.category + odd.unit, 'mainperson', 'unknown kinds become the usual ones');
  eq(odd.catererId, null, 'the hall\'s own kitchen');
  await refused('POST', `${foodUrl}/menu`, { token: wCook, json: { name: 'سالب', price: -5 } }, 400, 'BAD_INPUT');
  // A second click on «إضافة», or a rename onto another dish, does not make two of one name.
  await refused('POST', `${foodUrl}/menu`, { token: wCook, json: { name: 'كسكسي باللحم', price: 25 } }, 409, 'NAME_TAKEN');
  await refused('PATCH', `${foodUrl}/menu/${food.juice.id}`, { token: wCook, json: { name: 'كيكة العرس' } }, 409, 'NAME_TAKEN');
  await good('PATCH', `${foodUrl}/menu/${food.juice.id}`, { token: wCook, json: { name: 'عصير طبيعي', price: 3 } });
  await refused('POST', `${foodUrl}/menu`, { token: wCook, json: { name: 'متعهد غريب', catererId: 'nope' } }, 400, 'BAD_INPUT');
  await good('DELETE', `${foodUrl}/menu/${odd.id}`, { token: wCook });
  const menu = await good('GET', `${foodUrl}/menu`, { token: wCook });
  eq(menu.items.map((i) => i.name).join('|'), 'كسكسي باللحم|كيكة العرس|عصير طبيعي', 'listed by kind of dish');
  eq(menu.caterers.length, 1, 'one caterer');
  // What customers see: the dishes the hall chose to show, with prices and without costs.
  const page = await good('GET', `/api/halls/${wHall.id}`);
  eq(page.menu.map((i) => i.name).join('|'), 'كسكسي باللحم|عصير طبيعي', 'public dishes only');
  eq(page.menu[0].cost, undefined, 'no cost');
  await good('PATCH', `${foodUrl}/menu/${food.juice.id}`, { token: wCook, json: { active: false } });
  eq((await good('GET', `/api/halls/${wHall.id}`)).menu.length, 1, 'a stopped dish is not shown');
  await good('PATCH', `${foodUrl}/menu/${food.juice.id}`, { token: wCook, json: { active: true } });
  eq((await good('GET', '/api/halls?city=misrata')).some((h) => 'menu' in h), false, 'lists stay light');
});

await check('an event\'s food: from the menu or written in, quantities from the guests, in the order it goes out', async () => {
  food.booking = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: F1, periodId: wHall.periods[0].id, customerName: 'عرس آل سالم', customerPhone: '0925550002', guests: 200, eventType: 'عرس', status: 'confirmed' } });
  let e = await good('POST', `${foodUrl}/bookings/${food.booking.id}/lines`, {
    token: wCook,
    json: {
      arriveMin: 1200,
      serveMin: 1290,
      lines: [
        { itemId: food.kuskus.id },
        { itemId: food.juice.id, qty: 250, serveMin: 1230 },
        { name: 'تمر وحليب', category: 'hospitality', unit: 'tray', qty: 20, price: 10 },
        { itemId: food.cake.id, serveMin: 30 },
      ],
    },
  });
  eq(e.lines.map((l) => l.name).join('|'), 'عصير طبيعي|كسكسي باللحم|تمر وحليب|كيكة العرس', 'by serving time from the start, then kind; after midnight last');
  const k = e.lines.find((l) => l.name === 'كسكسي باللحم');
  eq(k.qty, 200, 'one plate a guest');
  eq(k.arriveMin, 1200, 'shared arrival time');
  eq(e.lines.find((l) => l.name === 'كيكة العرس').qty, 1, 'one for the whole event');
  eq(e.lines.find((l) => l.name === 'عصير طبيعي').catererName, 'مطبخ الأفراح', 'the caterer');
  eq(e.totals.price, 200 * 25 + 250 * 3 + 20 * 10 + 400, 'what the customer pays for food');
  eq(e.totals.cost, 200 * 15 + 250 * 1 + 250, 'what it costs the hall');
  eq(JSON.stringify(e).includes('0925550002'), false, 'no customer phone for the kitchen');
  await refused('POST', `${foodUrl}/bookings/${food.booking.id}/lines`, { token: wCook, json: { lines: [] } }, 400, 'BAD_INPUT');
  await refused('POST', `${foodUrl}/bookings/${food.booking.id}/lines`, { token: wCook, json: { lines: [{ itemId: 'gone' }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${foodUrl}/bookings/${food.booking.id}/lines`, { token: wDesk, json: { lines: [{ itemId: food.kuskus.id }] } }, 403, 'NO_PERMISSION');
  // A later price on the menu does not change an event already set.
  await good('PATCH', `${foodUrl}/menu/${food.kuskus.id}`, { token: wCook, json: { price: 30 } });
  e = await good('GET', `${foodUrl}?bookingId=${food.booking.id}`, { token: wCook });
  eq(e.lines.find((l) => l.name === 'كسكسي باللحم').price, 25, 'price kept');
  food.kLine = k.id;
});

await check('the night itself: what has come, what has gone out, and how many really came', async () => {
  let l = await good('PATCH', `${foodUrl}/lines/${food.kLine}`, { token: wCook, json: { status: 'arrived' } });
  ok(l.arrivedAt > 0 && l.servedAt === null, 'arrived');
  l = await good('PATCH', `${foodUrl}/lines/${food.kLine}`, { token: wCook, json: { status: 'served' } });
  ok(l.servedAt >= l.arrivedAt, 'served after it came');
  const juice = (await good('GET', `${foodUrl}?bookingId=${food.booking.id}`, { token: wCook })).lines.find((x) => x.name === 'عصير طبيعي');
  const straight = await good('PATCH', `${foodUrl}/lines/${juice.id}`, { token: wCook, json: { status: 'served' } });
  ok(straight.arrivedAt && straight.servedAt, 'served at once counts as come too');
  l = await good('PATCH', `${foodUrl}/lines/${food.kLine}`, { token: wCook, json: { status: 'planned' } });
  eq(l.arrivedAt, null, 'back to planned');
  await refused('PATCH', `${foodUrl}/lines/${food.kLine}`, { token: wCook, json: { status: 'eaten' } }, 400, 'BAD_INPUT');
  await refused('PATCH', `${foodUrl}/lines/${food.kLine}`, { token: wCook, json: { serveMin: 1500 } }, 400, 'BAD_INPUT');
  const e = await good('PATCH', `${foodUrl}/bookings/${food.booking.id}`, { token: wCook, json: { guestsActual: 180, foodNotes: 'طاولة بدون ملح' } });
  eq(e.booking.guestsActual, 180, 'guests who came');
  eq(e.booking.foodNotes, 'طاولة بدون ملح', 'notes');
  const day = await good('GET', `${foodUrl}?from=${F1}&to=${F1}`, { token: wCook });
  eq(day.length, 1, 'one event that day');
  eq(day[0].lines.length, 4, 'with its food');
  await refused('GET', `${foodUrl}?from=${F1}&to=${addDaysIso(F1, 90)}`, { token: wCook }, 400, 'BAD_DATE');
  await refused('DELETE', `${foodUrl}/caterers/${food.caterer.id}`, { token: wCook }, 409, 'IN_USE');
});

await check('a cancelled event keeps its food on the list, and takes no more', async () => {
  await good('POST', `/api/owner/bookings/${food.booking.id}/decision`, { token: wOwner, json: { decision: 'cancel', note: 'تأجيل' } });
  const day = await good('GET', `${foodUrl}?from=${F1}&to=${F1}`, { token: wCook });
  eq(day[0].booking.status, 'cancelled', 'still listed, as cancelled');
  await refused('POST', `${foodUrl}/bookings/${food.booking.id}/lines`, { token: wCook, json: { lines: [{ itemId: food.kuskus.id }] } }, 409, 'STATE');
  const line = day[0].lines.find((l) => l.name === 'تمر وحليب');
  await good('DELETE', `${foodUrl}/lines/${line.id}`, { token: wCook });
  eq((await good('GET', `${foodUrl}?bookingId=${food.booking.id}`, { token: wCook })).lines.length, 3, 'one dish less');
});

await check('the store: what comes in and goes out, never below zero, a stock-take, and undoing a mistake', async () => {
  let rice = await good('POST', storeUrl, { token: wCook, json: { name: 'رز', unit: 'كيلو', qty: 50, minQty: 10 } });
  eq(rice.qty, 50, 'what is there');
  eq(rice.low, false, 'enough');
  let r = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: '12,5', bookingId: wStaff.booking.id, party: 'المطبخ' } });
  eq(r.item.qty, 37.5, 'after taking some out');
  eq(r.move.booking.customerName, 'زبون بالهاتف', 'for which event');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 100 } }, 409, 'NOT_ENOUGH');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 1.234 } }, 400, 'BAD_INPUT');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 0 } }, 400, 'BAD_INPUT');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'in', qty: 1, date: addDaysIso(today, 5) } }, 400, 'BAD_DATE');
  const bought = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'in', qty: 20, cost: 300, party: 'مورد الجملة' } });
  eq(bought.item.qty, 57.5, 'after buying');
  eq(bought.move.cost, 300, 'what it cost');
  rice = await good('PATCH', `${storeUrl}/${rice.id}`, { token: wCook, json: { count: 55, minQty: 60 } });
  eq(rice.qty, 55, 'the stock-take sets the count');
  eq(rice.low, true, 'now below what the hall keeps');
  let moves = await good('GET', `${storeUrl}/moves?itemId=${rice.id}`, { token: wCook });
  eq(moves.length, 4, 'opening, out, in, stock-take');
  ok(moves.some((m) => m.kind === 'out' && m.qty === 2.5 && m.note.startsWith('جرد')), 'the difference recorded');
  r = await good('DELETE', `${storeUrl}/moves/${bought.move.id}`, { token: wCook });
  eq(r.item.qty, 35, 'the purchase undone');
  eq((await good('GET', `${storeUrl}/moves?itemId=${rice.id}`, { token: wCook })).some((m) => m.id === bought.move.id), false, 'and its movement gone');
  await refused('DELETE', `${storeUrl}/${rice.id}`, { token: wCook }, 409, 'HAS_MOVES');
  // Undoing what came in may not leave less than nothing; the movement then stays.
  const oil = await good('POST', storeUrl, { token: wCook, json: { name: 'زيت', unit: 'لتر' } });
  await refused('POST', storeUrl, { token: wCook, json: { name: 'رز', qty: 5 } }, 409, 'NAME_TAKEN');
  await refused('PATCH', `${storeUrl}/${oil.id}`, { token: wCook, json: { name: 'رز' } }, 409, 'NAME_TAKEN');
  eq((await good('PATCH', `${storeUrl}/${oil.id}`, { token: wCook, json: { name: 'زيت', unit: 'لتر' } })).name, 'زيت', 'its own name is not taken from itself');
  const oilIn = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: oil.id, kind: 'in', qty: 5 } });
  await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: oil.id, kind: 'out', qty: 4 } });
  await refused('DELETE', `${storeUrl}/moves/${oilIn.move.id}`, { token: wCook }, 409, 'NOT_ENOUGH');
  moves = await good('GET', `${storeUrl}/moves?itemId=${oil.id}`, { token: wCook });
  eq(moves.length, 2, 'both movements kept');
  eq((await good('GET', storeUrl, { token: wCook })).items.find((i) => i.id === oil.id).qty, 1, 'the count untouched');
  // An item added by mistake, even with an amount, goes; one never moved goes too.
  const mistake = await good('POST', storeUrl, { token: wCook, json: { name: 'خطأ', qty: 3 } });
  await good('DELETE', `${storeUrl}/${mistake.id}`, { token: wCook });
  const all = await good('GET', storeUrl, { token: wCook });
  eq(all.items.map((i) => i.name).sort().join(','), ['رز', 'زيت'].sort().join(','), 'the mistake is gone');
  ok(all.moves.length >= 5, 'the latest movements');
  await refused('GET', storeUrl, { token: wDesk }, 403, 'NO_PERMISSION');
});

const F2 = plainAfter(F1);
const F3 = plainAfter(F2);
const custUrl = `${foodUrl}/customer-food`;

await check('food from the customer: the usual for a new event, his list with its times, come and served, and nothing on the bill', async () => {
  food.own = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: F2, periodId: wHall.periods[0].id, customerName: 'عرس آل خليفة', customerPhone: '0925550007', guests: 250, eventType: 'عرس', status: 'confirmed' } });
  let e = await good('GET', `${foodUrl}?bookingId=${food.own.id}`, { token: wCook });
  eq(e.booking.foodSource, 'customer', 'a new event\'s food is from the customer');
  eq(e.lines.length + e.customerItems.length, 0, 'nothing yet');
  eq((await good('GET', `${foodUrl}?bookingId=${food.booking.id}`, { token: wCook })).booking.foodSource, 'hall', 'an event given the hall\'s dishes is the hall\'s');
  e = await good('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, {
    token: wCook,
    json: {
      arriveMin: 1140,
      serveMin: 1290,
      items: [
        { name: 'كسكسي باللحم', qty: 8, unit: 'صينية', note: 'يحتاج تسخين' },
        { name: 'حلويات', qty: '300', unit: 'قطعة', serveMin: 1380 },
        { name: 'عصير', qty: '4,5', unit: 'كرتونة', serveMin: 1230 },
        { name: 'كيكة العرس', arriveMin: null, serveMin: 30 },
      ],
    },
  });
  eq(e.customerItems.map((i) => i.name).join('|'), 'عصير|كسكسي باللحم|حلويات|كيكة العرس', 'in the order they go out, after midnight last');
  const k = e.customerItems.find((i) => i.name === 'كسكسي باللحم');
  eq(k.qty, 8, 'quantity');
  eq(k.unit, 'صينية', 'unit');
  eq(k.arriveMin, 1140, 'the shared arrival time');
  eq(k.byName, 'سالم الطباخ', 'who wrote it');
  eq(e.customerItems.find((i) => i.name === 'عصير').qty, 4.5, 'a half counts');
  eq(e.customerItems.find((i) => i.name === 'كيكة العرس').qty, null, 'not counted');
  eq(e.customerItems.find((i) => i.name === 'كيكة العرس').arriveMin, null, 'its own empty time');
  eq(e.totals.price + e.totals.cost, 0, 'preparing and serving it is in the hall\'s price');
  eq(e.lines.length, 0, 'no dishes from the hall');
  eq(JSON.stringify(e).includes('0925550007'), false, 'no customer phone for the kitchen');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [] } }, 400, 'BAD_INPUT');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [{ name: 'ر' }] } }, 400, 'BAD_NAME');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [{ name: 'رز', qty: -2 }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [{ name: 'رز', qty: 1.234 }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [{ name: 'رز' }], serveMin: 1500 } }, 400, 'BAD_INPUT');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wDesk, json: { items: [{ name: 'رز' }] } }, 403, 'NO_PERMISSION');
  await refused('POST', `${foodUrl}/bookings/${food.booking.id}/customer-food`, { token: wCook, json: { items: [{ name: 'رز' }] } }, 409, 'STATE');
  await refused('GET', `${foodUrl}?bookingId=${food.own.id}`, { token: wDesk }, 403, 'NO_PERMISSION');

  // The night: come, served, and back again by mistake.
  let i = await good('PATCH', `${custUrl}/${k.id}`, { token: wCook, json: { status: 'arrived' } });
  ok(i.arrivedAt > 0 && i.servedAt === null, 'come');
  i = await good('PATCH', `${custUrl}/${k.id}`, { token: wOwner, json: { status: 'served' } });
  ok(i.servedAt >= i.arrivedAt, 'served after it came');
  eq(i.byName, 'صاحب صالة الموظفين', 'who marked it');
  i = await good('PATCH', `${custUrl}/${k.id}`, { token: wCook, json: { status: 'planned' } });
  eq(i.arrivedAt, null, 'back to not come');
  const cake = e.customerItems.find((x) => x.name === 'كيكة العرس');
  i = await good('PATCH', `${custUrl}/${cake.id}`, { token: wCook, json: { status: 'served' } });
  ok(i.arrivedAt && i.servedAt, 'served at once counts as come too');
  await refused('PATCH', `${custUrl}/${k.id}`, { token: wCook, json: { status: 'eaten' } }, 400, 'BAD_INPUT');
  await refused('PATCH', `${custUrl}/${k.id}`, { token: wCook, json: { qty: 0 } }, 400, 'BAD_INPUT');
  await refused('PATCH', `${custUrl}/${k.id}`, { token: wDesk, json: { status: 'served' } }, 403, 'NO_PERMISSION');
  await refused('PATCH', `${custUrl}/nope`, { token: wCook, json: { status: 'served' } }, 404, 'NOT_FOUND');
  i = await good('PATCH', `${custUrl}/${k.id}`, { token: wCook, json: { name: 'كسكسي بالخضار', qty: '', unit: 'قدر', note: '' } });
  eq(`${i.name}|${i.qty}|${i.unit}|${i.note}`, 'كسكسي بالخضار|null|قدر|', 'edited');
  const juice = e.customerItems.find((x) => x.name === 'عصير');
  await good('DELETE', `${custUrl}/${juice.id}`, { token: wCook });
  e = await good('GET', `${foodUrl}?from=${F2}&to=${F2}`, { token: wCook });
  eq(e[0].customerItems.length, 3, 'one less');
  eq((await db.prepare('SELECT COUNT(*) AS n FROM booking_food WHERE booking_id = ?').bind(food.own.id).first()).n, 0, 'nothing from the hall for the bill');
  // Who prepares and serves: the employees put on the event.
  const staffed = await good('GET', `${foodUrl}?bookingId=${wStaff.booking.id}`, { token: wCook });
  eq(staffed.onDuty.map((s) => s.name).sort().join(','), ['سالم الطباخ', 'مراد النادل', 'علي المدير'].sort().join(','), 'on duty');
  eq(staffed.onDuty.find((s) => s.name === 'سالم الطباخ').job, 'kitchen', 'with their job');
  eq(JSON.stringify(staffed.onDuty).includes('wage'), false, 'and nothing of their pay');
});

await check('one event, both kinds: the customer\'s list and the hall\'s dishes side by side, and only the dishes on the bill', async () => {
  // The hall's coffee and juice next to the dinner the customer brings.
  let e = await good('POST', `${foodUrl}/bookings/${food.own.id}/lines`, { token: wCook, json: { lines: [{ itemId: food.juice.id }, { itemId: food.cake.id }] } });
  eq(e.lines.length, 2, 'the hall\'s dishes added');
  eq(e.customerItems.length, 3, 'the customer\'s list stays');
  eq(e.booking.foodSource, 'hall', 'labelled by its dishes');
  eq(e.totals.price, 250 * 3 + 400, 'the bill\'s food: the hall\'s dishes only');
  e = await good('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [{ name: 'تمر', qty: 5, unit: 'صينية' }] } });
  eq(`${e.lines.length}|${e.customerItems.length}`, '2|4', 'more from the customer, with the dishes still there');
  const bill = await good('GET', `/api/owner/halls/${wHall.id}/accounts/bookings/${food.own.id}`, { token: wOwner });
  eq(bill.totals.food, 250 * 3 + 400, 'the account counts the hall\'s dishes');
  eq(bill.lines.filter((l) => l.kind === 'food').map((l) => l.label).sort().join(','), ['عصير طبيعي', 'كيكة العرس'].sort().join(','), 'and nothing the customer brings');
  // What the page sent for a while to switch between the two changes nothing now.
  e = await good('PATCH', `${foodUrl}/bookings/${food.own.id}`, { token: wCook, json: { foodSource: 'customer', dropHallFood: true, guestsActual: 240 } });
  eq(`${e.lines.length}|${e.customerItems.length}|${e.booking.guestsActual}`, '2|4|240', 'no dish removed, the rest saved');
  await good('PATCH', `${foodUrl}/bookings/${food.own.id}`, { token: wCook, json: { foodSource: 'pizza' } });
  await refused('PATCH', `${foodUrl}/bookings/${food.own.id}`, { token: wDesk, json: { guestsActual: 1 } }, 403, 'NO_PERMISSION');
  // The dishes gone, the label follows.
  for (const l of e.lines) await good('DELETE', `${foodUrl}/lines/${l.id}`, { token: wCook });
  e = await good('GET', `${foodUrl}?bookingId=${food.own.id}`, { token: wCook });
  eq(`${e.booking.foodSource}|${e.totals.price}|${e.customerItems.length}`, 'customer|0|4', 'only the customer\'s food left');
  const tamr = e.customerItems.find((i) => i.name === 'تمر');
  await good('DELETE', `${custUrl}/${tamr.id}`, { token: wCook });
  // An older app knows only the hall's dishes: it adds and lists them as before.
  const other = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: F3, periodId: wHall.periods[0].id, customerName: 'خطوبة آل نصر', customerPhone: '0925550008', guests: 80, status: 'confirmed' } });
  e = await good('POST', `${foodUrl}/bookings/${other.id}/lines`, { token: wCook, json: { arriveMin: 1200, lines: [{ itemId: food.juice.id }] } });
  eq(`${e.lines[0].name}|${e.lines[0].qty}|${e.lines[0].arriveMin}|${e.totals.price}`, 'عصير طبيعي|80|1200|240', 'a dish for the guests, as before');
  const day = await good('GET', `${foodUrl}?from=${F2}&to=${F3}`, { token: wCook });
  eq(day.map((x) => `${x.booking.foodSource}:${x.lines.length}:${x.customerItems.length}`).join(','), 'customer:0:3,hall:1:0', 'each event with both lists');
});

await check('with food from the customer withheld by the developers, the kitchen is the hall\'s only, as before', async () => {
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { customerFood: false } } });
  const e = await good('GET', `${foodUrl}?bookingId=${food.own.id}`, { token: wCook });
  eq(e.booking.foodSource, 'hall', 'every event is the hall\'s');
  eq(e.customerItems.length, 0, 'no customer\'s list');
  await refused('POST', `${foodUrl}/bookings/${food.own.id}/customer-food`, { token: wCook, json: { items: [{ name: 'تمر' }] } }, 403, 'NOT_ALLOWED');
  const kept = (await db.prepare('SELECT id FROM customer_food WHERE booking_id = ? LIMIT 1').bind(food.own.id).first()).id;
  await refused('PATCH', `${custUrl}/${kept}`, { token: wCook, json: { status: 'served' } }, 403, 'NOT_ALLOWED');
  await refused('DELETE', `${custUrl}/${kept}`, { token: wCook }, 403, 'NOT_ALLOWED');
  eq((await good('PATCH', `${foodUrl}/bookings/${food.own.id}`, { token: wCook, json: { foodNotes: 'بدون بصل' } })).booking.foodNotes, 'بدون بصل', 'the rest works');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { customerFood: true } } });
  const back = await good('GET', `${foodUrl}?bookingId=${food.own.id}`, { token: wCook });
  eq(`${back.booking.foodSource}:${back.customerItems.length}`, 'customer:3', 'allowed again, all as it was');
});

const sumOf = (i) => Math.round(i.stock.reduce((n, s) => n + s.qty, 0) * 100) / 100;
const inPlace = (i, placeId) => i.stock.find((s) => s.placeId === placeId)?.qty ?? 0;

await check('more than one store: places, what each holds, moving within limits, and the total always the sum of the places', async () => {
  let s = await good('GET', storeUrl, { token: wCook });
  eq(s.places.length, 1, 'one place to start');
  const main = s.places[0];
  eq(`${main.name}|${main.main}|${main.active}`, 'المخزن الرئيسي|true|true', 'the main one');
  let rice = s.items.find((i) => i.name === 'رز');
  eq(inPlace(rice, main.id), 35, 'everything in it');
  eq(sumOf(rice), rice.qty, 'the total is the sum');
  // Places: their own names, the kitchen only with the food permission.
  let places = await good('POST', `${storeUrl}/places`, { token: wCook, json: { name: 'مخزن المطبخ' } });
  eq(places.map((p) => p.name).join('|'), 'المخزن الرئيسي|مخزن المطبخ', 'the main one first');
  const kitchen = places[1];
  eq(kitchen.main, false, 'not the main one');
  await refused('POST', `${storeUrl}/places`, { token: wCook, json: { name: ' مخزن المطبخ ' } }, 409, 'NAME_TAKEN');
  await refused('POST', `${storeUrl}/places`, { token: wCook, json: { name: 'م' } }, 400, 'BAD_NAME');
  await refused('POST', `${storeUrl}/places`, { token: wDesk, json: { name: 'مخزن' } }, 403, 'NO_PERMISSION');
  await refused('PATCH', `${storeUrl}/places/${kitchen.id}`, { token: wCook, json: { name: 'المخزن الرئيسي' } }, 409, 'NAME_TAKEN');

  // A transfer: never more than the place holds, and the total stays.
  let t = await good('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: main.id, to: kitchen.id, qty: 10, note: 'لعرس الخميس' } });
  eq(`${inPlace(t.item, main.id)}|${inPlace(t.item, kitchen.id)}|${t.item.qty}`, '25|10|35', 'carried, the total the same');
  eq(`${t.transfer.from.name}→${t.transfer.to.name}|${t.transfer.qty}|${t.transfer.byName}`, 'المخزن الرئيسي→مخزن المطبخ|10|سالم الطباخ', 'the transfer');
  const first = t.transfer;
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: kitchen.id, to: main.id, qty: 10.5 } }, 409, 'NOT_ENOUGH');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: kitchen.id, to: kitchen.id, qty: 1 } }, 400, 'SAME_PLACE');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: kitchen.id, to: main.id, qty: 0 } }, 400, 'BAD_INPUT');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, to: main.id, qty: 1 } }, 400, 'BAD_INPUT');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: 'nowhere', to: main.id, qty: 1 } }, 400, 'BAD_INPUT');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: kitchen.id, to: main.id, qty: 1, date: addDaysIso(today, 5) } }, 400, 'BAD_DATE');
  await refused('POST', `${storeUrl}/transfers`, { token: wDesk, json: { itemId: rice.id, from: kitchen.id, to: main.id, qty: 1 } }, 403, 'NO_PERMISSION');

  // In and out of one place: what is elsewhere does not count.
  let r = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 4, placeId: kitchen.id, bookingId: food.own.id } });
  eq(`${inPlace(r.item, kitchen.id)}|${r.item.qty}|${r.move.placeName}`, '6|31|مخزن المطبخ', 'out of the kitchen');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 7, placeId: kitchen.id } }, 409, 'NOT_ENOUGH');
  r = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'in', qty: 2.5, cost: 50, placeId: kitchen.id } });
  eq(`${inPlace(r.item, kitchen.id)}|${r.item.qty}`, '8.5|33.5', 'into the kitchen');
  const intoKitchen = r.move;
  // An app that knows one store: out of the main place when it has enough, else the first that has.
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 30 } }, 409, 'NOT_ENOUGH');
  r = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 20 } });
  eq(`${inPlace(r.item, main.id)}|${inPlace(r.item, kitchen.id)}`, '5|8.5', 'from the main place');
  r = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'out', qty: 7 } });
  eq(`${inPlace(r.item, main.id)}|${inPlace(r.item, kitchen.id)}|${r.item.qty}`, '5|1.5|6.5', 'from the kitchen, the only one with enough');
  eq(sumOf(r.item), r.item.qty, 'the total is the sum');

  // A stock-take in one place, and one of the whole store from an older app.
  rice = await good('PATCH', `${storeUrl}/${rice.id}`, { token: wCook, json: { count: 3, placeId: kitchen.id } });
  eq(`${inPlace(rice, kitchen.id)}|${rice.qty}`, '3|8', 'the kitchen counted');
  let moves = await good('GET', `${storeUrl}/moves?itemId=${rice.id}&placeId=${kitchen.id}`, { token: wCook });
  ok(moves.every((m) => m.placeId === kitchen.id), 'only the kitchen\'s movements');
  ok(moves.some((m) => m.note.startsWith('جرد') && m.note.includes('في مخزن المطبخ')), 'the stock-take names the place');
  rice = await good('PATCH', `${storeUrl}/${rice.id}`, { token: wCook, json: { count: 10 } });
  eq(`${inPlace(rice, main.id)}|${rice.qty}`, '7|10', 'the whole store counted: the difference in the main place');
  await refused('PATCH', `${storeUrl}/${rice.id}`, { token: wCook, json: { count: 1 } }, 409, 'COUNT_BY_PLACE');
  eq(sumOf(rice), rice.qty, 'the total is the sum');
  eq(rice.low, true, 'short on the total');

  // Undoing: a transfer goes back only while what came is still there; a movement in its own place.
  await refused('DELETE', `${storeUrl}/transfers/${first.id}`, { token: wCook }, 409, 'NOT_ENOUGH');
  t = await good('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: main.id, to: kitchen.id, qty: 2 } });
  r = await good('DELETE', `${storeUrl}/transfers/${t.transfer.id}`, { token: wCook });
  eq(`${inPlace(r.item, main.id)}|${inPlace(r.item, kitchen.id)}|${r.item.qty}`, '7|3|10', 'back as it was');
  await refused('DELETE', `${storeUrl}/transfers/${t.transfer.id}`, { token: wCook }, 404, 'NOT_FOUND');
  r = await good('DELETE', `${storeUrl}/moves/${intoKitchen.id}`, { token: wCook });
  eq(`${inPlace(r.item, kitchen.id)}|${r.item.qty}`, '0.5|7.5', 'what came into the kitchen undone');
  const list = await good('GET', `${storeUrl}/transfers?itemId=${rice.id}`, { token: wCook });
  eq(list.map((x) => x.id).join(), first.id, 'the transfers that stand');
  s = await good('GET', `${storeUrl}?placeId=${kitchen.id}`, { token: wCook });
  ok(s.moves.length > 0 && s.moves.every((m) => m.placeId === kitchen.id), 'one place\'s latest movements');
  eq(s.transfers.length, 1, 'and its transfers');
  eq(s.places.find((p) => p.id === kitchen.id).items, 1, 'one supply in the kitchen');
  ok(s.items.every((i) => sumOf(i) === i.qty), 'every total is the sum of its places');

  // Retiring: never the main place, never one with something in it.
  await refused('PATCH', `${storeUrl}/places/${main.id}`, { token: wCook, json: { active: false } }, 409, 'MAIN_PLACE');
  await refused('PATCH', `${storeUrl}/places/${kitchen.id}`, { token: wCook, json: { active: false } }, 409, 'NOT_EMPTY');
  await refused('DELETE', `${storeUrl}/places/${kitchen.id}`, { token: wCook }, 409, 'IN_USE');
  await refused('DELETE', `${storeUrl}/places/${main.id}`, { token: wCook }, 409, 'MAIN_PLACE');
  places = await good('PATCH', `${storeUrl}/places/${main.id}`, { token: wCook, json: { name: 'المخزن الكبير' } });
  eq(places[0].name, 'المخزن الكبير', 'the main one renamed');
  places = await good('POST', `${storeUrl}/places`, { token: wCook, json: { name: 'المخزن الخارجي' } });
  const outside = places.find((p) => p.name === 'المخزن الخارجي');
  places = await good('PATCH', `${storeUrl}/places/${outside.id}`, { token: wCook, json: { active: false } });
  eq(places.find((p) => p.id === outside.id).active, false, 'an empty place retired');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'in', qty: 1, placeId: outside.id } }, 409, 'PLACE_OFF');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: main.id, to: outside.id, qty: 1 } }, 409, 'PLACE_OFF');
  await good('PATCH', `${storeUrl}/places/${outside.id}`, { token: wCook, json: { active: true } });
  places = await good('DELETE', `${storeUrl}/places/${outside.id}`, { token: wCook });
  eq(places.length, 2, 'a place never used goes');

  // A new supply straight into a place; once it has moved, it is kept.
  const plates = await good('POST', storeUrl, { token: wCook, json: { name: 'صحون', unit: 'حبة', qty: 120, placeId: kitchen.id } });
  eq(`${inPlace(plates, kitchen.id)}|${inPlace(plates, main.id)}|${plates.qty}`, '120|0|120', 'in the kitchen');
  await good('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: plates.id, from: kitchen.id, to: main.id, qty: 20 } });
  await refused('DELETE', `${storeUrl}/${plates.id}`, { token: wCook }, 409, 'HAS_MOVES');
  // The rows behind it: the total in store_items is the sum over the places.
  const drift = await db.prepare('SELECT COUNT(*) AS n FROM store_items i WHERE ABS(i.qty - (SELECT COALESCE(SUM(qty), 0) FROM store_stock s WHERE s.item_id = i.id)) > 0.001').first();
  eq(drift.n, 0, 'no total apart from its places');
});

await check('with one store only (the developers\' switch), the store works as before and the places close', async () => {
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { multiStore: false } } });
  const s = await good('GET', storeUrl, { token: wCook });
  const [main, kitchen] = s.places;
  const rice = s.items.find((i) => i.name === 'رز');
  await refused('POST', `${storeUrl}/places`, { token: wCook, json: { name: 'مخزن ثالث' } }, 403, 'NOT_ALLOWED');
  await refused('PATCH', `${storeUrl}/places/${kitchen.id}`, { token: wCook, json: { name: 'اسم آخر' } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${storeUrl}/transfers`, { token: wCook, json: { itemId: rice.id, from: main.id, to: kitchen.id, qty: 1 } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'in', qty: 1, placeId: kitchen.id } }, 403, 'NOT_ALLOWED');
  const r = await good('POST', `${storeUrl}/moves`, { token: wCook, json: { itemId: rice.id, kind: 'in', qty: 3 } });
  eq(`${inPlace(r.item, main.id)}|${r.item.qty}`, `${inPlace(rice, main.id) + 3}|${rice.qty + 3}`, 'into the one store');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { multiStore: true } } });
  eq((await good('GET', storeUrl, { token: wCook })).places.length, 2, 'the places back');
});

await check('with the system withheld by the developers, the kitchen closes and the menu leaves the hall\'s page', async () => {
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { erp: false } } });
  await refused('GET', `${foodUrl}/menu`, { token: wOwner }, 403, 'ERP_OFF');
  eq((await good('GET', `/api/halls/${wHall.id}`)).menu.length, 0, 'no menu for customers');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { erp: true } } });
  eq((await good('GET', `/api/halls/${wHall.id}`)).menu.length, 2, 'back');
});

console.log('\nAccounts: each booking\'s bill and payments, expenses, the statement and the invoice');
const accUrl = `/api/owner/halls/${wHall.id}/accounts`;
const A1 = plain(150);
const A2 = plainAfter(A1);
const A3 = plainAfter(A2);
const A4 = plainAfter(A3);
const acc = {};
const htmlOf = (r) => new TextDecoder().decode(r.data);

await check('the accounts are reached with their own permission; reception and the kitchen are refused', async () => {
  acc.staff = await good('POST', staffUrl, { token: wOwner, json: { name: 'منى المحاسبة', job: 'accountant', perms: ['accounts'], username: 'mona.acc', password: 'mona-pass-1' } });
  acc.token = await staffLogin('mona.acc', 'mona-pass-1');
  acc.booking = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: A1, periodId: wHall.periods[0].id, customerName: 'عرس آل منصور', customerPhone: '0925550003', guests: 150, eventType: 'عرس', status: 'confirmed' } });
  const a = await good('GET', `${accUrl}/bookings/${acc.booking.id}`, { token: acc.token });
  eq(a.booking.code, acc.booking.code, 'the booking');
  eq(a.booking.customerPhone, null, 'no phone without the bookings permission');
  eq((await good('GET', `${accUrl}/bookings/${acc.booking.id}`, { token: wOwner })).booking.customerPhone, '0925550003', 'the owner sees it');
  await refused('GET', `${accUrl}/bookings/${acc.booking.id}`, { token: wDesk }, 403, 'NO_PERMISSION');
  await refused('GET', `${accUrl}/report?from=${today}`, { token: wCook }, 403, 'NO_PERMISSION');
  await refused('GET', `${accUrl}/bookings/${acc.booking.id}`, { token: owner }, 404, 'NOT_FOUND');
  await refused('GET', `/api/owner/halls/${hall.id}/accounts/bookings/${acc.booking.id}`, { token: owner }, 404, 'NOT_FOUND');
  await refused('GET', `${accUrl}/bookings/nope`, { token: wOwner }, 404, 'NOT_FOUND');
});

await check('a booking\'s bill: the rent, the food sold, extras and discounts; paid: the deposit, then payments', async () => {
  let a = await good('GET', `${accUrl}/bookings/${acc.booking.id}`, { token: acc.token });
  eq(a.lines.map((l) => `${l.kind}:${l.amount}`).join(), `rent:${acc.booking.price}`, 'the rent alone');
  eq(a.payments.map((p) => `${p.kind}:${p.amount}:${p.method}:${p.auto}`).join(), `deposit:${acc.booking.deposit}:cash:true`, 'the deposit, taken by hand');
  eq(a.totals.remaining, acc.booking.price - acc.booking.deposit, 'what is left');
  await good('POST', `${foodUrl}/bookings/${acc.booking.id}/lines`, { token: wOwner, json: { lines: [{ name: 'تمر وحليب', category: 'hospitality', unit: 'tray', qty: 10, price: 20 }, { name: 'ماء', category: 'drinks', unit: 'person', qty: 150, price: 0 }] } });
  a = await good('POST', `${accUrl}/bookings/${acc.booking.id}/charges`, { token: acc.token, json: { label: 'زينة إضافية', amount: 300 } });
  a = await good('POST', `${accUrl}/bookings/${acc.booking.id}/charges`, { token: acc.token, json: { label: 'خصم للجيران', amount: -100 } });
  eq(a.lines.map((l) => `${l.kind}:${l.label}:${l.amount}`).join('|'), `rent:إيجار القاعة:${acc.booking.price}|food:تمر وحليب:200|charge:زينة إضافية:300|charge:خصم للجيران:-100`, 'every line; food given free is left out');
  eq(a.totals.bill, acc.booking.price + 400, 'the bill');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/charges`, { token: acc.token, json: { label: 'صفر', amount: 0 } }, 400, 'BAD_INPUT');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/charges`, { token: acc.token, json: { label: 'x', amount: 5 } }, 400, 'BAD_NAME');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/charges`, { token: acc.token, json: { label: 'كسور', amount: 2.5 } }, 400, 'BAD_INPUT');
  a = await good('POST', `${accUrl}/bookings/${acc.booking.id}/payments`, { token: acc.token, json: { amount: 1000, method: 'card', note: 'دفعة ثانية' } });
  const pay = a.payments.find((p) => p.note === 'دفعة ثانية');
  eq(pay.date, today, 'paid today');
  eq(pay.byName, 'منى المحاسبة', 'who took it');
  eq(a.totals.paid, acc.booking.deposit + 1000, 'paid so far');
  eq(a.totals.remaining, acc.booking.price + 400 - acc.booking.deposit - 1000, 'left');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/payments`, { token: acc.token, json: { amount: 100, date: addDaysIso(today, 5) } }, 400, 'BAD_DATE');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/payments`, { token: acc.token, json: { amount: 0 } }, 400, 'BAD_INPUT');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/payments`, { token: acc.token, json: { kind: 'refund', amount: acc.booking.deposit + 1001 } }, 409, 'TOO_MUCH');
  // A payment written by mistake goes, and so does an extra.
  const extra = await good('POST', `${accUrl}/bookings/${acc.booking.id}/payments`, { token: acc.token, json: { amount: 50, date: addDaysIso(today, -3) } });
  const wrong = extra.payments.find((p) => p.amount === 50);
  eq(extra.payments.map((p) => p.amount).indexOf(50) < extra.payments.map((p) => p.amount).indexOf(1000), true, 'listed by day');
  a = await good('DELETE', `${accUrl}/payments/${wrong.id}`, { token: acc.token });
  eq(a.totals.paid, acc.booking.deposit + 1000, 'back as it was');
  await refused('DELETE', `${accUrl}/payments/${wrong.id}`, { token: acc.token }, 404, 'NOT_FOUND');
  acc.discount = a.lines.find((l) => l.amount === -100).id;
  acc.paymentId = pay.id;
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/payments`, { token: wDesk, json: { amount: 10 } }, 403, 'NO_PERMISSION');
});

await check('several days are one account, opened from any of its days', async () => {
  await good('PATCH', `/api/owner/halls/${wHall.id}`, { token: wOwner, json: { options: { multiDay: true } } });
  const b = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { periodId: wHall.periods[0].id, customerName: 'أفراح آل عمر', customerPhone: '0925550004', status: 'confirmed', days: [{ date: A2, eventType: 'حنة' }, { date: A3, eventType: 'عرس' }] } });
  const second = b.group.days[1].id;
  const a = await good('GET', `${accUrl}/bookings/${second}`, { token: wOwner });
  eq(a.booking.id, b.id, 'held by the first day');
  eq(a.lines.filter((l) => l.kind === 'rent').length, 2, 'the rent of each day');
  eq(a.lines[0].label.startsWith('إيجار اليوم 1'), true, 'labelled by day');
  eq(a.totals.paid, b.group.deposit, 'the deposits of both days');
  const p = await good('POST', `${accUrl}/bookings/${second}/payments`, { token: wOwner, json: { amount: 200 } });
  eq(p.totals.paid, b.group.deposit + 200, 'kept on the booking, whichever day it was taken on');
  acc.multi = b;
});

await check('a deposit sent from the app counts once the hall confirms it, and goes when it is given back', async () => {
  let b = await good('POST', '/api/bookings', { token: wCust, json: { hallId: wHall.id, date: A4, periodId: wHall.periods[0].id, ...person } });
  eq((await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner })).totals.paid, 0, 'nothing yet');
  await good('POST', `/api/bookings/${b.id}/receipt`, { token: wCust, json: { reference: 'TR-77' } });
  eq((await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner })).totals.paid, 0, 'not until the hall checks it');
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: wOwner, json: { decision: 'confirm' } });
  let a = await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner });
  eq(a.payments.map((p) => `${p.kind}:${p.method}:${p.date}`).join(), `deposit:transfer:${today}`, 'a transfer, on the day it was sent');
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: wOwner, json: { decision: 'cancel', note: 'عطل في القاعة', refund: true } });
  a = await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner });
  eq(a.lines.length, 0, 'a cancelled booking owes nothing');
  eq(a.totals.remaining, -b.deposit, 'the deposit is the customer\'s');
  eq(a.depositOwed, b.deposit, 'and is owed back');
  const report = await good('GET', `${accUrl}/report?from=${today}&to=${today}`, { token: wOwner });
  ok(report.dues.refunds.some((r) => r.bookingId === b.id && r.amount === b.deposit), 'listed as owed back');
  await good('POST', `/api/owner/bookings/${b.id}/refunded`, { token: wOwner });
  a = await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner });
  eq(a.payments.map((p) => p.kind).join(), 'deposit,refund', 'given back');
  eq(a.totals.remaining, 0, 'square');
  eq(a.depositOwed, 0, 'nothing owed');
  acc.app = b;
});

await check('a deposit taken by hand stays after a cancellation, until the hall writes down giving it back', async () => {
  const b = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: plainAfter(A4), periodId: wHall.periods[0].id, customerName: 'خطوبة آل علي', customerPhone: '0925550005', status: 'confirmed' } });
  await good('POST', `/api/owner/bookings/${b.id}/decision`, { token: wOwner, json: { decision: 'cancel' } });
  let a = await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner });
  eq(a.totals.paid, b.deposit, 'still held');
  eq(a.lines.map((l) => `${l.kind}:${l.amount}`).join(), `kept:${b.deposit}`, 'on the bill as kept');
  eq(a.totals.remaining, 0, 'the customer is owed nothing');
  // The hall keeps half as a fee and gives the rest back.
  await good('POST', `${accUrl}/bookings/${b.id}/charges`, { token: wOwner, json: { label: 'رسوم إلغاء', amount: b.deposit / 2 } });
  a = await good('POST', `${accUrl}/bookings/${b.id}/payments`, { token: wOwner, json: { kind: 'refund', amount: b.deposit / 2, method: 'cash' } });
  eq(a.totals.bill, b.deposit / 2, 'the fee is the bill');
  eq(a.totals.remaining, 0, 'square');
  // A booking still on hold has no deposit in yet.
  const held = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { date: plainAfter(plainAfter(A4)), periodId: wHall.periods[0].id, customerName: 'حجز مبدئي', customerPhone: '0925550006', status: 'tentative' } });
  eq((await good('GET', `${accUrl}/bookings/${held.id}`, { token: wOwner })).totals.paid, 0, 'nothing on a hold');
  await good('POST', `/api/owner/bookings/${held.id}/decision`, { token: wOwner, json: { decision: 'confirm' } });
  eq((await good('GET', `${accUrl}/bookings/${held.id}`, { token: wOwner })).totals.paid, held.deposit, 'in once confirmed');
});

await check('expenses: written in, linked to an event, changed and removed; wages and store purchases counted from their own records', async () => {
  const e = await good('POST', `${accUrl}/expenses`, { token: acc.token, json: { category: 'utilities', amount: 250, party: 'شركة الكهرباء', note: 'فاتورة الشهر' } });
  eq(e.date, today, 'today');
  eq(e.byName, 'منى المحاسبة', 'who wrote it');
  const f = await good('POST', `${accUrl}/expenses`, { token: acc.token, json: { category: 'food', amount: 1200, party: 'مطبخ الأفراح', bookingId: acc.multi.group.days[1].id, date: addDaysIso(today, -2) } });
  eq(f.bookingId, acc.multi.id, 'linked to the booking, not one of its days');
  eq(f.booking.customerName, 'أفراح آل عمر', 'named');
  const odd = await good('POST', `${accUrl}/expenses`, { token: acc.token, json: { category: 'party', amount: 10 } });
  eq(odd.category, 'other', 'an unknown kind is other');
  await refused('POST', `${accUrl}/expenses`, { token: acc.token, json: { category: 'rent', amount: 0 } }, 400, 'BAD_INPUT');
  await refused('POST', `${accUrl}/expenses`, { token: acc.token, json: { category: 'rent', amount: 10, date: addDaysIso(today, 4) } }, 400, 'BAD_DATE');
  await refused('POST', `${accUrl}/expenses`, { token: acc.token, json: { category: 'rent', amount: 10, bookingId: acc.booking.id + 'x' } }, 400, 'BAD_INPUT');
  const changed = await good('PATCH', `${accUrl}/expenses/${odd.id}`, { token: acc.token, json: { amount: 40, category: 'maintenance', bookingId: null } });
  eq(`${changed.amount}:${changed.category}:${changed.bookingId}`, '40:maintenance:null', 'changed');
  const list = await good('GET', `${accUrl}/expenses?from=${addDaysIso(today, -7)}&to=${today}`, { token: acc.token });
  eq(list.items.slice(0, 3).map((x) => x.amount).join(), '40,250,1200', 'latest first');
  eq(list.total, list.items.reduce((n, x) => n + x.amount, 0) + list.wages.amount + list.store.amount, 'the total');
  await good('DELETE', `${accUrl}/expenses/${odd.id}`, { token: acc.token });
  await refused('PATCH', `${accUrl}/expenses/${odd.id}`, { token: acc.token, json: { amount: 1 } }, 404, 'NOT_FOUND');
  // A wage marked paid in attendance counts as spent on the day it was paid.
  const before = (await good('GET', `${accUrl}/expenses?from=${today}&to=${today}`, { token: wOwner })).wages.amount;
  const [shift] = await good('POST', shiftsUrl, { token: wOwner, json: { staffIds: [wStaff.waiter.id], date: A1, wage: 70 } });
  await good('PATCH', `${shiftsUrl}/${shift.id}`, { token: wOwner, json: { status: 'present' } });
  const unpaid = (await good('GET', `${accUrl}/report?from=${A1}&to=${A1}`, { token: wOwner })).dues;
  ok(unpaid.wages >= 70 && unpaid.wageShifts >= 1, 'an unpaid wage is owed');
  await good('PATCH', `${shiftsUrl}/${shift.id}`, { token: wOwner, json: { paid: true } });
  eq((await good('GET', `${accUrl}/expenses?from=${today}&to=${today}`, { token: wOwner })).wages.amount, before + 70, 'counted once paid, on the day it was paid');
  await refused('GET', `${accUrl}/expenses?from=${today}&to=${addDaysIso(today, -1)}`, { token: wOwner }, 400, 'BAD_DATE');
  await refused('GET', `${accUrl}/expenses?from=${today}&to=${addDaysIso(today, 400)}`, { token: wOwner }, 400, 'BAD_DATE');
});

await check('the statement: sales by the day of the event, money in and out by the day it moved, and what is owed', async () => {
  const r = await good('GET', `${accUrl}/report?from=${addDaysIso(today, -7)}&to=${addDaysIso(A4, 10)}`, { token: acc.token });
  ok(r.sales.rent >= acc.booking.price + acc.multi.group.price, 'the rent of confirmed events');
  ok(r.sales.food >= 200, 'the food sold');
  eq(r.sales.total, r.sales.rent + r.sales.food + r.sales.charges, 'sales add up');
  eq(r.received.total, r.received.deposits + r.received.payments - r.received.refunds, 'money in adds up');
  ok(r.received.payments >= 1200, 'payments taken');
  ok(r.spent.byCategory.utilities >= 250 && r.spent.byCategory.food >= 1200, 'by kind');
  eq(r.net, r.received.total - r.spent.total, 'net');
  eq(r.months.reduce((n, m) => n + m.received, 0), r.received.total, 'months add up to the whole');
  const mine = r.dues.customers.find((x) => x.bookingId === acc.booking.id);
  eq(mine.remaining, acc.booking.price + 400 - acc.booking.deposit - 1000, 'what the customer still owes');
  eq(r.dues.customers.some((x) => x.bookingId === acc.app.id), false, 'not a cancelled booking');
  // Only what moved inside the days asked for.
  const old = await good('GET', `${accUrl}/report?from=${addDaysIso(today, -60)}&to=${addDaysIso(today, -30)}`, { token: acc.token });
  eq(old.received.total, 0, 'nothing came in then');
});

await check('the invoice and contract: the hall\'s terms, a short-lived link, every value escaped', async () => {
  await refused('PATCH', `${accUrl}/settings`, { token: wDesk, json: { contractTerms: 'x' } }, 403, 'NO_PERMISSION');
  const s = await good('PATCH', `${accUrl}/settings`, { token: wOwner, json: { contractTerms: '  العربون لا يُرد بعد التأكيد.\r\nيُدفع الباقي قبل المناسبة بأسبوع.  ' } });
  eq(s.contractTerms, 'العربون لا يُرد بعد التأكيد.\nيُدفع الباقي قبل المناسبة بأسبوع.', 'kept, tidied');
  eq((await good('GET', `${accUrl}/settings`, { token: acc.token })).contractTerms, s.contractTerms, 'read back');
  await good('POST', `${accUrl}/bookings/${acc.booking.id}/charges`, { token: wOwner, json: { label: '<img src=x onerror=alert(1)>', amount: 5 } });
  const link = await good('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner });
  ok(link.path.startsWith('/invoice/') && link.expiresIn === 900, 'a link for a while');
  const r = await api('GET', link.path);
  eq(r.status, 200, 'opens without signing in');
  const html = htmlOf(r);
  ok(html.includes(acc.booking.code) && html.includes('عرس آل منصور'), 'the booking');
  ok(html.includes('0925550003'), 'the phone, for the owner');
  ok(html.includes('العربون لا يُرد بعد التأكيد.'), 'the terms');
  ok(html.includes('&lt;img src=x onerror=alert(1)&gt;') && !html.includes('<img'), 'escaped');
  ok(/script-src 'nonce-[\w-]+'/.test(r.headers.get('content-security-policy')), 'scripts locked to the page\'s own');
  eq(r.headers.get('cache-control'), 'no-store', 'not cached');
  const mine = await good('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: acc.token });
  eq(htmlOf(await api('GET', mine.path)).includes('0925550003'), false, 'no phone for those who cannot see customers');
  eq((await api('GET', '/invoice/not-a-real-token-at-all-0000')).status, 404, 'an unknown link');
  eq((await api('GET', '/invoice/x')).status, 404, 'a malformed link');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wCook }, 403, 'NO_PERMISSION');
});

await check('the booking papers: a confirmation and a contract, the paid percent, each behind its switch', async () => {
  const a = await good('GET', `${accUrl}/bookings/${acc.booking.id}`, { token: wOwner });
  const pct = a.totals.bill > 0 ? (a.totals.paid >= a.totals.bill ? 100 : Math.floor((a.totals.paid / a.totals.bill) * 100)) : null;
  eq(a.totals.paidPercent, pct, 'the paid share, in whole percent');
  for (const kind of ['confirm', 'contract']) {
    const link = await good('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner, json: { kind } });
    const r = await api('GET', link.path);
    eq(r.status, 200, `${kind} opens`);
    const html = htmlOf(r);
    ok(html.includes(kind === 'confirm' ? 'تأكيد حجز' : 'عقد حجز قاعة'), `${kind}: its title`);
    ok(html.includes(acc.booking.code) && html.includes('0925550003'), `${kind}: the booking and the phone`);
    ok(html.includes('مكان الختم') && html.includes('التوقيع'), `${kind}: places to sign and stamp`);
    ok(html.includes('&lt;img src=x onerror=alert(1)&gt;') || kind === 'confirm', `${kind}: values escaped`);
    ok(!html.includes('<img src=x'), `${kind}: nothing raw`);
    if (pct !== null) ok(html.includes(`${pct}٪`), `${kind}: the paid percent`);
    ok(/img-src 'self'/.test(r.headers.get('content-security-policy')), `${kind}: may show the hall's logo`);
  }
  ok(htmlOf(await api('GET', (await good('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner, json: { kind: 'contract' } })).path)).includes('العربون لا يُرد بعد التأكيد.'), 'the contract carries the terms');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner, json: { kind: 'receipt' } }, 400, 'BAD_INPUT');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wCook, json: { kind: 'confirm' } }, 403, 'NO_PERMISSION');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { bookingPaper: false, depositPercent: false } } });
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner, json: { kind: 'confirm' } }, 403, 'NOT_ALLOWED');
  const inv = htmlOf(await api('GET', (await good('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner })).path));
  ok(inv.includes('فاتورة وعقد حجز') && !inv.includes('نسبة المدفوع'), 'the invoice alone, as before, without the percent');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { bookingPaper: true, depositPercent: true } } });
  const back = htmlOf(await api('GET', (await good('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner })).path));
  ok(!back.includes('فاتورة وعقد حجز') && (pct === null || back.includes('نسبة المدفوع')), 'with the papers on, the invoice is just the invoice');
});

await check('with the system withheld, the accounts close', async () => {
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { erp: false } } });
  await refused('GET', `${accUrl}/report?from=${today}`, { token: wOwner }, 403, 'ERP_OFF');
  await refused('POST', `${accUrl}/bookings/${acc.booking.id}/invoice`, { token: wOwner }, 403, 'ERP_OFF');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { erp: true } } });
  eq((await good('GET', `${accUrl}/report?from=${today}`, { token: wOwner })).from, today, 'open again');
});

console.log('\nThe booking card: who answers for the event, what the hall provides, the customer\'s things, work orders');
const cardUrl = (id) => `/api/owner/halls/${wHall.id}/card/${id}`;
const C1 = plainAfter(A4);
const C2 = plain(320);
const crd = {};

await check('a booking taken on the card: the two people who answer for it, the rent agreed, and the money paid by transfer', async () => {
  await good('PATCH', `${staffUrl}/${wStaff.desk.id}`, { token: wOwner, json: { perms: ['bookings', 'manual'] } });
  const q = await good('POST', `/api/owner/halls/${wHall.id}/quote`, { token: wDesk, json: { date: C1, periodId: wHall.periods[0].id, eventType: 'خطوبة' } });
  eq(q.days.length, 1, 'one day');
  ok(q.price > 0 && q.price === q.days[0].price, 'the rent the hall would ask');
  await refused('POST', `/api/owner/halls/${wHall.id}/quote`, { token: wCook, json: { date: C1, periodId: wHall.periods[0].id } }, 403, 'NO_PERMISSION');
  await refused('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wDesk, json: { card: true, date: C1, periodId: wHall.periods[0].id, customerName: 'خطوبة آل عمر', customerPhone: '0925551111', contacts: [{ name: 'عمر', phone: '12' }] } }, 400, 'BAD_PHONE');
  const b = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, {
    token: wDesk,
    json: {
      card: true, date: C1, periodId: wHall.periods[0].id, customerName: 'خطوبة آل عمر', customerPhone: '0925551111', eventType: 'خطوبة', guests: 120, status: 'confirmed',
      contacts: [{ name: 'عمر الصادق', phone: '0915552222' }, { name: 'سالم الصادق', phone: '' }],
      price: 1800,
      paid: { amount: 700, method: 'transfer', bankFrom: 'مصرف الجمهورية', bankTo: 'مصرف التجارة والتنمية', reference: 'TR-5521', date: addDaysIso(today, -1) },
    },
  });
  eq(b.price, 1800, 'the rent agreed');
  eq(b.listPrice, 1800, 'shown as it is, not as a discount');
  eq(b.deposit, 0, 'no deposit assumed: the money paid is written down');
  eq(b.contacts.map((x) => `${x.name}:${x.phone}`).join('|'), 'عمر الصادق:0915552222|سالم الصادق:', 'the two people');
  const a = await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner });
  eq(a.payments.map((p) => `${p.kind}:${p.amount}:${p.method}:${p.note}`).join(), 'in:700:transfer:دفعة عند الحجز', 'paid at booking');
  eq(JSON.stringify(a.payments[0].transfer), JSON.stringify({ bankFrom: 'مصرف الجمهورية', bankTo: 'مصرف التجارة والتنمية', reference: 'TR-5521' }), 'how the transfer came');
  eq(a.payments[0].date, addDaysIso(today, -1), 'on the day it was sent');
  eq(a.totals.remaining, 1100, 'what is left');
  eq(a.booking.contacts.length, 2, 'on the account too');
  eq((await good('GET', `${accUrl}/bookings/${b.id}`, { token: acc.token })).booking.contacts[0].phone, '', 'their numbers only for those who see customers');
  // A later payment by transfer keeps its details; cash keeps none.
  const p2 = await good('POST', `${accUrl}/bookings/${b.id}/payments`, { token: acc.token, json: { amount: 100, method: 'cash', bankFrom: 'x', reference: 'y' } });
  eq(p2.payments.find((p) => p.amount === 100).transfer, null, 'cash has no transfer details');
  crd.booking = b;
});

await check('the card changes who answers for the event and the rent of one day; several days keep each day\'s price', async () => {
  await good('PATCH', cardUrl(crd.booking.id), { token: wDesk, json: { contacts: [{ name: 'عمر الصادق', phone: '0915552222' }, { name: 'هدى', phone: '0945553333' }], price: 2000 } });
  const list = await good('GET', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner });
  const b = list.find((x) => x.id === crd.booking.id);
  eq(b.contacts[1].phone, '0945553333', 'changed');
  eq(b.price, 2000, 'the new rent');
  await refused('PATCH', cardUrl(crd.booking.id), { token: wDesk, json: { contacts: [{ name: '', phone: '0915552222' }] } }, 400, 'BAD_NAME');
  await refused('PATCH', cardUrl(crd.booking.id), { token: wCook, json: { price: 1 } }, 403, 'NO_PERMISSION');
  await refused('PATCH', cardUrl(acc.multi.id), { token: wOwner, json: { price: 10 } }, 400, 'SEVERAL_DAYS');
  await good('PATCH', cardUrl(acc.multi.group.days[1].id), { token: wOwner, json: { contacts: [{ name: 'أحمد', phone: '0915550001' }] } });
  const days = (await good('GET', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner })).filter((x) => x.groupId === acc.multi.id);
  eq(days.map((d) => d.contacts[0].name).join(), 'أحمد,أحمد', 'kept on every day');
});

await check('what the customer asks of the hall: a list replaced as a whole, on the bill, the statement and the invoice', async () => {
  const url = `${cardUrl(crd.booking.id)}/requirements`;
  await refused('PUT', url, { token: wCook, json: { items: [] } }, 403, 'NO_PERMISSION');
  await refused('PUT', url, { token: wDesk, json: { items: [{ name: 'ك', qty: 1, price: 1 }] } }, 400, 'BAD_NAME');
  await refused('PUT', url, { token: wDesk, json: { items: [{ name: 'كراسي', qty: 0, price: 1 }] } }, 400, 'BAD_INPUT');
  let list = await good('PUT', url, { token: wDesk, json: { items: [{ name: 'كراسي زيادة', qty: 50, unit: 'كرسي', price: 3, note: 'بأغطية بيضاء' }, { name: 'شاشة عرض', qty: 1, unit: 'قطعة', price: 250 }] } });
  eq(list.map((r) => `${r.name}:${r.total}`).join('|'), 'كراسي زيادة:150|شاشة عرض:250', 'the list');
  // The accountant changes one line; the other keeps who wrote it.
  list = await good('PUT', url, { token: acc.token, json: { items: [{ id: list[0].id, name: 'كراسي زيادة', qty: 60, unit: 'كرسي', price: 3, note: 'بأغطية بيضاء' }, { id: list[1].id, name: 'شاشة عرض', qty: 1, unit: 'قطعة', price: 250 }, { name: 'إضاءة ملونة', qty: 1, price: 0 }] } });
  eq(list[0].byName, 'هدى الاستقبال', 'kept as written');
  eq(list.length, 3, 'one more');
  const a = await good('GET', `${accUrl}/bookings/${crd.booking.id}`, { token: wOwner });
  eq(a.lines.filter((l) => l.kind === 'extra').map((l) => `${l.label}:${l.qty}:${l.unit}:${l.unitPrice}:${l.amount}`).join('|'), 'كراسي زيادة:60:كرسي:3:180|شاشة عرض:1:قطعة:250:250', 'on the bill; what costs nothing is left out');
  eq(a.totals.extras, 430, 'their sum');
  eq(a.totals.bill, 2000 + 430, 'the bill');
  const r = await good('GET', `${accUrl}/report?from=${C1}&to=${C1}`, { token: wOwner });
  eq(r.sales.extras, 430, 'sales of the day of the event');
  eq(r.sales.total, r.sales.rent + r.sales.food + r.sales.extras + r.sales.charges, 'in the total');
  const due = r.dues.customers.find((x) => x.bookingId === crd.booking.id);
  eq(due.bill, 2430, 'owed with them');
  const html = htmlOf(await api('GET', (await good('POST', `${accUrl}/bookings/${crd.booking.id}/invoice`, { token: wOwner })).path));
  ok(html.includes('كراسي زيادة') && html.includes('بأغطية بيضاء') && html.includes('سعر الوحدة'), 'the invoice lists them with their columns');
  ok(html.includes('مصرف الجمهورية') && html.includes('TR-5521'), 'and how the transfer came');
  ok(html.includes('عمر الصادق') && html.includes('0915552222'), 'and who answers for the event');
  list = await good('PUT', url, { token: wOwner, json: { items: list.slice(0, 2) } });
  eq(list.length, 2, 'a line left out goes');
  const card = await good('GET', cardUrl(crd.booking.id), { token: wDesk });
  eq(card.requirementsTotal, 430, 'the card sums them');
});

await check('the customer\'s things: received, given back in part, never more than the hall holds; a mistake undone in order', async () => {
  const url = `${cardUrl(crd.booking.id)}/goods`;
  await refused('POST', url, { token: wDesk, json: { kind: 'in', personName: 'عمر', lines: [] } }, 400, 'EMPTY');
  await refused('POST', url, { token: wDesk, json: { kind: 'in', personName: '', lines: [{ name: 'كيكة', qty: 1 }] } }, 400, 'BAD_NAME');
  await refused('POST', url, { token: acc.token, json: { kind: 'in', personName: 'عمر', lines: [{ name: 'كيكة', qty: 1 }] } }, 403, 'NO_PERMISSION');
  let g = await good('POST', url, { token: wDesk, json: { kind: 'in', personName: 'عمر الصادق', personRole: 'أخو العريس', personPhone: '0915552222', lines: [{ name: 'صواني حلويات', qty: 12, unit: 'صينية' }, { name: 'كيكة', qty: 1, unit: 'قطعة', note: 'ثلاث طبقات' }] } });
  eq(g.items.map((i) => `${i.name}:${i.qty}:${i.returned}`).join('|'), 'صواني حلويات:12:0|كيكة:1:0', 'with the hall');
  eq(g.held, 2, 'both held');
  const trays = g.items[0];
  const cake = g.items[1];
  await refused('POST', url, { token: wDesk, json: { kind: 'out', personName: 'عمر', staffName: '', lines: [{ itemId: trays.id, qty: 1 }] } }, 400, 'BAD_NAME');
  await refused('POST', url, { token: wDesk, json: { kind: 'out', personName: 'عمر', staffName: 'هدى', lines: [{ itemId: trays.id, qty: 13 }] } }, 409, 'TOO_MUCH');
  await refused('POST', url, { token: wDesk, json: { kind: 'out', personName: 'عمر', staffName: 'هدى', lines: [{ itemId: 'nope', qty: 1 }] } }, 400, 'BAD_INPUT');
  g = await good('POST', url, { token: wDesk, json: { kind: 'out', personName: 'عمر الصادق', staffName: 'هدى', lines: [{ itemId: trays.id, qty: 10 }, { itemId: cake.id, qty: 0 }] } });
  eq(g.items.map((i) => `${i.name}:${i.returned}`).join('|'), 'صواني حلويات:10|كيكة:0', 'given back in part');
  eq(g.held, 2, 'still something of each');
  await refused('POST', url, { token: wDesk, json: { kind: 'out', personName: 'عمر', staffName: 'هدى', lines: [{ itemId: trays.id, qty: 3 }] } }, 409, 'TOO_MUCH');
  const inId = g.handovers.find((x) => x.kind === 'in').id;
  const outId = g.handovers.find((x) => x.kind === 'out').id;
  await refused('DELETE', `/api/owner/halls/${wHall.id}/goods/${inId}`, { token: wDesk }, 409, 'RETURNED');
  g = await good('DELETE', `/api/owner/halls/${wHall.id}/goods/${outId}`, { token: wDesk });
  eq(g.items[0].returned, 0, 'the return undone');
  g = await good('POST', url, { token: wDesk, json: { kind: 'out', personName: 'عمر الصادق', staffName: 'هدى', lines: [{ itemId: trays.id, qty: 12 }, { itemId: cake.id, qty: 1 }] } });
  eq(g.held, 0, 'everything back');
  await refused('GET', cardUrl(crd.booking.id), { token: owner }, 404, 'NOT_FOUND');
});

await check('work orders to the supervisor: numbered in the hall, with the names to pick from', async () => {
  const url = `${cardUrl(crd.booking.id)}/work-orders`;
  await refused('POST', url, { token: wDesk, json: { supervisor: '' } }, 400, 'BAD_NAME');
  const o1 = await good('POST', url, { token: wDesk, json: { supervisor: 'محمود المشرف', note: 'تجهيز القاعة قبل ساعتين' } });
  const o2 = await good('POST', `${cardUrl(acc.booking.id)}/work-orders`, { token: wOwner, json: { supervisor: 'محمود المشرف' } });
  eq(o2.number, o1.number + 1, 'the next number');
  const card = await good('GET', cardUrl(crd.booking.id), { token: wDesk });
  eq(card.workOrders[0].note, 'تجهيز القاعة قبل ساعتين', 'kept');
  ok(card.staffNames.includes('هدى الاستقبال'), 'the hall\'s employees to pick from');
  await refused('POST', url, { token: wCook, json: { supervisor: 'x y' } }, 403, 'NO_PERMISSION');
});

await check('the developers can withhold each part of the card; the hall cannot switch them back on', async () => {
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { requirements: false, goods: false, workOrder: false, contacts: false, transfers: false } } });
  await refused('PUT', `${cardUrl(crd.booking.id)}/requirements`, { token: wOwner, json: { items: [] } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${cardUrl(crd.booking.id)}/goods`, { token: wOwner, json: { kind: 'in', personName: 'عمر', lines: [{ name: 'كيكة', qty: 1 }] } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${cardUrl(crd.booking.id)}/work-orders`, { token: wOwner, json: { supervisor: 'محمود' } }, 403, 'NOT_ALLOWED');
  await refused('PATCH', cardUrl(crd.booking.id), { token: wOwner, json: { contacts: [] } }, 403, 'NOT_ALLOWED');
  const b = await good('POST', `/api/owner/halls/${wHall.id}/bookings`, { token: wOwner, json: { card: true, date: C2, periodId: wHall.periods[0].id, customerName: 'زواج آل سالم', customerPhone: '0925554444', contacts: [{ name: 'سالم', phone: '0915550002' }], paid: { amount: 100, method: 'transfer', bankFrom: 'مصرف', reference: 'R1' } } });
  eq(b.contacts[0].name, '', 'who answers is not kept');
  eq((await good('GET', `${accUrl}/bookings/${b.id}`, { token: wOwner })).payments[0].transfer, null, 'nor the transfer details');
  const x = await good('PATCH', `/api/owner/halls/${wHall.id}`, { token: wOwner, json: { options: { requirements: true } } });
  eq(x.allowed.requirements, false, 'still withheld');
  await good('PATCH', `/api/admin/halls/${wHall.id}`, { token: admin, json: { features: { requirements: true, goods: true, workOrder: true, contacts: true, transfers: true } } });
  eq((await good('GET', cardUrl(crd.booking.id), { token: wOwner })).requirements.length, 2, 'open again, nothing lost');
});

await check('each account keeps its own look of the web page', async () => {
  eq((await good('GET', '/api/me', { token: wOwner })).theme, null, 'the default at first');
  await refused('PUT', '/api/me/theme', { token: wOwner, json: { theme: 'pink' } }, 400, 'BAD_INPUT');
  eq((await good('PUT', '/api/me/theme', { token: wOwner, json: { theme: 'glass' } })).theme, 'glass', 'chosen');
  eq((await good('GET', '/api/me', { token: wOwner })).theme, 'glass', 'kept');
  await good('PUT', '/api/me/theme', { token: wDesk, json: { theme: 'calm-dark' } });
  eq((await good('GET', '/api/me', { token: wDesk })).theme, 'calm-dark', 'an employee too');
  await refused('PUT', '/api/me/theme', { json: { theme: 'teal' } }, 401, 'AUTH');
});

await check('the halls\' page brings its looks, its font, its icons and what lets it be installed', async () => {
  const css = await api('GET', '/hall.css');
  eq(css.status, 200, 'the looks');
  ok(String(css.headers.get('content-type')).startsWith('text/css'), 'as a stylesheet');
  const font = await api('GET', '/fonts/readex-arabic.woff2');
  eq(font.headers.get('content-type'), 'font/woff2', 'the Arabic font');
  ok(font.data.byteLength > 10000, 'whole');
  ok(String(font.headers.get('cache-control')).includes('max-age'), 'kept a while');
  const m = await api('GET', '/manifest.webmanifest');
  const manifest = m.data;
  eq(manifest.display, 'standalone', 'opens in its own window');
  eq(manifest.icons.length, 3, 'with its icons');
  eq((await api('GET', manifest.icons[1].src)).headers.get('content-type'), 'image/png', 'which exist');
});

console.log('\nThe hall\'s own accounts: expense groups and types, the daily register, closes, withdrawals, pay');
const lOwner = await login('l.owner@example.com', 'صاحب صالة الحسابات');
const lHall = await openHall('صالة الحسابات', lOwner);
const lUrl = `/api/owner/halls/${lHall.id}/accounts`;
const lStaffUrl = `/api/owner/halls/${lHall.id}/staff`;
const lShiftsUrl = `/api/owner/halls/${lHall.id}/shifts`;
const L = {};

await check('expenses in four groups, under ready types or the hall\'s own; the first apps\' categories still work', async () => {
  const t = await good('GET', `${lUrl}/expense-types`, { token: lOwner });
  eq(t.groups.map((g) => g.key).join(), 'equipment,products,staff,other', 'four groups');
  ok(t.presets.some((p) => p.key === 'fuel' && p.grp === 'other'), 'generator fuel ready under other expenses');
  eq(t.canAdd, true, 'the hall may add its own');
  const fuel = await good('POST', `${lUrl}/expenses`, { token: lOwner, json: { grp: 'other', type: 'fuel', amount: 300, date: addDaysIso(today, -5), party: 'محطة الوقود' } });
  eq(fuel.typeName, 'وقود المولّد', 'named');
  eq(fuel.category, 'utilities', 'and still a first category for the apps');
  const old = await good('POST', `${lUrl}/expenses`, { token: lOwner, json: { category: 'food', amount: 200, date: addDaysIso(today, -5) } });
  eq(`${old.grp}/${old.type}`, 'products/catering', 'an app sending a category lands in its group');
  await refused('POST', `${lUrl}/expenses`, { token: lOwner, json: { grp: 'staff', type: 'fuel', amount: 1 } }, 400, 'BAD_INPUT');
  const own = await good('POST', `${lUrl}/expense-types`, { token: lOwner, json: { grp: 'products', name: 'شموع وبخور' } });
  await refused('POST', `${lUrl}/expense-types`, { token: lOwner, json: { grp: 'products', name: 'شموع وبخور' } }, 409, 'DUPLICATE');
  const e = await good('POST', `${lUrl}/expenses`, { token: lOwner, json: { grp: 'products', type: own.id, amount: 45, date: addDaysIso(today, -5) } });
  eq(e.typeName, 'شموع وبخور', 'the hall\'s own type');
  await refused('POST', `${lUrl}/expenses`, { token: lOwner, json: { grp: 'other', type: own.id, amount: 1 } }, 400, 'BAD_INPUT');
  const moved = await good('PATCH', `${lUrl}/expenses/${e.id}`, { token: lOwner, json: { grp: 'products', type: 'cleaning' } });
  eq(moved.typeName, 'مواد تنظيف', 'its type changed');
  await good('PATCH', `${lUrl}/expenses/${e.id}`, { token: lOwner, json: { grp: 'products', type: own.id } });
  await good('PATCH', `${lUrl}/expense-types/${own.id}`, { token: lOwner, json: { active: false } });
  const r = await good('GET', `${lUrl}/report?from=${addDaysIso(today, -5)}&to=${addDaysIso(today, -5)}`, { token: lOwner });
  eq(`${r.spent.byGroup.other}/${r.spent.byGroup.products}`, '300/245', 'by group');
  ok(r.spent.byType.some((x) => x.name === 'شموع وبخور' && x.amount === 45), 'a retired type keeps its name on what it named');
  eq(r.spent.byCategory.utilities, 300, 'the first categories, for the apps');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { expenseTypes: false } } });
  await refused('POST', `${lUrl}/expense-types`, { token: lOwner, json: { grp: 'other', name: 'شيء' } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${lUrl}/expenses`, { token: lOwner, json: { grp: 'products', type: own.id, amount: 5 } }, 403, 'NOT_ALLOWED');
  eq((await good('GET', `${lUrl}/expense-types`, { token: lOwner })).canAdd, false, 'said so');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { expenseTypes: true } } });
});

await check('the daily register: from its opening balance, every movement day by day; what came before it is left out', async () => {
  const D0 = addDaysIso(today, -3);
  await refused('GET', `${lUrl}/ledger`, { token: owner }, 404, 'NOT_FOUND');
  const st = await good('PATCH', `${lUrl}/settings`, { token: lOwner, json: { cashOpening: 1000, cashOpeningDate: D0 } });
  eq(`${st.cashOpening}/${st.cashOpeningDate}`, `1000/${D0}`, 'kept');
  eq((await good('GET', `${lUrl}/settings`, { token: lOwner })).contractTerms, '', 'the terms untouched');
  L.booking = await good('POST', `/api/owner/halls/${lHall.id}/bookings`, { token: lOwner, json: { card: true, date: addDaysIso(today, 20), periodId: lHall.periods[0].id, customerName: 'عرس آل سالم', customerPhone: '0925559911', status: 'confirmed', price: 3000, paid: { amount: 500, method: 'cash', date: addDaysIso(today, -2) } } });
  await good('POST', `${lUrl}/expenses`, { token: lOwner, json: { grp: 'other', type: 'electricity', amount: 300, date: addDaysIso(today, -1) } });
  const acc2 = await good('POST', lStaffUrl, { token: lOwner, json: { name: 'سعاد المحاسبة', job: 'accountant', perms: ['accounts'], username: 'suad.acc', password: 'suad-pass-1' } });
  L.acc = await staffLogin('suad.acc', 'suad-pass-1');
  L.accId = acc2.id;
  await refused('POST', `${lUrl}/withdrawals`, { token: L.acc, json: { amount: 200 } }, 403, 'NO_PERMISSION');
  const w = await good('POST', `${lUrl}/withdrawals`, { token: lOwner, json: { amount: 200, note: 'مصروف البيت' } });
  await refused('POST', `${lUrl}/withdrawals`, { token: lOwner, json: { amount: 10, date: addDaysIso(today, 1) } }, 400, 'BAD_DATE');
  const g = await good('GET', `${lUrl}/ledger?from=${addDaysIso(today, -6)}&to=${today}`, { token: L.acc });
  eq(g.balanceBefore, 1000, 'the opening balance');
  eq(g.days.map((d) => `${d.date}:${d.in}-${d.out}`).join('|'), `${today}:0-200|${addDaysIso(today, -1)}:0-300|${addDaysIso(today, -2)}:500-0`, 'newest first; the expenses before the register\'s start are left out');
  eq(g.days[2].lines[0].label, 'دفعة من عرس آل سالم', 'what came in, and from whom');
  eq(g.days[0].lines[0].label, 'مسحوبات صاحب الصالة', 'what the owner took');
  eq(g.balance, 1000, 'the balance now');
  eq(g.totals.in - g.totals.out, 0, 'in and out of these days');
  const r = await good('GET', `${lUrl}/report?from=${today}&to=${today}`, { token: lOwner });
  eq(r.withdrawn, 200, 'withdrawals reported');
  eq(r.spent.total, 0, 'but not as an expense');
  L.withdrawal = w.id;
});

await check('a day closed: the money counted against the register; the day ends at what was counted, and can be closed again or reopened', async () => {
  const D1 = addDaysIso(today, -1);
  const k = await good('POST', `${lUrl}/closes`, { token: L.acc, json: { date: D1, counted: 1150, note: 'نقص 50' } });
  eq(`${k.expected}/${k.difference}`, '1200/-50', 'what the register said, and the difference');
  let g = await good('GET', `${lUrl}/ledger?from=${D1}&to=${today}`, { token: lOwner });
  eq(g.days[1].close.difference, -50, 'shown on the day');
  eq(g.balance, 950, 'the next day starts from what was counted');
  await good('POST', `${lUrl}/closes`, { token: L.acc, json: { date: D1, counted: 1200 } });
  g = await good('GET', `${lUrl}/ledger?from=${D1}&to=${today}`, { token: lOwner });
  eq(g.days[1].close.difference, 0, 'counted again');
  eq(g.balance, 1000, 'and the balance with it');
  await refused('POST', `${lUrl}/closes`, { token: L.acc, json: { date: addDaysIso(today, 1), counted: 1 } }, 400, 'BAD_DATE');
  await refused('POST', `${lUrl}/closes`, { token: L.acc, json: { date: addDaysIso(today, -10), counted: 1 } }, 400, 'BAD_DATE');
  await good('DELETE', `${lUrl}/closes/${D1}`, { token: lOwner });
  await refused('DELETE', `${lUrl}/closes/${D1}`, { token: lOwner }, 404, 'NOT_FOUND');
  await good('DELETE', `${lUrl}/withdrawals/${L.withdrawal}`, { token: lOwner });
  eq((await good('GET', `${lUrl}/ledger?from=${D1}&to=${today}`, { token: lOwner })).balance, 1200, 'the withdrawal taken back');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { ledger: false, dayClose: false, withdrawals: false } } });
  await refused('GET', `${lUrl}/ledger`, { token: lOwner }, 403, 'NOT_ALLOWED');
  await refused('POST', `${lUrl}/closes`, { token: lOwner, json: { counted: 1 } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${lUrl}/withdrawals`, { token: lOwner, json: { amount: 1 } }, 403, 'NOT_ALLOWED');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { ledger: true, dayClose: true, withdrawals: true } } });
});

await check('pay: a monthly salary, wages by the event and by the day; advances, deductions, bonuses and payments; what is left', async () => {
  const month = today.slice(0, 7);
  const guard = await good('POST', lStaffUrl, { token: lOwner, json: { name: 'منصور الحارس', job: 'security' } });
  const host = await good('POST', lStaffUrl, { token: lOwner, json: { name: 'أمل المضيفة', job: 'waiter', wage: 80 } });
  const cleaner = await good('POST', lStaffUrl, { token: lOwner, json: { name: 'فاطمة النظافة', job: 'cleaning', wage: 40 } });
  await refused('PATCH', `${lUrl}/payroll/staff/${guard.id}`, { token: L.acc, json: { payType: 'monthly' } }, 400, 'BAD_INPUT');
  await good('PATCH', `${lUrl}/payroll/staff/${guard.id}`, { token: L.acc, json: { payType: 'monthly', salary: 1500 } });
  await good('PATCH', `${lUrl}/payroll/staff/${cleaner.id}`, { token: lOwner, json: { payType: 'daily' } });
  // The hostess works the wedding; the cleaner two days with no event.
  const [hs] = await good('POST', lShiftsUrl, { token: lOwner, json: { bookingId: L.booking.id, staffIds: [host.id] } });
  const dayA = await good('POST', lShiftsUrl, { token: lOwner, json: { date: today, staffIds: [cleaner.id] } });
  const dayB = await good('POST', lShiftsUrl, { token: lOwner, json: { date: addDaysIso(today, -1), staffIds: [cleaner.id] } });
  for (const id of [hs.id, dayA[0].id, dayB[0].id]) await good('PATCH', `${lShiftsUrl}/${id}`, { token: lOwner, json: { status: 'present' } });
  const hostMonth = L.booking.date.slice(0, 7);
  let p = await good('GET', `${lUrl}/payroll?month=${month}`, { token: L.acc });
  const row = (pp, id) => pp.staff.find((r) => r.id === id);
  eq(row(p, guard.id).earned, 1500, 'the salary');
  eq(row(p, cleaner.id).earned, 80, 'two days at 40');
  eq(row(p, cleaner.id).days, 2, 'two days');
  // Advance, deduction and payment for the guard; a bonus for the hostess.
  await good('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: guard.id, kind: 'advance', amount: 300, note: 'سلفة' } });
  await good('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: guard.id, kind: 'deduction', amount: 100, note: 'غياب يوم' } });
  const g1 = await good('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: guard.id, kind: 'payment', amount: 1100 } });
  eq(g1.owed, 0, 'the guard is paid in full');
  await good('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: host.id, kind: 'bonus', amount: 50, month: hostMonth } });
  await good('PATCH', `${lShiftsUrl}/${hs.id}`, { token: lOwner, json: { paid: true } });
  p = await good('GET', `${lUrl}/payroll?month=${hostMonth}`, { token: L.acc });
  eq(`${row(p, host.id).earned}/${row(p, host.id).paidDays}/${row(p, host.id).owed}`, '80/80/50', 'the event paid on the night; the bonus still owed');
  const c1 = await good('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: cleaner.id, kind: 'payment', amount: 80 } });
  eq(c1.owed, 0, 'the cleaner paid');
  await refused('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: cleaner.id, kind: 'payment', amount: 10, date: addDaysIso(today, 1) } }, 400, 'BAD_DATE');
  // What the money did: out of the register, under workers and staff.
  const r = await good('GET', `${lUrl}/report?from=${addDaysIso(today, -1)}&to=${today}`, { token: lOwner });
  eq(r.spent.byGroup.staff, 300 + 1100 + 80 + 80, 'advances, payments and the wage marked paid today');
  ok(r.spent.byType.some((x) => x.type === 'auto:payroll' && x.amount === 1480), 'shown as pay given');
  eq(r.dues.wages, 50, 'still owed: the hostess\'s bonus');
  const g = await good('GET', `${lUrl}/ledger?from=${today}&to=${today}`, { token: lOwner });
  ok(g.days[0].lines.some((l) => l.label === 'سلفة: منصور الحارس' && l.amount === -300), 'the advance in the register');
  ok(g.days[0].lines.some((l) => l.label === 'أجر أمل المضيفة' && l.amount === -80), 'the wage on the day it was paid');
  // Taking an entry back.
  const adv = p.staff.find((x) => x.id === host.id).entries[0];
  await good('DELETE', `${lUrl}/payroll/entries/${adv.id}`, { token: L.acc });
  eq((await good('GET', `${lUrl}/report?from=${today}&to=${today}`, { token: lOwner })).dues.wages, 0, 'nothing owed now');
  // Who may: the accounts permission; advances and the like have their own switch.
  const desk = await good('POST', lStaffUrl, { token: lOwner, json: { name: 'منى الاستقبال', job: 'reception', perms: ['bookings', 'manual'], username: 'mona.desk', password: 'mona-desk-1' } });
  ok(desk.id, 'a receptionist');
  await refused('GET', `${lUrl}/payroll`, { token: await staffLogin('mona.desk', 'mona-desk-1') }, 403, 'NO_PERMISSION');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { staffEntries: false } } });
  await refused('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: guard.id, kind: 'advance', amount: 10 } }, 403, 'NOT_ALLOWED');
  await good('POST', `${lUrl}/payroll/entries`, { token: L.acc, json: { staffId: cleaner.id, kind: 'payment', amount: 5, note: 'بقشيش' } });
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { payroll: false } } });
  await refused('GET', `${lUrl}/payroll`, { token: lOwner }, 403, 'NOT_ALLOWED');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { payroll: true, staffEntries: true } } });
});

console.log('\nThe hall\'s accounts, second part: suppliers and what is bought from them, damage at events');
const sStoreUrl = `/api/owner/halls/${lHall.id}/store`;
const S = {};
const stockAt = (item, placeId) => item.stock.find((x) => x.placeId === placeId)?.qty ?? 0;
const storeItemOf = async (id) => (await good('GET', sStoreUrl, { token: lOwner })).items.find((i) => i.id === id);

await check('suppliers: added, changed and retired, with the accounts permission only', async () => {
  S.desk = await staffLogin('mona.desk', 'mona-desk-1');
  await refused('GET', `${lUrl}/suppliers`, { token: S.desk }, 403, 'NO_PERMISSION');
  await refused('GET', `${lUrl}/suppliers`, { token: owner }, 404, 'NOT_FOUND');
  S.a = await good('POST', `${lUrl}/suppliers`, { token: L.acc, json: { name: 'مخازن الواحة للمواد الغذائية', phone: '091 333 4455', supplies: 'رز، زيت، سكر', notes: 'يورّد يوم الأحد' } });
  eq(`${S.a.phone}|${S.a.supplies}|${S.a.active}|${S.a.left}`, '0913334455|رز، زيت، سكر|true|0', 'kept, its number tidied');
  S.b = await good('POST', `${lUrl}/suppliers`, { token: lOwner, json: { name: 'ورشة التبريد الحديثة', phone: '021-444 1122' } });
  eq(S.b.phone, '0214441122', 'a landline with its code');
  await refused('POST', `${lUrl}/suppliers`, { token: lOwner, json: { name: 'مورد', phone: '12345' } }, 400, 'BAD_PHONE');
  await refused('POST', `${lUrl}/suppliers`, { token: lOwner, json: { name: 'م' } }, 400, 'BAD_NAME');
  await refused('POST', `${lUrl}/suppliers`, { token: lOwner, json: { name: ' ورشة التبريد الحديثة ' } }, 409, 'NAME_TAKEN');
  const changed = await good('PATCH', `${lUrl}/suppliers/${S.b.id}`, { token: lOwner, json: { supplies: 'صيانة التكييف والثلاجات', active: false } });
  eq(`${changed.supplies}|${changed.active}`, 'صيانة التكييف والثلاجات|false', 'changed and retired');
  const list = await good('GET', `${lUrl}/suppliers`, { token: L.acc });
  eq(list.suppliers.map((s) => s.name).join('|'), 'مخازن الواحة للمواد الغذائية|ورشة التبريد الحديثة', 'the active first');
  const gone = await good('POST', `${lUrl}/suppliers`, { token: lOwner, json: { name: 'مورد بالخطأ' } });
  await good('DELETE', `${lUrl}/suppliers/${gone.id}`, { token: lOwner });
  await refused('PATCH', `${lUrl}/suppliers/${gone.id}`, { token: lOwner, json: { notes: 'x' } }, 404, 'NOT_FOUND');
});

await check('a supplier\'s invoice: supplies into the place chosen for each line at their cost, the other lines as expenses, part paid at once', async () => {
  S.rice = await good('POST', sStoreUrl, { token: lOwner, json: { name: 'رز بسمتي', unit: 'كيلو', minQty: 10 } });
  S.oil = await good('POST', sStoreUrl, { token: lOwner, json: { name: 'زيت ذرة', unit: 'لتر' } });
  const places = await good('POST', `${sStoreUrl}/places`, { token: lOwner, json: { name: 'مخزن المطبخ' } });
  S.main = places.find((p) => p.main).id;
  S.kitchen = places.find((p) => !p.main).id;
  const form = await good('GET', `${lUrl}/purchases/form`, { token: L.acc });
  ok(form.items.some((i) => i.id === S.rice.id && i.unit === 'كيلو'), 'the store\'s supplies, for an accountant without the kitchen\'s permission');
  eq(form.places.map((p) => p.name).join('|'), 'المخزن الرئيسي|مخزن المطبخ', 'its places');
  ok(form.types.presets.some((t) => t.key === 'maintenance'), 'the types of expense');
  S.D2 = addDaysIso(today, -2);
  const before = await good('GET', `${lUrl}/report?from=${S.D2}&to=${S.D2}`, { token: lOwner });
  S.reportBefore = before;
  const body = {
    supplierId: S.a.id, number: 'F-1001', date: S.D2, note: 'توريد أول الشهر',
    lines: [
      { itemId: S.rice.id, qty: 50, unitPrice: 3.5 },
      { itemId: S.oil.id, name: 'زيت ذرة 1.5 لتر', qty: '٢٠', unit: 'لتر', unitPrice: '12.25', placeId: S.kitchen },
      { name: 'صيانة الثلاجة', qty: 1, unit: 'خدمة', unitPrice: 150, grp: 'other', type: 'maintenance' },
    ],
    payment: { amount: 200, method: 'cash' },
  };
  // What is refused first.
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, lines: [] } }, 400, 'NO_LINES');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, lines: [{ name: 'شيء', qty: 1, unitPrice: 5 }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, lines: [{ itemId: S.rice.id, qty: 2.555, unitPrice: 1 }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, lines: [{ itemId: 'nope', qty: 1, unitPrice: 1 }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, lines: [{ itemId: S.rice.id, qty: 1, unitPrice: 0 }] } }, 400, 'BAD_INPUT');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, date: addDaysIso(today, 3) } }, 400, 'BAD_DATE');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, payment: { amount: 9999 } } }, 400, 'BAD_INPUT');
  await refused('POST', `${lUrl}/purchases`, { token: L.acc, json: { ...body, supplierId: S.b.id } }, 409, 'SUPPLIER_OFF');
  await refused('POST', `${lUrl}/purchases`, { token: S.desk, json: body }, 403, 'NO_PERMISSION');
  eq((await storeItemOf(S.rice.id)).qty, 0, 'nothing entered the store meanwhile');
  const inv = await good('POST', `${lUrl}/purchases`, { token: L.acc, json: body });
  S.inv1 = inv;
  eq(inv.lines.map((l) => `${l.name}:${l.qty}:${l.unit}:${l.unitPrice}:${l.total}`).join('|'), 'رز بسمتي:50:كيلو:3.5:175|زيت ذرة 1.5 لتر:20:لتر:12.25:245|صيانة الثلاجة:1:خدمة:150:150', 'the lines, names and units from the store unless written');
  eq(`${inv.total}|${inv.paid}|${inv.left}|${inv.status}`, '570|200|370|part', 'the total, what was paid at once and what is left');
  eq(inv.lines.map((l) => l.placeName ?? l.typeName).join('|'), 'المخزن الرئيسي|مخزن المطبخ|صيانة', 'each line where it went');
  eq(`${inv.payments.length}|${inv.payments[0].date}|${inv.payments[0].byName}`, `1|${S.D2}|سعاد المحاسبة`, 'paid on the invoice\'s day');
  const rice = await storeItemOf(S.rice.id);
  const oil = await storeItemOf(S.oil.id);
  eq(`${stockAt(rice, S.main)}|${stockAt(oil, S.kitchen)}|${oil.qty}`, '50|20|20', 'into the store, each in its place');
  const moves = await good('GET', `${sStoreUrl}/moves?itemId=${S.rice.id}&from=${addDaysIso(today, -10)}&to=${today}`, { token: lOwner });
  eq(moves.map((m) => `${m.kind}:${m.qty}:${m.cost}:${m.date}:${m.party}:${m.note}`).join('|'), `in:50:175:${S.D2}:مخازن الواحة للمواد الغذائية:فاتورة مورد رقم F-1001`, 'on the invoice\'s day, at its cost, from the supplier');
  // A movement an invoice made is changed with the invoice, not from the store.
  await refused('DELETE', `${sStoreUrl}/moves/${moves[0].id}`, { token: lOwner }, 409, 'FROM_INVOICE');
});

await check('the statement counts each purchase once: an invoice\'s store movements are not store purchases again', async () => {
  // A plain purchase written on the store, the same day: counted as it always was.
  await good('POST', `${sStoreUrl}/moves`, { token: lOwner, json: { itemId: S.oil.id, kind: 'in', qty: 5, cost: 100, party: 'محل الحي', date: S.D2 } });
  const r = await good('GET', `${lUrl}/report?from=${S.D2}&to=${S.D2}`, { token: lOwner });
  const b = S.reportBefore;
  eq(r.spent.total - b.spent.total, 570 + 100, 'the invoice once, and the plain purchase');
  eq(r.spent.store - b.spent.store, 100, 'store purchases: only the one written on the store');
  eq(r.spent.purchases - (b.spent.purchases ?? 0), 570, 'suppliers\' invoices, whole, on their date');
  eq(r.spent.byGroup.products - b.spent.byGroup.products, 175 + 245 + 100, 'supplies under products');
  eq(r.spent.byGroup.other - b.spent.byGroup.other, 150, 'the repair under other expenses');
  eq(r.spent.byType.find((t) => t.type === 'auto:store').amount, 175 + 245 + 100, 'all store purchases together, each once');
  eq(r.net, r.received.total - r.spent.total, 'the net');
  const e = await good('GET', `${lUrl}/expenses?from=${S.D2}&to=${S.D2}`, { token: lOwner });
  eq(`${e.store.amount}|${e.store.moves}|${e.purchases.amount}|${e.purchases.invoices}`, '100|1|570|1', 'the expenses page: store purchases and invoices apart');
  eq(`${e.purchases.byGroup.products}|${e.purchases.byGroup.other}`, '420|150', 'by group');
  eq(e.total, e.items.reduce((n, x) => n + x.amount, 0) + e.wages.amount + e.store.amount + e.payroll.amount + e.purchases.amount, 'the total');
  eq(r.dues.suppliers.total, 370, 'what the hall owes its suppliers');
  eq(r.dues.suppliers.list.map((s) => `${s.name}:${s.owed}`).join(), 'مخازن الواحة للمواد الغذائية:370', 'who');
});

await check('bought on credit: the money leaves the register only on the days it is paid, for what is paid', async () => {
  let g = await good('GET', `${lUrl}/ledger?from=${S.D2}&to=${today}`, { token: lOwner });
  let d2 = g.days.find((d) => d.date === S.D2);
  eq(d2.lines.filter((l) => l.kind === 'supplier').map((l) => `${l.label}:${l.amount}`).join(), 'دفعة للمورد مخازن الواحة للمواد الغذائية:-200', 'what was paid at once');
  eq(d2.lines.filter((l) => l.kind === 'store').map((l) => l.amount).join(), '-100', 'the plain store purchase; none for the invoice\'s supplies');
  ok(!d2.lines.some((l) => l.amount === -570 || l.amount === -175), 'the invoice itself moves no money');
  const balance = g.balance;
  // A payment on the account today.
  const p = await good('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 100, method: 'transfer', note: 'تحويل من حساب الصالة' } });
  eq(`${p.payment.date}|${p.payment.invoiceId}|${p.supplier.left}`, `${today}|null|270`, 'on the account, today');
  S.pay100 = p.payment;
  g = await good('GET', `${lUrl}/ledger?from=${S.D2}&to=${today}`, { token: lOwner });
  eq(g.balance, balance - 100, 'out of the register today');
  ok(g.days[0].lines.some((l) => l.kind === 'supplier' && l.amount === -100 && l.detail.includes('تحويل')), 'with its way');
  // Taken back: the money is back.
  await good('DELETE', `${lUrl}/supplier-payments/${S.pay100.id}`, { token: L.acc });
  eq((await good('GET', `${lUrl}/ledger?from=${S.D2}&to=${today}`, { token: lOwner })).balance, balance, 'a payment taken back returns to the register');
  await refused('DELETE', `${lUrl}/supplier-payments/${S.pay100.id}`, { token: L.acc }, 404, 'NOT_FOUND');
  S.pay100 = (await good('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 100 } })).payment;
});

await check('payments: any amount, any day, for an invoice or on the account (oldest first), never more than is left', async () => {
  S.D1 = addDaysIso(today, -1);
  S.inv2 = await good('POST', `${lUrl}/purchases`, { token: lOwner, json: { supplierId: S.a.id, number: 'F-1002', date: S.D1, lines: [{ itemId: S.rice.id, qty: 30, unitPrice: 3.5, placeId: S.kitchen }] } });
  eq(`${S.inv2.total}|${S.inv2.status}`, '105|credit', 'all on credit');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 376 } }, 409, 'TOO_MUCH');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 10, date: addDaysIso(today, 4) } }, 400, 'BAD_DATE');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 0 } }, 400, 'BAD_INPUT');
  const onAccount = await good('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 300, date: S.D1, method: 'cheque' } });
  S.pay300 = onAccount.payment;
  eq(onAccount.supplier.left, 75, 'left for the supplier');
  let one = await good('GET', `${lUrl}/purchases/${S.inv1.id}`, { token: L.acc });
  let two = await good('GET', `${lUrl}/purchases/${S.inv2.id}`, { token: L.acc });
  eq(`${one.left}|${one.status}|${two.left}|${two.status}`, '0|paid|75|part', 'the oldest invoice settled first');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 76, invoiceId: S.inv2.id } }, 409, 'TOO_MUCH');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 1, invoiceId: S.inv1.id } }, 409, 'NOTHING_LEFT');
  await refused('POST', `${lUrl}/suppliers/${S.b.id}/payments`, { token: L.acc, json: { amount: 1, invoiceId: S.inv2.id } }, 400, 'BAD_INPUT');
  S.pay75 = (await good('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 75, invoiceId: S.inv2.id } })).payment;
  two = await good('GET', `${lUrl}/purchases/${S.inv2.id}`, { token: L.acc });
  eq(`${two.left}|${two.status}|${two.payments.length}`, '0|paid|1', 'paid in full');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: L.acc, json: { amount: 1 } }, 409, 'NOTHING_LEFT');
  // A payment corrected: never above what is left.
  await refused('PATCH', `${lUrl}/supplier-payments/${S.pay75.id}`, { token: L.acc, json: { amount: 80 } }, 409, 'TOO_MUCH');
  const fixed = await good('PATCH', `${lUrl}/supplier-payments/${S.pay75.id}`, { token: L.acc, json: { amount: 70, method: 'transfer', note: 'صُحّح' } });
  eq(`${fixed.amount}|${fixed.method}|${fixed.note}`, '70|transfer|صُحّح', 'corrected');
  const sup = await good('GET', `${lUrl}/suppliers/${S.a.id}`, { token: L.acc });
  eq(`${sup.supplier.invoiced}|${sup.supplier.paid}|${sup.supplier.left}|${sup.supplier.invoices}|${sup.supplier.open}`, '675|670|5|2|1', 'the supplier at a glance');
  eq(sup.invoices.map((i) => i.number).join(), 'F-1002,F-1001', 'newest first');
  const list = await good('GET', `${lUrl}/purchases?from=${S.D2}&to=${today}`, { token: L.acc });
  eq(`${list.invoices.length}|${list.total}|${list.left}|${list.paid.amount}`, '2|675|5|670', 'the invoices of these days, what is left of them and what was paid');
});

await check('the supplier\'s statement: invoices and payments in order, the balance after each, from a day on', async () => {
  const st = await good('GET', `${lUrl}/suppliers/${S.a.id}/statement`, { token: L.acc });
  eq(st.rows.map((r) => `${r.kind}:${r.debit || -r.credit}:${r.balance}`).join('|'), 'invoice:570:570|payment:-200:370|invoice:105:475|payment:-300:175|payment:-100:75|payment:-70:5', 'in order (by day, then as written), with the running balance');
  eq(`${st.opening}|${st.closing}|${st.totals.invoiced}|${st.totals.paid}`, '0|5|675|670', 'opening and closing');
  eq(st.rows[0].label, 'فاتورة رقم F-1001', 'named by number');
  eq(st.rows[0].detail, 'رز بسمتي، زيت ذرة 1.5 لتر، صيانة الثلاجة', 'with what it was');
  eq(st.rows[3].label, 'دفعة على الحساب', 'a payment on the account');
  const later = await good('GET', `${lUrl}/suppliers/${S.a.id}/statement?from=${S.D1}`, { token: L.acc });
  eq(`${later.opening}|${later.rows.length}|${later.closing}`, '370|4|5', 'from a day on: the balance of the day before');
  await refused('GET', `${lUrl}/suppliers/${S.a.id}/statement?from=${today}&to=${S.D2}`, { token: L.acc }, 400, 'BAD_DATE');
});

await check('an invoice changed or removed: its supplies follow; refused when they were used, or while payments cover it', async () => {
  // Removing: its own payments first, then what the account's payments cover.
  await refused('DELETE', `${lUrl}/purchases/${S.inv2.id}`, { token: lOwner }, 409, 'HAS_PAYMENTS');
  await good('DELETE', `${lUrl}/supplier-payments/${S.pay75.id}`, { token: lOwner });
  await refused('DELETE', `${lUrl}/purchases/${S.inv2.id}`, { token: lOwner }, 409, 'PAID_OVER');
  await good('PATCH', `${lUrl}/supplier-payments/${S.pay300.id}`, { token: lOwner, json: { amount: 200 } });
  // Rice from the kitchen went out since: the invoice that brought it cannot be taken back.
  const out = await good('POST', `${sStoreUrl}/moves`, { token: lOwner, json: { itemId: S.rice.id, kind: 'out', qty: 10, placeId: S.kitchen, party: 'المطبخ' } });
  await refused('DELETE', `${lUrl}/purchases/${S.inv2.id}`, { token: lOwner }, 409, 'STOCK_USED');
  eq(stockAt(await storeItemOf(S.rice.id), S.kitchen), 20, 'the store untouched');
  await good('DELETE', `${sStoreUrl}/moves/${out.move.id}`, { token: lOwner });
  await good('DELETE', `${lUrl}/purchases/${S.inv2.id}`, { token: lOwner });
  let rice = await storeItemOf(S.rice.id);
  eq(`${stockAt(rice, S.kitchen)}|${stockAt(rice, S.main)}|${rice.qty}`, '0|50|50', 'its supplies went back out');
  await refused('GET', `${lUrl}/purchases/${S.inv2.id}`, { token: lOwner }, 404, 'NOT_FOUND');
  // Changing: the store follows the difference only.
  const lines = S.inv1.lines.map((l) => ({ itemId: l.itemId, placeId: l.placeId, name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, grp: l.grp, type: l.type }));
  lines[0].qty = 45;
  const changed = await good('PATCH', `${lUrl}/purchases/${S.inv1.id}`, { token: L.acc, json: { lines, number: 'F-1001A' } });
  eq(`${changed.total}|${changed.number}|${changed.lines[0].total}`, '553|F-1001A|158', 'the new total, rounded to the dinar');
  rice = await storeItemOf(S.rice.id);
  eq(`${stockAt(rice, S.main)}|${rice.qty}`, '45|45', 'five kilos less');
  const moves = await good('GET', `${sStoreUrl}/moves?itemId=${S.rice.id}&from=${addDaysIso(today, -10)}&to=${today}`, { token: lOwner });
  eq(moves.filter((m) => m.note.includes('F-1001')).map((m) => `${m.qty}:${m.cost}:${m.note}`).join(), '45:158:فاتورة مورد رقم F-1001A', 'one movement, as the invoice is now');
  // Below what is paid on it: refused.
  await refused('PATCH', `${lUrl}/purchases/${S.inv1.id}`, { token: L.acc, json: { lines: [{ name: 'صيانة', qty: 1, unitPrice: 150, grp: 'other', type: 'maintenance' }] } }, 409, 'PAID_OVER');
  // Taking back supplies already used: refused, and nothing changes.
  await good('POST', `${sStoreUrl}/moves`, { token: lOwner, json: { itemId: S.rice.id, kind: 'out', qty: 40, placeId: S.main, party: 'المطبخ' } });
  lines[0].qty = 30;
  await refused('PATCH', `${lUrl}/purchases/${S.inv1.id}`, { token: L.acc, json: { lines } }, 409, 'STOCK_USED');
  eq((await good('GET', `${lUrl}/purchases/${S.inv1.id}`, { token: L.acc })).total, 553, 'the invoice as it was');
  // A date moved: its supplies' movement moves with it.
  const moved = await good('PATCH', `${lUrl}/purchases/${S.inv1.id}`, { token: L.acc, json: { date: S.D1 } });
  eq(`${moved.date}|${moved.total}`, `${S.D1}|553`, 'a new date, the same lines');
  const m2 = await good('GET', `${sStoreUrl}/moves?itemId=${S.oil.id}&from=${addDaysIso(today, -10)}&to=${today}`, { token: lOwner });
  eq(m2.find((m) => m.note.includes('F-1001')).date, S.D1, 'the movement on the new date');
  const audit = await good('GET', '/api/admin/audit', { token: admin });
  ok(['accounts.purchase', 'accounts.purchase.update', 'accounts.purchase.remove', 'accounts.supplier_payment', 'accounts.supplier_payment.update', 'accounts.supplier_payment.remove'].every((a) => audit.some((x) => x.action === a)), 'every change in the log');
});

await check('damage at an event: the customer\'s share on the bill and the papers, the hall\'s a maintenance expense that follows it', async () => {
  S.past = await good('POST', `/api/owner/halls/${lHall.id}/bookings`, { token: lOwner, json: { date: addDaysIso(today, -3), periodId: lHall.periods[0].id, customerName: 'عرس آل الفيتوري', customerPhone: '0925557788', guests: 250, eventType: 'عرس', status: 'confirmed' } });
  const dUrl = `${lUrl}/bookings/${S.past.id}/damages`;
  const before = await good('GET', `${lUrl}/bookings/${S.past.id}`, { token: L.acc });
  await refused('POST', `${lUrl}/bookings/${L.booking.id}/damages`, { token: L.acc, json: { what: 'كسر', cost: 100 } }, 409, 'NOT_YET');
  await refused('POST', dUrl, { token: L.acc, json: { what: 'كسر كراسي', cost: 600, customerShare: 601 } }, 400, 'BAD_INPUT');
  await refused('POST', dUrl, { token: L.acc, json: { what: 'كسر كراسي', cost: 0 } }, 400, 'BAD_INPUT');
  await refused('POST', dUrl, { token: L.acc, json: { what: 'ك', cost: 100 } }, 400, 'BAD_NAME');
  await refused('POST', dUrl, { token: L.acc, json: { what: 'كسر كراسي', cost: 100, date: today } }, 400, 'BAD_DATE');
  await refused('POST', dUrl, { token: S.desk, json: { what: 'كسر كراسي', cost: 100 } }, 403, 'NO_PERMISSION');
  let a = await good('POST', dUrl, { token: L.acc, json: { what: 'كسر 3 كراسي ذهبية', cost: 600, customerShare: 400, note: 'اتفقنا مع العريس' } });
  const line = a.lines.find((l) => l.kind === 'damage');
  eq(`${line.label}|${line.amount}|${line.detail}`, 'أضرار: كسر 3 كراسي ذهبية|400|من كلفة 600 د.ل', 'its own line on the bill');
  eq(`${a.totals.damages}|${a.totals.bill - before.totals.bill}|${a.totals.remaining - before.totals.remaining}`, '400|400|400', 'on the bill and what is left');
  const dmg = a.damages[0];
  eq(`${dmg.cost}|${dmg.customerShare}|${dmg.hallShare}|${dmg.date}|${dmg.byName}`, `600|400|200|${S.past.date}|سعاد المحاسبة`, 'the split, on the day of the event');
  // The hall's share: an expense of maintenance on that day, changed only from the damage.
  let e = await good('GET', `${lUrl}/expenses?from=${S.past.date}&to=${S.past.date}`, { token: lOwner });
  let mine = e.items.find((x) => x.damageId === dmg.id);
  eq(`${mine.amount}|${mine.grp}|${mine.typeName}|${mine.bookingId}|${mine.note}`, `200|other|صيانة|${S.past.id}|أضرار: كسر 3 كراسي ذهبية`, 'the hall\'s share');
  await refused('PATCH', `${lUrl}/expenses/${mine.id}`, { token: lOwner, json: { amount: 1 } }, 409, 'FROM_DAMAGE');
  await refused('DELETE', `${lUrl}/expenses/${mine.id}`, { token: lOwner }, 409, 'FROM_DAMAGE');
  // The statement: the customer's share with the events' value, the hall's with what was spent.
  const r = await good('GET', `${lUrl}/report?from=${S.past.date}&to=${S.past.date}`, { token: lOwner });
  eq(r.sales.damages, 400, 'the customer\'s share');
  eq(r.sales.total, r.sales.rent + r.sales.food + r.sales.extras + r.sales.charges + r.sales.damages, 'in the total');
  ok(r.spent.byType.some((t) => t.type === 'maintenance' && t.amount >= 200), 'the hall\'s share, as maintenance');
  const owing = r.dues.customers.find((x) => x.bookingId === S.past.id);
  eq(owing.remaining, a.totals.remaining, 'what the customer owes, with the damage');
  const g = await good('GET', `${lUrl}/ledger?from=${S.past.date}&to=${S.past.date}`, { token: lOwner });
  ok(g.days[0].lines.some((l) => l.kind === 'expense' && l.amount === -200 && l.label === 'صيانة'), 'the hall\'s share in the register');
  // The invoice and the contract print it.
  for (const kind of ['invoice', 'contract', 'confirm']) {
    const link = await good('POST', `${lUrl}/bookings/${S.past.id}/invoice`, { token: L.acc, json: { kind } });
    const html = htmlOf(await api('GET', link.path));
    if (kind === 'confirm') ok(html.includes(String(a.totals.bill.toLocaleString('en-US'))), 'the confirmation\'s value includes it');
    else ok(html.includes('أضرار: كسر 3 كراسي ذهبية'), `the ${kind} lists it`);
  }
  // Changed: all on the customer, then all on the hall.
  a = await good('PATCH', `${lUrl}/damages/${dmg.id}`, { token: L.acc, json: { customerShare: 600 } });
  eq(a.lines.find((l) => l.kind === 'damage').amount, 600, 'all on the customer');
  e = await good('GET', `${lUrl}/expenses?from=${S.past.date}&to=${S.past.date}`, { token: lOwner });
  eq(e.items.some((x) => x.damageId === dmg.id), false, 'nothing is the hall\'s');
  a = await good('PATCH', `${lUrl}/damages/${dmg.id}`, { token: L.acc, json: { cost: 450, customerShare: 0, what: 'كسر كرسيين' } });
  eq(a.lines.some((l) => l.kind === 'damage'), false, 'nothing on the bill');
  e = await good('GET', `${lUrl}/expenses?from=${S.past.date}&to=${S.past.date}`, { token: lOwner });
  mine = e.items.find((x) => x.damageId === dmg.id);
  eq(`${mine.amount}|${mine.note}`, '450|أضرار: كسر كرسيين', 'all the hall\'s');
  await refused('PATCH', `${lUrl}/damages/${dmg.id}`, { token: L.acc, json: { customerShare: 451 } }, 400, 'BAD_INPUT');
  // Removed: off the bill and off the expenses.
  a = await good('DELETE', `${lUrl}/damages/${dmg.id}`, { token: L.acc });
  eq(`${a.damages.length}|${a.totals.bill}`, `0|${before.totals.bill}`, 'gone from the account');
  e = await good('GET', `${lUrl}/expenses?from=${S.past.date}&to=${S.past.date}`, { token: lOwner });
  eq(e.items.some((x) => x.damageId === dmg.id), false, 'and the hall\'s share with it');
  await refused('DELETE', `${lUrl}/damages/${dmg.id}`, { token: L.acc }, 404, 'NOT_FOUND');
  S.damage = (await good('POST', dUrl, { token: lOwner, json: { what: 'ضياع مفرش طاولة', cost: 80, customerShare: 80 } })).damages[0];
});

await check('with suppliers or damage withheld by the developers, they are refused and hidden; the hall works as before', async () => {
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { suppliers: false, damages: false } } });
  const mineHall = (await good('GET', '/api/owner/halls', { token: lOwner })).find((x) => x.id === lHall.id);
  eq(`${mineHall.allowed.suppliers}|${mineHall.allowed.damages}`, 'false|false', 'the page is told');
  await refused('GET', `${lUrl}/suppliers`, { token: lOwner }, 403, 'NOT_ALLOWED');
  await refused('GET', `${lUrl}/purchases/form`, { token: lOwner }, 403, 'NOT_ALLOWED');
  await refused('POST', `${lUrl}/purchases`, { token: lOwner, json: { supplierId: S.a.id, lines: [{ itemId: S.rice.id, qty: 1, unitPrice: 1 }] } }, 403, 'NOT_ALLOWED');
  await refused('POST', `${lUrl}/suppliers/${S.a.id}/payments`, { token: lOwner, json: { amount: 1 } }, 403, 'NOT_ALLOWED');
  await refused('DELETE', `${lUrl}/supplier-payments/${S.pay100.id}`, { token: lOwner }, 403, 'NOT_ALLOWED');
  await refused('POST', `${lUrl}/bookings/${S.past.id}/damages`, { token: lOwner, json: { what: 'كسر', cost: 10 } }, 403, 'NOT_ALLOWED');
  await refused('PATCH', `${lUrl}/damages/${S.damage.id}`, { token: lOwner, json: { cost: 10 } }, 403, 'NOT_ALLOWED');
  const r = await good('GET', `${lUrl}/report?from=${S.D2}&to=${today}`, { token: lOwner });
  eq(r.dues.suppliers, null, 'no suppliers among what is owed');
  // What was already bought or damaged stays in the money: it was real.
  ok(r.spent.purchases > 0, 'the invoices still counted once');
  eq((await good('GET', `${lUrl}/bookings/${S.past.id}`, { token: lOwner })).totals.damages, 80, 'and the damage still on the bill');
  await good('PATCH', `/api/admin/halls/${lHall.id}`, { token: admin, json: { features: { suppliers: true, damages: true } } });
  eq((await good('GET', `${lUrl}/suppliers`, { token: lOwner })).suppliers.length, 2, 'back');
});

console.log('\nProduction configuration');
const prod = runtime({});
const prodDb = await prod.getD1Database('DB');
for (const stmt of schema) await prodDb.prepare(stmt).run();
await check('a new server lets nobody in by phone number until the developers switch it on', async () => {
  eq((await call(prod, 'GET', '/api/config')).data.phoneLogin, false, 'told');
  const r = await call(prod, 'POST', '/api/auth/phone/register', { json: { name: 'سالم القاضي', phone: '0915550077', password: 'Good-pass-1' } });
  eq(r.status, 403, 'refused');
  eq(r.data.error.code, 'PHONE_OFF', 'why');
});
await check('the development sign-in does not exist unless switched on', async () => {
  const r = await call(prod, 'POST', '/api/auth/dev', { json: { email: 'admin@example.com' } });
  eq(r.status, 404, 'status');
});
await check('Google sign-in refuses everything until the client id is configured', async () => {
  const r = await call(prod, 'POST', '/api/auth/google', { json: { idToken: googleToken({ sub: 'g-9' }) } });
  eq(r.status, 503, 'status');
  eq(r.data.error.code, 'GOOGLE_NOT_CONFIGURED', 'code');
  eq((await call(prod, 'GET', `/api/auth/google/start?challenge=${challengeOf(VERIFIER)}&return=farahna://auth`)).status, 503, 'browser flow');
  const cfg = (await call(prod, 'GET', '/api/config')).data;
  eq(cfg.googleReady, false, 'googleReady');
  eq(cfg.devLogin, false, 'devLogin');
  eq(cfg.appleReady, false, 'appleReady');
  eq((await call(prod, 'POST', '/api/auth/apple', { json: { idToken: 'x.y.z', nonce: 'n' } })).data.error.code, 'APPLE_NOT_CONFIGURED', 'Apple refused');
});

await mf.dispose();
await prod.dispose();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('Failed:\n - ' + failures.join('\n - '));
  process.exit(1);
}
