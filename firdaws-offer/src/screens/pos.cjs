const { money, num, kg, icon, desktop, mono, ltr, thumb, pill, avatar } = require('../lib/ui.cjs');
const D = require('../lib/data.cjs');

const line = (t, n, q, p, tot, tag = '') => `<tr><td style="width:46px;padding-inline-end:0">${t}</td><td><span class="b">${n}</span>${tag}</td><td class="n">${q}</td><td class="n muted">${p}</td><td class="n b">${num(tot)}</td></tr>`;
const group = (no, who, sub, rows) => `<div class="bx">
  <div class="bx-h">${icon('box', 18)}<span class="b">صندوق ${mono('#' + no)}</span><span class="muted">${who}</span><span style="margin-inline-start:auto" class="b">${num(sub)}</span><span class="rm">${icon('x', 15)}</span></div>
  <table class="t">${rows}</table></div>`;

const body = `<div class="pos">
<section class="col gap12" style="min-height:0">
  <div class="card scanbar">
    <div class="inp focus" style="height:50px;flex:1;min-width:0;border-radius:12px;font-size:15px">${icon('barcode', 24)}<span class="faint nowrap">امسح باركود الصندوق…</span><span class="suf row gap6">${pill('تمت القراءة', 'g', true)}${mono('261206100148')}</span></div>
    <span class="btn lg">${icon('plus', 18)}صنف يدوي</span>
  </div>
  <div class="card col grow" style="min-height:0">
    <div class="card-h"><h2>فاتورة ${mono('#2231')}</h2>${pill('صندوقان · 5 أصناف', 'h')}<span style="margin-inline-start:auto" class="hint row gap6">${icon('user', 16)}زبون نقدي</span></div>
    <div class="inv">
      <table class="t hdr"><tr><th style="width:46px"></th><th>الصنف</th><th class="n">الكمية / الوزن</th><th class="n">السعر</th><th class="n">الإجمالي</th></tr></table>
      ${group('0148', 'جهّزه سالم · جهاز التجهيز 1 · ' + ltr('18:41'), 61.725,
        line(thumb('slice-cheese'), 'تشيز كيك فراولة', '<span class="num">2</span> قطعة', num(10), 20) +
        line(thumb('slice-choc'), 'كيكة شوكولاتة', '<span class="num">1</span> قطعة', num(9), 9) +
        line(thumb('baklava'), 'بقلاوة لوز', kg(0.385), num(85) + ' للكيلو', 32.725))}
      ${group('0147', 'جهّزته مريم · جهاز التجهيز 2 · ' + ltr('18:39'), 120,
        line(thumb('torta'), 'تورتة شوكولاتة — وسط', '<span class="num">1</span> كاملة', num(120), 120))}
      <div class="bx"><table class="t">${line(thumb('candle'), 'شموع عيد ميلاد', '<span class="num">1</span> علبة', num(3), 3, ' ' + pill('صنف يدوي', ''))}</table></div>
    </div>
    <div class="fkeys">
      ${[['F2', 'تعليق', 'pause'], ['F4', 'مرتجع', 'undo'], ['F6', 'خصم', 'tag'], ['F8', 'فتح الدرج', 'drawer'], ['F9', 'فاتورة جديدة', 'plus']].map(([k, t, ic]) => `<span class="btn">${icon(ic, 17)}${t}<span class="kbd">${k}</span></span>`).join('')}
    </div>
  </div>
</section>
<aside class="col gap12" style="min-height:0">
  <div class="card pay">
    <div class="row spread" style="font-size:13px"><span class="muted">المجموع</span>${num(184.725)}</div>
    <div class="row spread" style="font-size:13px;margin-top:5px"><span class="muted">الخصم</span>${num(0)}</div>
    <div class="row spread total"><span>الإجمالي</span><span class="v">${money(184.725)}</span></div>
    <div class="seg" style="width:100%;margin-top:12px">${[['cash', 'نقدي', 1], ['card', 'بطاقة', 0], ['transfer', 'تحويل', 0]].map(([ic, t, on]) => `<span class="${on ? 'on' : ''}" style="flex:1;justify-content:center;height:38px">${icon(ic, 17)}${t}</span>`).join('')}</div>
    <div class="row gap10" style="margin-top:12px"><div class="field grow"><label>المدفوع</label><div class="inp" style="height:46px;font-size:19px;font-weight:700;justify-content:flex-end">${num(200)}</div></div>
      <div class="field grow"><label>الباقي للزبون</label><div class="inp" style="height:46px;font-size:19px;font-weight:700;justify-content:flex-end;background:var(--pistLL);border-color:#CFE0AE;color:var(--pistD)">${num(15.275)}</div></div></div>
    <div class="row gap6" style="margin-top:8px">${[185, 190, 200, 250].map(v => `<span class="btn sm grow ${v === 200 ? 'dark' : ''}"><span class="num">${v}</span></span>`).join('')}</div>
    <div class="paybtn">${icon('check', 24)}دفع وطباعة الفاتورة<span class="kbd" style="font-size:12px">F12</span></div>
  </div>
  <div class="card col grow" style="min-height:0">
    <div class="card-h" style="padding:11px 14px"><h2>صناديق بانتظار الدفع</h2><span class="hint" style="margin-inline-start:auto">طُبع ملصقها ولم تُدفع</span></div>
    <div style="padding:2px 14px">
      ${[['0149', 'سالم · جهاز 1', 'الآن', 27.5, ''], ['0146', 'مريم · جهاز 2', 'منذ 4 د', 47.5, ''], ['0141', 'سالم · جهاز 1', 'منذ 26 د', 18, 'late']].map(([no, who, t, v, late]) => `<div class="wait">
        <span class="b" style="font-size:14px">${mono('#' + no)}</span><div class="grow"><div style="font-size:12px" class="muted">${who}</div></div>
        ${late ? pill(t, 'r', true) : `<span class="muted" style="font-size:12px">${t}</span>`}<span class="b" style="width:62px;text-align:left">${num(v)}</span></div>`).join('')}
    </div>
  </div>
</aside></div>`;

const css = `
.pos{display:grid;grid-template-columns:minmax(0,1fr) 336px;gap:14px;height:100%}
.pos>*{min-width:0}
.scanbar{display:flex;gap:10px;padding:10px}
.inv{flex:1;min-height:0;padding:0 0 4px;overflow:hidden}
.inv table.t.hdr th{background:transparent}
.bx{margin:10px 14px 0;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.bx-h{display:flex;align-items:center;gap:9px;padding:8px 12px;background:var(--surface2);border-bottom:1px solid var(--line);font-size:13px;color:var(--ink)}
.bx-h .muted{font-size:12px}
.bx-h .rm{width:24px;height:24px;border-radius:7px;display:grid;place-items:center;color:var(--muted);border:1px solid var(--line);background:var(--surface)}
.bx table.t td{height:42px}
.bx table.t td:nth-child(3){width:150px}.bx table.t td:nth-child(4){width:120px}.bx table.t td:nth-child(5){width:110px}
.inv table.t.hdr th:nth-child(3){width:164px}.inv table.t.hdr th:nth-child(4){width:120px}.inv table.t.hdr th:nth-child(5){width:124px}
.inv table.t.hdr{margin:0;border-bottom:1px solid var(--line)}
.inv table.t.hdr th{border-bottom:0;padding-inline:26px}
.fkeys{display:flex;gap:8px;padding:10px 14px;border-top:1px solid var(--line);background:var(--surface2);border-radius:0 0 14px 14px}
.fkeys .btn{flex:1;min-width:0;font-size:12.5px;padding:0 6px;gap:6px}
.pay{padding:16px}
.pay .total{margin-top:10px;padding-top:10px;border-top:1px dashed var(--line2);align-items:baseline;font-weight:700;font-size:15px}
.pay .total .v{font-size:34px;letter-spacing:-.02em;line-height:1.1}
.paybtn{margin-top:12px;height:58px;border-radius:14px;background:var(--pist);color:#fff;font-weight:700;font-size:17px;display:flex;align-items:center;justify-content:center;gap:10px}
.wait{display:flex;align-items:center;gap:10px;height:44px;border-bottom:1px solid var(--line)}
.wait:last-child{border-bottom:0}
`;
module.exports = [{ id: 'pc-pos', w: 1280, h: 800, html: desktop({ active: 'pos', title: 'نقطة البيع', sub: 'الوردية المسائية · درج النقدية مفتوح منذ ' + ltr('14:00'), body, css }) }];
