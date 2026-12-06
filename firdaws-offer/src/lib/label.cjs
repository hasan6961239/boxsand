// ملصق الصندوق — يطبع من جهاز التجهيز ويقرأه الكاشير
const { fmt, barcode, markMono } = require('./ui.cjs');
const BOX148 = {
  no: '0148', code: '261206100148', station: 1, emp: 'سالم', time: '18:41', date: '06/12/2026',
  lines: [
    { n: 'تشيز كيك فراولة', q: '× 2', t: 20 },
    { n: 'كيكة شوكولاتة', q: '× 1', t: 9 },
    { n: 'بقلاوة لوز', q: '0.385 كغ', t: 32.725 },
  ],
};
function label(b = BOX148) {
  const total = b.lines.reduce((s, l) => s + l.t, 0);
  return `<div class="label">
  <div class="lh"><div class="m">${markMono()}</div><div class="n">الفردوس</div><div class="bx">صندوق رقم<b>#${b.no}</b></div></div>
  <table>${b.lines.map(l => `<tr><td>${l.n}</td><td class="q"><span class="ltr">${l.q.replace('كغ', '</span> كغ<span>')}</span></td><td class="p"><span class="num">${fmt(l.t)}</span></td></tr>`).join('')}</table>
  <div class="lt"><span>الإجمالي</span><span><span class="num v">${fmt(total)}</span> د.ل</span></div>
  <div class="bc">${barcode(b.code)}</div><div class="bcn">${b.code}</div>
  <div class="lf"><span>جهّزه: ${b.emp} · جهاز ${b.station}</span><span class="ltr">${b.date} ${b.time}</span></div>
</div>`;
}
module.exports = { label, BOX148 };
