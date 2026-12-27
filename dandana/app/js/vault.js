// The library's copy on disk (iPhone / Android app).
//
// The web view's database can be emptied by iOS when the phone runs low on
// space. The songs are real files and stay, but the list, favourites and
// playlists used to go with the database. So the app also keeps:
//   library/vault/library-a.json, library-b.json   the library, written in turn
//   library/vault/history.json                     what you listened to
//   library/lyrics/<song>.json                     lyrics (also read by the engine, see lyricfiles.js)
//   library/art/<cover>.jpg                        covers (also used on the lock screen)
// "library" is Application Support: the system never clears it.
// API keys are not in these files.
import * as db from './db.js';
import * as lib from './library.js';
import * as native from './native.js';
import * as media from './media.js';
import * as lyricFiles from './lyricfiles.js';
import { restoreArt } from './art.js';

const DIR = 'vault';
const SLOTS = [`${DIR}/library-a.json`, `${DIR}/library-b.json`];
const HISTORY = `${DIR}/history.json`;
const nfc = (p) => String(p || '').normalize('NFC');

let ready = false;      // only after recover(): never write over a good copy with a half-loaded library
let turn = 0;           // which slot is written next
let lastCount = 0;      // songs in the newest copy
let counter = 0;        // grows with every write; the higher one is newer
let timer = null, writing = null, again = false;
let historyDirty = false, historyAt = 0;

async function readJSON(path) {
  try {
    const d = JSON.parse(await native.readText(path, 'library'));
    return d && typeof d === 'object' ? d : null;
  } catch { return null; }
}

/** The newest complete copy, or null. (A copy cut short by a crash doesn't parse, so the other one is used.) */
export async function read() {
  const both = await Promise.all(SLOTS.map(readJSON));
  let best = null;
  both.forEach((d, i) => {
    if (!d || d.app !== 'dandana' || !Array.isArray(d.tracks)) return;
    if (!best || (d.n || 0) > (best.n || 0)) { best = d; turn = 1 - i; }
  });
  if (best) counter = Math.max(counter, best.n || 0);
  return best;
}

/** Everything about the library except lyrics (kept per song) and keys. */
export function snapshot() {
  return {
    app: 'dandana', version: 2, savedAt: Date.now(),
    tracks: lib.list().map(({ _n, lyricsData, lyricsTr, ...t }) => ({ ...t, file: media.fileOf(t.id) })),
    playlists: [...lib.playlists.values()],
    settings: lib.settingsWithoutKeys(),
  };
}

async function writeNow() {
  const snap = snapshot();
  if (!snap.tracks.length && !lib.userDeleted && lastCount > 0) return; // something is wrong: keep the good copy
  snap.n = ++counter;
  const slot = SLOTS[turn];
  await native.writeBlob(slot, new Blob([JSON.stringify(snap)]), { root: 'library' });
  turn = 1 - turn;
  lastCount = snap.tracks.length;
}

/** Write the copy now (waits for a write already running). */
export async function save() {
  if (!ready) return;
  clearTimeout(timer); timer = null;
  if (writing) { again = true; return writing; }
  writing = (async () => {
    do { again = false; await writeNow().catch((e) => console.warn('vault', e)); } while (again);
  })().finally(() => { writing = null; });
  return writing;
}

async function saveHistory() {
  if (!ready || !historyDirty) return;
  historyDirty = false;
  historyAt = Date.now();
  try {
    const rows = (await db.all('history')).slice(-5000).map(({ id, ...r }) => r);
    await native.writeBlob(HISTORY, new Blob([JSON.stringify(rows)]), { root: 'library' });
  } catch (e) { console.warn('vault history', e); }
}

function changed(store, key) {
  if (store === 'history') { historyDirty = true; if (Date.now() - historyAt > 10 * 60e3) saveHistory(); return; }
  if (store === 'art' || (store === 'kv' && key !== 'settings')) return;
  if (!timer) timer = setTimeout(save, 2500);
}

/**
 * Brings back songs that are on disk and in the copy but not in the database.
 * Returns {tracks, playlists} restored.
 */
export async function restoreMissing() {
  const v = await read();
  const res = { found: !!v, tracks: 0, playlists: 0 };
  if (v) {
    lastCount = v.tracks.length;
    const missing = v.tracks.filter((t) => t && t.id && t.file && !lib.tracks.has(t.id));
    if (missing.length) {
      const entries = (await native.Files.list({ path: '', recursive: true })).entries.filter((e) => !e.dir);
      const onDisk = new Set(entries.map((e) => nfc(e.path)));
      const taken = media.knownFiles();
      const back = missing.filter((t) => onDisk.has(nfc(t.file)) && !taken.has(nfc(t.file)));
      for (const t of back) taken.add(nfc(t.file));
      // renamed in the Files app since this copy was written: the same size and type is the same song
      const kind = (p) => (p.match(/\.[^.]+$/) || [''])[0].toLowerCase();
      const loose = new Map(entries.filter((e) => !taken.has(nfc(e.path))).map((e) => [e.size + kind(e.path), nfc(e.path)]));
      for (const t of missing) {
        const k = t.size + kind(t.file);
        if (onDisk.has(nfc(t.file)) || !loose.has(k)) continue;
        back.push({ ...t, file: loose.get(k) });
        loose.delete(k);
      }
      if (back.length) await restoreTracks(back, v, res);
    }
    if (lib.freshSettings && v.settings) {
      const s = { ...v.settings };
      for (const k of lib.SECRETS) delete s[k];
      Object.assign(lib.settings, s);
      await db.kvSet('settings', { ...lib.settings });
      res.settings = true;
    }
  }
  return res;
}

/** Called once at start, after the library was read from the database. Then keeps the copy current. */
export async function recover() {
  const res = await restoreMissing();
  ready = true;
  db.setWriteListener(changed);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (timer) save(); saveHistory(); } });
  if (!res.found || res.tracks) save();
  return res;
}

async function restoreTracks(back, v, res) {
  const plain = [];
  for (const { file, ...t } of back) plain.push(t);
  await db.putMany('tracks', plain);
  await media.relinkMany(back.map((t) => ({ id: t.id, file: t.file })));
  for (const t of plain) { t._n = lib.searchKey(t); lib.tracks.set(t.id, t); }
  res.tracks = plain.length;
  for (const pl of v.playlists || []) {
    if (!pl || !pl.id || lib.playlists.has(pl.id)) continue;
    pl.trackIds = (pl.trackIds || []).filter((id) => lib.tracks.has(id));
    lib.playlists.set(pl.id, pl);
    await db.put('playlists', pl);
    res.playlists++;
  }
  lib.emit('tracks');
  lib.emit('playlists');
  if (!(await db.all('history')).length) {
    const rows = await readJSON(HISTORY);
    if (Array.isArray(rows) && rows.length) await db.putMany('history', rows);
  }
  restoreExtras(plain); // covers and lyrics follow in the background
}

async function restoreExtras(list) {
  let n = 0;
  for (const id of new Set(list.flatMap(lib.artsOf))) {
    try {
      if (!native.artPath(id)) continue;
      if (await restoreArt(id, await native.readBlob(`art/${id}.jpg`, 'image/jpeg', 'library')) && ++n % 25 === 0) lib.emit('tracks');
    } catch { /* no cover */ }
  }
  for (const t of list) {
    const d = await lyricFiles.read(t.id);
    if (!d || !lib.tracks.has(t.id) || t.lyricsData) continue;
    await lib.updateTrack(t.id, { lyricsData: d.data, lyricsTr: d.tr || null, lyrShift: t.lyrShift || 0, lyricsChecked: true }, { silent: true });
  }
  if (n) lib.emit('tracks');
}

/**
 * Likes, playlists and names from another copy (a backup folder), for songs
 * whose files are here. `fileOf(entry)` gives the file's path here, or null.
 */
export async function merge(v, fileOf) {
  const byKey = new Map(), byFile = new Map();
  for (const t of lib.tracks.values()) {
    byKey.set(nfc(t.fileName) + '|' + t.size, t);
    const f = media.fileOf(t.id);
    if (f) byFile.set(nfc(f), t);
  }
  const map = new Map(); // id in the copy → id here
  const fresh = [];
  const res = { tracks: 0, updated: 0, playlists: 0 };
  for (const x of v.tracks || []) {
    if (!x || !x.id) continue;
    const file = fileOf(x);
    const have = lib.tracks.get(x.id) || (file && byFile.get(nfc(file))) || byKey.get(nfc(x.fileName) + '|' + x.size);
    if (have) {
      map.set(x.id, have.id);
      const patch = {
        liked: !!(have.liked || x.liked), likedAt: have.likedAt || x.likedAt || null,
        plays: Math.max(have.plays || 0, x.plays || 0), skips: Math.max(have.skips || 0, x.skips || 0),
        lastPlayed: Math.max(have.lastPlayed || 0, x.lastPlayed || 0) || null,
      };
      if (Object.keys(patch).some((k) => (patch[k] || 0) !== (have[k] || 0))) { await lib.updateTrack(have.id, patch, { silent: true }); res.updated++; }
    } else if (file) {
      map.set(x.id, x.id);
      fresh.push({ ...x, file });
      byFile.set(nfc(file), x);
    }
  }
  if (fresh.length) {
    const plain = fresh.map(({ file, ...t }) => t);
    await db.putMany('tracks', plain);
    await media.relinkMany(fresh.map((t) => ({ id: t.id, file: t.file })));
    for (const t of plain) { t._n = lib.searchKey(t); lib.tracks.set(t.id, t); }
    res.tracks = plain.length;
  }
  for (const pl of v.playlists || []) {
    const ids = (pl.trackIds || []).map((id) => map.get(id)).filter(Boolean);
    if (!ids.length) continue;
    const mine = lib.playlists.get(pl.id) || [...lib.playlists.values()].find((p) => p.name === pl.name);
    if (mine) await lib.addToPlaylist(mine.id, ids);
    else {
      const p = { ...pl, trackIds: ids };
      lib.playlists.set(p.id, p);
      await db.put('playlists', p);
    }
    res.playlists++;
  }
  if (v.settings && Array.isArray(v.settings.radioFavs) && v.settings.radioFavs.length && !(lib.settings.radioFavs || []).length) {
    await lib.setSetting('radioFavs', v.settings.radioFavs);
  }
  lib.emit('tracks');
  lib.emit('playlists');
  return res;
}
