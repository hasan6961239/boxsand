// The other spelling of a song: «تملي معاك — عمرو دياب» is also "Tamally Maak —
// Amr Diab". Lyrics and covers online are filed under either one, so asking
// with both finds far more. Claude (or Gemini) writes it once per song, from
// the name alone, and it is kept with the song (track.alt).
//
// It is only a help: a slow or silent answer never holds anything up. Each
// question is small, has half a minute, and a service that fails is left
// alone for a while.
import * as lib from './library.js';
import * as claude from './claude.js';
import * as ai from './ailyrics.js';
import { orStop, stopped, turn, within } from './turns.js';

export const BATCH = 12;
const WAIT = 30000;

const rest = { claude: 0, gemini: 0 }, slow = { claude: 0, gemini: 0 };
const has = { claude: () => claude.hasClaude(), gemini: () => !!lib.key('geminiKey') };
const who = () => Object.keys(has).filter((k) => has[k]() && Date.now() >= rest[k]);
lib.on('settings', (k) => { if (/^(claudeKey|geminiKey|bothNames)$/.test(k)) for (const x of Object.keys(rest)) { rest[x] = 0; slow[x] = 0; } });

export const canSpell = () => !!lib.settings.bothNames && who().length > 0;
export const needsSpelling = (t) => !lib.altOf(t);

/** The names to look a song up with: as it is written, then the other spelling. */
export function namesOf(t) {
  const alt = t && t.id && lib.altOf(t);
  const out = [[t.title || '', t.artist || '']];
  if (alt && (alt.title || alt.artist)) out.push([alt.title || t.title, alt.artist || t.artist]);
  return out;
}

/** One question to one service. The clock starts when its turn comes. */
const ask = (k, part, signal) => turn(k, async () => {
  const w = within(WAIT, signal);
  try {
    const p = k === 'claude' ? claude.otherSpelling(part, { signal: w.signal }) : ai.otherSpelling(part, { signal: w.signal });
    const got = await orStop(p, w.signal);
    slow[k] = 0;
    return got;
  } catch (e) {
    if (signal && signal.aborted) throw stopped();
    const late = w.signal.aborted;
    if (e.badKey) rest[k] = Date.now() + 3600e3;
    else if (e.limit) rest[k] = Date.now() + 60e3;
    else if (++slow[k] >= 2) { rest[k] = Date.now() + 10 * 60e3; slow[k] = 0; }
    throw late ? Object.assign(new Error('الذكاء الاصطناعي تأخر في الرد'), { late: true }) : e;
  } finally { w.done(); }
}, signal);

const asking = new Map(); // song → the question it is in

/**
 * Ask for the other spelling of these songs (those that have none yet).
 * onProgress(done, total). Throws when no service answered.
 */
export async function spell(tracks, { onProgress, signal } = {}) {
  const all = tracks.filter((t) => t && lib.tracks.has(t.id) && needsSpelling(t));
  const others = new Set(), todo = [...all];
  while (todo.length) {
    if (signal && signal.aborted) throw stopped();
    const part = [];
    while (todo.length && part.length < BATCH) {
      const t = todo.shift();
      if (asking.has(t.id)) others.add(asking.get(t.id)); else if (needsSpelling(t)) part.push(t);
    }
    if (!part.length) break;
    const p = one(part, signal).finally(() => { for (const t of part) asking.delete(t.id); });
    p.catch(() => {});
    for (const t of part) asking.set(t.id, p);
    await p;
    onProgress && onProgress(all.length - todo.length, all.length);
  }
  for (const p of others) await orStop(p.catch(() => {}), signal);
}

async function one(part, signal) {
  let got = null, err = null;
  for (const k of who()) {
    try { got = await ask(k, part, signal); break; } catch (e) { if (e.aborted) throw e; err = err || e; }
  }
  if (!got) throw err || new Error('الذكاء الاصطناعي ما ردّش');
  for (let k = 0; k < part.length; k++) {
    const t = part[k], r = got.get(k + 1) || {};
    if (!lib.tracks.has(t.id)) continue;
    const patch = { alt: { of: lib.nameKey(t), title: r.title || '', artist: r.artist || '' } };
    if ((r.title || r.artist) && !t.lyricsData) patch.lyricsChecked = false; // worth asking again
    await lib.updateTrack(t.id, patch, { silent: true });
  }
}
