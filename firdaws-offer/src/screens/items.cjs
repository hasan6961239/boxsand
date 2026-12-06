const { money, num, kg, icon, desktop, mono, ltr, thumb, pill, int } = require('../lib/ui.cjs');
const D = require('../lib/data.cjs');
const T = D.tortas;
const sale = { p: pill('بالقطعة', 's'), w: pill('بالوزن', 'h'), c: pill('كيكة كاملة', 'g') };
const rows = [
  [thumb('slice-choc'), 'كيكة شوكولاتة', 'p', num(9), 3, '<span class="num">14</span> قطعة'],
  [thumb('slice-cheese'), 'تشيز كيك فراولة', 'p', num(10), 3, '<span class="num">9</span> قطع'],
  [thumb('slice-redvelvet'), 'ريد فلفت', 'p', num(9.5), 3, '<span class="num">11</span> قطعة'],
  [thumb('slice-pist'), 'كيكة فستق', 'p', num(12), 3, pill('آخر 2', 'h')],
  [thumb(T[0].k, T[0].v), 'تورتة شوكولاتة', 'c', 'من ' + num(120), 4, '<span class="num">3</span> · حجمان'],
  [thumb(T[2].k, T[2].v), 'تورتة باللوز', 'c', 'من ' + num(150), 4, '<span class="num">2</span> · حجمان'],
  [thumb(T[3].k, T[3].v), 'تورتة عيد ميلاد', 'c', 'من ' + num(140), 3, '<span class="num">4</span> · حجمان'],
  [thumb('baklava'), 'بقلاوة لوز', 'w', num(85) + ' <span class="muted">/كغ</span>', 21, kg(11.4)],
  [thumb('baklava-pist'), 'بقلاوة فستق', 'w', num(140) + ' <span class="muted">/كغ</span>', 21, kg(6.2)],
  [thumb('makroudh'), 'مقروض', 'w', num(45) + ' <span class="muted">/كغ</span>', 30, kg(9.5)],
  [thumb('ghriba'), 'غريبة', 'w', num(50) + ' <span class="muted">/كغ</span>', 30, kg(7.1)],
  [thumb('kunafa'), 'كنافة', 'w', num(60) + ' <span class="muted">/كغ</span>', 2, kg(3.9)],
];
const body = `<div class="g2" style="grid-template-columns:minmax(0,1fr) 352px">
<div class="card col">
  <div class="row gap10" style="padding:10px 14px 0">
    <div class="tabs grow" style="border-bottom:0">${[['الكل', 38, 1], ['بالقطعة', 10], ['كيكة كاملة', 4], ['بالوزن', 10], ['أخرى', 14]].map(([t, n, on]) => `<span class="${on ? 'on' : ''}">${t}<span class="n">${n}</span></span>`).join('')}</div>
    <div class="inp plh" style="width:190px;height:36px">${icon('search', 17)}بحث عن صنف…</div>
  </div>
  <table class="t" style="border-top:1px solid var(--line)">
    <tr><th style="width:46px"></th><th>الصنف</th><th>طريقة البيع</th><th class="n">السعر</th><th class="n">الصلاحية</th><th class="n">في الفترينة الآن</th><th style="width:40px"></th></tr>
    ${rows.map((r, i) => `<tr><td style="padding-inline-end:0">${r[0]}</td><td class="b">${r[1]}</td><td>${sale[r[2]]}</td><td class="n b">${r[3]}</td><td class="n"><span class="num">${r[4]}</span> ${r[4] > 10 ? 'يوم' : 'أيام'}</td><td class="n">${r[5]}</td><td class="muted">${icon('edit', 17)}</td></tr>`).join('')}
  </table>
</div>
<div class="card col">
  <div class="card-h"><h2>صنف جديد</h2><span class="hint" style="margin-inline-start:auto">يظهر فوراً في أجهزة التجهيز</span></div>
  <div class="card-b col gap12 grow">
    <div class="row gap12"><div class="ph-slot" style="background:var(--honeyLL);border-style:solid;border-color:#F2E2B8"><span style="width:50px;display:block">${require('../lib/sweets.cjs').sweet('torta', { a: '#F4DCA8', top: '#B8771A', b: '#FFF3DC', deco: 'almond' })}</span></div>
      <div class="field grow"><label>اسم الصنف</label><div class="inp focus">تورتة لوتس</div></div></div>
    <div class="field"><label>القسم</label><div class="inp sel">تورتات كاملة${icon('chevD', 16)}</div></div>
    <div class="field"><label>طريقة البيع</label><div class="seg" style="width:100%">${[['بالقطعة', 0], ['كيكة كاملة', 1], ['بالوزن (كيلو)', 0]].map(([t, on]) => `<span class="${on ? 'on' : ''}" style="flex:1;justify-content:center;padding:0 6px">${t}</span>`).join('')}</div></div>
    <div class="field"><label>الأحجام والأسعار</label>
      <div style="border:1px solid var(--line);border-radius:11px;overflow:hidden">
        ${[['وسط', 135], ['كبير', 200], ['كبير باللوز', 230]].map(([s, p]) => `<div class="row gap10" style="height:40px;padding:0 12px;border-bottom:1px solid var(--line);font-size:13.5px"><span class="dia"></span><span class="grow">${s}</span><span class="b">${money(p)}</span><span class="muted">${icon('x', 15)}</span></div>`).join('')}
        <div class="row gap8" style="height:38px;padding:0 12px;font-size:13px;color:var(--pistD);font-weight:600;background:var(--surface2)">${icon('plus', 16)}إضافة حجم أو نوع</div>
      </div></div>
    <div class="row gap10"><div class="field grow"><label>مدة الصلاحية</label><div class="inp"><span class="num">4</span><span class="suf">أيام</span></div></div>
      <div class="field grow"><label>التكلفة (اختياري)</label><div class="inp plh">—<span class="suf">د.ل</span></div></div></div>
    <div class="row gap10" style="font-size:13px"><span class="sw on"></span><span class="grow">يظهر في أجهزة التجهيز</span></div>
    <div style="flex:1"></div>
    <div class="row gap8"><span class="btn" style="width:96px">إلغاء</span><span class="btn pri grow">${icon('check', 18)}حفظ الصنف</span></div>
  </div>
</div></div>`;
module.exports = [{ id: 'pc-items', w: 1280, h: 800, html: desktop({ active: 'items', title: 'الأصناف', sub: '38 صنف · 3 طرق بيع: بالقطعة، كيكة كاملة، بالوزن', body, user: ['مصطفى', 'مدير المحل'] }) }];
