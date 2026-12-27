// Gets a song's lyrics and Arabic translation ready before they are needed:
// LRCLIB first (free), then the AI that listens to the song, then the
// translation when the words aren't Arabic. Everything is saved with the
// song, so the phone, the lock screen and the car screen have it offline.
//
// It runs while the app is open: for the song playing and the next few, for
// new songs, and for the whole library from the settings.
import * as lib from './library.js';
import * as ai from './ailyrics.js';
import * as claude from './claude.js';
import { getLyrics, lyricsOf, translationFor, linesOf, textHash, isForeign } from './lyrics.js';
import { player } from './player.js';
import { BATCH as SPELL, canSpell, needsSpelling, spell } from './spell.js';
import { back, orStop, stopped, timesAway } from './turns.js';
import { sleep, toast } from './util.js';

const AI_MAX_VIDEO = 80 * 1024 * 1024; // bigger clips would have to be decoded in memory first

export const canTranslate = () => claude.hasClaude() || !!lib.key('geminiKey');

// ---------------------------------------------------------------- translation

const translating = new Map();

/** Arabic for lyric lines, one for one (repeated lines are asked once). */
export async function translateLines(meta, lines, opts = {}) {
  const uniq = [...new Set(lines.map((l) => (l || '').trim()).filter((l) => /\p{L}/u.test(l)))];
  if (!uniq.length) return { lines: lines.map(() => ''), by: '' };
  const numbered = uniq.map((l, i) => `${i + 1}. ${l}`).join('\n');
  let map, by;
  if (claude.hasClaude()) {
    try { map = await claude.translateNumbered(meta, numbered, opts); by = 'Claude'; } catch (e) {
      if (e.aborted || !lib.key('geminiKey')) throw e;
    }
  }
  if (!map) {
    if (!lib.key('geminiKey')) throw new Error('الترجمة تحتاج مفتاح Claude (أو Gemini) من الإعدادات');
    map = await ai.translateNumbered(meta, numbered, opts); by = 'Gemini';
  }
  const of = new Map(uniq.map((l, i) => [l, map.get(i + 1) || '']));
  if (![...of.values()].some(Boolean)) throw new Error('الترجمة وصلت فاضية — جرّب مرة ثانية');
  return { lines: lines.map((l) => { const s = (l || '').trim(); const tr = of.get(s) || ''; return tr === s ? '' : tr; }), by };
}

/** Translate a library song's lyrics and save them with it. */
export function translateTrack(id, opts) {
  // (the job that asked may be stopped: then ask again for whoever still wants it)
  if (translating.has(id)) return translating.get(id).catch((e) => { if (e.aborted && !(opts && opts.signal && opts.signal.aborted)) return translateTrack(id, opts); throw e; });
  const p = (async () => {
    const t = lib.tracks.get(id);
    const data = lyricsOf(t);
    if (!data) throw new Error('ما فيش كلمات لهذه الأغنية');
    const src = linesOf(data);
    const r = await translateLines({ title: t.title, artist: t.artist }, src, opts);
    const tr = { lang: 'ar', by: r.by, of: textHash(src), lines: r.lines };
    await lib.updateTrack(id, { lyricsTr: tr }, { silent: true });
    return tr;
  })().finally(() => translating.delete(id));
  translating.set(id, p);
  return p;
}
export const isTranslating = (id) => translating.has(id);

export const needsTranslation = (t) => { const d = lyricsOf(t); return !!d && isForeign(d) && !translationFor(t, d); };

// ---------------------------------------------------------------- one song

const going = new Map(); // song → the work on it, so two jobs never ask for the same song

/**
 * Lyrics, timing and translation for one song, as far as the keys allow.
 * Returns {lyrics, translated, usedAI, error}. Its AI requests wait for their turn.
 */
export async function prepare(id, opts = {}) {
  while (going.has(id)) await orStop(going.get(id).catch(() => {}), opts.signal);
  const p = one(id, opts);
  going.set(id, p);
  try { return await p; } finally { going.delete(id); }
}

async function one(id, { useAI = true, translate = true, signal } = {}) {
  const bg = { signal, bg: true };
  const out = { lyrics: false, translated: false, usedAI: false, error: null };
  let t = lib.tracks.get(id);
  if (!t) return out;
  const look = () => orStop(getLyrics({ trackId: id, title: t.title, artist: t.artist, duration: t.duration }), signal);
  let data = await look();
  if (!data && canSpell() && lib.tracks.has(id) && needsSpelling(t)) {
    // ask once with the other spelling too; the songs that come next go in the same question
    try {
      await spell([...new Set([id, ...queue, ...notReady().map((x) => x.id)])].map((x) => lib.tracks.get(x)).filter((x) => x && !lyricsOf(x) && needsSpelling(x)).slice(0, SPELL), { signal });
      if (lib.altOf(t)?.title) data = await look();
    } catch (e) { if (e.aborted) throw e; console.warn('spelling', e); } // it goes on with the written name
  }
  t = lib.tracks.get(id);
  if (!t) return out;
  const listen = useAI && ai.hasAI() && (t.kind !== 'video' || (t.size || 0) <= AI_MAX_VIDEO);
  if (!data && listen && !t.aiNoLyrics) {
    out.usedAI = true;
    try { data = await ai.transcribe(id, null, bg); } catch (e) { out.error = e; }
  } else if (data && (!data.synced || data.near) && listen && lib.key('geminiKey') && !t.timingTried) {
    // words without timing (or timed for another recording) can't follow the song or show in the car: let the AI time them
    out.usedAI = true;
    try { data = await ai.transcribe(id, null, { ...bg, known: (data.plain || '').slice(0, 8000) }); } catch (e) { if (e.limit || e.badKey || e.aborted) out.error = e; }
    if (!out.error && lib.tracks.has(id)) await lib.updateTrack(id, { timingTried: true }, { silent: true });
  }
  if (signal && signal.aborted) throw stopped();
  out.lyrics = !!data;
  if (data && translate && canTranslate() && lib.tracks.has(id) && needsTranslation(lib.tracks.get(id))) {
    try { await translateTrack(id, bg); out.translated = true; } catch (e) { out.error = out.error || e; }
  }
  return out;
}

// ---------------------------------------------------------------- automatic, in the background

const queue = [];
let running = false;
let pausedUntil = 0;
let told = false;
const tried = new Set(); // once per session for songs that didn't work out

/** Ready these songs one after another (`first` puts them ahead of the rest). */
export function want(ids, { first = false } = {}) {
  const add = ids.filter((id) => lib.tracks.has(id) && !tried.has(id) && !ready(lib.tracks.get(id)));
  for (const id of add) { const i = queue.indexOf(id); if (i >= 0) queue.splice(i, 1); }
  if (first) queue.unshift(...add); else queue.push(...add);
  if (!running) pump();
}

function ready(t) {
  const d = lyricsOf(t);
  if (!d) return false;
  if (lib.settings.trAuto && canTranslate() && needsTranslation(t)) return false;
  if (!d.synced && !t.lyricsData && !t.lyricsChecked) return false; // the file's own words: there may be timed ones online
  return (!!d.synced && !d.near) || !!t.timingTried || !lib.settings.aiAuto || !lib.key('geminiKey');
}

async function pump() {
  running = true;
  try {
    while (queue.length) {
      if (!navigator.onLine || Date.now() < pausedUntil) { queue.length = 0; break; }
      const id = queue.shift();
      tried.add(id);
      const r = await prepare(id, { useAI: lib.settings.aiAuto, translate: lib.settings.trAuto }).catch((e) => ({ error: e }));
      lib.emit('prepared', id);
      if (r.error && (r.error.limit || r.error.badKey)) {
        pausedUntil = Date.now() + 10 * 60e3;
        tried.delete(id);
        if (!told) { told = true; toast('الكلمات: ' + r.error.message, { error: true, ms: 6000 }); }
      }
      await sleep(400);
    }
  } finally { running = false; }
}

export function init() {
  player.addEventListener('track', () => {
    const c = player.current;
    if (!c || c.live) return;
    const next = player.queue.slice(player.index, player.index + 4).filter((x) => x.type === 'track').map((x) => x.id);
    if (next.length) want(next, { first: true });
  });
  lib.on('added', (ids) => want(ids));
  lib.on('imported', (ids) => { if (ids.length <= 30) want(ids); }); // a whole library waits for the button in the settings
  // a new key can do what was not possible before
  lib.on('settings', (k) => { if (['geminiKey', 'groqKey', 'claudeKey', 'aiAuto', 'trAuto'].includes(k)) { tried.clear(); pausedUntil = 0; told = false; } });
}

// ---------------------------------------------------------------- the whole library

export const notReady = () => lib.list().filter((t) => !ready(t) && !(t.aiNoLyrics && !lyricsOf(t)));

/**
 * Every song that still misses lyrics or translation. onProgress({done,total,ok,translated,failed,current,note}).
 * Returns the same, with `error` when it stopped before the end. Songs already
 * done stay done, so starting again goes on from there.
 */
export async function batch(onProgress, signal) {
  const todo = notReady();
  const st = { done: 0, total: todo.length, ok: 0, translated: 0, failed: 0, current: '', note: '', error: '' };
  const tell = () => onProgress && onProgress({ ...st });
  const on = () => !(signal && signal.aborted);
  let limits = 0;
  for (let i = 0; i < todo.length && on(); i++) {
    const t = todo[i];
    st.current = t.title; st.note = '';
    tell();
    let r = {};
    if (lib.tracks.has(t.id) && !ready(t)) { // (the song playing may have been done meanwhile)
      for (let again = 0; again < 3; again++) {
        const was = timesAway();
        r = await prepare(t.id, { signal }).catch((e) => ({ error: e }));
        if (!on() || !r.error || r.error.limit || r.error.badKey || was === timesAway()) break;
        await back(signal).catch(() => {}); // the phone slept or lost the connection in the middle: ask again
      }
    } else r.lyrics = true;
    if (!on()) break;
    if (r.error && r.error.badKey) { st.error = r.error.message; break; }
    if (r.error && r.error.limit) {
      if (++limits >= 3) { st.error = r.error.message; break; }
      st.note = 'وصلنا حد الاستعمال، ننتظرو دقيقة';
      tell();
      await orStop(sleep(62000), signal).catch(() => {});
      i--; // the same song again
      continue;
    }
    limits = 0;
    if (r.lyrics) st.ok++; else st.failed++;
    if (r.translated) st.translated++;
    st.done++;
  }
  st.current = ''; st.note = '';
  tell();
  return st;
}
