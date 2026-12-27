// Work that runs behind the screen: AI requests take turns, so two jobs don't
// hit the free per-minute limits together; anything can be stopped at once;
// and a request that broke because the phone slept is asked again.
import { sleep } from './util.js';

export const stopped = () => Object.assign(new Error('توقف'), { name: 'AbortError', aborted: true });

/** The promise, or an AbortError the moment `signal` stops (the work itself may still finish quietly). */
export function orStop(p, signal) {
  if (!signal) return p;
  return new Promise((res, rej) => {
    const off = () => rej(stopped());
    p.then(res, rej).finally(() => signal.removeEventListener('abort', off));
    if (signal.aborted) off(); else signal.addEventListener('abort', off, { once: true });
  });
}

/** A signal that also stops after `ms`. Call done() when finished. */
export function within(ms, signal) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  const t = setTimeout(stop, ms);
  if (signal) { if (signal.aborted) stop(); else signal.addEventListener('abort', stop); }
  return { signal: ctl.signal, done() { clearTimeout(t); if (signal) signal.removeEventListener('abort', stop); } };
}

const GAP = { gemini: 4000, groq: 4000, claude: 500 }; // rest between two background requests
const lines = new Map();

/** Run fn when it is this request's turn with `who` (gemini, groq or claude). */
export function turn(who, fn, signal) {
  let line = lines.get(who);
  if (!line) lines.set(who, line = { wait: [], busy: false, free: 0 });
  return new Promise((res, rej) => {
    const me = { fn, res, rej };
    if (signal) {
      if (signal.aborted) { rej(stopped()); return; }
      signal.addEventListener('abort', () => { const i = line.wait.indexOf(me); if (i >= 0) { line.wait.splice(i, 1); rej(stopped()); } }, { once: true });
    }
    line.wait.push(me);
    if (!line.busy) serve(line, GAP[who] || 0);
  });
}

async function serve(line, gap) {
  line.busy = true;
  while (line.wait.length) {
    const rest = line.free - Date.now();
    if (rest > 0) { await sleep(Math.min(rest, 500)); continue; }
    const me = line.wait.shift();
    try { me.res(await me.fn()); } catch (e) { me.rej(e); }
    line.free = Date.now() + gap;
  }
  line.busy = false;
}

// ---------------------------------------------------------------- the phone went to sleep

let left = 0; // how many times the app went out of sight or lost the connection
document.addEventListener('visibilitychange', () => { if (document.hidden) left++; });
window.addEventListener('offline', () => { left++; });
export const timesAway = () => left;
const here = () => !document.hidden && navigator.onLine !== false;

/** Wait until the app is on the screen and online. */
export async function back(signal) {
  while (!here()) await orStop(sleep(400), signal);
}

/** fn(), asked again when it failed because the app was away or offline. */
export async function steady(fn, signal) {
  for (let i = 0; ; i++) {
    const was = left;
    try { return await fn(); } catch (e) {
      if (e.aborted || (signal && signal.aborted) || i >= 3 || (was === left && here())) throw e;
      await back(signal);
    }
  }
}

/** Run fn on every item, `size` at a time. Stops at the first error. */
export async function each(items, size, fn, signal) {
  let i = 0, failed = null;
  const worker = async () => {
    while (i < items.length && !failed && !(signal && signal.aborted)) {
      const it = items[i++];
      try { await fn(it); } catch (e) { failed = failed || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  if (failed) throw failed;
}
