// iPhone app: a permanent copy of the songs in a folder the user owns
// (iCloud Drive, or any folder in the Files app outside the app's own).
// iOS deletes the app's folder together with the app; this copy stays, and
// "restore" brings back the songs, favourites, playlists, covers and lyrics.
// New songs are copied as they arrive; nothing is ever deleted from there.
import * as lib from './library.js';
import * as media from './media.js';
import * as native from './native.js';
import * as vault from './vault.js';
import { restoreArt } from './art.js';
import { importAll, isMediaName } from './importer.js';
import { hash } from './util.js';

const F = native.Files;
export const canPick = native.isNative && typeof F.pickFolder === 'function';
const nfc = (s) => String(s || '').normalize('NFC');

let folder = null;      // the picked folder's name, or null
let lastHash = '';
let timer = null, running = null, again = false;
export const status = { at: 0, error: '', gone: false, busy: false };

const NICE = { 'com~apple~CloudDocs': 'iCloud Drive', 'File Provider Storage': 'على الـiPhone' };
const nice = (n) => NICE[n] || n || '';
export const folderName = () => nice(folder);
export const isOn = () => !!folder;

const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const tell = () => listeners.forEach((fn) => fn(status));

/** The library as saved in the folder: like the copy in the app, plus lyrics, minus keys. */
function snapshot() {
  const s = vault.snapshot();
  for (const t of s.tracks) {
    const x = lib.tracks.get(t.id);
    if (x && x.lyricsData) t.lyricsData = x.lyricsData;
    if (x && x.lyricsTr) t.lyricsTr = x.lyricsTr;
  }
  return s;
}

/** Bring the folder up to date. Returns {copied, failed} or null when there is no folder. */
export function sync({ token = null } = {}) {
  if (!canPick || (!folder && !token)) return Promise.resolve(null);
  clearTimeout(timer); timer = null;
  if (running) { again = true; return running; }
  running = (async () => {
    status.busy = true; tell();
    let r = null;
    try {
      do {
        again = false;
        const snap = snapshot();
        const { savedAt, ...rest } = snap;
        const text = JSON.stringify(rest);
        const h = hash(text) + ':' + text.length;
        r = await F.backupSync({
          files: snap.tracks.map((t) => t.file).filter(Boolean),
          covers: [...new Set(snap.tracks.map((t) => t.art).filter((id) => id && native.artPath(id)))],
          // an empty library must not replace a full list in the folder
          ...(snap.tracks.length && (h !== lastHash || token) ? { library: JSON.stringify(snap) } : {}),
          ...(token ? { token } : {}),
        });
        if (!r.failed) lastHash = h;
      } while (again);
      status.at = Date.now(); status.gone = false;
      status.error = r.failed ? `ما انتسخش ${r.failed} ملف: ${r.error}` : '';
    } catch (e) {
      status.gone = e.code === 'gone' || e.code === 'none';
      status.error = status.gone ? 'المجلد ما عادش موجود — اختاره من جديد' : (e.message || String(e));
    } finally { status.busy = false; tell(); }
    return r;
  })().finally(() => { running = null; });
  return running;
}

const later = (ms = 12000) => { if (folder && !timer) timer = setTimeout(sync, ms); };

export function init(info) {
  if (!canPick) return;
  folder = (info && info.backup) || null;
  for (const ev of ['tracks', 'playlists', 'lyrics']) lib.on(ev, () => later());
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) sync(); });
  later(15000);
}

/** The user picks the backup folder. Returns what is in it (see open() in the plugin), or null when cancelled. */
export async function choose() {
  try {
    const r = await F.pickFolder({ remember: true });
    folder = r.name;
    lastHash = '';
    return r;
  } catch (e) {
    if (e.code === 'abort') return null;
    if (e.code === 'inside') throw new Error('هذا مجلد التطبيق نفسه، ويتمسح مع التطبيق. اختار مجلد برّاه، مثلاً iCloud Drive.');
    if (e.code === 'readonly') throw new Error('ما نقدرش نكتبو في هذا المجلد — اختار مجلد ثاني.');
    throw e;
  }
}
export async function forget() { await F.forgetBackup(); folder = null; status.error = ''; tell(); }
export const reopen = () => F.openBackup();
export const close = (r) => F.closeFolder({ token: r.token }).catch(() => {});

/** Any folder with songs, to import from. Null when cancelled. */
export async function pickSongs() {
  try { return await F.pickFolder({}); } catch (e) { if (e.code === 'abort') return null; throw e; }
}
export const itemsFrom = (r) => r.files.filter((f) => isMediaName(f.name)).map((f) => {
  const dir = f.path.split('/'); dir.pop();
  return { name: nfc(f.name), size: f.size, folder: nfc(dir.pop() || r.name), from: { token: r.token, path: f.path } };
});

function parse(r) {
  try { const v = JSON.parse(r.library); return v && v.app === 'dandana' && Array.isArray(v.tracks) ? v : null; } catch { return null; }
}
/** A song's path under الأغاني, the same here and in the backup. */
const inSongs = (p) => { const s = nfc(native.SONGS) + '/'; const f = nfc(p); return f.startsWith(s) ? f.slice(s.length) : f; };
const keyOf = (r, f) => { const b = nfc(r.base), p = nfc(f.from.path); return inSongs(b && p.startsWith(b) ? p.slice(b.length) : p); };
/** A song still in iCloud has no size yet: then the name decides. */
const sameSize = (a, b) => !a || !b || a === b;
const listedIn = (v) => new Map((v ? v.tracks : []).filter((t) => t && t.file).map((t) => [inSongs(t.file), t]));

/** Songs in the folder that are not in the library. */
export function missing(r) {
  const have = new Map([...lib.tracks.values()].map((t) => [inSongs(media.fileOf(t.id)), t.size]));
  const known = listedIn(parse(r));
  return itemsFrom(r).filter((f) => {
    const k = keyOf(r, f), t = known.get(k);
    if (have.has(k) && sameSize(have.get(k), f.size)) return false;
    if (t && sameSize(t.size, f.size) && (lib.tracks.has(t.id) || lib.findDuplicate(t.fileName, t.size))) return false;
    return !lib.findDuplicate(f.name, f.size);
  });
}

/** Bring back everything in the folder that isn't here. onProgress({done,total,current}). */
export async function restore(r, onProgress, signal) {
  const release = media.hold();
  const out = { songs: 0, failed: 0, playlists: 0 };
  try {
    const v = parse(r);
    const listed = listedIn(v);
    const want = missing(r);
    const isMine = (f) => { const t = listed.get(keyOf(r, f)); return !!t && sameSize(t.size, f.size); };
    const mine = want.filter(isMine), other = want.filter((f) => !isMine(f));
    const got = new Map(); // path in the folder → file here
    let done = 0;
    for (const f of mine) {
      if (signal && signal.aborted) break;
      onProgress && onProgress({ done, total: want.length, current: f.name });
      const k = keyOf(r, f);
      try { got.set(k, (await F.copyIn({ token: r.token, path: f.from.path, to: `${native.SONGS}/${k}` })).path); } catch (e) { console.warn('restore', f.name, e); out.failed++; }
      done++;
    }
    if (v) {
      const m = await vault.merge(v, (t) => got.get(inSongs(t.file)) || null);
      out.songs += m.tracks; out.playlists = m.playlists;
      for (const id of new Set(v.tracks.filter((t) => lib.tracks.has(t.id)).map((t) => t.art).filter(Boolean))) {
        try {
          if (!native.artPath(id)) {
            await F.copyIn({ token: r.token, path: `${r.base}covers/${id}.jpg`, to: `art/${id}.jpg`, root: 'library' });
            native.artSaved(id);
          }
          await restoreArt(id, await native.readBlob(`art/${id}.jpg`, 'image/jpeg', 'library'));
        } catch { /* no cover in the backup */ }
      }
      for (const t of v.tracks) if (t.lyricsData && lib.tracks.has(t.id)) lib.emit('lyrics', t.id);
    }
    if (other.length && !(signal && signal.aborted)) {
      const x = await importAll(other, (p) => onProgress && onProgress({ done: done + p.done, total: want.length, current: p.current }), signal);
      out.songs += x.added; out.failed += x.failed;
    }
    lib.emit('tracks');
    onProgress && onProgress({ done: want.length, total: want.length, current: '' });
    return out;
  } finally { release(); }
}
