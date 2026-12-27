// Lyrics from LRCLIB (free, no key). Synced (LRC) when available.
import * as lib from './library.js';
import * as media from './media.js';
import { readTags } from './tags.js';
import { fetchTimeout, hash, norm } from './util.js';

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

/** Lyrics already known for a library song, without asking anyone: {synced, plain, source} or null. */
export function lyricsOf(t) {
  if (!t) return null;
  if (t.lyricsData) return t.lyricsData;
  let text = t.lyrics;
  if (!text) return null;
  if (oneLine(text)) {
    if ((text.match(STAMP) || []).length > 3) text = text.replace(/([^\]\s])\s*(?=\[\d{1,2}:\d{2})/g, '$1\n');
    else if (!t.tagsReread) return null; // getLyrics reads them from the file again
  }
  const synced = parseLRC(text);
  if (synced.length > 3) return { synced, plain: synced.map((l) => l.text).join('\n'), source: 'الملف' };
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

/** Words in a language other than Arabic (worth translating). */
export const isForeign = (data) => {
  const text = linesOf(data).join('\n');
  return /\p{L}{2}/u.test(text) && arabicShare(text) < 0.5;
};

const bare = (s) => (s || '').replace(/\s*[([][^)\]]*[)\]]/g, ' ').replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster|live|radio edit|single version|official).*$/i, '').replace(/\s+/g, ' ').trim();

/** Best search result for this song, or null when none is clearly it. */
function pick(list, { title, artist, duration }) {
  const nt = norm(title), nb = norm(bare(title)), na = norm(artist);
  let best = null, bestScore = 0;
  for (const x of list || []) {
    if (!x.syncedLyrics && !x.plainLyrics) continue;
    const xt = norm(x.trackName), xb = norm(bare(x.trackName)), xa = norm(x.artistName);
    const diff = duration && x.duration ? Math.abs(x.duration - duration) : null;
    let score = xt === nt || (nb && xb === nb) ? 4 : (nb.length > 3 && xb.length > 3 && (xb.includes(nb) || nb.includes(xb))) ? 1 : 0;
    if (!score) continue;
    const sameArtist = na && xa && (xa.includes(na) || na.includes(xa));
    if (sameArtist) score += 3;
    if (diff != null) score += diff <= 3 ? 3 : diff <= 8 ? 1 : diff > 20 ? -4 : 0;
    // the title alone is not enough: many songs share one
    if (!sameArtist && !(diff != null && diff <= 4)) continue;
    if (x.syncedLyrics) score += 1;
    if (score > bestScore) { best = x; bestScore = score; }
  }
  return bestScore >= 4 ? best : null;
}

const RECHECK = 14 * 86400e3; // songs get added to LRCLIB all the time

/** Returns {synced:[{t,text}]|null, plain:string|null, source} or null. */
export async function getLyrics({ trackId, title, artist, duration }) {
  const t = trackId && lib.tracks.get(trackId);
  if (t && !t.lyricsData && !t.tagsReread && oneLine(t.lyrics)) await rereadLyrics(t);
  const have = lyricsOf(t);
  // words from the file without timing: there may be timed ones online
  if (have && (have.synced || t.lyricsData)) return have;
  if (t && t.lyricsChecked && Date.now() - (t.lyricsCheckedAt || 0) < RECHECK) return have;
  let hit = null;
  try {
    if (artist && title && duration) {
      const p = new URLSearchParams({ artist_name: artist, track_name: title, duration: String(Math.round(duration)) });
      hit = await lrclib('get?' + p);
      if (hit && !hit.syncedLyrics && !hit.plainLyrics) hit = null; // marked instrumental, or empty
    }
    for (const q of new Set([`${artist || ''} ${title || ''}`.trim(), `${artist || ''} ${bare(title)}`.trim()])) {
      if (hit || !q) break;
      hit = pick(await lrclib('search?' + new URLSearchParams({ q })), { title, artist, duration });
    }
  } catch {
    return have; // offline — don't cache the miss
  }
  const synced = hit && hit.syncedLyrics ? parseLRC(hit.syncedLyrics) : null;
  let data = hit ? { synced: synced && synced.length ? synced : null, plain: hit.plainLyrics || null, source: 'LRCLIB' } : null;
  if (have && !(data && data.synced)) data = null; // the file's own words are as good
  if (t) await lib.updateTrack(t.id, { ...(data ? { lyricsData: data } : {}), lyricsChecked: true, lyricsCheckedAt: Date.now() }, { silent: true });
  return data || have;
}
