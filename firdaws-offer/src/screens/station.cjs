const { money, num, kg, icon, sweet, station, mono, ltr, thumb, pill, fmt } = require('../lib/ui.cjs');
const D = require('../lib/data.cjs');
const { label } = require('../lib/label.cjs');

const cats = (on) => [['all', 'الكل', 38], ['piece', 'كيك بالقطعة', 10], ['torta', 'تورتات كاملة', 4], ['weight', 'بقلاوة وحلو بالوزن', 10], ['other', 'أخرى', 14]]
  .map(([id, n, c]) => `<span class="cat ${id === on ? 'on' : ''}">${n}<span class="c">${c}</span></span>`).join('');

const pieceTile = (it, inbox = 0) => `<div class="tile ${it.stock === 0 ? 'out' : ''} ${inbox ? 'sel' : ''}">
  ${inbox ? `<span class="inbox">${inbox}</span>` : ''}
  <span class="stk ${it.stock === 0 ? '' : it.stock <= 2 ? 'low' : ''}">${it.stock === 0 ? 'نفد' : it.stock <= 2 ? `آخر ${it.stock}` : `متوفر ${it.stock}`}</span>
  <div class="art">${sweet(it.k)}</div><div class="nm">${it.n}</div><div class="pr">${num(it.p)}<span class="u">د.ل للقطعة</span></div></div>`;
const weightTile = (it, sel = false, inbox = '') => `<div class="tile ${sel ? 'sel' : ''}">
  ${inbox ? `<span class="inbox">${inbox}</span>` : ''}
  <span class="stk ${it.stock < 2 ? 'low' : ''}">${fmt(it.stock, 1)} كغ</span>
  <div class="art">${sweet(it.k)}</div><div class="nm">${it.n}</div><div class="pr">${num(it.p)}<span class="u">د.ل للكيلو</span></div></div>`;

const boxPanel = ({ lines, total, n }) => `<aside class="st-box">
  <div class="h"><div class="grow"><div class="t">الصندوق الحالي</div><div class="no">#0148</div></div>${pill(`${n} أصناف`, 'h')}</div>
  <div class="lines">${lines}</div>
  <div class="f">
    <div class="tot"><span class="muted">إجمالي الصندوق</span><span class="v">${money(total)}</span></div>
    <div class="bigbtn">${icon('printer', 26)}طباعة الملصق</div>
    <div class="row gap8" style="margin-top:9px"><span class="btn grow" style="height:44px">${icon('pause', 18)}تعليق</span><span class="btn grow" style="height:44px;color:var(--pomD)">${icon('trash', 18)}تفريغ الصندوق</span></div>
  </div></aside>`;
const linePiece = (k, n, p, q) => `<div class="bl">${thumb(k, undefined, 'lg')}<div class="grow"><div class="nm">${n}</div><div class="sb">${num(p)} × ${q}</div></div>
  <div style="text-align:left"><div class="tt">${num(p * q)}</div><span class="stepper" style="margin-top:5px"><span>${icon('minus', 16)}</span><b class="num">${q}</b><span>${icon('plus', 16)}</span></span></div></div>`;
const lineWeight = (k, n, p, w) => `<div class="bl">${thumb(k, undefined, 'lg')}<div class="grow"><div class="nm">${n}</div><div class="sb">${num(p)} للكيلو</div></div>
  <div style="text-align:left"><div class="tt">${num(p * w)}</div><span class="wchip" style="margin-top:5px">${icon('scale', 16)}${kg(w)}</span></div></div>`;

const fullBox = boxPanel({
  n: 3, total: 61.725,
  lines: linePiece('slice-cheese', 'تشيز كيك فراولة', 10, 2) + linePiece('slice-choc', 'كيكة شوكولاتة', 9, 1) + lineWeight('baklava', 'بقلاوة لوز', 85, 0.385),
});

// 1) اختيار القطع
const pick = station({
  title: 'جهاز التجهيز — صندوق جديد',
  body: `<div class="st-body"><main class="st-main">
    <div class="cats">${cats('piece')}</div>
    <div class="tiles" style="grid-template-rows:repeat(3,1fr)">${D.pieces.map(it => pieceTile(it, it.k === 'slice-cheese' ? 2 : it.k === 'slice-choc' ? 1 : 0)).join('')}</div>
  </main>${fullBox}</div>`,
});

// 2) إدخال الوزن
const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'bs'];
const weightModal = `<div class="overlay"><div class="modal" style="width:640px">
  <div class="row gap12" style="padding:16px 20px;border-bottom:1px solid var(--line)">${thumb('baklava', undefined, 'lg')}
    <div class="grow"><div class="bb" style="font-size:19px">بقلاوة لوز</div><div class="muted" style="font-size:13px">${num(85)} د.ل للكيلو · المتوفر في الفترينة ${kg(11.4)}</div></div>
    <span class="iconbtn" style="width:44px;height:44px">${icon('x', 22)}</span></div>
  <div style="display:grid;grid-template-columns:1fr 250px;gap:20px;padding:18px 20px">
    <div class="col gap12">
      <div><div class="sect-t" style="font-size:13px">الوزن الظاهر على الميزان</div>
        <div class="inp focus" style="height:78px;border-radius:15px;justify-content:space-between;padding:0 18px"><span class="muted" style="font-size:18px">كغ</span><span class="num bb" style="font-size:44px;letter-spacing:-.02em">0.385</span></div></div>
      <div class="row gap8 quick">${['250 غ', '500 غ', '750 غ', '1 كغ'].map(x => `<span class="btn grow" style="height:44px;font-size:14.5px">${x}</span>`).join('')}</div>
      <div class="row spread calc" style="background:var(--surface2);border:1px solid var(--line);border-radius:14px;padding:12px 16px;margin-top:2px">
        <div><div class="muted" style="font-size:12.5px">السعر المحسوب</div><div class="muted" style="font-size:12px;margin-top:2px">${num(0.385)} × ${num(85)}</div></div>
        <div class="bb" style="font-size:30px">${money(32.725)}</div></div>
      <div class="note">${icon('scale', 18)}<span>ضع العلبة على الميزان واكتب الرقم كما يظهر. الوزن يُطبع على الملصق مع السعر.</span></div>
    </div>
    <div class="col gap10"><div class="keypad">${keys.map(k => `<span class="${k === 'bs' || k === '.' ? 'fn' : ''}">${k === 'bs' ? icon('backspace', 24) : k}</span>`).join('')}</div></div>
  </div>
  <div class="row gap10" style="padding:14px 20px 18px;border-top:1px solid var(--line);background:var(--surface2)">
    <span class="btn lg" style="height:58px;width:150px">إلغاء</span><div class="bigbtn grow" style="height:58px">${icon('check', 24)}إضافة للصندوق</div></div>
</div></div>`;
const weight = station({
  title: 'جهاز التجهيز — إدخال الوزن',
  body: `<div class="st-body"><main class="st-main">
    <div class="cats">${cats('weight')}</div>
    <div class="tiles" style="grid-template-rows:repeat(3,1fr)">${D.weighed.map(it => weightTile(it, it.k === 'baklava')).join('')}</div>
  </main>${boxPanel({ n: 2, total: 29, lines: linePiece('slice-cheese', 'تشيز كيك فراولة', 10, 2) + linePiece('slice-choc', 'كيكة شوكولاتة', 9, 1) })}</div>`,
  overlay: weightModal,
});

// 3) تمت الطباعة
const printedModal = `<div class="overlay"><div class="modal" style="width:720px;display:grid;grid-template-columns:340px 1fr">
  <div style="background:#EDE6DA;padding:22px 20px;display:grid;place-items:center"><div style="box-shadow:0 10px 28px rgba(36,21,15,.22);border-radius:8px">${label()}</div></div>
  <div class="col" style="padding:24px 24px 22px">
    <span style="width:54px;height:54px;border-radius:50%;background:var(--pistL);color:var(--pistD);display:grid;place-items:center">${icon('check', 30)}</span>
    <div class="bb" style="font-size:23px;margin-top:12px">تمت طباعة الملصق</div>
    <div class="muted" style="font-size:14.5px;margin-top:4px;line-height:1.6">الصق الملصق على الصندوق وسلّمه للزبون.<br>الكاشير يقرأ الباركود وتُسجَّل الأصناف مباعة.</div>
    <div class="waitlist" style="margin-top:16px;border:1px solid var(--line);border-radius:13px;overflow:hidden">
      <div class="row spread" style="padding:9px 13px;background:var(--surface2);border-bottom:1px solid var(--line);font-size:12.5px"><span class="b">صناديق بانتظار الكاشير</span><span class="muted">3</span></div>
      ${[['0148', 'الآن', '61.725', 'g'], ['0147', 'منذ 2 د', '120.000', ''], ['0146', 'منذ 4 د', '47.500', '']].map(([no, t, v, c]) => `<div class="row gap10" style="padding:8px 13px;border-bottom:1px solid var(--line);font-size:13.5px">${mono('#' + no)}<span class="muted" style="font-size:12px">${t}</span><span style="margin-inline-start:auto" class="b num">${v}</span></div>`).join('')}
    </div>
    <div style="flex:1"></div>
    <div class="bigbtn" style="margin-top:16px">${icon('plus', 24)}صندوق جديد</div>
    <span class="btn" style="height:46px;margin-top:9px">${icon('printer', 18)}إعادة طباعة الملصق</span>
  </div></div></div>`;
const printed = station({
  title: 'جهاز التجهيز — تمت الطباعة',
  body: `<div class="st-body"><main class="st-main">
    <div class="cats">${cats('weight')}</div>
    <div class="tiles" style="grid-template-rows:repeat(3,1fr)">${D.weighed.map(it => weightTile(it, false, it.k === 'baklava' ? '✓' : '')).join('')}</div>
  </main>${fullBox}</div>`,
  overlay: printedModal,
});

module.exports = [
  { id: 'st-pick', w: 1024, h: 768, html: pick },
  { id: 'st-weight', w: 1024, h: 768, html: weight },
  { id: 'st-printed', w: 1024, h: 768, html: printed },
];
