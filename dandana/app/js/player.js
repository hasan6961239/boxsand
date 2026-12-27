// Playback engine: one <audio> (survives screen lock) and one <video> for
// clips, a queue of heterogeneous items, lock-screen controls, play counting,
// sleep timer and queue restore.
//
// Queue item shapes:
//   {type:'track', id}                         local file
//   {type:'yt', ytId, title, artist, thumbnail} YouTube via the server
//   {type:'ytq', artist, title, cover}          resolved to 'yt' on demand
//   {type:'preview', url, title, artist, cover} 30-second preview
//   {type:'radio', station}                     live radio
import * as lib from './library.js';
import * as db from './db.js';
import * as api from './api.js';
import { artURL, artBlob } from './art.js';
import * as native from './native.js';
import * as media from './media.js';
import * as lyricFiles from './lyricfiles.js';
import { watchNowPlaying } from './radio.js';
import * as sponsor from './sponsor.js';
import { toast, shuffle as shuffled } from './util.js';

// iPhone app: a native engine plays the sound (see native.js); the lock screen
// and car controls are native too, so the web Media Session stays unused.
const NATIVE = native.isNative;
const MS = 'mediaSession' in navigator && !NATIVE;
// iPhone app: the engine plays the sound of clips too and the page only shows
// their picture, silent. Sound from a <video> would take the car and the lock
// screen away from the engine: no song name, next/previous, lyrics or widget.
const PICTURE = native.isIOS;

let silentURL = null;
function silentWav() {
  if (silentURL) return silentURL;
  const sr = 8000, n = 400;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  silentURL = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  return silentURL;
}

/**
 * Name and buttons on the car and lock screen for sound that comes from the
 * page itself (reels, a clip the engine can't play). null: nothing to show.
 */
export function pageControls(meta, actions = {}) {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  try { ms.metadata = meta ? new MediaMetadata(meta) : null; } catch { /* ignore */ }
  for (const a of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']) {
    try { ms.setActionHandler(a, (meta && actions[a]) || null); } catch { /* unsupported */ }
  }
}

/**
 * iOS only lets a media element start playing from script once it has been
 * played inside a user gesture. Call this from a touch/click handler: it
 * plays the element silently for a moment so later play() calls — after an
 * IndexedDB read, from the lock screen, when a track ends — are allowed.
 */
export function unlockMedia(el, isBusy = () => false) {
  if (!el || el._unlocked) return;
  el._unlocked = true;
  const had = el.getAttribute('src');
  const wasMuted = el.muted;
  el.muted = true;
  if (!had) el.src = silentWav();
  const restore = () => {
    if (!had && el.getAttribute('src') === silentURL) { el.pause(); el.removeAttribute('src'); el.load(); }
    else if (had && !isBusy()) el.pause();
    el.muted = wasMuted;
  };
  try {
    const p = el.play();
    if (p && p.then) p.then(restore, restore); else restore();
  } catch { restore(); }
}

const AHEAD = NATIVE ? 3 : 2; // songs after this one kept ready

class Player extends EventTarget {
  constructor() {
    super();
    this.audio = NATIVE ? new native.NativeMedia() : document.getElementById('audio');
    this.video = document.createElement('video');
    this.video.className = 'np-video';
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('webkit-playsinline', '');
    this.el = this.audio;
    this.queue = [];
    this.original = [];
    this.index = -1;
    this.context = '';
    this.current = null;
    this.cache = new Map(); // item -> resolved source
    this.pending = new Map(); // item -> in-flight resolve
    this.bridging = false;
    this.token = 0;
    this.listened = 0;
    this.lastT = null;
    this.counted = false;
    this.wantPlaying = false;
    this.feeder = null;
    this.sleepAt = null;
    this.sleepEnd = false;
    this.npOpen = false;
    this.picture = false; // iPhone app: the clip's picture is on, following the engine
    this.webOnly = new Set(); // clips the engine couldn't open (WebM): the page plays them
    this.interrupted = false;
    this.userPaused = false;
    for (const el of [this.audio, this.video]) this.bind(el);
    if (PICTURE) {
      this.video.muted = true;
      for (const ev of ['timeupdate', 'play', 'pause', 'seeked', 'ratechange']) this.audio.addEventListener(ev, () => this.followSound());
    }
    if (NATIVE) this.setupNative();
    this.setupMediaSession();
    this.setupAudioSession();
    document.addEventListener('visibilitychange', () => this.onVisibility());
    setInterval(() => this.saveQueue(), 15000);
    lib.on('tracks', () => this.refreshInfo());
  }

  get shuffle() { return lib.settings.shuffle; }
  get repeat() { return lib.settings.repeat; }
  get playing() { return !this.el.paused && !this.el.ended; }
  get item() { return this.queue[this.index] || null; }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
    if (NATIVE && type === 'queue') this.pushNeighbors();
  }

  bind(el) {
    el.preload = 'auto';
    el.addEventListener('play', () => { if (el === this.el) { this.emit('state'); this.posState(); } });
    el.addEventListener('pause', () => {
      if (el !== this.el) return;
      // a pause we didn't ask for = iOS interrupted us (call, voice note, Siri…)
      if (!this.userPaused && this.wantPlaying && !this.bridging && !el.ended && el.readyState >= 2 && el.currentTime > 0) {
        this.interrupted = true; this.interruptedAt = Date.now();
      }
      this.emit('state'); this.posState();
    });
    el.addEventListener('seeked', () => el === this.el && this.posState());
    el.addEventListener('durationchange', () => el === this.el && this.posState());
    el.addEventListener('waiting', () => el === this.el && this.emit('buffering', true));
    el.addEventListener('playing', () => el === this.el && this.emit('buffering', false));
    el.addEventListener('timeupdate', () => el === this.el && !this.bridging && this.onTime());
    el.addEventListener('ended', () => el === this.el && !this.bridging && this.onEnded());
    el.addEventListener('ratechange', () => el === this.el && this.posState());
    el.addEventListener('loadedmetadata', () => {
      if (el !== this.el || !this.current || this.bridging) return;
      const d = el.duration;
      if (isFinite(d) && d > 0) {
        this.current.duration = d;
        const t = this.current.trackId && lib.tracks.get(this.current.trackId);
        if (t && (!t.duration || Math.abs(t.duration - d) > 2)) lib.updateTrack(t.id, { duration: d }, { silent: true });
      }
      this.emit('time');
      this.posState();
    });
    el.addEventListener('error', () => {
      if (el !== this.el || !this.current || !el.getAttribute('src') || this.bridging) return;
      const c = this.current;
      if (PICTURE && el.isNative && c.isVideo && !this.webOnly.has(c.src)) {
        this.webOnly.add(c.src);
        if (!document.hidden) { this.switchElement(true); return; }
      }
      const msg = c.live ? 'تعذّر تشغيل المحطة' : c.trackId ? 'تعذّر تشغيل هذا الملف (صيغة غير مدعومة؟)' : 'تعذّر تشغيل المقطع';
      toast(msg, { error: true });
      this.emit('error', msg);
      if (el.errorHandled) return; // the native engine already moved on
      if (!c.live && this.queue.length > 1 && this.wantPlaying) setTimeout(() => this.next(true), 1500);
    });
  }

  // ------------------------------------------------------------ resolving

  resolve(item, opts = {}) {
    if (this.cache.has(item)) return Promise.resolve(this.cache.get(item));
    if (this.pending.has(item)) return this.pending.get(item);
    const p = this._resolve(item, opts).then((r) => {
      this.pending.delete(item);
      this.cache.set(item, r);
      return r;
    }, (e) => { this.pending.delete(item); throw e; });
    this.pending.set(item, p);
    return p;
  }

  async _resolve(item, { quiet = false } = {}) {
    let r;
    if (item.type === 'track' && NATIVE) {
      r = this.trackSrc(item);
      r.art = await artURL(r.artId, 'full');
    } else if (item.type === 'track') {
      const t = lib.tracks.get(item.id);
      if (!t) throw new Error('الأغنية حُذفت');
      const rec = await db.get('media', item.id);
      if (!rec || !rec.blob) throw new Error('ملف الأغنية مفقود');
      r = {
        src: URL.createObjectURL(rec.blob), blob: true, isVideo: t.kind === 'video',
        title: t.title, artist: t.artist, album: t.album, duration: t.duration,
        art: await artURL(t.art, 'full'), artId: t.art, trackId: t.id, lyrics: t.lyrics,
      };
    } else if (item.type === 'yt' || item.type === 'ytq') {
      if (!item.ytId) {
        if (!api.canSearch()) throw new Error('للأغاني الجديدة كاملة أضف مفتاح يوتيوب من الإعدادات');
        const hit = await api.findOnYouTube(item.artist || '', item.title || '');
        if (!hit) throw new Error('لم أجد الأغنية على يوتيوب');
        item.ytId = hit.id;
        item.thumbnail = item.thumbnail || hit.thumbnail;
      }
      const vid = !!item.video && lib.settings.videoMode && api.hasServer();
      if (!api.hasServer() && !quiet) toast('يجهّز الأغنية… (ثوانٍ)');
      const p = await api.playableURL(item.ytId, { video: vid });
      r = {
        src: p.url, isVideo: vid,
        title: item.title, artist: item.artist, album: item.type === 'ytq' ? 'اكتشاف على ذوقك' : 'يوتيوب',
        duration: item.duration, art: item.cover || item.thumbnail, ytId: item.ytId, stream: true,
        streamBlob: p.blob || null, streamFile: p.file || null, streamName: p.filename || '',
      };
    } else if (item.type === 'preview') {
      const url = item.refresh ? await item.refresh() : item.url;
      r = { src: url, title: item.title, artist: item.artist, album: 'مقطع تجريبي', duration: 30, art: item.cover, preview: true };
    } else if (item.type === 'radio') {
      const s = item.station;
      let url = s.url_resolved || s.url;
      if (url.startsWith('http:') && location.protocol === 'https:') {
        url = api.hasServer() ? api.radioURL(url) : url.replace(/^http:/, 'https:');
      }
      r = { src: url, title: s.name, artist: [s.country, s.tags && s.tags.split(',')[0]].filter(Boolean).join(' · '), album: 'راديو', art: s.favicon, live: true, station: s };
    } else {
      throw new Error('عنصر غير معروف');
    }
    return r;
  }

  prune() {
    // keep resolved sources for previous, current and the next few so blob URLs don't pile up
    const keep = new Set(this.queue.slice(Math.max(0, this.index - 1), this.index + AHEAD + 1));
    if (this.repeat === 'all') keep.add(this.queue[0]);
    for (const [it, r] of this.cache) {
      if (!keep.has(it)) {
        if (r.blob) URL.revokeObjectURL(r.src);
        this.cache.delete(it);
      }
    }
  }

  /**
   * Read the neighbours into memory ahead of time. With the screen locked a
   * car/headphone "next" must switch src immediately: if it first waits on
   * storage, iOS suspends the page and the next song stays silent until the
   * phone is unlocked.
   */
  prefetchNext() {
    const next = this.queue[this.index + 1] || (this.repeat === 'all' ? this.queue[0] : null);
    const take = (it, any) => it && (it.type === 'track' || (any && (it.type === 'yt' || it.type === 'ytq')));
    if (take(next, true)) this.resolve(next, { quiet: true }).catch(() => {}).then(() => this.pushNeighbors());
    const prev = this.queue[this.index - 1];
    if (take(prev, false)) this.resolve(prev, { quiet: true }).catch(() => {});
    const after = this.queue[this.index + 2];
    if (take(after, false)) setTimeout(() => this.resolve(after, { quiet: true }).catch(() => {}), 3000);
    this.fetchAhead();
    this.skipsAhead();
  }

  /** iPhone app: have the next YouTube songs as files before the phone is locked (nobody can fetch them then). */
  async fetchAhead() {
    if (!NATIVE || this.fetching) return;
    this.fetching = true;
    try {
      for (;;) {
        const it = this.queue.slice(this.index + 1, this.index + 1 + AHEAD)
          .find((x) => (x.type === 'yt' || x.type === 'ytq') && !this.cache.has(x) && !(Date.now() - (x._failed || 0) < 120e3));
        if (!it) break;
        try { await this.resolve(it, { quiet: true }); } catch { it._failed = Date.now(); }
        this.pushNeighbors();
      }
    } finally { this.fetching = false; }
  }

  // ------------------------------------------------------------ parts that aren't music (SponsorBlock)

  ytIdOf(src) { return src.live ? null : src.ytId || (src.trackId && (lib.tracks.get(src.trackId) || {}).ytId) || null; }

  loadSkips(src) {
    this.skips = null;
    const id = lib.settings.sponsorSkip && this.ytIdOf(src);
    if (!id) return;
    sponsor.segments(id).then((seg) => {
      if (this.current !== src || !seg.length) return;
      this.skips = seg;
      // the iPhone engine jumps over them by itself, also with the screen off
      if (native.isIOS && this.el.isNative && this.el.key) native.Audio.setSkips({ key: this.el.key, skips: sponsor.text(seg) }).catch(() => {});
    }).catch(() => {});
  }

  /** Look the next songs up while the page is awake. */
  async skipsAhead() {
    if (!native.isIOS || !lib.settings.sponsorSkip || this.lookingUp) return;
    this.lookingUp = true;
    let found = false;
    try {
      for (const it of this.queue.slice(this.index + 1, this.index + 16)) {
        const id = it.ytId || (it.type === 'track' && (lib.tracks.get(it.id) || {}).ytId);
        if (id && !sponsor.known(id) && (await sponsor.segments(id)).length) found = true;
      }
    } catch { /* optional */ } finally { this.lookingUp = false; }
    if (found) this.pushNeighbors();
  }

  // ------------------------------------------------------------ queue ops

  /** Replace the queue and start playing. */
  playItems(items, start = 0, { context = '', shuffle = null, feeder = null, autoplay = true } = {}) {
    if (!items.length) return;
    this.feeder = feeder;
    this.context = context;
    if (shuffle != null && shuffle !== this.shuffle) lib.setSetting('shuffle', shuffle);
    this.original = items.slice();
    // start = -1 means "any song" (used by the shuffle buttons)
    let q = items.slice();
    let idx = Math.max(0, Math.min(start, q.length - 1));
    if (this.shuffle && !feeder) {
      const first = start >= 0 ? q[idx] : null;
      const rest = this.smartShuffle(q.filter((x) => x !== first));
      q = first ? [first, ...rest] : rest;
      idx = 0;
    }
    this.queue = q;
    this.emit('queue');
    return this.load(idx, autoplay);
  }

  playTracks(ids, start = 0, opts = {}) {
    return this.playItems(ids.map((id) => ({ type: 'track', id })), start, opts);
  }

  smartShuffle(items) {
    const a = shuffled(items);
    // nudge apart consecutive songs by the same artist
    const artistOf = (it) => (it.type === 'track' ? (lib.tracks.get(it.id) || {}).artist : it.artist) || '';
    for (let i = 1; i < a.length; i++) {
      if (artistOf(a[i]) && artistOf(a[i]) === artistOf(a[i - 1])) {
        for (let j = i + 1; j < a.length; j++) {
          if (artistOf(a[j]) !== artistOf(a[i - 1])) { [a[i], a[j]] = [a[j], a[i]]; break; }
        }
      }
    }
    return a;
  }

  playNext(items) {
    items = [].concat(items);
    if (this.index < 0) return this.playItems(items, 0);
    this.queue.splice(this.index + 1, 0, ...items);
    const oi = this.original.indexOf(this.item);
    this.original.splice(oi + 1, 0, ...items);
    this.emit('queue');
    this.prefetchNext();
  }

  addToQueue(items) {
    items = [].concat(items);
    if (this.index < 0) return this.playItems(items, 0);
    this.queue.push(...items);
    this.original.push(...items);
    this.emit('queue');
  }

  removeAt(i) {
    if (i === this.index) return;
    const [it] = this.queue.splice(i, 1);
    const oi = this.original.indexOf(it);
    if (oi >= 0) this.original.splice(oi, 1);
    if (i < this.index) this.index--;
    this.emit('queue');
  }

  move(from, to) {
    if (to < 0 || to >= this.queue.length || (from > this.index && to <= this.index)) return;
    const cur = this.item;
    const [it] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, it);
    this.index = this.queue.indexOf(cur);
    this.emit('queue');
  }

  setShuffle(on) {
    lib.setSetting('shuffle', on);
    const cur = this.item;
    if (cur && !this.feeder) {
      if (on) {
        const rest = this.queue.filter((x, i) => i !== this.index);
        this.queue = [cur, ...this.smartShuffle(rest)];
        this.index = 0;
      } else {
        this.queue = this.original.slice();
        this.index = Math.max(0, this.queue.indexOf(cur));
      }
    }
    this.emit('queue');
    this.emit('mode');
  }

  cycleRepeat() {
    const next = { off: 'all', all: 'one', one: 'off' }[this.repeat] || 'off';
    lib.setSetting('repeat', next);
    if (NATIVE) { native.Audio.setRepeat({ mode: next }).catch(() => {}); this.pushNeighbors(); }
    this.emit('mode');
    return next;
  }

  // ------------------------------------------------------------ loading

  load(i, autoplay = true, startAt = 0) {
    if (i < 0 || i >= this.queue.length) return Promise.resolve();
    const token = ++this.token;
    this.index = i;
    const item = this.queue[i];
    this.emit('loading', item);
    const ready = this.cache.get(item);
    if (ready) {
      // synchronous: stays inside the lock-screen/car command or the 'ended' event
      this.attach(ready, autoplay, startAt);
      return Promise.resolve();
    }
    if (autoplay) this.bridge();
    return this.resolve(item).then((src) => {
      if (token !== this.token) return;
      this.attach(src, autoplay, startAt);
    }, (e) => {
      if (token !== this.token) return;
      this.endBridge();
      toast(e.message || 'تعذّر التشغيل', { error: true });
      if (autoplay && this.queue.length > 1 && i < this.queue.length - 1) setTimeout(() => token === this.token && this.load(i + 1, true), 1200);
    });
  }

  /** Keep the audio session alive (near-silent loop) while the next file loads. */
  bridge() {
    if (NATIVE) return; // the native engine keeps the session itself
    const a = this.audio;
    if (this.el !== a) {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
      this.el = a;
      this.emit('element');
    }
    this.bridging = true;
    this.wantPlaying = true;
    a.loop = true;
    a.src = silentWav();
    a.play().catch(() => {});
  }
  endBridge() {
    if (!this.bridging) return;
    this.bridging = false;
    this.audio.loop = false;
    this.audio.pause();
  }

  attach(src, autoplay, startAt) {
    this.bridging = false;
    if (this.stopWatch) { this.stopWatch(); this.stopWatch = null; }
    if (src.live && src.station) {
      src.now = null;
      if (lib.settings.radioNow) this.stopWatch = watchNowPlaying(src.station, (info) => {
        if (this.current !== src) return;
        if (src.now && src.now.song === info.song) return;
        src.now = info;
        this.updateMediaSession();
        this.emit('meta', info);
      });
    }
    const useVideo = PICTURE ? this.webOnly.has(src.src) && !document.hidden
      : src.isVideo && lib.settings.videoMode && !(document.hidden && lib.settings.bgAudio);
    const el = useVideo ? this.video : this.audio;
    if (el !== this.el) {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
      this.el = el;
      if (PICTURE) { this.picture = false; this.video.muted = !useVideo; if (!useVideo) pageControls(null); }
      this.emit('element');
    }
    el.loop = false;
    this.current = src;
    this.listened = 0; this.lastT = null; this.counted = false;
    if (el.isNative) { el.meta = this.nativeMeta(src); el.startAt = startAt || 0; }
    el.src = src.src;
    this.tagItem(el);
    this.loadSkips(src);
    el.playbackRate = src.live ? 1 : lib.settings.speed || 1;
    if (startAt) {
      el.addEventListener('loadedmetadata', () => { try { el.currentTime = startAt; } catch { /* ignore */ } }, { once: true });
    }
    if (autoplay) {
      this.wantPlaying = true;
      el.play().catch((e) => {
        if (e.name === 'NotAllowedError') { this.wantPlaying = false; this.emit('state'); }
      });
    } else {
      el.load();
    }
    this.updateMediaSession();
    this.updatePicture();
    this.emit('track', src);
    this.emit('queue');
    this.prune();
    this.prefetchNext();
    this.saveQueue();
    this.topUp();
  }

  /** The engine names songs by key: after "previous" in the car this is how we find the song again. */
  tagItem(el) { if (el.isNative && this.item) this.item._nk = el.key; }

  play() {
    if (!this.current) {
      if (this.queue.length) return this.load(Math.max(0, this.index), true);
      return;
    }
    this.wantPlaying = true;
    const el = this.el;
    // after an interruption iOS can refuse to resume the old buffer: reload
    // the same source at the same position (live streams always reconnect).
    // The native engine handles both itself; it only needs a source.
    if (NATIVE ? !el.getAttribute('src') : (this.current.live || this.interrupted || el.error)) this.reattach();
    this.interrupted = false;
    return el.play().catch(() => {
      this.reattach();
      return el.play().catch(() => { this.wantPlaying = false; this.emit('state'); });
    });
  }
  reattach() {
    const el = this.el, c = this.current;
    if (!c) return;
    const t = c.live ? 0 : el.currentTime || 0;
    if (el.isNative) el.meta = this.nativeMeta(c);
    el.src = c.src;
    this.tagItem(el);
    if (t > 0.5) el.addEventListener('loadedmetadata', () => { try { el.currentTime = t; } catch { /* ignore */ } }, { once: true });
  }
  pause() {
    this.wantPlaying = false;
    this.userPaused = true;
    this.el.pause();
    this.userPaused = false;
    this.interrupted = false;
    this.saveQueue();
  }

  /** Tell iOS this is music playback (Safari 16.4+), and resume after short interruptions. */
  setupAudioSession() {
    const as = navigator.audioSession;
    if (!as || NATIVE) return;
    try { as.type = 'playback'; } catch { /* unsupported */ }
    let was = as.state;
    const onState = () => {
      const now = as.state;
      if (was === 'interrupted' && now !== 'interrupted' && this.interrupted && Date.now() - (this.interruptedAt || 0) < 3 * 60e3) {
        setTimeout(() => this.play(), 400);
      }
      was = now;
    };
    try { as.addEventListener('statechange', onState); } catch { as.onstatechange = onState; }
  }
  toggle() { return this.playing ? this.pause() : this.play(); }

  seek(t) {
    if (!this.current || this.current.live) return;
    try { this.el.currentTime = Math.max(0, Math.min(t, (this.el.duration || t) - 0.2)); } catch { /* ignore */ }
    this.lastT = null;
    this.posState();
  }

  async next(auto = false) {
    if (!auto) this.noteSkip();
    if (this.index < this.queue.length - 1) return this.load(this.index + 1, true);
    if (this.feeder) {
      const more = await this.feeder().catch(() => []);
      if (more && more.length) {
        this.queue.push(...more); this.original.push(...more);
        return this.load(this.index + 1, true);
      }
    }
    if (this.repeat === 'all' && this.queue.length) return this.load(0, true);
    if (auto) { this.wantPlaying = false; this.emit('state'); this.emit('ended'); }
  }

  prev() {
    if (this.el.currentTime > 4 || this.index <= 0 || (this.current && this.current.live)) return this.seek(0);
    return this.load(this.index - 1, true);
  }

  async onEnded() {
    if (this.repeat === 'one' && this.current && !this.current.live) {
      this.el.currentTime = 0;
      this.el.play().catch(() => {});
      return;
    }
    if (this.sleepEnd) {
      this.sleepEnd = false;
      this.wantPlaying = false;
      this.emit('sleep');
      this.emit('state');
      return;
    }
    // top up endless queues early so the next track is ready
    if (this.feeder && this.index >= this.queue.length - 2) {
      const more = await this.feeder().catch(() => []);
      if (more && more.length) { this.queue.push(...more); this.original.push(...more); this.emit('queue'); }
    }
    this.next(true);
  }

  onTime() {
    const t = this.el.currentTime;
    if (this.skips && !(native.isIOS && this.el.isNative)) {
      const seg = this.skips.find((x) => t >= x.start && t < x.end - 0.6);
      if (seg) {
        const d = this.el.duration;
        if (isFinite(d) && seg.end >= d - 1) { this.next(true); return; }
        this.seek(seg.end);
        if (!document.hidden) toast('تخطّينا جزء مش غناء ⏭');
        return;
      }
    }
    if (this.lastT != null) {
      const d = t - this.lastT;
      if (d > 0 && d < 2) this.listened += d;
    }
    this.lastT = t;
    const c = this.current;
    if (c && c.trackId && !this.counted) {
      const need = Math.min(30, (c.duration || 60) * 0.5);
      if (this.listened >= need) { this.counted = true; lib.recordPlay(c.trackId, this.listened); }
    }
    if (this.sleepAt && Date.now() >= this.sleepAt) this.fireSleep();
    if (this.feeder && this.index >= this.queue.length - 2 && !this.feeding) {
      this.feeding = true;
      this.feeder().then((more) => {
        if (more && more.length) { this.queue.push(...more); this.original.push(...more); this.emit('queue'); }
      }).catch(() => {}).finally(() => { this.feeding = false; });
    }
    this.emit('time');
  }

  noteSkip() {
    const c = this.current;
    if (c && c.trackId && !this.counted && this.listened > 0 && this.listened < 15) lib.recordSkip(c.trackId);
  }

  // ------------------------------------------------------------ modes

  setVideoMode(on) {
    lib.setSetting('videoMode', on);
    const c = this.current;
    if (PICTURE) this.updatePicture(); else if (c && c.isVideo) this.switchElement(on);
    this.emit('mode');
  }

  /** The clip's picture is on the screen (from its own element, or beside the engine). */
  get showsVideo() { return this.picture || this.el === this.video; }

  /** iPhone app: show the picture of a clip while the big player is open, and drop it otherwise. */
  updatePicture() {
    if (!PICTURE || this.el === this.video) return;
    const c = this.current, v = this.video;
    const on = !!(c && c.isVideo && lib.settings.videoMode && this.npOpen && !document.hidden);
    if (on && v.getAttribute('src') !== c.src) {
      v.muted = true;
      v.src = c.src;
      v.addEventListener('loadedmetadata', () => this.followSound(), { once: true });
    } else if (!on && this.picture) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    if (on !== this.picture) { this.picture = on; this.emit('element'); }
    this.followSound();
  }

  /** Keeps the silent picture in step with the engine's sound. */
  followSound() {
    if (!this.picture) return;
    const v = this.video, a = this.audio;
    if (a.paused && !v.paused) v.pause();
    if (!a.paused && v.paused) v.play().catch(() => {});
    if (v.readyState < 1 || v.seeking || a.readyState < 1) return;
    const off = v.currentTime - a.currentTime;
    if (Math.abs(off) > 0.4) { try { v.currentTime = a.currentTime; } catch { /* ignore */ } }
    // small drifts are caught up by running a little faster or slower
    const rate = (a.playbackRate || 1) * (Math.abs(off) > 0.4 || Math.abs(off) < 0.08 ? 1 : off > 0 ? 0.93 : 1.07);
    if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate;
  }

  switchElement(useVideo) {
    const from = this.el, to = useVideo ? this.video : this.audio;
    if (from === to || !this.current) return;
    const t = from.currentTime, playing = !from.paused || this.wantPlaying;
    from.pause();
    if (PICTURE) { this.picture = false; to.muted = false; if (to.isNative) pageControls(null); }
    if (to.isNative) { to.meta = this.nativeMeta(this.current); to.startAt = t; }
    to.src = this.current.src;
    this.tagItem(to);
    to.playbackRate = from.playbackRate;
    to.addEventListener('loadedmetadata', () => {
      try { to.currentTime = t; } catch { /* ignore */ }
      if (playing) to.play().catch(() => {});
    }, { once: true });
    if (playing) to.play().catch(() => {});
    from.removeAttribute('src');
    from.load();
    this.el = to;
    this.lastT = null;
    this.loadSkips(this.current);
    this.updateMediaSession();
    this.emit('element');
  }

  async onVisibility() {
    if (document.hidden) {
      this.updatePicture();
      if (NATIVE) this.pushNeighbors(true);
      this.saveQueue();
      if (this.el === this.video && this.wantPlaying && lib.settings.bgAudio) {
        this.switchElement(false);
        this.autoSwitched = true;
      }
      return;
    }
    if (NATIVE) {
      const before = this.current;
      await this.nativeSync();
      if (document.hidden) return;
      if (PICTURE) this.updatePicture();
      else if (this.current !== before) this.autoSwitched = true; // a clip may have come on meanwhile
    }
    if (!this.autoSwitched) return;
    this.autoSwitched = false;
    if (PICTURE) return;
    if (this.npOpen && this.current && this.current.isVideo && lib.settings.videoMode) this.switchElement(true);
  }

  setSpeed(r) {
    lib.setSetting('speed', r);
    if (this.current && !this.current.live) this.el.playbackRate = r;
    this.emit('mode');
  }

  setSleep(v) {
    clearTimeout(this.sleepT);
    this.sleepAt = null; this.sleepEnd = false;
    if (v === 'end') this.sleepEnd = true;
    else if (v) {
      this.sleepAt = Date.now() + v * 60000;
      this.sleepT = setTimeout(() => this.fireSleep(), v * 60000 + 200);
    }
    // the page may be asleep when the time comes: the native engine keeps the timer
    if (NATIVE) native.Audio.setSleep({ at: this.sleepAt || undefined, endOfTrack: this.sleepEnd }).catch(() => {});
    this.emit('sleep');
  }
  fireSleep() {
    if (!this.sleepAt || Date.now() < this.sleepAt - 500) return;
    const playing = this.playing;
    // the native engine keeps the time itself and tells us (or let it pass: the music was paused)
    if (NATIVE && this.el.isNative && playing && Date.now() < this.sleepAt + 5000) return;
    const late = NATIVE && this.el.isNative && playing;
    this.sleepAt = null;
    if (NATIVE) native.Audio.setSleep({ endOfTrack: false }).catch(() => {});
    if (playing && !late) {
      this.pause();
      toast('انتهى مؤقت النوم — تصبح على خير 🌙');
    }
    this.emit('sleep');
  }

  // ------------------------------------------------------------ lock screen

  setupMediaSession() {
    if (!MS) return;
    const ms = navigator.mediaSession;
    const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch { /* unsupported */ } };
    set('play', () => this.play());
    set('pause', () => this.pause());
    set('previoustrack', () => this.prev());
    set('nexttrack', () => this.next());
    set('seekto', (d) => {
      if (d.fastSeek && 'fastSeek' in this.el) { try { this.el.fastSeek(d.seekTime); this.posState(); return; } catch { /* fall back */ } }
      this.seek(d.seekTime);
    });
    this.applyCarButtons();
    set('stop', () => this.pause());
  }

  /**
   * Car/headphone buttons. 'tracks' (default): next/previous song. 'seek':
   * fast-forward/rewind 10 s — some car screens use these to move along the
   * song, but on iOS they then replace next/previous on the lock screen.
   */
  applyCarButtons() {
    if (NATIVE) {
      if (native.Audio.setOptions) native.Audio.setOptions({ carButtons: lib.settings.carButtons, carLyrics: !!lib.settings.carLyrics, voiceFirst: !!lib.settings.voiceFirst, carWidget: !!lib.settings.carWidget, widgetLyrics: !!lib.settings.widgetLyrics, quietVoice: !!lib.settings.quietVoice, crossfade: lib.settings.crossfade ? +lib.settings.crossfadeSec || 5 : 0 }).catch(() => {});
      return;
    }
    if (!MS) return;
    const seek = lib.settings.carButtons === 'seek';
    const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* unsupported */ } };
    set('seekforward', seek ? (d) => this.seek((this.el.currentTime || 0) + ((d && d.seekOffset) || 10)) : null);
    set('seekbackward', seek ? (d) => this.seek((this.el.currentTime || 0) - ((d && d.seekOffset) || 10)) : null);
  }

  updateMediaSession() {
    if (PICTURE && this.el === this.video && this.current) {
      const c = this.current;
      pageControls({ title: c.title || '', artist: c.artist || '', album: c.album || 'دندنة', artwork: c.art ? [{ src: c.art, sizes: '512x512', type: 'image/jpeg' }] : [] }, {
        play: () => this.play(), pause: () => this.pause(), previoustrack: () => this.prev(), nexttrack: () => this.next(), seekto: (d) => this.seek(d.seekTime),
      });
      return;
    }
    if (NATIVE) {
      // radio: show the song on air on the lock screen
      const c = this.current;
      if (c && c.live && this.el.isNative && this.el.key) {
        const cover = (c.now && c.now.cover) || (/^https?:/.test(c.art || '') ? c.art : null);
        native.Audio.setNowPlaying({ key: this.el.key, title: c.now ? c.now.song : null, artist: c.title || '', artwork: cover }).catch(() => {});
      }
      return;
    }
    if (!MS || !this.current) return;
    const c = this.current;
    const cover = (c.now && c.now.cover) || c.art;
    const art = cover ? [{ src: cover, sizes: '512x512', type: 'image/jpeg' }] :
      [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }];
    try {
      const now = c.live && c.now;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: now ? now.song : c.title || '', artist: now ? c.title : c.artist || '', album: c.album || 'دندنة', artwork: art,
      });
    } catch { /* ignore */ }
  }

  posState() {
    if (!MS || !navigator.mediaSession.setPositionState || this.bridging) return;
    const el = this.el;
    try {
      if (this.current && !this.current.live && isFinite(el.duration) && el.duration > 0) {
        navigator.mediaSession.setPositionState({
          duration: el.duration, playbackRate: el.playbackRate || 1, position: Math.min(el.currentTime, el.duration),
        });
      }
      navigator.mediaSession.playbackState = el.paused ? 'paused' : 'playing';
    } catch { /* ignore */ }
  }

  // ------------------------------------------------------------ iPhone app (native engine)

  setupNative() {
    const a = this.audio;
    a.neighbors = () => this.nativeNeighbors();
    a.addEventListener('nativeadvance', (e) => this.onNativeAdvance(e.detail));
    a.addEventListener('nativelooped', (e) => {
      const c = this.current, d = e.detail;
      if (c && c.trackId && !this.counted && d.listened >= Math.min(30, (c.duration || 60) * 0.5)) lib.recordPlay(c.trackId, d.listened);
      this.counted = false; this.listened = 0; this.lastT = null;
    });
    a.addEventListener('nativeremote', (e) => { if (e.detail.command === 'next') this.next(); });
    a.addEventListener('nativesleep', () => {
      clearTimeout(this.sleepT);
      this.sleepAt = null; this.sleepEnd = false; this.wantPlaying = false;
      this.emit('sleep'); this.emit('state');
      toast('انتهى مؤقت النوم — تصبح على خير 🌙');
    });
    a.addEventListener('nativeskipped', () => { if (!document.hidden) toast('تخطّينا جزء مش غناء ⏭'); });
    native.Audio.setRepeat({ mode: this.repeat }).catch(() => {});
  }

  /** A library song as the native engine sees it (no async work: it may run many times). */
  trackSrc(item) {
    const t = lib.tracks.get(item.id);
    if (!t) throw new Error('الأغنية حُذفت');
    const f = media.fileOf(item.id);
    if (!f) throw new Error('ملف الأغنية مفقود');
    return {
      src: native.fileSrc(f), isVideo: t.kind === 'video',
      title: t.title, artist: t.artist, album: t.album, duration: t.duration,
      art: null, artId: t.art, trackId: t.id, lyrics: t.lyrics,
    };
  }

  /** Song info for the lock screen / car. */
  nativeMeta(src) {
    let artwork = null;
    const artId = src.artId || (src.trackId && (lib.tracks.get(src.trackId) || {}).art);
    if (artId) {
      artwork = native.artPath(artId);
      if (!artwork) {
        native.ensureArt(artId, artBlob).then((ok) => {
          if (ok && this.current === src && this.el.isNative && this.el.key) {
            native.Audio.setNowPlaying({ key: this.el.key, title: src.title || '', artist: src.artist || '', artwork: native.artPath(artId) }).catch(() => {});
          }
        });
      }
    } else if (/^https?:/.test(src.art || '')) artwork = src.art;
    else if (src.station && /^https?:/.test(src.station.favicon || '')) artwork = src.station.favicon;
    return {
      title: src.title || '', artist: src.artist || '', album: src.album || 'دندنة', artwork, duration: src.duration || 0, live: !!src.live,
      ...(src.trackId ? { tid: src.trackId, lyrics: lyricFiles.pathOf(src.trackId) } : {}),
      ...this.nativeSkips(this.ytIdOf(src)),
    };
  }
  nativeSkips(ytId) {
    const seg = native.isIOS && ytId && lib.settings.sponsorSkip ? sponsor.known(ytId) : null;
    return seg && seg.length ? { skips: sponsor.text(seg) } : {};
  }

  /** One queue entry for the engine's own list, or null when it needs the page (YouTube not fetched yet, radio). */
  nativeItem(it) {
    if (!it) return null;
    const key = it._nk || (it._nk = native.newKey());
    if (it.type === 'track') {
      const t = lib.tracks.get(it.id);
      const f = t && media.fileOf(it.id);
      if (!f) return null;
      return {
        key, url: native.absPath(f), title: t.title || '', artist: t.artist || '', album: t.album || 'دندنة',
        artwork: native.artPath(t.art, artBlob), duration: t.duration || 0,
        tid: t.id, lyrics: lyricFiles.pathOf(t.id), ...this.nativeSkips(t.ytId),
      };
    }
    const r = this.cache.get(it);
    if (!r || r.live) return null;
    const url = r.streamFile ? native.absPath(r.streamFile, 'caches') : (/^https?:/.test(r.src) ? r.src : null);
    if (!url) return null;
    return {
      key, url, title: r.title || '', artist: r.artist || '', album: r.album || 'دندنة',
      artwork: /^https?:/.test(r.art || '') ? r.art : null, duration: r.duration || 0, ...this.nativeSkips(r.ytId),
    };
  }

  /** The songs after and before the current one, so the engine can move on while the page sleeps. */
  nativeNeighbors() {
    const upcoming = [], history = [];
    const n = this.queue.length;
    if (this.index < 0 || !n) return { upcoming, history };
    for (let k = 1; k <= 40; k++) {
      let j = this.index + k;
      if (j >= n) {
        if (this.repeat !== 'all') break;
        j %= n;
        if (j === this.index) break;
      }
      const x = this.nativeItem(this.queue[j]);
      if (x) { upcoming.push(x); continue; }
      // Not fetched yet (YouTube). While the page is awake it plays such a song
      // itself when its turn comes; asleep, the engine goes past it so the
      // music doesn't stop with the phone locked.
      if (k === 1 && !document.hidden) break;
    }
    for (let k = 1; k <= 10 && this.index - k >= 0; k++) {
      const x = this.nativeItem(this.queue[this.index - k]);
      if (x) history.unshift(x);
    }
    return { upcoming, history, loop: this.repeat === 'all' && n === 1 };
  }

  pushNeighbors(now = false) {
    if (!NATIVE) return;
    clearTimeout(this._nbT);
    const push = () => {
      const a = this.audio;
      if (this.el !== a || !a.key || a.getAttribute('src') == null) return;
      const nb = this.nativeNeighbors();
      native.Audio.setNeighbors({ key: a.key, upcoming: nb.upcoming, history: nb.history, loop: nb.loop }).catch(() => {});
    };
    if (now) push(); else this._nbT = setTimeout(push, 250);
  }

  /** Endless queues: with the phone locked nobody can ask for more songs, so keep a long list ready. */
  async topUp() {
    if (!NATIVE || !this.feeder || this.feeding) return;
    const feeder = this.feeder;
    this.feeding = true;
    try {
      while (this.feeder === feeder && this.queue.length - this.index < 60) {
        const more = await feeder();
        if (!more || !more.length || this.feeder !== feeder) break;
        this.queue.push(...more); this.original.push(...more);
      }
    } catch { /* what we have is enough for now */ } finally { this.feeding = false; }
    this.emit('queue');
  }

  /** A song's lyrics or translation were saved: the engine shows them from now on. */
  lyricsChanged(id) {
    if (!NATIVE || !native.Audio.setLyrics) return;
    if (this.current && this.current.trackId === id && this.el.isNative && this.el.key) {
      native.Audio.setLyrics({ key: this.el.key, lyrics: lyricFiles.pathOf(id) || undefined }).catch(() => {});
    } else if (this.queue.some((it) => it.type === 'track' && it.id === id)) this.pushNeighbors();
  }

  /** The playing song's name or cover was edited: show it here and on the lock screen. */
  refreshInfo() {
    const c = this.current, t = c && c.trackId && lib.tracks.get(c.trackId);
    if (!t) return;
    const art = (t.art || null) !== (c.artId || null);
    if (!art && c.title === t.title && (c.artist || '') === (t.artist || '') && (c.album || '') === (t.album || '')) return;
    Object.assign(c, { title: t.title, artist: t.artist, album: t.album, artId: t.art });
    if (NATIVE && this.el.isNative && this.el.key) {
      native.Audio.setNowPlaying({ key: this.el.key, title: t.title || '', artist: t.artist || '', artwork: native.artPath(t.art, artBlob) || null }).catch(() => {});
      this.pushNeighbors();
    } else this.updateMediaSession();
    this.emit('track', c);
    if (art) artURL(t.art, 'full').then((u) => { c.art = u; if (this.current === c) this.emit('track', c); });
  }

  /** Songs were deleted from the library: take them out of the queue, and move on if one is playing. */
  dropDeleted(ids) {
    const gone = new Set(ids);
    const is = (it) => it.type === 'track' && gone.has(it.id);
    if (!this.queue.some(is)) return;
    const curGone = !!this.item && is(this.item);
    const playing = this.wantPlaying && this.playing;
    const before = this.queue.slice(0, this.index).filter((it) => !is(it)).length;
    const cur = this.item;
    this.queue = this.queue.filter((it) => !is(it));
    this.original = this.original.filter((it) => !is(it));
    if (!curGone) { this.index = this.queue.indexOf(cur); this.emit('queue'); this.saveQueue(); return; }
    if (this.queue.length) { this.load(Math.min(before, this.queue.length - 1), playing); return; }
    this.index = -1;
    this.current = null;
    this.wantPlaying = false;
    this.token++;
    this.el.pause();
    this.el.removeAttribute('src');
    this.el.load();
    db.kvSet('queue', null);
    this.emit('track', null);
    this.emit('queue');
    this.emit('state');
  }

  /** The engine moved to another song by itself (song ended, or next/previous in the car). */
  onNativeAdvance(d) {
    const prev = this.current;
    if (prev && prev.trackId && !this.counted) {
      const need = Math.min(30, (prev.duration || 60) * 0.5);
      if (d.listened >= need) lib.recordPlay(prev.trackId, d.listened);
      else if (d.dir === 'next' && d.listened > 0 && d.listened < 15) lib.recordSkip(prev.trackId);
    }
    const i = this.queue.findIndex((it) => it && it._nk === d.key);
    if (i < 0) return;
    const item = this.queue[i];
    let src = this.cache.get(item);
    if (!src && item.type === 'track') {
      try { src = this.trackSrc(item); } catch { return; }
      this.cache.set(item, src);
      artURL(src.artId, 'full').then((u) => { src.art = u; if (this.current === src) this.emit('track', src); });
    }
    if (!src) return;
    this.nativeNow(i, src);
  }

  /** The engine is on queue item i: show it. */
  nativeNow(i, src) {
    this.index = i;
    this.current = src;
    this.listened = 0; this.lastT = null; this.counted = false;
    this.wantPlaying = true;
    this.loadSkips(src);
    this.emit('track', src);
    this.emit('queue');
    this.emit('state');
    this.prune();
    this.prefetchNext();
    this.saveQueue();
    this.topUp();
    if (PICTURE) this.updatePicture();
    else if (!this.syncing && src.isVideo && lib.settings.videoMode && this.npOpen && !document.hidden) this.switchElement(true);
  }

  /** Back from the background: catch up with what the engine did meanwhile. */
  async nativeSync() {
    if (this.el !== this.audio) return;
    this.syncing = true;
    try {
      const s = await this.audio.sync();
      // paused or stopped from the lock screen or the car meanwhile
      if (s.key && s.key === this.audio.key && typeof s.wantPlaying === 'boolean') this.wantPlaying = s.wantPlaying;
    } catch { /* keep what we have */ } finally { this.syncing = false; }
    this.emit('time');
    this.emit('state');
  }

  // ------------------------------------------------------------ persistence

  saveQueue() {
    if (!this.queue.length) return;
    const cur = this.item;
    const own = !!cur && cur.type === 'track';
    // where we are among the library songs (after a YouTube song: the one after it)
    const at = this.queue.slice(0, Math.max(0, this.index)).filter((x) => x.type === 'track').length;
    const from = Math.max(0, at - 200); // very long queues: the part around this song
    const ids = this.queue.filter((x) => x.type === 'track').slice(from, from + 1200).map((x) => x.id);
    db.kvSet('queue', {
      ids, index: Math.max(0, Math.min(at - from, ids.length - 1)),
      pos: own ? this.el.currentTime || 0 : 0, context: this.context,
    });
  }

  /** The saved queue without songs that are gone: {ids, index, pos}. */
  savedQueue(q) {
    const out = { ids: [], index: 0, pos: 0 };
    ((q && q.ids) || []).forEach((id, i) => {
      if (i === (q.index || 0)) { out.index = out.ids.length; out.pos = lib.tracks.has(id) ? q.pos || 0 : 0; }
      if (lib.tracks.has(id)) out.ids.push(id);
    });
    out.index = Math.max(0, Math.min(out.index, out.ids.length - 1));
    return out;
  }

  /**
   * iOS restarted the page while the engine kept playing (it does that when
   * memory is short): carry on with that song instead of stopping it.
   */
  adoptNative(s, q) {
    if (!s || !s.key || !s.tid || !lib.tracks.has(s.tid) || !media.fileOf(s.tid)) return false;
    const saved = this.savedQueue(q);
    let ids = saved.ids;
    let i = ids[saved.index] === s.tid ? saved.index : ids.indexOf(s.tid);
    if (i < 0) { ids = [s.tid]; i = 0; }
    this.context = (q && q.context) || '';
    this.queue = ids.map((id) => ({ type: 'track', id }));
    this.original = this.queue.slice();
    const item = this.queue[i];
    item._nk = s.key;
    const src = this.trackSrc(item);
    this.cache.set(item, src);
    this.audio.adopt(s);
    this.nativeNow(i, src);
    this.wantPlaying = !!s.wantPlaying;
    this.pushNeighbors(); // the engine's list came from the page that is gone
    this.emit('time');
    this.emit('state');
    artURL(src.artId, 'full').then((u) => { src.art = u; if (this.current === src) this.emit('track', src); });
    return true;
  }

  async restore() {
    const q = await db.kvGet('queue', null);
    if (NATIVE) {
      await this.audio.boot;
      const s = await native.Audio.getState({ since: 1e9 }).catch(() => null);
      if (s && this.adoptNative(s, q)) { this.audio.seq = s.seq || 0; return; }
    }
    const { ids, index, pos } = this.savedQueue(q);
    if (!ids.length) return;
    this.context = q.context || '';
    this.queue = ids.map((id) => ({ type: 'track', id }));
    this.original = this.queue.slice();
    await this.load(index, false, pos);
  }
}

export const player = new Player();
