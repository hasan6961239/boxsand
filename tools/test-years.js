/* ============================================================
   test-years.js — «خمس سنين بلا بطء»: مكتبة كبيرة على المحرك الحقيقي
   ------------------------------------------------------------
   مئة ألف كتاب وخمس سنين فواتير (من المولّد)، والشاشات فوق القاعدة. كل ما يُفعل كل يوم
   يجب ألا يكبر مع البيانات: البيعة، التنقل بين الصفحات، البحث، ذاكرة البرنامج والشاشة،
   وما يُكتب على القرص. كان كل حفظ يكتب نص السجلات كلها في الشاشة (ثانية)، ويبني الملف
   كله في البرنامج (نصف ثانية و160 ميغا)، ويكتب store.json كله مرتين (180 ميغا): هذا
   الاختبار يحرس ألا يرجع شيء من ذلك. الحدود واسعة (آلة الاختبار أبطأ من جهاز المحل
   مرة ومرتين) لكنها أضيق بكثير مما كان.

   YEARS_BOOKS (100000) وYEARS_PER_DAY (20) يغيّران الحجم.
       node tools/test-years.js
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const E = require('./engine');
const C = require('./fake-cloud');
const { generate } = require('./gen/generate');

const BOOKS = +(process.env.YEARS_BOOKS || 100000), PER_DAY = +(process.env.YEARS_PER_DAY || 20);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MB = n => +(n / 1048576).toFixed(1);
const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 500))); } };

/* على لينكس: ذاكرة المحرك وما كتبه على القرص من ‎/proc */
function monoPid(dir) {
  if (E.WIN) return 0;
  try {
    for (const pid of execSync('pgrep -x mono || true').toString().trim().split('\n').filter(Boolean)) {
      try { if (fs.readlinkSync('/proc/' + pid + '/cwd') === dir) return +pid; } catch (e) { }
    }
  } catch (e) { }
  return 0;
}
const procStat = pid => {
  const r = { rssMB: 0, wroteMB: 0 };
  try { r.rssMB = MB(+(/VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8')) || [])[1] * 1024); } catch (e) { }
  try { r.wroteMB = MB(+(/^write_bytes:\s+(\d+)/m.exec(fs.readFileSync('/proc/' + pid + '/io', 'utf8')) || [])[1]); } catch (e) { }
  return r;
};
async function saved(p, max) {
  const t0 = Date.now(); let sawSaving = false, okSince = 0;
  while (Date.now() - t0 < (max || 180000)) {
    const s = await p.evaluate(() => (document.getElementById('saveState') || {}).textContent || '');
    if (/جارٍ/.test(s)) { sawSaving = true; okSince = 0; }
    else if (/محفوظ/.test(s)) { if (sawSaving) return true; if (!okSince) okSince = Date.now(); if (Date.now() - t0 > 200 && Date.now() - okSince > 500) return true; }
    else if (/لم يُحفظ/.test(s)) return false;
    await sleep(20);
  }
  return false;
}
/* ‎/api/load: الوقت حتى أول بايت، والنص */
const loadRaw = port => new Promise((res, rej) => {
  const t0 = Date.now(); let first = 0; const parts = [];
  http.get({ host: '127.0.0.1', port, path: '/api/load', headers: { 'X-Qirtasiya': '1', Origin: 'http://127.0.0.1:' + port } }, r => {
    r.on('data', d => { if (!first) first = Date.now() - t0; parts.push(d); });
    r.on('end', () => res({ ttfb: first, total: Date.now() - t0, body: Buffer.concat(parts) }));
  }).on('error', rej);
});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qyears-'));
  const A = path.join(tmp, 'shop'), data = path.join(A, 'data');
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(A + '-home', { recursive: true });
  console.log('\n== مكتبة كبيرة: ' + BOOKS + ' كتاب وخمس سنين فواتير (' + PER_DAY + ' في اليوم) ==');
  generate({ profile: 'tripoli', books: BOOKS, stationery: 2000, years: 5, salesPerDay: PER_DAY, store3: 5, out: path.join(tmp, 'g') });
  const store = JSON.parse(fs.readFileSync(path.join(tmp, 'g', 'store3.json'), 'utf8'));
  fs.rmSync(path.join(tmp, 'g'), { recursive: true, force: true });
  store.meta = Object.assign(store.meta || {}, { setupDone: true, shopName: 'مكتبة خمس سنين (تجربة)' });
  store.branch = { id: 'shop', name: 'مكتبة عامة', city: '', no: 1 };
  delete store.sync;
  const nInv0 = store.invoices.length;
  fs.writeFileSync(path.join(data, 'store.json'), JSON.stringify(store));
  const storeMB = MB(fs.statSync(path.join(data, 'store.json')).size);
  console.log('  ' + store.books.length + ' كتاب، ' + nInv0 + ' فاتورة، الملف ' + storeMB + ' ميغا');

  process.env.QIRTASIYA_X3_TIMING = '1';
  delete process.env.QIRTASIYA_X3_CHECK;
  E.buildEngine(A, 'misrata');
  let eng = E.startEngine(A, A + '-home');
  const cloud = await C.start({ secret: 'years-key' });
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--enable-precise-memory-info'] });
  const errs = [];
  try {
    let port = await E.waitPort(A);
    /* على القاعدة (كما بعد «هذا جهاز المحل»)، ثم بلا ربط: مكتبة واحدة بجهاز واحد */
    const ow = (await E.call(port, '/api/claim', { force: true })).body.token;
    let t = Date.now();
    const lk = await E.call(port, '/api/link', { action: 'main', url: cloud.url, key: 'years-key', name: 'كمبيوتر المحل' }, { 'X-Owner': ow });
    const adoptS = (Date.now() - t) / 1000;
    ok(lk.body && lk.body.ok, 'البيانات كلها دخلت القاعدة في ' + adoptS.toFixed(0) + ' ثانية', lk.body);
    /* كان الوقت يتضاعف أربع مرات كلما تضاعفت الفواتير (كل إرجاع يمرّ على الفواتير كلها) */
    ok(adoptS < 30 + (store.books.length + nInv0) / 1500, 'ووقت دخولها لا يكبر أسرع من حجمها', adoptS);
    await sleep(3000);
    await E.call(port, '/api/link', { action: 'stop' }, { 'X-Owner': ow });
    await E.call(port, '/api/release?t=' + ow, {});
    await sleep(2000);
    const pid = monoPid(A);

    const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept().catch(() => { }));
    t = Date.now();
    await p.goto('http://127.0.0.1:' + port + '/');
    await p.waitForFunction(n => window.App && App.S && App.S.books && App.S.books.length >= n && App.S.invoices && document.querySelector('#view .card, #view #scan'), store.books.length, { timeout: 300000 });
    const openS = (Date.now() - t) / 1000;
    ok(openS < 20, 'المنظومة تفتح في ' + openS.toFixed(1) + ' ثانية', openS);
    /* أول فتح لبيانات المولّد: الشاشة تكمل ما ينقصها (heal) وتحفظه مرة — حفظ كبير، خارج القياس */
    await p.evaluate(() => App.save());
    ok(await saved(p, 600000), 'أول حفظ بعد الفتح اكتمل');
    await sleep(4000);
    ok(await p.evaluate(() => App.__snap.ready()), 'والشاشة تحفظ بالفرق');

    console.log('\n== البيع ==');
    const logMark = fs.readFileSync(path.join(data, 'log.txt'), 'utf8').length;
    const mirror0 = fs.statSync(path.join(data, 'store.json')).mtimeMs;
    const io0 = procStat(pid);
    const picks = await p.evaluate(() => App.S.books.filter(x => x.price > 0 && x.qty > 3 && !x.uncounted).slice(0, 8).map(b => ({ id: b.id, qty: b.qty })));
    const handler = [];
    for (const b of picks) {
      await p.evaluate(() => { location.hash = '#/pos'; App.route(); });
      await p.evaluate(id => Sales.add('book', id), b.id);
      await p.evaluate(() => [...document.querySelectorAll('button')].find(x => /إتمام البيع/.test(x.textContent)).click());
      await sleep(250);
      /* مدة ضغطة «نقداً» نفسها: من الضغط حتى ترجع الشاشة لليد (الفاتورة سُجّلت والصفحة رُسمت) */
      const ms = await p.evaluate(() => {
        const btn = [...document.querySelectorAll('#modalHost button')].find(x => /نقداً/.test(x.textContent));
        const t0 = performance.now(); btn.click(); return performance.now() - t0;
      });
      handler.push(Math.round(ms));
      if (!await saved(p)) throw new Error('بيعة لم تُحفظ');
      await p.evaluate(() => document.querySelectorAll('#modalHost .overlay').forEach(o => o.remove()));
      await sleep(150);
    }
    await sleep(1500);
    const io1 = procStat(pid);
    const sold = await p.evaluate(ps => ({ inv: App.S.invoices.length, qty: ps.map(x => App.findItem('book', x.id).qty) }), picks);
    ok(sold.inv === nInv0 + picks.length && sold.qty.every((q, i) => q === picks[i].qty - 1), picks.length + ' بيعات سُجّلت: الفواتير والكميات صحيحة', sold);
    /* الأولى تعرف حجم البيانات (بعدها مقارنة السجلات بعد الرسم)، فالقياس على ما بعدها */
    const rest = handler.slice(1);
    ok(med(rest) < 350 && Math.max(...rest) < 900, 'ضغطة البيع ترجع في ' + med(rest) + ' ms (الوسيط؛ كانت قرابة ثانية)', handler);

    const lines = fs.readFileSync(path.join(data, 'log.txt'), 'utf8').slice(logMark).split('\n');
    const patchLines = lines.filter(l => /حفظ 3\.x بالفرق/.test(l)), fullLines = lines.filter(l => /حفظ 3\.x \(/.test(l));
    const engMs = patchLines.map(l => +(/مرآة (\d+) ms/.exec(l) || [])[1]).filter(x => !isNaN(x));
    const kb = patchLines.map(l => +(/بالفرق \((\d+) ك\.ب\)/.exec(l) || [])[1]).filter(x => !isNaN(x));
    ok(patchLines.length >= picks.length && fullLines.length === 0, 'كل بيعة حُفظت بالفرق (' + patchLines.length + ' حفظاً)، ولا حفظ للملف كله', fullLines.slice(0, 2));
    ok(kb.length && Math.max(...kb) <= 30, 'والفرق صغير: ' + Math.max(...kb) + ' ك.ب على الأكثر (الملف ' + storeMB + ' ميغا)', kb);
    ok(engMs.length && med(engMs) < 200, 'والبرنامج يحفظه في ' + med(engMs) + ' ms (الوسيط؛ كان نصف ثانية إلى ثانية)', engMs);
    /* مرآة المكتبة الكبيرة (أكثر من 8 ميغا) مؤجلة؛ الصغيرة تُكتب بعد كل حفظ بلحظة كما كانت */
    const big = storeMB > 10;
    const mirror1 = fs.statSync(path.join(data, 'store.json')).mtimeMs;
    if (big) ok(mirror1 === mirror0, 'وstore.json لا يُكتب كله مع كل بيعة (المكتبة الكبيرة: حين يهدأ البيع وعند الإغلاق)');
    if (pid) {
      const perSale = (io1.wroteMB - io0.wroteMB) / picks.length;
      if (big) ok(perSale < 3, 'وما يُكتب على القرص مع البيعة ' + perSale.toFixed(2) + ' ميغا (كان مثلَي حجم الملف)', perSale);
      ok(io1.rssMB < 900, 'وذاكرة البرنامج ' + io1.rssMB + ' ميغا بعد البيع (كانت تزيد مع كل بيعة بحجم الملف)', io1);
    }
    const heap = await p.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 0);
    ok(heap > 0 && heap < 12 * storeMB + 300, 'وذاكرة الشاشة ' + heap + ' ميغا', heap);

    console.log('\n== التنقل والبحث ==');
    const nav = await p.evaluate(async () => {
      const out = {};
      for (const h of ['#/dash', '#/pos', '#/invoices', '#/alerts', '#/stale', '#/labels', '#/customers', '#/stock', '#/stocktake', '#/purchases', '#/dash']) {
        const t0 = performance.now(); location.hash = h; App.route(); out[h] = Math.round(performance.now() - t0);
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
      }
      return out;
    });
    const navMs = Object.values(nav);
    ok(med(navMs) < 300 && Math.max(...navMs) < 1200, 'فتح الصفحات: الوسيط ' + med(navMs) + ' ms والأبطأ ' + Math.max(...navMs) + ' ms', nav);
    const srch = await p.evaluate(() => {
      const out = {};
      for (const q of ['كتاب', 'ال', 'طب']) { Inv.searchItems(q, 8); const t0 = performance.now(); out[q] = [Inv.searchItems(q, 8).length, Math.round(performance.now() - t0)]; }
      return out;
    });
    ok(Object.values(srch).every(x => x[0] > 0 && x[1] < 500), 'البحث عن صنف بين ' + store.books.length + ' كتاب: ' + Object.values(srch).map(x => x[1] + ' ms').join('، '), srch);

    console.log('\n== الإغلاق وإعادة الفتح ==');
    /* فتح الصفحات يكمل في الذاكرة ما ينقص الإعدادات (قيم افتراضية) ولا يحفظه: يُحفظ الآن ليُقارن */
    await p.evaluate(() => App.save());
    ok(await saved(p), 'آخر حفظ اكتمل');
    await sleep(500);
    const snap = await p.evaluate(() => JSON.stringify(App.S));
    await p.close();
    /* النافذة أُغلقت: المرآة المؤجلة تُكتب الآن */
    let mirrorOk = false;
    for (let i = 0; i < 120 && !mirrorOk; i++) { await sleep(500); mirrorOk = fs.statSync(path.join(data, 'store.json')).mtimeMs !== mirror0; }
    ok(mirrorOk, 'بعد إغلاق النافذة store.json يُكتب');
    await sleep(big ? 1500 : 4000);
    await sleep(1500);
    const r1 = await loadRaw(port);
    const fileBytes = fs.readFileSync(path.join(data, 'store.json'));
    const h = b => crypto.createHash('md5').update(b).digest('hex');
    ok(h(fileBytes) === h(r1.body), 'وهو ما في القاعدة حرفياً (' + MB(fileBytes.length) + ' ميغا)', [fileBytes.length, r1.body.length]);
    const dbText = r1.body.toString('utf8');
    let at = 0; while (at < snap.length && snap[at] === dbText[at]) at++;
    ok(dbText === snap, 'وما في القاعدة هو ما كان في الشاشة حرفياً', dbText === snap ? '' : { at: at, screen: snap.slice(Math.max(0, at - 80), at + 120), db: dbText.slice(Math.max(0, at - 80), at + 120) });
    ok(r1.ttfb < 2500, 'والبرنامج يبدأ بإرسال البيانات للشاشة في ' + r1.ttfb + ' ms (كان يبني الملف كله أولاً)', r1.ttfb);
    /* إعادة تشغيل البرنامج: كل شيء كما كان */
    E.stopEngine(eng); await sleep(2000);
    eng = E.startEngine(A, A + '-home'); port = await E.waitPort(A);
    const r2 = await loadRaw(port);
    ok(r2.body.toString('utf8') === snap, 'وبعد إعادة تشغيل البرنامج: البيانات نفسها حرفياً');
    const bad = fs.readFileSync(path.join(data, 'log.txt'), 'utf8').split('\n').filter(l => /Exception|   at |X3CHECK|لم يُفهم|خطأ غير متوقع/.test(l));
    ok(bad.length === 0 && errs.length === 0, 'بلا أخطاء في سجل البرنامج ولا في الشاشة', bad.concat(errs).slice(0, 4));
  } catch (e) { fail++; console.log('  FAIL  خطأ: ' + String(e && e.message).split('\n')[0]); }
  finally {
    console.log('\n' + '='.repeat(50) + '\n  نجح: ' + pass + '    فشل: ' + fail + '\n' + '='.repeat(50));
    await browser.close().catch(() => { }); E.stopEngine(eng); cloud.close().catch(() => { }); await sleep(600);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
    process.exit(fail ? 1 : 0);
  }
})();
