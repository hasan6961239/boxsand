const { money, num, kg, icon, desktop, mono, ltr, thumb, pill, avatar } = require('../lib/ui.cjs');
const D = require('../lib/data.cjs');
const stat = (l, v, d, ic) => `<div class="card stat"><div class="l">${icon(ic, 16)}${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`;
const batch = (t, th, n, q, exp, left, pct, who, cls = '') => `<tr><td class="muted">${ltr(t)}</td><td style="width:46px;padding-inline:0">${th}</td><td class="b">${n}</td><td class="n">${q}</td><td class="n">${exp}</td>
  <td style="width:150px"><div class="row gap8"><span class="meter ${cls} grow"><i style="width:${pct}%"></i></span><span style="width:58px;text-align:left;font-size:12.5px">${left}</span></div></td><td class="muted">${who}</td></tr>`;
const body = `<div class="col gap12" style="height:100%;min-height:0">
<div class="stats">
  ${stat('أصناف أُنتجت اليوم', '<span class="num">23</span>', 'في 31 دفعة', 'oven')}
  ${stat('إنتاج بالقطعة', '<span class="num">412</span><span class="cur">قطعة</span>', '<span class="up">+38</span> عن أمس', 'cake')}
  ${stat('إنتاج بالوزن', '<span class="num">38.5</span><span class="cur">كغ</span>', 'بقلاوة، مقروض، غريبة…', 'scale')}
  ${stat('تنتهي صلاحيتها غداً', '<span class="num">7</span><span class="cur">أصناف</span>', '<span style="color:#7A4E0C;font-weight:600">راجعها قبل نهاية اليوم</span>', 'clock')}
</div>
<div class="card">
  <div class="card-h"><h2>تسجيل إنتاج جديد</h2><span class="hint">ما يخرج من المصنع يدخل الفترينة ويُحسب له تاريخ الانتهاء تلقائياً</span></div>
  <div class="card-b row gap10" style="align-items:flex-end">
    <div class="field" style="flex:1.5;min-width:0"><label>الصنف</label><div class="inp sel focus"><span class="row gap8">${thumb('slice-lotus')}كيكة لوتس</span>${icon('chevD', 16)}</div></div>
    <div class="field" style="flex:.8;min-width:0"><label>الكمية</label><div class="inp"><span class="num b">24</span><span class="suf">قطعة</span></div></div>
    <div class="field" style="flex:1;min-width:0"><label>تاريخ الإنتاج</label><div class="inp">${icon('calendar', 16)}اليوم ${ltr('06/12')}</div></div>
    <div class="field" style="flex:1.25;min-width:0"><label>الصلاحية</label><div class="inp" style="background:var(--surface2)"><span class="num">3</span> أيام<span class="suf">ينتهي ${ltr('09/12')}</span></div></div>
    <div class="field" style="flex:1;min-width:0"><label>المسؤول</label><div class="inp sel">يوسف${icon('chevD', 16)}</div></div>
    <span class="btn pri" style="height:38px">${icon('plus', 18)}إضافة للفترينة</span>
  </div>
</div>
<div class="g2 grow" style="grid-template-columns:minmax(0,1fr) 296px;height:auto">
  <div class="card col">
    <div class="card-h"><h2>دفعات اليوم</h2>${pill('الأحد 6 ديسمبر', '')}<span style="margin-inline-start:auto" class="btn sm">${icon('download', 15)}تصدير</span></div>
    <table class="t">
      <tr><th>الوقت</th><th style="width:46px"></th><th>الصنف</th><th class="n">الكمية المنتجة</th><th class="n">ينتهي في</th><th>المتبقي في الفترينة</th><th>المسؤول</th></tr>
      ${batch('17:40', thumb('slice-lotus'), 'كيكة لوتس', '<span class="num">24</span> قطعة', ltr('09/12'), '<span class="num">24</span>', 100, 'يوسف', 'g')}
      ${batch('15:10', thumb('baklava'), 'بقلاوة لوز', kg(8), ltr('27/12'), kg(6.4).replace('6.400', '6.4'), 80, 'عبدالله', 'g')}
      ${batch('13:30', thumb('eclair'), 'إكلير شوكولاتة', '<span class="num">36</span> قطعة', ltr('08/12'), '<span class="num">17</span>', 47, 'خديجة', 'g')}
      ${batch('11:45', thumb('torta'), 'تورتة شوكولاتة — وسط', '<span class="num">6</span> كاملة', ltr('10/12'), '<span class="num">3</span>', 50, 'يوسف', 'g')}
      ${batch('10:20', thumb('slice-cheese'), 'تشيز كيك فراولة', '<span class="num">30</span> قطعة', ltr('09/12'), '<span class="num">9</span>', 30, 'خديجة', 'h')}
      ${batch('09:05', thumb('makroudh'), 'مقروض', kg(12), ltr('05/01'), kg(9.5).replace('9.500', '9.5'), 79, 'عبدالله', 'g')}
      ${batch('08:15', thumb('slice-pist'), 'كيكة فستق', '<span class="num">16</span> قطعة', ltr('09/12'), '<span class="num">2</span>', 12, 'يوسف', 'r')}
    </table>
  </div>
  <div class="card col">
    <div class="card-h"><h2>ينتهي قريباً</h2><span class="hint" style="margin-inline-start:auto">من دفعات سابقة</span></div>
    <div style="padding:2px 14px" class="grow">
      ${[['slice-cheese', 'تشيز كيك فراولة', '6 قطع · إنتاج 02/12', 'انتهى', 'r'], ['kunafa', 'كنافة', '1.8 كغ · إنتاج 03/12', 'انتهى', 'r'], ['tart', 'تارت فواكه', '5 قطع · إنتاج 04/12', 'غداً', 'h'], ['roll', 'سويسرول', '12 قطعة · إنتاج 04/12', 'غداً', 'h'], ['tiramisu', 'تيراميسو', '8 قطع · إنتاج 05/12', 'يومان', '']].map(([k, n, s, p, c]) => `<div class="row gap10" style="height:52px;border-bottom:1px solid var(--line)">${thumb(k)}<div class="grow"><div class="b" style="font-size:13px">${n}</div><div class="muted" style="font-size:11.5px">${s.replace(/(\d\d\/\d\d)/, '<span class="ltr">$1</span>')}</div></div>${pill(p, c, !!c)}</div>`).join('')}
    </div>
    <div style="padding:10px 14px 14px"><span class="btn" style="width:100%">${icon('trash', 17)}فتح شاشة التالف</span></div>
  </div>
</div></div>`;
module.exports = [{ id: 'pc-production', w: 1280, h: 800, html: desktop({ active: 'production', title: 'إنتاج اليوم', sub: 'كل ما يُصنع اليوم يُسجَّل هنا ويدخل الفترينة', body, user: ['مصطفى', 'مدير المحل'] }) }];
