const { money, num, icon, desktop, mono, ltr, pill, avatar } = require('../lib/ui.cjs');
const stat = (l, v, d, ic) => `<div class="card stat"><div class="l">${icon(ic, 16)}${l}</div><div class="v">${v}</div><div class="d">${d}</div></div>`;
const days = (s) => `<span class="days">${s.split('').map(c => `<i class="${c === 'p' ? '' : c}"></i>`).join('')}</span>`;
const st = { in: pill('حاضر', 'g', true), late: (m) => pill(`متأخر ${m} د`, 'h', true), out: pill('انصرف', '', true), abs: pill('غائب', 'r', true), off: pill('إجازة', 's', true) };
const emp = (n, role, dep, tin, tout, hrs, d7, status, av = '') => `<tr><td><div class="row gap10">${avatar(n, 'sm ' + av)}<div><div class="b" style="line-height:1.2">${n}</div><div class="muted" style="font-size:11.5px">${role}</div></div></div></td>
  <td class="muted">${dep}</td><td class="n">${tin ? `<span class="num b">${tin}</span>` : '<span class="faint">—</span>'}</td><td class="n">${tout ? `<span class="num">${tout}</span>` : '<span class="faint">—</span>'}</td>
  <td class="n">${hrs ? `<span class="num">${hrs}</span>` : '<span class="faint">—</span>'}</td><td>${days(d7)}</td><td>${status}</td></tr>`;
const body = `<div class="col gap12" style="height:100%;min-height:0">
<div style="display:grid;grid-template-columns:minmax(0,1.5fr) repeat(4,minmax(0,1fr));gap:14px">
  <div class="card" style="padding:13px 16px;display:flex;gap:13px;align-items:center">
    <span style="width:52px;height:52px;border-radius:14px;background:var(--cocoa);color:var(--honey);display:grid;place-items:center;flex:none">${icon('finger', 30)}</span>
    <div class="grow"><div class="row gap8"><span class="bb" style="font-size:14.5px">جهاز البصمة</span>${pill('متصل', 'g', true)}</div>
      <div class="muted" style="font-size:11.5px;margin-top:3px;line-height:1.5">ZKTeco · ${mono('192.168.1.201')}<br>آخر مزامنة ${ltr('18:40')} · <span class="num">14</span> بصمة</div></div>
  </div>
  ${stat('الحاضرون الآن', '<span class="num">9</span><span class="cur">من 14</span>', '<span class="num">3</span> انصرفوا بعد الصباحية', 'users')}
  ${stat('متأخرون اليوم', '<span class="num">2</span>', 'مجموع التأخير <span class="num">39</span> دقيقة', 'clock')}
  ${stat('غياب', '<span class="num">1</span>', 'بدون إذن', 'alert')}
  ${stat('إجازة', '<span class="num">1</span>', 'إجازة مسجَّلة مسبقاً', 'calendar')}
</div>
<div class="card col grow" style="min-height:0">
  <div class="card-h"><h2>حضور اليوم</h2>${pill('الأحد 6 ديسمبر', '')}
    <div class="legend" style="margin-inline-start:14px"><span><span class="days"><i></i></span>حاضر</span><span><span class="days"><i class="l"></i></span>متأخر</span><span><span class="days"><i class="a"></i></span>غائب</span><span><span class="days"><i class="o"></i></span>عطلة</span></div>
    <span style="margin-inline-start:auto" class="seg"><span class="on">اليوم</span><span>الشهر</span><span>كشف الرواتب</span></span>
    <span class="btn sm">${icon('download', 15)}تصدير</span></div>
  <table class="t">
    <tr><th>الموظف</th><th>القسم</th><th class="n">الدخول</th><th class="n">الخروج</th><th class="n">ساعات العمل</th><th>آخر 7 أيام</th><th>الحالة</th></tr>
    ${emp('يوسف', 'شيف الحلويات', 'المصنع', '06:02', '', '12:40', 'ppppopp', st.in)}
    ${emp('عبدالله', 'مساعد شيف', 'المصنع', '06:10', '', '12:32', 'pplpopp', st.in, 'g')}
    ${emp('طارق', 'عجّان', 'المصنع', '06:27', '', '12:15', 'lppaopl', st.late(27), 'p')}
    ${emp('خديجة', 'تزيين الكيك', 'المصنع', '07:00', '', '11:42', 'ppppopp', st.in, 's')}
    ${emp('فاطمة', 'كاشير · صباحي', 'المبيعات', '07:58', '14:05', '06:07', 'ppppopp', st.out, 'n')}
    ${emp('عبدالرحمن', 'كاشير · مسائي', 'المبيعات', '13:50', '', '04:52', 'ppppopp', st.in)}
    ${emp('سالم', 'تجهيز · جهاز 1', 'المعرض', '13:55', '', '04:47', 'plppopp', st.in, 'g')}
    ${emp('مريم', 'تجهيز · جهاز 2', 'المعرض', '14:12', '', '04:30', 'ppppopl', st.late(12), 's')}
    ${emp('خالد', 'توصيل', 'المعرض', '', '', '', 'ppapopa', st.abs, 'p')}
    ${emp('هشام', 'نظافة', 'المصنع', '', '', '', 'ppppooo', st.off, 'n')}
  </table>
</div></div>`;
module.exports = [{ id: 'pc-attendance', w: 1280, h: 800, html: desktop({ active: 'attendance', title: 'الحضور والانصراف', sub: 'يُقرأ مباشرة من جهاز البصمة — بدون إدخال يدوي', body, user: ['مصطفى', 'مدير المحل'] }) }];
