// Long work (pictures, lyrics for the whole library, names, bringing songs
// back, adding songs) lives here and not in a window, so closing the window
// or going to another page doesn't stop it. jobsui.js draws it.
//
// A job's state: waiting (another one uses the same files) → running → done,
// or ready (it found something the user has to look at), or paused (it stopped
// half way and can go on).
import * as db from './db.js';

const all = [], subs = new Set(), lanes = new Map();
let n = 0, saving = null;

export const list = () => all;
export const active = (j) => j.state === 'waiting' || j.state === 'running';
export const busy = () => all.some(active);
export const find = (kind) => all.find((j) => j.kind === kind);
/** 0…1, or null while there is nothing to count. */
export const part = (j) => (j.part != null ? j.part : j.total ? Math.min(1, j.done / j.total) : null);

/** fn(job, what) on every change; what = 'tell' (only the numbers moved) or 'state'. */
export function on(fn) { subs.add(fn); return () => subs.delete(fn); }
function changed(job, what) {
  for (const fn of subs) { try { fn(job, what); } catch (e) { console.error(e); } }
  if (what === 'state') save(); else if (!saving) saving = setTimeout(save, 3000);
}

/** What is needed to offer it again after the app was closed. */
function save() {
  clearTimeout(saving); saving = null;
  db.kvSet('jobs', all.filter((j) => j.state !== 'done').map((j) => ({ kind: j.kind, title: j.title, state: j.state, done: j.done, total: j.total, note: j.note, has: j.has }))).catch(() => {});
}

function add(kind, title, state, more) {
  const job = {
    id: ++n, kind, title, state, done: 0, total: 0, part: null, text: '', stats: '', note: '', has: 0, ctl: new AbortController(), ...more,
    /** {done, total, part, text, stats, has: how many results are waiting to be looked at} */
    tell(p) { Object.assign(job, p); changed(job, 'tell'); },
  };
  job.signal = job.ctl.signal;
  all.push(job);
  return job;
}

/**
 * Start a job. run(job) does the work, watching job.signal and calling job.tell;
 * it returns {state: 'done' | 'ready' | 'paused' | 'gone', note, bad}, or throws.
 * lane: jobs with the same lane wait for each other. many: more than one may be there.
 * A job of this kind that is already going is returned instead of a second one.
 */
export function start(kind, { title, run, lane = null, many = false }) {
  const old = many ? null : find(kind);
  if (old && active(old)) return old;
  for (const j of all.filter((x) => x.kind === kind && !active(x))) all.splice(all.indexOf(j), 1);
  const job = add(kind, title, lane && lanes.has(lane) ? 'waiting' : 'running');
  const before = (lane && lanes.get(lane)) || Promise.resolve();
  job.promise = (async () => {
    await before;
    let r;
    try {
      if (job.signal.aborted) r = { state: 'gone' };
      else {
        if (job.state !== 'running') { job.state = 'running'; changed(job, 'state'); }
        r = (await run(job)) || {};
      }
    } catch (e) {
      if (!e.aborted) console.warn('job', kind, e);
      r = e.aborted || job.signal.aborted ? { state: 'gone' } : { state: 'paused', note: e.message || String(e), error: e };
    }
    job.error = r.error || null;
    job.bad = !!(r.bad || r.error);
    job.note = r.note || '';
    job.text = '';
    job.state = r.state || 'done';
    if (job.state === 'gone') all.splice(all.indexOf(job), 1);
    changed(job, 'state');
    return job;
  })();
  if (lane) {
    const mine = job.promise.catch(() => {});
    lanes.set(lane, mine);
    mine.then(() => { if (lanes.get(lane) === mine) lanes.delete(lane); });
  }
  changed(job, 'state');
  return job;
}

export function stop(job) { job.ctl.abort(); }

/** Take a finished or paused job off the list. */
export function drop(job) {
  const i = all.indexOf(job);
  if (i < 0 || active(job)) return;
  all.splice(i, 1);
  changed(job, 'state');
}

/** Put back what was left when the app was closed. titles: the kinds that can go on. */
export async function restore(titles) {
  const saved = (await db.kvGet('jobs', null)) || [];
  for (const s of saved) {
    if (!titles[s.kind] || find(s.kind)) continue;
    const ready = s.state === 'ready';
    const j = add(s.kind, titles[s.kind], ready ? 'ready' : 'paused', { done: s.done || 0, total: s.total || 0, has: s.has || 0, old: true });
    j.note = ready || s.state === 'paused' ? s.note || '' : 'وقف لما تسكّر التطبيق';
  }
  if (all.length) changed(all[0], 'state');
  return all.filter((j) => j.old);
}
