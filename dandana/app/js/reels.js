// Reels: a vertical, swipeable feed with two sources. "مكتبتي" plays hooks from
// your own songs and videos; "يوتيوب" shows short clips for the artists you listen to —
// streamed by the home server when there is one, otherwise fetched as small
// files through cobalt so they play in the same <video> element as everything
// else (one tap enables sound for the session). YouTube's embedded player,
// muted, is the last resort when a clip can't be fetched.
import * as lib from './library.js';
import { heart } from './motion.js';
import * as db from './db.js';
import * as api from './api.js';
import * as tube from './tube.js';
import * as media from './media.js';
import * as native from './native.js';
import * as taste from './taste.js';
import { player, unlockMedia, pageControls } from './player.js';
import { artURL } from './art.js';
import { addToPlaylistSheet, ytSheet, ytToItem, openImport, go } from './ui.js';
import { h, ic, toast, shuffle, placeholderArt, btn, spinner as waiting } from './util.js';

let unlockedOnce = false;
// YouTube clips fetched as files so they play in our own (already unlocked)
// <video>: one tap enables sound for the whole session, no tap per clip.
const clips = new Map(); // id -> Promise<objectURL|null>
function clip(it) {
  if (!clips.has(it.id)) {
    const p = tube.grab(`https://www.youtube.com/shorts/${it.id}`, { kind: 'video', quality: '480', quick: true, dest: { dir: 'reels', root: 'caches' } })
      .then((r) => (r.file ? native.fileSrc(r.file, 'caches') : URL.createObjectURL(r.blob)))
      .catch(() => null);
    clips.set(it.id, p);
    if (clips.size > 12) {
      const [oldId, old] = clips.entries().next().value;
      clips.delete(oldId);
      old.then((u) => {
        if (!u) return;
        if (u.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(u), 60000);
        else { const f = native.pathFromSrc(u); if (f) setTimeout(() => native.Files.remove({ path: 'reels/' + f.split('/').pop(), root: 'caches' }).catch(() => {}), 60000); }
      });
    }
  }
  return clips.get(it.id);
}
let sharedVideo = null; // reused so iOS remembers the tap that unlocked sound

export function reelsView(root) {
  document.body.classList.add('reels-mode');
  if (player.playing) player.pause();

  const feed = h('div.reels');
  root.append(feed);
  if (!sharedVideo) {
    sharedVideo = document.createElement('video');
    sharedVideo.playsInline = true;
    sharedVideo.setAttribute('playsinline', '');
    sharedVideo.setAttribute('webkit-playsinline', '');
    sharedVideo.preload = 'auto';
  }
  const video = sharedVideo;
  const life = new AbortController();
  const sig = { signal: life.signal };
  let muted = false;
  let want = true; // the clip on screen should be playing (false: the person paused it)
  video.muted = false;

  // two buttons, always there; each shows only its own clips
  const sources = [['yt', 'يوتيوب'], ['local', 'مكتبتي']];
  const ytOn = api.canSearch();
  let source = lib.settings.reelsSource;
  if (!sources.some(([k]) => k === source)) source = ytOn ? 'yt' : 'local'; // never chosen, or the old "all"
  const viaServer = api.hasServer(); // otherwise: clip files via cobalt, embed as last resort
  const topBar = h('div.reels-top');
  const drawTop = () => {
    topBar.innerHTML = '';
    for (const [k, label] of sources) {
      topBar.append(h('button' + (k === source ? '.on' : ''), { 'aria-pressed': String(k === source), onclick: () => { if (k === source) return; source = k; lib.setSetting('reelsSource', k); reset(); drawTop(); } }, label));
    }
  };
  root.append(topBar);
  drawTop();

  let items = [], slides = [], active = -1, loading = false, objURL = null, win = null, token = 0;
  let localQ = [], localPos = 0, ytQ = [], ytSeen = new Set(), ytQueries = [], exhaustedYT = false, ytProblem = '';

  // ------------------------------------------------------------ feeds
  function buildLocal() {
    const all = lib.list();
    const vids = shuffle(all.filter((t) => t.kind === 'video'));
    const auds = taste.tasteOrder(all.filter((t) => t.kind !== 'video'));
    const out = [];
    let v = 0, a = 0;
    while (v < vids.length || a < auds.length) {
      if (v < vids.length) out.push(vids[v++]);
      for (let k = 0; k < 2 && a < auds.length; k++) out.push(auds[a++]);
    }
    localQ = out; localPos = 0;
  }
  function nextLocal(n) {
    if (!localQ.length) buildLocal();
    if (!localQ.length) return [];
    const out = [];
    for (let i = 0; i < n; i++) {
      if (localPos >= localQ.length) buildLocal();
      out.push({ kind: 'local', track: localQ[localPos++] });
    }
    return out;
  }
  function buildQueries() {
    const arts = taste.profile().slice(0, 12).map((a) => a.name);
    const qs = [];
    for (const a of shuffle(arts).slice(0, 6)) qs.push(`${a} ${Math.random() < 0.5 ? 'حالات واتس' : 'shorts'}`);
    qs.push(...shuffle(['اغاني ليبية حالات واتس', 'طرب حالات واتس', 'اغاني عربية shorts', 'مقاطع اغاني قصيرة', 'طرب اصيل shorts']).slice(0, 3));
    ytQueries = shuffle(qs);
  }
  async function fetchYT() {
    if (!ytOn || exhaustedYT) return;
    if (ytQueries.length < 2) buildQueries();
    const qs = ytQueries.splice(0, 2);
    const results = await Promise.allSettled(qs.map((q) => api.search(q, 15, 'short')));
    let ok = false;
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      ok = true;
      for (const it of shuffle(r.value)) {
        if (ytSeen.has(it.id) || (it.duration && it.duration > 180)) continue;
        ytSeen.add(it.id);
        ytQ.push({ kind: 'yt', ...it });
      }
    }
    if (!ok && !ytQ.length) {
      const err = results.find((r) => r.status === 'rejected');
      ytProblem = err ? err.reason.message : 'تعذّر جلب مقاطع يوتيوب';
      if (items.length) toast(ytProblem, { error: true });
      exhaustedYT = true;
    }
  }
  const spinner = waiting();
  Object.assign(spinner.style, { position: 'fixed', top: '45%', left: 'calc(50% - 20px)', margin: '0', zIndex: '3' });
  let feedGen = 0;
  async function more() {
    if (loading) return;
    loading = true;
    const g = feedGen;
    if (!items.length) root.append(spinner);
    if (source === 'local') nextLocal(8).forEach(addSlide);
    else {
      for (let k = 0; k < 3 && ytQ.length < 8 && !exhaustedYT && ytOn; k++) {
        await fetchYT();
        if (g !== feedGen) return; // the other button was tapped while loading
      }
      ytQ.splice(0, 8).forEach(addSlide);
    }
    spinner.remove();
    loading = false;
    if (!items.length) showEmpty();
  }

  // ------------------------------------------------------------ slides
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting && e.intersectionRatio > 0.6) activate(slides.indexOf(e.target));
  }, { root: feed, threshold: [0.6] });

  function addSlide(it) {
    const i = items.length;
    items.push(it);
    const el = h('div.reel');
    const bg = h('div.bg');
    const media = h('div', { style: { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center' } });
    const t = it.kind === 'local' ? it.track : null;
    const title = t ? t.title : it.title;
    const artist = t ? (t.artist || '') : it.channel;
    if (t) {
      bg.style.background = placeholderArt(t.album || t.title);
      if (t.kind !== 'video') {
        const art = h('div.cover.art', h('span.cover-letter', (title || '♪').charAt(0)));
        art.style.background = placeholderArt(t.album || t.title);
        media.append(h('div.rings', h('i'), h('i'), h('i')), art);
        if (t.art) artURL(t.art, 'full').then((u) => {
          if (!u) return;
          bg.style.backgroundImage = `url("${u}")`;
          const img = h('img', { src: u, alt: '' });
          img.onload = () => art.classList.add('has-img');
          art.append(img);
        });
      } else if (t.art) {
        artURL(t.art, 'full').then((u) => { if (u) { bg.style.backgroundImage = `url("${u}")`; media.prepend(h('img', { src: u, alt: '', style: { width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: '0' } })); } });
      }
    } else {
      bg.style.backgroundImage = `url("${it.thumbnail}")`;
      media.append(h('img', { src: it.thumbnail, alt: '', style: { width: '100%', height: '100%', objectFit: 'contain', position: 'absolute', inset: '0' } }));
    }
    const likeOn = () => (t ? !!lib.tracks.get(t.id)?.liked : !!lib.findByYt(it.id));
    const likeBtn = h('button' + (likeOn() ? '.on' : ''), { onclick: (e) => { e.stopPropagation(); like(i, likeBtn); } },
      h('span.c', ic(likeOn() ? 'heartf' : 'heart')), t ? 'مفضلة' : 'حفظ');
    const side = h('div.side',
      likeBtn,
      t ? h('button', { onclick: (e) => { e.stopPropagation(); addToPlaylistSheet([t.id]); } }, h('span.c', ic('listplus')), 'قائمة')
        : h('button', { onclick: (e) => { e.stopPropagation(); want = false; video.pause(); ytCmd('pauseVideo'); ytSheet(it); } }, h('span.c', ic('download')), 'تحميل'),
      h('button', { onclick: (e) => { e.stopPropagation(); playFull(it); } }, h('span.c', ic('play')), 'كاملة'),
      h('button.mute', { onclick: (e) => { e.stopPropagation(); muted = !muted; video.muted = muted; ytCmd(muted ? 'mute' : 'unMute'); if (!muted) ytCmd('playVideo'); drawMute(); } }, h('span.c', ic(muted ? 'mute' : 'volume')), muted ? 'صامت' : 'صوت'));
    const info = h('div.info',
      h('div.src', ic(t ? (t.kind === 'video' ? 'video' : 'note') : 'compass'), t ? 'من مكتبتك' : 'يوتيوب'),
      h('div.t', title || ''), h('div.a', artist || ''));
    const prog = h('div.rprog', h('i'));
    el.append(bg, media, h('div.shade'), info, side, prog, h('div.pausemark', ic('play')));
    el._media = media; el._prog = prog.firstChild; el._like = likeBtn;
    // tap = pause/play, double tap = like
    let lastTap = 0, tapT;
    el.addEventListener('click', (e) => {
      if (e.target.closest('.side')) return;
      const now = Date.now();
      if (now - lastTap < 280) {
        clearTimeout(tapT);
        lastTap = 0;
        if (!likeOn()) like(i, likeBtn);
        const b = h('div.burst', ic('heartf'));
        b.style.left = (e.clientX - 48) + 'px'; b.style.top = (e.clientY - 48) + 'px'; b.style.position = 'fixed';
        el.append(b);
        setTimeout(() => b.remove(), 900);
        return;
      }
      lastTap = now;
      tapT = setTimeout(() => {
        if (i !== active) return;
        want = video.paused;
        if (want) { video.play().catch(() => {}); ytCmd('playVideo'); } else { video.pause(); ytCmd('pauseVideo'); }
      }, 280);
    });
    slides.push(el);
    feed.append(el);
    io.observe(el);
  }

  function drawMute() {
    for (const s of slides) {
      const b = s.querySelector('.mute');
      if (!b) continue;
      b.innerHTML = '';
      b.append(h('span.c', ic(muted ? 'mute' : 'volume')), muted ? 'صامت' : 'صوت');
    }
  }

  async function like(i, b) {
    const it = items[i];
    if (it.kind === 'local') {
      const on = await lib.toggleLike(it.track.id);
      b.classList.toggle('on', on);
      b.querySelector('.c').innerHTML = '';
      b.querySelector('.c').append(ic(on ? 'heartf' : 'heart'));
      heart(b.querySelector('.c'), on);
      toast(on ? 'أُضيفت للمفضلة ❤️' : 'أُزيلت من المفضلة');
    } else {
      if (lib.findByYt(it.id)) return toast('موجودة في مكتبتك');
      api.startDownload({ ...it, kind: 'audio' });
      b.classList.add('on');
      b.querySelector('.c').innerHTML = '';
      b.querySelector('.c').append(ic('heartf'));
      toast('يتحمّل لمكتبتك كصوت 🎵');
    }
  }

  function playFull(it) {
    want = false;
    video.pause();
    ytCmd('pauseVideo');
    if (it.kind === 'local') player.playTracks([it.track.id], 0, { context: 'من الريلز' });
    else player.playItems([{ ...ytToItem(it), video: false }], 0, { context: 'من الريلز' });
    toast('يشتغل في المشغّل', { action: { label: 'افتح', fn: () => go('#/home') } });
  }

  let frame = null;
  function ytCmd(func) {
    if (frame && frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
  }
  function dropFrame() {
    if (frame) { frame.remove(); frame = null; }
  }

  async function activate(i) {
    if (i < 0 || i === active || !items[i]) return;
    active = i;
    want = true;
    const my = ++token;
    for (const s of slides) s.classList.remove('playing', 'paused');
    const slide = slides[i];
    const it = items[i];
    video.pause();
    dropFrame();
    if (it.kind === 'yt' && !viaServer) {
      // prefetch the next YouTube clips so swiping is instant
      for (const n of items.slice(i + 1, i + 4)) if (n.kind === 'yt') clip(n);
      slide.classList.add('loading');
      const u = await clip(it);
      slide.classList.remove('loading');
      if (my !== token) return;
      if (u) {
        video.classList.remove('contain');
        if (objURL) { URL.revokeObjectURL(objURL); objURL = null; }
        win = null;
        start(u, true, 0);
        if (i >= items.length - 3) more();
        return;
      }
      // the free servers could not fetch this clip
      video.removeAttribute('src');
      if (native.isIOS) {
        // YouTube's embedded player refuses pages inside an iPhone app ("Error 153")
        frame = h('div.reel-frame.reel-miss', h('p', 'هذا المقطع ما قدرناش نجيبوه توّا.'),
          btn('link', 'افتحه في يوتيوب', () => window.open(`https://www.youtube.com/shorts/${it.id}`, '_blank'), 'primary'));
        slide._media.append(frame);
        if (i >= items.length - 3) more();
        return;
      }
      // YouTube's player, muted so it starts on its own
      const q = new URLSearchParams({
        autoplay: '1', mute: '1', playsinline: '1', controls: '1', loop: '1',
        playlist: it.id, rel: '0', enablejsapi: '1', modestbranding: '1', origin: location.origin,
      });
      frame = h('iframe.reel-frame', {
        src: `https://www.youtube-nocookie.com/embed/${it.id}?${q}`,
        allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true, title: it.title || 'YouTube',
      });
      slide._media.append(frame);
      slide.classList.add('playing');
      if (i >= items.length - 3) more();
      return;
    }
    video.classList.remove('contain');
    if (objURL) { URL.revokeObjectURL(objURL); objURL = null; }
    let src, isVideo = true, at = 0, dur = it.duration || null;
    try {
      if (it.kind === 'local') {
        const m = await media.url(it.track.id);
        if (!m) throw new Error('missing');
        if (my !== token) { m.revoke(); return; }
        src = m.src;
        if (src.startsWith('blob:')) objURL = src;
        isVideo = it.track.kind === 'video';
        dur = it.track.duration || null;
        if (dur) at = isVideo ? (dur > 75 ? dur * 0.2 : 0) : Math.min(dur * 0.32, Math.max(0, dur - 40));
        win = { start: at, len: isVideo ? 45 : 35 };
      } else {
        src = api.streamURL(it.id, 'video');
        win = null;
      }
    } catch {
      return;
    }
    if (my !== token) return;
    if (it.kind === 'local' && isVideo && it.track.width > it.track.height) video.classList.add('contain');
    start(src, isVideo, at);
    if (i >= items.length - 3) more();

    function start(u, vis, from) {
      video.style.display = vis ? '' : 'none';
      slide._media.append(video);
      video.muted = muted;
      video.src = u;
      if (from) video.addEventListener('loadedmetadata', () => { try { video.currentTime = from; } catch { /* ignore */ } }, { once: true, signal: life.signal });
      slide.classList.add('playing');
      showOnCar(it);
      video.play().catch((e) => { if (e.name === 'NotAllowedError') showGate(); });
    }
  }

  /** The clip's name and next/previous on the car and lock screen (the sound here comes from the page). */
  async function showOnCar(it) {
    const go = (d) => slides[active + d] && slides[active + d].scrollIntoView({ behavior: 'smooth' });
    const show = (src) => pageControls({
      title: (it.track ? it.track.title : it.title) || 'مقطع', artist: (it.track ? it.track.artist : it.channel) || '', album: 'دندنة',
      artwork: src ? [{ src, sizes: '512x512', type: 'image/jpeg' }] : [],
    }, { play: () => video.play().catch(() => {}), pause: () => video.pause(), nexttrack: () => go(1), previoustrack: () => go(-1) });
    const my = token;
    show(it.track ? null : it.thumbnail || null);
    if (it.track && it.track.art) { const u = await artURL(it.track.art, 'full').catch(() => null); if (u && my === token) show(u); }
  }

  video.addEventListener('timeupdate', () => {
    const s = slides[active];
    if (!s) return;
    const d = video.duration;
    let f = 0;
    if (win) {
      const pos = video.currentTime - win.start;
      if (pos > win.len) { video.currentTime = win.start; return; }
      f = Math.max(0, pos / win.len);
    } else if (isFinite(d) && d > 0) f = video.currentTime / d;
    s._prog.style.width = (f * 100).toFixed(1) + '%';
  }, sig);
  video.addEventListener('ended', () => {
    // loop the clip once; if it's a short, move on after two plays
    const s = slides[active];
    if (!s) return;
    s._plays = (s._plays || 0) + 1;
    if (s._plays >= 2 && slides[active + 1]) slides[active + 1].scrollIntoView({ behavior: 'smooth' });
    else { video.currentTime = win ? win.start : 0; video.play().catch(() => {}); }
  }, sig);
  video.addEventListener('pause', () => slides[active] && slides[active].classList.add('paused'), sig);
  video.addEventListener('play', () => slides[active] && slides[active].classList.remove('paused'), sig);
  video.addEventListener('error', () => {
    if (!video.getAttribute('src')) return;
    const it = items[active];
    if (it && it.kind === 'yt') toast('تعذّر تشغيل المقطع، ننتقل للتالي', { error: true });
    if (slides[active + 1]) setTimeout(() => slides[active + 1].scrollIntoView({ behavior: 'smooth' }), 800);
  }, sig);
  const onMainPlay = () => { if (player.playing) { want = false; video.pause(); } };
  // iOS stops the clip when the app is left: go on with it on the way back
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !want || gate || player.playing) return;
    if (video.getAttribute('src') && video.paused) video.play().catch((e) => { if (e.name === 'NotAllowedError') showGate(); });
  }, sig);
  player.addEventListener('state', onMainPlay);

  let gate = null;
  function showGate() {
    if (gate) return;
    gate = h('div.reels-gate', h('button', {
      onclick: () => {
        unlockMedia(video, () => want); // a clip already playing under the button goes on
        unlockedOnce = true;
        gate.remove(); gate = null;
        const i = active; active = -1; activate(i < 0 ? 0 : i);
      },
    }, h('span.c', ic('play')), 'اضغط للتشغيل'));
    root.append(gate);
  }

  function showEmpty() {
    if (gate) { gate.remove(); gate = null; }
    feed.innerHTML = '';
    const [title, text, ...btns] = source === 'local'
      ? ['ما فيش مقاطع في مكتبتك', 'ضيف أغاني أو فيديوهات، وتطلع هنا.', btn('upload', 'ضيف أغاني', openImport, 'primary')]
      : !ytOn ? ['يوتيوب يحتاج مفتاح', 'حط مفتاح يوتيوب مرة وحدة، وتطلع مقاطعه هنا.', btn('key', 'المفاتيح', () => go('#/settings/keys'), 'primary')]
        : ['ما فيش مقاطع توّا', ytProblem || 'يوتيوب ما رجّع شي. جرّب مرة ثانية.', btn('refresh', 'جرّب مرة ثانية', () => reset(), 'primary')];
    feed.append(h('div.reel.msg', h('div', h('h3', title), h('p', text), h('div.row.gap', { style: { justifyContent: 'center' } }, ...btns))));
  }

  function reset() {
    token++;
    feedGen++;
    loading = false;
    dropFrame();
    video.pause();
    video.removeAttribute('src');
    for (const s of slides) io.unobserve(s);
    feed.innerHTML = '';
    items = []; slides = []; active = -1;
    ytQ = []; exhaustedYT = false; ytProblem = '';
    feed.scrollTop = 0;
    more().then(() => { if (!unlockedOnce && items.length) showGate(); });
  }

  reset();

  return () => {
    token++;
    dropFrame();
    life.abort();
    io.disconnect();
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (objURL) URL.revokeObjectURL(objURL);
    player.removeEventListener('state', onMainPlay);
    pageControls(null);
    player.setupMediaSession();
    player.updateMediaSession();
    topBar.remove();
    if (gate) gate.remove();
    spinner.remove();
    document.body.classList.remove('reels-mode');
  };
}
