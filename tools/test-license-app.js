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
    res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html;charset=utf-8' : f.endsWith('.json') ? 'application/json' : f.endsWith('.js') ? 'text/javascript' : 'image/png' });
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
    const dialogs = [], plan = [];
    p.on('dialog', d => { dialogs.push(d.message()); (plan.length && plan.shift() === 'dismiss' ? d.dismiss() : d.accept()).catch(() => { }); });
    await p.goto(url);
    ok(await p.isVisible('#setup') && !(await p.isVisible('#make')), 'بلا ختم: «أول مرة: الختم السري» وحده');
    const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
    ok(!/[A-Z2-7]{32}/.test(html.replace(/ABCDEFGHIJKLMNOPQRSTUVWXYZ234567|0123456789ABCDEFGHJKMNPQRSTVWXYZ/g, '')), 'ولا ختم داخل الصفحة نفسها');
    await p.fill('#seal', 'not a seal'); await p.click('#sealSave');
    ok(/غير صحيح/.test(await p.textContent('#sealMsg')), 'ختم غلط مرفوض');
    await p.fill('#seal', SEAL.toLowerCase()); await p.click('#sealSave');
    ok(await p.isVisible('#make'), 'الختم حُفظ: شاشة «كود جديد»');
    const today = E.licDay(new Date());
    ok(!(await p.$('#dur button.on')), 'لا مدة مختارة في البداية');
    await p.fill('#no', '12345678'); await p.click('#go');
    ok(/اختار المدة/.test(await p.textContent('#msg')) && !(await p.isVisible('#out')), 'بلا مدة: «اختار المدة» ولا كود');
    for (const [label, sel, n] of [['مدى الحياة', '[data-d="0"]', 0], ['7 أيام', '[data-d="7"]', 7], ['سنة', '[data-d="365"]', 365], ['45 يوماً', '[data-d="x"]', 45]]) {
      await p.fill('#no', '١٢٣٤-٥٦٧٨'); await p.fill('#lib', 'مكتبة النصر (تجربة)'); await p.fill('#tel', '091-234-5678');
      await p.click(sel);
      if (n === 45) await p.fill('#days', '45');
      await p.click('#go'); await p.waitForTimeout(300);
      /* N يوماً كاملة بعد يوم الإصدار: آخر يوم today + N، والكود يحمل يوم القفل today + N + 1 */
      const got = (await p.textContent('#code')).trim(), want = E.licCode(SEAL, '12345678', n ? today + n + 1 : 0);
      ok(got === want, label + ': الكود ' + got + ' هو نفسه الذي يقبله البرنامج', [got, want]);
      if (n === 0) ok(dialogs.some(m => /مدى الحياة/.test(m)), 'مدى الحياة يُسأل عنه قبل أن يُصنع');
      const wa = decodeURIComponent(await p.getAttribute('#wa', 'href'));
      ok(wa.startsWith('https://wa.me/218912345678?text=') && wa.includes(got) && wa.includes('1234-5678'), label + ': رسالة واتساب للمكتبة فيها الكود ورقم الترخيص', wa.slice(0, 160));
    }
    /* تجديد قبل النهاية: اشتراكهم الحالي ينتهي بعد 3 أيام، وشهر جديد يبدأ بعده */
    const iso = d => new Date(Date.UTC(2026, 0, 1) + d * 864e5).toISOString().slice(0, 10);
    await p.fill('#no', '12345678'); await p.click('[data-d="30"]'); await p.fill('#from', iso(today + 3));
    await p.click('#go'); await p.waitForTimeout(300);
    const early = (await p.textContent('#code')).trim();
    ok(early === E.licCode(SEAL, '12345678', today + 3 + 30 + 1) && (await p.textContent('#outInfo')).includes(iso(today + 33)),
      'تجديد قبل النهاية: الشهر يبدأ بعد آخر يوم في الاشتراك الحالي', [early, await p.textContent('#outInfo')]);
    await p.fill('#from', '');
    await p.fill('#no', '1234'); await p.click('#go');
    ok(/8 أرقام/.test(await p.textContent('#msg')), 'رقم ترخيص ناقص مرفوض');
    await p.click('#more summary');
    await p.fill('#vNo', '12345678'); await p.fill('#vCode', E.licCode(SEAL, '12345678', today + 7).toLowerCase()); await p.click('#vGo'); await p.waitForTimeout(200);
    ok(/صحيح/.test(await p.textContent('#vMsg')), 'تحقّق: كود صحيح');
    await p.fill('#vNo', '12345679'); await p.click('#vGo'); await p.waitForTimeout(200);
    ok(/مش لرقم الترخيص/.test(await p.textContent('#vMsg')), 'تحقّق: الكود نفسه لرقم آخر مرفوض');
    await p.reload();
    ok(await p.isVisible('#make') && (await p.locator('#hist li').count()) === 5, 'بعد إعادة الفتح: الختم باقٍ، وآخر الأكواد (5)');
    /* رقم صنعنا له أكواداً: «اشتراكهم الحالي ينتهي» يُملأ وحده بأبعد آخر يوم بينها (المنظومة تأخذ الأحسن: السنة)،
       والتجديد يبدأ بعده */
    await p.fill('#no', '1234-5678'); await p.dispatchEvent('#no', 'change');
    ok(await p.inputValue('#from') === iso(today + 365), 'رقم معروف: آخر يوم في اشتراكهم يُملأ من آخر الأكواد', await p.inputValue('#from'));
    /* حرف يُصحَّح في الطريق لنفس الرقم لا يمسح التاريخ */
    await p.focus('#no'); await p.press('#no', 'End'); await p.press('#no', 'Backspace'); await p.type('#no', '8');
    ok(await p.inputValue('#from') === iso(today + 365), 'تصحيح حرف في نفس الرقم: التاريخ باقٍ', await p.inputValue('#from'));
    /* مكتبة أخرى بعدها: تاريخ المكتبة الأولى لا يُطبَّق عليها بلا سؤال، و«لا» تمسحه بلا كود */
    await p.fill('#no', '8765-4321'); await p.click('[data-d="7"]');
    let code0 = (await p.textContent('#code')).trim(), nd = dialogs.length;
    plan.push('dismiss'); await p.click('#go'); await p.waitForTimeout(300);
    ok(dialogs.length === nd + 1 && dialogs[nd].includes('1234-5678') && dialogs[nd].includes('8765-4321') && await p.inputValue('#from') === '' &&
      (await p.textContent('#code')).trim() === code0 && /مُسح/.test(await p.textContent('#msg')),
      'رقم آخر: تاريخ رقم 1234-5678 يُسأل عنه، و«لا» تمسحه ولا كود', [dialogs.slice(nd), await p.inputValue('#from'), await p.textContent('#msg')]);
    await p.click('#go'); await p.waitForTimeout(300);
    ok((await p.textContent('#code')).trim() === E.licCode(SEAL, '87654321', today + 7 + 1), 'ورقم آخر بعد رقم معروف: 7 أيام من اليوم لا من تاريخ المكتبة الأولى');
    /* رقم كُتب غلط وصُحّح بعد كتابة التاريخ: يُسأل، و«نعم» تبقي التاريخ */
    await p.fill('#no', '1111-2223'); await p.fill('#from', iso(today + 10));
    await p.focus('#no'); await p.press('#no', 'End'); await p.press('#no', 'Backspace'); await p.type('#no', '2'); await p.dispatchEvent('#no', 'change');
    ok(await p.inputValue('#from') === iso(today + 10), 'تصحيح الرقم بعد التاريخ: التاريخ لا يُمسح ولا يُملأ فوقه', await p.inputValue('#from'));
    await p.click('[data-d="30"]'); nd = dialogs.length;
    plan.push('accept'); await p.click('#go'); await p.waitForTimeout(300);
    ok(dialogs.length === nd + 1 && dialogs[nd].includes('1111-2223') && (await p.textContent('#code')).trim() === E.licCode(SEAL, '11112222', today + 10 + 30 + 1),
      'وعند «اصنع الكود»: يُسأل، و«نعم» تبدأ الشهر بعد التاريخ المكتوب', dialogs.slice(nd));
    /* تاريخ أعاده المتصفح وحده (بلا رقم): لا يتبع الرقم التالي بلا سؤال */
    ok(await p.getAttribute('#from', 'autocomplete') === 'off' && await p.getAttribute('#days', 'autocomplete') === 'off', 'المتصفح لا يحفظ التاريخ ولا عدد الأيام');
    await p.fill('#from', ''); await p.fill('#no', '');
    await p.evaluate(d => { document.getElementById('from').value = d; }, iso(today + 5));
    await p.fill('#no', '2222-3333'); await p.dispatchEvent('#no', 'change'); await p.click('[data-d="7"]');
    code0 = (await p.textContent('#code')).trim(); nd = dialogs.length;
    plan.push('dismiss'); await p.click('#go'); await p.waitForTimeout(300);
    ok(dialogs.length === nd + 1 && /قبل كتابة هذا الرقم/.test(dialogs[nd]) && await p.inputValue('#from') === '' && (await p.textContent('#code')).trim() === code0,
      'تاريخ بلا رقم: يُسأل عنه، و«لا» تمسحه ولا كود', dialogs.slice(nd));
    /* تاريخ كُتب قبل الرقم: يتبع الرقم بلا سؤال */
    await p.fill('#no', ''); await p.fill('#from', iso(today + 4)); await p.fill('#no', '3333-4444'); await p.click('[data-d="30"]');
    nd = dialogs.length; await p.click('#go'); await p.waitForTimeout(300);
    ok(dialogs.length === nd && (await p.textContent('#code')).trim() === E.licCode(SEAL, '33334444', today + 4 + 30 + 1), 'تاريخ كُتب قبل الرقم: يتبعه بلا سؤال', dialogs.slice(nd));
    /* بلا إنترنت بعد أول مرة */
    await p.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true));
    await ctx.setOffline(true);
    await p.reload().catch(() => { });
    ok(await p.isVisible('#make').catch(() => false), 'بلا إنترنت: الصفحة تفتح وتصنع (من نسخة الهاتف)');
    await ctx.setOffline(false);
    await p.click('#more details:last-child summary'); await p.click('#forget');
    ok(await p.isVisible('#setup') && !(await p.isVisible('#histBox')) && await p.evaluate(() => localStorage.getItem('khw.hist') === null && localStorage.getItem('khw.seal') === null),
      'مسح الختم يمسح آخر الأكواد معه');
    ok(errs.length === 0, 'بلا أخطاء في الصفحة', errs);
    await ctx.close();
  } catch (e) { fail++; console.log('  FAIL  خطأ: ' + String(e && e.message).split('\n')[0]); }
  finally {
    console.log('\n' + '='.repeat(50) + '\n  نجح: ' + pass + '    فشل: ' + fail + '\n' + '='.repeat(50));
    await browser.close().catch(() => { }); srv.close();
    process.exit(fail ? 1 : 0);
  }
})();
