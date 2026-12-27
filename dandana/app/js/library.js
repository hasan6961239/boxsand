// In-memory view of the library, backed by IndexedDB. Track metadata for a
// few thousand songs is small, so everything is loaded once at startup.
import * as db from './db.js';
import { norm, uid } from './util.js';
import { fixMojibake } from './tags.js';
import * as media from './media.js';
import { find } from './search.js';

export const tracks = new Map();
export const playlists = new Map();
const listeners = new Map();

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
export function emit(type, detail) {
  for (const fn of listeners.get(type) || []) {
    try { fn(detail); } catch (e) { console.error(e); }
  }
}

// ---------------------------------------------------------------- settings

export const DEFAULTS = {
  serverUrl: '',
  serverKey: '',
  ytKey: '',
  aiProvider: 'gemini',
  geminiKey: '',
  groqKey: '',
  claudeKey: '',
  aiAuto: true,
  trAuto: true,
  lyrLang: 'both', // both | ar | orig
  bothNames: true,
  autoArt: true,
  bgJobs: true,
  carLyrics: true,
  voiceFirst: true,
  carButtons: 'tracks',
  sponsorSkip: true,
  dlEngine: 'auto',
  cobaltUrl: '',
  cobaltKey: '',
  theme: 'night',
  accent: 'auto',
  audioFormat: 'm4a',
  dlPhone: true,
  videoQuality: '720',
  videoMode: true,
  bgAudio: true,
  mixNew: true,
  shuffle: false,
  repeat: 'off',
  speed: 1,
  librarySort: 'added',
  reelsSource: '', // 'yt' | 'local'; empty: YouTube when there is a key
  recentSearches: [],
  nearSearch: true,
  tabReset: true,
  homeHello: true,
  homeQuick: true,
  homeRecent: true,
  homeTaste: true,
  homeTop: true,
  homeArtists: true,
  homeAdded: true,
  homePlaylists: true,
  homeStations: true,
  tabDiscover: true,
  tabReels: true,
  tabRadio: true,
  libVideos: true,
  libArtists: true,
  libAlbums: true,
  autoInbox: true,
  similar: true,
  resumeLast: true,
  npTint: true,
  npSwipe: true,
  npQueue: true,
  npSleep: true,
  npSpeed: true,
  carWidget: true,
  widgetLyrics: true,
  crossfade: false,
  crossfadeSec: 5,
  quietVoice: false,
  motion: true,
  mTabs: true,
  mTabColors: true,
  mHeart: true,
  mDelete: true,
  mTide: true,
  mWait: true,
  mTheme: true,
  mLabels: true,
  mModes: true,
  mSearch: true,
  mShare: true,
  mFly: true,
  mEmpty: true,
  helloArt: true,
  occasions: true,
  occTint: true,
  occRamadan: true,
  occEid: true,
  occHijri: true,
  occNational: true,
  occNewYear: true,
  hijriShift: 0,
  npLyrics: true,
  lyrTap: true,
  aiNames: true,
  aiPlaylists: true,
  aiExplain: true,
  aiRecs: true,
  radioNow: true,
  radioFavs: [],
  lastQueue: null,
};
export const settings = { ...DEFAULTS };

/** True when no settings were saved yet: a new install, or the database was lost. */
export let freshSettings = false;
export async function loadSettings() {
  const s = await db.kvGet('settings', null);
  freshSettings = !s;
  Object.assign(settings, DEFAULTS, s || {});
  // the home server is gone from the app; an address saved long ago must not get in the way
  Object.assign(settings, { serverUrl: '', serverKey: '', dlEngine: 'auto' });
  if (s && s.showTr === false && !s.lyrLang) settings.lyrLang = 'orig'; // the switch before 1.8
  delete settings.showTr;
  await loadBuiltinKeys();
}

// Keys that may come inside the app: an optional file next to index.html,
// {"youtube":"…","gemini":"…","groq":"…","claude":"…"}. It is never in the
// repository or on the web page; whoever signs the app can put it in. A key
// typed in the settings wins over it.
const builtin = {};
const IN_FILE = { youtube: 'ytKey', gemini: 'geminiKey', groq: 'groqKey', claude: 'claudeKey' };
async function loadBuiltinKeys() {
  if (!window.Capacitor?.isNativePlatform?.()) return;
  const take = (j) => { for (const [name, k] of Object.entries(IN_FILE)) if (typeof j[name] === 'string' && j[name].trim()) builtin[k] = j[name].trim(); };
  try {
    take(await (await fetch('builtin-keys.json', { cache: 'no-store' })).json());
  } catch { /* the usual case: no such file */ }
  // Android: a file can't be added after signing, so they come in the signing block (ApkKeys.java)
  if (window.Capacitor.getPlatform() !== 'android') return;
  try {
    const r = await window.Capacitor.Plugins.DandanaFiles.builtinKeys();
    if (r.keys) take(JSON.parse(r.keys));
  } catch { /* none */ }
}
/** The key to use: ytKey, geminiKey, groqKey or claudeKey. */
export const key = (k) => (settings[k] || '').trim() || builtin[k] || '';
export const isBuiltin = (k) => !(settings[k] || '').trim() && !!builtin[k];
/** Keys and passwords: they stay in the app's own database and go into no copy or backup. */
export const SECRETS = ['serverKey', 'cobaltKey', 'ytKey', 'geminiKey', 'groqKey', 'claudeKey'];
export function settingsWithoutKeys() {
  const s = { ...settings };
  for (const k of SECRETS) s[k] = '';
  return s;
}
export async function setSetting(k, v) {
  settings[k] = v;
  await db.kvSet('settings', { ...settings });
  emit('settings', k);
}

// ---------------------------------------------------------------- load

export let repairedOnLoad = 0;

/** Fix names that were saved garbled (wrong text encoding). Returns how many changed. */
export async function repairNames(list = [...tracks.values()]) {
  const fixed = [];
  for (const t of list) {
    let changed = false;
    for (const k of ['title', 'artist', 'album', 'albumArtist', 'fileName']) {
      if (!t[k]) continue;
      const v = fixMojibake(t[k]);
      if (v !== t[k]) { t[k] = v; changed = true; }
    }
    if (t.lyrics) { const v = fixMojibake(t.lyrics); if (v !== t.lyrics) { t.lyrics = v; changed = true; } }
    if (changed) { t._n = searchKey(t); fixed.push(t); }
  }
  if (fixed.length) await db.putMany('tracks', fixed.map(({ _n, ...plain }) => plain));
  return fixed.length;
}

export async function load() {
  const [ts, ps] = await Promise.all([db.all('tracks'), db.all('playlists')]);
  tracks.clear();
  for (const t of ts) { t._n = searchKey(t); tracks.set(t.id, t); }
  try { repairedOnLoad = await repairNames(ts); } catch (e) { console.warn('repair', e); }
  playlists.clear();
  for (const p of ps) playlists.set(p.id, p);
  emit('tracks');
  emit('playlists');
}

export function searchKey(t) {
  const alt = altOf(t);
  return norm(`${t.title} ${t.artist} ${t.album} ${t.fileName || ''}${alt ? ` ${alt.title} ${alt.artist}` : ''}`);
}

/** The same song in the other alphabet (see spell.js), as long as its name hasn't changed since. */
export const nameKey = (t) => norm(t.title) + '|' + norm(t.artist);
export const altOf = (t) => (t && t.alt && t.alt.of === nameKey(t) ? t.alt : null);

export function list() {
  return [...tracks.values()];
}

export async function saveTrack(t, { silent } = {}) {
  t._n = searchKey(t);
  tracks.set(t.id, t);
  const { _n, ...plain } = t;
  await db.put('tracks', plain);
  if (!silent) emit('tracks', t.id);
}

export async function updateTrack(id, patch, opts) {
  const t = tracks.get(id);
  if (!t) return;
  // a corrected name deserves a new lyrics search
  if (!t.lyricsData && t.lyricsChecked && !('lyricsChecked' in patch) && ((patch.title ?? t.title) !== t.title || (patch.artist ?? t.artist) !== t.artist)) patch = { ...patch, lyricsChecked: false };
  if ('lyricsData' in patch && t.lyrShift && !('lyrShift' in patch)) patch = { ...patch, lyrShift: 0 }; // other words, other timing
  Object.assign(t, patch);
  await saveTrack(t, opts);
  if ('lyricsData' in patch || 'lyrics' in patch || 'lyricsTr' in patch) emit('lyrics', id);
  return t;
}

/** Every picture kept for a song: its cover and its singer's. */
export const artsOf = (t) => [t.art, t.artistArt].filter(Boolean);

/** True after the user deleted songs: an empty library is then what they asked for. */
export let userDeleted = false;

export async function deleteTracks(ids) {
  const idset = new Set(ids);
  const stillUsedArt = new Set();
  for (const t of tracks.values()) if (!idset.has(t.id)) for (const a of artsOf(t)) stillUsedArt.add(a);
  const ops = [];
  for (const id of ids) {
    const t = tracks.get(id);
    ops.push(['tracks', id], ['media', id]);
    if (t) for (const a of artsOf(t)) if (!stillUsedArt.has(a)) ops.push(['art', a]);
  }
  await db.deleteAtomic(ops);
  userDeleted = true;
  for (const id of ids) tracks.delete(id);
  media.forget(ids);
  let touched = false;
  for (const p of playlists.values()) {
    const before = p.trackIds.length;
    p.trackIds = p.trackIds.filter((x) => !idset.has(x));
    if (p.trackIds.length !== before) { touched = true; await db.put('playlists', p); }
  }
  emit('deleted', ids);
  emit('tracks');
  if (touched) emit('playlists');
}

export async function toggleLike(id) {
  const t = tracks.get(id);
  if (!t) return false;
  t.liked = !t.liked;
  t.likedAt = t.liked ? Date.now() : null;
  await saveTrack(t);
  return t.liked;
}

// ---------------------------------------------------------------- derived

export function artistKey(name) {
  return norm(name || '') || 'unknown';
}

export function artists() {
  const map = new Map();
  for (const t of tracks.values()) {
    const name = t.artist || 'فنان غير معروف';
    const k = artistKey(t.artist);
    let a = map.get(k);
    if (!a) { a = { key: k, name, tracks: [], plays: 0, likes: 0, art: null }; map.set(k, a); }
    a.tracks.push(t);
    a.plays += t.plays || 0;
    if (t.liked) a.likes++;
    if (!a.pic && t.artistArt) a.pic = t.artistArt;
    if (!a.art && t.art) a.art = t.art;
  }
  // their own picture when there is one, else the cover of one of their songs
  for (const a of map.values()) a.art = a.pic || a.art;
  return [...map.values()];
}

export function albums() {
  const map = new Map();
  for (const t of tracks.values()) {
    if (!t.album) continue;
    const k = norm(t.album) + '|' + artistKey(t.albumArtist || t.artist);
    let a = map.get(k);
    if (!a) { a = { key: k, name: t.album, artist: t.albumArtist || t.artist || '', tracks: [], art: null }; map.set(k, a); }
    a.tracks.push(t);
    if (!a.art && t.art) a.art = t.art;
  }
  return [...map.values()].filter((a) => a.tracks.length > 0);
}

/** { items: best first, close: true when nothing fits and these are the nearest names }. */
export function lookFor(q, pool = list()) {
  return find(q, pool, (t) => ({ all: t._n, names: [t.title, t.artist, t.album] }), { fuzzy: settings.nearSearch });
}
export const search = (q, pool) => lookFor(q, pool).items;

export const SORTS = {
  added: { label: 'الأحدث', fn: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) },
  title: { label: 'الاسم', fn: (a, b) => (a.title || '').localeCompare(b.title || '', 'ar') },
  artist: { label: 'الفنان', fn: (a, b) => (a.artist || '').localeCompare(b.artist || '', 'ar') || (a.title || '').localeCompare(b.title || '', 'ar') },
  plays: { label: 'الأكثر تشغيلاً', fn: (a, b) => (b.plays || 0) - (a.plays || 0) || (b.lastPlayed || 0) - (a.lastPlayed || 0) },
  recent: { label: 'آخر تشغيل', fn: (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) },
  duration: { label: 'المدة', fn: (a, b) => (b.duration || 0) - (a.duration || 0) },
};

export function sorted(arr, key) {
  return arr.slice().sort((SORTS[key] || SORTS.added).fn);
}

export const SMART = {
  liked: { name: 'المفضلة', icon: 'heartf', get: () => sorted(list().filter((t) => t.liked), 'added').sort((a, b) => (b.likedAt || 0) - (a.likedAt || 0)) },
  top: { name: 'الأكثر استماعاً', icon: 'fire', get: () => sorted(list().filter((t) => t.plays > 0), 'plays').slice(0, 100) },
  recent: { name: 'استمعت مؤخراً', icon: 'clock', get: () => sorted(list().filter((t) => t.lastPlayed), 'recent').slice(0, 100) },
  added: { name: 'أُضيفت حديثاً', icon: 'plus', get: () => sorted(list(), 'added').slice(0, 100) },
  fresh: { name: 'لم تسمعها بعد', icon: 'sparkle', get: () => list().filter((t) => !t.plays) },
  videos: { name: 'الفيديوهات', icon: 'video', get: () => sorted(list().filter((t) => t.kind === 'video'), 'added') },
};

// ---------------------------------------------------------------- playlists

export async function createPlaylist(name, trackIds = []) {
  const p = { id: uid(), name, trackIds: [...trackIds], createdAt: Date.now(), updatedAt: Date.now() };
  playlists.set(p.id, p);
  await db.put('playlists', p);
  emit('playlists');
  return p;
}
export async function savePlaylist(p) {
  p.updatedAt = Date.now();
  playlists.set(p.id, p);
  await db.put('playlists', p);
  emit('playlists');
}
export async function addToPlaylist(pid, ids) {
  const p = playlists.get(pid);
  if (!p) return 0;
  const have = new Set(p.trackIds);
  const add = ids.filter((id) => !have.has(id));
  p.trackIds.push(...add);
  await savePlaylist(p);
  return add.length;
}
export async function deletePlaylist(pid) {
  playlists.delete(pid);
  await db.del('playlists', pid);
  emit('playlists');
}

// ---------------------------------------------------------------- history

export async function recordPlay(id, listened) {
  const t = tracks.get(id);
  if (!t) return;
  t.plays = (t.plays || 0) + 1;
  t.lastPlayed = Date.now();
  await saveTrack(t, { silent: true });
  await db.put('history', { trackId: id, at: Date.now(), sec: Math.round(listened), artist: t.artist || '', title: t.title || '' });
  emit('played', id);
}
export async function recordSkip(id) {
  const t = tracks.get(id);
  if (!t) return;
  t.skips = (t.skips || 0) + 1;
  await saveTrack(t, { silent: true });
}

export function stats() {
  let size = 0, dur = 0, videos = 0;
  for (const t of tracks.values()) { size += t.size || 0; dur += t.duration || 0; if (t.kind === 'video') videos++; }
  return { count: tracks.size, size, dur, videos };
}

export function findDuplicate(fileName, size) {
  for (const t of tracks.values()) if (t.fileName === fileName && t.size === size) return t;
  return null;
}
export function findByYt(ytId) {
  for (const t of tracks.values()) if (t.ytId === ytId) return t;
  return null;
}
