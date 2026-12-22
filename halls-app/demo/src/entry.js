// صالتي — نسخة العرض: يشغّل الخادم داخل الصفحة، يزرع الصالة التجريبية أول مرة،
// ثم يفتح الصفحة الحقيقية (لوحة المطوّر أو صفحة صاحب الصالة) كما هي.

import { startEngine, SCHEMA } from './engine.js';
import { seed, simulateRequest } from './seed.js';
import * as ui from './demo-ui.js';

const ORIGIN = 'https://demo.salati.ly';
const STATE_KEY = `salati.demo.state.${SCHEMA}`;
const MODE_KEY = 'salati.demo.mode';
const TOURED_KEY = 'salati.demo.toured';
const AGAIN_KEY = 'salati.demo.again';

/* ───────────── keeping the database on this computer ───────────── */

const openStore = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('salati-demo', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
async function stored(key) {
  try {
    const db = await openStore();
    return await new Promise((resolve, reject) => {
      const q = db.transaction('files').objectStore('files').get(key);
      q.onsuccess = () => resolve(q.result ?? null);
      q.onerror = () => reject(q.error);
    });
  } catch {
    return null;
  }
}
async function store(key, value) {
  const db = await openStore();
  await new Promise((resolve, reject) => {
    const t = db.transaction('files', 'readwrite');
    if (value === null) t.objectStore('files').clear();
    else t.objectStore('files').put(value, key);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}
const readState = () => {
  try { return JSON.parse(localStorage.getItem(STATE_KEY)); } catch { return null; }
};
const writeState = (s) => {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch {}
};

/* ───────────── the server's addresses, answered here ───────────── */

/** The path of an address on the page, with a Windows drive letter of a file:// page taken off. */
function localPath(href) {
  let u;
  try { u = new URL(href, location.href); } catch { return null; }
  if (u.protocol !== 'file:' && u.origin !== location.origin && u.origin !== ORIGIN) return null;
  const path = u.protocol === 'file:' ? u.pathname.replace(/^\/[A-Za-z]:(?=\/)/, '') : u.pathname;
  return /^\/(api|files|invoice)\//.test(path) ? { path, search: u.search } : null;
}

function installServer(engine, onSignOut) {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const src = input instanceof Request ? input : null;
    const where = localPath(src ? src.url : String(input));
    if (!where) return real(input, init);
    const method = (init.method ?? src?.method ?? 'GET').toUpperCase();
    if (where.path === '/api/auth/logout') {
      setTimeout(onSignOut, 30);
      return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
    }
    const headers = new Headers(init.headers ?? src?.headers ?? undefined);
    let body = init.body;
    if (body === undefined && src && method !== 'GET' && method !== 'HEAD') body = await src.arrayBuffer();
    return engine.fetch(new Request(`${ORIGIN}${where.path}${where.search}`, { method, headers, body }));
  };

  // A page the server makes (the invoice) opens in a new window, written there from here.
  const realOpen = window.open.bind(window);
  const fill = async (w, href) => {
    try {
      const res = await window.fetch(href);
      const html = await res.text();
      w.document.open();
      w.document.write(html);
      w.document.close();
    } catch {
      try { w.document.body.textContent = 'تعذّر فتح الصفحة.'; } catch {}
    }
  };
  window.open = (url, target, features) => {
    if (url && !localPath(url)) return realOpen(url, target, features);
    const w = realOpen('', target ?? '_blank');
    if (!w) return null;
    if (url) {
      fill(w, url);
      return w;
    }
    const loc = { replace: (u) => fill(w, u), assign: (u) => fill(w, u) };
    Object.defineProperty(loc, 'href', { set: (u) => fill(w, u), get: () => 'about:blank' });
    return new Proxy(w, {
      get: (t, k) => (k === 'location' ? loc : k === 'opener' ? null : typeof t[k] === 'function' ? t[k].bind(t) : t[k]),
      set: (t, k, v) => {
        if (k !== 'opener') t[k] = v;
        return true;
      },
    });
  };

  // Pictures and links that point at the server's files.
  const fix = async (img) => {
    const src = img.getAttribute('src');
    if (!src || img.dataset.demo === src || !localPath(src)) return;
    img.dataset.demo = src;
    const res = await window.fetch(src);
    if (res.ok) img.src = URL.createObjectURL(await res.blob());
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') fix(m.target);
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === 'IMG') fix(n);
        n.querySelectorAll?.('img[src]').forEach(fix);
      }
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    // The demo's phone numbers are made up: no call or WhatsApp message leaves from here.
    if (/^(tel:|sms:|whatsapp:|https?:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\/)/i.test(a.getAttribute('href'))) {
      e.preventDefault();
      ui.ping('هذي نسخة عرض', 'الأرقام تجريبية، فالاتصال والواتساب ما يخدموش هنا.');
      return;
    }
    if (!localPath(a.getAttribute('href'))) return;
    e.preventDefault();
    window.open(a.getAttribute('href'), '_blank');
  }, true);
}

/* ───────────── start ───────────── */

const todayHere = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dayText = (iso) => {
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const [y, m, d] = iso.split('-').map(Number);
  return `${days[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${months[m - 1]}`;
};

async function main() {
  const again = sessionStorage.getItem(AGAIN_KEY);
  sessionStorage.removeItem(AGAIN_KEY);
  if (again) ui.showSplash(again === 'admin' ? 'جارٍ فتح لوحة المطوّر…' : 'جارٍ فتح صفحة قاعة النخيل…');
  else ui.showWelcome();
  const started = Date.now();

  const today = todayHere();
  let state = readState();
  let engine = await startEngine({ load: () => stored(SCHEMA), save: (bytes) => store(SCHEMA, bytes) });
  // The demo's days are counted from the day it was made: opened on another day, it is made again for today.
  if (!engine.fresh && state?.seededOn && state.seededOn !== today) {
    ui.setStatus('جارٍ تحديث قاعة النخيل لليوم…');
    engine.close();
    await store(null, null);
    localStorage.removeItem(STATE_KEY);
    state = null;
    engine = await startEngine({ load: async () => null, save: (bytes) => store(SCHEMA, bytes) });
  }
  const call = async (method, path, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await engine.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    const data = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : null;
    if (!res.ok) throw new Error(`${method} ${path}: ${data?.error?.message ?? res.status}`);
    return data;
  };
  const tools = () => ({ call, sql: engine.sql, rows: engine.rows, today: todayHere() });

  if (engine.fresh || !state) {
    ui.setStatus('جارٍ تجهيز الحجوزات والموظفين والحسابات…');
    state = await seed(tools());
    writeState(state);
    await engine.flush();
  }
  // Requests from the app wait an hour for the hall's answer: there are always two still waiting.
  try {
    const list = await call('GET', `/api/owner/halls/${state.hallId}/bookings`, undefined, state.tokens.owner);
    const waiting = list.filter((b) => b.status === 'review' && (b.respondBy ?? 0) > Date.now() + 10 * 60_000).length;
    for (let i = waiting; i < 2; i++) await simulateRequest(tools(), state);
    writeState(state);
  } catch (e) {
    console.error(e);
  }
  // The brand has a moment to draw itself, even on a fast computer.
  await wait(Math.max(0, (again ? 500 : 1900) - (Date.now() - started)));

  const switchTo = async (mode) => {
    localStorage.setItem(MODE_KEY, mode);
    sessionStorage.setItem(AGAIN_KEY, mode);
    await engine.flush();
    location.hash = mode === 'owner' ? '#/today' : '#/overview';
    location.reload();
  };
  installServer(engine, async () => {
    await engine.flush();
    location.hash = '';
    location.reload();
  });

  let mode = again;
  let tour = false;
  if (!mode) ({ mode, tour } = await ui.askStart({ tourOn: !localStorage.getItem(TOURED_KEY) }));
  localStorage.setItem(MODE_KEY, mode);
  localStorage.setItem('farahna.admin.token', state.tokens[mode]);
  localStorage.setItem('farahna.hall.active', state.hallId);
  if (!again || !location.hash) location.hash = mode === 'owner' ? '#/today' : '#/overview';

  await import('/app.js');
  for (let i = 0; i < 100 && !document.querySelector('.shell .main > :not(.empty):not(.alerts)'); i++) await wait(60);
  await ui.hideWelcome({ quick: !!again });

  ui.mountBar({
    mode,
    onSwitch: () => switchTo(mode === 'owner' ? 'admin' : 'owner'),
    onTour: () => ui.startTour(mode),
    onRequest: async () => {
      try {
        const r = await simulateRequest(tools(), state);
        writeState(state);
        ui.ping(`طلب حجز جديد من ${r.customerName}`, `${dayText(r.date)} · ${r.slotLabel} — بانتظار ردّك`);
        if (location.hash === '#/today') dispatchEvent(new HashChangeEvent('hashchange'));
        else location.hash = '#/today';
      } catch (e) {
        console.error(e);
        ui.ping('تعذّر إرسال طلب جديد', 'كل المواعيد القريبة محجوزة. جرّب «إعادة البيانات».');
      }
    },
    onReset: async () => {
      if (!(await ui.confirmBox('إعادة البيانات التجريبية؟', 'كل ما غيّرته في نسخة العرض يعود كما كان: الحجوزات والموظفون والحسابات وغيرها.', 'إعادة البيانات'))) return;
      await engine.flush();
      await store(null, null);
      localStorage.removeItem(STATE_KEY);
      location.hash = '';
      location.reload();
    },
  });
  if (tour) {
    localStorage.setItem(TOURED_KEY, '1');
    await wait(450);
    ui.startTour(mode);
  }
}

main().catch((e) => {
  console.error(e);
  ui.setStatus('حدث خطأ أثناء التجهيز. أعد فتح الصفحة.');
});
