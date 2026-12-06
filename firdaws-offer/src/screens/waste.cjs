const { money, num, kg, icon, desktop, mono, ltr, thumb, pill } = require('../lib/ui.cjs');
const D = require('../lib/data.cjs');
const stat = (l, v, d, ic) => `<div class="card stat"><div class="l">${icon(ic, 16)}${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`;
const chk = (on) => `<span class="check ${on ? 'on' : ''}">${on ? icon('check', 13, 'stroke-width="3"') : ''}</span>`;
const row = (on, th, n, prod, age, qty, cost, reason, ageCls = 'r') => `<tr class="${on ? 'sel' : ''}"><td style="width:38px;padding-inline-end:0">${chk(on)}</td><td style="width:46px;padding-inline:8px 0">${th}</td><td class="nowrap"><div class="b" style="line-height:1.25">${n}</div><div class="muted" style="font-size:11.5px">إنتاج ${ltr(prod)}</div></td><td>${pill(age, ageCls)}</td><td class="n nowrap">${qty}</td><td class="n b">${num(cost)}</td><td style="width:170px"><span class="inp sel nowrap" style="height:32px;font-size:12.5px;padding:0 9px;border-radius:8px;gap:4px">${reason}${icon('chevD', 14)}</span></td></tr>`;
const T = D.tortas;
const body = `<div class="col gap12" style="height:100%;min-height:0">
<div class="stats">
  ${stat('تالف اليوم (بالتكلفة)', money(124.5), '5 أصناف بانتظار التسجيل', 'trash')}
  ${stat('تالف هذا الشهر', money(1486), '<span class="down">+9%</span> عن الشهر الماضي', 'calendar')}
  <div class="card stat"><div class="l">${icon('chart', 16)}نسبة التالف من الإنتاج</div><div class="v"><span class="num">3.8</span><span class="cur">%</span></div><div class="d" style="margin-top:7px"><span class="meter h grow"><i style="width:38%"></i></span><span style="margin-inline-start:8px">الحد المقبول <span class="num">5%</span></span></div></div>
  ${stat('الأكثر تلفاً هذا الشهر', '<span style="font-size:19px">تشيز كيك فراولة</span>', '<span class="num">41</span> قطعة منذ بداية الشهر', 'alert')}
</div>
<div class="g2 grow" style="grid-template-columns:minmax(0,1fr) 322px;height:auto">
  <div class="card col">
    <div class="row gap10" style="padding:6px 14px 0;border-bottom:1px solid var(--line)">
      <div class="tabs grow" style="border-bottom:0">${[['انتهت صلاحيته', 5, 1], ['ينتهي غداً', 7], ['تلف آخر', 1], ['سجل التالف', '']].map(([t, n, on]) => `<span class="${on ? 'on' : ''}">${t}${n !== '' ? `<span class="n">${n}</span>` : ''}</span>`).join('')}</div>
      <span class="btn sm">${icon('plus', 15)}تالف يدوي</span>
    </div>
    <table class="t">
      <tr><th></th><th></th><th>الصنف</th><th>العمر</th><th class="n">الكمية المتبقية</th><th class="n">القيمة</th><th>السبب</th></tr>
      ${row(1, thumb('slice-cheese'), 'تشيز كيك فراولة', '02/12', '4 أيام', '<span class="num">6</span> قطع', 27, 'انتهاء الصلاحية')}
      ${row(1, thumb('tart'), 'تارت فواكه', '02/12', '4 أيام', '<span class="num">4</span> قطع', 15.2, 'انتهاء الصلاحية')}
      ${row(1, thumb('kunafa'), 'كنافة', '03/12', '3 أيام', kg(1.8), 48.6, 'انتهاء الصلاحية')}
      ${row(1, thumb('eclair'), 'إكلير شوكولاتة', '03/12', '3 أيام', '<span class="num">9</span> قطع', 24.3, 'انتهاء الصلاحية')}
      ${row(1, thumb('slice-lotus'), 'كيكة لوتس', '06/12', 'اليوم', '<span class="num">2</span> قطعة', 9.4, 'سقوط أثناء العرض', 'h')}
      ${row(0, thumb(T[1].k, T[1].v), 'تورتة فواكه — وسط', '02/12', '4 أيام', '<span class="num">1</span> كاملة', 58, 'بانتظار قرار المدير')}
    </table>
    <div style="flex:1"></div>
    <div class="note" style="margin:0 14px 14px">${icon('bell', 17)}<span>المنظومة تحسب عمر كل دفعة من تاريخ إنتاجها، وتنبّه قبل انتهاء الصلاحية بيوم حتى يُباع الصنف أو يُخفَّض سعره قبل أن يتلف.</span></div>
  </div>
  <div class="card col">
    <div class="card-h"><h2>محضر تالف</h2>${mono('T-0031')}<span class="hint" style="margin-inline-start:auto">${ltr('06/12/2026')}</span></div>
    <div class="card-b col grow">
      <div class="kv"><span class="k">الأصناف المحددة</span><span class="b"><span class="num">5</span> أصناف</span></div>
      <div class="kv"><span class="k">الكمية</span><span class="b"><span class="num">21</span> قطعة + ${kg(1.8)}</span></div>
      <div class="kv"><span class="k">القيمة بالتكلفة</span><span class="b">${money(124.5)}</span></div>
      <div class="kv"><span class="k">القيمة بسعر البيع</span><span>${money(277)}</span></div>
      <div class="field" style="margin-top:12px"><label>ملاحظات</label><div class="inp plh" style="height:58px;align-items:flex-start;padding-top:9px">اكتب ملاحظة إن وجدت…</div></div>
      <div class="field" style="margin-top:12px"><label>اعتماد المدير</label><div class="inp">${icon('lock', 17)}<span style="letter-spacing:.3em;font-size:17px;line-height:1">••••</span><span class="suf">${pill('مصطفى', 'g', true)}</span></div></div>
      <div style="flex:1"></div>
      <div class="note g" style="margin-bottom:10px">${icon('phone', 17)}<span>يُخصم من الفترينة ويظهر فوراً في هاتف صاحب المحل.</span></div>
      <span class="btn danger lg" style="width:100%">${icon('trash', 19)}تسجيل التالف وخصمه</span>
    </div>
  </div>
</div></div>`;
module.exports = [{ id: 'pc-waste', w: 1280, h: 800, html: desktop({ active: 'waste', title: 'التالف', sub: 'ما انتهت صلاحيته أو تلف يُسجَّل بمحضر ويُخصم من المخزون', body, user: ['مصطفى', 'مدير المحل'] }) }];
