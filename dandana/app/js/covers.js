// Pictures for songs and singers that have none. Deezer first (no key, fast),
// then iTunes (no key, but only a few questions a minute). A picture counts as
// sure only when the title and the singer both match, in either alphabet;
// anything else is a guess, which Claude checks and the user decides on.
import * as lib from './library.js';
import * as native from './native.js';
import * as claude from './claude.js';
import { dz, jsonp } from './taste.js';
import { storeArt } from './art.js';
import { alike } from './search.js';
import { titleFit, artistFits, isOtherVersion } from './lyrics.js';
import { canSpell, needsSpelling, spell, namesOf } from './spell.js';
import { fetchTimeout, norm, sleep } from './util.js';

const real = (u) => (u && !/\/(?:artist|cover)\/\//.test(u) ? u : null); // Deezer's grey placeholder has no id in its address

async function deezer(q) {
  const r = await dz(`/search?q=${encodeURIComponent(q)}&limit=10`);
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
    const r = await dz(`/search/artist?q=${encodeURIComponent(artist)}&limit=10`);
    const hit = (r.data || []).filter((x) => real(x.picture_xl) && names.some(([, a]) => { const s = a ? alike(a, x.name) : { of: 0, back: 0 }; return s.of >= 0.99 && s.back >= 0.99; }))
      .sort((a, b) => (norm(b.name) === norm(artist)) - (norm(a.name) === norm(artist)) || b.nb_fan - a.nb_fan)[0];
    if (hit) return { big: hit.picture_xl, small: hit.picture_medium, name: hit.name };
  }
  return null;
}

export const songsWithout = () => lib.list().filter((t) => !t.art);
export const artistsWithout = () => lib.artists().filter((a) => a.key !== 'unknown' && !a.pic);
export const missing = () => ({ songs: songsWithout().length, artists: artistsWithout().length });

/**
 * Look for everything that is missing. Nothing is saved: returns
 * {songs: [{t, found, sure}], artists: [{a, found}], none: how many songs had nothing}.
 */
export async function findAll({ onProgress, signal } = {}) {
  const songs = songsWithout(), arts = artistsWithout();
  const out = { songs: [], artists: [], none: 0 };
  const total = songs.length + arts.length;
  let done = 0;
  const tell = (text) => onProgress && onProgress({ done, total, text });
  const stop = () => signal && signal.aborted;
  tell('');
  if (canSpell()) {
    const ask = [...songs, ...arts.map((a) => a.tracks[0])].filter(needsSpelling);
    if (ask.length) {
      tell('الأسماء بالعربي والإنجليزي');
      await spell(ask, { signal }).catch((e) => { if (!e.aborted) console.warn('spelling', e); });
    }
  }
  const faces = new Map(); // artist key → picture, from songs that matched for sure
  let miss = 0;
  const look = async (t) => {
    const list = await choices(t);
    miss = 0;
    const best = list.find((x) => x.score >= 1);
    const sure = list.find((x) => x.score >= 2 && x.face);
    const k = lib.artistKey(t.artist);
    if (sure && !faces.has(k)) faces.set(k, { big: sure.face, small: sure.face.replace(/\d+x\d+/, '250x250'), name: sure.artist });
    return best;
  };
  for (const t of songs) {
    if (stop()) break;
    tell(t.title);
    try {
      const best = await look(t);
      if (best) out.songs.push({ t, found: best, sure: best.score >= 2 }); else out.none++;
    } catch (e) { out.none++; if (++miss >= 6) throw e; } // no connection
    done++;
    await sleep(120);
  }
  for (const a of arts) {
    if (stop()) break;
    tell(a.name);
    try {
      for (const t of a.tracks.slice(0, 3)) { if (faces.has(a.key)) break; if (t.art || !songs.includes(t)) await look(t); }
      const found = faces.get(a.key) || await faceOf(namesOf(a.tracks[0]));
      if (found) out.artists.push({ a, found });
      miss = 0;
    } catch (e) { if (++miss >= 6) throw e; }
    done++;
    await sleep(120);
  }
  const guess = out.songs.filter((x) => !x.sure);
  if (guess.length && claude.hasClaude() && !stop()) {
    tell('Claude يتأكد من الصور');
    try { const ok = await claude.sameSongs(guess.map(({ t, found }) => ({ t, found })), { signal }); guess.forEach((x, i) => { if (ok.has(i)) x.sure = true; }); } catch (e) { console.warn('covers check', e); }
  }
  // a song with nothing of its own can wear its singer's picture
  if (!stop()) {
    const got = new Map([...out.artists.map((x) => [x.a.key, x.found]), ...faces]);
    const have = new Set(out.songs.filter((x) => x.sure).map((x) => x.t.id));
    for (const t of songs) {
      const f = got.get(lib.artistKey(t.artist));
      if (!f || have.has(t.id) || out.songs.some((x) => x.t.id === t.id)) continue;
      out.songs.push({ t, found: { ...f, title: 'صورة الفنان', artist: f.name }, sure: true, face: true });
      out.none--;
    }
  }
  return out;
}

const stored = new Map(); // address → art id, so an album's cover is fetched once
export async function store(url) {
  if (stored.has(url)) return stored.get(url);
  const r = await fetchTimeout(url, {}, 20000);
  if (!r.ok) throw new Error('الصورة ما نزلتش');
  const id = await storeArt(await r.blob());
  if (id) stored.set(url, id);
  return id;
}

/** Save the chosen pictures. Returns how many were saved. */
export async function save({ songs = [], artists = [] }, onProgress) {
  let n = 0, done = 0;
  const total = songs.length + artists.length;
  for (const { t, found } of songs) {
    try {
      const id = await store(found.big);
      if (id && lib.tracks.has(t.id)) { await lib.updateTrack(t.id, { art: id }, { silent: true }); n++; }
    } catch (e) { console.warn('cover', t.title, e); }
    onProgress && onProgress(++done, total);
  }
  for (const { a, found } of artists) {
    try {
      const id = await store(found.big);
      if (id) { for (const t of a.tracks) if (lib.tracks.has(t.id)) await lib.updateTrack(t.id, { artistArt: id }, { silent: true }); n++; }
    } catch (e) { console.warn('artist picture', a.name, e); }
    onProgress && onProgress(++done, total);
  }
  lib.emit('tracks');
  return n;
}

// ---------------------------------------------------------------- new songs, by themselves

/** Songs added without a picture get one when the match is sure. */
export function init() {
  const fresh = async (ids) => {
    if (!lib.settings.autoArt || navigator.onLine === false) return;
    const list = ids.map((id) => lib.tracks.get(id)).filter((t) => t && !t.art && t.artist);
    if (!list.length) return;
    if (canSpell()) await spell(list).catch(() => {});
    const got = [];
    for (const t of list) {
      try {
        const best = (await choices(t))[0];
        if (best && best.score >= 2 && lib.tracks.has(t.id) && !t.art) got.push({ t, found: best });
      } catch { break; }
      if (got.length >= 10) await save({ songs: got.splice(0) });
      await sleep(200);
    }
    if (got.length) await save({ songs: got });
  };
  lib.on('added', fresh);
  lib.on('imported', fresh);
}
