// What the user sees of the long work (jobs.js): a small button on top of
// every page with a circle that fills, the list behind it, and the window of
// one job. The windows only show the work; closing one doesn't stop it.
import * as jobs from './jobs.js';
import * as lib from './library.js';
import { h, ic, sheet, toast, $ } from './util.js';

/** icon and title; again(): go on from where it stopped; open(): look at what it found; forget(): throw that away. */
const KINDS = {
  covers: {
    icon: 'image', title: 'صور الأغاني والفنانين',
    again: () => import('./coversui.js').then((m) => m.coversFlow({ goOn: true })),
    open: () => import('./coversui.js').then((m) => m.reviewFound()),
    forget: () => import('./covers.js').then((m) => m.keep(null)),
  },
  coversSave: { icon: 'image', title: 'حفظ الصور', again: () => import('./coversui.js').then((m) => m.savePictures()), forget: () => import('./covers.js').then((m) => m.keepPick(null)) },
  newPics: { icon: 'image' },
  lyrics: { icon: 'mic', title: 'كلمات وترجمة كل الأغاني', again: () => import('./settings.js').then((m) => m.lyricsFlow()) },
  names: {
    icon: 'sparkle', title: 'ترتيب الأسماء',
    again: () => import('./claudeui.js').then((m) => m.fixNamesFlow(null, { goOn: true })),
    open: () => import('./claudeui.js').then((m) => m.reviewFound()),
    forget: () => import('./claudeui.js').then((m) => m.forgetNames()),
  },
  restore: { icon: 'download', title: 'ترجيع الأغاني', again: () => import('./ui.js').then((m) => m.restoreAgain()) },
  import: { icon: 'folder', title: 'إضافة أغاني', again: () => import('./ui.js').then((m) => m.openImport()) },
};
const kind = (j) => KINDS[j.kind] || { icon: 'clock' };
const percent = (j) => { const p = jobs.part(j); return p == null ? '' : `${Math.floor(p * 100)}%`; };

/** What it is doing now, in one line. */
function lineOf(j) {
  if (j.state === 'waiting') return 'يستنى دوره…';
  if (j.state !== 'running') return j.note || '';
  return navigator.onLine === false && !['import', 'restore'].includes(j.kind) ? 'ما فيش إنترنت، نستنو فيه يرجع…' : j.text || 'يبدأ…';
}

const R = 9, C = 2 * Math.PI * R;
function ring() {
  const el = h('span.jring', { html: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="${R}"/><circle class="a" cx="12" cy="12" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg>` });
  el.set = (p) => { el.classList.toggle('free', p == null); el.querySelector('.a').setAttribute('stroke-dashoffset', String(C * (1 - (p == null ? 0.25 : p)))); };
  return el;
}

const watched = new Set(); // jobs whose own window is open: they say it there, not in a toast
export const watch = (job) => { watched.add(job); return () => watched.delete(job); };

// ---------------------------------------------------------------- the button on top

let pill = null, circle = null, label = null, wide = null;

function drawPill() {
  if (!pill) return;
  const all = lib.settings.bgJobs ? jobs.list().filter((j) => j.state !== 'done') : [];
  const run = all.filter(jobs.active), found = all.find((j) => j.state === 'ready'), half = all.find((j) => j.state === 'paused');
  const show = all.length > 0;
  if (show !== document.body.classList.contains('has-jobs')) {
    // the page moves down to make room; someone in the middle of a list keeps their place
    const v = $('#view'), at = v.scrollTop, was = v.scrollHeight;
    document.body.classList.toggle('has-jobs', show);
    if (at > 0) v.scrollTop = at + v.scrollHeight - was;
  }
  pill.classList.toggle('hidden', !show);
  if (!show) return;
  const parts = run.map(jobs.part).filter((p) => p != null);
  const p = run.length ? (parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null) : 1;
  circle.set(p);
  pill.dataset.state = run.length ? 'run' : found ? 'ready' : 'paused';
  const now = run.length ? [p == null ? '…' : `${Math.floor(p * 100)}%`, run.length > 1 ? ` · ${run.length} أشغال` : ''].join('') : found ? found.note : 'كمّل من وين وقفت';
  if (label.textContent !== now) label.textContent = now;
  pill.classList.toggle('dot', !!run.length && !!found);
  pill.setAttribute('aria-label', run.length ? `${run.map((j) => j.title).join('، ')}: ${now}` : now);
}

function tapPill() {
  const all = jobs.list().filter((j) => j.state !== 'done');
  if (all.length === 1 && all[0].state === 'ready' && kind(all[0]).open) kind(all[0]).open();
  else openList();
}

// ---------------------------------------------------------------- one job, in the list or in its window

const small = (label, onclick, cls = '') => h('button.btn.sm' + (cls ? '.' + cls : ''), { onclick }, label);

function forget(j) {
  const k = kind(j);
  jobs.drop(j);
  if (k.forget) k.forget();
}

/** The buttons that fit its state. close(): shuts the window they are in. */
function buttons(j, close, btn) {
  const k = kind(j), out = [];
  if (jobs.active(j)) return [btn('إيقاف', () => jobs.stop(j))];
  if (j.state === 'ready' || (j.state === 'paused' && j.has && k.open)) out.push(btn('شوفها', () => { close(); k.open(); }, j.state === 'ready' ? 'primary' : ''));
  if (j.state === 'paused' && k.again) out.push(btn('كمّل', () => { close(); k.again(); }, 'primary'));
  if (j.state !== 'done') out.push(btn('امسحها', () => forget(j), 'ghost'));
  return out;
}

export function openList() {
  let off = null;
  const box = h('div.jlist');
  const rows = new Map();
  const close = sheet(box, { title: 'الشغل الجاري', onClose: () => off && off() });
  const row = (j) => {
    const r = ring(), sub = h('small.ellipsis'), stats = h('small.muted'), pct = h('b.jpct'), acts = h('div.jacts');
    const el = h('div.jrow', { 'data-kind': j.kind }, h('div.row.gap', h('span.jicon', r, ic(kind(j).icon)), h('div.grow', h('b', j.title), sub, stats), pct), acts);
    let state = '';
    return { el, draw() {
      const p = jobs.part(j);
      r.set(jobs.active(j) ? p : 1);
      el.dataset.state = j.state;
      sub.textContent = lineOf(j);
      stats.textContent = [j.total && j.state !== 'ready' ? `${j.done} من ${j.total}` : '', jobs.active(j) ? j.stats : ''].filter(Boolean).join(' · ');
      pct.textContent = jobs.active(j) ? percent(j) : '';
      if (state !== j.state) { state = j.state; acts.replaceChildren(...buttons(j, close, small)); }
    } };
  };
  const draw = () => {
    const now = jobs.list().filter((j) => j.state !== 'done');
    for (const [j, r] of rows) if (!now.includes(j)) { r.el.remove(); rows.delete(j); }
    for (const j of now) { if (!rows.has(j)) { const r = row(j); rows.set(j, r); box.append(r.el); } rows.get(j).draw(); }
    if (!now.length) close();
  };
  draw();
  off = jobs.on(draw);
}

/** The window of one job. It closes without stopping the work (unless the switch is off). */
export function show(job) {
  const count = h('p.jcount'), bar = h('div.bar', h('i')), line = h('p.muted.jline'), stats = h('p.jstats'), foot = h('div.row.gap.jfoot');
  const unwatch = watch(job);
  let off = null, state = '';
  const close = sheet(h('div.dialog.jwin', count, bar, stats, line, foot), { title: job.title, onClose: () => {
    unwatch();
    if (off) off();
    if (!lib.settings.bgJobs && jobs.active(job)) jobs.stop(job);
  } });
  const big = (text, onclick, cls = '') => h('button.btn.wide' + (cls ? '.' + cls : ''), { onclick }, text);
  const draw = () => {
    if (job.state === 'gone' || (job.state !== 'done' && !jobs.list().includes(job))) { close(); return; }
    const p = jobs.part(job), on = jobs.active(job);
    bar.hidden = !on;
    bar.firstChild.style.width = (p == null ? 0 : p * 100) + '%';
    count.textContent = on && job.total ? `${job.done} من ${job.total}` : '';
    stats.textContent = on ? job.stats : '';
    line.textContent = lineOf(job);
    line.classList.toggle('big', !on);
    if (state === job.state) return;
    state = job.state;
    foot.replaceChildren(...(on ? [lib.settings.bgJobs ? big('كمّل في الخلفية', close, 'primary') : null, big('إيقاف', () => jobs.stop(job))].filter(Boolean)
      : job.state === 'done' ? [big('تم', close, 'primary')]
      : [...buttons(job, close, big).slice(0, 2), big('بعدين', close, 'ghost')]));
  };
  draw();
  off = jobs.on((j) => { if (j === job) draw(); });
  return close;
}

// ---------------------------------------------------------------- start

export async function init() {
  circle = ring(); label = h('span.jlabel'); wide = h('span.jin', circle, label);
  pill = $('#jobs');
  pill.replaceChildren(wide);
  pill.onclick = tapPill;
  jobs.on((j, what) => {
    if (what === 'state' && j.state === 'done' && jobs.list().includes(j)) {
      if (!watched.has(j) && j.note) toast(j.note, { error: j.bad, ms: 5000 });
      jobs.drop(j); // (comes back here to draw)
      return;
    }
    if (what === 'state' && j.state === 'paused' && !j.old && !watched.has(j)) toast(j.note, { error: true, ms: 5000 });
    drawPill();
  });
  lib.on('settings', (k) => { if (k === 'bgJobs') drawPill(); });
  window.addEventListener('online', drawPill);
  const titles = Object.fromEntries(Object.entries(KINDS).filter(([, k]) => k.again).map(([k, v]) => [k, v.title]));
  if (lib.tracks.size) await jobs.restore(titles);
  drawPill();
}
