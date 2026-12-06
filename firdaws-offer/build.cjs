// يبني الشاشات (HTML + صور) ثم ملف العرض PDF
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { buildFonts } = require('./src/lib/fonts.cjs');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'out');
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const noPdf = process.argv.includes('--no-pdf');

(async () => {
  for (const d of ['assets', 'screens', 'png']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  buildFonts(ROOT, path.join(OUT, 'assets'));
  fs.copyFileSync(path.join(ROOT, 'src/assets/app.css'), path.join(OUT, 'assets/app.css'));

  const screens = fs.readdirSync(path.join(ROOT, 'src/screens')).filter(f => f.endsWith('.cjs')).sort()
    .flatMap(f => require(path.join(ROOT, 'src/screens', f)));
  const browser = await chromium.launch();
  for (const s of screens) {
    fs.writeFileSync(path.join(OUT, 'screens', s.id + '.html'), s.html);
    if (only.length && !only.some(o => s.id.startsWith(o))) continue;
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
    const errs = [];
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto('file://' + path.join(OUT, 'screens', s.id + '.html'));
    await page.evaluate(() => document.fonts.ready);
    // فحص: هل فيه عنصر خارج حدود الشاشة؟
    const over = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        // خارج الشاشة
        if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < -1) { bad.push('خارج الشاشة: ' + el.tagName + '.' + el.className + ' «' + (el.textContent || '').trim().slice(0, 24) + '»'); continue; }
        const box = el.parentElement && el.parentElement.closest('.card,.modal,.tile,.bx,.st-box,.label,.phc');
        if (box && box !== el && !el.matches('.inbox, .modal .check')) { const br = box.getBoundingClientRect(); if (r.left < br.left - 1 || r.right > br.right + 1 || r.bottom > br.bottom + 1) { bad.push('يخرج عن بطاقته: ' + el.tagName + '.' + el.className + ' «' + (el.textContent || '').trim().slice(0, 24) + '»'); continue; } }
        // مقصوص داخل حاوية تخفي الزائد
        let p = el.parentElement;
        while (p && p !== document.body) {
          const cs = getComputedStyle(p);
          if (cs.overflow !== 'visible') { const pr = p.getBoundingClientRect(); if (r.left < pr.left - 1 || r.right > pr.right + 1 || r.bottom > pr.bottom + 1 || r.top < pr.top - 1) bad.push('مقصوص: ' + el.tagName + '.' + el.className + ' «' + (el.textContent || '').trim().slice(0, 24) + '» داخل .' + p.className); break; }
          p = p.parentElement;
        }
      }
      return bad.slice(0, 6);
    });
    await page.screenshot({ path: path.join(OUT, 'png', s.id + '.png') });
    console.log(`${s.id} ${s.w}x${s.h}` + (over.length ? '\n   !! ' + over.join('\n   !! ') : '') + (errs.length ? '\n   !! ' + errs.join(' | ') : ''));
    await page.close();
  }
  if (!noPdf && fs.existsSync(path.join(ROOT, 'src/offer.cjs'))) {
    const { buildOffer } = require('./src/offer.cjs');
    await buildOffer({ browser, ROOT, OUT, screens });
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
