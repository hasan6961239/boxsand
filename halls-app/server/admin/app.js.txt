// فرحنا — the developers' dashboard. Plain modules, no build step.
// Every piece of server data is put on the page as text nodes (never as HTML).

const app = document.getElementById('app');
const store = { token: localStorage.getItem('farahna.admin.token'), me: null, config: null, cities: [] };

/* ───────────── tiny helpers ───────────── */

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

class ApiError extends Error {}

async function api(method, path, body) {
  const headers = {};
  if (store.token) headers.authorization = `Bearer ${store.token}`;
  let payload;
  if (body instanceof Blob) {
    headers['content-type'] = body.type;
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    throw new ApiError('تعذّر الاتصال بالخادم. تحقق من الإنترنت.');
  }
  const data = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(data?.error?.message ?? `خطأ ${res.status}`);
  return data;
}

/** Runs an action and shows its error instead of failing silently. */
async function run(fn, done) {
  try {
    const r = await fn();
    if (done) toast(done);
    return r;
  } catch (e) {
    toast(e instanceof ApiError ? e.message : 'حدث خطأ غير متوقع.');
    if (!(e instanceof ApiError)) console.error(e);
    return undefined;
  }
}

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const money = (n) => `${Math.round(n ?? 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')} د.ل`;
const fmtDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
};
const fmtWhen = (ms) => {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}، ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const toTime = (min) => `${String(Math.floor((min % 1440) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const fromTime = (v) => {
  const [hh, mm] = (v || '00:00').split(':').map(Number);
  return hh * 60 + mm;
};
function clock(min) {
  const m = min % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${hh < 12 ? 'ص' : 'م'}`;
}

const STATUS = {
  tentative: ['حجز مبدئي', 'amber'],
  review: ['بانتظار ردّ الصالة', 'brass'],
  confirmed: ['مؤكد', 'green'],
  rejected: ['مرفوض', 'red'],
  cancelled: ['ملغي', ''],
  expired: ['انتهت المهلة', ''],
};
const PLAN = { trial: 'تجربة مجانية', monthly: 'اشتراك شهري', yearly: 'اشتراك سنوي', commission: 'نسبة على الحجز', suspended: 'موقوفة' };
const AUDIENCE = { women: 'نسائية', men: 'رجالية', both: 'رجال ونساء' };
const ACCENTS = { wine: 'نبيذي', emerald: 'زمردي', navy: 'كحلي', plum: 'برقوقي', terracotta: 'طيني', teal: 'فيروزي', charcoal: 'فحمي', gold: 'ذهبي' };
const AMENITIES = {
  generator: 'مولّد كهربائي', ac: 'تكييف مركزي', parking: 'موقف سيارات', kitchen: 'مطبخ مجهّز', bridal: 'غرفة العروس', kosha: 'كوشة جاهزة',
  sound: 'نظام صوت', prayer: 'مصلّى', kids: 'ركن أطفال', access: 'مدخل لذوي الإعاقة', security: 'حراسة',
};
const ACTIONS = {
  'booking.confirm': 'تأكيد حجز', 'booking.reject': 'رفض حجز', 'booking.cancel': 'إلغاء حجز', 'booking.manual': 'حجز يدوي',
  'booking.refunded': 'إرجاع عربون', 'booking.unanswered': 'إلغاء لعدم الرد', 'hall.update': 'تعديل صالة', 'hall.create': 'إضافة صالة',
  'hall.delete': 'حذف صالة', 'hall.block': 'إغلاق يوم', 'hall.photo.add': 'إضافة صورة', 'hall.photo.remove': 'حذف صورة',
  'hall.member.add': 'ربط صاحب صالة', 'hall.member.remove': 'فك ربط صاحب صالة', 'user.update': 'تعديل حساب',
  'booking.account_deleted': 'حذف الزبون حسابه وله عربون', 'hall.unstaffed': 'صالة بلا مدير',
};

const statusTag = (b) => {
  const [label, tone] = STATUS[b.status] ?? [b.status, ''];
  return [h('span', { class: `tag ${tone}` }, label), b.refundDue ? h('span', { class: 'tag red' }, 'عربون يُرجَّع') : null];
};
const slotText = (b) => `${b.slotLabel ? `${b.slotLabel} · ` : ''}${clock(b.from)} – ${clock(b.to)}`;

const MARK = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 96 96');
  svg.setAttribute('aria-hidden', 'true');
  for (const [d, fill] of [
    ['M0 24C0 10.7 10.7 0 24 0h48c13.3 0 24 10.7 24 24v48c0 13.3-10.7 24-24 24H24C10.7 96 0 85.3 0 72V24Z', '#8C2F45'],
    ['M27 78V45c0-11.6 9.4-21 21-21s21 9.4 21 21v33h-7V45c0-7.7-6.3-14-14-14s-14 6.3-14 14v33h-7Z', '#FBF3E4'],
    ['M48 43.5l2.6 5.2 5.5-1.8-1.8 5.5 5.2 2.6-5.2 2.6 1.8 5.5-5.5-1.8-2.6 5.2-2.6-5.2-5.5 1.8 1.8-5.5-5.2-2.6 5.2-2.6-1.8-5.5 5.5 1.8L48 43.5Z', '#E0B565'],
  ]) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', fill);
    svg.append(p);
  }
  return svg;
};

function field(label, input) {
  return h('label', { class: 'f' }, label, input);
}

function dialog(title, body, actions) {
  const d = h('dialog', {}, h('div', { class: 'in' }, h('h2', {}, title), body, h('div', { class: 'row', style: 'justify-content:flex-end' }, actions)));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

/* ───────────── sign-in ───────────── */

function setSession(token) {
  store.token = token;
  if (token) localStorage.setItem('farahna.admin.token', token);
  else localStorage.removeItem('farahna.admin.token');
}

async function signOut() {
  await run(() => api('POST', '/api/auth/logout'));
  setSession(null);
  store.me = null;
  renderLogin();
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Sends the browser to Google; the secret kept here proves it is the same browser that comes back. */
async function startGoogle() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem('farahna.verifier', verifier);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  location.href = `/api/auth/google/start?challenge=${challenge}&return=${encodeURIComponent('/')}`;
}

/** Back from Google with a one-time code in the address bar. */
async function finishGoogle() {
  const code = new URLSearchParams(location.search).get('code');
  if (!code) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const verifier = sessionStorage.getItem('farahna.verifier');
  sessionStorage.removeItem('farahna.verifier');
  const r = await run(() => api('POST', '/api/auth/exchange', { code, verifier }));
  if (r) setSession(r.token);
}

function renderLogin(message) {
  const box = h('div', { class: 'card' }, MARK(), h('h1', {}, 'لوحة المطورين'), h('p', { class: 'muted' }, 'للمشرفين على تطبيق فرحنا فقط.'));
  if (message) box.append(h('p', { class: 'tag red', style: 'justify-self:center' }, message));

  const finish = async (path, body) => {
    const r = await run(() => api('POST', path, body));
    if (!r) return;
    setSession(r.token);
    boot();
  };

  if (store.config?.googleReady) {
    box.append(h('button', { class: 'btn primary', onclick: startGoogle }, 'الدخول عبر Google'));
  } else if (!store.config?.devLogin) {
    box.append(h('p', { class: 'muted small' }, 'تسجيل الدخول عبر Google لم يُفعَّل على الخادم بعد.'));
  }

  if (store.config?.devLogin) {
    const email = h('input', { type: 'email', placeholder: 'admin@example.com', 'aria-label': 'البريد', dir: 'ltr' });
    box.append(
      h('form', { class: 'grid', onsubmit: (e) => (e.preventDefault(), finish('/api/auth/dev', { email: email.value })) },
        h('span', { class: 'tag amber', style: 'justify-self:center' }, 'وضع التطوير المحلي'),
        email,
        h('button', { class: 'btn primary' }, 'دخول تجريبي'),
      ),
    );
  }
  app.replaceChildren(h('div', { class: 'login' }, box));
}

/* ───────────── shell and routing ───────────── */

const ROUTES = [
  ['overview', 'نظرة عامة'],
  ['users', 'الحسابات'],
  ['halls', 'الصالات'],
  ['bookings', 'الحجوزات'],
  ['contacts', 'سجل الأرقام'],
  ['audit', 'سجل التغييرات'],
];

function shell(active, content) {
  app.replaceChildren(
    h('div', { class: 'shell' },
      h('aside', { class: 'side' },
        h('div', { class: 'brand' }, MARK(), h('b', {}, 'فرحنا')),
        h('nav', { class: 'nav', 'aria-label': 'الأقسام' }, ROUTES.map(([id, label]) => h('a', { href: `#/${id}`, 'aria-current': id === active ? 'page' : null }, label))),
        h('div', { class: 'who' }, h('div', { class: 'small' }, store.me.name || store.me.email), h('button', { class: 'btn sm', style: 'margin-top:6px', onclick: signOut }, 'خروج')),
      ),
      h('main', { class: 'main' }, content),
    ),
  );
}

const pageHead = (title, ...right) => h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'row' }, right));
const loading = () => h('div', { class: 'empty' }, 'جارٍ التحميل…');

async function route() {
  if (!store.me) return;
  const [, name = 'overview', arg] = location.hash.split('/');
  const view = { overview, users, halls: arg ? hallEditor : halls, bookings, contacts, audit }[name] ?? overview;
  shell(name, loading());
  const content = await run(() => view(arg));
  if (content) shell(name, content);
}

/* ───────────── overview ───────────── */

async function overview() {
  const [o, recent] = await Promise.all([api('GET', '/api/admin/overview'), api('GET', '/api/admin/bookings')]);
  const tile = (value, label, extra) => h('div', { class: `card tile ${extra ?? ''}` }, h('b', { class: 'num' }, value), h('span', { class: 'muted small' }, label));
  const b = o.bookings;
  return [
    pageHead('نظرة عامة'),
    h('div', { class: 'grid tiles' },
      o.refundsDue ? h('a', { href: '#/bookings', style: 'text-decoration:none', onclick: () => sessionStorage.setItem('farahna.refund', '1') }, tile(o.refundsDue, 'عربون يجب إرجاعه للزبائن', 'alert')) : null,
      tile(o.users.total, `حساب مسجّل · ${o.users.last30Days} في آخر 30 يوماً`),
      tile(o.devices.total, `جهاز فتح التطبيق · ${o.devices.notSignedIn} بدون تسجيل دخول`),
      tile(`${o.halls.published} / ${o.halls.total}`, 'صالة ظاهرة للزبائن'),
      tile(b.review ?? 0, 'حجز بانتظار ردّ الصالة'),
      tile(b.tentative ?? 0, 'حجز مبدئي بانتظار العربون'),
      tile(b.confirmed ?? 0, 'حجز مؤكد'),
      tile(o.contactsLast30Days, 'مرة فُتح فيها رقم صالة (30 يوماً)'),
    ),
    h('div', { class: 'section' }, h('h2', {}, 'آخر الحجوزات'), bookingsTable(recent.bookings.slice(0, 8))),
  ];
}

/* ───────────── accounts ───────────── */

async function users() {
  const state = { q: '', offset: 0 };
  const body = h('div', {});
  const load = async () => {
    const r = await run(() => api('GET', `/api/admin/users?q=${encodeURIComponent(state.q)}&offset=${state.offset}`));
    if (!r) return;
    body.replaceChildren(
      r.users.length === 0
        ? h('div', { class: 'card empty' }, state.q ? 'لا نتائج لهذا البحث.' : 'لا حسابات بعد. تظهر هنا حسابات كل من يسجّل دخوله في التطبيق.')
        : h('div', { class: 'tablewrap' },
            h('table', { class: 'wide' },
              h('thead', {}, h('tr', {}, ['الاسم', 'البريد', 'الهاتف', 'الدور', 'حجوزات', 'سجّل في', 'آخر ظهور', ''].map((t) => h('th', {}, t)))),
              h('tbody', {}, r.users.map(userRow)),
            ),
          ),
      h('div', { class: 'row', style: 'margin-top:12px' },
        state.offset > 0 ? h('button', { class: 'btn sm', onclick: () => ((state.offset -= 50), load()) }, 'السابق') : null,
        r.more ? h('button', { class: 'btn sm', onclick: () => ((state.offset += 50), load()) }, 'التالي') : null,
      ),
    );
  };
  const userRow = (u) =>
    h('tr', {},
      h('td', {}, u.name || '—', u.blocked ? [' ', h('span', { class: 'tag red' }, 'موقوف')] : null),
      h('td', { class: 'num' }, u.email ?? '—'),
      h('td', { class: 'num' }, u.phone ?? '—'),
      h('td', {}, u.role === 'admin' ? h('span', { class: 'tag primary' }, 'مشرف') : u.halls ? h('span', { class: 'tag brass' }, `صاحب: ${u.halls}`) : h('span', { class: 'tag' }, 'زبون')),
      h('td', { class: 'num' }, u.bookings),
      h('td', { class: 'small nowrap' }, fmtWhen(u.createdAt)),
      h('td', { class: 'small nowrap' }, fmtWhen(u.lastSeenAt)),
      h('td', { class: 'nowrap' },
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', onclick: () => makeOwner(u, load) }, 'ربطه بصالة'),
          u.id === store.me.id ? null : h('button', { class: 'btn sm', onclick: async () => (await run(() => api('PATCH', `/api/admin/users/${u.id}`, { blocked: !u.blocked }), u.blocked ? 'أُعيد تفعيل الحساب' : 'أُوقف الحساب'), load()) }, u.blocked ? 'تفعيل' : 'إيقاف'),
          u.id === store.me.id ? null : h('button', { class: 'btn sm', onclick: async () => (await run(() => api('PATCH', `/api/admin/users/${u.id}`, { role: u.role === 'admin' ? 'customer' : 'admin' }), 'تم تغيير الدور'), load()) }, u.role === 'admin' ? 'إلغاء المشرف' : 'جعله مشرفاً'),
        ),
      ),
    );
  let timer;
  const search = h('input', { type: 'search', placeholder: 'ابحث بالاسم أو البريد أو الهاتف', 'aria-label': 'بحث في الحسابات', style: 'width:min(320px,100%)', oninput: (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value.trim(); state.offset = 0; load(); }, 300); } });
  await load();
  return [pageHead('الحسابات', search), body];
}

/** Turns a customer into a hall owner by attaching the account to a hall. */
async function makeOwner(user, after) {
  const all = await run(() => api('GET', '/api/admin/halls'));
  if (!all) return;
  if (all.length === 0) return toast('أضف صالة أولاً من قسم الصالات.');
  const select = h('select', {}, all.map((x) => h('option', { value: x.id }, `${x.name} — ${x.area || 'بدون منطقة'}`)));
  const d = dialog(`ربط ${user.name || user.email} بصالة`,
    [h('p', { class: 'muted' }, 'بعد الربط تظهر له لوحة إدارة هذه الصالة داخل التطبيق من «حسابي».'), field('الصالة', select)],
    [
      h('button', { class: 'btn', onclick: () => d.close() }, 'تراجع'),
      h('button', { class: 'btn primary', onclick: async () => { const ok = await run(() => api('POST', `/api/admin/halls/${select.value}/members`, { userId: user.id }), 'تم الربط'); if (ok) { d.close(); after(); } } }, 'ربط'),
    ],
  );
}

/* ───────────── halls ───────────── */

async function halls() {
  const list = await api('GET', '/api/admin/halls');
  const add = () => {
    const name = h('input', { type: 'text' });
    const area = h('input', { type: 'text', placeholder: 'مثال: زاوية المحجوب' });
    const d = dialog('صالة جديدة',
      [field('اسم الصالة', name), field('المنطقة', area), h('p', { class: 'muted small' }, 'تُضاف مخفية. أكمل بياناتها وصورها ثم أظهرها للزبائن.')],
      [
        h('button', { class: 'btn', onclick: () => d.close() }, 'تراجع'),
        h('button', { class: 'btn primary', onclick: async () => { const made = await run(() => api('POST', '/api/admin/halls', { name: name.value, area: area.value })); if (made) { d.close(); location.hash = `#/halls/${made.id}`; } } }, 'إضافة'),
      ],
    );
  };
  return [
    pageHead('الصالات', h('button', { class: 'btn primary', onclick: add }, 'إضافة صالة')),
    list.length === 0
      ? h('div', { class: 'card empty' }, 'لا صالات بعد. أضف أول صالة لتبدأ.')
      : h('div', { class: 'tablewrap' },
          h('table', {},
            h('thead', {}, h('tr', {}, ['الصالة', 'الحالة', 'الخطة', 'أصحابها', 'مؤكدة', 'مفتوحة', 'قيمة المؤكد'].map((t) => h('th', {}, t)))),
            h('tbody', {}, list.map((x) =>
              h('tr', { class: 'click', onclick: () => (location.hash = `#/halls/${x.id}`) },
                h('td', {}, h('b', {}, x.name), h('div', { class: 'small muted' }, `${x.area || '—'} · ${AUDIENCE[x.audience]}`)),
                h('td', {}, h('span', { class: `tag ${x.published ? 'green' : ''}` }, x.published ? 'ظاهرة' : 'مخفية'), x.featured ? [' ', h('span', { class: 'tag brass' }, 'مميزة')] : null),
                h('td', {}, h('span', { class: `tag ${x.plan === 'suspended' ? 'red' : ''}` }, PLAN[x.plan]), x.planUntil ? h('div', { class: 'small muted num' }, `حتى ${x.planUntil}`) : null),
                h('td', { class: 'small' }, x.members.length ? x.members.map((m) => m.name || m.email).join('، ') : h('span', { class: 'tag amber' }, 'بلا صاحب')),
                h('td', { class: 'num' }, x.stats.confirmed ?? 0),
                h('td', { class: 'num' }, x.stats.open ?? 0, x.stats.refunds ? [' ', h('span', { class: 'tag red' }, `${x.stats.refunds} إرجاع`)] : null),
                h('td', { class: 'num' }, money(x.stats.value)),
              ),
            )),
          ),
        ),
  ];
}

/** Shrinks a picked photo in the browser so uploads stay small. */
async function shrink(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
}

async function hallEditor(id) {
  const all = await api('GET', '/api/admin/halls');
  const x = all.find((v) => v.id === id);
  if (!x) return [pageHead('الصالة غير موجودة'), h('a', { href: '#/halls' }, 'رجوع إلى الصالات')];
  if (store.cities.length === 0) store.cities = await api('GET', '/api/cities');

  const input = (type, value, extra) => h('input', { type, value: value ?? '', ...extra });
  const f = {
    name: input('text', x.name),
    cityId: h('select', {}, store.cities.map((c) => h('option', { value: c.id, selected: c.id === x.cityId }, c.name))),
    area: input('text', x.area),
    address: input('text', x.address),
    audience: h('select', {}, Object.entries(AUDIENCE).map(([k, v]) => h('option', { value: k, selected: k === x.audience }, v))),
    capacity: input('number', x.capacity, { min: 0 }),
    about: h('textarea', { value: x.about }),
    notes: h('textarea', { value: x.notes, placeholder: 'ملاحظات تظهر للزبون في صفحة الصالة' }),
    cancellation: h('textarea', { value: x.cancellation }),
    accent: h('select', {}, Object.entries(ACCENTS).map(([k, v]) => h('option', { value: k, selected: k === x.accent }, v))),
    deposit: input('number', x.deposit, { min: 0 }),
    holdHours: input('number', x.holdHours, { min: 1, max: 168 }),
    workFrom: input('time', toTime(x.workFrom)),
    workTo: input('time', toTime(x.workTo)),
    phone: input('text', x.phone, { dir: 'ltr', placeholder: '0912345678' }),
    whatsapp: input('text', x.whatsapp ?? '', { dir: 'ltr' }),
    openFrom: input('time', toTime(x.hourly.openFrom)),
    openTo: input('time', toTime(x.hourly.openTo)),
    hourPrice: input('number', x.hourly.price, { min: 0 }),
    hourSpecial: input('number', x.hourly.specialPrice, { min: 0 }),
    minHours: input('number', x.hourly.minHours, { min: 1, max: 24 }),
    published: h('input', { type: 'checkbox', checked: x.published }),
    featured: h('input', { type: 'checkbox', checked: x.featured }),
    plan: h('select', {}, Object.entries(PLAN).map(([k, v]) => h('option', { value: k, selected: k === x.plan }, v))),
    planUntil: input('date', x.planUntil ?? ''),
    commissionPct: input('number', x.commissionPct, { min: 0, max: 50, step: 0.5 }),
  };

  // How time is sold
  let mode = x.bookingMode;
  const modeBox = h('div', {});
  const periodRows = h('div', { class: 'grid' });
  const addPeriod = (p) => {
    const row = h('div', { class: 'period card', 'data-id': p.id ?? '' },
      field('اسم الفترة', input('text', p.name, { 'data-k': 'name', placeholder: 'مثال: يوم كامل' })),
      field('من', input('time', toTime(p.from ?? 840), { 'data-k': 'from' })),
      field('إلى', input('time', toTime(p.to ?? 0), { 'data-k': 'to' })),
      field('السعر', input('number', p.price ?? '', { 'data-k': 'price', min: 1 })),
      field('سعر الأيام الخاصة', input('number', p.specialPrice ?? '', { 'data-k': 'specialPrice', min: 1 })),
      h('button', { class: 'btn sm danger', type: 'button', onclick: () => row.remove() }, 'حذف'),
    );
    periodRows.append(row);
  };
  x.periods.forEach(addPeriod);
  const drawMode = () => {
    modeBox.replaceChildren(
      mode === 'periods'
        ? h('div', { class: 'grid' }, h('p', { class: 'muted small' }, 'الزبون يختار فترة جاهزة. فترة تنتهي عند 00:00 أو قبل بدايتها تُعتبر ممتدة لما بعد منتصف الليل.'), periodRows, h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: () => addPeriod({}) }, 'إضافة فترة')))
        : h('div', { class: 'grid' }, h('p', { class: 'muted small' }, 'الزبون يختار من الساعة كم إلى كم، والسعر = عدد الساعات × سعر الساعة.'),
            h('div', { class: 'cols' }, field('تفتح من', f.openFrom), field('إلى', f.openTo), field('سعر الساعة', f.hourPrice), field('سعر الساعة في الأيام الخاصة', f.hourSpecial), field('أقل مدة (ساعات)', f.minHours))),
    );
  };
  const modeRadio = (value, label) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'mode', checked: mode === value, onchange: () => ((mode = value), drawMode()) }), label);
  drawMode();

  const dayBoxes = [6, 0, 1, 2, 3, 4, 5].map((d) => h('label', {}, h('input', { type: 'checkbox', value: d, checked: x.specialDays.includes(d) }), h('span', {}, DAYS[d])));
  const amenityBoxes = Object.entries(AMENITIES).map(([k, v]) => h('label', {}, h('input', { type: 'checkbox', value: k, checked: x.amenities.includes(k) }), h('span', {}, v)));

  const payRows = h('div', { class: 'grid' });
  const addPay = (p) => {
    const row = h('div', { class: 'card cols', 'data-id': p.id ?? '' },
      field('النوع', h('select', { 'data-k': 'kind' }, h('option', { value: 'bank', selected: p.kind !== 'wallet' }, 'حساب مصرفي'), h('option', { value: 'wallet', selected: p.kind === 'wallet' }, 'محفظة إلكترونية'))),
      field('المصرف أو الخدمة', input('text', p.provider, { 'data-k': 'provider' })),
      field('اسم صاحب الحساب', input('text', p.holder, { 'data-k': 'holder' })),
      field('الرقم', input('text', p.number, { 'data-k': 'number', dir: 'ltr' })),
      h('div', { style: 'align-self:end' }, h('button', { class: 'btn sm danger', type: 'button', onclick: () => row.remove() }, 'حذف')),
    );
    payRows.append(row);
  };
  x.payments.forEach(addPay);

  const collect = (root) => [...root.children].map((row) => {
    const o = row.dataset.id ? { id: row.dataset.id } : {};
    row.querySelectorAll('[data-k]').forEach((el) => {
      const k = el.dataset.k;
      o[k] = el.type === 'time' ? fromTime(el.value) : el.type === 'number' ? Number(el.value) : el.value;
    });
    return o;
  });

  const save = async () => {
    const saved = await run(() =>
      api('PATCH', `/api/admin/halls/${id}`, {
        name: f.name.value, cityId: f.cityId.value, area: f.area.value, address: f.address.value, audience: f.audience.value,
        capacity: Number(f.capacity.value), about: f.about.value, notes: f.notes.value, cancellation: f.cancellation.value, accent: f.accent.value,
        amenities: amenityBoxes.map((l) => l.firstChild).filter((i) => i.checked).map((i) => i.value),
        bookingMode: mode,
        periods: collect(periodRows),
        hourly: { openFrom: fromTime(f.openFrom.value), openTo: fromTime(f.openTo.value), price: Number(f.hourPrice.value), specialPrice: Number(f.hourSpecial.value), minHours: Number(f.minHours.value) },
        specialDays: dayBoxes.map((l) => l.firstChild).filter((i) => i.checked).map((i) => Number(i.value)),
        deposit: Number(f.deposit.value), holdHours: Number(f.holdHours.value), workFrom: fromTime(f.workFrom.value), workTo: fromTime(f.workTo.value),
        phone: f.phone.value, whatsapp: f.whatsapp.value,
        payments: collect(payRows),
        published: f.published.checked, featured: f.featured.checked, plan: f.plan.value, planUntil: f.planUntil.value || null, commissionPct: Number(f.commissionPct.value),
      }), 'حُفظت الصالة');
    if (saved) route();
  };

  // Photos are saved the moment they are picked or removed.
  const photoGrid = h('div', { class: 'photos' });
  const drawPhotos = (photos) => photoGrid.replaceChildren(
    ...photos.map((p) => h('div', { class: 'photo' }, h('img', { src: p.url, alt: `صورة ${x.name}`, loading: 'lazy' }),
      h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (await run(() => api('DELETE', `/api/owner/halls/${id}/photos/${p.id}`), 'حُذفت الصورة')) route(); } }, 'حذف'))),
    photos.length === 0 ? h('p', { class: 'muted small' }, 'لا صور بعد. أول صورة تصبح صورة الغلاف.') : '',
  );
  drawPhotos(x.photos);
  const picker = h('div', {}, h('label', { class: 'btn sm pick' }, 'إضافة صور', h('input', { type: 'file', accept: 'image/*', multiple: true, onchange: async (e) => {
    let done = 0;
    for (const file of e.target.files) if (await run(async () => api('POST', `/api/owner/halls/${id}/photos`, await shrink(file)))) done++;
    if (done) toast(done === 1 ? 'رُفعت الصورة' : `رُفعت ${done} صور`);
    route();
  } })));

  // Owners
  const ownerList = h('div', { class: 'grid' }, x.members.length === 0 ? h('p', { class: 'muted small' }, 'لا يوجد صاحب مربوط بهذه الصالة بعد.') : x.members.map((m) =>
    h('div', { class: 'row card', style: 'justify-content:space-between' }, h('div', {}, h('b', {}, m.name || '—'), h('div', { class: 'small muted num' }, m.email ?? '')),
      h('button', { class: 'btn sm danger', onclick: async () => { if (await run(() => api('DELETE', `/api/admin/halls/${id}/members/${m.id}`), 'أُزيل الربط')) route(); } }, 'إزالة'))));
  const found = h('div', { class: 'grid' });
  let timer;
  const findUser = h('input', { type: 'search', placeholder: 'ابحث عن حساب بالاسم أو البريد لربطه', 'aria-label': 'بحث عن حساب', oninput: (e) => {
    clearTimeout(timer);
    const q = e.target.value.trim();
    timer = setTimeout(async () => {
      if (q.length < 2) return found.replaceChildren();
      const r = await run(() => api('GET', `/api/admin/users?q=${encodeURIComponent(q)}`));
      if (!r) return;
      found.replaceChildren(...(r.users.length ? r.users.slice(0, 6).map((u) =>
        h('div', { class: 'row card', style: 'justify-content:space-between' }, h('div', {}, h('b', {}, u.name || '—'), h('div', { class: 'small muted num' }, u.email ?? '')),
          h('button', { class: 'btn sm primary', onclick: async () => { if (await run(() => api('POST', `/api/admin/halls/${id}/members`, { userId: u.id }), 'تم الربط')) route(); } }, 'ربط'))) : [h('p', { class: 'muted small' }, 'لا نتائج. يجب أن يسجّل الشخص دخوله في التطبيق مرة واحدة أولاً.')]));
    }, 300);
  } });

  const remove = () => {
    const d = dialog('حذف الصالة؟', h('p', { class: 'muted' }, 'تُحذف الصالة وصورها نهائياً. لا يمكن حذف صالة لها حجوزات مسجّلة.'), [
      h('button', { class: 'btn', onclick: () => d.close() }, 'تراجع'),
      h('button', { class: 'btn danger', onclick: async () => { const ok = await run(() => api('DELETE', `/api/admin/halls/${id}`), 'حُذفت الصالة'); d.close(); if (ok) location.hash = '#/halls'; } }, 'حذف نهائي'),
    ]);
  };

  const section = (title, ...kids) => h('section', { class: 'section' }, h('h2', {}, title), ...kids);
  return [
    pageHead(x.name, h('a', { class: 'btn', href: '#/halls' }, 'كل الصالات'), h('button', { class: 'btn primary', onclick: save }, 'حفظ')),
    h('div', { class: 'card row' },
      h('label', { class: 'check' }, f.published, 'ظاهرة للزبائن'),
      h('label', { class: 'check' }, f.featured, 'صالة مميزة'),
      h('span', { class: 'muted small' }, `مؤكدة: ${x.stats.confirmed ?? 0} · قادمة: ${x.stats.upcoming ?? 0} · مفتوحة: ${x.stats.open ?? 0} · قيمة المؤكد: ${money(x.stats.value)}`),
    ),
    section('الأساسيات', h('div', { class: 'cols' }, field('الاسم', f.name), field('المدينة', f.cityId), field('المنطقة', f.area), field('التصنيف', f.audience), field('السعة (ضيف)', f.capacity)), field('العنوان', f.address)),
    section('الصور', photoGrid, picker),
    section('الوصف', field('عن الصالة', f.about), field('ملاحظات للزبون', f.notes), field('سياسة الإلغاء', f.cancellation), h('div', { class: 'cols' }, field('لون صفحة الصالة', f.accent))),
    section('المرافق', h('div', { class: 'days' }, amenityBoxes)),
    section('نظام الحجز', h('div', { class: 'row' }, modeRadio('periods', 'فترات'), modeRadio('hourly', 'بالساعة')), modeBox,
      h('div', { class: 'grid' }, h('span', { class: 'small muted' }, 'الأيام ذات السعر الخاص'), h('div', { class: 'days' }, dayBoxes))),
    section('العربون والردّ', h('div', { class: 'cols' }, field('العربون (د.ل)', f.deposit), field('مهلة الحجز المبدئي (ساعة)', f.holdHours), field('الدوام يبدأ', f.workFrom), field('الدوام ينتهي', f.workTo)),
      h('p', { class: 'muted small' }, 'بعد رفع الإيصال أمام الصالة ساعة واحدة من وقت الدوام لتقبل أو ترفض، وإلا يُلغى الحجز ويُعلَّم العربون للإرجاع. الدوام 4 ساعات على الأقل؛ إن كانت النهاية قبل البداية فهو يمتد بعد منتصف الليل، ونفس الوقت في الخانتين يعني على مدار الساعة.')),
    section('التواصل', h('div', { class: 'cols' }, field('الهاتف', f.phone), field('واتساب', f.whatsapp))),
    section('طرق استلام العربون', payRows, h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: () => addPay({}) }, 'إضافة حساب أو محفظة'))),
    section('أصحاب الصالة', ownerList, findUser, found),
    section('الاشتراك', h('div', { class: 'cols' }, field('الخطة', f.plan), field('سارية حتى', f.planUntil), field('نسبة العمولة %', f.commissionPct))),
    h('div', { class: 'section row', style: 'justify-content:space-between' }, h('button', { class: 'btn danger', onclick: remove }, 'حذف الصالة'), h('button', { class: 'btn primary', onclick: save }, 'حفظ')),
  ];
}

/* ───────────── bookings ───────────── */

function bookingsTable(list, reload) {
  if (list.length === 0) return h('div', { class: 'card empty' }, 'لا حجوزات مطابقة.');
  return h('div', { class: 'tablewrap' },
    h('table', {},
      h('thead', {}, h('tr', {}, ['الرقم', 'الصالة', 'الزبون', 'الموعد', 'السعر', 'الحالة', 'أُنشئ'].map((t) => h('th', {}, t)))),
      h('tbody', {}, list.map((b) =>
        h('tr', { class: 'click', onclick: () => bookingDialog(b, reload) },
          h('td', { class: 'num' }, b.code),
          h('td', {}, b.hallName),
          h('td', {}, b.customerName, h('div', { class: 'small muted num' }, b.customerPhone)),
          h('td', {}, fmtDay(b.date), h('div', { class: 'small muted' }, slotText(b))),
          h('td', { class: 'num' }, money(b.price), h('div', { class: 'small muted' }, `عربون ${money(b.deposit)}`)),
          h('td', {}, h('div', { class: 'row', style: 'gap:4px' }, statusTag(b)), b.source === 'manual' ? h('div', { class: 'small muted' }, 'حجز يدوي') : null),
          h('td', { class: 'small' }, fmtWhen(b.createdAt)),
        ),
      )),
    ),
  );
}

function bookingDialog(b, reload) {
  const line = (k, v) => h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', { class: 'muted small' }, k), h('span', {}, v));
  const receipt = h('div', {});
  if (b.receipt?.hasImage) {
    // The image needs the session header, so it is fetched and shown from memory.
    fetch(`/api/bookings/${b.id}/receipt-image`, { headers: { authorization: `Bearer ${store.token}` } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => blob && receipt.append(h('img', { src: URL.createObjectURL(blob), alt: 'صورة الإيصال', style: 'max-width:100%;border-radius:10px' })));
  }
  const act = async (fn, msg) => { if (await run(fn, msg)) { d.close(); (reload ?? route)(); } };
  const decide = (decision, label, cls) => h('button', { class: `btn sm ${cls}`, onclick: () => act(() => api('POST', `/api/owner/bookings/${b.id}/decision`, { decision }), 'تم') }, label);
  const live = ['tentative', 'review', 'confirmed'].includes(b.status);
  const d = dialog(`حجز ${b.code}`,
    h('div', { class: 'grid' },
      h('div', { class: 'row', style: 'gap:6px' }, statusTag(b)),
      line('الصالة', b.hallName), line('الزبون', `${b.customerName} · ${b.customerPhone}`), line('الموعد', `${fmtDay(b.date)} · ${slotText(b)}`),
      line('المناسبة', `${b.eventType || '—'}${b.guests ? ` · ${b.guests} ضيف` : ''}`), line('السعر / العربون', `${money(b.price)} / ${money(b.deposit)}`),
      b.respondBy ? line('مهلة ردّ الصالة', fmtWhen(b.respondBy)) : null,
      b.expiresAt ? line('مهلة العربون', fmtWhen(b.expiresAt)) : null,
      b.receipt ? line('رقم الحوالة', b.receipt.reference ?? '—') : null,
      b.refundedAt ? line('أُرجع العربون', fmtWhen(b.refundedAt)) : null,
      b.decisionNote ? line('ملاحظة', b.decisionNote) : null,
      b.notes ? line('ملاحظات الزبون', b.notes) : null,
      receipt,
    ),
    [
      b.refundDue ? h('button', { class: 'btn sm primary', onclick: () => act(() => api('POST', `/api/owner/bookings/${b.id}/refunded`), 'سُجّل إرجاع العربون') }, 'تم إرجاع العربون') : null,
      b.status === 'tentative' || b.status === 'review' ? decide('confirm', 'تأكيد', 'primary') : null,
      b.status === 'tentative' || b.status === 'review' ? decide('reject', 'رفض', 'danger') : null,
      live ? decide('cancel', 'إلغاء', 'danger') : null,
      h('button', { class: 'btn sm', onclick: () => d.close() }, 'إغلاق'),
    ],
  );
}

async function bookings() {
  const allHalls = await api('GET', '/api/admin/halls');
  const state = { hall: '', status: '', refund: sessionStorage.getItem('farahna.refund') === '1', offset: 0 };
  sessionStorage.removeItem('farahna.refund');
  const body = h('div', {});
  const load = async () => {
    const r = await run(() => api('GET', `/api/admin/bookings?hall=${state.hall}&status=${state.status}&refund=${state.refund ? 1 : 0}&offset=${state.offset}`));
    if (!r) return;
    body.replaceChildren(bookingsTable(r.bookings, load), h('div', { class: 'row', style: 'margin-top:12px' },
      state.offset > 0 ? h('button', { class: 'btn sm', onclick: () => ((state.offset -= 50), load()) }, 'السابق') : null,
      r.more ? h('button', { class: 'btn sm', onclick: () => ((state.offset += 50), load()) }, 'التالي') : null));
  };
  const pick = (key) => (e) => { state[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; state.offset = 0; load(); };
  await load();
  return [
    pageHead('الحجوزات'),
    h('div', { class: 'card row', style: 'margin-bottom:14px' },
      h('select', { 'aria-label': 'الصالة', style: 'width:auto', onchange: pick('hall') }, h('option', { value: '' }, 'كل الصالات'), allHalls.map((x) => h('option', { value: x.id }, x.name))),
      h('select', { 'aria-label': 'الحالة', style: 'width:auto', onchange: pick('status') }, h('option', { value: '' }, 'كل الحالات'), Object.entries(STATUS).map(([k, [v]]) => h('option', { value: k }, v))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.refund, onchange: pick('refund') }), 'عربون يجب إرجاعه فقط'),
    ),
    body,
  ];
}

/* ───────────── logs ───────────── */

async function contacts() {
  const list = await api('GET', '/api/admin/contacts');
  const KIND = { reveal: 'أظهر الرقم', call: 'ضغط اتصال', whatsapp: 'ضغط واتساب' };
  return [
    pageHead('سجل الأرقام'),
    h('p', { class: 'muted' }, 'كل مرة فتح فيها زبون رقم صالة أو ضغط زر الاتصال. هذا ما يثبت الزبائن الذين جاء بهم التطبيق لكل صالة.'),
    list.length === 0
      ? h('div', { class: 'card empty' }, 'لا شيء بعد.')
      : h('div', { class: 'tablewrap' }, h('table', {},
          h('thead', {}, h('tr', {}, ['الوقت', 'الصالة', 'الزبون', 'البريد', 'الهاتف', 'الفعل'].map((t) => h('th', {}, t)))),
          h('tbody', {}, list.map((e) => h('tr', {}, h('td', { class: 'small' }, fmtWhen(e.at)), h('td', {}, e.hallName), h('td', {}, e.name), h('td', { class: 'num' }, e.email ?? '—'), h('td', { class: 'num' }, e.phone ?? '—'), h('td', {}, h('span', { class: 'tag' }, KIND[e.kind] ?? e.kind))))),
        )),
  ];
}

async function audit() {
  const list = await api('GET', '/api/admin/audit');
  return [
    pageHead('سجل التغييرات'),
    list.length === 0
      ? h('div', { class: 'card empty' }, 'لا شيء بعد.')
      : h('div', { class: 'tablewrap' }, h('table', {},
          h('thead', {}, h('tr', {}, ['الوقت', 'من', 'الإجراء', 'التفاصيل'].map((t) => h('th', {}, t)))),
          h('tbody', {}, list.map((a) => h('tr', {}, h('td', { class: 'small' }, fmtWhen(a.at)), h('td', {}, a.by), h('td', {}, ACTIONS[a.action] ?? a.action), h('td', { class: 'small muted' }, a.detail)))),
        )),
  ];
}

/* ───────────── start ───────────── */

async function boot() {
  app.replaceChildren(loading());
  store.config = (await run(() => api('GET', '/api/config'))) ?? {};
  await finishGoogle();
  store.me = store.token ? await run(() => api('GET', '/api/me')) : null;
  if (!store.me) {
    setSession(null);
    return renderLogin();
  }
  if (store.me.role !== 'admin') {
    const who = store.me.email ?? store.me.name;
    await run(() => api('POST', '/api/auth/logout'));
    setSession(null);
    store.me = null;
    return renderLogin(`الحساب ${who} ليس مشرفاً.`);
  }
  route();
}

window.addEventListener('hashchange', route);
boot();
