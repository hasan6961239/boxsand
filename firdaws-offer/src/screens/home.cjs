const { money, num, int, kg, icon, desktop, mono, ltr, thumb, pill, avatar, fmt } = require('../lib/ui.cjs');
const stat = (l, v, d, ic) => `<div class="card stat"><div class="l">${icon(ic, 16)}${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`;
// المبيعات حسب الساعة — سلسلة واحدة، أعمدة رفيعة
const hours = [[8, 120], [9, 260], [10, 385], [11, 410], [12, 520], [13, 610], [14, 480], [15, 395], [16, 560], [17, 742], [18, 380]];
const MAX = 800, H = 168;
const chart = `<div class="ch"><div class="ch-y">${[800, 600, 400, 200, 0].map(v => `<span><b class="num">${v}</b></span>`).join('')}</div>
  <div class="ch-p">${[0, 1, 2, 3, 4].map(i => `<i class="gl" style="top:${i * 25}%"></i>`).join('')}
    <div class="ch-cols">${hours.map(([h, v]) => `<div class="cc"><div class="bw">${v === 742 ? `<span class="tip num">742</span>` : ''}${h === 18 ? `<span class="tip now">الآن</span>` : ''}<i class="bar ${h === 18 ? 'cur' : ''}" style="height:${(v / MAX * H).toFixed(1)}px"></i></div><span class="xl num">${h}:00</span></div>`).join('')}</div>
  </div></div>`;
const top = [['baklava', 'بقلاوة لوز', 799], ['torta', 'تورتة شوكولاتة', 720], ['baklava-pist', 'بقلاوة فستق', 644], ['slice-cheese', 'تشيز كيك فراولة', 380], ['slice-choc', 'كيكة شوكولاتة', 279], ['makroudh', 'مقروض', 216]];
const body = `<div class="col gap12" style="height:100%;min-height:0">
<div class="stats">
  <div class="card stat"><div class="l">${icon('cash', 16)}مبيعات اليوم</div><div class="v" style="font-size:30px">${money(4862.5)}</div><div class="d"><span class="up">▲ 12%</span> عن الأحد الماضي</div></div>
  ${stat('عدد الفواتير', '<span class="num">137</span>', '<span class="num">164</span> صندوق مُجهَّز', 'tag')}
  ${stat('متوسط الفاتورة', money(35.493), '<span class="up">▲ 2.100</span> عن أمس', 'chart')}
  ${stat('التالف اليوم', money(124.5), '<span class="num">2.6%</span> من المبيعات', 'trash')}
</div>
<div class="g2" style="grid-template-columns:minmax(0,1fr) 336px;height:292px">
  <div class="card col">
    <div class="card-h"><h2>المبيعات حسب الساعة</h2><span class="hint">دينار · اليوم حتى ${ltr('18:42')}</span><span style="margin-inline-start:auto" class="seg"><span class="on">اليوم</span><span>الأسبوع</span><span>الشهر</span></span></div>
    <div class="card-b grow" style="padding-top:20px">${chart}</div>
  </div>
  <div class="card col">
    <div class="card-h"><h2>الأكثر مبيعاً اليوم</h2><span class="hint" style="margin-inline-start:auto">دينار</span></div>
    <div style="padding:6px 16px">${top.map(([k, n, v]) => `<div class="tp">${thumb(k)}<div class="grow"><div class="row spread"><span class="b" style="font-size:13px">${n}</span><span class="num b" style="font-size:13px">${fmt(v, 0)}</span></div><div class="hb"><i style="width:${(v / 799 * 100).toFixed(0)}%"></i></div></div></div>`).join('')}</div>
  </div>
</div>
<div class="g2 grow" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr);height:auto">
  <div class="card col">
    <div class="card-h"><h2>تنبيهات</h2>${pill('4', 'r')}</div>
    <div style="padding:2px 16px">
      ${[['trash', 'r', '5 أصناف انتهت صلاحيتها', 'سجّلها في التالف قبل نهاية اليوم', 'التالف'], ['box', 'r', 'صندوق <span class="mono">#0141</span> بدون دفع منذ 26 دقيقة', 'جهّزه سالم على جهاز التجهيز 1', 'عرض'], ['sack', 'h', 'اللوز المقشّر تحت حد التنبيه', 'المتوفر 9 كغ · الحد 15 كغ', 'شراء'], ['clock', 'h', 'طارق تأخر 27 دقيقة اليوم', 'ثالث تأخير هذا الأسبوع', 'الحضور']].map(([ic, c, t, s, a]) => `<div class="feed" style="align-items:center"><span class="fi ${c}">${icon(ic, 17)}</span><div class="grow"><div class="ft">${t}</div><div class="fs">${s}</div></div><span class="btn sm">${a}</span></div>`).join('')}
    </div>
  </div>
  <div class="card col">
    <div class="card-h"><h2>آخر الحركات</h2><span class="hint row gap6" style="margin-inline-start:auto"><span class="dot"></span>مباشر</span></div>
    <div style="padding:2px 16px">
      ${[['cash', '', 'فاتورة <span class="mono">#2231</span> · نقدي', 'عبدالرحمن · صندوقان', '18:42', '184.725'], ['tag', 's', 'ملصق صندوق <span class="mono">#0149</span>', 'سالم · جهاز التجهيز 1', '18:40', '27.500'], ['oven', 'h', 'إنتاج: 24 قطعة كيكة لوتس', 'يوسف · ينتهي 09/12', '17:40', ''], ['cart', 'h', 'مشتريات: شركة النسيم', '5 مواد · آجل', '17:20', '7,890.000']].map(([ic, c, t, s, tm, v]) => `<div class="feed" style="align-items:center;padding:9px 0"><span class="fi ${c}">${icon(ic, 17)}</span><div class="grow"><div class="ft">${t}</div><div class="fs">${s}</div></div><div class="fa">${v ? `<span class="num">${v}</span>` : ''}<small class="num">${tm}</small></div></div>`).join('')}
    </div>
  </div>
</div></div>`;
const css = `
.ch{display:flex;gap:10px;height:100%;direction:rtl}
.ch-y{display:flex;flex-direction:column;justify-content:space-between;height:${H}px;font-size:11px;color:var(--muted);width:26px;text-align:left}
.ch-y span{height:0;display:flex;align-items:center;justify-content:flex-end}
.ch-p{flex:1;position:relative;height:${H}px}
.ch-p .gl{position:absolute;inset-inline:0;height:1px;background:var(--line)}
.ch-p .gl:last-of-type{background:var(--line2)}
.ch-cols{position:absolute;inset:0;display:flex;align-items:flex-end}
.cc{flex:1;display:flex;flex-direction:column;align-items:center;position:relative;height:100%;justify-content:flex-end}
.bw{display:flex;flex-direction:column;align-items:center}
.bar{display:block;width:22px;border-radius:4px 4px 0 0;background:var(--honeyD)}
.bar.cur{background:#E4C58C}
.tip{font-size:11.5px;font-weight:700;margin-bottom:4px;color:var(--ink)}
.tip.now{font-weight:500;color:var(--muted);font-size:11px}
.xl{position:absolute;bottom:-22px;font-size:11px;color:var(--muted)}
.tp{display:flex;gap:10px;align-items:center;height:38.500px}
.hb{height:8px;margin-top:4px;display:flex}
.hb i{display:block;height:100%;background:var(--honeyD);border-radius:4px 0 0 4px}
`;
module.exports = [{ id: 'pc-home', w: 1280, h: 800, html: desktop({ active: 'home', title: 'الرئيسية', sub: 'ملخص اليوم — الأحد 6 ديسمبر 2026', body, css, user: ['مصطفى', 'مدير المحل'] }) }];
