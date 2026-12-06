// أدوات مشتركة لبناء الشاشات
const { icon } = require('./icons.cjs');
const { sweet } = require('./sweets.cjs');
const { mark, markMono, lockup, lockCss, C } = require('./brand.cjs');
const bwipjs = require('bwip-js');

const fmt = (v, d = 3) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const num = (v, d = 3) => `<span class="num">${fmt(v, d)}</span>`;
const int = (v) => `<span class="num">${Number(v).toLocaleString('en-US')}</span>`;
const money = (v, d = 3) => `<span class="num">${fmt(v, d)}</span><span class="cur">د.ل</span>`;
const ltr = (s) => `<span class="ltr">${s}</span>`;
const mono = (s) => `<span class="mono">${s}</span>`;
const kg = (v) => `<span class="num">${fmt(v, 3)}</span> كغ`;
const thumb = (key, v, cls = '') => `<span class="thumb ${cls}">${sweet(key, v)}</span>`;
const avatar = (name, cls = '') => `<span class="avatar ${cls}">${name.trim().slice(0, 1)}</span>`;
const pill = (text, cls = '', dot = false) => `<span class="pill ${cls}">${dot ? '<span class="d"></span>' : ''}${text}</span>`;

function barcode(text, { height = 14, scale = 2 } = {}) {
  return bwipjs.toSVG({ bcid: 'code128', text, height, scale, includetext: false, paddingwidth: 0, paddingheight: 0 })
    .replace('<svg ', '<svg preserveAspectRatio="none" ');
}

const NAV = [
  ['', [['home', 'الرئيسية', 'home'], ['pos', 'نقطة البيع', 'scan'], ['boxes', 'بانتظار الدفع', 'box', '3']]],
  ['المصنع والمعرض', [['items', 'الأصناف', 'grid'], ['production', 'إنتاج اليوم', 'oven'], ['waste', 'التالف', 'trash', '5', 'red']]],
  ['المخزن', [['purchases', 'المشتريات', 'cart'], ['materials', 'المواد الخام', 'sack']]],
  ['الإدارة', [['attendance', 'الحضور والانصراف', 'finger'], ['reports', 'التقارير', 'chart'], ['settings', 'الإعدادات', 'gear']]],
];

function head(title, extraCss = '') {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="stylesheet" href="../assets/fonts.css"><link rel="stylesheet" href="../assets/app.css"><style>${extraCss}</style></head>`;
}

// هيكل شاشة الكمبيوتر الرئيسي
function desktop({ active, title, sub = '', actions = '', body, css = '', user = ['عبدالرحمن', 'كاشير · الوردية المسائية'] }) {
  const nav = NAV.map(([h, items]) => `${h ? `<div class="nav-h">${h}</div>` : ''}${items.map(([id, label, ic, cnt, cc]) =>
    `<a class="${id === active ? 'on' : ''}">${icon(ic, 19)}<span>${label}</span>${cnt ? `<span class="cnt ${cc || ''}">${cnt}</span>` : ''}</a>`).join('')}`).join('');
  return `${head(title, css)}<body><div class="app">
<aside class="side">
  <div class="side-brand"><div class="m">${mark({ side2: '#7C4A0E' })}</div><div><div class="n">الفردوس</div><div class="s">منظومة المبيعات والإنتاج</div></div></div>
  <nav class="nav">${nav}</nav>
  <div class="side-foot">${avatar(user[0])}<div class="grow"><div class="nm">${user[0]}</div><div class="rl">${user[1]}</div></div>${icon('logout', 18)}</div>
</aside>
<div class="main">
  <header class="top">
    <div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
    <div class="sp"></div>${actions}
    <span class="dev"><span class="dot"></span>جهاز التجهيز 1</span><span class="dev"><span class="dot"></span>جهاز التجهيز 2</span><span class="dev"><span class="dot"></span>البصمة</span>
    <span class="iconbtn">${icon('bell', 19)}<span class="badge">4</span></span>
    <div class="when"><b class="ltr">18:42</b>الأحد 6 ديسمبر</div>
  </header>
  <div class="content">${body}</div>
</div></div></body></html>`;
}

// هيكل جهاز التجهيز
function station({ title, stationNo = 1, emp = 'سالم', body, css = '', overlay = '' }) {
  return `${head(title, css)}<body><div class="st" style="position:relative">
<header class="st-top">
  <div class="m">${mark({ side2: '#7C4A0E' })}</div><div class="n">الفردوس</div><span class="sep"></span><span class="stn">جهاز التجهيز ${stationNo}</span>
  <span style="flex:1"></span>
  <span class="conn"><span class="dot"></span>متصل بالجهاز الرئيسي</span><span class="sep"></span>
  <span class="conn">${icon('printer', 18)}طابعة الملصقات جاهزة</span><span class="sep"></span>
  <span class="time ltr">18:42</span>
  <span class="chip">${avatar(emp, 'sm')}${emp}${icon('chevD', 16)}</span>
</header>${body}${overlay}</div></body></html>`;
}

module.exports = { fmt, num, int, money, ltr, mono, kg, thumb, avatar, pill, barcode, icon, sweet, mark, markMono, lockup, lockCss, C, head, desktop, station };
