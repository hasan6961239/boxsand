// Where each song's audio/video lives.
//   Browser / home-screen app: a Blob in IndexedDB ('media' store: {id, blob}).
//   iPhone app: a real file in Documents/الأغاني ('media' store: {id, file}).
import * as db from './db.js';
import * as native from './native.js';

const files = new Map(); // iPhone app: track id → file path relative to Documents

/** iPhone app: remember every song's file (small records, read once at start). */
export async function load() {
  if (!native.isNative) return;
  files.clear();
  for (const r of await db.all('media')) if (r && r.file) files.set(r.id, r.file);
}

export const fileOf = (id) => files.get(id) || null;

const nfc = (p) => String(p || '').normalize('NFC');
/** Every song file the library uses (one Unicode form), to keep them safe from cleanups. */
export const knownFiles = () => new Set([...files.values()].map(nfc));
export const isKnownFile = (p) => knownFiles().has(nfc(p));

// While a song is being saved, its file is already in the songs folder but
// not in the library yet. The folder scan must not take it for a stray file.
let holds = 0, holdSeq = 0;
export function hold() {
  holds++; holdSeq++;
  let on = true;
  return () => { if (on) { on = false; holds--; } };
}
/** A mark to compare later: null while songs are being saved. */
export const settled = () => (holds ? null : holdSeq);

/** Point a song at another file (restored, or renamed by the user in the Files app). */
export async function relink(id, file) {
  files.set(id, file);
  await db.put('media', { id, file });
}
/** Forget where a song's file is, without touching the file (self-test). */
export const unlink = (id) => files.delete(id);
/** Song → file for many songs at once (library restored from disk). */
export async function relinkMany(list) {
  for (const r of list) files.set(r.id, r.file);
  await db.putMany('media', list.map(({ id, file }) => ({ id, file })));
}

/**
 * The record to store for a new song. Give `file` when the song is already on
 * disk (iPhone downloads), otherwise `blob` (+ `name` for the file name).
 */
export async function record(id, { blob, file, name }) {
  if (!native.isNative) return { id, blob };
  if (!file) file = await native.saveSong(blob, name || id);
  files.set(id, file);
  return { id, file };
}

/** After songs are deleted from the library: remove their files too. */
export function forget(ids) {
  if (!native.isNative) return;
  const paths = ids.map((id) => files.get(id)).filter(Boolean);
  ids.forEach((id) => files.delete(id));
  if (paths.length) native.Files.remove({ paths }).catch(() => {});
}

/** The whole song as a Blob (AI lyrics, sharing). */
export async function blob(id, type = '') {
  if (native.isNative) {
    const f = files.get(id);
    if (!f) return null;
    return native.readBlob(f, type);
  }
  const rec = await db.get('media', id);
  return rec ? rec.blob : null;
}

/** For reading parts of the file (its tags) without loading all of it. */
export async function parts(t) {
  if (!native.isNative) return blob(t.id);
  const f = files.get(t.id);
  return f && t.size ? native.fileBlob(f, t.size, '') : null;
}

/** A URL a media element can play. revoke() it when done (no-op for files). */
export async function url(id) {
  if (native.isNative) {
    const f = files.get(id);
    return f ? { src: native.fileSrc(f), revoke() {} } : null;
  }
  const rec = await db.get('media', id);
  if (!rec || !rec.blob) return null;
  const src = URL.createObjectURL(rec.blob);
  return { src, revoke: () => URL.revokeObjectURL(src) };
}
