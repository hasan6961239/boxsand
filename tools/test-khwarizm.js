/* ============================================================
   test-khwarizm.js — «منظومة خوارزم»: النسخة العامة لمكتبة واحدة مستقلة (قرار 0031)
   ------------------------------------------------------------
   على المحرك الحقيقي المبني بنسخة khwarizm:
     1) جهاز جديد بلا بيانات: القاعدة من أول تشغيل (بلا خادم ربط)، باسمها ولونها، «أهلاً بك» بلا حديث
        عن نسخة سابقة، والإعداد السريع.
     2) ما فيها وما ليس فيها: الموظفون والسجلات والجرد الأول والسعر عند البيع — وبلا فروع ولا طلبات
        تحويل ولا جهاز ثانٍ ولا تخصصات ولا مؤلفين، و«منظومة رقم…» لا تظهر.
     3) البيع والحفظ بالفرق في القاعدة، وstore.json مرآتها.
     4) رمز الأرباح: لا رمز افتراضي (الرمز القديم لا يفتح)، صاحب المحل يعيّنه أول مرة.
     5) «الأجهزة وتطبيق الهاتف»: ربط بخادم ربط خاص بالمكتبة (خادم الربط الحقيقي على fake-cloud)، ورابط التطبيق، والتطبيق
        العام (site/ بلا فرع في config.js) يفتح من الرابط ويسأل «اسم الجهاز أو اسمك»: فرعه واسم المكتبة وكتبها، وبيعة
        منه تصل المنظومة. ثم كمبيوتر ثانٍ حقيقي (محرك آخر) يُربط من «أهلاً بك» ← «هذا كمبيوتر ثانٍ للمكتبة»: ياخذ كتب
        الرئيسي، وبيعة منه تصله، والقائمة في الرئيسي فيها الكمبيوتر الثاني والهاتف بأسمائهما.
     6) إعادة التشغيل: كل شيء كما هو، و«أهلاً بك» لا تعود.
     7) جهاز عليه store.json (نسخة احتياطية نُقلت إليه): يُؤخذ للقاعدة من أول تشغيل.
     8) مصراتة وطرابلس كما كانتا: ما تفعّله كل نسخة.
     9) الترخيص بلا إنترنت (قرار 0032): جهاز جديد (أو store.json منقول) مقفول برقم ترخيصه وزر واتساب، والكود الغلط
        أو كود مكتبة أخرى مرفوض، وكود 7 أيام يفعّل. مكتبة بكمبيوتر رئيسي وكمبيوتر ثانٍ يُربط من شاشة القفل فيأخذ
        ترخيصها بلا كود؛ الهاتف يقفل بتاريخ نهاية الاشتراك؛ الرئيسي المقفول لا ينفّذ ما يرسله كمبيوتر ثانٍ بساعة متأخرة
        (ينتظر حتى التجديد)؛ بعد انتهائه كل شيء مقفول (حتى النسخ الاحتياطي)، والرئيسي لا يصير ثانياً من شاشة القفل، وإرجاع
        الساعة لا يفتح، وكود مدى الحياة على الكمبيوتر الثاني يفتح الرئيسي وحده وينفّذ ما انتظر؛ وبيانات الرئيسي أو قاعدة
        كمبيوتر ثانٍ منسوخة لكمبيوتر آخر مقفولة.
       node tools/test-khwarizm.js
   ============================================================ */
'use strict';
process.env.QIRTASIYA_SYNC_MS = '3000';
process.env.QIRTASIYA_SYNC_FAST_MS = '1000';
process.env.QIRTASIYA_DELTA_MS = '1500';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { chromium, devices } = require('playwright-core');
const E = require('./engine');
const C = require('./fake-cloud');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); } };
/* موقع تطبيق الهاتف (site/) كما يُرفع: config.js بلا فرع ولا اسم (التطبيق العام) */
const SITE = path.join(__dirname, '..', 'site');
const MIME = { '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
function siteServer() {
  const cfg = { url: '', key: '', branch: '', theme: '', name: '', city: '', logo: '' };
  const srv = http.createServer((q, res) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/config.js') { res.writeHead(200, { 'content-type': MIME['.js'] }); return res.end('window.MAKTABA_CONFIG = ' + JSON.stringify(cfg) + ';'); }
    const f = path.join(SITE, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(SITE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, url: 'http://127.0.0.1:' + srv.address().port + '/' })));
}
const lastModal = p => p.evaluate(() => { const m = [...document.querySelectorAll('#modalHost .modal')].pop(); return m ? m.innerText : ''; });
async function saved(p) {
  const t0 = Date.now(); let saw = false, okAt = 0;
  while (Date.now() - t0 < 30000) {
    const s = await p.evaluate(() => (document.getElementById('saveState') || {}).textContent || '');
    if (/جارٍ/.test(s)) { saw = true; okAt = 0; }
    else if (/محفوظ/.test(s)) { if (saw) return true; if (!okAt) okAt = Date.now(); if (Date.now() - okAt > 600) return true; }
    else if (/لم يُحفظ/.test(s)) return false;
    await sleep(25);
  }
  return false;
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qkhw-'));
  const tpl = path.join(tmp, 'tpl');
  fs.mkdirSync(tpl);
  console.log('يبني «منظومة خوارزم»…');
  E.buildEngine(tpl, 'khwarizm');
  const A = path.join(tmp, 'shop'), data = path.join(A, 'data');
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(A + '-home', { recursive: true });
  E.copyEngine(tpl, A);
  process.env.QIRTASIYA_X3_CHECK = '1';
  let eng = E.startEngine(A, A + '-home');
  const cloud = await C.start({ secret: 'khw-key' });
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const errs = [];
  let site = null, eng2 = null;
  const open = async port => {
    const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept().catch(() => { }));
    await p.goto('http://127.0.0.1:' + port + '/');
    await p.waitForFunction(() => window.App && App.S && App.S.meta && document.getElementById('view'), null, { timeout: 60000 });
    await sleep(1500);
    return p;
  };
  try {
    console.log('\n== 1. جهاز جديد بلا بيانات ==');
    let port = await E.waitPort(A);
    let info = (await E.call(port, '/api/info')).body;
    ok(info.edition === 'khwarizm' && info.app === 'منظومة خوارزم للمكاتب' && /^1\.0/.test(info.version), 'الاسم «منظومة خوارزم» وإصدارها ' + info.version, info);
    ok(info.db === true && info.x3 === true && !info.hasData, 'القاعدة من أول تشغيل، بشاشات 3.x، بلا خادم ربط ولا «هذا جهاز المحل»', info);
    ok(/[\\/]Khwarizm[\\/]data$/.test(info.dataDir) || info.dataDir === data, 'مجلد بياناتها ' + info.dataDir);
    ok(info.profitSet === false, 'ولا رمز أرباح بعد', info);
    let p = await open(port);
    const look = await p.evaluate(() => ({ ed: document.body.getAttribute('data-edition'), title: document.title, teal: document.body.classList.contains('th-teal'), theme: App.S.meta.theme }));
    ok(look.ed === 'khwarizm' && /منظومة خوارزم للمكاتب/.test(look.title) && look.teal, 'الصفحة باسمها «منظومة خوارزم للمكاتب» ولون اللوجو (فيروزي)', look);
    let m = await lastModal(p);
    ok(/أهلاً بك في منظومة خوارزم/.test(m) && !/نسخة سابقة|أنقل بياناتي/.test(m), '«أهلاً بك» لزبون جديد، بلا حديث عن نسخة سابقة', m.slice(0, 200));
    await p.click('#modalHost .modal:last-child button:has-text("ابدأ الإعداد")'); await sleep(500);
    await p.fill('#modalHost .modal:last-child input >> nth=0', 'مكتبة النور (تجربة)');
    await p.click('#modalHost .modal:last-child button:has-text("ابدأ العمل")'); await sleep(400);
    ok(await saved(p), 'الإعداد السريع حُفظ');
    const st1 = await p.evaluate(() => ({ name: App.S.meta.shopName, done: App.S.meta.setupDone, br: App.S.branch.id, tag: (document.getElementById('branchTag') || {}).textContent || '', brand: document.getElementById('brandName').textContent }));
    ok(st1.done && st1.name === 'مكتبة النور (تجربة)' && st1.br === 'shop' && st1.brand === st1.name, 'اسم المكتبة في الشريط، والفرع «shop»', st1);
    ok(st1.tag === '', 'ولا «منظومة رقم…» ولا «فرع…»: مكتبة واحدة', st1.tag);

    console.log('\n== 2. ما فيها وما ليس فيها ==');
    const nav = await p.evaluate(() => [...document.querySelectorAll('#nav .nav-item')].map(b => b.dataset.k));
    ok(['dash', 'pos', 'invoices', 'stocktake', 'stock', 'alerts', 'stale', 'labels', 'customers', 'consign', 'suppliers', 'expenses', 'profits', 'settings', 'logs'].every(k => nav.includes(k)),
      'صفحات مصراتة كلها، و«السجلات»', nav);
    ok(!nav.includes('subjects') && !nav.includes('export'), 'وبلا «التخصصات» و«تصدير الكتب» (لطرابلس)', nav);
    const fl = await p.evaluate(() => ['staff', 'logs', 'firstCount', 'zeroPrice', 'phoneShop', 'single', 'subjects', 'authors', 'devices', 'fastSync', 'hideMoney', 'terms4', 'oldImport', 'exportPage']
      .reduce((o, f) => (o[f] = App.feat(f), o), {}));
    ok(fl.staff && fl.logs && fl.firstCount && fl.zeroPrice && fl.phoneShop && fl.single && !fl.subjects && !fl.authors && !fl.devices && !fl.fastSync && !fl.hideMoney && !fl.terms4 && !fl.oldImport && !fl.exportPage,
      'الموظفون والسجلات والجرد الأول والسعر عند البيع — بلا ما يخص الفروع وطرابلس', fl);
    await p.evaluate(() => { location.hash = '#/stock'; App.route(); }); await sleep(500);
    const stock = await p.evaluate(() => { const v = document.getElementById('view').innerText; return { reqs: /طلبات التحويل/.test(v), br: /تحديث الفروع|فرع مرتبط|بيانات الفرع/.test(v), shop: /المحل/.test(v), title: document.getElementById('pageTitle').textContent }; });
    ok(!stock.reqs && !stock.br && stock.shop && stock.title === 'المخزون والمخازن', 'صفحة المخزون: المحل وغرفة الخزين والمخازن، بلا فروع ولا طلبات تحويل', stock);
    await p.evaluate(() => { location.hash = '#/stocktake'; App.route(); }); await sleep(400);
    ok(await p.evaluate(() => /الجرد الأول/.test(document.getElementById('view').innerText)), 'الجرد: «الجرد الأول» موجود');
    await p.evaluate(() => { location.hash = '#/settings'; App.route(); }); await sleep(400);
    const tabs = await p.evaluate(() => [...document.querySelectorAll('.set-seg button')].map(b => b.textContent));
    ok(tabs.includes('الأجهزة وتطبيق الهاتف') && tabs.includes('الموظفون والصلاحيات') && !tabs.includes('الأجهزة والفروع'), 'الإعدادات: «الأجهزة وتطبيق الهاتف» و«الموظفون والصلاحيات»', tabs);
    await p.evaluate(() => Rep.setTab('staff')); await sleep(400);
    ok(await p.evaluate(() => /موظف/.test(document.getElementById('view').innerText)), 'وصفحة الموظفين تعمل');

    console.log('\n== 3. البيع ==');
    await p.evaluate(() => {
      App.S.books.push({ id: 'k1', code: 'K0001', title: 'كتاب خوارزم للتجربة', barcode: '9789950000013', cost: 6, price: 10, qty: 5, min: 1, lib: 'A', shelf: '1', created: App.nowStamp() });
      App.S.books.push({ id: 'k2', code: 'K0002', title: 'كتاب بلا سعر', barcode: '9789950000020', cost: 3, price: 0, qty: 2, min: 0, lib: 'A', shelf: '2', created: App.nowStamp() });
      App.save();
    });
    ok(await saved(p), 'كتابان أُضيفا');
    await p.evaluate(() => { location.hash = '#/pos'; App.route(); }); await sleep(400);
    await p.evaluate(() => { Sales.add('book', 'k1'); Sales.add('book', 'k1'); });
    await p.click('button:has-text("إتمام البيع")'); await sleep(400);
    await p.click('#modalHost button:has-text("نقداً")'); await sleep(300);
    ok(await saved(p), 'بيعة حُفظت');
    const sold = await p.evaluate(() => ({ inv: App.S.invoices.length, total: App.S.invoices[0] && App.S.invoices[0].total, qty: App.findItem('book', 'k1').qty }));
    ok(sold.inv === 1 && sold.total === 20 && sold.qty === 3, 'الفاتورة والكمية صحيحتان', sold);
    /* السعر عند البيع (من طرابلس): كتاب بلا سعر يُسأل عن سعره */
    await p.evaluate(() => { document.querySelectorAll('#modalHost .overlay').forEach(o => o.remove()); location.hash = '#/pos'; App.route(); }); await sleep(300);
    await p.evaluate(() => Sales.add('book', 'k2')); await sleep(300);
    await p.click('button:has-text("إتمام البيع")'); await sleep(500);
    m = await lastModal(p);
    ok(/سعر/.test(m) && !/نقداً/.test(m.split('\n')[0]), 'كتاب بلا سعر: يُسأل عن سعره قبل البيع', m.slice(0, 160));
    await p.evaluate(() => document.querySelectorAll('#modalHost .overlay').forEach(o => o.remove()));
    await sleep(3000);
    const disk = JSON.parse(fs.readFileSync(path.join(data, 'store.json'), 'utf8'));
    ok(disk.invoices.length === 1 && disk.books.find(b => b.id === 'k1').qty === 3, 'والقاعدة ومرآتها store.json فيهما البيعة');
    const lg = fs.readFileSync(path.join(data, 'log.txt'), 'utf8');
    ok(!/X3CHECK/.test(lg), 'وكل حفظ: ما في القاعدة = ما في الشاشة (X3CHECK)');

    console.log('\n== 4. رمز الأرباح ==');
    let r = await E.call(port, '/api/profit-unlock', { code: 'Rtv8ss3i' });
    ok(r.body && r.body.ok === false, 'الرمز القديم المعروف لا يفتح الأرباح هنا', r.body);
    await p.evaluate(() => { location.hash = '#/profits'; App.route(); }); await sleep(400);
    ok(await p.evaluate(() => /عيّن رمز الأرباح/.test(document.getElementById('view').innerText)), 'شاشة القفل فيها «أول مرة؟ عيّن رمز الأرباح»');
    await p.click('button:has-text("عيّن رمز الأرباح")'); await sleep(600);
    const ins = p.locator('#modalHost .modal:last-child input');
    await ins.nth(0).fill('4826'); await ins.nth(1).fill('4826');
    await p.click('#modalHost .modal:last-child button:has-text("عيّن الرمز")'); await sleep(1200);
    ok(await p.evaluate(() => App.canProfit() && /ملخص الأرباح/.test(document.getElementById('view').innerText)), 'عُيّن الرمز وانفتحت الأرباح');
    info = (await E.call(port, '/api/info')).body;
    r = await E.call(port, '/api/profit-unlock', { code: '4826' });
    ok(info.profitSet === true && r.body.ok === true, 'والرمز الجديد يفتحها بعدها', [info.profitSet, r.body]);

    console.log('\n== 5. الأجهزة وتطبيق الهاتف ==');
    await p.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(800);
    ok(await p.evaluate(() => !!document.getElementById('phUrl') && !!document.getElementById('phDev') && !!document.getElementById('phGo') && !!document.getElementById('phSecond') && /خادم ربط/.test(document.getElementById('view').innerText)),
      'التبويب: عنوان خادم الربط وكلمة سره واسم الجهاز، و«هذا الكمبيوتر الرئيسي» و«كمبيوتر ثانٍ»');
    await p.click('button:has-text("كيف أجهّز خادم الربط؟")'); await sleep(500);
    m = await lastModal(p);
    ok(/D1/.test(m) && /maktaba_sync/.test(m) && /SHOP_SECRET/.test(m) && !/الفرع الآخر يستورده/.test(m), '«كيف أجهّز خادم الربط؟»: الخطوات فيها قاعدة D1، بلا لقطات الفروع', m.slice(0, 120));
    await p.click('#modalHost .modal:last-child button:has-text("عندي العنوان وكلمة السر")'); await sleep(800);
    ok(await p.evaluate(() => !!document.getElementById('phUrl') && !/إعداد ربط الفروع/.test(([...document.querySelectorAll('#modalHost .modal')].pop() || {}).innerText || '')),
      '«عندي العنوان وكلمة السر» يرجع لتبويب «الأجهزة وتطبيق الهاتف» (لا «إعداد ربط الفروع»)');
    await p.fill('#phUrl', cloud.url); await p.fill('#phKey', 'khw-key');
    await p.click('#phGo');
    await p.waitForFunction(() => window.App && App.S && App.S.sync && App.S.sync.url, null, { timeout: 60000 }).catch(() => { });
    await sleep(3000);
    if (p.isClosed()) p = await open(port);
    await p.waitForFunction(() => window.App && App.S && App.S.sync, null, { timeout: 60000 });
    await sleep(1500);
    const lk = (await E.call(port, '/api/link')).body;
    const ld = lk && lk.data || {};
    ok(ld.linked && ld.role === 'main' && ld.branch === 'shop', 'رُبط: هذا الجهاز وحده جهاز المحل، والفرع «shop»', ld);
    const sy = await p.evaluate(() => ({ url: App.S.sync.url, key: App.S.sync.key }));
    ok(sy.url === cloud.url && sy.key === 'khw-key', 'وطلبات الهاتف (الشاشة) على الخادم نفسه', sy);
    await p.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(1500);
    const link = await p.evaluate(() => (document.getElementById('phLink') || {}).value || '');
    ok(/^https:\/\/khwarizm-app\.netlify\.app\/#u=/.test(link) && link.includes(encodeURIComponent(cloud.url)) && /&b=shop$/.test(link), 'رابط التطبيق: الموقع العام، وفيه الخادم والفرع', link);
    /* التطبيق العام على الهاتف، من الرابط نفسه */
    await p.evaluate(() => Stock.sync(true)); await sleep(1500);
    let cat = null;
    for (let i = 0; i < 60 && !cat; i++) {
      const c = await (await fetch(cloud.url + '/v2/catalogs?branch=shop', { headers: { 'X-Shop-Key': 'khw-key' } })).json();
      cat = (c.catalogs || []).find(x => x.branch === 'shop');
      if (!cat) await sleep(500);
    }
    ok(cat && cat.n === 2, 'المنظومة نشرت قائمة كتبها على خادم المكتبة', cat);
    site = await siteServer();
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const ph = await ctx.newPage();
    ph.on('pageerror', e => errs.push('phone: ' + e.message));
    await ph.goto(site.url + link.slice(link.indexOf('#')));
    await ph.waitForSelector('#nmIn', { timeout: 60000 });
    ok(await ph.evaluate(() => /اكتب اسم الجهاز أو اسمك/.test(document.getElementById('app').innerText)), 'الهاتف أول مرة: «اكتب اسم الجهاز أو اسمك»');
    await ph.fill('#nmIn', 'هاتف الكاشير'); await ph.click('[data-a="nameSet"]');
    await ph.waitForSelector('#pw2', { timeout: 60000 });
    await ph.fill('#pw', '2468'); await ph.fill('#pw2', '2468'); await ph.click('[data-a="pinSet"]');
    await ph.waitForSelector('.menu', { timeout: 60000 });
    await sleep(1500);
    await ph.evaluate(() => { const x = document.getElementById('sheet'); if (x) { x.hidden = true; x.innerHTML = ''; } });
    const pi = await ph.evaluate(() => ({ b: Core.branchId(), name: Core.shop().name, n: Core.info().n, g: (Core.byCode('9789950000013') || {}).n }));
    ok(pi.b === 'shop' && pi.name === 'مكتبة النور (تجربة)' && pi.n === 2 && pi.g === 'كتاب خوارزم للتجربة', 'الهاتف: الفرع من الرابط، واسم المكتبة وكتبها من المنظومة', pi);
    const q0 = await p.evaluate(() => App.findItem('book', 'k1').qty);
    await ph.evaluate(() => { UI.go('sell'); UI.onScan('9789950000013'); });
    await sleep(400);
    await ph.click('[data-a="checkout"]'); await ph.waitForSelector('#donePop'); await ph.click('[data-a="rcSkip"]');
    await sleep(1500);
    await p.evaluate(() => Stock.sync(false, true));
    let pinv = null;
    for (let i = 0; i < 40 && !pinv; i++) {
      pinv = await p.evaluate(() => App.S.invoices.find(v => v.source === 'phone') || null);
      if (!pinv) await sleep(400);
    }
    const q1 = await p.evaluate(() => App.findItem('book', 'k1').qty);
    ok(pinv && pinv.items.length === 1 && q1 === q0 - 1, 'بيعة من الهاتف وصلت المنظومة فاتورةً، والكمية نقصت', [pinv && pinv.items, q0, q1]);
    await ctx.close();

    console.log('\n== 5ب. كمبيوتر ثانٍ ==');
    const P2 = path.join(tmp, 'pc2');
    fs.mkdirSync(path.join(P2, 'data'), { recursive: true }); fs.mkdirSync(P2 + '-home', { recursive: true });
    E.copyEngine(tpl, P2);
    eng2 = E.startEngine(P2, P2 + '-home');
    const port2 = await E.waitPort(P2);
    let p2 = await open(port2);
    m = await lastModal(p2);
    ok(/هذا كمبيوتر ثانٍ للمكتبة/.test(m), '«أهلاً بك» على الكمبيوتر الثاني فيها «هذا كمبيوتر ثانٍ للمكتبة»', m.slice(0, 200));
    await p2.click('#modalHost .modal:last-child button:has-text("هذا كمبيوتر ثانٍ للمكتبة")'); await sleep(1000);
    ok(await p2.evaluate(() => !!document.getElementById('phSecond')), 'ويفتح تبويب الأجهزة مباشرة');
    await p2.fill('#phUrl', cloud.url); await p2.fill('#phKey', 'khw-key'); await p2.fill('#phDev', 'لابتوب أحمد');
    await p2.click('#phSecond');
    let l2 = null;
    for (let i = 0; i < 120 && !(l2 && l2.role); i++) { await sleep(500); l2 = ((await E.call(port2, '/api/link')).body || {}).data; }
    ok(l2 && l2.linked && l2.role === 'second' && l2.branch === 'shop', 'رُبط كمبيوتراً ثانياً لنفس المكتبة («shop»)', l2);
    await sleep(2500);
    if (!p2.isClosed()) await p2.close();
    p2 = await open(port2);
    const s2 = await p2.evaluate(() => ({ n: App.S.books.length, name: App.S.meta.shopName, sec: App.isSecond(), q: (App.findItem('book', 'k1') || {}).qty }));
    ok(s2.n === 2 && s2.name === 'مكتبة النور (تجربة)' && s2.sec && s2.q === q1, 'وفيه كتب الرئيسي واسم المكتبة (نسخة منه)', s2);
    await p2.evaluate(() => { document.querySelectorAll('#modalHost .overlay').forEach(o => o.remove()); location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(1500);
    ok(await p2.evaluate(() => /هذا كمبيوتر ثانٍ/.test(document.getElementById('view').innerText) && !document.getElementById('phLink')), 'تبويبه يقول «هذا كمبيوتر ثانٍ»، ورابط الهاتف من الرئيسي');
    await p2.evaluate(() => { location.hash = '#/pos'; App.route(); }); await sleep(400);
    await p2.evaluate(() => Sales.add('book', 'k1'));
    await p2.click('button:has-text("إتمام البيع")'); await sleep(400);
    await p2.click('#modalHost button:has-text("نقداً")'); await sleep(300);
    ok(await saved(p2), 'بيعة على الكمبيوتر الثاني حُفظت');
    let mainInv = 0;
    for (let i = 0; i < 60 && mainInv < 3; i++) {
      await E.call(port2, '/api/link', { action: 'now' }).catch(() => { });
      const ld2 = (await E.call(port, '/api/load')).body;
      mainInv = ld2 && ld2.invoices ? ld2.invoices.length : (ld2 && ld2.data && ld2.data.invoices ? ld2.data.invoices.length : 0);
      if (mainInv < 3) await sleep(1000);
    }
    ok(mainInv === 3, 'والبيعة وصلت الكمبيوتر الرئيسي (3 فواتير)', mainInv);
    await p.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(2500);
    let dv = '';
    for (let i = 0; i < 20 && !(/لابتوب أحمد/.test(dv) && /هاتف الكاشير/.test(dv)); i++) {
      dv = await p.evaluate(() => (document.getElementById('devList') || {}).innerText || '');
      if (!(/لابتوب أحمد/.test(dv) && /هاتف الكاشير/.test(dv))) { await sleep(1000); await p.evaluate(() => Rep.setTab('devices')); await sleep(800); }
    }
    ok(/لابتوب أحمد/.test(dv) && /كمبيوتر ثانٍ/.test(dv) && /هاتف الكاشير/.test(dv) && /كمبيوتر رئيسي/.test(dv) && /الصلاحيات/.test(dv),
      'الرئيسي: «الأجهزة المربوطة» فيها الكمبيوتر الثاني والهاتف بأسمائهما ونوعهما وصلاحياتهما', dv.slice(0, 400));
    const cnt = await p.evaluate(() => (document.getElementById('devCount') || {}).textContent || '');
    ok(/2 كمبيوتر/.test(cnt) && /هاتف/.test(cnt), 'وعددها: ' + cnt, cnt);
    await p2.close();
    E.stopEngine(eng2); eng2 = null;

    console.log('\n== 6. إعادة التشغيل ==');
    await p.close();
    E.stopEngine(eng); await sleep(1500);
    eng = E.startEngine(A, A + '-home'); port = await E.waitPort(A);
    info = (await E.call(port, '/api/info')).body;
    ok(info.db && info.x3 && info.hasData, 'بعد إعادة التشغيل: القاعدة نفسها، وفيها بيانات', info);
    p = await open(port);
    m = await lastModal(p);
    const st2 = await p.evaluate(() => ({ inv: App.S.invoices.length, qty: App.findItem('book', 'k1').qty, name: App.S.meta.shopName }));
    /* بيعة الكمبيوتر وبيعة الهاتف وبيعة الكمبيوتر الثاني */
    ok(!/أهلاً بك/.test(m) && st2.inv === 3 && st2.qty === 1 && st2.name === 'مكتبة النور (تجربة)', 'كل شيء كما هو (ثلاث بيعات)، و«أهلاً بك» لا تعود', [m.slice(0, 80), st2]);
    await p.close();
    E.stopEngine(eng); eng = null; await sleep(800);

    console.log('\n== 7. جهاز عليه store.json من قبل ==');
    const B = path.join(tmp, 'shopB'), dataB = path.join(B, 'data');
    fs.mkdirSync(dataB, { recursive: true }); fs.mkdirSync(B + '-home', { recursive: true });
    E.copyEngine(tpl, B);
    const books = [];
    for (let i = 0; i < 40; i++) books.push({ id: 'o' + i, code: 'K' + String(i + 1).padStart(4, '0'), title: 'كتاب قديم ' + i, qty: 3, price: 12, cost: 7, lib: 'A', shelf: '1' });
    fs.writeFileSync(path.join(dataB, 'store.json'), JSON.stringify({ meta: { setupDone: true, shopName: 'مكتبة منقولة', currency: 'د.ل' }, branch: { id: 'shop', name: 'مكتبة منقولة', no: 1 },
      books, stationery: [], customers: [], invoices: [], payments: [], counters: { invoice: 0, book: 40, stat: 0 } }));
    eng = E.startEngine(B, B + '-home'); port = await E.waitPort(B);
    info = (await E.call(port, '/api/info')).body;
    ok(info.db && info.x3 && info.hasData, 'store.json أُخذ للقاعدة من أول تشغيل', info);
    p = await open(port);
    const st3 = await p.evaluate(() => ({ n: App.S.books.length, name: App.S.meta.shopName, welcome: /أهلاً بك/.test(([...document.querySelectorAll('#modalHost .modal')].pop() || {}).innerText || '') }));
    ok(st3.n === 40 && st3.name === 'مكتبة منقولة' && !st3.welcome, 'والكتب كلها في الشاشة، بلا «أهلاً بك»', st3);
    ok(fs.readdirSync(path.join(dataB, 'backups')).some(f => /^backup-.*\.json$/.test(f) || /after-adopt/.test(f)), 'ونسخة من الملف قبل أخذه، ونسخة من القاعدة بعده');

    console.log('\n== 8. مصراتة وطرابلس كما كانتا ==');
    const eds = await p.evaluate(() => {
      const fl = ['staff', 'logs', 'firstCount', 'zeroPrice', 'phoneShop', 'single', 'subjects', 'authors', 'devices', 'fastSync', 'hideMoney', 'terms4', 'oldImport', 'exportPage'];
      const out = {};
      for (const ed of ['misrata', 'tripoli']) {
        document.body.setAttribute('data-edition', ed);
        out[ed] = { on: fl.filter(f => App.feat(f)), x4: App.isX4() };
      }
      document.body.setAttribute('data-edition', 'khwarizm');
      return out;
    });
    ok(eds.misrata.on.length === 0 && !eds.misrata.x4, 'مصراتة: لا شيء من هذا (كما كانت)', eds.misrata);
    ok(eds.tripoli.x4 && eds.tripoli.on.length === 13 && !eds.tripoli.on.includes('single'), 'طرابلس: كل ما بُني لها، وبلا «مكتبة واحدة»', eds.tripoli);
    await p.close();
    const bad = ['log.txt'].map(f => fs.readFileSync(path.join(data, f), 'utf8') + fs.readFileSync(path.join(dataB, f), 'utf8')).join('').split('\n').filter(l => /Exception|   at |X3CHECK/.test(l));
    ok(bad.length === 0 && errs.length === 0, 'بلا أخطاء في سجل البرنامج ولا في الشاشة', bad.concat(errs).slice(0, 4));
    E.stopEngine(eng); eng = null; await sleep(800);

    console.log('\n== 9. الترخيص بلا إنترنت (قرار 0032) ==');
    /* ختم تجربة (Base32 لـ abcdefghijklmnopqrst)، ليس ختم صاحب المنظومة */
    const SEAL = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U';
    const today = E.licDay(new Date());
    const fmt = d => new Date(Date.UTC(2026, 0, 1) + d * 86400000).toISOString().slice(0, 10);
    const licTpl = path.join(tmp, 'tplLic');
    fs.mkdirSync(licTpl);
    E.buildEngine(licTpl, 'khwarizm', { licSeal: SEAL, contact: '218900000000' });
    const mk = (name, fp, store) => {
      const D = path.join(tmp, name);
      fs.mkdirSync(path.join(D, 'data'), { recursive: true }); fs.mkdirSync(D + '-home', { recursive: true });
      E.copyEngine(licTpl, D);
      if (fp) fs.writeFileSync(path.join(D, 'data', 'act-test-fp.txt'), fp);
      if (store) fs.copyFileSync(store, path.join(D, 'data', 'store.json'));
      return D;
    };
    const st = async pt => (await E.call(pt, '/api/act/status')).body;
    const act = async (pt, code) => (await E.call(pt, '/api/act/activate', { code })).body;
    const no8 = x => String((x && x.licNo) || '').replace(/\D/g, '');
    const lockPage = async pt => {
      const pg = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept().catch(() => { }));
      await pg.goto('http://127.0.0.1:' + pt + '/');
      await pg.waitForSelector('.act-card', { timeout: 60000 });
      return pg;
    };

    for (const [label, store] of [['جهاز جديد بلا بيانات', null], ['جهاز عليه store.json منقول', path.join(dataB, 'store.json')]]) {
      const D = mk('lic' + (store ? 'S' : 'N'), 'pc-' + (store ? 's' : 'n'), store);
      eng = E.startEngine(D, D + '-home'); port = await E.waitPort(D);
      await sleep(800);
      const s0 = await st(port);
      const ld = await E.call(port, '/api/load');
      ok(s0.required && s0.general && !s0.active && /^\d{4}-\d{4}$/.test(s0.licNo) && s0.contact === '218900000000' && ld.status === 403,
        label + ': مقفولة حتى يُكتب الكود، برقم ترخيص ' + s0.licNo + ' وواتساب صاحب المنظومة', [s0, ld.status]);
      let a = await act(port, 'ABCD-EFGH-JKMN');
      ok(!a.ok && /رقم الترخيص/.test(a.error), label + ': كود غلط مرفوض', a);
      a = await act(port, E.licCode(SEAL, no8(s0) === '00000000' ? '11111111' : '00000000', 0));
      ok(!a.ok, label + ': وكود مدى الحياة لرقم ترخيص آخر (مكتبة أخرى) مرفوض', a);
      a = await act(port, E.licCode(SEAL, no8(s0), today + 7).toLowerCase().replace(/-/g, ' '));
      ok(a.ok && a.active && !a.forever && a.until === fmt(today + 6), label + ': كود 7 أيام (بحروف صغيرة ومسافات) يفعّلها حتى ' + fmt(today + 6), a);
      E.stopEngine(eng); eng = null; await sleep(600);
    }

    /* المكتبة: كمبيوتر رئيسي بكود 30 يوماً، وكمبيوتر ثانٍ يُربط من شاشة القفل نفسها */
    const cloud2 = await C.start({ secret: 'lic-key' });
    const M = mk('licM', 'pc-main');
    eng = E.startEngine(M, M + '-home'); port = await E.waitPort(M);
    await sleep(800);
    const sM = await st(port), noM = no8(sM);
    let a = await act(port, E.licCode(SEAL, noM, today + 30));
    ok(a.ok && a.active && a.until === fmt(today + 29), 'الكمبيوتر الرئيسي: كود 30 يوماً', a);
    p = await open(port);
    await p.click('#modalHost .modal:last-child button:has-text("ابدأ الإعداد")'); await sleep(500);
    await p.fill('#modalHost .modal:last-child input >> nth=0', 'مكتبة الترخيص (تجربة)');
    await p.click('#modalHost .modal:last-child button:has-text("ابدأ العمل")'); await sleep(400);
    await p.evaluate(() => { App.S.books.push({ id: 'L1', code: 'K0001', title: 'كتاب الترخيص', barcode: '9789950001119', cost: 4, price: 9, qty: 6, min: 0, lib: 'A', shelf: '1', created: App.nowStamp() }); App.save(); });
    ok(await saved(p), 'وتفتح وتعمل: الإعداد وكتاب حُفظا');
    await p.evaluate(() => { location.hash = '#/settings?tab=data'; App.route(); }); await sleep(600);
    const card = await p.evaluate(() => document.getElementById('view').innerText);
    ok(/الاشتراك حتى/.test(card) && card.includes(sM.licNo), 'الإعدادات ← البيانات: «الاشتراك حتى…» ورقم الترخيص', card.slice(0, 200));
    await p.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(800);
    await p.fill('#phUrl', cloud2.url); await p.fill('#phKey', 'lic-key'); await p.fill('#phDev', 'كمبيوتر المحل');
    await p.click('#phGo');
    let lm = null;
    for (let i = 0; i < 120 && !(lm && lm.role); i++) { await sleep(500); lm = ((await E.call(port, '/api/link')).body || {}).data; }
    ok(lm && lm.role === 'main', 'رُبط الرئيسي بخادم المكتبة', lm);
    await sleep(2500);
    if (!p.isClosed()) await p.close();
    p = await open(port);
    await p.evaluate(() => Stock.sync(true)); await sleep(2000);
    await p.evaluate(() => { location.hash = '#/settings?tab=devices'; App.route(); }); await sleep(1500);
    const plink = await p.evaluate(() => (document.getElementById('phLink') || {}).value || '');

    const S2 = mk('licS2', 'pc-second');
    eng2 = E.startEngine(S2, S2 + '-home');
    const portS = await E.waitPort(S2);
    await sleep(800);
    const sS0 = await st(portS);
    ok(!sS0.active && sS0.licNo && sS0.licNo !== sM.licNo, 'كمبيوتر ثانٍ جديد: مقفول، ورقمه غير رقم الرئيسي', [sS0.licNo, sM.licNo]);
    let ps = await lockPage(portS);
    const lockS = await ps.evaluate(() => ({ t: document.querySelector('.act-card').innerText, wa: (document.querySelector('.lic-wa') || {}).href || '' }));
    ok(/تفعيل منظومة خوارزم للمكاتب/.test(lockS.t) && lockS.t.includes(sS0.licNo) && lockS.t.includes('090-000-000-0') &&
      /^https:\/\/wa\.me\/218900000000\?text=/.test(lockS.wa) && decodeURIComponent(lockS.wa).includes(sS0.licNo),
      'شاشة القفل: رقم الترخيص، وزر واتساب برقم صاحب المنظومة والرسالة فيها رقم الترخيص', lockS);
    await ps.click('.lic-join summary');
    await ps.fill('#ljUrl', cloud2.url); await ps.fill('#ljKey', 'lic-key'); await ps.fill('#ljName', 'لابتوب سالم');
    await ps.click('[data-act="join"]');
    let sS1 = null;
    for (let i = 0; i < 120 && !(sS1 && sS1.active); i++) { await sleep(500); sS1 = await st(portS); }
    ok(sS1 && sS1.active && sS1.second && sS1.licNo === sM.licNo && sS1.until === fmt(today + 29),
      '«هذا كمبيوتر ثانٍ» من شاشة القفل: رُبط وتفعّل بترخيص الرئيسي بلا كود', sS1);
    await sleep(2500);
    if (!ps.isClosed()) await ps.close();
    ps = await open(portS);
    ok(await ps.evaluate(() => App.S.books.length === 1 && App.isSecond()), 'وفتحت المنظومة عليه بكتب الرئيسي');
    await ps.close();

    /* الهاتف: يأخذ مدة الاشتراك مع لقطة المحل، ويقفل بتاريخه */
    if (!site) site = await siteServer();
    for (const [label, shift] of [['اليوم', 0], ['بعد 31 يوماً', 31]]) {
      const c2 = await browser.newContext({ ...devices['iPhone 13'] });
      if (shift) await c2.addInitScript(d => { const D0 = Date, off = d * 86400000; class D1 extends D0 { constructor(...x) { super(...(x.length ? x : [D0.now() + off])); } static now() { return D0.now() + off; } } window.Date = D1; }, shift);
      const pp = await c2.newPage();
      pp.on('pageerror', e => errs.push('phone: ' + e.message));
      await pp.goto(site.url + plink.slice(plink.indexOf('#')));
      await pp.waitForSelector(shift ? '[data-a="licCheck"]' : '#nmIn', { timeout: 60000 }).catch(() => { });
      const pt = await pp.evaluate(() => ({ t: document.getElementById('app').innerText, wa: (document.querySelector('a[href*="wa.me"]') || {}).href || '' }));
      if (!shift) ok(/اكتب اسم الجهاز أو اسمك/.test(pt.t) && !/تجديد الاشتراك/.test(pt.t), 'الهاتف ' + label + ': يعمل (الاشتراك سارٍ)', pt.t.slice(0, 120));
      else ok(/يرجى التواصل لتجديد الاشتراك/.test(pt.t) && pt.t.includes(sM.licNo) && /wa\.me\/218900000000/.test(pt.wa), 'الهاتف ' + label + ': مقفول، وزر واتساب ورقم الترخيص', pt);
      await c2.close();
    }
    await p.close();

    /* الرئيسي انتهى اشتراكه، والكمبيوتر الثاني بساعة متأخرة ما زال سارياً: الرئيسي المقفول لا يخدم المكتبة —
       لا ينفّذ ما يرسله الثاني (ينتظر حتى التجديد)، فساعة الرئيسي هي التي تحكم */
    const mirrorBooks = () => { try { return JSON.parse(fs.readFileSync(path.join(M, 'data', 'store.json'), 'utf8')).books || []; } catch (e) { return null; } };
    fs.writeFileSync(path.join(M, 'data', 'act-test-clock.txt'), String(31 * 24));
    await sleep(800);
    ok(!(await st(port)).active && (await st(portS)).active, 'الرئيسي انتهى اشتراكه، والثاني بساعته المتأخرة ما زال سارياً');
    ps = await open(portS);
    await ps.evaluate(() => { App.S.books.push({ id: 'L2', code: 'K0002', title: 'كتاب من الكمبيوتر الثاني', barcode: '9789950001126', cost: 3, price: 7, qty: 2, min: 0, lib: 'A', shelf: '1', created: App.nowStamp() }); App.save(); });
    ok(await saved(ps), 'الكمبيوتر الثاني حفظ كتاباً (يُرسل للرئيسي)');
    await ps.close();
    await sleep(12000);
    const mb = mirrorBooks();
    ok(mb && mb.length === 1 && !mb.some(b => b.id === 'L2'), 'الرئيسي المقفول لم ينفّذ ما أرسله الكمبيوتر الثاني (ينتظر)', mb && mb.map(b => b.id));

    /* انتهى الاشتراك: الكمبيوتران مقفولان كلياً، والتجديد على أي واحد يفتح الاثنين */
    for (const D of [M, S2]) fs.writeFileSync(path.join(D, 'data', 'act-test-clock.txt'), String(31 * 24));
    await sleep(800);
    const eM = await st(port), eS = await st(portS);
    ok(eM.expired && !eM.active && eS.expired && !eS.active, 'بعد 31 يوماً: انتهى الاشتراك على الكمبيوترين معاً', [eM.until, eM.active, eS.active]);
    const lk9 = await E.call(port, '/api/load'), bk = await E.call(port, '/api/backup', {}), lnk = await E.call(port, '/api/link');
    ok(lk9.status === 403 && bk.status === 403 && lnk.status === 403, 'مقفولة كلياً: لا قراءة ولا نسخة احتياطية ولا إعدادات', [lk9.status, bk.status, lnk.status]);
    const jm = (await E.call(port, '/api/act/join', { url: cloud2.url, key: 'lic-key', name: 'تجربة' })).body || {};
    ok(!jm.ok && jm.code === 'main' && mirrorBooks().length === 1, 'الرئيسي المقفول لا يصير كمبيوتراً ثانياً من شاشة القفل (بياناته باقية)', jm);
    p = await lockPage(port);
    const ex = await p.evaluate(() => document.querySelector('.act-card').innerText);
    ok(/يرجى التواصل لتجديد الاشتراك/.test(ex) && /واتساب/.test(ex) && ex.includes(sM.licNo), 'شاشة القفل: «يرجى التواصل لتجديد الاشتراك» وزر واتساب ورقم الترخيص', ex.slice(0, 300));
    for (const D of [M, S2]) fs.writeFileSync(path.join(D, 'data', 'act-test-clock.txt'), '0');
    await sleep(500);
    ok(!(await st(port)).active && !(await st(portS)).active, 'إرجاع ساعة الجهاز لا يفتحها');
    a = await act(portS, E.licCode(SEAL, noM, 0));
    ok(a.ok && a.active && a.forever, 'كود مدى الحياة كُتب على الكمبيوتر الثاني: تفعّل', a);
    let fM = null;
    for (let i = 0; i < 90 && !(fM && fM.active); i++) { await sleep(1000); fM = await st(port); }
    ok(fM && fM.active && fM.forever, 'ووصل الكمبيوتر الرئيسي بالمزامنة: مفعّل مدى الحياة بلا كود عليه', fM);
    await p.waitForFunction(() => window.App && App.S && App.S.meta && document.getElementById('view'), null, { timeout: 60000 }).catch(() => { });
    ok(await p.evaluate(() => !!(window.App && App.S && App.S.meta)).catch(() => false), 'وشاشة القفل على الرئيسي فتحت وحدها');
    let hasL2 = false;
    for (let i = 0; i < 60 && !hasL2; i++) { await sleep(1000); hasL2 = (mirrorBooks() || []).some(b => b.id === 'L2'); }
    ok(hasL2, 'وبعد التجديد نفّذ الرئيسي ما انتظر: كتاب الكمبيوتر الثاني وصل');
    await p.close().catch(() => { });
    E.stopEngine(eng2); eng2 = null;
    E.stopEngine(eng); eng = null; await sleep(1000);
    eng = E.startEngine(M, M + '-home'); port = await E.waitPort(M); await sleep(800);
    ok((await st(port)).forever, 'وبعد إعادة التشغيل: مدى الحياة كما هو');
    E.stopEngine(eng); eng = null; await sleep(800);

    /* نسخ بيانات المكتبة لكمبيوتر آخر لا ينقل ترخيصها */
    const X = mk('licX', 'pc-other');
    for (const f of fs.readdirSync(path.join(M, 'data'))) if (/^qirtasiya\.db/.test(f)) fs.copyFileSync(path.join(M, 'data', f), path.join(X, 'data', f));
    eng = E.startEngine(X, X + '-home'); port = await E.waitPort(X); await sleep(800);
    const sX = await st(port);
    ok(!sX.active && sX.licNo && sX.licNo !== sM.licNo, 'بيانات مكتبة مفعّلة نُسخت لكمبيوتر آخر: مقفولة برقم ترخيص جديد', [sX.active, sX.licNo]);
    E.stopEngine(eng); eng = null; await sleep(600);
    /* وقاعدة كمبيوتر ثانٍ (عليه ترخيص المكتبة مدى الحياة) نُسخت لكمبيوتر آخر: مقفولة حتى يُربط من جديد */
    const Y = mk('licY', 'pc-other2');
    for (const f of fs.readdirSync(path.join(S2, 'data'))) if (/^qirtasiya\.db/.test(f)) fs.copyFileSync(path.join(S2, 'data', f), path.join(Y, 'data', f));
    eng = E.startEngine(Y, Y + '-home'); port = await E.waitPort(Y); await sleep(800);
    const sY = await st(port), ldY = await E.call(port, '/api/load');
    ok(!sY.active && ldY.status === 403, 'قاعدة كمبيوتر ثانٍ نُسخت لكمبيوتر آخر: مقفولة', [sY.active, sY.licNo, ldY.status]);
    E.stopEngine(eng); eng = null;
    cloud2.close().catch(() => { });
  } catch (e) { fail++; console.log('  FAIL  خطأ: ' + String(e && e.message).split('\n')[0]); }
  finally {
    console.log('\n' + '='.repeat(50) + '\n  نجح: ' + pass + '    فشل: ' + fail + '\n' + '='.repeat(50));
    await browser.close().catch(() => { }); if (eng) E.stopEngine(eng); if (eng2) E.stopEngine(eng2); cloud.close().catch(() => { }); if (site) site.srv.close(); await sleep(600);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
    process.exit(fail ? 1 : 0);
  }
})();
