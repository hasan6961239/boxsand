/* ============================================================
   test-demo.js — «نسخة التجربة الأونلاين» (قرار 0036)
   ------------------------------------------------------------
   1) حسابات التجربة في cloud/dev-panel.js (على fake-cloud): بلا دخول اللوحة ما فيش، صنع حساب بمدة،
      الدخول والتأكد والخروج، الباسوورد الغلط وكثرة المحاولات، الإيقاف، الباسوورد الجديد، الزيادة، الحذف، والمدة اللي خلصت.
   2) الموقع نفسه (tools/build-demo.js ⇒ build/demo) في Chromium: بلا حساب يرجع للدخول، الدخول يفتح المنظومة
      ببيانات تجريبية بلا أخطاء، البيع ينحفظ في المتصفح، «خوارزم» بلا خيارات المطور ولا المساعد، والإيقاف من اللوحة يطلّعه.
   3) صفحة اللوحة: قسم «حسابات التجربة» يصنع حساب ويعطي الرسالة.
       node tools/test-demo.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const C = require('./fake-cloud');

const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'build', 'demo');
const SEAL = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U', PW = 'Panel-Test-2026!';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 600))); } };

function serve(dir) {
  const T = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain' };
  const s = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') p = '/index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  return new Promise(r => s.listen(0, '127.0.0.1', () => r({ url: 'http://127.0.0.1:' + s.address().port + '/', close: () => s.close() })));
}

(async () => {
  const panel = await C.start({ file: 'dev-panel.js', env: { LIC_SEAL: SEAL, DEV_PASSWORD: PW } });
  let cookie = '';
  const req = async (p, o) => {
    o = o || {};
    const h = Object.assign({ 'content-type': o.text ? 'text/plain' : 'application/json', 'x-panel': '1' }, o.headers || {});
    if (cookie && !o.noCookie) h.cookie = cookie;
    const r = await fetch(panel.url + p, { method: o.body === undefined ? 'GET' : 'POST', headers: h, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
    let j = null; try { j = await r.json(); } catch (e) { }
    return { status: r.status, h: r.headers, j };
  };
  const d = (p, body, ip) => req(p, { body, text: true, noCookie: true, headers: Object.assign({ origin: 'https://khw-demo.example', 'x-panel': '' }, ip ? { 'cf-connecting-ip': ip } : {}) });
  let site = null, browser = null;
  try {
    console.log('\n== 1. حسابات التجربة في اللوحة ==');
    let r = await req('/a/demo', { noCookie: true });
    ok(r.status === 401, 'بلا دخول اللوحة: ما فيش حسابات', r.status);
    r = await req('/a/login', { body: { pw: PW } });
    cookie = String(r.h.get('set-cookie') || '').split(';')[0];
    r = await req('/a/demo', { body: { act: 'new', name: 'مكتبة النور', days: 0 } });
    ok(!r.j.ok, 'مدة صفر مرفوضة', r.j);
    r = await req('/a/demo', { body: { act: 'new', name: 'مكتبة النور', days: 7 } });
    const acc = r.j;
    ok(acc.ok && /^k\d{5}$/.test(acc.u) && /^[a-z2-9]{8}$/.test(acc.pw) && Math.abs(acc.until - (Date.now() + 7 * 864e5)) < 60e3 && acc.name === 'مكتبة النور', 'حساب جديد: يوزر وباسوورد و7 أيام', acc);
    r = await req('/a/demo');
    ok(r.j.ok && r.j.rows.length === 1 && r.j.rows[0].state === 'on' && !('ph' in r.j.rows[0]) && !('salt' in r.j.rows[0]) && !JSON.stringify(r.j).includes(acc.pw), 'القائمة: الحساب شغّال، وبلا الباسوورد ولا بصمته', r.j);
    const row = await panel.env.DB.prepare('SELECT ph FROM demo WHERE u = ?').bind(acc.u).first();
    ok(row && row.ph.length === 64 && row.ph !== acc.pw, 'الباسوورد متخزّن بصمة بس');

    r = await d('/d/login', { u: acc.u, p: 'wrongpass' }, '7.7.7.7');
    ok(r.status === 401 && !r.j.ok && r.h.get('access-control-allow-origin') === 'https://khw-demo.example', 'باسوورد غلط مرفوض (والرد يسمح لموقع التجربة)', r);
    r = await fetch(panel.url + '/d/login', { method: 'OPTIONS', headers: { origin: 'https://khw-demo.example' } });
    ok(r.status === 204 && /POST/.test(r.headers.get('access-control-allow-methods') || ''), 'طلب الإذن (OPTIONS) يرد');
    r = await d('/d/login', { u: acc.u.toUpperCase(), p: ' ' + acc.pw + ' ' }, '7.7.7.8');
    const tok = r.j && r.j.tok;
    ok(r.j.ok && /^[0-9a-f]{64}$/.test(tok) && r.j.until === acc.until, 'الدخول الصحيح (حروف كبيرة ومسافات ما تفرقش)', r.j);
    r = await d('/d/check', { tok });
    ok(r.j.ok && r.j.u === acc.u && r.j.name === 'مكتبة النور', 'التأكد من الدخول', r.j);
    r = await d('/d/check', { tok: 'f'.repeat(64) });
    ok(r.j.ok === false, 'رمز مش معروف مرفوض', r.j);
    r = await req('/a/demo');
    ok(r.j.url === 'https://khw-demo.example/' && r.j.rows[0].logins === 1 && r.j.rows[0].last_at > 0, 'رابط التجربة انحفظ وحده من أول دخول، ومرات الدخول تنعد', r.j);

    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await d('/d/login', { u: acc.u, p: 'bad' + i }, '6.6.6.6')).status);
    r = await d('/d/login', { u: acc.u, p: acc.pw }, '6.6.6.6');
    ok(codes.slice(0, 7).every(c => c === 401) && r.status === 429, '8 غلطات من نفس العنوان ⇒ ربع ساعة انتظار حتى بالصحيح', codes.concat(r.status));

    r = await req('/a/demo', { body: { act: 'off', u: acc.u } });
    const offChk = await d('/d/check', { tok }), offLogin = await d('/d/login', { u: acc.u, p: acc.pw }, '7.7.7.9');
    ok(r.j.ok && offChk.j.ok === false && offLogin.status === 403 && /موقوف/.test(offLogin.j.error), 'الإيقاف: يطلّعه ويمنع الدخول', [offChk.j, offLogin.j]);
    await req('/a/demo', { body: { act: 'on', u: acc.u } });
    r = await req('/a/demo', { body: { act: 'pw', u: acc.u } });
    const pw2 = r.j.pw;
    const oldPw = await d('/d/login', { u: acc.u, p: acc.pw }, '7.7.7.10'), newPw = await d('/d/login', { u: acc.u, p: pw2 }, '7.7.7.10');
    ok(r.j.ok && pw2 !== acc.pw && oldPw.status === 401 && newPw.j.ok, 'باسوورد جديد: القديم ما يخدمش والجديد يخدم', [oldPw.j, newPw.j]);
    r = await req('/a/demo', { body: { act: 'days', u: acc.u, days: 7 } });
    ok(r.j.ok && Math.abs(r.j.until - (acc.until + 7 * 864e5)) < 60e3, 'زيادة 7 أيام تبدا بعد آخر يوم', r.j);
    await panel.env.DB.prepare('UPDATE demo SET until = ? WHERE u = ?').bind(Date.now() - 1000, acc.u).run();
    const endChk = await d('/d/check', { tok: newPw.j.tok }), endLogin = await d('/d/login', { u: acc.u, p: pw2 }, '7.7.7.11');
    r = await req('/a/demo');
    ok(endChk.j.ok === false && endLogin.status === 403 && /خلصت/.test(endLogin.j.error) && r.j.rows[0].state === 'ended', 'المدة خلصت: يطلع وما يدخلش، وفي اللوحة «خلصت»', [endChk.j, endLogin.j]);
    r = await req('/a/demo', { body: { act: 'del', u: acc.u } });
    ok(r.j.ok && (await req('/a/demo')).j.rows.length === 0 && (await d('/d/login', { u: acc.u, p: pw2 }, '7.7.7.12')).status === 401, 'الحذف');
    const aud = (await req('/a/audit')).j.rows.map(x => x.what).join(' | ');
    ok(/حساب تجربة جديد/.test(aud) && /إيقاف/.test(aud) && /باسوورد جديد/.test(aud) && /حذف حساب تجربة/.test(aud) && !aud.includes(acc.pw) && !aud.includes(pw2), 'كل شي في سجل اللوحة، بلا الباسوورد', aud);

    console.log('\n== 2. موقع التجربة ==');
    execFileSync(process.execPath, [path.join(__dirname, 'build-demo.js')], { env: Object.assign({}, process.env, { KHW_PANEL: panel.url + '/', KHW_CONTACT: '' }), stdio: 'inherit' });
    const files = ['index.html', 'app.html', 'config.js', 'demo/shim.js', 'demo/gate.js', 'demo/seed.json', 'js/core.js', 'styles.css', 'icon.png', '_headers', 'robots.txt'];
    ok(files.every(f => fs.existsSync(path.join(OUT, f))), 'build/demo فيه كل الملفات', files.filter(f => !fs.existsSync(path.join(OUT, f))));
    const core = fs.readFileSync(path.join(OUT, 'js', 'core.js'), 'utf8'), seed = JSON.parse(fs.readFileSync(path.join(OUT, 'demo', 'seed.json'), 'utf8'));
    ok(/khwarizm: \{[^}]*isbnMulti: 1, net: 1 \}/.test(core) && !/khwarizm: \{[^}]*(devOpts|panel|ai|chatgpt)/.test(core), 'خوارزم في التجربة بلا خيارات المطور ولا اللوحة ولا المساعد ولا ChatGPT');
    ok(seed.books.length === 150 && seed.invoices.length > 100 && seed.meta.shopName === 'مكتبة تجريبية' && seed._demoEnd, 'بيانات تجريبية: 150 كتاب وفواتير آخر 5 أسابيع', { b: seed.books.length, i: seed.invoices.length });
    const app = fs.readFileSync(path.join(OUT, 'app.html'), 'utf8');
    ok(/data-edition="khwarizm"/.test(app) && !/<script src="js\//.test(app) && /demo\/gate\.js/.test(app), 'app.html: خوارزم، والملفات يحمّلها الباب بس');
    site = await serve(OUT);
    browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const errs = [];
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message)); page.on('dialog', x => x.accept().catch(() => { }));
    await page.goto(site.url + 'app.html');
    await page.waitForURL(/index\.html/, { timeout: 15000 });
    ok(await page.evaluate(() => !window.App), 'app.html بلا حساب ⇒ يرجع للدخول والمنظومة ما تحمّلتش');
    const acc2 = (await req('/a/demo', { body: { act: 'new', name: 'قرطاسية الأمل', days: 3 } })).j;
    await page.fill('#u', acc2.u); await page.fill('#p', 'غلط');
    await page.click('#go');
    await page.waitForFunction(() => document.getElementById('msg').textContent.length > 0);
    ok(/غلط/.test(await page.textContent('#msg')), 'شاشة الدخول: الغلط يبان بالعربي', await page.textContent('#msg'));
    await page.fill('#p', acc2.pw); await page.click('#go');
    await page.waitForURL(/app\.html/, { timeout: 15000 });
    await page.waitForFunction(() => window.App && App.S && App.S.meta && document.getElementById('view') && document.getElementById('view').children.length, null, { timeout: 30000 });
    await sleep(1500);
    let st = await page.evaluate(() => ({ books: App.S.books.length, inv: App.S.invoices.length, shop: App.S.meta.shopName, ed: document.body.getAttribute('data-edition'), title: document.title, dev: App.feat('devOpts'), ai: App.feat('ai'), bar: (document.getElementById('demoBar') || {}).textContent || '', last: App.S.invoices[0] && App.S.invoices[0].date }));
    const yest = new Date(Date.now() - 864e5); const ys = yest.getFullYear() + '-' + String(yest.getMonth() + 1).padStart(2, '0') + '-' + String(yest.getDate()).padStart(2, '0');
    ok(st.books === 150 && st.inv > 100 && st.shop === 'مكتبة تجريبية' && st.ed === 'khwarizm' && /خوارزم/.test(st.title), 'الدخول يفتح المنظومة ببيانات تجريبية', st);
    ok(st.last === ys, 'آخر فاتورة تجريبية تبان «امبارح»', st.last);
    ok(!st.dev && !st.ai && /باقي 3 أيام/.test(st.bar) && /1234/.test(st.bar), 'بلا خيارات المطور ولا المساعد، والشريط: باقي 3 أيام ورمز الأرباح', st);
    /* بيع من نقطة البيع: يدخل الفواتير وينحفظ في المتصفح */
    const sold = await page.evaluate(() => {
      const b = App.S.books.find(x => x.qty > 0 && x.barcode);
      return { id: b.id, qty: b.qty, barcode: b.barcode, n: App.S.invoices.length };
    });
    await page.evaluate(() => { location.hash = '#/pos'; });
    await page.waitForSelector('#scan', { timeout: 15000 });
    await sleep(500);
    const inp = await page.$('#scan');
    await inp.fill(sold.barcode); await inp.press('Enter'); await sleep(400);
    await page.evaluate(() => { window.print = () => { }; });
    await page.click('button:has-text("إتمام البيع")'); await sleep(600);
    await page.click('text=نقداً'); await sleep(1500);
    st = await page.evaluate(id => ({ n: App.S.invoices.length, qty: App.S.books.find(x => x.id === id).qty }), sold.id);
    ok(st.n === sold.n + 1 && st.qty === sold.qty - 1, 'بيع بالباركود من نقطة البيع: فاتورة جديدة والكمية نقصت', [sold, st]);
    await sleep(1500);
    await page.reload();
    await page.waitForFunction(() => window.App && App.S && App.S.invoices, null, { timeout: 30000 });
    await sleep(1000);
    st = await page.evaluate(id => ({ n: App.S.invoices.length, qty: App.S.books.find(x => x.id === id).qty }), sold.id);
    ok(st.n === sold.n + 1 && st.qty === sold.qty - 1, 'بعد تحديث الصفحة: البيع لازال (منحفظ في المتصفح)', st);
    ok(errs.length === 0, 'بلا أخطاء في الصفحة', errs);
    /* حساب ثاني على نفس المتصفح: بياناته من الأول، مش بيانات الأول */
    await page.evaluate(() => { localStorage.removeItem('khw.demo.tok'); });
    const acc3 = (await req('/a/demo', { body: { act: 'new', name: 'ثالث', days: 1 } })).j;
    await page.goto(site.url + 'index.html');
    await page.fill('#u', acc3.u); await page.fill('#p', acc3.pw); await page.click('#go');
    await page.waitForURL(/app\.html/); await page.waitForFunction(() => window.App && App.S && App.S.invoices, null, { timeout: 30000 }); await sleep(800);
    st = await page.evaluate(() => App.S.invoices.length);
    ok(st === sold.n, 'حساب ثاني على نفس المتصفح يبدا من البيانات التجريبية (كل حساب بياناته)', st);
    /* الإيقاف من اللوحة: الباب يتأكد كل 10 دقائق — نسرّعه */
    await req('/a/demo', { body: { act: 'off', u: acc3.u } });
    await page.reload();
    await page.waitForURL(/index\.html/, { timeout: 15000 });
    ok(/موقوف/.test(await page.textContent('#msg')), 'حساب موقوف من اللوحة ⇒ يرجع للدخول برسالة', await page.textContent('#msg'));

    console.log('\n== 3. صفحة اللوحة ==');
    const pctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await pctx.addCookies([{ name: 'kp', value: cookie.slice(3), url: panel.url }]);
    const pp = await pctx.newPage();
    const perrs = []; pp.on('pageerror', e => perrs.push(e.message)); pp.on('dialog', x => x.accept().catch(() => { }));
    await pp.goto(panel.url + '/');
    await pp.waitForSelector('#dmGo', { timeout: 15000 });
    await pp.fill('#dmName', 'مكتبة الفرقان'); await pp.fill('#dmDays', '10');
    await pp.click('#dmGo');
    await pp.waitForSelector('#dmCopy', { timeout: 10000 });
    const out = await pp.textContent('#dmOut'), rows = await pp.$$eval('#demoArea table tr', t => t.length);
    const wa = await pp.$eval('#dmOut a', a => decodeURIComponent(a.href));
    ok(/k\d{5}/.test(out) && rows >= 4 && /اليوزر: k\d{5}/.test(wa) && /الباسوورد: [a-z2-9]{8}/.test(wa) && /khw-demo\.example/.test(wa), 'من الصفحة: حساب جديد، ورسالة واتساب فيها الرابط واليوزر والباسوورد', { rows, wa });
    ok(perrs.length === 0, 'صفحة اللوحة بلا أخطاء', perrs);
    if (process.env.QI_SHOTS) { fs.mkdirSync(process.env.QI_SHOTS, { recursive: true }); await pp.screenshot({ path: path.join(process.env.QI_SHOTS, 'panel-demo.png'), fullPage: true }); }
  } catch (e) {
    fail++; console.log('  FAIL  ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    if (site) site.close();
    await panel.close();
  }
  console.log('\n' + pass + ' نجح، ' + fail + ' فشل');
  process.exit(fail ? 1 : 0);
})();
