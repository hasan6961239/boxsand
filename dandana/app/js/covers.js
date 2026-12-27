// Pictures for songs and singers that have none. Deezer first (no key, fast),
// then iTunes (no key, but only a few questions a minute). A picture counts as
// sure only when the title and the singer both match, in either alphabet;
// anything else is a guess, which Claude checks and the user decides on.
import * as lib from './library.js';
import * as native from './native.js';
import * as claude from './claude.js';
import * as db from './db.js';
import * as jobs from './jobs.js';
import { dz, jsonp } from './taste.js';
import { storeArt } from './art.js';
import { alike } from './search.js';
import { titleFit, artistFits, isOtherVersion } from './lyrics.js';
import { BATCH, canSpell, needsSpelling, spell, namesOf } from './spell.js';
import { each, orStop, steady, within } from './turns.js';
import { fetchTimeout, norm, sleep } from './util.js';

const real = (u) => (u && !/\/(?:artist|cover)\/\//.test(u) ? u : null); // Deezer's grey placeholder has no id in its address

/** Deezer takes 50 questions in 5 seconds; a "too many" answer is asked again after that. */
async function ask(path) {
  for (let i = 0; ; i++) {
    try { return await dz(path); } catch (e) {
      if (i >= 2 || !/quota|limit/i.test(e.message)) throw e;
      await sleep(5000);
    }
  }
}

async function deezer(q) {
  const r = await ask(`/search?q=${encodeURIComponent(q)}&limit=10`);
  return (r.data || []).map((x) => ({
    title: x.title, artist: (x.artist && x.artist.name) || '', album: (x.album && x.album.title) || '', by: 'Deezer',
    small: real(x.album && x.album.cover_medium), big: real(x.album && x.album.cover_xl),
    face: real(x.artist && x.artist.picture_xl), artistId: x.artist && x.artist.id,
  })).filter((x) => x.big);
}

let itunesRest = 0;
async function itunes(q) {
  if (Date.now() < itunesRest) return [];
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=10&country=EG`;
  try {
    let r;
    if (native.isNative) {
      const a = await native.request(url, { timeout: 12000 });
      if (!a.ok) throw new Error('itunes ' + a.status);
      r = await a.json();
    } else r = await jsonp(url);
    return (r.results || []).filter((x) => x.artworkUrl100).map((x) => ({
      title: x.trackName || '', artist: x.artistName || '', album: x.collectionName || '', by: 'iTunes',
      small: x.artworkUrl100.replace('100x100', '250x250'), big: x.artworkUrl100.replace('100x100', '1000x1000'),
    }));
  } catch { itunesRest = Date.now() + 60e3; return []; } // too many questions: leave it alone for a minute
}

/** Rate one result for a song: 0 = something else, 1 = maybe, 2 and up = sure. */
function rate(names, x) {
  const fit = titleFit(names, x.title), singer = artistFits(names, x.artist);
  if (isOtherVersion(`${x.title} ${x.artist} ${x.album}`, names[0].join(' '))) return 0;
  if (fit && singer) return 1 + fit;
  if (singer && names.some(([t]) => { const r = alike(t, x.title); return Math.max(r.of, r.back) >= 0.5; })) return 1;
  return fit > 1.99 && !names[0][1] ? 1 : 0;
}

/** Every picture found for a song, best first: [{small, big, title, artist, album, by, score}]. */
export async function choices(t) {
  const names = namesOf(t);
  const seen = new Set(), out = [];
  const add = (list) => { for (const x of list) if (!seen.has(x.big)) { seen.add(x.big); out.push({ ...x, score: rate(names, x) }); } };
  let failed = null;
  for (const [title, artist] of names) {
    const q = `${artist} ${title}`.trim();
    if (!q) continue;
    try { add(await deezer(q)); } catch (e) { failed = e; }
    if (out.some((x) => x.score >= 2)) break;
  }
  if (!out.some((x) => x.score >= 2)) for (const [title, artist] of names) add(await itunes(`${artist} ${title}`.trim()));
  if (!out.length && failed) throw failed;
  return out.sort((a, b) => b.score - a.score);
}

/** The singer's own picture, by name (used when none of their songs was found). */
async function faceOf(names) {
  for (const [, artist] of names) {
    if (!artist) continue;
    const r = await ask(`/search/artist?q=${encodeURIComponent(artist)}&limit=10`);
    const hit = (r.data || []).filter((x) => real(x.picture_xl) && names.some(([, a]) => { const s = a ? alike(a, x.name) : { of: 0, back: 0 }; return s.of >= 0.99 && s.back >= 0.99; }))
      .sort((a, b) => (norm(b.name) === norm(artist)) - (norm(a.name) === norm(artist)) || b.nb_fan - a.nb_fan)[0];
    if (hit) return { big: hit.picture_xl, small: hit.picture_medium, name: hit.name };
  }
  return null;
}

export const songsWithout = () => lib.list().filter((t) => !t.art);
export const artistsWithout = () => lib.artists().filter((a) => a.key !== 'unknown' && !a.pic);
export const missing = () => ({ songs: songsWithout().length, artists: artistsWithout().length });

const AT_ONCE = 3; // songs looked up side by side
const bySinger = (f) => ({ ...f, title: 'صورة الفنان', artist: f.name });

/** An empty result of a search; `seen` = songs and singers already looked up. */
export const nothing = () => ({ songs: [], artists: [], none: 0, seen: new Set() });
export const count = (out) => out.songs.length + out.artists.length;

/**
 * Look for everything that is missing, putting what it finds into `out` as it
 * comes (so stopping loses nothing, and starting again with the same `out`
 * goes on from there). Nothing is saved to the songs.
 *
 * Every song is looked up at once with its name as it is written. Only those
 * not found are asked for in the other alphabet, beside the search and never
 * in front of it. onProgress({done, total, part, text}).
 * Throws when there is no connection.
 */
export async function findAll({ onProgress, onFound, signal, out = nothing() } = {}) {
  const seen = out.seen;
  const songs = songsWithout().filter((t) => !seen.has(t.id)), arts = artistsWithout().filter((a) => !seen.has('a:' + a.key));
  const before = seen.size, total = before + songs.length + arts.length;
  let done = before, twice = 0, again = 0, text = '';
  const tell = (s) => { if (s != null) text = s; onProgress && onProgress({ done, total, part: total + again ? (done + twice) / (total + again) : 1, text }); };
  let over = false; // the connection is gone: whatever is still under way leaves quietly
  const stop = () => over || !!(signal && signal.aborted);
  const faces = new Map(); // singer → picture, from songs that matched for sure
  let miss = 0;
  const net = async (fn) => {
    try { const r = await orStop(steady(fn, signal), signal); miss = 0; return r; } catch (e) {
      if (!e.aborted && ++miss < 6) return null; // one that failed
      throw e; // stopped, or no connection
    }
  };
  const look = async (t) => {
    const list = (await net(() => choices(t))) || [];
    const sure = list.find((x) => x.score >= 2 && x.face), k = lib.artistKey(t.artist);
    if (sure && !faces.has(k)) faces.set(k, { big: sure.face, small: sure.face.replace(/\d+x\d+/, '250x250'), name: sure.artist });
    return list.find((x) => x.score >= 1);
  };
  const put = (t, best) => {
    if (over) return;
    const old = out.songs.find((x) => x.t.id === t.id), sure = best.score >= 2;
    if (!old) out.songs.push({ t, found: best, sure }); else if (sure && !old.sure) { old.found = best; old.sure = true; } else return;
    onFound && onFound();
  };
  const face = async (a) => {
    for (const t of a.tracks.slice(0, 3)) { if (faces.has(a.key)) break; if (t.art || !songs.includes(t)) await look(t); }
    const found = faces.get(a.key) || await net(() => faceOf(namesOf(a.tracks[0])));
    if (found && !over) { out.artists.push({ a, found }); onFound && onFound(); }
    return found;
  };

  // the second look, with the other spelling: a line of its own, so a slow answer keeps nobody waiting
  const line = [];
  let wake = null, last = false;
  const second = (job) => { line.push(job); again++; if (wake) wake(); };
  const retry = (async () => {
    while (!stop()) {
      if (!line.length || (line.length < BATCH && !last)) {
        if (last && !line.length) return;
        await orStop(new Promise((r) => { wake = r; }), signal);
        continue;
      }
      const part = line.splice(0, BATCH);
      if (last) tell('نجرّبو الاسم الثاني (عربي أو إنجليزي)');
      if (canSpell()) await spell(part.map((x) => x.t), { signal }).catch((e) => { if (!e.aborted) console.warn('spelling', e); });
      await each(part, AT_ONCE, async (x) => {
        const alt = lib.altOf(x.t);
        if (alt && (alt.title || alt.artist)) { if (last) tell(x.t.title); await x.run(); }
        seen.add(x.id); twice++; tell();
      }, signal);
    }
  })();
  retry.catch(() => {});

  const failed = [];
  try {
    tell('');
    await each(songs, AT_ONCE, async (t) => {
      tell(t.title);
      const best = await look(t);
      if (best) put(t, best);
      done++;
      if ((!best || best.score < 2) && canSpell() && needsSpelling(t)) second({ id: t.id, t, run: async () => { const b = await look(t); if (b) put(t, b); } });
      else seen.add(t.id);
      tell();
    }, signal);
    await each(arts, AT_ONCE, async (a) => {
      tell(a.name);
      const id = 'a:' + a.key, t = a.tracks[0], found = await face(a);
      done++;
      if (!found && canSpell() && needsSpelling(t)) second({ id, t, run: () => face(a) });
      else seen.add(id);
      tell();
    }, signal);
    last = true;
    if (wake) wake();
    await retry;
  } catch (e) { if (!e.aborted) { failed.push(e); over = true; } last = true; if (wake) wake(); }

  const guess = out.songs.filter((x) => !x.sure);
  if (guess.length && !failed.length && !stop() && claude.hasClaude()) {
    tell('Claude يتأكد من الصور');
    const w = within(60000, signal);
    try { const ok = await orStop(claude.sameSongs(guess.map(({ t, found }) => ({ t, found })), { signal: w.signal, bg: true }), w.signal); guess.forEach((x, i) => { if (ok.has(i)) x.sure = true; }); } catch (e) { if (!stop()) console.warn('covers check', e); } finally { w.done(); }
  }
  // a song with nothing of its own can wear its singer's picture
  const got = new Map([...out.artists.map((x) => [x.a.key, x.found]), ...faces]);
  const have = new Set(out.songs.map((x) => x.t.id));
  let none = 0;
  for (const t of songsWithout()) {
    if (have.has(t.id) || !seen.has(t.id)) continue;
    const f = got.get(lib.artistKey(t.artist));
    if (f) out.songs.push({ t, found: bySinger(f), sure: true, face: true }); else none++;
  }
  out.none = none;
  onFound && onFound();
  if (failed.length) throw failed[0];
  return out;
}

// what was found is written down as it comes, so closing the app doesn't lose it

const KEEP = 'coversFound', PICK = 'coversPick';
const pack = (o) => ({ songs: o.songs.map((x) => ({ id: x.t.id, found: x.found, sure: x.sure, face: x.face })), artists: o.artists.map((x) => ({ key: x.a.key, found: x.found })), none: o.none || 0, seen: [...(o.seen || [])] });
function unpack(p) {
  if (!p) return null;
  const arts = new Map(artistsWithout().map((a) => [a.key, a]));
  return {
    songs: p.songs.map((x) => ({ ...x, t: lib.tracks.get(x.id) })).filter((x) => x.t && !x.t.art),
    artists: p.artists.map((x) => ({ found: x.found, a: arts.get(x.key) })).filter((x) => x.a), none: p.none, seen: new Set(p.seen),
  };
}
export const keep = (out) => db.kvSet(KEEP, out && pack(out));
export const kept = async () => unpack(await db.kvGet(KEEP, null));
export const keepPick = (pick) => db.kvSet(PICK, pick && pack(pick));
export const keptPick = async () => unpack(await db.kvGet(PICK, null));

const stored = new Map(); // address → art id, so an album's cover is fetched once
export async function store(url) {
  if (stored.has(url)) return stored.get(url);
  const r = await fetchTimeout(url, {}, 20000);
  if (!r.ok) throw new Error('الصورة ما نزلتش');
  const id = await storeArt(await r.blob());
  if (id) stored.set(url, id);
  return id;
}

/** Save the chosen pictures, a few at a time. Returns how many were saved; stopping keeps those already saved. */
export async function save({ songs = [], artists = [] }, onProgress, signal) {
  let n = 0, done = 0;
  const all = [...songs.map((x) => ({ x, name: x.t.title, tracks: [x.t], field: 'art' })), ...artists.map((x) => ({ x, name: x.a.name, tracks: x.a.tracks, field: 'artistArt' }))];
  await each(all, AT_ONCE, async ({ x, name, tracks, field }) => {
    onProgress && onProgress(done, all.length, name);
    try {
      const id = await orStop(steady(() => store(x.found.big), signal), signal);
      if (id) { for (const t of tracks) if (lib.tracks.has(t.id)) await lib.updateTrack(t.id, { [field]: id }, { silent: true }); n++; }
    } catch (e) { if (e.aborted) return; console.warn('picture', name, e); }
    done++;
    if (done % 20 === 0) lib.emit('tracks');
  }, signal);
  onProgress && onProgress(done, all.length, '');
  lib.emit('tracks');
  return n;
}

// ---------------------------------------------------------------- new songs, by themselves

/** Give these songs a picture when the match is sure. Returns how many got one. */
async function sureOnes(list, tell, signal) {
  let n = 0, got = [], done = 0;
  const flush = async () => { if (got.length) n += await save({ songs: got.splice(0) }, null, signal); };
  const pass = async (songs) => {
    const not = [];
    for (const t of songs) {
      if (signal && signal.aborted) break;
      tell(done, t.title);
      if (lib.tracks.has(t.id) && !t.art) {
        const best = (await orStop(steady(() => choices(t), signal), signal))[0];
        if (best && best.score >= 2) got.push({ t, found: best }); else not.push(t);
      }
      if (songs === list) done++;
      if (got.length >= 10) await flush();
      await sleep(120);
    }
    return not;
  };
  try {
    const not = (await pass(list)).filter(needsSpelling);
    for (let i = 0; i < not.length && canSpell(); i += BATCH) {
      const part = not.slice(i, i + BATCH);
      tell(done, 'نجرّبو الاسم الثاني (عربي أو إنجليزي)');
      await spell(part, { signal }).catch((e) => { if (e.aborted) throw e; });
      await pass(part.filter((t) => { const a = lib.altOf(t); return a && (a.title || a.artist); }));
    }
  } finally { await flush(); }
  return n;
}

/** Songs added without a picture get one when the match is sure. */
export function init() {
  const fresh = (ids) => {
    if (!lib.settings.autoArt || navigator.onLine === false) return;
    const list = ids.map((id) => lib.tracks.get(id)).filter((t) => t && !t.art && t.artist);
    if (!list.length) return;
    if (list.length <= 8) { sureOnes(list, () => {}).catch(() => {}); return; }
    jobs.start('newPics', { title: 'صور الأغاني الجديدة', lane: 'pictures', many: true, run: async (job) => {
      const n = await sureOnes(list, (done, text) => job.tell({ done, total: list.length, text }), job.signal).catch((e) => { if (e.aborted) throw e; return 0; }); // the rest wait for the button in the settings
      return { state: 'done', note: n ? `${n} أغنية جديدة خذت صورتها ✓` : '' };
    } });
  };
  lib.on('added', fresh);
  lib.on('imported', fresh);
}
