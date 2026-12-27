// Bridge to the iPhone app's own code (dandana/native). In the browser and
// the home-screen web app, isNative is false and nothing here runs.
//
// In the iPhone app:
//   • songs are real files in Documents/الأغاني (the Files app shows them),
//     the database only remembers each song's file name;
//   • a native engine plays the music, so the lock screen, the car screen and
//     next/previous keep working while iOS has frozen the web page;
//   • downloads and API calls go through native code (no browser limits).

const cap = window.Capacitor;
export const isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()
  && cap.Plugins && cap.Plugins.DandanaAudio && cap.Plugins.DandanaFiles);
export const Audio = isNative ? cap.Plugins.DandanaAudio : null;
/** 'ios' | 'android' | 'web' */
export const platform = isNative ? cap.getPlatform() : 'web';
export const isAndroid = platform === 'android';
export const isIOS = platform === 'ios';
/** Updates come as a new install file. */
export const installFile = isAndroid ? 'APK' : 'IPA';
export const Files = isNative ? cap.Plugins.DandanaFiles : null;
/** iPhone app: the in-app browser and YouTube's files. */
export const Web = (isIOS && cap.Plugins.DandanaWeb) || null;

export const SONGS = 'الأغاني';
/** The web app's address (YouTube keys limited to the site). */
export const WEB_URL = 'https://visionary-lolly-96be0f.netlify.app/';
const ART = 'art';
let roots = null;
const artOnDisk = new Set();

/** Load the app's folder locations. Call once before anything else here. */
export async function init() {
  if (!isNative) return;
  roots = await Files.info();
  await Files.mkdir({ path: SONGS }).catch(() => {});
  try {
    const r = await Files.list({ path: ART, root: 'library' });
    for (const e of r.entries || []) artOnDisk.add(e.name.replace(/\.jpg$/, ''));
  } catch { /* first run */ }
}

/** What the app told us at start: folder locations and the backup folder's name. */
export const appInfo = () => roots;
export const absPath = (rel, root = 'documents') => roots[root] + '/' + rel;

/** URL the web view can load (video element, fetch) for a file. */
export function fileSrc(rel, root = 'documents') {
  const p = absPath(rel, root).split('/').map(encodeURIComponent).join('/');
  return cap.convertFileSrc(p);
}

/** capacitor://…/_capacitor_file_/… → absolute file path (for the native player). */
export function pathFromSrc(src) {
  const i = src.indexOf('/_capacitor_file_');
  if (i < 0) return null;
  return src.slice(i + '/_capacitor_file_'.length).split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } }).join('/');
}

/** A file name that is safe on iOS and in URLs. */
export function safeName(name, fallback = 'song') {
  let n = (name || '').normalize('NFC').replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (n.startsWith('.')) n = n.replace(/^\.+/, '');
  if (!n) n = fallback;
  if (n.length > 120) {
    const m = n.match(/(\.[a-z0-9]{2,5})$/i);
    n = n.slice(0, 120 - (m ? m[1].length : 0)).trim() + (m ? m[1] : '');
  }
  return n;
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)); };
    r.onerror = () => reject(r.error || new Error('read'));
    r.readAsDataURL(blob);
  });
}

/** Write a Blob to a file in chunks. Returns the size written. */
export async function writeBlob(rel, blob, { root = 'documents', onProgress } = {}) {
  const CH = 3 * 1024 * 1024;
  if (!blob.size) { await Files.write({ path: rel, root, data: '', append: false }); return 0; }
  for (let off = 0; off < blob.size; off += CH) {
    const data = await toBase64(blob.slice(off, off + CH));
    await Files.write({ path: rel, root, data, append: off > 0 });
    onProgress && onProgress(Math.min(1, (off + CH) / blob.size));
  }
  return blob.size;
}

/** Save a song Blob into the songs folder under a readable, unique name. Returns the relative path. */
export async function saveSong(blob, name) {
  const tmp = `${SONGS}/.incoming-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await writeBlob(tmp, blob);
  const r = await Files.move({ from: tmp, to: `${SONGS}/${safeName(name)}` });
  return r.path;
}

/**
 * A Blob-like view of a file that reads only the parts asked for
 * (enough for the tag reader, without loading a whole video into memory).
 */
export function fileBlob(rel, size, type = '', root = 'documents', start = 0, end = size) {
  const src = fileSrc(rel, root);
  return {
    size: Math.max(0, end - start), type,
    slice(a = 0, b = this.size, t = type) {
      const s = Math.min(end, start + Math.max(0, a)), e = Math.min(end, start + Math.max(0, b < 0 ? this.size + b : b));
      return fileBlob(rel, size, t, root, s, Math.max(s, e));
    },
    async arrayBuffer() {
      if (end <= start) return new ArrayBuffer(0);
      const r = await fetch(src, { headers: { Range: `bytes=${start}-${end - 1}` } });
      return r.arrayBuffer();
    },
  };
}

/** The whole file as a real Blob (for sending to AI services etc.). */
export async function readBlob(rel, type = '', root = 'documents') {
  const r = await fetch(fileSrc(rel, root));
  const b = await r.blob();
  return type && b.type !== type ? new Blob([b], { type }) : b;
}

/** A small text file's contents. Throws when it isn't there. */
export async function readText(rel, root = 'documents') {
  const r = await fetch(fileSrc(rel, root) + '?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('no file');
  return r.text();
}

/**
 * Download straight to a file. onProgress(got, total). piece: ask for this many bytes at a time.
 * Resolves {path, absolute, size, mime, filename}.
 */
export async function download(url, rel, { root = 'documents', headers, onProgress, signal, piece = 0 } = {}) {
  const id = 'dl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const sub = Files.addListener('progress', (e) => { if (e && e.id === id && onProgress) onProgress(e.got || 0, e.total || 0); });
  const stop = () => Files.cancel({ id }).catch(() => {});
  if (signal) {
    if (signal.aborted) throw new DOMException('abort', 'AbortError');
    signal.addEventListener('abort', stop);
  }
  try {
    return await Files.download({ id, url, path: rel, root, headers: headers || {}, piece });
  } catch (e) {
    if (signal && signal.aborted) throw new DOMException('abort', 'AbortError');
    throw e;
  } finally {
    if (signal) signal.removeEventListener('abort', stop);
    try { sub.remove(); } catch { /* ignore */ }
  }
}

/** fetch()-like call through native code (no cross-site limits). */
export async function request(url, { method = 'GET', headers = {}, body, timeout = 30000 } = {}) {
  const r = await Files.request({ url, method, headers, body: body == null ? undefined : String(body), timeout });
  const h = r.headers || {};
  return {
    ok: r.status >= 200 && r.status < 300, status: r.status, url: r.url,
    headers: { get: (k) => h[String(k).toLowerCase()] ?? null },
    text: async () => r.body || '',
    json: async () => JSON.parse(r.body || 'null'),
  };
}

export function share(rel, root = 'documents') {
  return Files.share({ path: rel, root });
}

// ---------------------------------------------------------------- cover art for the lock screen

const artWriting = new Map();
/** Absolute path of a cover on disk, or null (and start writing it). */
export function artPath(artId, loadBlob) {
  if (!isNative || !artId) return null;
  if (artOnDisk.has(artId)) return absPath(`${ART}/${artId}.jpg`, 'library');
  if (loadBlob) ensureArt(artId, loadBlob);
  return null;
}
/** A cover file was put in place by other code (restore). */
export const artSaved = (artId) => artOnDisk.add(artId);
export function ensureArt(artId, loadBlob) {
  if (!artId || artOnDisk.has(artId)) return Promise.resolve(true);
  if (artWriting.has(artId)) return artWriting.get(artId);
  const p = (async () => {
    try {
      const blob = await loadBlob(artId);
      if (!blob) return false;
      await writeBlob(`${ART}/${artId}.jpg`, blob, { root: 'library' });
      artOnDisk.add(artId);
      return true;
    } catch { return false; } finally { artWriting.delete(artId); }
  })();
  artWriting.set(artId, p);
  return p;
}

// ---------------------------------------------------------------- the player element

let keySeq = 0;
export const newKey = () => 'k' + Date.now().toString(36) + '-' + (++keySeq);

/**
 * Stands in for the <audio> element: same properties, methods and events,
 * but the sound comes from the native engine. The player sets `meta` and
 * `neighbors` before giving it a src.
 */
export class NativeMedia extends EventTarget {
  constructor() {
    super();
    this.isNative = true;
    this._src = '';
    this._t = 0;
    this._rate = 1;
    this.paused = true;
    this.ended = false;
    this.duration = NaN;
    this.readyState = 0;
    this.error = null;
    this.errorHandled = false;
    this.loop = false;
    this.muted = false;
    this.preload = 'auto';
    this.controls = false;
    this.key = null;
    this.meta = null;
    this.startAt = 0; // where the next src should start (seconds)
    this.neighbors = null; // () => {upcoming, history}
    this._pending = null;
    this.seq = 0;
    const on = (n, fn) => Audio.addListener(n, (d) => { try { fn(d || {}); } catch (e) { console.error(e); } });
    on('loaded', (d) => {
      if (d.key !== this.key) return;
      if (d.duration > 0) this.duration = d.duration;
      this.readyState = 4;
      this.fire('durationchange'); this.fire('loadedmetadata'); this.fire('canplay');
    });
    on('time', (d) => {
      if (d.key !== this.key) return;
      this._t = d.time || 0;
      if (d.duration > 0 && !(this.duration > 0)) { this.duration = d.duration; this.fire('durationchange'); }
      this.fire('timeupdate');
    });
    on('status', (d) => {
      if (d.key && d.key !== this.key) return;
      const wasPaused = this.paused;
      this.paused = !d.playing;
      if (d.buffering) this.fire('waiting');
      else if (d.playing) this.fire('playing');
      if (wasPaused && !this.paused) this.fire('play');
      if (!wasPaused && this.paused) this.fire('pause');
    });
    on('seeked', (d) => { this._t = d.time || 0; this.fire('seeked'); });
    on('error', (d) => {
      if (d.key !== this.key) return;
      this.error = { code: 4, message: d.message || '' };
      this.errorHandled = !!d.handled;
      this.fire('error');
    });
    for (const n of ['advanced', 'ended', 'looped', 'remote']) on(n, (d) => this.onLogged(d.type ? d : { ...d, type: n }));
    on('sleep', () => this.fire('nativesleep'));
    on('skipped', () => this.fire('nativeskipped'));
    // After iOS restarted the page, the engine may still be playing: start from
    // where it is, without replaying events meant for the page that is gone.
    this.boot = Audio.getState({ since: 1e9 }).then((s) => { this.seq = Math.max(this.seq, s.seq || 0); return s; }, () => null);
  }

  /** Take over a song the engine is already playing (page restarted). */
  adopt(s) {
    this.key = s.key;
    this._src = 'native:' + s.key;
    this._t = s.time || 0;
    this.duration = s.duration > 0 ? s.duration : NaN;
    this.readyState = 4;
    this.paused = !s.playing;
    this.ended = false;
    this.error = null;
    this._pending = null;
  }

  fire(type, detail) {
    this.dispatchEvent(detail === undefined ? new Event(type) : new CustomEvent(type, { detail }));
  }

  /** Events the engine also keeps in a log (in case the page was asleep). */
  onLogged(d) {
    if (d.seq) {
      if (d.seq <= this.seq) return;
      this.seq = d.seq;
    }
    if (d.type === 'advanced') {
      this.key = d.key;
      this._src = 'native:' + d.key;
      this._t = 0;
      this.duration = NaN;
      this.readyState = 0;
      this.ended = false;
      this.error = null;
      this.paused = false;
      this.fire('nativeadvance', d);
    } else if (d.type === 'ended') {
      if (d.key !== this.key) return;
      this.ended = true;
      this.paused = true;
      this.fire('nativeended', d);
      this.fire('ended');
    } else if (d.type === 'looped') {
      this.fire('nativelooped', d);
    } else if (d.type === 'remote') {
      this.fire('nativeremote', d);
    }
  }

  /** Catch up after the page slept: replay missed events, return the engine's state. */
  async sync() {
    await this.boot;
    const s = await Audio.getState({ since: this.seq });
    for (const d of s.log || []) this.onLogged(d);
    if (s.key && s.key === this.key) {
      this._t = s.time || this._t;
      if (s.duration > 0) this.duration = s.duration;
      const wasPaused = this.paused;
      this.paused = !s.playing;
      if (wasPaused !== this.paused) this.fire(this.paused ? 'pause' : 'play');
      this.fire('timeupdate');
    }
    return s;
  }

  get src() { return this._src; }
  set src(v) {
    v = String(v || '');
    this._src = v;
    this.key = newKey();
    this._t = 0;
    this.duration = NaN;
    this.readyState = 0;
    this.ended = false;
    this.error = null;
    this.errorHandled = false;
    const meta = this.meta || {};
    const startAt = this.startAt || 0;
    this.meta = null;
    this.startAt = 0;
    this._pending = { key: this.key, src: v, meta, startAt, autoplay: false };
    const p = this._pending;
    // wait a tick: the player calls play() or load() right after setting src
    Promise.resolve().then(() => this.flush(p));
  }

  getAttribute(n) { return n === 'src' ? (this._src || null) : null; }
  setAttribute() {}
  removeAttribute(n) {
    if (n !== 'src') return;
    this._src = '';
    this.key = null;
    this._pending = null;
  }

  async flush(p) {
    if (this._pending !== p) return;
    this._pending = null;
    let url = p.src;
    if (url.startsWith('blob:')) {
      // a stream kept in memory: hand the engine a file instead
      const blob = await (await fetch(url)).blob();
      const rel = `stream-${Date.now()}.${/video/.test(blob.type) ? 'mp4' : 'm4a'}`;
      await writeBlob(rel, blob, { root: 'caches' });
      url = absPath(rel, 'caches');
    } else if (url.includes('/_capacitor_file_')) {
      url = pathFromSrc(url);
    }
    if (this.key !== p.key) return;
    const n = this.neighbors ? this.neighbors() : { upcoming: [], history: [] };
    if (!p.autoplay) this.paused = true;
    await Audio.playItem({
      item: { ...p.meta, key: p.key, url },
      autoplay: p.autoplay,
      startAt: p.startAt || 0,
      upcoming: n.upcoming || [],
      history: n.history || [],
      loop: !!n.loop,
    }).catch((e) => {
      if (this.key !== p.key) return;
      this.error = { code: 4, message: e.message || '' };
      this.fire('error');
    });
  }

  play() {
    if (this._pending) { this._pending.autoplay = true; this.paused = false; return Promise.resolve(); }
    if (!this.key) return Promise.reject(new DOMException('no source', 'NotSupportedError'));
    const was = this.paused;
    this.paused = false;
    this.ended = false;
    if (was) this.fire('play');
    return Audio.play().then(() => {});
  }
  pause() {
    if (this._pending) this._pending.autoplay = false;
    const was = this.paused;
    this.paused = true;
    if (this.key) Audio.pause().catch(() => {});
    if (!was) this.fire('pause');
  }
  load() {
    if (this._pending) { this._pending.autoplay = false; return; }
    if (!this._src) Audio.stop().catch(() => {});
  }

  get currentTime() { return this._t; }
  set currentTime(t) {
    this._t = Math.max(0, +t || 0);
    if (this.key && !this._pending) Audio.seek({ time: this._t }).catch(() => {});
  }
  get playbackRate() { return this._rate; }
  set playbackRate(r) {
    this._rate = +r || 1;
    Audio.setRate({ rate: this._rate }).catch(() => {});
    this.fire('ratechange');
  }
}
