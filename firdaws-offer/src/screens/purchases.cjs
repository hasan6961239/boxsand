const { money, num, kg, icon, desktop, mono, ltr, thumb, pill, int } = require('../lib/ui.cjs');
const ln = (n, u, q, p) => `<tr><td class="b">${n}</td><td class="muted">${u}</td><td class="n"><span class="num">${q}</span></td><td class="n">${num(p)}</td><td class="n b">${num(q * p)}</td><td class="muted" style="width:34px">${icon('x', 15)}</td></tr>`;
const stock = (n, q, u, pct, min, cls = 'g', tag = '') => `<div class="mat"><div class="row spread"><span class="b" style="font-size:13.5px">${n}${tag}</span><span><span class="num b" style="font-size:14px">${q}</span> <span class="muted" style="font-size:12px">${u}</span></span></div>
  <div class="row gap8" style="margin-top:6px"><span class="meter ${cls} grow"><i style="width:${pct}%"></i></span><span class="muted" style="font-size:11px;width:92px;text-align:left">حد التنبيه <span class="num">${min}</span></span></div></div>`;
const body = `<div class="g2" style="grid-template-columns:minmax(0,1fr) 338px">
<div class="card col">
  <div class="card-h"><h2>فاتورة مشتريات جديدة</h2>${mono('P-0412')}<span style="margin-inline-start:auto" class="seg"><span class="on">فاتورة جديدة</span><span>الفواتير السابقة</span><span>الموردون</span></span></div>
  <div class="card-b row gap10" style="border-bottom:1px solid var(--line)">
    <div class="field" style="flex:1.6;min-width:0"><label>المورّد</label><div class="inp sel">شركة النسيم للمواد الغذائية${icon('chevD', 16)}</div></div>
    <div class="field" style="flex:1;min-width:0"><label>رقم فاتورة المورّد</label><div class="inp">${mono('7741')}</div></div>
    <div class="field" style="flex:1;min-width:0"><label>التاريخ</label><div class="inp">${icon('calendar', 16)}${ltr('06/12/2026')}</div></div>
    <div class="field" style="min-width:0"><label>الدفع</label><div class="seg"><span>نقدي</span><span class="on">آجل</span></div></div>
  </div>
  <table class="t">
    <tr><th>المادة</th><th>الوحدة</th><th class="n">الكمية</th><th class="n">سعر الوحدة</th><th class="n">الإجمالي</th><th></th></tr>
    ${ln('سكر', 'شوال 50 كغ', 10, 210)}
    ${ln('طحين (دقيق فاخر)', 'شوال 50 كغ', 12, 165)}
    ${ln('سميد', 'شوال 25 كغ', 6, 120)}
    ${ln('زبدة', 'كرتون 10 كغ', 4, 480)}
    ${ln('لوز مقشّر', 'كيلو', 15, 78)}
    <tr><td colspan="6" style="height:44px"><span class="row gap8" style="color:var(--pistD);font-weight:600;font-size:13px">${icon('plus', 16)}إضافة مادة<span class="muted" style="font-weight:400">— اكتب الاسم أو اختر من المواد</span></span></td></tr>
  </table>
  <div style="flex:1"></div>
  <div class="row nowrap" style="padding:14px 16px;border-top:1px solid var(--line);background:var(--surface2);border-radius:0 0 14px 14px;gap:20px;align-items:flex-end">
    <div><div class="muted" style="font-size:12px">إجمالي الفاتورة</div><div class="bb" style="font-size:24px;line-height:1.25">${money(7890)}</div></div>
    <div><div class="muted" style="font-size:12px">المدفوع الآن</div><div class="b" style="font-size:16px;line-height:1.6">${num(5000)}</div></div>
    <div><div class="muted" style="font-size:12px">الباقي على المحل</div><div class="b" style="font-size:16px;line-height:1.6;color:var(--pomD)">${num(2890)}</div></div>
    <span style="flex:1"></span>
    <span class="btn pri lg">${icon('check', 19)}حفظ وإضافة للمخزن</span>
  </div>
</div>
<div class="card col">
  <div class="card-h"><h2>مخزون المواد الخام</h2><span class="hint" style="margin-inline-start:auto">${pill('2 منخفضة', 'r', true)}</span></div>
  <div style="padding:2px 16px" class="grow">
    ${stock('سكر', 620, 'كغ', 78, 150)}
    ${stock('طحين', 840, 'كغ', 84, 200)}
    ${stock('سميد', 230, 'كغ', 58, 100)}
    ${stock('زبدة', 46, 'كغ', 46, 20)}
    ${stock('لوز مقشّر', 9, 'كغ', 12, 15, 'r', ' ' + pill('منخفض', 'r'))}
    ${stock('فستق حلبي', 6, 'كغ', 15, 8, 'r', ' ' + pill('منخفض', 'r'))}
    ${stock('بيض', 38, 'طبق', 63, 15)}
    ${stock('كاكاو', 12, 'كغ', 40, 5, 'h')}
  </div>
  <div style="padding:10px 16px 14px" class="row gap8"><span class="btn grow">${icon('arrowUp', 16)}صرف للمصنع</span><span class="btn grow">${icon('layers', 16)}جرد</span></div>
</div></div>`;
const css = `.mat{padding:10px 0;border-bottom:1px solid var(--line)}.mat:last-child{border-bottom:0}`;
module.exports = [{ id: 'pc-purchases', w: 1280, h: 800, html: desktop({ active: 'purchases', title: 'المشتريات', sub: 'فواتير السكر والطحين والسميد… تدخل المخزن مباشرة', body, css, user: ['مصطفى', 'مدير المحل'] }) }];
