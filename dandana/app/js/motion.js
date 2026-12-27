// The small motions of buttons and pages. Each one has its own switch
// (features.js, «الحركات») and none of them runs when the phone is set to
// reduce motion. Only transform/opacity move wherever that is possible.
import * as lib from './library.js';
import { $, $$, h, ic, hooks, hasArabic } from './util.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Is this motion switched on (and allowed by the phone)? */
export const on = (key) => !!(lib.settings.motion && lib.settings[key]) && !calm.matches;

const svg = (box, inner, cls = '') => h('span', { html: `<svg viewBox="${box}" class="${cls}" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>` }).firstChild;
const over = (a, ms) => new Promise((r) => { a.onfinish = a.oncancel = r; setTimeout(r, ms + 200); });
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** The motions that are plain CSS look at these marks on <html>. */
const MARKS = { mWait: 'hop', mEmpty: 'empty', mModes: 'modes', mSearch: 'search', mTabs: 'ring' };
export function marks() {
  for (const [key, name] of Object.entries(MARKS)) document.documentElement.toggleAttribute('data-m-' + name, on(key));
}

export function init() {
  marks();
  hooks.danger = (b) => (on('mDelete') ? gulp(b) : null);
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.btn');
    if (b && !b.disabled && on('mLabels')) hopLabel(b);
  }, true);
  const again = () => { marks(); tabRing(true); };
  lib.on('settings', (k) => { if (/^(m[A-Z]|motion|theme|tab[DR])/.test(k)) again(); });
  calm.addEventListener('change', again);
  addEventListener('resize', () => tabRing(true));
  dragTabs();
}

// ---------------------------------------------------------------- the ring of light under the tabs

// a colour for each tab: on dark, on light
const TINT = { home: ['#6ee7ff', '#0b86a3'], library: ['#ff7ab6', '#c22f78'], discover: ['#8f9dff', '#4a59d6'], reels: ['#ffbe5c', '#b06c00'], radio: ['#b27dff', '#7a3fd6'] };
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
let ring = null, frame = 0, held = false;
// two springs: the head runs ahead, the tail is softer and follows, so the ring
// stretches between the two tabs and closes again when the tail arrives
const S = { a: 0, va: 0, b: 0, vb: 0, to: 0, trip: 1, t: 0 };

function stops() {
  const dark = document.documentElement.dataset.dark !== '0';
  const box = $('#tabs').getBoundingClientRect();
  return $$('#tabs a:not(.hidden)').map((a) => { const r = a.querySelector('.tab-ic').getBoundingClientRect(); return { a, x: r.left - box.left + r.width / 2, c: rgb(TINT[a.dataset.tab][dark ? 0 : 1]) }; });
}

export function tabRing(jump) {
  if (!on('mTabs')) { cancelAnimationFrame(frame); frame = 0; ring && ring.remove(); ring = null; return; }
  if (!ring) { ring = h('i.tab-ring'); $('#tabs').prepend(ring); jump = true; }
  const own = lib.settings.mTabColors, all = stops();
  for (const s of all) s.a.style.setProperty('--tc', own ? `rgb(${s.c})` : 'var(--accent)');
  const cur = all.find((s) => s.a.classList.contains('on'));
  ring.style.opacity = cur ? 1 : 0;
  if (!cur || held) return;
  aim(cur.x, jump || document.hidden, all);
}

function aim(x, jump, all) {
  S.to = x; S.trip = Math.max(1, Math.abs(S.b - x)); S.all = all;
  if (jump) { Object.assign(S, { a: x, b: x, va: 0, vb: 0 }); cancelAnimationFrame(frame); frame = 0; paint(); return; }
  if (!frame) { S.t = performance.now(); frame = requestAnimationFrame(step); }
}

function step(now) {
  let dt = Math.min(0.034, (now - S.t) / 1000);
  S.t = now;
  for (; dt > 0; dt -= 0.004) {
    const d = Math.min(0.004, dt);
    S.va += (-235 * (S.a - S.to) - 22 * S.va) * d; S.a += S.va * d;
    const home = 1 - Math.min(1, Math.abs(S.b - S.to) / S.trip), k = 62 + 155 * home;
    S.vb += (-k * (S.b - S.to) - 2 * Math.sqrt(k) * 0.78 * S.vb) * d; S.b += S.vb * d;
  }
  const still = !held && Math.abs(S.a - S.to) + Math.abs(S.b - S.to) < 0.4 && Math.abs(S.va) + Math.abs(S.vb) < 6;
  if (still) { S.a = S.b = S.to; S.va = S.vb = 0; }
  paint();
  frame = still || !ring ? 0 : requestAnimationFrame(step);
}

function paint() {
  if (!ring) return;
  const from = Math.min(S.a, S.b), R = 18;
  ring.style.transform = `translate3d(${(from - R).toFixed(1)}px,0,0)`;
  ring.style.width = (Math.abs(S.a - S.b) + 2 * R).toFixed(1) + 'px';
  if (!lib.settings.mTabColors) { ring.style.color = ''; return; }
  // the colour belongs to where the head is, so it blends on the way
  const p = [...S.all].sort((m, n) => m.x - n.x), i = Math.max(0, p.findIndex((s) => s.x >= S.a));
  const hi = S.a > p[p.length - 1].x ? p[p.length - 1] : p[i], lo = p[Math.max(0, p.indexOf(hi) - 1)];
  const f = hi === lo ? 1 : clamp((S.a - lo.x) / (hi.x - lo.x), 0, 1);
  ring.style.color = `rgb(${lo.c.map((v, n) => Math.round(v + (hi.c[n] - v) * f))})`;
}

/** Slide a finger along the bar: the light follows it and lands on the nearest tab. */
function dragTabs() {
  const nav = $('#tabs');
  let x0 = null, all = null, near = null;
  nav.addEventListener('touchstart', (e) => { x0 = ring ? e.touches[0].clientX : null; near = null; }, { passive: true });
  nav.addEventListener('touchmove', (e) => {
    if (x0 == null || !ring) return;
    const x = e.touches[0].clientX;
    if (!held && Math.abs(x - x0) < 14) return;
    if (!held) { held = true; all = stops(); }
    const at = all.map((s) => s.x);
    aim(clamp(x - nav.getBoundingClientRect().left, Math.min(...at), Math.max(...at)), false, all);
    near = all.reduce((m, s) => (Math.abs(s.x - S.to) < Math.abs(m.x - S.to) ? s : m));
  }, { passive: true });
  const drop = (go) => {
    x0 = null;
    if (!held) return;
    held = false;
    if (go && near && !near.a.classList.contains('on')) location.hash = near.a.getAttribute('href'); else tabRing();
  };
  nav.addEventListener('touchend', () => drop(true));
  nav.addEventListener('touchcancel', () => drop(false));
}

// ---------------------------------------------------------------- favourites

const HEART = 'M12 20.5s-7.6-4.5-9.4-9.3C1.4 7.9 3.6 4.5 7 4.5c2 0 3.5 1.1 5 2.9 1.5-1.8 3-2.9 5-2.9 3.4 0 5.6 3.4 4.4 6.7-1.8 4.8-9.4 9.3-9.4 9.3z';

/**
 * The heart leaps off its button, sinks back in, and is thrown up again as a
 * drop of its new colour that sets into a heart at the top of the throw.
 * Call it after the button already shows its new state.
 */
export async function heart(b, liked) {
  const icon = b && b.querySelector('svg');
  if (!icon || !on('mHeart') || !b.offsetParent || b._leap) return;
  const r = icon.getBoundingClientRect(), size = r.width;
  const colour = getComputedStyle(b).color, soft = 'color-mix(in srgb, currentColor 55%, transparent)';
  const full = (fill) => svg('0 0 24 24', `<path d="${HEART}" ${fill ? 'fill="currentColor"' : ''} stroke="currentColor" stroke-width="1.9"/>`);
  const rose = getComputedStyle(document.documentElement).getPropertyValue('--rose').trim() || '#ef5d7e';
  const before = h('i', { style: { color: liked ? colour : rose } }, full(!liked));
  const drop = h('i.drop', { style: { background: liked ? rose : soft, color: colour } });
  const after = h('i', { style: { color: liked ? rose : colour } }, full(liked));
  const well = h('i.well');
  const box = h('div.leap', { style: { left: r.left + 'px', top: r.top + 'px', width: size + 'px', height: size + 'px' } }, well, before, drop, after);
  document.body.append(box);
  b._leap = true; b.classList.add('leaping');
  const run = (el, frames, ms, delay = 0, easing = 'linear') => el.animate(frames, { duration: ms, delay, easing, fill: 'both' });
  run(before, [
    { transform: 'none', opacity: 1, easing: 'cubic-bezier(.2,.8,.4,1)' },
    { transform: `translateY(${-size * 0.6}px) rotate(14deg)`, opacity: 1, offset: 0.55, easing: 'cubic-bezier(.6,0,.9,.4)' },
    { transform: `translateY(${size * 0.25}px) scale(.45,.2)`, opacity: 0 }], 300);
  run(well, [{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'none', offset: 0.25 }, { opacity: 1, transform: 'none', offset: 0.6 }, { opacity: 0, transform: 'scale(.4)' }], 760);
  // the throw: height v·t − g·t²/2, one full turn, a drop up to the top and a heart on the way down
  const N = 14, up = size * 2.4, path = [];
  for (let i = 0; i <= N; i++) { const t = i / N; path.push([up * 4 * t * (1 - t), t]); }
  const T = 560, D = 330;
  run(drop, path.map(([y, t]) => ({ transform: `translateY(${-y + size * 0.1 * (1 - t)}px) scale(${0.35 + 0.35 * Math.min(1, t * 5)})`, opacity: t < 0.3 ? 1 : t < 0.5 ? 1 - (t - 0.3) * 5 : 0 })), T, D);
  run(after, path.map(([y, t]) => ({ transform: `translateY(${-y}px) rotate(${-360 * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2)}deg) scale(${t < 0.3 ? 0.5 : 0.5 + 0.5 * Math.min(1, (t - 0.3) * 5)})`, opacity: t < 0.28 ? 0 : Math.min(1, (t - 0.28) * 6) })), T, D);
  const land = run(box, [{ transform: 'none' }, { transform: 'scale(1.16,.8)' }, { transform: 'scale(.95,1.08)' }, { transform: 'none' }], 240, D + T, 'ease-out');
  await over(land, D + T + 240);
  box.remove(); b._leap = false; b.classList.remove('leaping');
}

// ---------------------------------------------------------------- letters

/** The letters of a text, with their marks; لا is one. */
export function letters(text) {
  const out = [];
  for (const c of text) {
    const last = out[out.length - 1];
    if (last && (/\p{M}/u.test(c) || (last === 'ل' && /[اأإآ]/.test(c)))) out[out.length - 1] += c; else out.push(c);
  }
  return out;
}

/**
 * Cut the word in `el` into pieces that can move on their own. Every piece is
 * the whole word with all but one letter clipped away, so Arabic letters keep
 * exactly the shape and the place they have in the word, in every browser's
 * own font. Returns [{el, box}] (box: the letter's place on the screen), or
 * null when the text takes more than one line.
 */
export function cut(el) {
  const text = el.textContent, node = el.firstChild, whole = el.getBoundingClientRect(), r = document.createRange(), out = [];
  if (!node || node.nodeType !== 3) return null;
  let at = 0;
  for (const c of letters(text)) {
    r.setStart(node, at); r.setEnd(node, at += c.length);
    const box = r.getBoundingClientRect();
    if (!c.trim() || !box.width) continue;
    if (out.length && Math.abs(box.top - out[0].box.top) > box.height / 2) return null;
    const x = box.left - whole.left;
    out.push({ box, el: h('span.lt', { 'aria-hidden': 'true', style: {
      clipPath: `inset(-30% ${(whole.right - box.right - 0.4).toFixed(2)}px -30% ${(x - 0.4).toFixed(2)}px)`,
      transformOrigin: `${(x + box.width / 2).toFixed(1)}px 60%`,
    } }, text) });
  }
  if (!out.length) return null;
  el.classList.add('cut');
  el.replaceChildren(h('span.ghost', text), ...out.map((p) => p.el));
  return out;
}
/** Put the plain text back. */
function mend(el, text) {
  if (!el.classList.contains('cut')) return;
  el.classList.remove('cut');
  if (el.querySelector(':scope > .ghost')) el.textContent = text;
}

/** The words on a button take a small wave of jumps when it is pressed. */
function hopLabel(b) {
  let label = b.querySelector(':scope > span') || (b.children.length ? null : b);
  if (!label || label.children.length || b._hop) return;
  const text = label.textContent;
  if (!text.trim() || text.length > 26) return;
  const bare = label === b;
  if (bare) { label = h('span', text); b.replaceChildren(label); }
  const parts = cut(label);
  if (!parts) { if (bare) b.textContent = text; return; }
  b._hop = true;
  const gap = Math.min(26, 260 / parts.length);
  parts.forEach((p, i) => p.el.animate([
    { transform: 'none' }, { transform: 'scaleY(.82)', offset: 0.18 }, { transform: 'translateY(-6px) scaleY(1.06)', offset: 0.5 }, { transform: 'translateY(0) scaleY(.93)', offset: 0.8 }, { transform: 'none' },
  ], { duration: 340, delay: i * gap, easing: 'ease-in-out' }));
  setTimeout(() => {
    b._hop = false;
    if (label.parentNode !== b) return; // the button has been drawn again meanwhile
    mend(label, text);
    if (bare && label.textContent === text) b.textContent = text;
  }, 360 + gap * parts.length);
}

// ---------------------------------------------------------------- delete

/** The bin on a delete button swallows the word letter by letter. Resolves when it has shut. */
async function gulp(b) {
  const text = b.textContent.trim();
  const rtl = hasArabic(text);
  const bin = svg('0 0 24 26', '<g class="lid"><path d="M4 7.5h16M9.5 7.5V5h5v2.5"/></g><path d="M5.7 11l1.1 12h10.4l1.1-12"/><path class="fill" d="M6.9 12.4l.9 9.8h8.4l.9-9.8z"/>', 'bin');
  const word = h('span.word', text);
  b.style.width = b.getBoundingClientRect().width + 'px';
  b.classList.add('gulping');
  b.replaceChildren(bin, word);
  const parts = cut(word) || [];
  b.setAttribute('aria-label', text);
  const lid = bin.querySelector('.lid'), fill = bin.querySelector('.fill');
  const mouth = bin.getBoundingClientRect(), mx = mouth.left + mouth.width / 2, my = mouth.top + mouth.height * 0.3;
  lid.animate([{ transform: 'none' }, { transform: `translate(0,-3px) rotate(${rtl ? 28 : -28}deg)` }], { duration: 130, fill: 'forwards', easing: 'ease-out' });
  const gap = Math.min(75, 420 / Math.max(1, parts.length)), fly = 300;
  let last = null;
  parts.forEach((p, i) => {
    const r = p.box, dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
    last = p.el.animate([
      { transform: 'none', opacity: 1, easing: 'cubic-bezier(.2,.7,.5,1)' },
      { transform: `translate(${dx * 0.5}px, -24px) rotate(${rtl ? 40 : -40}deg) scale(.9)`, opacity: 1, offset: 0.5, easing: 'cubic-bezier(.5,0,.9,.5)' },
      { transform: `translate(${dx}px, ${dy}px) rotate(${rtl ? 110 : -110}deg) scale(.2)`, opacity: 0 }], { duration: fly, delay: 90 + i * gap, fill: 'forwards' });
    const at = 90 + i * gap + fly * 0.92;
    fill.animate([{ transform: `scaleY(${i / parts.length})` }, { transform: `scaleY(${(i + 1) / parts.length})` }], { duration: 110, delay: at, fill: 'forwards', easing: 'ease-out' });
    bin.animate([{ transform: 'none' }, { transform: 'scale(1.08,.94)' }, { transform: 'none' }], { duration: 110, delay: at });
  });
  if (last) await over(last, 90 + parts.length * gap + fly);
  const shut = lid.animate([{ transform: `translate(0,-3px) rotate(${rtl ? 28 : -28}deg)` }, { transform: 'none' }], { duration: 110, fill: 'forwards', easing: 'ease-in' });
  await over(shut, 110);
  await new Promise((r) => setTimeout(r, 90));
}

// ---------------------------------------------------------------- download

const waves = new Map(); // download id → its ring, kept while the rows are drawn again and again

/**
 * A ring that fills as the song comes in, around a wave whose height and speed
 * are the speed of the download itself. Ends in a tick, or a flat red line.
 */
export function tide(d) {
  let w = waves.get(d.id);
  if (!w) {
    const el = h('div.tide', { role: 'progressbar', 'aria-label': 'التنزيل' }, svg('0 0 48 48',
      '<circle class="t0" cx="24" cy="24" r="21"/><circle class="t1" cx="24" cy="24" r="21" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 24 24)"/><path class="tw"/>'), h('small'));
    w = { el, arc: el.querySelector('.t1'), line: el.querySelector('.tw'), num: el.querySelector('small'), p: 0, rate: 0, seen: null, phase: 0, open: 0, tick: 0, raf: 0, t: 0 };
    waves.set(d.id, w);
  }
  const now = performance.now(), goes = ['transfer', 'cobalt', 'server'].includes(d.status);
  if (goes && w.seen && now - w.seen.t > 200) {
    const v = Math.max(0, d.progress - w.seen.p) / ((now - w.seen.t) / 1000);
    w.rate += (v - w.rate) * 0.45;
    w.seen = { p: d.progress, t: now };
  } else if (!w.seen) w.seen = { p: d.progress, t: now };
  w.d = d;
  w.el.dataset.state = d.status;
  w.el.setAttribute('aria-valuenow', Math.round(d.progress * 100));
  if (!w.raf) { w.t = now; w.raf = requestAnimationFrame((t) => roll(w, t)); }
  return w.el;
}

function roll(w, now) {
  const d = w.d, dt = Math.min(0.05, (now - w.t) / 1000);
  w.t = now;
  const done = d.status === 'done', bad = d.status === 'error' || d.status === 'cancelled', idle = d.status === 'queued';
  const near = (k, to, speed) => { w[k] += clamp(to - w[k], -speed * dt, speed * dt); };
  near('open', idle ? 0 : 1, 3.2);
  near('tick', done ? 1 : 0, 6);
  if (!idle) w.p += ((done ? 1 : d.progress) - w.p) * Math.min(1, dt * 7);
  // a quarter of the file each second or faster is the tallest wave
  const amp = done || bad ? 0 : idle ? 0 : 1.4 + 5.4 * Math.min(1, w.rate / 0.25);
  w.amp = (w.amp || 0) + (amp - (w.amp || 0)) * Math.min(1, dt * (bad ? 20 : 5));
  w.phase += dt * (3 + 9 * Math.min(1, w.rate / 0.25));
  w.arc.setAttribute('stroke-dasharray', `${(w.p * 100).toFixed(1)} 100`);
  w.line.setAttribute('d', shape(w));
  const show = !idle && !done && !bad && w.open > 0.9;
  w.num.textContent = show ? Math.round(w.p * 100) + '%' : '';
  const over = (done && w.tick >= 1 && w.p > 0.995) || (bad && w.amp < 0.05) || (idle && w.open === 0);
  const seen = document.contains(w.el);
  if (!seen && !w.gone) w.gone = now;
  if (seen) w.gone = 0;
  w.raf = over || (w.gone && now - w.gone > 800) ? 0 : requestAnimationFrame((t) => roll(w, t));
}

/** Arrow → flat line → wave → tick, all one path. */
function shape(w) {
  const e = w.open, y0 = w.d.status === 'done' || w.d.status === 'error' || w.d.status === 'cancelled' ? 24 : 24 - 3 * e;
  if (w.tick > 0) { // the flat line folds into a tick
    const k = w.tick, mix = (a, b) => (a + (b - a) * k).toFixed(1);
    return `M${mix(12, 15.5)} ${mix(24, 24.5)}L${mix(21, 21.5)} ${mix(24, 30.5)}L${mix(36, 33)} ${mix(24, 18)}`;
  }
  if (e < 1) { // the arrow's head opens flat, its stem shrinks into it
    const k = e * e * (3 - 2 * e), half = 7 + 5 * k, tip = 31 - (31 - y0) * k, side = 24 - (24 - y0) * k, stem = 14 + (y0 - 14) * k;
    return `M${24 - half} ${side}L24 ${tip}L${24 + half} ${side}` + (k < 0.96 ? `M24 ${stem}L24 ${tip}` : '');
  }
  let p = '';
  for (let x = 12; x <= 36; x += 1.5) {
    const edge = Math.min(1, (x - 12) / 5, (36 - x) / 5);
    p += `${p ? 'L' : 'M'}${x} ${(y0 + Math.sin(x * 0.52 - w.phase) * w.amp * edge).toFixed(2)}`;
  }
  return p;
}

// ---------------------------------------------------------------- theme, lists, covers

/** Change the look inside a circle that opens from where the finger was. */
export async function reveal(e, change) {
  if (!on('mTheme') || !document.startViewTransition || document.hidden) { await change(); return; }
  const r = e && e.currentTarget && e.currentTarget.getBoundingClientRect ? e.currentTarget.getBoundingClientRect() : null;
  const x = r ? r.left + r.width / 2 : innerWidth / 2, y = r ? r.top + r.height / 2 : innerHeight / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  let changed = false;
  const once = async () => { if (!changed) { changed = true; await change(); } };
  document.documentElement.setAttribute('data-revealing', '');
  try {
    const t = document.startViewTransition(once);
    await t.ready;
    document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 420, easing: 'cubic-bezier(.45,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
    await t.finished;
  } catch { await once(); } finally { document.documentElement.removeAttribute('data-revealing'); }
}

let lastSeg = null;
/** The marker of a row of modes pours from the old one to the new one. */
export function pour(seg) {
  const cur = seg.querySelector('.on');
  if (!cur || !on('mModes')) return;
  const n = seg.children.length, pill = h('i.pill');
  const at = { s: cur.offsetLeft, e: seg.scrollWidth - cur.offsetLeft - cur.offsetWidth };
  Object.assign(pill.style, { left: at.s + 'px', right: at.e + 'px' });
  seg.prepend(pill);
  const was = lastSeg && lastSeg.n === n && performance.now() - lastSeg.t < 1500 ? lastSeg : null;
  lastSeg = { ...at, n, t: performance.now() };
  // remembered while the page stays open, so the next page knows where it came from
  seg.addEventListener('click', () => { lastSeg.t = performance.now(); }, true);
  if (!was || was.s === at.s) return;
  const right = at.s > was.s; // the leading edge is quick, the other one drags behind
  const quick = { duration: 300, easing: 'cubic-bezier(.2,.8,.3,1)' }, slow = { duration: 460, easing: 'cubic-bezier(.45,.05,.2,1.15)' };
  pill.animate({ left: [was.s + 'px', at.s + 'px'] }, right ? slow : quick);
  pill.animate({ right: [was.e + 'px', at.e + 'px'] }, right ? quick : slow);
}

/** A cover flies in an arc to where the song went. */
export function fly(from, to) {
  if (!from || !to || !on('mFly')) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const side = Math.min(a.width, 120), copy = from.cloneNode(true);
  const box = h('div.flying', { 'aria-hidden': 'true', style: { left: a.left + (a.width - side) / 2 + 'px', top: a.top + (a.height - side) / 2 + 'px', width: side + 'px', height: side + 'px' } }, copy);
  copy.removeAttribute('id');
  Object.assign(copy.style, { position: 'relative', left: '0', top: '0', width: '100%', height: '100%', margin: '0', transform: 'none', visibility: 'visible' });
  document.body.append(box);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const run = box.animate([
    { transform: 'none', opacity: 1 },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 70}px) scale(.7) rotate(-6deg)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(.12) rotate(8deg)`, opacity: 0.3 }], { duration: 620, easing: 'cubic-bezier(.45,.05,.55,.95)' });
  over(run, 620).then(() => { box.remove(); to.animate([{ transform: 'none' }, { transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' }); });
}

// ---------------------------------------------------------------- share

/**
 * Share choices thrown out on an arc from one round button.
 * items: [{ icon, label, colour, fn }]. fn may return a promise.
 */
export function fan(items, title = 'شارك') {
  items = items.filter(Boolean);
  const wrap = h('div.fan', { role: 'dialog', 'aria-label': title });
  const hub = h('button.hub', { 'aria-label': 'إغلاق', type: 'button' }, ic('close'));
  const say = h('b.fan-say', title);
  const R = Math.min(128, innerWidth * 0.33), n = items.length, spread = Math.min(150, 48 * (n - 1));
  const still = !on('mShare');
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    document.removeEventListener('keydown', esc);
    wrap.classList.add('shut');
    for (const el of wrap.querySelectorAll('.petal')) if (!still) el.animate([{ transform: el._to }, { transform: 'translate(0,0) scale(.2)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => wrap.remove(), still ? 0 : 240);
  };
  const esc = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', esc);
  const petals = items.map((it, i) => {
    const ang = ((-90 + (n > 1 ? spread / 2 - (spread * i) / (n - 1) : 0)) * Math.PI) / 180;
    const x = Math.cos(ang) * R, y = Math.sin(ang) * R;
    const el = h('button.petal', { type: 'button', onclick: async (e) => {
      e.stopPropagation();
      el.classList.add('picked');
      if (!still) for (const o of petals) if (o !== el) o.animate([{ transform: o._to, opacity: 1 }, { transform: 'translate(0,0) scale(.2)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
      let ok = true;
      try { ok = (await it.fn()) !== false; } catch { ok = false; }
      if (ok) { el.querySelector('.disc').replaceChildren(ic('check')); say.textContent = it.done || 'تمام ✓'; }
      setTimeout(close, ok && !still ? 650 : 0);
    } }, h('span.disc', ic(it.icon)), h('small', it.label));
    el._to = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    el.style.transform = el._to;
    el.style.setProperty('--pc', it.colour || 'var(--accent)');
    if (!still) el.animate([{ transform: 'translate(0,0) scale(.2) rotate(-40deg)', opacity: 0 }, { transform: `translate(${x * 1.12}px, ${y * 1.12}px) scale(1.06)`, opacity: 1, offset: 0.7 }, { transform: el._to, opacity: 1 }], { duration: 380, delay: 60 + i * 55, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' });
    return el;
  });
  wrap.append(h('div.fan-mid', ...petals, hub, say));
  wrap.onclick = close;
  document.body.append(wrap);
  return close;
}
