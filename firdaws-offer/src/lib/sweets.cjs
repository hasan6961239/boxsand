// رسومات الأصناف — أيقونات مسطحة بألوان الهوية (viewBox 64×64)
const P = {
  dark: '#3A2218', choc: '#6B3F2A', choc2: '#8A553A', honey: '#E0A234', gold: '#F1C56B', caramel: '#B8771A', deep: '#8E5712',
  cream: '#FFF3DC', white: '#FFFBF3', pist: '#8FAE4B', pistD: '#5E7F2B', berry: '#C2413B', berryD: '#9A2E2A', pink: '#F4BDB4',
  biscuit: '#E3BD82', sponge: '#F4DCA8', coffee: '#A9744F', plate: '#EADFCB',
};
const wrap = (inner) => `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;
const shadow = (cx = 32, cy = 54, rx = 22) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="3.2" fill="#3A2218" opacity=".10"/>`;

// شريحة كيك جانبية: طبقات + غطاء
function slice({ a, b, top, drip = top, deco = '' }) {
  return wrap(`${shadow(33, 54, 23)}
<defs><clipPath id="sl"><path d="M11 50 L11 30 Q11 27 14 26 L50 17 Q54 16 54 20 L54 50 Q54 52 52 52 L13 52 Q11 52 11 50 Z"/></clipPath></defs>
<g clip-path="url(#sl)"><rect x="8" y="12" width="50" height="44" fill="${a}"/>
<path d="M8 36.5 L58 27 L58 31.5 L8 41 Z" fill="${b}"/><path d="M8 46 L58 39.5 L58 44 L8 50.5 Z" fill="${b}"/>
<path d="M8 22 L58 9 L58 22.5 Q54 27 50 23.6 Q46 20.4 42.5 25.4 Q39 30.6 34.6 27.2 Q30.6 24.2 27 29.6 Q23.6 34.6 19.4 31 Q15 27.4 8 34 Z" fill="${drip}"/></g>
${deco}`);
}
// قطعة ماسية ثلاثية الأبعاد (بقلاوة/مقروض)
function diamond({ top, s1, s2, center }) {
  return wrap(`${shadow(32, 55, 22)}
<path d="M7 33 L32 50 L57 33 L57 40 L32 57 L7 40 Z" fill="${s2}" stroke="${s2}" stroke-width="3" stroke-linejoin="round"/>
<path d="M7 33 L32 50 L57 33 L57 36 L32 53 L7 36 Z" fill="${s1}" stroke="${s1}" stroke-width="3" stroke-linejoin="round"/>
<path d="M32 14 L57 31 L32 48 L7 31 Z" fill="${top}" stroke="${top}" stroke-width="3" stroke-linejoin="round"/>${center}`);
}
const almond = (cx, cy, s = 1, r = 0) => `<g transform="translate(${cx} ${cy}) rotate(${r}) scale(${s})"><path d="M-11 0 C-7 -6.5 4 -7.5 13 0 C4 7.5 -7 6.5 -11 0 Z" fill="${P.cream}"/><path d="M-6 .3 C-1 -1.2 5 -1.2 9 0" fill="none" stroke="#D8B36E" stroke-width="1.1" stroke-linecap="round"/></g>`;
const crumbs = (cx, cy, col = P.pist) => [[-6, -1], [-2, 2], [2, -2], [6, 1], [0, -4], [-3, -3.5], [4, 3.5], [-7, 2.5]].map(([x, y], i) => `<circle cx="${cx + x}" cy="${cy + y}" r="${i % 2 ? 1.5 : 1.9}" fill="${i % 3 ? col : P.pistD}"/>`).join('');

const S = {
  'slice-choc': () => slice({ a: P.choc, b: P.cream, top: P.dark, deco: `<circle cx="44" cy="15.5" r="4.2" fill="${P.berry}"/><path d="M44 11.5 Q46 7.5 49.5 7" fill="none" stroke="${P.pistD}" stroke-width="1.4" stroke-linecap="round"/>` }),
  'slice-cheese': () => slice({ a: P.cream, b: '#FCE9C0', top: P.berry, deco: `<path d="M11 47 L54 41.5 L54 50 Q54 52 52 52 L13 52 Q11 52 11 50 Z" fill="${P.biscuit}"/><circle cx="43" cy="14" r="3.6" fill="${P.berryD}"/><circle cx="35.5" cy="16.6" r="2.6" fill="${P.berryD}"/>` }),
  'slice-redvelvet': () => slice({ a: '#A8322F', b: P.white, top: P.white, deco: `<circle cx="44" cy="15" r="2.1" fill="#A8322F"/><circle cx="38" cy="17" r="1.6" fill="#A8322F"/><circle cx="49" cy="16.5" r="1.4" fill="#A8322F"/>` }),
  'slice-lotus': () => slice({ a: P.sponge, b: P.caramel, top: P.honey, deco: `<rect x="38" y="6.5" width="12" height="7.5" rx="1.6" transform="rotate(-14 44 10)" fill="${P.caramel}"/><path d="M40 9.2 l8 -2" stroke="${P.gold}" stroke-width="1" stroke-linecap="round"/>` }),
  'slice-pist': () => slice({ a: P.sponge, b: P.pist, top: P.pist, deco: crumbs(42, 15, P.pistD) }),
  tiramisu: () => wrap(`${shadow(32, 54, 22)}
<rect x="11" y="22" width="42" height="30" rx="4" fill="${P.cream}"/><rect x="11" y="31" width="42" height="6" fill="${P.coffee}"/><rect x="11" y="42" width="42" height="6" fill="${P.coffee}"/>
<path d="M11 26 Q11 22 15 22 L49 22 Q53 22 53 26 L53 28 L11 28 Z" fill="${P.choc}"/><circle cx="22" cy="24.6" r=".9" fill="${P.choc2}"/><circle cx="33" cy="25.2" r=".9" fill="${P.choc2}"/><circle cx="43" cy="24.4" r=".9" fill="${P.choc2}"/>`),
  eclair: () => wrap(`${shadow(32, 50, 24)}
<rect x="6" y="28" width="52" height="20" rx="10" fill="${P.biscuit}"/><rect x="7.5" y="35.5" width="49" height="4.2" fill="${P.cream}"/>
<path d="M8 34 Q8 26 18 26 L46 26 Q56 26 56 34 Q52 37.5 47.5 34.6 Q43 31.8 38.5 34.8 Q34 37.6 29.5 34.6 Q25 31.8 20.5 34.8 Q15 38 8 34 Z" fill="${P.dark}"/>
<path d="M17 29.6 L45 29.6" stroke="${P.choc2}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`),
  tart: () => wrap(`${shadow(32, 55, 21)}
<circle cx="32" cy="31" r="22" fill="${P.biscuit}"/><circle cx="32" cy="31" r="22" fill="none" stroke="${P.caramel}" stroke-width="2" stroke-dasharray="3.4 2.6"/>
<circle cx="32" cy="31" r="16" fill="${P.cream}"/>
<circle cx="26" cy="26" r="4.6" fill="${P.berry}"/><circle cx="37.5" cy="25" r="4" fill="${P.berryD}"/><circle cx="24.5" cy="36.5" r="3.6" fill="#3F2A5A"/><circle cx="31" cy="39.5" r="3" fill="#3F2A5A"/>
<circle cx="38.5" cy="35.5" r="5.2" fill="${P.pist}"/><circle cx="38.5" cy="35.5" r="2" fill="${P.cream}"/>`),
  roll: () => wrap(`${shadow(32, 54, 21)}
<circle cx="32" cy="31" r="21" fill="${P.sponge}"/>
<path d="M32 31 m0 -3 a3 3 0 1 1 -3 3 a7.5 7.5 0 1 1 7.5 7.5 a12 12 0 1 1 12 -12 a16.5 16.5 0 0 1 -6 12.5" fill="none" stroke="${P.choc}" stroke-width="3.6" stroke-linecap="round"/>
<circle cx="32" cy="31" r="21" fill="none" stroke="${P.caramel}" stroke-width="2"/>`),
  cupcake: () => wrap(`${shadow(32, 55, 16)}
<path d="M18 36 L46 36 L42 54 Q41.6 56 39.6 56 L24.4 56 Q22.4 56 22 54 Z" fill="${P.honey}"/>
<path d="M24.5 36 L26.5 56 M32 36 L32 56 M39.5 36 L37.5 56" stroke="${P.caramel}" stroke-width="1.6"/>
<path d="M15 34 Q13 27 21 25.6 Q20 17.5 29 17.6 Q32 10.5 38.5 15.4 Q46.5 14.8 45 23.4 Q52 26 49 34 Q48 37.6 44 37.6 L20 37.6 Q16 37.6 15 34 Z" fill="${P.pink}"/>
<circle cx="33" cy="12.5" r="3.6" fill="${P.berry}"/>`),
  torta: (v = {}) => {
    const a = v.a || P.choc, top = v.top || P.dark, d = v.deco || 'berry';
    const decoMap = {
      berry: `<circle cx="24" cy="15.5" r="3.4" fill="${P.berry}"/><circle cx="32" cy="13.6" r="3.8" fill="${P.berryD}"/><circle cx="40" cy="15.5" r="3.4" fill="${P.berry}"/>`,
      almond: almond(27, 15, .55, -18) + almond(38, 15, .55, 14),
      fruit: `<circle cx="24" cy="15.4" r="3.4" fill="${P.berry}"/><circle cx="32" cy="13.8" r="3.8" fill="${P.pist}"/><circle cx="32" cy="13.8" r="1.4" fill="${P.cream}"/><circle cx="40" cy="15.4" r="3.4" fill="${P.honey}"/>`,
      candle: `<rect x="23" y="5" width="2.4" height="11" rx="1" fill="${P.honey}"/><rect x="30.8" y="3" width="2.4" height="12.4" rx="1" fill="${P.pist}"/><rect x="38.6" y="5" width="2.4" height="11" rx="1" fill="${P.berry}"/><circle cx="24.2" cy="3.4" r="1.5" fill="${P.honey}"/><circle cx="32" cy="1.6" r="1.5" fill="${P.honey}"/><circle cx="39.8" cy="3.4" r="1.5" fill="${P.honey}"/>`,
    };
    return wrap(`<ellipse cx="32" cy="53" rx="27" ry="4.6" fill="${P.plate}"/>
<path d="M10 20 L54 20 L54 46 Q54 52 32 52 Q10 52 10 46 Z" fill="${a}"/>
<path d="M10 34 Q32 40 54 34 L54 38 Q32 44 10 38 Z" fill="${v.b || P.cream}"/>
<ellipse cx="32" cy="20" rx="22" ry="6.4" fill="${top}"/>
<path d="M10 20 Q10 26 14 26.6 Q17 27 17.6 30.5 Q18.2 33.4 21 33 Q23.6 32.6 24.4 28.8 Q25.4 26.4 28.4 27 Q31 27.6 31.6 31.6 Q32.4 35 35.2 34.4 Q37.8 33.8 38.4 29.6 Q39.2 26.6 42 27.2 Q44.8 27.6 45.6 30.4 Q46.6 32.6 49 32 Q51.4 31.2 51.4 28 Q51.8 26 54 25 L54 20 Q32 27 10 20 Z" fill="${top}"/>
${decoMap[d]}`);
  },
  baklava: () => diamond({ top: P.honey, s1: P.caramel, s2: P.deep, center: almond(31, 31, .82) }),
  'baklava-pist': () => diamond({ top: P.honey, s1: P.caramel, s2: P.deep, center: crumbs(32, 31) }),
  'baklava-cashew': () => diamond({ top: P.gold, s1: P.honey, s2: P.caramel, center: `<path d="M24 33.5 Q24 26 32 26 Q40 26 40 32 Q40 35 37 35 Q35.4 35 35 33 Q34.4 30.6 32 30.6 Q29.4 30.6 29 33.4 Q28.6 36.4 26.2 36 Q24 35.6 24 33.5 Z" fill="${P.cream}"/>` }),
  makroudh: () => diamond({ top: '#C98A3A', s1: '#7A4320', s2: '#56301A', center: `<path d="M20 31 L32 23 M26 35 L38 27 M32 39 L44 31" stroke="#8E5712" stroke-width="1.8" stroke-linecap="round"/>` }),
  basbousa: () => wrap(`${shadow(32, 55, 21)}
<path d="M10 28 L32 39 L54 28 L54 40 L32 51 L10 40 Z" fill="${P.caramel}" stroke="${P.caramel}" stroke-width="3" stroke-linejoin="round"/>
<path d="M32 15 L54 26 L32 37 L10 26 Z" fill="${P.gold}" stroke="${P.gold}" stroke-width="3" stroke-linejoin="round"/>${almond(31, 26, .7)}`),
  ghriba: () => wrap(`${shadow(32, 54, 20)}
<circle cx="32" cy="31" r="20.5" fill="${P.cream}"/><circle cx="32" cy="31" r="20.5" fill="none" stroke="${P.biscuit}" stroke-width="2"/>
<path d="M21 23 L27 27 L24 33 M41 21 L38 27 L44 32 M27 43 L31 38 L37 42" fill="none" stroke="${P.biscuit}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="32" cy="31" r="3.6" fill="${P.pist}"/>`),
  abambar: () => wrap(`${shadow(32, 54, 20)}
<circle cx="32" cy="31" r="20.5" fill="${P.gold}"/><circle cx="32" cy="31" r="20.5" fill="none" stroke="${P.caramel}" stroke-width="2"/>
<circle cx="32" cy="31" r="13.5" fill="none" stroke="${P.honey}" stroke-width="1.6" stroke-dasharray="2.4 3"/>${almond(31, 31, .86, -20)}`),
  kaak: () => wrap(`${shadow(32, 54, 21)}
<circle cx="32" cy="31" r="15" fill="none" stroke="${P.biscuit}" stroke-width="12"/><circle cx="32" cy="31" r="21" fill="none" stroke="${P.caramel}" stroke-width="1.6"/><circle cx="32" cy="31" r="9" fill="none" stroke="${P.caramel}" stroke-width="1.6"/>
${[[32, 16.5], [43, 21], [46.5, 32], [41, 42.5], [30, 45.5], [20.5, 40], [17.5, 29], [22.5, 20]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="1.7" ry="1" fill="${P.white}"/>`).join('')}`),
  kunafa: () => wrap(`${shadow(32, 55, 22)}
<circle cx="32" cy="31" r="22.5" fill="#B9B4AC"/><circle cx="32" cy="31" r="20" fill="#E58B2B"/>
<circle cx="32" cy="31" r="15.5" fill="none" stroke="#F3A94A" stroke-width="2" stroke-dasharray="4 2.6"/><circle cx="32" cy="31" r="10.5" fill="none" stroke="#F3A94A" stroke-width="2" stroke-dasharray="3 2.6"/>
${crumbs(32, 31)}`),
  mixed: () => wrap(`${shadow(32, 55, 23)}
<rect x="8" y="12" width="48" height="40" rx="5" fill="${P.white}" stroke="${P.biscuit}" stroke-width="2"/>
<path d="M21 17 L29 23 L21 29 L13 23 Z" fill="${P.honey}"/><path d="M41 17 L49 23 L41 29 L33 23 Z" fill="${P.gold}"/>
<circle cx="21" cy="41" r="6.4" fill="${P.cream}" stroke="${P.biscuit}" stroke-width="1.6"/><circle cx="21" cy="41" r="1.8" fill="${P.pist}"/>
<path d="M41 35 L49 41 L41 47 L33 41 Z" fill="#C98A3A"/><circle cx="21" cy="23" r="1.6" fill="${P.cream}"/><circle cx="41" cy="23" r="1.6" fill="${P.pist}"/>`),
  candle: () => wrap(`<rect x="14" y="20" width="6" height="34" rx="2" fill="${P.honey}"/><rect x="29" y="14" width="6" height="40" rx="2" fill="${P.pist}"/><rect x="44" y="20" width="6" height="34" rx="2" fill="${P.berry}"/>
<path d="M17 9 Q20.5 14 17 17.6 Q13.5 14 17 9 Z M32 3 Q35.5 8 32 11.6 Q28.500 8 32 3 Z M47 9 Q50.5 14 47 17.6 Q43.5 14 47 9 Z" fill="${P.honey}"/>`),
};
function sweet(key, v) { return (S[key] || S.baklava)(v); }
module.exports = { sweet, P, keys: Object.keys(S) };
