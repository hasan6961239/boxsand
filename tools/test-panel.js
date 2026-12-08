/* ============================================================
   test-panel.js — لوحة المطور لـ«منظومة خوارزم» (قرار 0034)
   ------------------------------------------------------------
   cloud/dev-panel.js نفسه (كما يُلصق في Cloudflare) على fake-cloud، ومحرك خوارزم حقيقي بختم تجربة:
     1) اللوحة: الصفحة، بلا دخول ما فيش بيانات، كلمة السر الغلط 5 مرات ⇒ ربع ساعة انتظار، وتقرير بختم آخر مرفوض.
     2) التقرير: المكتبة تبان باسمها واشتراكها وأعدادها وأجهزتها، وخطأ في الواجهة يوصل اللوحة.
     3) الأوامر: رسالة تظهر فوق، إطفاء صفحة، كود تجديد يبدأ بعد آخر يوم ويتطبق وحده، قفل يقفل الشاشة ثم فتح،
        والبيانات توصل بلا سعر الشراء والربح.
     4) لوحة بختم آخر: المحرك يرفض ردّها ولا ينفّذ شيئاً.
       node tools/test-panel.js
     QI_SHOTS=مجلد: لقطات (رسالة اللوحة وشاشة القفل في المنظومة، واللوحة نفسها بمكتبات تجربة)
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const { chromium } = require('playwright-core');
const E = require('./engine');
const C = require('./fake-cloud');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); } };
async function until(f, ms, step) {
  const end = Date.now() + (ms || 30000);
  let v;
  while (Date.now() < end) { try { v = await f(); if (v) return v; } catch (e) { } await sleep(step || 500); }
  return v;
}

/* ختم تجربة (Base32 لـ abcdefghijklmnopqrst)، ليس ختم صاحب المنظومة */
const SEAL = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U', OTHER = 'KRUGS4ZANFZSAYJAMRUWMZTFOJSW45BA', PW = 'Panel-Test-2026!';
const SHOTS = process.env.QI_SHOTS || '';
const fmt = d => new Date(Date.UTC(2026, 0, 1) + d * 86400000).toISOString().slice(0, 10);

/* لقطات اللوحة: مكتبات تجربة زيادة (تقارير مختومة بختم التجربة) ثم الدخول والقائمة والتفاصيل والبيانات */
function b32dec(t) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0; const out = [];
  for (const ch of t.replace(/=+$/, '')) { v = (v << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
async function panelShots(browser, url, no) {
  const crypto = require('crypto');
  const day = E.licDay(new Date());
  const demo = [
    { no: '20417733', name: 'مكتبة النور', until: fmt(day + 4), ver: '1.1', books: 4210, cust: 96, debts: 1840, inv: 37, sales: 912.5, phones: 2, pcs: 2 },
    { no: '31155802', name: 'قرطاسية الأمل', until: fmt(day + 140), ver: '1.0', books: 1270, cust: 41, debts: 0, inv: 12, sales: 233, phones: 1, pcs: 1 },
    { no: '47720916', name: 'مكتبة الفرقان', until: '', ver: '1.1', books: 8890, cust: 210, debts: 5320, inv: 64, sales: 2140, phones: 3, pcs: 3 },
  ];
  for (const d of demo) {
    for (let k = 0; k < d.pcs; k++) {
      const main = k === 0;
      const r = {
        no: d.no, ts: Math.floor(Date.now() / 1000), role: main ? 'main' : 'second', machine: (main ? 'CASHIER-' : 'OFFICE-') + (k + 1),
        name: main ? 'الكاشير' : 'جهاز المكتب ' + k, ver: d.ver, edition: 'khwarizm', os: 'Microsoft Windows NT 10.0',
        lic: { forever: !d.until, active: true, expired: false, until: d.until }, plock: false,
        backup: new Date(Date.now() - (d.no === '31155802' ? 9 : 0) * 86400000).toISOString().slice(0, 16).replace('T', ' '),
        errs: d.no === '20417733' && main ? [{ src: 'الشاشة', msg: 'تعذّر الاتصال بخادم الهاتف', n: 3, ms: Date.now() - 3600000 }] : [], acks: []
      };
      if (main) {
        r.facts = { name: d.name, books: d.books, stationery: Math.round(d.books / 3), customers: d.cust, debts: d.debts, invToday: d.inv, salesToday: d.sales, staff: 2, dev: { off: {}, pages: [], feats: [], isbn: [] } };
        r.devices = { devices: Array.from({ length: d.phones }, (_, i) => ({ id: 'ph' + i, name: 'هاتف ' + (i + 1), role: 'phone', last: Date.now() - i * 600000 })) };
      }
      const body = JSON.stringify(r);
      const sig = crypto.createHmac('sha256', b32dec(SEAL)).update('khw-panel|' + body).digest('hex');
      await fetch(url + '/r/report', { method: 'POST', headers: { 'x-khw-sig': sig, 'content-type': 'application/json' }, body });
    }
  }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  const q = await ctx.newPage();
  await q.goto(url + '/');
  await q.waitForSelector('#pw', { state: 'visible' });
  await q.screenshot({ path: path.join(SHOTS, 'panel-login.png') });
  await q.fill('#pw', PW); await q.click('#go');
  await q.waitForSelector('tr.row'); await sleep(500);
  await q.screenshot({ path: path.join(SHOTS, 'panel-list.png'), fullPage: true });
  await q.click('tr.row[data-no="' + no + '"]'); await sleep(800);
  await q.screenshot({ path: path.join(SHOTS, 'panel-library.png'), fullPage: true });
  await q.click('#openSnap'); await q.waitForSelector('#snapBox table'); await sleep(500);
  await (await q.$('#snapBox')).screenshot({ path: path.join(SHOTS, 'panel-data.png') });
  await ctx.close();
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qpanel-'));
  const panel = await C.start({ file: 'dev-panel.js', env: { LIC_SEAL: SEAL, DEV_PASSWORD: PW } });
  const bad = await C.start({ file: 'dev-panel.js', env: { LIC_SEAL: OTHER, DEV_PASSWORD: PW } });
  let cookie = '';
  const req = async (u, opts) => {
    opts = opts || {};
    const h = Object.assign({}, opts.headers || {});
    if (cookie && !opts.noCookie) h.cookie = cookie;
    if (opts.body !== undefined) { h['content-type'] = 'application/json'; h['x-panel'] = '1'; }
    const r = await fetch(panel.url + u, { method: opts.body !== undefined ? 'POST' : 'GET', headers: h, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch (e) { }
    return { status: r.status, j, t, h: r.headers };
  };
  let eng = null, eng2 = null, eng3 = null, browser = null;
  try {
    console.log('\n== 1. اللوحة ==');
    let r = await req('/');
    ok(r.status === 200 && /لوحة المطور/.test(r.t) && /noindex/.test(r.t) && /frame-ancestors 'none'/.test(r.h.get('content-security-policy') || ''), 'الصفحة تفتح (ومحمية من التضمين في مواقع أخرى)');
    r = await req('/a/libs');
    ok(r.status === 401, 'بلا دخول: ما فيش بيانات', r.status);
    r = await req('/a/login', { body: { pw: 'x' }, headers: { 'x-panel': '0' } });
    let codes = [];
    for (let i = 0; i < 5; i++) codes.push((await req('/a/login', { body: { pw: 'wrong' + i }, headers: { 'cf-connecting-ip': '9.9.9.9' } })).status);
    r = await req('/a/login', { body: { pw: PW }, headers: { 'cf-connecting-ip': '9.9.9.9' } });
    ok(codes.slice(0, 4).every(c => c === 401) && codes[4] === 429 && r.status === 429 && /ربع ساعة/.test(r.j.error), 'كلمة السر الغلط 5 مرات ⇒ تستنى ربع ساعة (ولو كتبت الصحيحة)', [codes, r.status]);
    r = await req('/a/login', { body: { pw: PW } });
    cookie = String(r.h.get('set-cookie') || '').split(';')[0];
    ok(r.status === 200 && /^kp=[0-9a-f]{64}$/.test(cookie) && /HttpOnly/.test(r.h.get('set-cookie')) && /SameSite=Strict/.test(r.h.get('set-cookie')), 'كلمة السر الصحيحة من عنوان آخر تدخل (كوكي HttpOnly)', r.status);
    r = await fetch(panel.url + '/a/note', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
    ok(r.status === 403, 'طلب كتابة بلا ترويسة اللوحة مرفوض (حماية من المواقع الأخرى)', r.status);
    const fake = JSON.stringify({ no: '12345678', machine: 'X', role: 'main', facts: { name: 'مزوّرة' } });
    r = await fetch(panel.url + '/r/report', { method: 'POST', headers: { 'x-khw-sig': 'ab'.repeat(32), 'content-type': 'application/json' }, body: fake });
    ok(r.status === 403, 'تقرير بختم غلط مرفوض', r.status);

    console.log('\n== 2. التقرير من المكتبة ==');
    process.env.QIRTASIYA_PANEL_FIRST_MS = '500';
    process.env.QIRTASIYA_PANEL_EVERY = '2';
    const tpl = path.join(tmp, 'tpl'); fs.mkdirSync(tpl);
    E.buildEngine(tpl, 'khwarizm', { licSeal: SEAL, contact: '218900000000', panel: panel.url + '/' });
    const mk = (name, fp, t) => {
      const D = path.join(tmp, name);
      fs.mkdirSync(path.join(D, 'data'), { recursive: true }); fs.mkdirSync(D + '-home', { recursive: true });
      E.copyEngine(t || tpl, D);
      fs.writeFileSync(path.join(D, 'data', 'act-test-fp.txt'), fp);
      return D;
    };
    const D = mk('lib', 'pc-panel');
    eng = E.startEngine(D, D + '-home');
    const port = await E.waitPort(D);
    const today = E.licDay(new Date());
    let s0 = (await E.call(port, '/api/act/status')).body;
    const no = String(s0.licNo || '').replace(/\D/g, '');
    let a = (await E.call(port, '/api/act/activate', { code: E.licCode(SEAL, no, today + 30) })).body;
    ok(a.ok && a.active && a.until === fmt(today + 29), 'المكتبة متفعّلة 30 يوماً (رقم ترخيصها ' + s0.licNo + ')', a);

    browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
    const errs = [];
    const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept().catch(() => { }));
    await p.goto('http://127.0.0.1:' + port + '/');
    await p.waitForFunction(() => window.App && App.S && App.S.meta && document.getElementById('view'), null, { timeout: 60000 });
    await sleep(1200);
    await p.click('#modalHost .modal:last-child button:has-text("ابدأ الإعداد")'); await sleep(400);
    await p.fill('#modalHost .modal:last-child input >> nth=0', 'مكتبة التجربة');
    await p.click('#modalHost .modal:last-child button:has-text("ابدأ العمل")'); await sleep(600);
    await p.evaluate(() => document.querySelectorAll('#modalHost .overlay').forEach(o => o.remove()));
    await p.evaluate(() => {
      const S = App.S;
      S.books.push({ id: 'pb1', title: 'كتاب اللوحة', author: 'مؤلف تجربة', barcode: '9780000000017', qty: 3, store: 1, price: 15, cost: 9, cat: 'روايات' });
      S.customers.push({ id: 'pc1', name: 'زبون اللوحة', phone: '0910000000', balance: 20 });
      S.invoices.unshift({ id: 'pi1', no: 1, kind: 'sale', date: App.today(), at: App.nowStamp(), items: [{ type: 'book', id: 'pb1', name: 'كتاب اللوحة', qty: 1, price: 15, cost: 9 }], subtotal: 15, discount: 0, total: 15, profit: 6, method: 'cash', paid: 15, due: 0 });
      App.save();
      Rep.panelTick();
    });
    await sleep(800);
    await E.call(port, '/api/panel/now', {});
    const lib = await until(async () => {
      const x = await req('/a/libs');
      const l = x.j && x.j.libs && x.j.libs.find(v => v.no === no);
      return l && l.info && l.info.facts && l.info.facts.books === 1 ? l : null;
    }, 30000);
    ok(lib && lib.name === 'مكتبة التجربة' && lib.info.lic.until === fmt(today + 29) && lib.info.ver && lib.pcs.length === 1 && lib.pcs[0].role === 'main',
      'المكتبة تبان في اللوحة: الاسم والاشتراك والإصدار والكمبيوتر الرئيسي', lib && { name: lib.name, lic: lib.info.lic, pcs: lib.pcs });
    ok(lib && lib.info.facts.invToday === 1 && lib.info.facts.salesToday === 15 && lib.info.facts.customers === 1 && lib.info.facts.debts === 20 &&
      lib.info.facts.dev && lib.info.facts.dev.pages.some(x => x[0] === 'expenses'), 'وأعدادها: فاتورة اليوم ومبيعاتها والزبائن والديون، وقائمة الصفحات', lib && lib.info.facts);
    ok(lib && !/"cost"|"profit"/.test(JSON.stringify(lib.info)), 'التقرير ما فيهش سعر الشراء ولا الربح');
    await p.evaluate(() => setTimeout(() => { throw new Error('خطأ تجربة للوحة'); }, 0));
    const er = await until(async () => {
      const x = await req('/a/lib?no=' + no);
      return x.j && x.j.errs && x.j.errs.find(e => /خطأ تجربة للوحة/.test(e.msg)) ? x.j : null;
    }, 20000);
    ok(!!er, 'خطأ في شاشة المنظومة يوصل اللوحة (مع اسم الجهاز)', er && er.errs);
    const st0 = (await E.call(port, '/api/panel/status')).body;
    ok(st0.on && st0.lastOk && !st0.error, 'خيارات المطور تقول: اللوحة متصلة وآخر تقرير', st0);

    console.log('\n== 3. الأوامر ==');
    const cmd = async b => (await req('/a/cmd', { body: Object.assign({ no }, b) })).j;
    const cmdDone = async type => until(async () => {
      await p.evaluate(() => Rep.panelTick()).catch(() => { });
      const x = await req('/a/lib?no=' + no);
      const c = x.j && x.j.cmds.find(v => v.type === type);
      return c && (c.state === 'done' || c.state === 'failed') ? c : null;
    }, 30000, 1000);
    let c = await cmd({ type: 'msg', text: 'مرحبا من صاحب المنظومة' });
    const m1 = await cmdDone('msg');
    const banner = await until(async () => p.evaluate(() => { const e = document.getElementById('panelMsg'); return e && e.innerText; }), 10000);
    ok(c.ok && m1 && m1.state === 'done' && /مرحبا من صاحب المنظومة/.test(banner || ''), 'رسالة: تظهر فوق في المنظومة، والأمر «تم»', [c, m1, banner]);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'khw-panel-message.png') });
    await p.click('#panelMsg button');
    const gone = await p.evaluate(() => !document.getElementById('panelMsg'));
    await p.evaluate(() => App.paintPanelMsg());
    ok(gone && await p.evaluate(() => !document.getElementById('panelMsg')), 'و«تمام» تخفيها وما ترجعش');

    c = await cmd({ type: 'dev', off: { 'page:expenses': 1, 'bad key': 1 } });
    const d1 = await cmdDone('dev');
    const dv = await p.evaluate(() => ({ off: App.S.meta.dev && App.S.meta.dev.off, nav: !!document.querySelector('[href="#/expenses"]') }));
    ok(c.ok && d1 && d1.state === 'done' && dv.off && dv.off['page:expenses'] && !dv.off['bad key'] && !dv.nav, 'إطفاء صفحة «المصروفات» من اللوحة: تختفي من الشريط', [d1, dv]);

    r = await req('/a/cmd', { body: { no, type: 'code', days: 365, pw: 'غلط' } });
    ok(r.status === 401 && !r.j.ok, 'كود التجديد يحتاج كلمة السر مرة ثانية', r.status);
    c = await cmd({ type: 'code', days: 365, pw: PW });
    ok(c.ok && /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(c.code) && c.last === fmt(today + 29 + 365), 'كود سنة يبدأ بعد آخر يوم في اشتراكهم (' + c.last + ')', c);
    const k1 = await cmdDone('code');
    const s1 = (await E.call(port, '/api/act/status')).body;
    ok(k1 && k1.state === 'done' && s1.active && s1.until === fmt(today + 29 + 365), 'والكود يتطبق وحده في المكتبة', [k1, s1.until]);

    c = await cmd({ type: 'lock', pw: PW });
    const l1 = await cmdDone('lock');
    const s2 = (await E.call(port, '/api/act/status')).body;
    const shot = await until(async () => p.evaluate(() => { const h = document.querySelector('.act-card h2'); return h && h.innerText; }), 90000, 1000);
    ok(c.ok && l1 && l1.state === 'done' && s2.plock && !s2.active && /موقوفة/.test(shot || ''), 'قفل: المنظومة تتقفل وشاشتها تقول «موقوفة — تواصل مع صاحب المنظومة»', [l1, s2.plock, s2.active, shot]);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'khw-panel-locked.png') });
    const ld = await E.call(port, '/api/load');
    ok(ld.status === 403, 'وهي مقفولة ما تفتحش البيانات', ld.status);
    const lock2 = await until(async () => { const x = await req('/a/libs'); const l = x.j.libs.find(v => v.no === no); return l && l.info.plock ? l : null; }, 20000);
    ok(!!lock2, 'واللوحة تعرف إنها مقفولة («موقوفة منك»)');
    c = await cmd({ type: 'unlock', pw: PW });
    const u1 = await until(async () => { const x = await req('/a/lib?no=' + no); const v = x.j.cmds.find(q => q.type === 'unlock'); return v && v.state === 'done' ? v : null; }, 30000, 1000);
    const s3 = (await E.call(port, '/api/act/status')).body;
    const reopened = await until(async () => p.evaluate(() => !!(window.App && App.S && App.S.meta && document.getElementById('view') && !document.querySelector('.act-card'))), 60000, 1000);
    ok(c.ok && u1 && s3.active && !s3.plock && reopened, 'فتح: ترجع تشتغل، والشاشة تفتح وحدها', [u1, s3.active, s3.plock, reopened, (await E.call(port, '/api/panel/status')).body]);
    const plk = (await E.call(port, '/api/load')).body;
    ok(plk && plk.meta && plk.meta.plock && plk.meta.plock.on === false, 'والفتح انكتب في بيانات المكتبة (يوصل الكمبيوترات الثانية)', plk && plk.meta && plk.meta.plock);

    await p.waitForFunction(() => window.Rep && Rep.panelTick, null, { timeout: 30000 });
    c = await cmd({ type: 'data' });
    const dd = await cmdDone('data');
    r = await req('/a/snap?no=' + no);
    let snap = null;
    if (r.j && r.j.ok) {
      const parts = [];
      for (let i = 0; i < r.j.parts; i++) parts.push((await req('/a/snap?no=' + no + '&part=' + i)).t);
      snap = JSON.parse(zlib.gunzipSync(Buffer.from(parts.join(''), 'base64')).toString('utf8'));
    }
    const sj = JSON.stringify(snap || {});
    ok(c.ok && dd && dd.state === 'done' && snap && snap.books.some(b => b.title === 'كتاب اللوحة' && b.price === 15) && snap.invoices.length === 1 && snap.customers[0].balance === 20,
      'البيانات توصل: الكتب والفواتير والزبائن والديون', [dd, snap && Object.keys(snap)]);
    ok(snap && !/"cost"|"profit"/i.test(sj), 'وما فيهاش سعر الشراء ولا الربح', sj.slice(0, 300));
    const au = (await req('/a/audit')).j;
    ok(au.rows.some(x => /قفل/.test(x.what)) && au.rows.some(x => /فتح بيانات المكتبة/.test(x.what)) && au.rows.some(x => /كلمة سر غلط/.test(x.what)), 'سجل الدخول والأوامر فيه كل شي', au.rows.slice(0, 5));

    if (SHOTS) await panelShots(browser, panel.url, no);

    console.log('\n== 4. لوحة بختم آخر ==');
    await p.close();
    const tpl2 = path.join(tmp, 'tpl2'); fs.mkdirSync(tpl2);
    E.buildEngine(tpl2, 'khwarizm', { licSeal: SEAL, contact: '218900000000', panel: bad.url + '/' });
    const D2 = mk('lib2', 'pc-panel-2', tpl2);
    eng2 = E.startEngine(D2, D2 + '-home');
    const port2 = await E.waitPort(D2);
    const no2 = String((await E.call(port2, '/api/act/status')).body.licNo || '').replace(/\D/g, '');
    await E.call(port2, '/api/act/activate', { code: E.licCode(SEAL, no2, 0) });
    const st2 = await until(async () => { const x = (await E.call(port2, '/api/panel/status')).body; return x.error ? x : null; }, 20000);
    ok(st2 && /403/.test(st2.error) && !st2.lastOk, 'لوحة ما عندهاش ختم المنظومة: ما تقبلش تقاريرها، والمنظومة تقول السبب', st2);

    console.log('\n== 5. كود ترخيص جديد من اللوحة (بدل تطبيق التراخيص) ==');
    const D3 = mk('lib3', 'pc-panel-new');
    eng3 = E.startEngine(D3, D3 + '-home');
    const port3 = await E.waitPort(D3);
    const s30 = (await E.call(port3, '/api/act/status')).body;
    const no3 = String(s30.licNo || '').replace(/\D/g, '');
    r = await req('/a/newcode', { body: { no: no3, days: 30, pw: 'غلط' } });
    const r2 = await req('/a/newcode', { body: { no: no3, pw: PW } });
    const r3 = await req('/a/newcode', { body: { no: '123', days: 30, pw: PW } });
    ok(r.status === 401 && r2.status === 400 && /المدة/.test(r2.j.error) && r3.status === 400 && /8 أرقام/.test(r3.j.error), 'كلمة سر غلط، أو بلا مدة، أو رقم ناقص: مرفوض', [r.status, r2.j, r3.j]);
    const pg = await (async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addCookies([{ name: 'kp', value: cookie.slice(3), url: panel.url }]);
      const q = await ctx.newPage(); const pe = []; q.on('pageerror', e => pe.push(e.message));
      await q.goto(panel.url + '/'); await q.waitForSelector('#ncGo');
      await q.fill('#ncNo', s30.licNo); await q.selectOption('#ncDays', '30'); await q.fill('#ncLib', 'مكتبة التجربة'); await q.fill('#ncTel', '0912345678'); await q.fill('#ncPw', PW);
      await q.click('#ncGo');
      await q.waitForSelector('#ncCode', { timeout: 10000 });
      const o = await q.evaluate(() => ({ code: document.getElementById('ncCode').textContent, wa: document.querySelector('#ncOut a').href, pw: document.getElementById('ncPw').value, info: document.querySelector('#ncOut small').textContent }));
      if (SHOTS) await (await q.$('#codeArea .box')).screenshot({ path: path.join(SHOTS, 'khw-panel-newcode.png') });
      await ctx.close(); o.errs = pe; return o;
    })();
    const wt = decodeURIComponent(pg.wa.split('text=')[1] || '');
    ok(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(pg.code) && pg.wa.startsWith('https://wa.me/218912345678?text=') && wt.includes(pg.code) && wt.includes(s30.licNo) && wt.includes('مكتبة التجربة') &&
      pg.info.includes(fmt(today + 30)) && pg.pw === '' && pg.errs.length === 0, 'اللوحة: «كود ترخيص جديد» يطلع الكود، وزر واتساب برسالة جاهزة، وكلمة السر تتمسح', pg);
    a = (await E.call(port3, '/api/act/activate', { code: pg.code })).body;
    ok(a.ok && a.active && a.until === fmt(today + 30), 'والكود يفعّل المنظومة (شهر، آخر يوم ' + fmt(today + 30) + ')', a);
    const au3 = (await req('/a/audit')).j;
    ok(au3.rows.some(x => /كود ترخيص جديد/.test(x.what) && x.what.includes(s30.licNo) && /مكتبة التجربة/.test(x.what)), 'ويتسجّل في سجل الدخول والأوامر', au3.rows.slice(0, 2));

    const logs = fs.readFileSync(path.join(D, 'data', 'log.txt'), 'utf8').split('\n').filter(l => /Exception|   at /.test(l));
    ok(logs.length === 0 && errs.filter(e => !/خطأ تجربة للوحة/.test(e)).length === 0, 'بلا أخطاء في سجل البرنامج ولا في الشاشة', logs.concat(errs).slice(0, 4));
  } catch (e) {
    fail++; console.log('  FAIL  ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close().catch(() => { });
    if (eng) E.stopEngine(eng);
    if (eng2) E.stopEngine(eng2);
    if (eng3) E.stopEngine(eng3);
    await panel.close(); await bad.close();
  }
  console.log('\n  نجح: ' + pass + '    فشل: ' + fail);
  process.exit(fail ? 1 : 0);
})();
