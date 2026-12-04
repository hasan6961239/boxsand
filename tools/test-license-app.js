/* ============================================================
   test-license-app.js — «تراخيص خوارزم» (license-app/، قرار 0032)
   ------------------------------------------------------------
   تطبيق صاحب المنظومة على هاتفه: بلا ختم لا يصنع شيئاً؛ بعد لصق الختم يصنع لكل رقم ترخيص ومدة
   الكود نفسه الذي يقبله البرنامج (tools/engine.js licCode = src/License.cs، يجرّبه test-khwarizm على
   المحرك الحقيقي)، ويتحقق من كود، ورسالة واتساب فيها الكود ورقم الترخيص.
       node tools/test-license-app.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium, devices } = require('playwright-core');
const E = require('./engine');
const DIR = path.join(__dirname, '..', 'license-app');
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 400))); } };
const SEAL = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U';

(async () => {
  const srv = http.createServer((q, res) => {
    const u = new URL(q.url, 'http://x');
    const f = path.join(DIR, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.slice(1)));
    if (!f.startsWith(DIR) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html;charset=utf-8' : f.endsWith('.json') ? 'application/json' : 'image/png' });
    res.end(fs.readFileSync(f));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const errs = [];
  try {
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.goto(url);
    ok(await p.isVisible('#setup') && !(await p.isVisible('#make')), 'بلا ختم: «أول مرة: الختم السري» وحده');
    const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
    ok(!/[A-Z2-7]{32}/.test(html.replace(/ABCDEFGHIJKLMNOPQRSTUVWXYZ234567|0123456789ABCDEFGHJKMNPQRSTVWXYZ/g, '')), 'ولا ختم داخل الصفحة نفسها');
    await p.fill('#seal', 'not a seal'); await p.click('#sealSave');
    ok(/غير صحيح/.test(await p.textContent('#sealMsg')), 'ختم غلط مرفوض');
    await p.fill('#seal', SEAL.toLowerCase()); await p.click('#sealSave');
    ok(await p.isVisible('#make'), 'الختم حُفظ: شاشة «كود جديد»');
    const today = E.licDay(new Date());
    for (const [label, sel, n] of [['مدى الحياة', '[data-d="0"]', 0], ['7 أيام', '[data-d="7"]', 7], ['سنة', '[data-d="365"]', 365], ['45 يوماً', '[data-d="x"]', 45]]) {
      await p.fill('#no', '١٢٣٤-٥٦٧٨'); await p.fill('#lib', 'مكتبة النصر (تجربة)'); await p.fill('#tel', '091-234-5678');
      await p.click(sel);
      if (n === 45) await p.fill('#days', '45');
      await p.click('#go'); await p.waitForTimeout(300);
      const got = (await p.textContent('#code')).trim(), want = E.licCode(SEAL, '12345678', n ? today + n : 0);
      ok(got === want, label + ': الكود ' + got + ' هو نفسه الذي يقبله البرنامج', [got, want]);
      const wa = decodeURIComponent(await p.getAttribute('#wa', 'href'));
      ok(wa.startsWith('https://wa.me/218912345678?text=') && wa.includes(got) && wa.includes('1234-5678'), label + ': رسالة واتساب للمكتبة فيها الكود ورقم الترخيص', wa.slice(0, 160));
    }
    await p.fill('#no', '1234'); await p.click('#go');
    ok(/8 أرقام/.test(await p.textContent('#msg')), 'رقم ترخيص ناقص مرفوض');
    await p.click('#more summary');
    await p.fill('#vNo', '12345678'); await p.fill('#vCode', E.licCode(SEAL, '12345678', today + 7).toLowerCase()); await p.click('#vGo'); await p.waitForTimeout(200);
    ok(/صحيح/.test(await p.textContent('#vMsg')), 'تحقّق: كود صحيح');
    await p.fill('#vNo', '12345679'); await p.click('#vGo'); await p.waitForTimeout(200);
    ok(/مش لرقم الترخيص/.test(await p.textContent('#vMsg')), 'تحقّق: الكود نفسه لرقم آخر مرفوض');
    await p.reload();
    ok(await p.isVisible('#make') && (await p.locator('#hist li').count()) === 4, 'بعد إعادة الفتح: الختم باقٍ، وآخر الأكواد (4)');
    ok(errs.length === 0, 'بلا أخطاء في الصفحة', errs);
    await ctx.close();
  } catch (e) { fail++; console.log('  FAIL  خطأ: ' + String(e && e.message).split('\n')[0]); }
  finally {
    console.log('\n' + '='.repeat(50) + '\n  نجح: ' + pass + '    فشل: ' + fail + '\n' + '='.repeat(50));
    await browser.close().catch(() => { }); srv.close();
    process.exit(fail ? 1 : 0);
  }
})();
