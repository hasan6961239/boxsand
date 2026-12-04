// Import pipeline: files / ZIP archives → tags + cover + duration → IndexedDB.
import * as db from './db.js';
import * as lib from './library.js';
import { readTags, parseFileName, normLite, sane, cleanYouTubeTitle } from './tags.js';
import { listZip, entryBlob } from './zip.js';
import { storeArt, videoFrame } from './art.js';
import { uid } from './util.js';
import * as media from './media.js';
import * as native from './native.js';

const AUDIO = /\.(mp3|m4a|aac|wav|flac|aif|aiff|caf|alac|m4b|opus|ogg|oga|amr)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|3gp)$/i;
const MIME = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac',
  aif: 'audio/aiff', aiff: 'audio/aiff', caf: 'audio/x-caf', opus: 'audio/ogg', ogg: 'audio/ogg', oga: 'audio/ogg', amr: 'audio/amr',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp',
};

const ext = (n) => (n.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
export const isMediaName = (n) => AUDIO.test(n) || VIDEO.test(n);

/** Expand a FileList (with ZIPs) into import items. */
export async function collect(files, onStatus) {
  const items = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
      onStatus && onStatus(`جاري قراءة الأرشيف ${f.name}…`);
      const entries = await listZip(f);
      for (const e of entries) {
        if (!isMediaName(e.name)) continue;
        const parts = e.name.split('/');
        const name = parts.pop();
        items.push({
          name, size: e.size, folder: parts.pop() || '',
          get: () => entryBlob(f, e, MIME[ext(name)] || ''),
        });
      }
    } else if (isMediaName(f.name) || /^(audio|video)\//.test(f.type)) {
      items.push({ name: f.name, size: f.size, folder: '', type: f.type, get: async () => f });
    }
  }
  return items;
}

/** Copy a picked file into a Blob the database owns (iOS file handles can go stale). */
async function ownBlob(blob, type) {
  if (blob.size <= 300 * 1024 * 1024) {
    return new Blob([await blob.arrayBuffer()], { type });
  }
  return blob.slice(0, blob.size, type);
}

let probeBroken = 0;
/** Duration from a media element. `src` is a Blob or a URL. */
function probe(src, video) {
  if (probeBroken >= 3) return Promise.resolve(null);
  return new Promise((resolve) => {
    const el = document.createElement(video ? 'video' : 'audio');
    el.preload = 'metadata'; el.muted = true;
    const own = typeof src !== 'string';
    const u = own ? URL.createObjectURL(src) : src;
    const done = (v) => {
      clearTimeout(t); el.removeAttribute('src'); el.load(); if (own) URL.revokeObjectURL(u);
      if (v == null) probeBroken++; else probeBroken = 0;
      resolve(v);
    };
    const t = setTimeout(() => done(null), 2500);
    el.onloadedmetadata = () => done(isFinite(el.duration) ? el.duration : null);
    el.onerror = () => done(null);
    el.src = u;
  });
}

/**
 * Import one item. Returns {track} or {skipped:'dup'|'error', error}.
 * item: {name, size, folder?, type?, get(): Blob} — or, in the iPhone app,
 * {name, size, file} for a song already saved in the songs folder.
 * extra: metadata overrides (YouTube downloads pass source/ytId/title/artist).
 */
export async function importOne(item, extra = {}, knownArtists = null) {
  if (!extra.force) {
    const dup = lib.findDuplicate(item.name, item.size);
    if (dup) {
      // a copy we just saved (download, Files folder) goes; a library song's own file never does
      if (item.file && !media.isKnownFile(item.file)) native.Files.remove({ path: item.file }).catch(() => {});
      return { skipped: 'dup', track: dup };
    }
  }
  const e = ext(item.name);
  const mime = item.type || MIME[e] || '';
  // blob: what the tag reader looks at; src: what a media element can load
  let blob, src;
  if (item.file) {
    blob = native.fileBlob(item.file, item.size, mime);
    src = native.fileSrc(item.file);
  } else {
    blob = await item.get();
    if (!native.isNative) blob = await ownBlob(blob, mime || blob.type);
    src = blob;
  }
  const tags = await readTags(blob, item.name);
  let kind = VIDEO.test(item.name) || /^video\//.test(mime) ? 'video' : 'audio';
  if (kind === 'video' && tags.hasVideo === false && e !== 'webm' && e !== 'mkv') kind = 'audio';

  // files saved by yt-dlp (a-Shell / computer) end in "[videoId]"
  const ytm = item.name.match(/\s*\[([\w-]{11})\]\.[^.]+$/);
  if (ytm && !extra.ytId) {
    if (!extra.force && lib.findByYt(ytm[1])) return { skipped: 'dup', track: lib.findByYt(ytm[1]) };
    extra = { ...extra, ytId: ytm[1], source: 'youtube' };
  }
  const fromName = parseFileName(ytm ? item.name.replace(ytm[0], '') : item.name, knownArtists);
  let title = extra.title || tags.title || fromName.title;
  let artist = extra.artist ?? (tags.artist || fromName.artist || '');
  if (ytm && !extra.title) {
    const c = cleanYouTubeTitle(tags.title || fromName.title, tags.artist || '');
    title = c.title || title;
    artist = c.artist || artist;
  }
  const genericFolder = /^(music|songs|audio|mp3|my music|اغاني|أغاني|اغانيي|أغانيي|موسيقى)$/i.test(item.folder || '');
  const album = extra.album || tags.album || (item.folder && !genericFolder && item.folder !== artist ? sane(item.folder) : '');

  let duration = tags.duration || extra.duration || null;
  let width = tags.width || extra.width || null, height = tags.height || extra.height || null;
  let artId = null;
  if (tags.picture) artId = await storeArt(tags.picture.data, tags.picture.mime);
  if (!artId && extra.artBlob) artId = await storeArt(extra.artBlob);
  if (!artId && extra.ytId) {
    for (const u of [`https://i.ytimg.com/vi/${extra.ytId}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${extra.ytId}/hqdefault.jpg`]) {
      try {
        const r = await fetch(u);
        if (r.ok) { const b = await r.blob(); if (b.size > 3000) { artId = await storeArt(b); break; } }
      } catch { /* offline: no cover */ }
    }
  }
  if (kind === 'video' && (!artId || !duration)) {
    const fr = await videoFrame(src);
    if (fr) {
      if (!artId) artId = await storeArt(fr.blob);
      duration ||= isFinite(fr.duration) ? fr.duration : null;
      width ||= fr.width; height ||= fr.height;
    }
  }
  if (!duration) duration = await probe(src, kind === 'video');

  const id = uid();
  const track = {
    id, title: title || item.name, artist: artist || '', album: album || '', albumArtist: tags.albumArtist || '',
    genre: tags.genre || '', year: tags.year || '', trackNo: tags.trackNo || null,
    duration, kind, mime: mime || blob.type || '', size: item.size, fileName: item.name,
    width, height, art: artId, lyrics: tags.lyrics || null,
    addedAt: Date.now(), plays: 0, skips: 0, liked: false,
    source: extra.source || 'file', ytId: extra.ytId || null,
  };
  const rec = await media.record(id, { blob: item.file ? null : blob, file: item.file || null, name: item.name });
  await db.putAtomic([['media', rec], ['tracks', track]]);
  track._n = lib.searchKey(track);
  lib.tracks.set(id, track);
  return { track };
}

/**
 * Bulk import with progress. onProgress({done,total,added,skipped,failed,current}).
 */
export async function importAll(items, onProgress, signal) {
  const known = new Set(lib.list().map((t) => normLite(t.artist)).filter(Boolean));
  const res = { total: items.length, done: 0, added: 0, skipped: 0, failed: 0, errors: [] };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  for (let item of items) {
    if (signal && signal.aborted) break;
    onProgress && onProgress({ ...res, current: item.name });
    try {
      if (item.inbox) item = await claimInbox(item);
      const r = await importOne(item, {}, known);
      if (r.skipped === 'dup') res.skipped++;
      else { res.added++; if (r.track.artist) known.add(normLite(r.track.artist)); }
    } catch (e) {
      console.error('import', item.name, e);
      res.failed++;
      res.errors.push(`${item.name}: ${e.message || e}`);
      if (e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message))) {
        res.errors.push('امتلأت مساحة التخزين المسموحة للتطبيق.');
        break;
      }
    }
    res.done++;
    if (res.done % 10 === 0) lib.emit('tracks');
  }
  lib.emit('tracks');
  onProgress && onProgress({ ...res, current: '' });
  return res;
}

/**
 * iPhone app: songs the user dropped into the app's folder in the Files app
 * ("On My iPhone › دندنة"). They move into the songs folder and get imported.
 */
export async function inboxItems() {
  if (!native.isNative) return [];
  let entries = [];
  try { entries = (await native.Files.list({ path: '', recursive: true })).entries || []; } catch { return []; }
  const items = [];
  const songs = native.SONGS.normalize('NFC');
  const known = media.knownFiles();
  for (const en of entries) {
    const p = String(en.path || '').normalize('NFC');
    const name = String(en.name || '').normalize('NFC');
    // only files outside the songs folder that the library doesn't already use
    if (en.dir || !p || p.startsWith('/') || p.split('/').includes(songs) || known.has(p) || name.startsWith('.')) continue;
    if (!isMediaName(name)) continue;
    const parts = p.split('/');
    parts.pop();
    items.push({
      name, size: en.size, folder: parts.pop() || '',
      inbox: p,
    });
  }
  return items;
}

/** Move an inbox file into the songs folder, then import it like any other. */
export async function claimInbox(item) {
  const r = await native.Files.move({ from: item.inbox, to: `${native.SONGS}/${native.safeName(item.name)}` });
  return { name: item.name, size: item.size, folder: item.folder, file: r.path };
}
