// The greeting's little picture (morning, day, evening, night) and the
// occasions: Ramadan, the two Eids, Mawlid, the Hijri and the new year, and
// Libya's official days (Law 5 of 2012). An occasion changes the picture and
// the words of the greeting and washes the page with its colours.
//
// Hijri dates come from the phone's own Umm al-Qura calendar. The moon may be
// seen a day earlier or later in Libya, so the user can move it (hijriShift).
import * as lib from './library.js';
import { h } from './util.js';

const HIJRI = (() => { try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' }); } catch { return null; } })();

/** { d, m, y } in the Hijri calendar, or null on a phone that has no such calendar. */
export function hijri(date = new Date(), shift = 0) {
  if (!HIJRI) return null;
  const at = new Date(date.getFullYear(), date.getMonth(), date.getDate() + shift, 12);
  const p = Object.fromEntries(HIJRI.formatToParts(at).map((x) => [x.type, parseInt(x.value, 10)]));
  return p.month > 0 && p.month <= 12 && p.year > 1300 && p.year < 1600 ? { d: p.day, m: p.month, y: p.year } : null;
}

// ---------------------------------------------------------------- pictures (64×64)

const pic = (inner, cls) => h('span.hello-art' + (cls ? '.' + cls : ''), { 'aria-hidden': 'true', html: `<svg viewBox="0 0 64 64">${inner}</svg>` });
const star = (x, y, r, cls = 'tw') => `<path class="${cls}" style="transform-origin:${x}px ${y}px;animation-delay:${((x * 7 + y * 3) % 17) / 10}s" d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}z" fill="#ffe9a8"/>`;
const rays = (cx, cy, a, b, n, w = 2.6) => Array.from({ length: n }, (_, i) => { const t = (i * 2 * Math.PI) / n; return `<path d="M${(cx + Math.cos(t) * a).toFixed(1)} ${(cy + Math.sin(t) * a).toFixed(1)}L${(cx + Math.cos(t) * b).toFixed(1)} ${(cy + Math.sin(t) * b).toFixed(1)}" stroke="#ffc24a" stroke-width="${w}" stroke-linecap="round"/>`; }).join('');
const sun = (cx, cy, r) => `<g class="spin" style="transform-origin:${cx}px ${cy}px">${rays(cx, cy, r + 4.5, r + 9.5, 10)}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffc24a"/><circle cx="${cx - r * 0.3}" cy="${cy - r * 0.3}" r="${r * 0.45}" fill="#ffe08f" opacity=".8"/>`;
const cloud = (x, y, s, fill, cls) => `<g class="${cls}"><path transform="translate(${x} ${y}) scale(${s})" d="M6 16a6 6 0 0 1 0-12 8 8 0 0 1 15-1 6.5 6.5 0 0 1 1 13z" fill="${fill}"/></g>`;
const crescent = (x, y, s, fill = '#ffe08f') => `<path transform="translate(${x} ${y}) scale(${s})" d="M10 -14A15 15 0 1 0 14 8 12.5 12.5 0 0 1 10 -14z" fill="${fill}"/>`;

const SCENES = {
  morning: () => pic(`<g class="rise">${sun(32, 34, 11)}</g><path d="M4 46h56v12a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#3f9d8f"/><path d="M4 48q14-8 28 0t28 0v10a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#58b8a6"/>`),
  day: () => pic(`${sun(30, 28, 12)}${cloud(24, 32, 1.35, '#ffffff', 'drift')}${cloud(3, 40, 0.8, '#dfe9f5', 'drift slow')}`),
  evening: () => pic(`<g class="sink"><circle cx="32" cy="34" r="14" fill="#ff8a4c"/><circle cx="28" cy="30" r="6" fill="#ffc09b" opacity=".7"/></g><path d="M4 42h56v16a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#27496b"/><path class="ripple" d="M20 47h24M24 52h16M28 57h8" stroke="#ffb07f" stroke-width="2.4" stroke-linecap="round"/>`),
  night: () => pic(`${crescent(30, 34, 1.25)}${star(47, 17, 6)}${star(54, 36, 4)}${star(13, 14, 4)}`),
  // a sleepy bedside lamp for the hours after midnight
  late: () => pic(`<path class="glow" d="M18 34h28l10 26H8z" fill="#ffe08f" opacity=".35"/><g class="nod"><path d="M22 10h20l7 22H15z" fill="#b39cf5"/><path d="M22 10h9l-3 22H15z" fill="#cbb9ff" opacity=".7"/><path d="M24.5 22q2.5 2.6 5 0M34.5 22q2.5 2.6 5 0" stroke="#3a2a6b" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M29.5 27q2.5 2 5 0" stroke="#3a2a6b" stroke-width="1.8" fill="none" stroke-linecap="round"/></g><path d="M32 32v22M22 58h20" stroke="#8574b5" stroke-width="4" stroke-linecap="round"/>${star(53, 12, 4)}`),
};

const flag = '<path d="M9 8v52" stroke="#d9c39a" stroke-width="3.4" stroke-linecap="round"/><g class="wave"><path d="M11 11q11-5 22 0t22 0v28q-11 5-22 0t-22 0z" fill="#111"/><path d="M11 11q11-5 22 0t22 0v7q-11 5-22 0t-22 0z" fill="#e70013"/><path d="M11 32q11-5 22 0t22 0v7q-11 5-22 0t-22 0z" fill="#239e46"/><path d="M34.6 20.6a5.2 5.2 0 1 0 0 8.8 4.2 4.2 0 1 1 0-8.8z" fill="#fff"/><path d="M38.4 21.8l.9 2.2 2.4.2-1.9 1.5.6 2.3-2-1.3-2 1.3.6-2.3-1.9-1.5 2.4-.2z" fill="#fff"/></g>';
const lantern = '<g class="swing"><path d="M32 3v7" stroke="#d9a441" stroke-width="2.4" stroke-linecap="round"/><circle cx="32" cy="12" r="2.6" fill="none" stroke="#d9a441" stroke-width="2"/><path d="M22 23q10-12 20 0z" fill="#d9a441"/><path d="M20 23h24l-3.5 25h-17z" fill="#7a3fd6"/><path class="glow" d="M24.5 26h15l-2.4 19h-10.2z" fill="#ffd97a"/><path d="M32 24v24M21.4 34h21.2" stroke="#d9a441" stroke-width="1.8"/><path d="M19 23h26M22.5 49h19" stroke="#d9a441" stroke-width="3.2" stroke-linecap="round"/><path d="M27 52h10l-2 6h-6z" fill="#d9a441"/></g>';
const burst = (x, y, r, c, d) => `<g class="boom" style="transform-origin:${x}px ${y}px;animation-delay:${d}s">${Array.from({ length: 9 }, (_, i) => { const t = (i * 2 * Math.PI) / 9; return `<path d="M${(x + Math.cos(t) * r * 0.4).toFixed(1)} ${(y + Math.sin(t) * r * 0.4).toFixed(1)}L${(x + Math.cos(t) * r).toFixed(1)} ${(y + Math.sin(t) * r).toFixed(1)}" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`; }).join('')}</g>`;

// ---------------------------------------------------------------- the list

// on(the date in both calendars) → true on its days. long: a whole month.
// wash: its two colours. hang: what hangs over the page.
export const LIST = [
  { id: 'ramadan', key: 'occRamadan', name: 'رمضان', title: 'رمضان كريم', sub: (g, m) => (m && m.m === 9 ? `${m.d} رمضان` : 'كل عام وأنتم بخير'), on: (g, m) => m && m.m === 9, long: true, wash: ['#f0b53e', '#7a3fd6'], hang: 'lantern', art: () => pic(`${lantern}${crescent(52, 22, 0.5)}${star(12, 16, 4)}`) },
  { id: 'fitr', key: 'occEid', name: 'عيد الفطر', title: 'عيدكم مبارك', sub: () => 'عيد فطر سعيد', on: (g, m) => m && m.m === 10 && m.d <= 3, wash: ['#3fd0b6', '#f2b84b'], hang: 'star', art: () => pic(`${crescent(30, 36, 1.3)}<g class="swing" style="transform-origin:46px 4px"><path d="M46 4v14" stroke="#ffe08f" stroke-width="1.8"/>${star(46, 25, 8, '')}</g>${star(14, 14, 4)}${star(55, 48, 4)}`) },
  { id: 'arafa', key: 'occEid', name: 'يوم عرفة', title: 'يوم عرفة', sub: () => 'تقبّل الله منا ومنكم', on: (g, m) => m && m.m === 12 && m.d === 9, wash: ['#d9a441', '#8a6b3d'], art: () => pic(`${sun(46, 16, 7)}<path d="M4 56l18-30 9 12 7-9 22 27z" fill="#b98d57"/><path d="M4 56l18-30 5 7-7 23z" fill="#d6ab74"/><path d="M27.5 27.5v-9" stroke="#fff" stroke-width="3.4" stroke-linecap="round" transform="translate(-5.5 0)"/>`) },
  { id: 'adha', key: 'occEid', name: 'عيد الأضحى', title: 'عيدكم مبارك', sub: () => 'عيد أضحى مبارك', on: (g, m) => m && m.m === 12 && m.d >= 10 && m.d <= 13, wash: ['#58b868', '#f2b84b'], hang: 'star', art: () => pic('<g class="nod" style="transform-origin:32px 58px"><path d="M22 44v13M29 46v11M39 46v11M45 44v13" stroke="#5a4334" stroke-width="3.6" stroke-linecap="round"/><path d="M18 40a8 8 0 0 1 1-13 9 9 0 0 1 14-7 9 9 0 0 1 14 5 8 8 0 0 1 2 15 9 9 0 0 1-12 5 9 9 0 0 1-11 0 8 8 0 0 1-8-5z" fill="#fff"/><path d="M8 25q0-9 9-9t9 9q0 12-9 12T8 25z" fill="#5a4334"/><path d="M9 21q-7-1-6 5 3 3 6-1M25 21q7-1 6 5-3 3-6-1" fill="#5a4334"/><circle cx="13.5" cy="25" r="1.7" fill="#fff"/><circle cx="20.5" cy="25" r="1.7" fill="#fff"/><path d="M9 17q8-9 16 0-8 3-16 0z" fill="#fff"/></g>') },
  { id: 'hijri', key: 'occHijri', name: 'رأس السنة الهجرية', title: 'عام سعيد', sub: (g, m) => (m ? `1 محرم ${m.y}` : 'كل عام وأنتم بخير'), on: (g, m) => m && m.m === 1 && m.d === 1, wash: ['#3fd0b6', '#2554d4'], hang: 'star', art: () => pic(`${crescent(28, 34, 1.4, '#9feee0')}${star(46, 30, 9)}${star(52, 12, 4)}`) },
  { id: 'mawlid', key: 'occHijri', name: 'المولد النبوي', title: 'مولد مبارك', sub: () => 'صلّوا على النبي ﷺ', on: (g, m) => m && m.m === 3 && m.d === 12, wash: ['#3fe0a0', '#f2b84b'], hang: 'lantern', art: () => pic('<path d="M12 60V30M32 60V22M52 60V30" stroke="#fff6e0" stroke-width="7" stroke-linecap="round"/><path d="M12 46h0M32 40h0" stroke="#3fae7f"/><path d="M8.5 40l7 5M8.5 50l7 5M28.5 34l7 5M28.5 46l7 5M48.5 40l7 5M48.5 50l7 5" stroke="#3fae7f" stroke-width="2.6"/><path class="flame" style="transform-origin:12px 25px" d="M12 12q6 7 0 13-6-6 0-13z" fill="#ffb03a"/><path class="flame" style="transform-origin:32px 17px;animation-delay:.3s" d="M32 3q6 8 0 14-6-6 0-14z" fill="#ffb03a"/><path class="flame" style="transform-origin:52px 25px;animation-delay:.6s" d="M52 12q6 7 0 13-6-6 0-13z" fill="#ffb03a"/>') },
  { id: 'newyear', key: 'occNewYear', name: 'رأس السنة', title: 'سنة سعيدة', sub: (g) => `كل عام وأنتم بخير، ${g.m === 12 ? g.y + 1 : g.y}`, on: (g) => (g.m === 12 && g.d === 31) || (g.m === 1 && g.d === 1), wash: ['#6ee7ff', '#ff7ab6'], hang: 'star', art: () => pic(`${burst(22, 22, 15, '#ffc24a', 0)}${burst(46, 30, 12, '#ff7ab6', 0.7)}${burst(26, 48, 10, '#6ee7ff', 1.3)}`) },
  { id: 'feb17', key: 'occNational', name: '17 فبراير', title: '17 فبراير', sub: () => 'كل عام وليبيا بخير', on: (g) => g.m === 2 && g.d === 17, wash: ['#e70013', '#239e46'], hang: 'flag', art: () => pic(flag) },
  { id: 'labour', key: 'occNational', name: 'عيد العمال', title: 'عيد العمال', sub: () => 'يعطيكم الصحة', on: (g) => g.m === 5 && g.d === 1, wash: ['#f2b84b', '#5aa9ff'], art: () => pic(`<g class="spin" style="transform-origin:36px 28px">${Array.from({ length: 8 }, (_, i) => `<rect x="32" y="8" width="8" height="9" rx="2" fill="#f2b84b" transform="rotate(${i * 45} 36 28)"/>`).join('')}<circle cx="36" cy="28" r="14.5" fill="#f2b84b"/><circle cx="36" cy="28" r="6" fill="#1b1722"/></g><path d="M10 56l20-20" stroke="#9fb2c8" stroke-width="7" stroke-linecap="round"/><path d="M26 32a9 9 0 0 1 12-7l-5 6 4 4 6-5a9 9 0 0 1-11 11z" fill="#c4d2e2"/>`) },
  { id: 'martyrs', key: 'occNational', name: 'يوم الشهيد', title: 'يوم الشهيد', sub: () => 'الله يرحم شهداءنا', on: (g) => g.m === 9 && g.d === 16, wash: ['#8fa39a', '#3b4a45'], art: () => pic('<path d="M26 58V34h12v24z" fill="#fff6e0"/><path d="M26 34h12v6q-3 4-5 0-3 5-7 0z" fill="#e6d8c4"/><path class="flame" style="transform-origin:32px 32px" d="M32 10q9 11 0 21-9-10 0-21z" fill="#ffb03a"/><path d="M14 58h36" stroke="#8fa39a" stroke-width="4" stroke-linecap="round"/>') },
  { id: 'liberation', key: 'occNational', name: 'يوم التحرير', title: 'عيد التحرير', sub: () => 'كل عام وليبيا بخير', on: (g) => g.m === 10 && g.d === 23, wash: ['#239e46', '#e70013'], hang: 'flag', art: () => pic(flag) },
  { id: 'independence', key: 'occNational', name: 'عيد الاستقلال', title: 'عيد الاستقلال', sub: () => 'كل عام وليبيا بخير', on: (g) => g.m === 12 && g.d === 24, wash: ['#e70013', '#239e46'], hang: 'flag', art: () => pic(flag) },
];

// ---------------------------------------------------------------- today

let trial = null; // shown from the settings, until the app is closed or it is tapped again
export const tryOut = (id) => { trial = trial === id ? null : id; wash(); return trial; };
export const trying = () => trial;

const days = (date) => [{ d: date.getDate(), m: date.getMonth() + 1, y: date.getFullYear() }, hijri(date, +lib.settings.hijriShift || 0)];

/** The occasion of a day, or null. */
export function today(date = new Date()) {
  if (trial) return LIST.find((o) => o.id === trial) || null;
  if (!lib.settings.occasions) return null;
  const [g, m] = days(date);
  const all = LIST.filter((o) => lib.settings[o.key] && o.on(g, m));
  return all.find((o) => !o.long) || all[0] || null; // a single day comes before a whole month
}

const scene = (hr) => (hr < 5 ? 'late' : hr < 11 ? 'morning' : hr < 16 ? 'day' : hr < 19 ? 'evening' : 'night');

/** { title, sub, art } of the greeting now. sub is '' on an ordinary day. */
export function greeting(date = new Date()) {
  const hr = date.getHours(), o = today(date), S = lib.settings;
  const mark = S.helloArt ? '' : hr < 5 || hr >= 18 ? ' 🌙' : hr < 12 ? ' ☀️' : '';
  if (o) return { title: o.title, sub: o.sub(...days(date)), art: S.helloArt ? o.art() : null, occasion: o };
  return { title: (hr < 5 ? 'سهرة طرب' : hr < 12 ? 'صباح الخير' : hr < 18 ? 'مساء الخير' : 'مساء الطرب') + mark, sub: '', art: S.helloArt ? SCENES[scene(hr)]() : null, occasion: null };
}

const BITS = {
  lantern: ['#f0b53e', '<path d="M8 0v6M4 10q4-5 8 0zM3.5 10h9l-1.4 9H4.9zM5.5 19h5l-1 3h-3z"/>'],
  star: ['#ffe08f', '<path d="M8 0v7M8 7l1.8 4 4.2.4-3.2 2.9.9 4.3L8 16.4l-3.7 2.2.9-4.3L2 11.4l4.2-.4z"/>'],
};
/** A string of small things hanging across the top of the first page. */
export function garland(o) {
  if (!o || !o.hang) return null;
  const n = 9, at = (i) => { const t = (i + 0.5) / n; return [t * 100, 5 + 16 * 4 * t * (1 - t)]; };
  const one = (i) => {
    const [x, y] = at(i);
    if (o.hang === 'flag') return h('i', { style: { left: x + '%', top: y + 'px', animationDelay: -i * 0.37 + 's' }, html: `<svg viewBox="0 0 16 22"><path d="M1 0h14L8 17z" fill="${['#e70013', '#f4f4f4', '#239e46'][i % 3]}"/></svg>` });
    const [c, d] = BITS[o.hang];
    return h('i', { style: { left: x + '%', top: y + 'px', animationDelay: -i * 0.37 + 's' }, html: `<svg viewBox="0 0 16 22" fill="${i % 2 ? o.wash[0] : c}" stroke="${i % 2 ? o.wash[0] : c}" stroke-width=".9" stroke-linejoin="round">${d}</svg>` });
  };
  return h('div.garland', { 'aria-hidden': 'true' }, h('span', { html: '<svg viewBox="0 0 100 24" preserveAspectRatio="none"><path d="M0 5Q50 37 100 5" fill="none" stroke="currentColor" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>' }), Array.from({ length: n }, (_, i) => one(i)));
}

/** Wash the pages with the colours of the day's occasion (or take them off). */
export function wash() {
  const r = document.documentElement, o = today();
  if (o && lib.settings.occTint) {
    r.dataset.occ = o.id;
    r.style.setProperty('--occ1', o.wash[0]); r.style.setProperty('--occ2', o.wash[1]);
  } else delete r.dataset.occ;
}

/** Now, on every change of its settings, and when the app is opened on another day. */
export function init() {
  wash();
  lib.on('settings', (k) => { if (/^(occ|hijriShift)/.test(k)) wash(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wash(); });
}
