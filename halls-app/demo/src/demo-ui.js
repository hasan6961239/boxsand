// صالتي — نسخة العرض: شاشة الترحيب، الجولة التعريفية، وشريط التجربة.
// كلها فوق الصفحة الحقيقية، بلا أي تغيير فيها.

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') n.setAttribute('style', v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};
const svg = (markup) => {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstChild;
};

const MARK = () => svg(`<svg viewBox="0 0 96 96" aria-hidden="true">
  <path fill="#8C2F45" d="M0 24C0 10.7 10.7 0 24 0h48c13.3 0 24 10.7 24 24v48c0 13.3-10.7 24-24 24H24C10.7 96 0 85.3 0 72V24Z"/>
  <path fill="#FBF3E4" d="M27 78V45c0-11.6 9.4-21 21-21s21 9.4 21 21v33h-7V45c0-7.7-6.3-14-14-14s-14 6.3-14 14v33h-7Z"/>
  <path fill="#E0B565" d="M48 43.5l2.6 5.2 5.5-1.8-1.8 5.5 5.2 2.6-5.2 2.6 1.8 5.5-5.5-1.8-2.6 5.2-2.6-5.2-5.5 1.8 1.8-5.5-5.2-2.6 5.2-2.6-1.8-5.5 5.5 1.8L48 43.5Z"/>
</svg>`);

const ICON = {
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  tour: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/></svg>',
};

const root = el('div', { class: 'd-root' });
document.body.append(root);

/* ───────────── the welcome ───────────── */

let welcome = null;
let statusLine = null;
let actions = null;

/** The first screen: the brand drawing itself in while the hall is prepared behind it. */
export function showWelcome() {
  const arches = svg(`<svg class="d-arches" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M60 600V330c0-90 70-160 160-160s160 70 160 160v270"/>
    <path d="M300 600V250c0-130 100-230 230-230h140c130 0 230 100 230 230v350"/>
    <path d="M820 600V330c0-90 70-160 160-160s160 70 160 160v270"/>
    <path d="M390 600V300c0-90 70-170 170-170h80c100 0 170 80 170 170v300"/>
    <path d="M0 600h1200"/>
  </svg>`);
  const lights = el('div', { class: 'd-lights', 'aria-hidden': 'true' });
  for (let i = 0; i < 26; i++) {
    const s = 3 + ((i * 7) % 5);
    lights.append(el('i', { style: `left:${(i * 37) % 100}%;width:${s}px;height:${s}px;--dx:${((i % 5) - 2) * 18}px;animation-duration:${7 + ((i * 3) % 7)}s;animation-delay:${(i * 0.43) % 6}s` }));
  }
  statusLine = el('div', { class: 'd-status' }, 'جارٍ تجهيز قاعة النخيل…');
  const feats = el('div', { class: 'd-feats' },
    ['الحجوزات', 'بطاقة الحجز', 'الموظفون', 'الضيافة والأكل', 'المخزن', 'الحسابات والرواتب'].map((t, i) => el('span', { style: `animation-delay:${0.85 + i * 0.07}s` }, t)));
  actions = el('div', { class: 'd-actions', hidden: true });
  welcome = el('div', { class: 'd-welcome', role: 'dialog', 'aria-label': 'صالتي — نسخة العرض' },
    arches, lights,
    el('div', { class: 'd-card' },
      el('div', { class: 'd-mark' }, MARK()),
      el('h1', { class: 'd-title' }, el('span', {}, 'صالتي')),
      el('p', { class: 'd-sub' }, 'منظومة إدارة صالات الأفراح: الحجوزات والموظفين والضيافة والمخزن والحسابات، في مكان واحد.'),
      el('div', { class: 'd-hall' }, el('span', { class: 'd-pin' }, 'ن'), el('span', {}, 'قاعة النخيل — مصراتة'), el('small', {}, 'صالة تجريبية')),
      feats,
      el('div', { class: 'd-progress' }, el('b')),
      statusLine,
      actions),
    el('div', { class: 'd-foot' }, `نسخة العرض ${__VERSION__} · كل البيانات تجريبية ومحفوظة على هذا الجهاز فقط`));
  root.append(welcome);
}

export function setStatus(text) {
  if (statusLine) statusLine.textContent = text;
}

/** The hall is ready: the two ways in. Resolves with the choice. */
export function askStart({ tourOn = true } = {}) {
  return new Promise((resolve) => {
    welcome.querySelector('.d-progress')?.remove();
    statusLine.textContent = '';
    const tour = el('input', { type: 'checkbox' });
    tour.checked = tourOn;
    const go = (mode) => (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      welcome.style.setProperty('--d-x', `${r.left + r.width / 2}px`);
      welcome.style.setProperty('--d-y', `${r.top + r.height / 2}px`);
      resolve({ mode, tour: tour.checked });
    };
    actions.replaceChildren(
      el('button', { class: 'd-btn d-main', type: 'button', onclick: go('owner') }, 'ابدأ كصاحب صالة', el('span', { class: 'd-arrow', 'aria-hidden': 'true' }, '←')),
      el('button', { class: 'd-btn d-alt', type: 'button', onclick: go('admin') }, 'لوحة المطوّر (إدارة التطبيق)'),
      el('label', { class: 'd-check' }, tour, 'مع جولة تعريفية'));
    actions.hidden = false;
    actions.querySelector('.d-btn.d-main').focus();
  });
}

/** The welcome closes into the button that was pressed. */
export function hideWelcome({ quick = false } = {}) {
  if (!welcome) return Promise.resolve();
  const w = welcome;
  welcome = null;
  w.classList.add(quick ? 'd-fade' : 'd-out');
  return new Promise((done) => setTimeout(() => { w.remove(); done(); }, quick ? 450 : 850));
}

/** A short splash when the page is opened again (after switching sides). */
export function showSplash(text) {
  showWelcome();
  setStatus(text);
  welcome.querySelector('.d-feats')?.remove();
}

/* ───────────── the tour ───────────── */

const STEPS = {
  owner: [
    { title: 'أهلاً في قاعة النخيل', text: 'هذه صالة تجريبية جاهزة: فيها حجوزات وزبائن وموظفون وأكل ومخزن وحسابات. جرّب ما تشاء، وزر «إعادة البيانات» في الأسفل يعيدها كما كانت.' },
    { route: 'today', title: 'اليوم', text: 'أول ما تراه: مناسبات اليوم والأيام القادمة، والطلبات التي تنتظر ردّك، وأرقام الشهر.' },
    { route: 'bookings', title: 'الحجوزات', text: 'كل الحجوزات: ما جاء من تطبيق الزبائن وما سجّلته بنفسك. افتح أي حجز لترى «بطاقة الحجز»: الزبون والدفعات والمتطلبات والأضرار، و«ورقة الحجز» للطباعة: تأكيد أو عقد كامل.' },
    { route: 'calendar', title: 'التقويم', text: 'الشهر كاملاً أمامك: الأيام المحجوزة والمتاحة لكل فترة، وإغلاق يوم للصيانة بضغطة.' },
    { route: 'schedule', title: 'المواعيد', text: 'جدول المواعيد لأي فترة تختارها، جاهز للطباعة للمشرفين.' },
    { route: 'staff', title: 'الموظفون والحضور', text: 'الموظفون وصلاحياتهم ودخولهم، وتوزيعهم على المناسبات، والحضور وأجرة كل يوم.' },
    { route: 'food', title: 'الضيافة والأكل', text: 'أكل كل مناسبة: ما يُحضره الزبون ومتى يصل ومتى يُقدَّم، وما تقدّمه الصالة على الفاتورة. ومعه قائمة أصناف الصالة وأسعارها.' },
    { route: 'store', title: 'المخزن', text: 'الأصناف وكمياتها في كل مخزن، والتحويل بين المخازن، وما يدخل وما يخرج للمناسبات.' },
    { route: 'accounts', title: 'الحسابات', text: 'دفتر اليومية والرصيد، والمصروفات، وإقفال آخر اليوم، والموردون وفواتيرهم وما بقي لهم، والرواتب والسُّلف، والتقارير.' },
    { route: 'prefs', title: 'المظهر', text: 'اختر شكل الصفحة الذي يريحك: عشرة مظاهر، أغلبها فاتح وداكن.' },
    { target: '.d-bar', title: 'شريط التجربة', text: 'من هنا تنتقل إلى لوحة المطوّر، ويصلك طلب حجز كأنه من زبون في التطبيق، وتعيد الجولة أو البيانات.' },
  ],
  admin: [
    { title: 'لوحة المطوّرين', text: 'هنا يدير فريق التطبيق كل شيء: الصالات واشتراكاتها والحجوزات والحسابات والإعدادات. والبيانات تجريبية.' },
    { route: 'overview', title: 'نظرة عامة', text: 'أرقام التطبيق كامل: الحجوزات الجديدة، الحسابات، نسبة التأكيد، وإيرادات الاشتراكات، برسوم بيانية.' },
    { route: 'bookings', title: 'الحجوزات', text: 'حجوزات كل الصالات في مكان واحد، والعربون الذي يجب إرجاعه للزبائن.' },
    { route: 'halls', title: 'الصالات', text: 'بيانات كل صالة وصورها وأسعارها وأصحابها، والمميزات التي تشغّلها أو توقفها لكل صالة.' },
    { route: 'subscriptions', title: 'الاشتراكات والإيرادات', text: 'اشتراك كل صالة وتاريخ انتهائه، تسجيل التجديد والدفعات، وإيرادات كل شهر.' },
    { route: 'users', title: 'الحسابات', text: 'كل حسابات التطبيق: الزبائن وأصحاب الصالات وموظفوهم والمشرفون.' },
    { route: 'messages', title: 'الرسائل', text: 'رسالة لكل المستخدمين أو لفئة منهم، تظهر في إشعارات التطبيق.' },
    { route: 'settings', title: 'إعدادات التطبيق', text: 'أرقام التواصل مع إدارة التطبيق، والمدن الظاهرة للزبائن.' },
    { route: 'prefs', title: 'المظهر', text: 'المظاهر نفسها التي في صفحة الصالة، ولكل حساب مظهره.' },
    { target: '.d-bar', title: 'شريط التجربة', text: 'من هنا تعود إلى صفحة صاحب الصالة، أو تعيد الجولة أو البيانات.' },
  ],
};

let tour = null;

const visible = (n) => {
  if (!n) return false;
  const r = n.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== 'hidden';
};

function targetOf(step) {
  if (step.target) return document.querySelector(step.target);
  if (!step.route) return null;
  const list = [...document.querySelectorAll(`.nav a[data-id="${step.route}"], a[href="#/${step.route}"]`)];
  return list.find(visible) ?? null;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens the step's section and waits until the page has drawn it. */
async function openStep(step) {
  if (!step.route) return;
  if (location.hash !== `#/${step.route}`) location.hash = `#/${step.route}`;
  for (let i = 0; i < 40; i++) {
    await wait(80);
    const a = document.querySelector(`.nav a[data-id="${step.route}"][aria-current="page"]`);
    if (a && !document.querySelector('.main .spinner')) break;
  }
}

function place() {
  if (!tour) return;
  const { spot, bubble, box } = tour;
  const n = tour.node;
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  const W = innerWidth;
  const H = innerHeight;
  if (!n || !visible(n)) {
    box.classList.add('d-centered');
    bubble.style.left = `${(W - bw) / 2}px`;
    bubble.style.top = `${Math.max(16, (H - bh) / 2)}px`;
    return;
  }
  box.classList.remove('d-centered');
  const r = n.getBoundingClientRect();
  const pad = 6;
  spot.style.left = `${r.left - pad}px`;
  spot.style.top = `${r.top - pad}px`;
  spot.style.width = `${r.width + pad * 2}px`;
  spot.style.height = `${r.height + pad * 2}px`;
  const gap = 18;
  const fits = (x, y) => x >= 12 && y >= 12 && x + bw <= W - 12 && y + bh <= H - 12;
  const middleY = Math.min(H - bh - 12, Math.max(12, r.top + r.height / 2 - bh / 2));
  const middleX = Math.min(W - bw - 12, Math.max(12, r.left + r.width / 2 - bw / 2));
  const options = [
    [r.left - gap - bw, middleY],
    [middleX, r.bottom + gap],
    [middleX, r.top - gap - bh],
    [r.right + gap, middleY],
  ];
  const [x, y] = options.find(([a, b]) => fits(a, b)) ?? [middleX, Math.min(H - bh - 12, r.bottom + gap)];
  bubble.style.left = `${x}px`;
  bubble.style.top = `${y}px`;
}

async function showStep(i) {
  const steps = tour.steps;
  const step = steps[i];
  tour.i = i;
  await openStep(step);
  if (!tour) return;
  const n = targetOf(step);
  n?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  tour.node = n;
  const last = i === steps.length - 1;
  tour.bubble.replaceChildren(
    el('div', { class: 'd-step' }, `${i + 1} من ${steps.length}`, el('span', { class: 'd-dots' }, steps.map((_, k) => el('i', { class: k === i ? 'd-on' : '' })))),
    el('h3', {}, step.title),
    el('p', {}, step.text),
    el('div', { class: 'd-row' },
      i > 0 ? el('button', { class: 'd-back', type: 'button', onclick: () => showStep(i - 1) }, 'السابق') : null,
      !last ? el('button', { class: 'd-skip', type: 'button', onclick: endTour }, 'إنهاء الجولة') : null,
      el('button', { class: 'd-next', type: 'button', onclick: () => (last ? endTour() : showStep(i + 1)) }, last ? 'لنبدأ' : 'التالي')));
  tour.bubble.style.animation = 'none';
  void tour.bubble.offsetWidth;
  tour.bubble.style.animation = '';
  place();
  tour.bubble.querySelector('.d-next').focus({ preventScroll: true });
}

export function startTour(mode) {
  endTour();
  const spot = el('div', { class: 'd-spot' });
  const bubble = el('div', { class: 'd-bubble', role: 'dialog', 'aria-live': 'polite' });
  const box = el('div', { class: 'd-tour d-centered' }, el('div', { class: 'd-shade', onclick: endTour }), spot, bubble);
  root.append(box);
  tour = { steps: STEPS[mode], spot, bubble, box, node: null, i: 0 };
  const follow = () => {
    if (!tour) return;
    place();
    tour.raf = requestAnimationFrame(follow);
  };
  tour.raf = requestAnimationFrame(follow);
  tour.keys = (e) => {
    if (e.key === 'Escape') endTour();
    else if (e.key === 'ArrowLeft' && tour.i < tour.steps.length - 1) showStep(tour.i + 1);
    else if (e.key === 'ArrowRight' && tour.i > 0) showStep(tour.i - 1);
  };
  addEventListener('keydown', tour.keys);
  showStep(0);
}

export function endTour() {
  if (!tour) return;
  cancelAnimationFrame(tour.raf);
  removeEventListener('keydown', tour.keys);
  tour.box.remove();
  tour = null;
}

/* ───────────── the demo bar ───────────── */

/** The bar of the demo: switch sides, a customer's request, the tour again, start again. */
export function mountBar({ mode, onSwitch, onRequest, onTour, onReset }) {
  const button = (cls, icon, text, onclick, title) => {
    const b = el('button', { class: cls, type: 'button', onclick, title: title ?? text });
    b.append(svg(ICON[icon]), text);
    return b;
  };
  const min = el('button', { class: 'd-min', type: 'button', title: 'تصغير', 'aria-label': 'تصغير شريط التجربة' }, '–');
  const bar = el('div', { class: 'd-bar', role: 'toolbar', 'aria-label': 'شريط نسخة العرض' },
    el('span', { class: 'd-tag' }, `نسخة العرض ${__VERSION__}`),
    button('d-opt', 'swap', mode === 'owner' ? 'لوحة المطوّر' : 'صفحة الصالة', onSwitch, mode === 'owner' ? 'افتح لوحة المطوّرين (إدارة التطبيق)' : 'العودة إلى صفحة صاحب الصالة'),
    mode === 'owner' ? button('d-opt d-hot', 'bell', 'طلب من زبون', onRequest, 'يصل طلب حجز جديد كأنه من زبون في التطبيق') : null,
    button('d-opt', 'tour', 'جولة', onTour, 'الجولة التعريفية من جديد'),
    button('d-opt', 'reset', 'إعادة البيانات', onReset, 'إعادة البيانات التجريبية كما كانت'),
    min);
  min.addEventListener('click', () => {
    bar.classList.toggle('d-closed');
    min.textContent = bar.classList.contains('d-closed') ? '+' : '–';
    min.setAttribute('aria-label', bar.classList.contains('d-closed') ? 'فتح شريط التجربة' : 'تصغير شريط التجربة');
  });
  root.append(bar);
  return bar;
}

/** The note that a customer's request has just come in from the app. */
export function ping(title, sub) {
  const n = el('div', { class: 'd-ping', role: 'status' }, el('span', { class: 'd-ic' }, svg(ICON.bell)), el('div', {}, el('b', {}, title), el('small', {}, sub)));
  n.querySelector('svg').setAttribute('width', '22');
  n.querySelector('svg').setAttribute('height', '22');
  root.append(n);
  setTimeout(() => { n.classList.add('d-gone'); setTimeout(() => n.remove(), 450); }, 4800);
}

/** A question before something that cannot be taken back. */
export function confirmBox(title, text, yes) {
  return new Promise((resolve) => {
    const d = el('dialog', { class: 'd-root', style: 'border:0;border-radius:22px;padding:0;max-width:420px;width:calc(100vw - 32px);box-shadow:0 24px 60px rgba(0,0,0,.3)' });
    const close = (v) => { d.close(); d.remove(); resolve(v); };
    d.append(el('div', { style: 'padding:22px;display:grid;gap:10px;color:#1D2A2F' },
      el('h3', { style: 'margin:0;font-size:19px' }, title),
      el('p', { style: 'margin:0;line-height:1.9;color:#47555A' }, text),
      el('div', { style: 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px' },
        el('button', { type: 'button', style: 'font:inherit;border:0;border-radius:999px;height:40px;padding:0 16px;background:#F2F5F4;cursor:pointer', onclick: () => close(false) }, 'تراجع'),
        el('button', { type: 'button', style: 'font:inherit;border:0;border-radius:999px;height:40px;padding:0 18px;background:#C4473E;color:#fff;font-weight:600;cursor:pointer', onclick: () => close(true) }, yes))));
    document.body.append(d);
    d.showModal();
  });
}
