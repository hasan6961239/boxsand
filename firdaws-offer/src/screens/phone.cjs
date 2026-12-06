const { money, num, icon, mono, ltr, pill, avatar, head, mark, fmt } = require('../lib/ui.cjs');
const status = `<div class="ph-status"><span>18:42</span><span style="display:flex;gap:6px;align-items:center">${icon('wifi', 17)}<svg width="26" height="13" viewBox="0 0 26 13"><rect x=".7" y=".7" width="21.600" height="11.600" rx="3.500" fill="none" stroke="currentColor" stroke-width="1.200" opacity=".5"/><rect x="2.400" y="2.400" width="15" height="8.200" rx="2" fill="currentColor"/><rect x="23.500" y="4" width="2" height="5" rx="1" fill="currentColor" opacity=".5"/></svg></span></div>`;
const url = `<div class="ph-url">${icon('lock', 13)}<span style="direction:rtl">رابط المتابعة الخاص بصاحب المحل</span></div>`;
const tabs = (on) => `<nav class="ph-tab">${[['home', 'الرئيسية', 'home'], ['feed', 'الحركات', 'layers'], ['att', 'الحضور', 'finger'], ['acc', 'الحسابات', 'chart']].map(([id, t, ic]) => `<span class="${id === on ? 'on' : ''}">${icon(ic, 23)}${t}</span>`).join('')}</nav>`;
const phone = (title, on, inner) => `${head(title)}<body><div class="ph">${status}${url}${inner}${tabs(on)}</div></body></html>`;
const feed = (ic, c, t, s, tm, v) => `<div class="feed" style="align-items:center;padding:9px 0"><span class="fi ${c}">${icon(ic, 17)}</span><div class="grow"><div class="ft">${t}</div><div class="fs">${s}</div></div><div class="fa">${v ? `<span class="num">${v}</span>` : ''}<small class="num">${tm}</small></div></div>`;

// 1) الرئيسية
const hrs = [120, 260, 385, 410, 520, 610, 480, 395, 560, 742, 380];
const home = phone('هاتف صاحب المحل — الرئيسية', 'home', `
<div class="ph-head row gap10"><span style="width:40px;flex:none">${mark()}</span><div class="grow"><div class="muted" style="font-size:12.5px">مساء الخير</div><div class="ph-h1" style="font-size:19px">حلويات الفردوس</div></div><span class="pill g"><span class="d"></span>مباشر</span></div>
<div class="ph-body">
  <div class="ph-hero">
    <div class="l">${icon('cash', 15)}مبيعات اليوم حتى الآن</div>
    <div class="v">${money(4862.5)}</div>
    <div class="row spread" style="margin-top:4px;align-items:flex-end"><div style="font-size:12px;color:#C9B4A2;line-height:1.7"><span style="color:#B9D88A;font-weight:600">▲ 12%</span> عن الأحد الماضي<br><span class="num">137</span> فاتورة · متوسط <span class="num">35.493</span></div>
      <div class="spark" style="width:150px">${hrs.map((v, i) => `<i class="${i === 10 ? 'cur' : ''}" style="height:${(v / 742 * 100).toFixed(0)}%"></i>`).join('')}</div></div>
  </div>
  <div class="ph-mini">
    <div class="phc"><div class="l">${icon('trash', 14)}التالف اليوم</div><div class="v">${money(124.5)}</div></div>
    <div class="phc"><div class="l">${icon('cart', 14)}مشتريات اليوم</div><div class="v">${money(7890, 0)}</div></div>
    <div class="phc"><div class="l">${icon('finger', 14)}الحاضرون الآن</div><div class="v"><span class="num">9</span><span class="cur">من 14</span></div></div>
    <div class="phc"><div class="l">${icon('box', 14)}بانتظار الدفع</div><div class="v"><span class="num">3</span><span class="cur">صناديق</span></div></div>
  </div>
  <div class="phc" style="padding:12px 14px 4px;flex:1;min-height:0;overflow:hidden">
    <div class="row spread"><span class="bb" style="font-size:14.5px">آخر الحركات</span><span class="muted" style="font-size:12px">الكل</span></div>
    ${feed('cash', '', 'فاتورة <span class="mono">#2231</span> · نقدي', 'عبدالرحمن · صندوقان', '18:42', '184.725')}
    ${feed('trash', 'r', 'تالف: 5 أصناف', 'محضر <span class="mono">T-0031</span> · اعتمده مصطفى', '18:36', '124.500')}
    ${feed('oven', 'h', 'إنتاج: 24 كيكة لوتس', 'يوسف · ينتهي <span class="ltr">09/12</span>', '17:40', '')}
    ${feed('cart', 'h', 'مشتريات: شركة النسيم', '5 مواد · آجل', '17:20', '7,890')}
  </div>
</div>`);

// 2) الحضور
const e = (n, role, tin, tout, st, av = '') => `<div class="row gap10" style="height:54px;border-bottom:1px solid var(--line)">${avatar(n, av)}<div class="grow"><div class="b" style="font-size:14px;line-height:1.25">${n}</div><div class="muted" style="font-size:11.5px">${role}</div></div>
  <div style="text-align:left;font-size:12px;line-height:1.45" class="muted"><div>دخول <span class="num b" style="color:var(--ink)">${tin || '—'}</span></div><div>خروج <span class="num">${tout || '—'}</span></div></div><span style="width:82px;text-align:left">${st}</span></div>`;
const S = { in: pill('حاضر', 'g', true), late: (m) => pill(`متأخر ${m} د`, 'h', true), out: pill('انصرف', '', true), abs: pill('غائب', 'r', true), off: pill('إجازة', 's', true) };
const att = phone('هاتف صاحب المحل — الحضور', 'att', `
<div class="ph-head"><div class="row spread"><div class="ph-h1">الحضور والانصراف</div><span class="iconbtn" style="border-radius:12px">${icon('calendar', 19)}</span></div><div class="muted" style="font-size:12.5px;margin-top:2px">الأحد 6 ديسمبر · من جهاز البصمة · آخر مزامنة <span class="ltr">18:40</span></div></div>
<div class="ph-body">
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
    ${[['9', 'حاضر', 'var(--pistD)'], ['2', 'متأخر', '#7A4E0C'], ['1', 'غائب', 'var(--pomD)'], ['1', 'إجازة', 'var(--sky)']].map(([v, l, c]) => `<div class="phc" style="padding:9px 6px;text-align:center"><div class="num bb" style="font-size:22px;line-height:1.1">${v}</div><div style="font-size:11.5px;font-weight:600;color:${c}">${l}</div></div>`).join('')}
  </div>
  <div class="phc" style="padding:2px 14px;flex:1;min-height:0;overflow:hidden">
    ${e('يوسف', 'شيف الحلويات', '06:02', '', S.in)}
    ${e('عبدالله', 'مساعد شيف', '06:10', '', S.in, 'g')}
    ${e('طارق', 'عجّان', '06:27', '', S.late(27), 'p')}
    ${e('خديجة', 'تزيين الكيك', '07:00', '', S.in, 's')}
    ${e('فاطمة', 'كاشير · صباحي', '07:58', '14:05', S.out, 'n')}
    ${e('عبدالرحمن', 'كاشير · مسائي', '13:50', '', S.in)}
    ${e('سالم', 'تجهيز · جهاز 1', '13:55', '', S.in, 'g')}
    ${e('مريم', 'تجهيز · جهاز 2', '14:12', '', S.late(12), 's')}
    ${e('خالد', 'توصيل', '', '', S.abs, 'p')}
  </div>
</div>`);

// 3) الحسابات
const week = [['س', 4210], ['ح', 4862], ['ن', 3980], ['ث', 4420], ['ر', 4760], ['خ', 6130], ['ج', 3118]];
const wk = [['الاثنين', 3980], ['الثلاثاء', 4420], ['الأربعاء', 4760], ['الخميس', 6130], ['الجمعة', 3118], ['السبت', 4210], ['الأحد', 4862]];
const acc = phone('هاتف صاحب المحل — الحسابات', 'acc', `
<div class="ph-head"><div class="ph-h1">الحسابات</div><div class="seg" style="width:100%;margin-top:10px">${[['اليوم', 0], ['آخر 7 أيام', 1], ['الشهر', 0]].map(([t, on]) => `<span class="${on ? 'on' : ''}" style="flex:1;justify-content:center">${t}</span>`).join('')}</div></div>
<div class="ph-body">
  <div class="phc" style="padding:13px 16px 6px">
    <div class="kv"><span class="k row gap6">${icon('arrowDown', 15)}المبيعات</span><span class="bb" style="font-size:15px">${money(31480)}</span></div>
    <div class="kv"><span class="k row gap6">${icon('arrowUp', 15)}المشتريات</span><span class="b" style="font-size:15px">${money(14260)}</span></div>
    <div class="kv"><span class="k row gap6">${icon('trash', 15)}التالف</span><span class="b" style="font-size:15px">${money(612)}</span></div>
    <div class="kv" style="border-bottom:0;padding:10px 0"><span class="bb">الفرق</span><span class="bb" style="font-size:22px;color:var(--pistD)">${money(16608)}</span></div>
  </div>
  <div class="phc" style="padding:13px 16px 12px">
    <div class="row spread"><span class="bb" style="font-size:14px">المبيعات اليومية</span><span class="muted" style="font-size:11.5px">دينار</span></div>
    <div style="display:flex;align-items:flex-end;gap:0;height:112px;margin-top:20px;border-bottom:1px solid var(--line2);direction:rtl">
      ${wk.map(([d, v]) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%">${v === 6130 ? `<span class="num b" style="font-size:11.5px;margin-bottom:3px">6,130</span>` : ''}<i style="display:block;width:20px;height:${(v / 6500 * 100).toFixed(0)}%;border-radius:4px 4px 0 0;background:${d === 'الأحد' ? '#E4C58C' : 'var(--honeyD)'}"></i></div>`).join('')}
    </div>
    <div style="display:flex;direction:rtl;margin-top:5px">${wk.map(([d]) => `<span style="flex:1;text-align:center;font-size:10px;color:var(--muted)">${d}</span>`).join('')}</div>
  </div>
  <div class="phc" style="padding:13px 16px 13px">
    <div class="row spread" style="margin-bottom:9px"><span class="bb" style="font-size:14px">طرق الدفع</span><span class="muted" style="font-size:11.5px">من مبيعات الأسبوع</span></div>
    <div class="segbar"><i style="flex:66;background:#C07A14">66%</i><i style="flex:24;background:#2478A6">24%</i><i style="flex:10;background:#6E8F2E">10%</i></div>
    <div class="lg3" style="margin-top:9px"><span><b style="background:#C07A14"></b>نقدي <span class="num muted">20,777</span></span><span><b style="background:#2478A6"></b>بطاقة <span class="num muted">7,555</span></span><span><b style="background:#6E8F2E"></b>تحويل <span class="num muted">3,148</span></span></div>
  </div>
</div>`);

module.exports = [
  { id: 'ph-home', w: 390, h: 844, html: home },
  { id: 'ph-att', w: 390, h: 844, html: att },
  { id: 'ph-acc', w: 390, h: 844, html: acc },
];
