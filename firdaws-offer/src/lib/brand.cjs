// هوية حلويات الفردوس: الألوان والشعار
const C = {
  ink: '#24150F', cocoa: '#2A1810', cocoa2: '#3A2218', cocoa3: '#52331F',
  honey: '#E0A234', honeyD: '#B8771A', honeyDD: '#8E5712', honeyL: '#FBEFD2',
  cream: '#FFF6E2', paper: '#FFFBF3',
  pist: '#5E7F2B', pistL: '#8FAE4B', pom: '#B5382F',
};

// قطعة البقلاوة باللوزة — علامة الشعار
function mark(opts = {}) {
  const c = Object.assign({ top: C.honey, side1: C.honeyD, side2: C.honeyDD, almond: C.cream, seam: '#D8B36E' }, opts);
  return `<svg class="fd-mark" viewBox="0 0 120 112" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<path d="M9 55 L60 93 L111 55 L111 68 L60 106 L9 68 Z" fill="${c.side2}" stroke="${c.side2}" stroke-width="6" stroke-linejoin="round"/>
<path d="M9 55 L60 93 L111 55 L111 61 L60 99 L9 61 Z" fill="${c.side1}" stroke="${c.side1}" stroke-width="6" stroke-linejoin="round"/>
<path d="M60 14 L111 52 L60 90 L9 52 Z" fill="${c.top}" stroke="${c.top}" stroke-width="6" stroke-linejoin="round"/>
<path d="M36 52 C43 39 67 37 86 52 C67 67 43 65 36 52 Z" fill="${c.almond}"/>
<path d="M45 52.5 C55 49.5 68 49.5 78 52" fill="none" stroke="${c.seam}" stroke-width="2.2" stroke-linecap="round"/>
</svg>`;
}
// نسخة بلون واحد للطباعة الحرارية
function markMono(color = '#000', paper = '#fff') {
  return `<svg class="fd-mark" viewBox="0 0 120 112" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<path d="M9 62 L60 100 L111 62" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>
<path d="M9 71 L60 109 L111 71" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" opacity=".55"/>
<path d="M60 12 L111 50 L60 88 L9 50 Z" fill="${color}" stroke="${color}" stroke-width="6" stroke-linejoin="round"/>
<path d="M36 50 C43 37 67 35 86 50 C67 65 43 63 36 50 Z" fill="${paper}"/>
</svg>`;
}
// الشعار الكامل أفقي
function lockup({ dark = false, size = 1, latin = true } = {}) {
  const k = dark ? C.honey : '#8A5A1A';
  const n = dark ? C.cream : C.ink;
  const l = dark ? '#BCA596' : '#7A5B4B';
  return `<div class="fd-lock" style="--s:${size}">
  <div class="fd-lock-m">${mark(dark ? { side2: '#7C4A0E' } : {})}</div>
  <div class="fd-lock-t"><div class="fd-k" style="color:${k}">حلويات</div><div class="fd-n" style="color:${n}">الفردوس</div>${latin ? `<div class="fd-l" style="color:${l}">ALFERDOOS SWEETS</div>` : ''}</div>
</div>`;
}
const lockCss = `
.fd-lock{display:inline-flex;align-items:center;gap:calc(16px*var(--s));direction:rtl}
.fd-lock-m{width:calc(96px*var(--s));flex:none;line-height:0}
.fd-lock-t{line-height:1;text-align:right}
.fd-k{font:600 calc(16px*var(--s))/1 "Readex Pro";margin-bottom:calc(7px*var(--s))}
.fd-n{font:400 calc(62px*var(--s))/.92 "Rakkas"}
.fd-l{font:500 calc(9.5px*var(--s))/1 "Readex Pro";letter-spacing:.36em;direction:ltr;text-align:right;margin-top:calc(9px*var(--s))}
.fd-mark{display:block;width:100%;height:auto}
`;
module.exports = { C, mark, markMono, lockup, lockCss };
