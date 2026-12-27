// Lyrics from LRCLIB (free, no key). Synced (LRC) when available.
import * as lib from './library.js';
import * as media from './media.js';
import { readTags } from './tags.js';
import { alike, sameArtist } from './search.js';
import { namesOf } from './spell.js';
import { fetchTimeout, hash } from './util.js';

export function parseLRC(text) {
  const lines = [];
  for (const raw of (text || '').split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) {
      const t = +m[1] * 60 + +m[2] + (m[3] ? +('0.' + m[3].padEnd(3, '0')) : 0);
      lines.push({ t, text: words });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

async function lrclib(path) {
  const r = await fetchTimeout('https://lrclib.net/api/' + path, {}, 10000);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('lrclib ' + r.status);
  return r.json();
}

/** Letters in Arabic script, 0…1. */
export function arabicShare(s) {
  const letters = ((s || '').match(/\p{L}/gu) || []).length;
  return letters ? (s.match(/[\u0600-\u06FF]/g) || []).length / letters : 0;
}

/** Versions before 1.6 saved the lyrics inside a song file as one long line. */
const oneLine = (s) => !!s && s.length > 160 && !/\n/.test(s);
const STAMP = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g;

/** The user moved the words earlier or later (track.lyrShift, seconds). */
const moved = new WeakMap();
function shifted(data, by) {
  if (!by || !data.synced) return data;
  const m = moved.get(data);
  if (m && m.by === by) return m.out;
  const out = { ...data, synced: data.synced.map((l) => ({ ...l, t: Math.max(0, l.t + by) })) };
  moved.set(data, { by, out });
  return out;
}

/** Lyrics already known for a library song, without asking anyone: {synced, plain, source} or null. */
export function lyricsOf(t) {
  if (!t) return null;
  if (t.lyricsData) return shifted(t.lyricsData, t.lyrShift);
  let text = t.lyrics;
  if (!text) return null;
  if (oneLine(text)) {
    if ((text.match(STAMP) || []).length > 3) text = text.replace(/([^\]\s])\s*(?=\[\d{1,2}:\d{2})/g, '$1\n');
    else if (!t.tagsReread) return null; // getLyrics reads them from the file again
  }
  const synced = parseLRC(text);
  if (synced.length > 3) return shifted({ synced, plain: synced.map((l) => l.text).join('\n'), source: 'الملف' }, t.lyrShift);
  return { synced: null, plain: text, source: 'الملف' };
}

async function rereadLyrics(t) {
  let text = null;
  try {
    const b = await media.parts(t);
    if (b) text = (await readTags(b, t.fileName || '')).lyrics || null;
  } catch (e) { console.warn('lyrics tag', e); }
  if (lib.tracks.has(t.id)) await lib.updateTrack(t.id, { tagsReread: true, ...(text ? { lyrics: text } : {}) }, { silent: true });
}

/** The lines shown on screen, in order (timed ones when there are any). */
export const linesOf = (data) => (!data ? [] : data.synced && data.synced.length ? data.synced.map((l) => l.text || '') : (data.plain || '').split(/\r?\n/));
export const textHash = (lines) => hash(lines.join('\n')).toString(36);

/** The saved translation of a song's lyrics, line for line, or null (also when the lyrics changed since). */
export function translationFor(t, data) {
  const tr = t && t.lyricsTr;
  if (!tr || !tr.lines || !data) return null;
  const lines = linesOf(data);
  return tr.lines.length === lines.length && tr.of === textHash(lines) ? tr.lines : null;
}

/**
 * What to show for each line, by the language chosen in the settings:
 * the words and, for a translated song, the Arabic under them or instead of them.
 * Returns [{text, sub}].
 */
export function shownLines(data, tr) {
  const how = lib.settings.lyrLang;
  return linesOf(data).map((text, i) => {
    const ar = (tr && tr[i]) || '';
    if (!ar || how === 'orig') return { text, sub: '' };
    return how === 'ar' ? { text: ar, sub: '' } : { text, sub: ar };
  });
}

/** Words in a language other than Arabic (worth translating). */
export const isForeign = (data) => {
  const text = linesOf(data).join('\n');
  return /\p{L}{2}/u.test(text) && arabicShare(text) < 0.5;
};

const bare = (s) => (s || '').replace(/\s*[([][^)\]]*[)\]]/g, ' ').replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster|live|radio edit|single version|official).*$/i, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- finding the words online

const CHANGED = /remix|ريمكس|cover|كوفر|karaoke|كاريوكي|instrumental|موسيقى فقط|sped up|slowed|nightcore|\b8d\b|عزف/i;
/** A remix, karaoke or cover of the song, when that isn't what the user has. */
export const isOtherVersion = (found, mine) => CHANGED.test(found) && !CHANGED.test(mine);

/** How far a found name is the song's, 0…2 (2 = the same words), under any of its spellings. */
export function titleFit(names, found) {
  let best = 0;
  for (const [title, artist] of names) {
    for (const t of new Set([title, bare(title)])) {
      let r = alike(t, found);
      // "Balti - Ya Lili": the singer inside the title doesn't count
      if (r.of < 0.99 && r.back >= 0.99 && artist && alike(t, `${found} ${artist}`).of >= 0.99) r = { of: 1, back: 1 };
      if (r.of >= 0.99) best = Math.max(best, 1 + r.back);
    }
  }
  return best;
}
export const artistFits = (names, artist, title = '') => names.some(([, a]) => a && (sameArtist(a, artist) || alike(a, title).of >= 0.99));

/**
 * Best of LRCLIB's results, or null when none is this song.
 * near: the words of another recording (its length differs), so its timing may be off.
 */
function pick(list, names, duration) {
  const arabic = names.some(([t]) => arabicShare(t) > 0.5);
  let best = null;
  for (const x of list) {
    const text = x.syncedLyrics || x.plainLyrics;
    if (!text || isOtherVersion(`${x.trackName} ${x.artistName}`, names[0].join(' '))) continue;
    const fit = titleFit(names, x.trackName || '');
    if (!fit) continue;
    const diff = duration && x.duration ? Math.abs(x.duration - duration) : null;
    const singer = artistFits(names, x.artistName, x.trackName);
    // the title alone is not enough: many songs share one
    if (!singer && !(diff != null && diff <= 2 && fit > 1.99)) continue;
    let score = fit + (singer ? 3 : 0) + (x.syncedLyrics ? 1 : 0);
    if (diff != null) score += diff <= 2 ? 3 : diff <= 4 ? 2.5 : diff <= 8 ? 1 : diff <= 12 ? 0.5 : diff <= 20 ? 0 : -1;
    if (arabic && arabicShare(text) > 0.5) score += 1.5; // rather than Arabic words in Latin letters
    if (!best || score > best.score) best = { x, score, near: diff != null && diff > 4, far: diff != null && diff > 12, sure: singer && !!x.syncedLyrics && diff != null && diff <= 4 && (!arabic || arabicShare(text) > 0.5) };
  }
  return best;
}

async function search(names, duration) {
  const all = new Map();
  const ask = async (p) => { for (const x of (await lrclib('search?' + new URLSearchParams(p))) || []) all.set(x.id, x); return pick([...all.values()], names, duration); };
  let best = null;
  for (const [title, artist] of names) {
    const t = bare(title);
    if (!t) continue;
    if (artist) { best = await ask({ q: `${artist} ${t}` }); if (best && best.sure) return best; }
    best = await ask({ track_name: t }); // many are filed with the singer in the other alphabet
    if (best && best.sure) return best;
  }
  return best;
}

const RECHECK = 14 * 86400e3; // songs get added to LRCLIB all the time
const WAY = 2; // raised when the search above gets better: songs without lyrics are looked up again

/** Returns {synced:[{t,text}]|null, plain:string|null, source, near} or null. */
export async function getLyrics({ trackId, title, artist, duration }) {
  const t = trackId && lib.tracks.get(trackId);
  if (t && !t.lyricsData && !t.tagsReread && oneLine(t.lyrics)) await rereadLyrics(t);
  const have = lyricsOf(t);
  // words from the file without timing: there may be timed ones online
  if (have && (have.synced || t.lyricsData)) return have;
  if (t && t.lyricsChecked && t.lyricsWay === WAY && Date.now() - (t.lyricsCheckedAt || 0) < RECHECK) return have;
  let data = null;
  try {
    let hit = null, near = false, far = false;
    if (artist && title && duration) {
      const p = new URLSearchParams({ artist_name: artist, track_name: title, duration: String(Math.round(duration)) });
      hit = await lrclib('get?' + p);
      if (hit && !hit.syncedLyrics && !hit.plainLyrics) hit = null; // marked instrumental, or empty
    }
    if (!hit || !hit.syncedLyrics) { // words only: there may be timed ones
      const b = await search(t ? namesOf(t) : [[title || '', artist || '']], duration);
      if (b && (!hit || (b.x.syncedLyrics && !b.far))) ({ x: hit, near, far } = b);
    }
    const synced = hit && hit.syncedLyrics ? parseLRC(hit.syncedLyrics) : null;
    const timed = synced && synced.length && !far;
    const plain = hit ? hit.plainLyrics || (synced || []).map((l) => l.text).join('\n') : '';
    if (timed || plain) data = { synced: timed ? synced : null, plain: plain || null, source: 'LRCLIB', ...(near ? { near: true } : {}) };
  } catch {
    return have; // offline — don't cache the miss
  }
  if (have && !(data && data.synced)) data = null; // the file's own words are as good
  if (t) await lib.updateTrack(t.id, { ...(data ? { lyricsData: data } : {}), lyricsChecked: true, lyricsCheckedAt: Date.now(), lyricsWay: WAY }, { silent: true });
  return data ? (t ? lyricsOf(t) : data) : have;
}
