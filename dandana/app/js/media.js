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
