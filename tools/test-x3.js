/* ============================================================
   test-x3.js — شاشات 3.x نفسها فوق الأساس الجديد (قرار 0025)
   ------------------------------------------------------------
   البرنامج الحقيقي تحت mono، وخادم الربط (fake-cloud.js يشغّل
   cloud/worker.js نفسه)، والشاشات في متصفح كما يستعملها البائع:
     A: كمبيوتر المحل — على store.json كما كان، ثم «هذا جهاز المحل»
     B: اللابتوب — فيه بياناته هو، ثم «اربطه جهازاً ثانياً»
   ما يُتأكد منه: الربط لا يغيّر شيئاً في البيانات ولا الشاشات، بيعة
   في كل جهاز في الوقت نفسه تنقص الكمية مرتين وتأخذ رقمين، ما يضيفه
   اللابتوب يصل المحل والعكس، والشاشة تعيد التحميل وحدها، والمرآة
   store.json تطابق القاعدة، وما يُعدَّل من خارج البرنامج يُؤخذ.

     node tools/test-x3.js          الجهازان
     node tools/test-x3.js suites   ثم test.js وtest-money.js كاملين بهذا الوضع
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright-core');
const { DatabaseSync } = require('node:sqlite');
const E = require('./engine');
const C = require('./fake-cloud');

const CHROME = process.env.CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const KEY = 'test-x3-key';
const SHOTS = process.env.QI_SHOTS || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else {
    fail++;
    const d = detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail));
    failures.push(name + d);
    console.log('  FAIL  ' + name + d);
  }
}

function shopStore(url) {
  return {
    meta: { setupDone: true, shopName: 'دار الحكمة', currency: 'د.ل', libraries: ['A', 'B'], shelves: 6, theme: 'green', homeFp: '' },
    branch: { id: 'misrata', name: 'دار الحكمة', city: 'مصراتة', no: 1 },
    sync: { url, key: KEY, auto: false, everyMin: 10 },
    books: [
      { id: 'b1', code: 'K0001', title: 'كتاب الرياضيات', lib: 'A', shelf: '1', barcode: '111', cost: 10, price: 15, qty: 20, min: 3 },
      { id: 'b2', code: 'K0002', title: 'الفيزياء الأساسية', author: 'عبد الله', lib: 'B', shelf: '2', barcode: '9789953305076', cost: 20, price: 30, qty: 5, min: 1 }
    ],
    stationery: [{ id: 's1', code: 'Q0001', name: 'قلم جاف', cat: 'أقلام', unit: 'قطعة', barcode: '222', cost: 0.5, price: 1, qty: 100, min: 10 }],
    customers: [{ id: 'c1', name: 'محمد علي', phone: '091', balance: 12.5 }],
    invoices: [], payments: [], counters: { invoice: 0, book: 2, stat: 1 }
  };
}

function laptopStore(url) {
  return {
    meta: { setupDone: true, shopName: 'لابتوب', currency: 'د.ل', libraries: ['A'], shelves: 4 },
    branch: { id: 'misrata', name: 'دار الحكمة', city: 'مصراتة', no: 1 },
    sync: { url, key: KEY, auto: false, everyMin: 10 },
    books: [{ id: 'x1', code: 'K0001', title: 'كتاب قديم على اللابتوب', price: 5, qty: 1 }],
    stationery: [], customers: [], invoices: [], payments: [], counters: { invoice: 0, book: 1, stat: 0 }
  };
}

function device(tmp, name) {
  const d = { name, dir: path.join(tmp, name), home: path.join(tmp, name + '-home'), proc: null, port: 0 };
  fs.mkdirSync(path.join(d.dir, 'data'), { recursive: true });
  fs.mkdirSync(d.home, { recursive: true });
  d.data = f => path.join(d.dir, 'data', f || '');
  d.start = async () => { d.proc = E.startEngine(d.dir, d.home); d.port = await E.waitPort(d.dir); return d; };
  d.stop = () => { if (d.proc) E.stopEngine(d.proc); d.proc = null; };
  d.url = () => 'http://127.0.0.1:' + d.port + '/';
  d.raw = (p, body, h) => E.call(d.port, p, body, h);
  d.store = () => JSON.parse(fs.readFileSync(d.data('store.json'), 'utf8'));
  d.write = o => fs.writeFileSync(d.data('store.json'), JSON.stringify(o));
  d.q = (sql, ...a) => {
    const db = new DatabaseSync(d.data('qirtasiya.db'), { readOnly: true });
    try { return db.prepare(sql).all(...a); } finally { db.close(); }
  };
  return d;
}

(async () => {
  process.env.QIRTASIYA_SYNC_MS = '3000';
  process.env.QIRTASIYA_X3_CHECK = '1';
  /* X3_ONLY=branches أو suites: ذلك القسم وحده (أثناء العمل عليه) */
  if (process.env.X3_ONLY === 'branches') { await branches(); return finish(); }
  if (process.env.X3_ONLY === 'suites') { await suites(); return finish(); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qx3-'));
  const cloud = await C.start({ secret: KEY });
  const A = device(tmp, 'A'), B = device(tmp, 'B');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const errs = [];
  const open = async (d) => {
    const pg = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    pg.on('pageerror', e => errs.push(d.name + ' PAGEERROR: ' + e.message));
    pg.on('console', m => { if (m.type() === 'error') errs.push(d.name + ' console: ' + m.text()); });
    await pg.goto(d.url(), { waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => window.App && App.S && App.S.books && window.Rep, null, { timeout: 30000 });
    await sleep(900);
    return pg;
  };
  const S = pg => pg.evaluate(() => JSON.parse(JSON.stringify(App.S)));
  const book = (s, id) => s.books.find(b => b.id === id) || {};
  /* حتى يتحقق الشرط على الشاشة (إعادة التحميل وحدها بعد النبض) */
  const until = async (pg, fn, arg, ms) => {
    try { await pg.waitForFunction(fn, arg, { timeout: ms || 25000, polling: 300 }); return true; }
    catch (e) { return false; }
  };
  /* بعد «اربط» تُعاد الصفحة وحدها: ننتظر حتى تحمل بياناتها كلها وتملك الحفظ (على ويندوز
     قد يطول هذا أكثر من مدة ثابتة)، لا أن يظهر App.S وحده */
  const ready = (pg, n) => until(pg, n => !!(window.App && App.S && App.S.books && App.S.books.length === n &&
    App.isReadOnly && !App.isReadOnly()), n, 30000);
  /* إن سقط فحص: ما على الشاشة، وسبب «للعرض فقط»، وأخطاء الصفحة، وآخر سجل البرنامج */
  const diag = async (pg, d) => {
    let st = {};
    try {
      st = await pg.evaluate(() => ({ books: App.S && App.S.books ? App.S.books.length : -1,
        readOnly: App.isReadOnly ? App.isReadOnly() : null, why: App.readOnlyReason ? App.readOnlyReason() : '' }));
    } catch (e) { st = { evalError: e.message }; }
    let log = '';
    try { log = fs.readFileSync(d.data('log.txt'), 'utf8').trim().split('\n').slice(-8).join(' | '); } catch (e) { }
    return Object.assign(st, { errs: errs.slice(-5), log });
  };
  const link = (pg, action) => pg.evaluate(a => App.api('/api/link', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: a }) }).then(r => r.json()), action);
  const shot = async (pg, name) => {
    if (!SHOTS) return;
    const el = await pg.$('#lnkBody');
    const card = el ? await el.evaluateHandle(e => e.closest('.card')) : null;
    await (card ? card.asElement() : pg).screenshot({ path: path.join(SHOTS, name + '.png') });
  };
  const sellCash = async (pg, code) => {
    await pg.evaluate(() => { location.hash = '#/pos'; App.route(); }); await sleep(500);
    await pg.fill('#scan', code); await sleep(300); await pg.keyboard.press('Enter'); await sleep(400);
    await pg.click('button:has-text("إتمام البيع")'); await sleep(500);
    await pg.click('button:has-text("نقداً")'); await sleep(1200);
  };

  try {
    console.log('يبني البرنامج...');
    E.buildEngine(A.dir, 'misrata');
    E.copyEngine(A.dir, B.dir);

    console.log('\n== كمبيوتر المحل قبل الربط: store.json كما كان ==');
    A.write(shopStore(cloud.url));
    await A.start();
    let pA = await open(A);
    let info = (await A.raw('/api/info')).body;
    ok(info.db === false && !info.x3 && !fs.existsSync(A.data('qirtasiya.db')), 'بلا قاعدة: البرنامج على store.json', info);
    await sellCash(pA, '111');
    ok(A.store().invoices.length === 1 && book(A.store(), 'b1').qty === 19, 'بيعة قبل الربط تُكتب في store.json كما كانت');
    await pA.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); });
    ok(await until(pA, () => /هذا جهاز المحل/.test((document.getElementById('lnkBody') || {}).textContent || '')), 'في الإعدادات: بطاقة «ربط الأجهزة»');
    await shot(pA, '1-shop-before');

    console.log('\n== «هذا جهاز المحل» ==');
    const before = A.store();
    await pA.click('#lnkBody button:has-text("هذا جهاز المحل")'); await sleep(500);
    const pre = await pA.evaluate(() => ({ url: (document.getElementById('f_url') || {}).value, key: (document.getElementById('f_key') || {}).value }));
    ok(pre.url === cloud.url && pre.key === KEY, 'العنوان وكلمة السر من «إعداد الربط» جاهزين', pre);
    await pA.fill('#f_name', 'كمبيوتر المحل');
    await Promise.all([pA.waitForNavigation({ timeout: 30000 }).catch(() => null), pA.click('.modal button:text-is("اربط")')]);
    await pA.waitForFunction(() => window.App && App.S && App.S.books, null, { timeout: 30000 });
    const readyA = await ready(pA, before.books.length); await sleep(900);
    info = (await A.raw('/api/info')).body;
    ok(info.db === true && info.x3 === true, 'صار على القاعدة بشاشات 3.x', info);
    const docs = A.q("SELECT COUNT(*) AS n FROM x3_docs WHERE key <> ''")[0].n;
    const recs = Object.values(before).filter(v => Array.isArray(v) && v.length && v.every(x => x && x.id)).reduce((n, v) => n + v.length, 0);
    ok(docs === recs && docs >= 5, 'كل كتاب وصنف وزبون وفاتورة سجل في القاعدة (' + docs + ')', docs + ' / ' + recs);
    let s = await S(pA);
    ok(JSON.stringify(s.books) === JSON.stringify(before.books) && JSON.stringify(s.invoices) === JSON.stringify(before.invoices) &&
      (s.customers[0] || {}).balance === 12.5, 'الشاشة ترى بياناتها نفسها حرفياً', readyA ? undefined : await diag(pA, A));
    ok(JSON.stringify(A.store()) === JSON.stringify(before), 'وstore.json على حاله');
    ok(fs.readdirSync(A.data('backups')).some(f => /^backup-.*\.json$/.test(f)) &&
      fs.readdirSync(A.data('backups')).some(f => /^qirtasiya-after-adopt-/.test(f)), 'ونسخة من الملف قبل، ومن القاعدة بعد');
    ok(await pA.evaluate(() => !document.querySelector('.modal')), 'بلا أي نافذة أو سؤال إضافي');
    let st = await link(pA, 'now');
    ok(st.ok && st.data.role === 'main' && st.data.lastOk && !st.data.error, 'هذا جهاز المحل، والمزامنة الأولى بلا خطأ', st.ok ? st.data : st);
    const br = cloud.env.DB.raw.prepare("SELECT * FROM v2_branch WHERE branch = 'misrata'").get();
    ok(br && br.chain && br.snap >= 0, 'نسخته الكاملة على الخادم', br && { chain: br.chain, snap: br.snap });
    const cat = cloud.env.DB.raw.prepare("SELECT * FROM v2_catalog WHERE branch = 'misrata'").get();
    ok(cat && cat.n === 3, 'وقائمة كتبه للفروع الأخرى من بيانات 3.x (3 أصناف)', cat && cat.n);
    ok(!cloud.env.SHOP.map.has('branch:misrata'), 'ولقطة التلفون لا يرفعها المحرك (شاشات 3.x ترفعها كما كانت)');
    await pA.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(900);
    await shot(pA, '2-shop-linked');

    console.log('\n== اللابتوب: «اربطه جهازاً ثانياً» ==');
    B.write(laptopStore(cloud.url));
    await B.start();
    let pB = await open(B);
    await pB.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(900);
    await pB.click('#lnkBody button:has-text("اربطه جهازاً ثانياً")'); await sleep(500);
    await pB.fill('#f_name', 'لابتوب حسن');
    await pB.click('.modal button:text-is("اربط")'); await sleep(1500);
    const ask = await pB.evaluate(() => ([...document.querySelectorAll('.modal')].pop() || {}).textContent || '');
    ok(/تُستبدل/.test(ask), 'بياناته القديمة: يسأل قبل الاستبدال', ask.slice(0, 120));
    await Promise.all([pB.waitForNavigation({ timeout: 60000 }).catch(() => null), pB.click('.modal button:text-is("استبدل واربط")')]);
    await pB.waitForFunction(() => window.App && App.S && App.S.books, null, { timeout: 30000 });
    const readyB = await ready(pB, before.books.length); await sleep(1200);
    s = await S(pB);
    ok(JSON.stringify(s.books) === JSON.stringify(before.books) && s.invoices.length === 1, 'صار نسخة من المحل: الكتب والفواتير نفسها',
      readyB ? undefined : await diag(pB, B));
    ok((await B.raw('/api/device')).body.second === true, 'ويعرف أنه جهاز ثانٍ');
    ok(await pB.evaluate(() => !document.querySelector('.modal') && App.outboundHeld()),
      'بلا سؤال «بيانات المحل على جهاز آخر»: الربط مع التلفون والإشعارات من المحل وحده');
    ok(fs.readdirSync(B.data('backups')).some(f => {
      if (!/^backup-.*\.json$/.test(f)) return false;
      try { return /كتاب قديم على اللابتوب/.test(fs.readFileSync(B.data('backups/' + f), 'utf8')); } catch (e) { return false; }
    }), 'وبياناته القديمة محفوظة في backups');
    await pB.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(900);
    await shot(pB, '3-laptop-linked');

    console.log('\n== بيعة في الجهازين في الوقت نفسه ==');
    await sellCash(pB, '111');
    s = await S(pB);
    ok(s.invoices.length === 2 && book(s, 'b1').qty === 18, 'اللابتوب: البيعة تظهر فوراً (الكمية 18)', book(s, 'b1').qty);
    st = await pB.evaluate(() => App.apiJson('/api/link'));
    ok(st.data.waiting === 1, 'وتنتظر جهاز المحل', st.data);
    const invA = (await S(pA)).invoices.length;
    await sellCash(pA, '111');
    s = await S(pA);
    /* المزامنة كل 3 ثوانٍ: بيعة اللابتوب قد تكون وصلت قبلها */
    ok(s.invoices.length >= invA + 1 && book(s, 'b1').qty <= 18, 'المحل: بيعته تُسجَّل', { n: s.invoices.length, qty: book(s, 'b1').qty });
    await link(pB, 'now'); await link(pA, 'now'); await link(pB, 'now');
    const both = s => s.invoices.length === 3 && s.books.find(b => b.id === 'b1').qty === 17;
    ok(await until(pA, () => App.S.invoices.length === 3 && App.S.books.find(b => b.id === 'b1').qty === 17),
      'شاشة المحل أعادت التحميل وحدها: 3 فواتير والكمية 17');
    ok(await until(pB, () => App.S.invoices.length === 3 && App.S.books.find(b => b.id === 'b1').qty === 17),
      'وشاشة اللابتوب كذلك');
    s = await S(pA);
    const nos = s.invoices.map(v => v.no).sort();
    ok(both(s) && JSON.stringify(nos) === '[1,2,3]' && s.counters.invoice === 3, 'أرقام الفواتير 1 و2 و3 بلا تكرار', nos);
    ok(JSON.stringify(await S(pB)) === JSON.stringify(s), 'الجهازان متطابقان حرفياً');

    console.log('\n== اللابتوب يضيف كتاباً، والمحل يغيّر سعراً ==');
    await pB.evaluate(() => {
      App.S.books.unshift({ id: App.uid(), code: App.nextCode('book'), title: 'كتاب من اللابتوب', barcode: '555', price: 20, cost: 12, qty: 3, lib: 'A', shelf: '2' });
      App.save();
    });
    await pA.evaluate(() => { App.findItem('book', 'b2').price = 32; App.save(); });
    await sleep(500);
    await link(pB, 'now'); await link(pA, 'now'); await link(pB, 'now');
    ok(await until(pA, () => App.S.books.some(b => b.title === 'كتاب من اللابتوب' && b.code === 'K0003')), 'كتاب اللابتوب وصل المحل برمزه K0003');
    ok(await until(pB, () => App.S.books.find(b => b.id === 'b2').price === 32), 'وسعر المحل الجديد وصل اللابتوب');
    ok(JSON.stringify(await S(pB)) === JSON.stringify(await S(pA)), 'والجهازان متطابقان');

    console.log('\n== ديون الموردين: فاتورة آجلة وتسديد في الجهازين في الوقت نفسه ==');
    /* الدين لا يُخزَّن رقماً: دين سابق + فواتير آجلة − تسديدات. فاتورة من
       اللابتوب وتسديد من المحل في الوقت نفسه لا يأكل أحدهما الآخر. */
    await pA.evaluate(() => {
      App.S.suppliers.push({ id: 'sp1', name: 'مورد تجربة', city: 'مصراتة', opening: 100, created: App.nowStamp() });
      App.save();
    });
    await sleep(500);
    await link(pA, 'now'); await link(pB, 'now');
    ok(await until(pB, () => window.People && People.supDebt(People.supplier('sp1')) === 100), 'المورد ودينه السابق (100) وصلوا اللابتوب');
    const q2 = book(await S(pB), 'b2').qty;
    await pB.evaluate(() => { location.hash = '#/purchases'; App.route(); }); await sleep(400);
    await pB.evaluate(() => {
      Inv.gset('mode', 'qty');
      Inv.pd('supplierId', 'sp1'); Inv.pd('note', 'فاتورة 77'); Inv.purPay('credit');
      Inv.purAdd('book', 'b2'); Inv.purSet(0, 'qty', 4); Inv.purSet(0, 'cost', 10);
      Inv.purSave();
      App.S.supPayments.unshift({ id: App.uid(), supplierId: 'sp1', amount: 10, date: App.today(), at: App.nowStamp(), note: 'من اللابتوب', fromDrawer: false });
      App.save();
    });
    await pA.evaluate(() => {
      App.S.supPayments.unshift({ id: App.uid(), supplierId: 'sp1', amount: 30, date: App.today(), at: App.nowStamp(), note: 'من المحل', fromDrawer: true });
      App.save();
    });
    await sleep(500);
    await link(pB, 'now'); await link(pA, 'now'); await link(pB, 'now');
    const debtOk = q => App.S.supPayments.length === 2 && People.supDebt(People.supplier('sp1')) === 100 &&
      App.S.books.find(b => b.id === 'b2').qty === q;
    ok(await until(pA, debtOk, q2 + 4), 'المحل: الفاتورة الآجلة (40) والتسديدان (10 و30) كلهم — الدين 100، والكمية زادت 4');
    ok(await until(pB, debtOk, q2 + 4), 'واللابتوب كذلك');
    s = await S(pA);
    const pur = s.purchases.find(p => p.supplierId === 'sp1');
    ok(pur && pur.pay === 'credit' && pur.total === 40 && !pur.past, 'الفاتورة محفوظة «آجل» بقيمتها', pur);
    ok(JSON.stringify(await S(pB)) === JSON.stringify(s), 'والجهازان متطابقان حرفياً');

    console.log('\n== اللاصقات: كتاب بلا باركود في جهاز، وطباعة لاصقته في الثاني ==');
    /* شكوى المستخدم: كتب بلا باركود لا تظهر أحياناً في «لم تُطبع»، ومطبوعة لا تخرج منها */
    const printLabel = async (pg, id, yes) => {
      await pg.evaluate(() => { location.hash = '#/labels'; App.route(); }); await sleep(400);
      await pg.evaluate(id => { window.print = () => { }; Labels.clearSel(); Labels.toggle(id, 1); Labels.preview(); }, id); await sleep(500);
      await pg.click('#modalHost button:has-text("طباعة الآن")'); await sleep(1300);
      await pg.click('#modalHost button:has-text("' + (yes ? 'أيوه، طلعت' : 'لا، خليها') + '")'); await sleep(500);
    };
    const inList = id => !!Labels.needsLabel(App.findItem('book', id));
    await pB.evaluate(() => {
      App.S.books.unshift({ id: 'lb1', code: App.nextCode('book'), title: 'كتاب بلا باركود من اللابتوب', barcode: '', price: 15, cost: 10, qty: 2, lib: 'A', shelf: '1', created: App.nowStamp() });
      App.save();
    });
    await pA.evaluate(() => {
      App.S.books.unshift({ id: 'lb2', code: App.nextCode('book'), title: 'كتاب بلا باركود من المحل', barcode: '', price: 18, cost: 11, qty: 1, lib: 'A', shelf: '2', created: App.nowStamp() });
      App.save();
    });
    await sleep(500);
    await link(pB, 'now'); await link(pA, 'now'); await link(pB, 'now');
    ok(await until(pA, () => App.findItem('book', 'lb1') && Labels.needsLabel(App.findItem('book', 'lb1'))), 'كتاب اللابتوب بلا باركود يظهر في «لم تُطبع» في المحل');
    ok(await until(pB, () => App.findItem('book', 'lb2') && Labels.needsLabel(App.findItem('book', 'lb2'))), 'وكتاب المحل يظهر في «لم تُطبع» في اللابتوب');
    await printLabel(pA, 'lb1', false);
    ok(await pA.evaluate(inList, 'lb1'), 'المحل: طباعة ثم «لا» — يبقى في القائمة');
    await printLabel(pA, 'lb1', true);
    await printLabel(pB, 'lb2', true);
    ok(!await pA.evaluate(inList, 'lb1') && !await pB.evaluate(inList, 'lb2'), 'و«أيوه، طلعت» تُخرجه من القائمة في الجهاز اللي طبع');
    await sleep(500);
    await link(pB, 'now'); await link(pA, 'now'); await link(pB, 'now');
    const out2 = () => !Labels.needsLabel(App.findItem('book', 'lb1')) && !Labels.needsLabel(App.findItem('book', 'lb2'));
    ok(await until(pA, out2) && await until(pB, out2), 'وبعد المزامنة: الاثنين خارج القائمة في الجهازين');
    await pA.reload({ waitUntil: 'domcontentloaded' });
    await pA.waitForFunction(() => window.App && App.S && App.S.books && window.Labels, null, { timeout: 30000 }); await sleep(900);
    ok(await pA.evaluate(out2), 'وبعد إعادة فتح شاشة المحل: ما رجعوش للقائمة');
    ok(JSON.stringify(await S(pB)) === JSON.stringify(await S(pA)), 'والجهازان متطابقان حرفياً');

    console.log('\n== حماية بيانات المحل من اللابتوب ==');
    await pB.evaluate(() => Rep.wipeAll()); await sleep(400);
    ok(await pB.evaluate(() => !document.querySelector('.modal')), '«مسح جميع البيانات» على اللابتوب: يُرفض قبل أن يبدأ');
    const nBooks = (await S(pB)).books.length;
    await pB.evaluate(() => { App.S.books = []; App.S.invoices = []; App.save(); }); await sleep(1500);
    ok(await until(pB, n => App.S.books.length === n && App.S.invoices.length === 3, nBooks), 'ولو أُفرغت البيانات في الشاشة: الحفظ يُرفض وترجع كما هي');
    await link(pB, 'now'); await link(pA, 'now');
    ok((await S(pA)).books.length === nBooks, 'والمحل لم يُمس');

    console.log('\n== store.json مرآة القاعدة ==');
    const load = JSON.parse(await pA.evaluate(() => App.api('/api/load').then(r => r.text())));
    ok(JSON.stringify(A.store()) === JSON.stringify(load), 'store.json في المحل = ما في القاعدة');
    ok(JSON.stringify(B.store()) === JSON.stringify(load), 'وفي اللابتوب كذلك');
    const logA = fs.readFileSync(A.data('log.txt'), 'utf8');
    ok(!/X3CHECK/.test(logA), 'وكل حفظ: ما في القاعدة بعده = ما أرسلته الشاشة');

    console.log('\n== الحفظ بالفرق من الشاشة (X4) ==');
    ok(await pA.evaluate(() => { const n = App.__snap; return n.text(n.of(App.S)) === JSON.stringify(App.S); }),
      'الملف من قطعه = JSON.stringify حرفياً');
    ok(await pA.evaluate(() => App.__snap.ready()), 'والشاشة تعرف ما رآه البرنامج (تحفظ بالفرق)');
    const sent = [], gotB = [];
    const onReq = q => { if (/\/api\/(save|x3\/patch)$/.test(q.url())) sent.push({ url: q.url().replace(/.*\/api\//, ''), len: (q.postData() || '').length }); };
    const onReqB = q => { if (/\/api\/(load|x3\/since)$/.test(q.url())) gotB.push(q.url().replace(/.*\/api\//, '')); };
    pA.on('request', onReq);
    pB.on('request', onReqB);
    await sellCash(pA, '111');
    await pA.evaluate(() => { const b = App.S.books.find(x => x.id === 'b2'); b.price = 31; b.updated = App.nowStamp(); App.save(); });
    await until(pA, () => !/جارٍ/.test(document.getElementById('saveState').textContent));
    await sleep(600);
    pA.off('request', onReq);
    const full = await pA.evaluate(() => JSON.stringify(App.S).length);
    ok(sent.length >= 2 && sent.every(x => x.url === 'x3/patch'), 'بيعة وتعديل سعر: كل حفظ بالفرق، لا الملف كله', sent);
    /* في الاختبار يُرسل الملف كله مع الفرق للمقارنة (X-X3-Patch: 2)، فالحجم بدونه */
    const plain = await pA.evaluate(() => { const n = App.__snap; return n.patch(n.of(App.S), n.of(App.S), false).length; });
    ok(plain < 400, 'وفرق بلا تغيير صغير (' + plain + ' حرفاً، والملف ' + full + ')', plain);
    const loadA = JSON.parse(await pA.evaluate(() => App.api('/api/load').then(r => r.text())));
    ok(JSON.stringify(loadA) === JSON.stringify(await S(pA)), 'وما في القاعدة = ما في الشاشة');
    await sleep(1500);
    ok(JSON.stringify(A.store()) === JSON.stringify(loadA), 'وstore.json يلحقه بعد لحظة');
    ok(await until(pB, () => (App.S.books.find(x => x.id === 'b2') || {}).price === 31), 'واللابتوب يرى السعر الجديد');
    await sleep(800);
    pB.off('request', onReqB);
    ok(gotB.length > 0 && gotB.every(u => u === 'x3/since'), 'وشاشته أخذت ما تغيّر وحده، لا الملف كله', gotB);
    await link(pB, 'now'); await link(pA, 'now'); await sleep(4000);
    ok(JSON.stringify(await S(pB)) === JSON.stringify(JSON.parse(await pB.evaluate(() => App.api('/api/load').then(r => r.text())))),
      'وما في شاشته بعدها = ما في قاعدته حرفياً');
    ok(await pB.evaluate(() => { const n = App.__snap; return App.__snap.ready() && n.text(n.of(App.S)).length > 0; }), 'وما زالت تحفظ بالفرق');
    ok(!/X3CHECK|لم يُفهم/.test(fs.readFileSync(A.data('log.txt'), 'utf8')), 'والبرنامج بنى من كل فرق ما في الشاشة نفسه');

    console.log('\n== المحل يُغلق ويُفتح، وملف عُدّل من خارج البرنامج ==');
    await pA.close({ runBeforeUnload: true }); await sleep(500);
    A.stop(); await sleep(500);
    const edited = A.store();
    edited.books.push({ id: 'out1', code: 'K0099', title: 'أُضيف من خارج البرنامج', price: 9, qty: 2 });
    A.write(edited);
    await A.start();
    pA = await open(A);
    s = await S(pA);
    /* 4 فواتير: الثالثة من قسم الحفظ بالفرق */
    ok(s.books.some(b => b.id === 'out1') && s.invoices.length === 4, 'بعد الفتح: البيانات كما هي، ومعها ما عُدّل في الملف', s.invoices.length);
    ok(fs.readdirSync(A.data('backups')).some(f => /^qirtasiya-before-outside-/.test(f)), 'وقبل أخذه نسخة من القاعدة');
    await link(pA, 'now'); await link(pB, 'now');
    ok(await until(pB, () => App.S.books.some(b => b.id === 'out1')), 'ووصل اللابتوب');

    console.log('\n== التلفون والموقع: لقطة 3.x من شاشات المحل ==');
    await pA.evaluate(() => Stock.sync(true)); await sleep(2500);
    const kv = JSON.parse(cloud.env.SHOP.map.get('branch:misrata') || 'null');
    s = await S(pA);
    const nItems = s.books.length + s.stationery.length;
    ok(kv && !kv.v4 && kv.items.length === nItems && kv.items.find(i => i.k === 'K0001').q === 16,
      'شاشات المحل ترفع لقطتها كما كانت (' + nItems + ' أصناف، الكمية 16)', kv && kv.items.length);

    ok(errs.length === 0, 'بلا أخطاء في الصفحات', errs.slice(0, 5));
    if (SHOTS) {
      await pA.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(900);
      await shot(pA, '4-shop-after');
    }
    await pA.close(); await pB.close();
  } catch (e) {
    ok(false, 'خطأ غير متوقع', e.stack);
  } finally {
    A.stop(); B.stop();
    await browser.close();
    await cloud.close();
  }

  await power();
  await branches();
  if (process.argv[2] === 'suites') await suites();
  finish();
})();

function finish() {
  console.log('\n' + '='.repeat(50) + '\n  نجح: ' + pass + '    فشل: ' + fail + '\n' + '='.repeat(50));
  if (failures.length) console.log(failures.map(f => '  - ' + f).join('\n'));
  process.exit(fail ? 1 : 0);
}

/* test.js وtest-money.js وtest-authors.js وtest-features.js كاملة على البرنامج نفسه بعد «هذا جهاز المحل» */
async function suites() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qx3s-'));
  const cloud = await C.start({ secret: KEY });
  const D = device(tmp, 'D');
  try {
    E.buildEngine(D.dir, 'misrata');
    for (const t of ['test.js', 'test-money.js', 'test-authors.js', 'test-features.js']) {
      console.log('\n== ' + t + ' بشاشات 3.x فوق القاعدة ==');
      /* ويندوز يحرّر ملفات البرنامج المقتول بعد لحظة */
      for (const f of fs.readdirSync(D.data())) fs.rmSync(D.data(f), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
      D.write(shopStore(cloud.url));
      await D.start();
      if (D.port !== 17845) throw new Error('المنفذ 17845 مشغول');
      const ow = (await D.raw('/api/claim', { force: true })).body.token;
      /* كل مجموعة بقاعدة جديدة على الخادم نفسه: جهاز محل بديل (force) */
      const r = await D.raw('/api/link', { action: 'main', url: cloud.url, key: KEY, name: 'محل', force: true }, { 'X-Owner': ow });
      ok(r.body && r.body.ok && r.body.data.x3, t + ': الربط', r.body);
      await D.raw('/api/release?t=' + ow, {});
      const run = spawnSync('node', [path.join(__dirname, t)], {
        env: Object.assign({}, process.env, { QI_DATA: D.data(), QI_X3: '1' }), encoding: 'utf8', timeout: 1800000
      });
      const out = (run.stdout || '') + (run.stderr || '');
      const outLines = out.split('\n');
      const fails = outLines.filter(l => /^\s*FAIL\s/.test(l));
      /* فشل على جهاز آخر (ويندوز في CI): تفاصيله وما كتبه البرنامج في سجله، هنا في المخرجات */
      if (fails.length) {
        outLines.forEach((l, i) => { if (/^\s*FAIL\s/.test(l)) console.log('    | ' + outLines.slice(Math.max(0, i - 3), i + 4).join('\n    | ')); });
        try {
          const key = fs.readFileSync(D.data('log.txt'), 'utf8').split('\n')
            .filter(l => /X3CHECK|لم تعد معروفة|من خارج|تالف|خطأ|فشل|تعذّر|ربط الأجهزة/.test(l));
          console.log('    سجل البرنامج:\n    > ' + key.slice(-40).join('\n    > '));
        } catch (e) { }
      }
      const passes = out.split('\n').filter(l => /^\s*PASS\s/.test(l)).length;
      console.log(fails.concat(out.split('\n').filter(l => /^\s*SKIP\s/.test(l))).join('\n'));
      if (!/نجح: \d+/.test(out)) console.log(out.split('\n').slice(-12).join('\n'));
      /* توقّف في الوسط (استثناء) ليس نجاحاً ولو بلا FAIL: السطر الأخير وكود الخروج */
      ok(fails.length === 0 && passes > 0 && run.status === 0 && /نجح: \d+ +فشل: 0/.test(out),
        t + ': ' + passes + ' نجح، ' + fails.length + ' فشل', fails.slice(0, 8).join(' | ') || 'خرج بالرمز ' + run.status);
      const log = fs.readFileSync(D.data('log.txt'), 'utf8');
      fs.writeFileSync(path.join(tmp, t + '.out'), out);
      fs.writeFileSync(path.join(tmp, t + '.log'), log);
      ok(!/X3CHECK/.test(log), t + ': كل حفظ طابق ما أرسلته الشاشة');
      D.stop(); await sleep(800);
    }
  } catch (e) {
    ok(false, 'خطأ غير متوقع في الاختبارات الكاملة', e.stack);
  } finally {
    D.stop();
    await cloud.close();
  }
}

/* انقطاع الكهرباء وسط حفظ الشاشة ثم التشغيل من جديد: على جهاز المحل، وعلى
   الجهاز الثاني، وعلى تطبيق طرابلس (قرار 0022) بالطريقة نفسها */
async function power() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qx3k-'));
  let offline = false;                      // بلا إنترنت: كل اتصال بالخادم ينقطع
  const cloud = await C.start({ secret: KEY, fail: () => offline ? -1 : 0 });
  const K = device(tmp, 'K'), L = device(tmp, 'L'), T = device(tmp, 'T');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const claim = async d => (await d.raw('/api/claim', { force: true })).body.token;
  const link = (d, ow, body) => d.raw('/api/link', body, { 'X-Owner': ow });
  /* /api/load كما تطلبه الشاشة، ومعه رقم ما رأته (X-X3-Rev) */
  const load = async d => {
    const r = await fetch(d.url() + 'api/load', { headers: { 'X-Qirtasiya': '1', Origin: 'http://127.0.0.1:' + d.port } });
    return { s: JSON.parse(await r.text()), rev: r.headers.get('X-X3-Rev') || '' };
  };
  /* بيعة كما تحفظها شاشة البيع (فاتورة، الكمية تنقص، العدّاد يزيد)، ومعها كتاب جديد */
  const sale = (s, tag) => {
    const n = JSON.parse(JSON.stringify(s));
    const b = n.books.find(x => x.id === 'b1');
    n.counters.invoice++;
    n.invoices.unshift({ id: 'inv-' + tag, no: n.counters.invoice, kind: 'sale', date: '2026-10-29', at: '2026-10-29 10:00:00',
      items: [{ type: 'book', id: 'b1', name: b.title, qty: 1, price: b.price, cost: b.cost }],
      subtotal: b.price, discount: 0, total: b.price, profit: b.price - b.cost, method: 'cash', mode: 'retail', customerId: '', paid: b.price, due: 0 });
    b.qty -= 1;
    n.counters.book++;
    n.books.push({ id: 'nb-' + tag, code: 'K' + String(n.counters.book).padStart(4, '0'), title: 'كتاب ' + tag, price: 7, qty: 1 });
    return n;
  };
  /* الحفظ بالفرق كما تبنيه الشاشة (core.js: snapPatch): ما تغيّر من a إلى n */
  const patchOf = (a, n) => {
    const recs = v => Array.isArray(v) && v.length > 0 && v.every(x => x && typeof x === 'object' && typeof x.id === 'string' && x.id) &&
      new Set(v.map(x => x.id)).size === v.length;
    const secs = [];
    for (const k of Object.keys(n)) {
      const av = a[k], nv = n[k];
      if (JSON.stringify(av) === JSON.stringify(nv)) continue;
      if (!recs(av) || !recs(nv)) { secs.push(JSON.stringify(k) + ':{"t":' + JSON.stringify(nv) + '}'); continue; }
      const am = new Map(av.map((x, i) => [x.id, i]));
      const put = nv.filter(x => !am.has(x.id) || JSON.stringify(av[am.get(x.id)]) !== JSON.stringify(x)).map(x => JSON.stringify(x));
      const order = [];
      let rs = -1, rl = 0;
      for (const x of nv) {
        const bi = am.get(x.id);
        if (bi !== undefined && rl && bi === rs + rl) { rl++; continue; }
        if (rl) { order.push([rs, rl]); rl = 0; }
        if (bi === undefined) order.push(x.id); else { rs = bi; rl = 1; }
      }
      if (rl) order.push([rs, rl]);
      secs.push(JSON.stringify(k) + ':{' + (put.length ? '"put":[' + put.join(',') + '],' : '') + '"order":' + JSON.stringify(order) + '}');
    }
    return '{"x3patch":1,"keys":' + JSON.stringify(Object.keys(n)) + ',"secs":{' + secs.join(',') + '}}';
  };
  const sendPatch = async (d, text, h) => {
    const r = await fetch(d.url() + 'api/x3/patch', { method: 'POST', body: text,
      headers: Object.assign({ 'X-Qirtasiya': '1', 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:' + d.port }, h) });
    let j = null;
    try { j = await r.json(); } catch (e) { }
    return { status: r.status, body: j };
  };
  /* حفظ من الشاشة، والكهرباء تنقطع بعد ms (قتل فوري للبرنامج)، ثم يُفتح من جديد. byPatch: بالفرق */
  let byPatch = false;
  const cut = async (d, ow, tag, ms) => {
    const a = await load(d);
    const next = sale(a.s, tag);
    const p = (byPatch ? sendPatch(d, patchOf(a.s, next), { 'X-Owner': ow, 'X-X3-Rev': a.rev })
      : d.raw('/api/save', next, { 'X-Owner': ow, 'X-X3-Rev': a.rev })).catch(() => null);
    await sleep(ms);
    d.stop();
    const res = await p;
    await sleep(300);
    await d.start();
    const nOw = await claim(d);
    const b = await load(d);
    return { ow: nOw, before: a.s, next, after: b.s, said: !!(res && res.body && res.body.ok), mirror: same(d.store(), b.s) };
  };
  /* جهاز محل: كل انقطاع يترك ما قبل الحفظ كله أو ما بعده كله، وما قيل عنه «محفوظ» يبقى */
  const cuts = async (d, ow, name, list) => {
    const st = { before: 0, after: 0, half: [], lost: [], mirror: [] };
    for (const ms of list) {
      const r = await cut(d, ow, name + ms, ms);
      ow = r.ow;
      if (same(r.after, r.next)) st.after++;
      else if (same(r.after, r.before)) { st.before++; if (r.said) st.lost.push(ms); }
      else st.half.push(ms);
      if (!r.mirror) st.mirror.push(ms);
    }
    ok(st.half.length === 0, name + ': كل انقطاع يترك البيانات قبل الحفظ كلها أو بعده كلها (' + st.before + ' قبل، ' + st.after + ' بعد)', st);
    ok(st.lost.length === 0 && st.after > 0, name + ': ما قيل عنه «محفوظ» قبل الانقطاع باقٍ بعده', st);
    ok(st.mirror.length === 0, name + ': وstore.json بعد كل تشغيل = ما في القاعدة', st.mirror);
    const log = fs.readFileSync(d.data('log.txt'), 'utf8');
    ok(!/تغيّر من خارج البرنامج/.test(log), name + ': وملف البرنامج نفسه لا يُظن «تعديلاً من خارج» فيرجع لنسخة قديمة');
    ok(d.q('PRAGMA integrity_check')[0].integrity_check === 'ok', name + ': والقاعدة سليمة');
    return ow;
  };
  const delays = [0, 5, 15, 40, 100, 250, 2000];

  try {
    E.buildEngine(K.dir, 'misrata');
    E.copyEngine(K.dir, L.dir);

    console.log('\n== انقطاع الكهرباء وسط الحفظ: جهاز المحل ==');
    K.write(shopStore(cloud.url));
    await K.start();
    let owK = await claim(K);
    let r = await link(K, owK, { action: 'main', url: cloud.url, key: KEY, name: 'محل' });
    ok(r.body && r.body.ok && r.body.data.x3, 'جهاز المحل على القاعدة بشاشات 3.x', r.body);
    owK = await cuts(K, owK, 'المحل', delays);

    console.log('\n== انقطاع الكهرباء وسط الحفظ بالفرق (X4): جهاز المحل ==');
    /* الفرق يُقبل فعلاً (لا يرجع للحفظ الكامل)، وstore.json يُكتب بعد الرد بلحظة */
    let a0 = await load(K);
    const pn = sale(a0.s, 'p-first');
    r = await sendPatch(K, patchOf(a0.s, pn), { 'X-Owner': owK, 'X-X3-Rev': a0.rev });
    ok(r.body && r.body.ok && !r.body.full && !r.body.reload, 'حفظ بالفرق: يُقبل كما هو', r.body);
    ok(same((await load(K)).s, pn), 'وما في القاعدة بعده = ما في الشاشة');
    await sleep(1200);
    ok(same(K.store(), pn), 'وstore.json يلحقه بعد لحظة');
    r = await sendPatch(K, patchOf(a0.s, sale(a0.s, 'p-old')), { 'X-Owner': owK, 'X-X3-Rev': 'nope' });
    ok(r.body && r.body.ok === false && r.body.full, 'فرق على نسخة لا يعرفها البرنامج: يطلب الملف كله', r.body);
    r = await sendPatch(K, '{"x3patch":1,"keys":["books"],"secs":{"books":{"order":[[0,999]]}}}', { 'X-Owner': owK, 'X-X3-Rev': (await load(K)).rev });
    ok(r.body && r.body.ok === false && r.body.full && same((await load(K)).s, pn), 'وفرق لا يستقيم: يطلب الملف كله، ولا يُكتب شيء', r.body);
    r = await sendPatch(K, patchOf(a0.s, pn), { 'X-X3-Rev': a0.rev });
    ok(r.status === 409 && r.body && r.body.notOwner, 'وبلا ملكية النافذة يُرفض كالحفظ الكامل', r);
    /* الحفظ نفسه وصل مرتين على النسخة نفسها (النافذة أُغلقت والحفظ في الطريق فأرسلته ثانيةً، أو ردّ لم يصل
       فأُعيد): كان يُطبَّق مرتين — الكمية تنقص مرتين والفاتورة تأخذ رقماً آخر */
    const tw = await load(K);
    const twN = sale(tw.s, 'p-twice');
    const twBody = patchOf(tw.s, twN);
    const tw1 = await sendPatch(K, twBody, { 'X-Owner': owK, 'X-X3-Rev': tw.rev });
    const tw2 = await sendPatch(K, twBody, { 'X-Owner': owK, 'X-X3-Rev': tw.rev });
    ok(tw1.body && tw1.body.ok && tw2.body && tw2.body.ok && tw2.body.rev === tw1.body.rev && same((await load(K)).s, twN),
      'الحفظ نفسه وصل مرتين: طُبّق مرة واحدة، والرد هو نفسه', [tw1.body, tw2.body]);
    const twFull = sale(twN, 'p-twice-full');
    const tf1 = await K.raw('/api/save', twFull, { 'X-Owner': owK, 'X-X3-Rev': tw1.body.rev });
    const tf2 = await K.raw('/api/save', twFull, { 'X-Owner': owK, 'X-X3-Rev': tw1.body.rev });
    ok(tf1.body && tf1.body.ok && tf2.body && tf2.body.ok && tf2.body.rev === tf1.body.rev && same((await load(K)).s, twFull),
      'والحفظ الكامل نفسه مرتين كذلك', [tf1.body, tf2.body]);
    byPatch = true;
    owK = await cuts(K, owK, 'المحل بالفرق', delays);
    byPatch = false;
    const sK = (await load(K)).s;
    const nos = sK.invoices.map(v => v.no);
    ok(new Set(nos).size === nos.length && sK.counters.invoice === Math.max(...nos), 'وأرقام الفواتير بلا تكرار والعدّاد عند آخرها', nos);
    r = await link(K, owK, { action: 'now' });
    ok(r.body && r.body.ok && r.body.data.lastOk && !r.body.data.error, 'والمزامنة بعدها بلا خطأ', r.body && r.body.data);

    console.log('\n== استعادة نسخة كتبها البرنامج نفسه ==');
    /* كانت بصمات آخر 4 ملفات كتبها البرنامج تُعدّ «منه»: نسخة أقدم أُعيدت كانت تُتجاهل */
    const s1 = (await load(K)).s;
    const copy1 = fs.readFileSync(K.data('store.json'));
    let a = await load(K);
    await K.raw('/api/save', sale(a.s, 'r1'), { 'X-Owner': owK, 'X-X3-Rev': a.rev });
    r = await K.raw('/api/restore', { name: 'store.previous.json' }, { 'X-Owner': owK });
    ok(r.body && r.body.ok && same((await load(K)).s, s1), '«استعادة» store.previous.json (ما قبل آخر حفظ) ترجع البيانات إليه فعلاً', r.body);
    a = await load(K);
    await K.raw('/api/save', sale(a.s, 'r2'), { 'X-Owner': owK, 'X-X3-Rev': a.rev });
    K.stop(); await sleep(300);
    fs.writeFileSync(K.data('store.json'), copy1);
    await K.start();
    owK = await claim(K);
    ok(same((await load(K)).s, s1), 'ونسخة قديمة وُضعت مكان store.json والبرنامج مغلق تُؤخذ عند فتحه');
    ok(fs.readdirSync(K.data('backups')).filter(f => /^qirtasiya-before-outside-/.test(f)).length >= 2, 'وقبل كل واحدة نسخة من القاعدة');

    console.log('\n== انقطاع الكهرباء وسط الحفظ: الجهاز الثاني ==');
    L.write(laptopStore(cloud.url));
    await L.start();
    let owL = await claim(L);
    r = await link(L, owL, { action: 'second', url: cloud.url, key: KEY, branch: 'misrata', name: 'لابتوب', replace: true });
    ok(r.body && r.body.ok && r.body.data.role === 'second', 'اللابتوب جهاز ثانٍ', r.body);
    const saidL = [], halfL = [];
    for (const ms of [0, 10, 40, 150, 2000]) {
      const c = await cut(L, owL, 'l' + ms, ms);
      owL = c.ow;
      if (c.said && !same(c.after, c.next)) saidL.push(ms);
      if (!same(c.after, c.next) && !same(c.after, c.before)) halfL.push(ms);
    }
    ok(halfL.length === 0, 'كل انقطاع يترك ما في اللابتوب قبل الحفظ كله أو بعده كله', halfL);
    ok(saidL.length === 0, 'وما قيل عنه «محفوظ» باقٍ ينتظر جهاز المحل', saidL);
    for (let i = 0; i < 3; i++) { await link(L, owL, { action: 'now' }); await link(K, owK, { action: 'now' }); }
    await link(L, owL, { action: 'now' });
    const k2 = (await load(K)).s, l2 = (await load(L)).s;
    const twice = ['l0', 'l10', 'l40', 'l150', 'l2000'].filter(t => k2.invoices.filter(v => v.id === 'inv-' + t).length > 1);
    ok(twice.length === 0 && k2.invoices.some(v => v.id === 'inv-l2000'), 'عند المحل: كل بيعة من اللابتوب مرة واحدة لا مرتين', twice);
    ok(same(k2, l2), 'والجهازان بعدها متطابقان حرفياً');
    ok(L.q('PRAGMA integrity_check')[0].integrity_check === 'ok', 'وقاعدة اللابتوب سليمة');

    console.log('\n== اللابتوب بلا إنترنت: يسجّل كتباً، ثم يرجع النت ==');
    /* كما سيعمل صاحب المشروع: يسجّل الكتب على جهازه، وكمبيوتر المحل موصول دائماً */
    offline = true;
    const N = 25;
    for (let i = 1; i <= N; i++) {
      const a = await load(L);
      const n = JSON.parse(JSON.stringify(a.s));
      n.counters.book++;
      n.books.unshift({ id: 'off-' + i, code: 'K' + String(n.counters.book).padStart(4, '0'), title: 'كتاب بلا نت ' + i,
        author: 'مؤلف ' + i, barcode: '97800000' + String(i).padStart(5, '0'), cost: 5 + i, price: 10 + i, qty: i, lib: 'A', shelf: '3' });
      r = await L.raw('/api/save', n, { 'X-Owner': owL, 'X-X3-Rev': a.rev });
      if (!(r.body && r.body.ok)) { ok(false, 'حفظ بلا إنترنت', r.body); break; }
    }
    let sL = (await load(L)).s;
    ok(sL.books.filter(b => /^off-/.test(b.id)).length === N, 'اللابتوب يرى الـ' + N + ' كتاباً فوراً وهو بلا إنترنت');
    r = await link(L, owL, { action: 'now' });
    ok(r.body && r.body.ok && r.body.data.waiting === N && r.body.data.error, 'وتنتظر جهاز المحل (' + N + ')، والربط يقول إن النت مقطوع', r.body && r.body.data);
    ok(!(await load(K)).s.books.some(b => /^off-/.test(b.id)), 'والمحل لم يصله شيء بعد');
    /* قتل اللابتوب وهو بلا نت: ما ينتظر لا يضيع */
    L.stop(); await sleep(300); await L.start(); owL = await claim(L);
    ok((await load(L)).s.books.filter(b => /^off-/.test(b.id)).length === N, 'وبعد إطفاء اللابتوب وتشغيله: ما زالت عنده');
    offline = false;
    for (let i = 0; i < 3; i++) { await link(L, owL, { action: 'now' }); await link(K, owK, { action: 'now' }); }
    await link(L, owL, { action: 'now' });
    const k3 = (await load(K)).s;
    sL = (await load(L)).s;
    const off = k3.books.filter(b => /^off-/.test(b.id));
    const codes = k3.books.map(b => b.code).filter(Boolean);
    ok(off.length === N && off.every(b => b.price === 10 + +b.id.slice(4) && b.qty === +b.id.slice(4)),
      'رجع النت: الـ' + N + ' كتاباً وصلت المحل، كل واحد مرة واحدة بسعره وكميته', off.length);
    ok(new Set(codes).size === codes.length, 'ورموز الكتب في المحل بلا تكرار', codes.length);
    ok(same(k3, sL), 'والجهازان متطابقان حرفياً');
    r = await link(L, owL, { action: 'status' });
    ok(r.body && r.body.ok && r.body.data.waiting === 0 && !r.body.data.error, 'ولا شيء ينتظر على اللابتوب (يمكن إلغاء تثبيته بأمان)', r.body && r.body.data);

    console.log('\n== طرابلس: التطبيق الثاني بالطريقة نفسها ==');
    E.buildEngine(T.dir, 'tripoli');
    const ts = shopStore(cloud.url);
    ts.meta.shopName = 'مكتبة طرابلس';
    ts.branch = { id: 'tripoli', name: 'مكتبة طرابلس', city: 'طرابلس', no: 2 };
    T.write(ts);
    await T.start();
    let owT = await claim(T);
    r = await link(T, owT, { action: 'main', url: cloud.url, key: KEY, name: 'محل طرابلس' });
    ok(r.body && r.body.ok && r.body.data.x3 && r.body.data.branch === 'tripoli', 'طرابلس على القاعدة بشاشات 3.x، فرعها tripoli', r.body);
    owT = await cuts(T, owT, 'طرابلس', [0, 15, 100, 2000]);
    r = await link(T, owT, { action: 'now' });
    ok(r.body && r.body.ok && r.body.data.lastOk && !r.body.data.error, 'والمزامنة بلا خطأ', r.body && r.body.data);
    const brs = cloud.env.DB.raw.prepare('SELECT branch, chain FROM v2_branch ORDER BY branch').all();
    ok(brs.length === 2 && brs.every(b => b.chain), 'على الخادم فرعان منفصلان: مصراتة وطرابلس', brs);
    const sT = (await load(T)).s;
    ok(!sT.books.some(b => /^nb-(المحل|l)/.test(b.id)) && !(await load(K)).s.books.some(b => /^nb-طرابلس/.test(b.id)),
      'وبيانات كل فرع لا تختلط بالآخر');
  } catch (e) {
    ok(false, 'خطأ غير متوقع في اختبار الانقطاع', e.stack);
  } finally {
    K.stop(); L.stop(); T.stop();
    await cloud.close();
  }
}

/* الفروع (قرار 0026): طرابلس بشاشات 3.x مثل مصراتة، وكل فرع يرى كتب الآخر ويبحث فيها
   من «المخزون والفروع»، وكتب طرابلس (آلاف) خارج ملف بيانات مصراتة ولا تُنزَّل كاملة كل مرة */
async function branches() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qx3b-'));
  const cloud = await C.start({ secret: KEY });
  const K = device(tmp, 'K'), T = device(tmp, 'T'), N = device(tmp, 'N'), L = device(tmp, 'L');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const errs = [];
  const open = async (d) => {
    const pg = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    pg.on('pageerror', e => errs.push(d.name + ' PAGEERROR: ' + e.message));
    await pg.goto(d.url(), { waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => window.App && App.S && App.S.books && window.Stock, null, { timeout: 30000 });
    await sleep(900);
    return pg;
  };
  const until = async (pg, fn, arg, ms) => {
    try { await pg.waitForFunction(fn, arg, { timeout: ms || 25000, polling: 300 }); return true; }
    catch (e) { return false; }
  };
  const claim = async d => (await d.raw('/api/claim', { force: true })).body.token;
  const link = (d, ow, body) => d.raw('/api/link', body, { 'X-Owner': ow });
  const remotes = async d => (await d.raw('/api/x3/remotes')).body;
  const BIG = 6000;
  const tripoliStore = url => {
    const books = [];
    for (let i = 1; i <= BIG; i++) {
      books.push({ id: 't' + i, code: 'K' + String(i).padStart(5, '0'), title: 'كتاب طرابلس رقم ' + i, author: 'مؤلف ' + (i % 97),
        lib: ['A', 'B', 'C'][i % 3], shelf: String(1 + i % 6), barcode: String(9780000000000 + i), cost: 5, price: 10 + i % 40, qty: 1 + i % 5 });
    }
    books.push({ id: 'tp', code: 'K09999', title: 'الفيزياء الأساسية - طبعة طرابلس', author: 'عبد الله', lib: 'C', shelf: '4', barcode: '1234567', cost: 20, price: 33.5, qty: 7 });
    return {
      meta: { setupDone: true, shopName: 'مكتبة طرابلس', currency: 'د.ل', libraries: ['A', 'B', 'C'], shelves: 6, theme: 'violet' },
      branch: { id: 'tripoli', name: 'مكتبة طرابلس', city: 'طرابلس', no: 2 },
      sync: { url, key: KEY, auto: false, everyMin: 10 },
      books, stationery: [{ id: 'ts1', code: 'Q0001', name: 'دفتر طرابلس', cat: 'دفاتر', loc: 'درج 3', price: 2, qty: 50 }],
      /* «إضافة مخزن» في طرابلس: 3 نسخ من الكتاب الأول هناك */
      warehouses: [{ id: 'tw1', name: 'مخزن طرابلس', place: 'طريق الشط', stock: [{ type: 'book', itemId: 't1', qty: 3 }] }],
      customers: [], invoices: [], payments: [], counters: { invoice: 0, book: BIG + 1, stat: 1 }
    };
  };

  try {
    E.buildEngine(K.dir, 'misrata');
    E.copyEngine(K.dir, L.dir);
    E.buildEngine(T.dir, 'tripoli');
    E.copyEngine(T.dir, N.dir);

    console.log('\n== تطبيق طرابلس على جهاز جديد: 3.x مثل مصراتة ==');
    await N.start();
    let pN = await open(N);
    const first = await pN.evaluate(() => ({
      title: document.title, violet: document.body.classList.contains('th-violet'),
      welcome: /أهلاً بك/.test((document.querySelector('#modalHost') || {}).textContent || ''),
      v4: !!document.querySelector('#suShop')
    }));
    ok(/منظومة طرابلس$/.test(first.title) && first.violet && first.welcome && !first.v4, 'يفتح ترحيب 3.x باسم «منظومة طرابلس» ولونها البنفسجي، لا إعداد 4.0', first);
    await pN.click('#modalHost button:has-text("ابدأ من جديد")'); await sleep(500);
    await pN.fill('#f_shopName', 'مكتبة طرابلس');
    await pN.click('.modal button:has-text("ابدأ العمل")'); await sleep(1200);
    const after = await pN.evaluate(() => ({ done: App.S.meta.setupDone, branch: App.S.branch.id, city: App.S.branch.city, theme: App.S.meta.theme }));
    ok(after.done && after.branch === 'tripoli' && after.city === 'طرابلس' && after.theme === 'violet', 'وبعد «إعداد سريع»: فرع tripoli، طرابلس، بنفسجي', after);
    ok(JSON.parse(fs.readFileSync(N.data('store.json'), 'utf8')).branch.id === 'tripoli', 'وكُتب في store.json كما في 3.x');
    /* «هذا جهاز المحل» من الشاشة (على خادم آخر: tripoli لـ T هنا تحت): «إعداد الربط» في 3.x
       يأخذ العنوان وكلمة السر نفسيهما، فلا تبقى «الربط غير مفعّل» ولا تقف طلبات التحويل */
    const cloudN = await C.start({ secret: KEY });
    /* طرابلس: «ربط الأجهزة» في تبويب «الأجهزة والفروع» بالإعدادات */
    await pN.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(1200);
    await pN.click('#lnkBody button:has-text("هذا جهاز المحل")'); await sleep(600);
    await pN.fill('#f_url', cloudN.url); await pN.fill('#f_key', KEY); await pN.fill('#f_name', 'كمبيوتر طرابلس');
    await Promise.all([pN.waitForNavigation({ timeout: 30000 }).catch(() => null), pN.click('.modal button:text-is("اربط")')]);
    await pN.waitForFunction(() => window.App && App.S && App.S.books, null, { timeout: 30000 }); await sleep(1200);
    await pN.evaluate(() => { location.hash = '#/stock'; App.route(); }); await sleep(1200);
    const linked = await pN.evaluate(() => ({ url: App.S.sync.url, key: App.S.sync.key, x3: App.isX3(),
      nag: /اربط فرعك|الربط غير مفعّل/.test(document.getElementById('view').textContent) }));
    ok(linked.x3 && linked.url === cloudN.url && linked.key === KEY && !linked.nag,
      'ربطها من الشاشة يملأ «إعداد الربط» أيضاً: لا «الربط غير مفعّل» في المخزون والفروع', linked);
    await pN.close(); N.stop(); await cloudN.close();

    console.log('\n== مصراتة وطرابلس مربوطتان ==');
    K.write(shopStore(cloud.url));
    T.write(tripoliStore(cloud.url));
    await K.start(); await T.start();
    let owK = await claim(K), owT = await claim(T);
    let r = await link(K, owK, { action: 'main', url: cloud.url, key: KEY, name: 'محل مصراتة' });
    ok(r.body && r.body.ok && r.body.data.branch === 'misrata', 'مصراتة: هذا جهاز المحل', r.body);
    r = await link(T, owT, { action: 'main', url: cloud.url, key: KEY, name: 'محل طرابلس' });
    ok(r.body && r.body.ok && r.body.data.branch === 'tripoli', 'طرابلس: هذا جهاز المحل', r.body);
    await link(T, owT, { action: 'now' }); await link(K, owK, { action: 'now' }); await link(T, owT, { action: 'now' });
    let rk = await remotes(K);
    const tr = rk && rk.branches && rk.branches.find(b => b.branch.id === 'tripoli');
    ok(tr && tr.items.length === BIG + 2 && tr.branch.name === 'مكتبة طرابلس', 'مصراتة عندها كتب طرابلس كلها (' + (BIG + 2) + ')', tr && tr.items.length);
    const tp = tr && tr.items.find(i => i.k === 'K09999');
    ok(tp && tp.n === 'الفيزياء الأساسية - طبعة طرابلس' && tp.q === 7 && tp.p === 33.5 && tp.a === 'عبد الله' && tp.l === 'C' && tp.s === '4' && tp.b === '1234567',
      'بالاسم والكمية والسعر والمؤلف والمكان والباركود', tp);
    const t1 = tr && tr.items.find(i => i.k === 'K00001');
    ok(t1 && t1.q === 5 && t1.loc === 'خزانة B · رف 2 · و3 في المخزن', 'وما في مخزن طرابلس: يُحسب، ويُقال «و3 في المخزن»', t1);
    const ts1 = tr && tr.items.find(i => i.k === 'Q0001');
    ok(ts1 && ts1.t === 'stat' && ts1.loc === 'درج 3', 'والقرطاسية بمكانها', ts1);

    console.log('\n== شاشة مصراتة: «المخزون والفروع» ==');
    let pK = await open(K);
    await pK.evaluate(() => { location.hash = '#/stock'; App.route(); });
    ok(await until(pK, () => [...document.querySelectorAll('.branch-card')].some(c => /مكتبة طرابلس/.test(c.textContent) && /6002/.test(c.textContent))),
      'بطاقة «مكتبة طرابلس» فرعاً مرتبطاً بعدد كتبها');
    await pK.fill('#findAll', 'الفيزياء الاساسيه');
    ok(await until(pK, () => /طبعة طرابلس/.test((document.getElementById('findResults') || {}).textContent || '') &&
      /مكتبة طرابلس/.test(document.getElementById('findResults').textContent)), 'البحث في كل الفروع يجد كتاب طرابلس، ومكتوب عنده «مكتبة طرابلس»');
    await pK.evaluate(() => { Stock.setFind(''); Stock.open('branch', 'tripoli'); }); await sleep(800);
    /* جدول كتب الفرع (remotePage): بحثه يرسم الجدول وحده */
    await pK.waitForSelector('#rbq');
    await pK.fill('#rbq', 'طبعة طرابلس'); await sleep(800);
    const bp = await pK.evaluate(() => ({ text: document.getElementById('view').textContent, rows: document.querySelectorAll('#rbBody tbody tr:not(.lazy-row)').length }));
    ok(/مكتبة طرابلس/.test(bp.text) && /طبعة طرابلس/.test(bp.text) && bp.rows >= 1 && bp.rows < 5 && !/قيمته بيعاً/.test(bp.text), 'صفحة فرع طرابلس جدول كتب بلا مبالغ، والبحث داخلها', { rows: bp.rows });
    await shotOf(pK, 'branches-misrata-sees-tripoli');

    console.log('\n== ملف مصراتة لا يثقل بكتب طرابلس ==');
    const sk = fs.readFileSync(K.data('store.json'), 'utf8');
    ok(!/طبعة طرابلس|كتاب طرابلس رقم/.test(sk) && (JSON.parse(sk).remotes || []).length === 0 && sk.length < 20000,
      'store.json مصراتة بلا كتب طرابلس (' + sk.length + ' بايت)', sk.length);
    ok(K.q("SELECT COUNT(*) AS n FROM x3_docs WHERE body LIKE '%طبعة طرابلس%'")[0].n === 0, 'ولا في بيانات 3.x داخل القاعدة');
    ok(K.q("SELECT COUNT(*) AS n FROM change_log WHERE tbl = 'remote_items'")[0].n === 0, 'ولا في سجل المزامنة (لا تذهب للجهاز الثاني)');

    console.log('\n== شاشة طرابلس ترى مصراتة ==');
    let pT = await open(T);
    await pT.evaluate(() => { location.hash = '#/stock'; App.route(); });
    ok(await until(pT, () => [...document.querySelectorAll('.branch-card')].some(c => /دار الحكمة/.test(c.textContent))), 'بطاقة «دار الحكمة» (مصراتة) في طرابلس');
    await pT.fill('#findAll', 'الرياضيات');
    ok(await until(pT, () => /كتاب الرياضيات/.test((document.getElementById('findResults') || {}).textContent || '') &&
      /دار الحكمة/.test(document.getElementById('findResults').textContent)), 'والبحث يجد كتاب مصراتة');

    console.log('\n== «تحديث الآن» في الشاشتين: لقطة KV ==');
    await pT.evaluate(() => Stock.sync(true)); await sleep(2500);
    await pK.evaluate(() => { Stock.setQ(''); Stock.back(); return Stock.sync(true); }); await sleep(2500);
    const kvT = JSON.parse(cloud.env.SHOP.map.get('branch:tripoli') || 'null');
    const kvK = JSON.parse(cloud.env.SHOP.map.get('branch:misrata') || 'null');
    ok(kvT && kvT.branch.id === 'tripoli' && kvT.items.length === 0, 'طرابلس (فوق 5000 صنف) ترفع لقطتها بلا أصناف: لا يُنزَّل منها شيء كبير', kvT && kvT.items.length);
    ok(kvK && kvK.items.length === 3, 'ومصراتة ترفع لقطتها كاملة كما كانت (للتلفون والموقع)', kvK && kvK.items.length);
    ok(await until(pK, () => [...document.querySelectorAll('.branch-card')].some(c => /مكتبة طرابلس/.test(c.textContent) && /6002/.test(c.textContent))),
      'وبعد التحديث ما زالت مصراتة ترى كتب طرابلس كلها (من قائمتها)');
    ok((JSON.parse(fs.readFileSync(K.data('store.json'), 'utf8')).remotes || []).length === 0, 'وstore.json مصراتة ما زال بلا فروع');

    console.log('\n== بيعة في طرابلس تصل شاشة مصراتة ==');
    let a = await fetch(T.url() + 'api/load', { headers: { 'X-Qirtasiya': '1', Origin: 'http://127.0.0.1:' + T.port } });
    const st = JSON.parse(await a.text()), rev = a.headers.get('X-X3-Rev');
    st.books.find(b => b.id === 'tp').qty = 6;
    r = await T.raw('/api/save', st, { 'X-Owner': owT, 'X-X3-Rev': rev });
    ok(r.body && r.body.ok, 'طرابلس باعت نسخة', r.body);
    await link(T, owT, { action: 'now' }); await link(K, owK, { action: 'now' });
    rk = await remotes(K);
    ok(rk.branches.find(b => b.branch.id === 'tripoli').items.find(i => i.k === 'K09999').q === 6, 'ومصراتة ترى الكمية 6');

    console.log('\n== اللابتوب (جهاز ثانٍ لمصراتة) يرى طرابلس أيضاً ==');
    L.write({ meta: { setupDone: true, shopName: 'لابتوب' }, branch: { id: 'misrata' }, books: [], stationery: [], customers: [], invoices: [], payments: [], counters: { invoice: 0, book: 0, stat: 0 } });
    await L.start();
    const owL = await claim(L);
    r = await link(L, owL, { action: 'second', url: cloud.url, key: KEY, branch: 'misrata', name: 'لابتوب', replace: true });
    ok(r.body && r.body.ok && r.body.data.role === 'second', 'اللابتوب جهاز ثانٍ', r.body);
    await link(L, owL, { action: 'now' });
    const rl = await remotes(L);
    ok(rl.ok && rl.branches.some(b => b.branch.id === 'tripoli' && b.items.length === BIG + 2), 'واللابتوب يرى كتب طرابلس كلها');
    const pL = await open(L);
    await pL.evaluate(() => { location.hash = '#/stock'; App.route(); });
    ok(await until(pL, () => [...document.querySelectorAll('.branch-card')].some(c => /مكتبة طرابلس/.test(c.textContent))), 'وفي شاشته «المخزون والفروع»');
    ok(!/كتاب طرابلس رقم/.test(fs.readFileSync(L.data('store.json'), 'utf8')), 'وstore.json اللابتوب بلا كتب طرابلس');
    ok(errs.length === 0, 'بلا أخطاء في الصفحات', errs.slice(0, 5));
  } catch (e) {
    ok(false, 'خطأ غير متوقع في اختبار الفروع', e.stack);
  } finally {
    K.stop(); T.stop(); N.stop(); L.stop();
    await browser.close();
    await cloud.close();
  }
}

async function shotOf(pg, name) {
  if (!SHOTS) return;
  await pg.screenshot({ path: path.join(SHOTS, name + '.png') });
}
