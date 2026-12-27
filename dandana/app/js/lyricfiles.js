// Lyrics as small files next to the library (iPhone / Android app), one per
// song: library/lyrics/<song>.json = {data, tr, lines:[{t, text, sub}]}.
// The native engine reads `lines` when a song starts, so the words show on
// the car screen and the lock screen while iOS keeps the page asleep; and
// they bring the lyrics back if the web view's database is lost.
import * as lib from './library.js';
import * as native from './native.js';
import { lyricsOf, translationFor, shownLines } from './lyrics.js';

const DIR = 'lyrics';
const onDisk = new Set();
let onChange = null;

const rel = (id) => `${DIR}/${id}.json`;

/** What the engine needs: timed lines with the translation beside each. */
function engineLines(t, data) {
  if (!data || !data.synced || !data.synced.length) return [];
  const show = shownLines(data, translationFor(t, data));
  return data.synced.map((l, i) => ({ t: l.t, text: show[i].text || '', ...(show[i].sub ? { sub: show[i].sub } : {}) }));
}

/** Absolute path of a song's lyrics for the engine, or null. */
export const pathOf = (id) => (native.isNative && onDisk.has(id) ? native.absPath(rel(id), 'library') : null);

export async function read(id) {
  if (!onDisk.has(id)) return null;
  try { return JSON.parse(await native.readText(rel(id), 'library')); } catch { return null; }
}

async function write(id) {
  const t = lib.tracks.get(id);
  const data = t && lyricsOf(t);
  if (!data) {
    if (onDisk.delete(id)) await native.Files.remove({ path: rel(id), root: 'library' }).catch(() => {});
  } else {
    // `data` is what comes back after a lost database, so it is the words as they were found
    const body = JSON.stringify({ data: t.lyricsData || data, tr: t.lyricsTr || null, lines: engineLines(t, data) });
    await native.writeBlob(rel(id), new Blob([body]), { root: 'library' });
    onDisk.add(id);
  }
  if (onChange) onChange(id);
}

/** Start keeping the files in step with the library. onChanged(id): lyrics of a song were written. */
export async function init(onChanged) {
  if (!native.isNative) return;
  onChange = onChanged;
  try {
    const r = await native.Files.list({ path: DIR, root: 'library' });
    for (const e of r.entries || []) onDisk.add(e.name.replace(/\.json$/, ''));
  } catch { /* first run */ }
}

export function watch() {
  if (!native.isNative) return;
  lib.on('lyrics', (id) => { write(id).catch((e) => console.warn('lyrics file', e)); });
  lib.on('settings', (k) => { if (k === 'lyrLang') rewrite().catch(console.warn); });
  lib.on('deleted', (ids) => {
    const gone = ids.filter((id) => onDisk.delete(id)).map(rel);
    if (gone.length) native.Files.remove({ paths: gone, root: 'library' }).catch(() => {});
  });
}

/** Songs that got lyrics before this version: write their files, a few at a time. */
export async function fill() {
  for (const t of lib.list()) {
    if (onDisk.has(t.id) || !lyricsOf(t)) continue;
    await write(t.id).catch(() => {});
    await new Promise((r) => setTimeout(r, 30));
  }
}

/** The language to show changed: only translated songs look different. The one playing goes first. */
let round = 0;
async function rewrite() {
  const my = ++round;
  const { player } = await import('./player.js');
  const now = player.current && player.current.trackId;
  const ids = lib.list().filter((t) => t.lyricsTr).map((t) => t.id).sort((a, b) => (b === now) - (a === now));
  for (const id of ids) {
    if (my !== round) return;
    await write(id).catch(() => {});
    await new Promise((r) => setTimeout(r, 15));
  }
}
