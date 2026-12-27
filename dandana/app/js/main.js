import * as lib from './library.js';
import * as api from './api.js';
import { player, unlockMedia } from './player.js';
import { initPlayerUI, dismissNP } from './nowplaying.js';
import { icon } from './icons.js';
import * as themes from './themes.js';
import { VERSION } from './version.js';
import { $, $$, h, toast } from './util.js';
import * as views from './views.js';
import { reelsView } from './reels.js';
import * as native from './native.js';
import * as media from './media.js';
import { inboxItems } from './importer.js';
import { runImport } from './ui.js';
import { artBlob } from './art.js';
import * as db from './db.js';
import * as vault from './vault.js';
import * as backup from './backup.js';
import * as lyricFiles from './lyricfiles.js';
import * as prep from './lyricsprep.js';
import * as jobsui from './jobsui.js';
import * as covers from './covers.js';
import { settings } from './settings.js';
import * as motion from './motion.js';
import * as occasions from './occasions.js';

const routes = [
  [/^home$/, views.home],
  [/^library(?:\/(\w+))?$/, views.library],
  [/^artist\/(.+)$/, views.artist],
  [/^album\/(.+)$/, views.album],
  [/^playlist\/(.+)$/, views.playlist],
  [/^smart\/(\w+)$/, views.smart],
  [/^discover$/, views.discover],
  [/^downloads$/, views.downloads],
  [/^reels$/, reelsView],
  [/^radio$/, views.radio],
  [/^foryou$/, views.foryou],
  [/^settings(?:\/(\w+))?$/, settings],
  [/^stats$/, views.stats],
  [/^guide$/, views.guide],
];
const TAB_OF = { home: 'home', foryou: 'home', stats: 'home', settings: 'home', guide: 'home', library: 'library', artist: 'library', album: 'library', playlist: 'library', smart: 'library', discover: 'discover', downloads: 'discover', reels: 'reels', radio: 'radio' };

let cleanup = null;
const scrolls = new Map();
let currentHash = '';

function route() {
  const hash = (location.hash || '#/home').replace(/^#\/?/, '') || 'home';
  if (hash === currentHash) return;
  const view = $('#view');
  if (currentHash) scrolls.set(currentHash, view.scrollTop);
  currentHash = hash;
  dismissNP();
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  document.body.classList.remove('reels-mode', 'selecting');
  $$('.selbar').forEach((e) => e.remove());
  view.innerHTML = '';
  let matched = false;
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) {
      matched = true;
      const params = m.slice(1).map((x) => (x ? decodeURIComponent(x) : x));
      try { cleanup = fn(view, ...params) || null; } catch (e) { console.error(e); view.textContent = 'حدث خطأ: ' + e.message; }
      break;
    }
  }
  if (!matched) { location.replace('#/home'); return; }
  const tab = TAB_OF[hash.split('/')[0]] || 'home';
  const other = !$('#tabs a.on') || $('#tabs a.on').dataset.tab !== tab;
  $$('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  motion.tabRing();
  view.classList.toggle('fresh', other); // coming from another tab: the search bar opens
  requestAnimationFrame(() => { view.scrollTop = scrolls.get(hash) || 0; });
}

/** The tabs that can be switched off. */
function showTabs() {
  const on = { discover: 'tabDiscover', reels: 'tabReels', radio: 'tabRadio' };
  for (const a of $$('#tabs a')) a.classList.toggle('hidden', !!on[a.dataset.tab] && !lib.settings[on[a.dataset.tab]]);
}

function updateBadge() {
  const n = api.activeCount();
  const b = $('#dl-badge');
  b.textContent = n ? String(n) : '';
  b.classList.toggle('show', n > 0);
}

/** Read everything the app needs to start. Throws when the database can't be opened. */
async function openLibrary() {
  await lib.loadSettings();
  themes.apply();
  if (native.isNative) {
    await native.init();
    await media.load();
  }
  await lib.load();
  if (!native.isNative) return null;
  await lyricFiles.init((id) => player.lyricsChanged(id));
  let r = null;
  try { r = await vault.recover(); } catch (e) { console.error('recover', e); }
  lyricFiles.watch();
  if (r && r.settings) themes.apply();
  return r;
}

/** The songs are still on the phone: say so instead of showing an empty library. */
function cannotOpen(e) {
  const b = $('#boot');
  const again = h('button.btn.primary', { onclick: () => location.reload() }, 'حاول مرة ثانية');
  b.replaceChildren(h('div.boot-err',
    h('b', 'ما قدرنا نفتح مكتبتك توّا'),
    h('p', 'أغانيك مازالت على الجهاز وما راح منها شي. سكّر التطبيق وافتحه من جديد، أو اضغط الزر.'),
    again,
    h('small', (e && e.message) || '')));
}

async function boot() {
  for (const el of $$('[data-ic]')) el.innerHTML = icon(el.dataset.ic);
  if (native.isNative) document.documentElement.classList.add('native-app');
  // iOS sometimes refuses the database for a moment right after launch
  let restored = null;
  for (let i = 0; ; i++) {
    try { restored = await openLibrary(); break; } catch (e) {
      console.error(e);
      if (i >= 4) { cannotOpen(e); return; }
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  if (restored && restored.tracks) setTimeout(() => toast(`رجّعنا ${restored.tracks} أغنية من النسخة المحفوظة على الجهاز ✓`, { ms: 6000 }), 1200);
  lib.on('settings', (k) => {
    if (k === 'theme' || k === 'accent') themes.apply();
    if (/^tab[DR]/.test(k)) showTabs();
    if (/^(car|widget|voiceFirst|quietVoice|crossfade)/.test(k)) player.applyCarButtons();
  });
  showTabs();
  motion.init();
  occasions.init();
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (lib.settings.theme === 'auto') themes.apply(); });
  if (lib.repairedOnLoad) setTimeout(() => toast(`صلّحنا أسماء ${lib.repairedOnLoad} أغنية كانت تظهر برموز غريبة ✓`, { ms: 5000 }), 1200);
  initPlayerUI();
  player.applyCarButtons();
  document.body.classList.add('no-mini');
  window.addEventListener('hashchange', route);
  route();
  let tapped = 0;
  $('#tabs a[data-tab="library"]').addEventListener('click', (e) => {
    const twice = e.timeStamp - tapped < 700;
    tapped = twice ? 0 : e.timeStamp;
    if (!twice || !lib.settings.tabReset) return;
    e.preventDefault();
    for (const k of scrolls.keys()) if (/^library/.test(k)) scrolls.delete(k);
    views.resetLibrary();
  });
  $('#boot').classList.add('done');
  setTimeout(() => $('#boot').remove(), 400);

  lib.on('deleted', (ids) => player.dropDeleted(ids));
  prep.init();
  jobsui.init().catch((e) => console.error('jobs', e));
  covers.init();
  api.onDownloads(updateBadge);
  api.restoreDownloads().catch(console.error);
  if (lib.settings.resumeLast) player.restore().catch(console.error);

  // Unlock both media elements on the first touch so later programmatic
  // play() calls (after async reads, track changes, background) are allowed.
  const unlock = () => {
    if (!player.audio.isNative) unlockMedia(player.audio, () => player.wantPlaying);
    unlockMedia(player.video, () => player.wantPlaying);
    document.removeEventListener('touchend', unlock, true);
    document.removeEventListener('click', unlock, true);
  };
  document.addEventListener('touchend', unlock, true);
  document.addEventListener('click', unlock, true);

  if (native.isNative) {
    setupNativeApp();
    return;
  }
  // ask the browser to keep the songs when the phone runs low on space
  if (navigator.storage && navigator.storage.persist && lib.tracks.size) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  setupUpdates();
}

// ---------------------------------------------------------------- iPhone app

function setupNativeApp() {
  native.Files.addListener('openUrl', (e) => openAppLink(e && e.url));
  native.Files.takeOpenUrl().then((r) => r && r.url && openAppLink(r.url)).catch(() => {});
  // YouTube clips and streams from the last session
  native.Files.remove({ paths: ['stream', 'reels'], root: 'caches' }).catch(() => {});
  const look = () => { if (lib.settings.autoInbox) checkInbox(); };
  setTimeout(look, 1500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') setTimeout(look, 800);
  });
  setTimeout(warmArt, 6000);
  setTimeout(() => lyricFiles.fill().catch(console.error), 9000);
  backup.init(native.appInfo());
  setTimeout(offerBackup, 20000);
}

/** Once: suggest the permanent copy to someone with songs and no backup folder. */
async function offerBackup() {
  if (!backup.canPick || backup.isOn() || lib.tracks.size < 5 || (await db.kvGet('backupOffered', false))) return;
  await db.kvSet('backupOffered', true);
  toast('احمِ أغانيك: خلي نسخة دائمة منها في مجلد تختاره', {
    action: { label: 'اختار', fn: () => { location.hash = '#/settings/songs'; setTimeout(() => $('#set-backup')?.scrollIntoView({ block: 'center' }), 400); } }, ms: 9000,
  });
}

let lastLink = '';
/** dandana://add?url=… (Shortcut on YouTube's share button) · dandana://selftest */
function openAppLink(url) {
  if (!url || url === lastLink) return;
  lastLink = url;
  setTimeout(() => { lastLink = ''; }, 3000);
  let u;
  try { u = new URL(url); } catch { return; }
  const what = (u.host || u.pathname.replace(/^\/+/, '')).toLowerCase();
  if (what === 'widgetdemo') { import('./selftest.js').then((m) => m.widgetDemo()).catch((e) => console.error('SELFTEST demo', e)); return; }
  if (what === 'browserdemo') { import('./sites.js').then((m) => { location.hash = '#/discover'; return m.openYouTube('jNQXAC9IVRw'); }).catch((e) => console.error('SELFTEST browser', e)); return; }
  if (what === 'selftest') { import('./selftest.js').then((m) => m.run()).catch((e) => console.error('SELFTEST load', e)); return; }
  const raw = u.searchParams.get('url') || u.searchParams.get('text') || decodeURIComponent(u.search.slice(1));
  const m = (raw || '').match(/https?:\/\/\S+/);
  if (!m) return;
  location.hash = '#/discover';
  setTimeout(() => {
    const inp = $('form.search input');
    if (!inp) return;
    inp.value = m[0];
    if (inp.form.requestSubmit) inp.form.requestSubmit(); else inp.form.dispatchEvent(new Event('submit', { cancelable: true }));
  }, 400);
}

let inboxBusy = false;
/** Songs dropped into the app's folder in the Files app get imported. */
export async function checkInbox(manual = false) {
  if (inboxBusy) return;
  inboxBusy = true;
  try {
    const items = await inboxItems();
    if (items.length) await runImport(null, items, { quiet: !manual });
    else if (manual) toast('ما فيش ملفات جديدة في مجلد دندنة');
  } catch (e) {
    console.error('inbox', e);
  } finally {
    inboxBusy = false;
  }
}

/** Copy covers to disk ahead of time so the lock screen has them even while the page sleeps. */
async function warmArt() {
  const ids = [...new Set(lib.list().flatMap(lib.artsOf))];
  for (const id of ids) {
    if (native.artPath(id)) continue;
    await native.ensureArt(id, artBlob);
    await new Promise((r) => setTimeout(r, 40));
  }
}

// ---------------------------------------------------------------- updates
// iOS often resumes a home-screen app from memory without reloading it, so
// the app asks for version.json itself on launch and whenever it comes back
// to the foreground, and reloads into the new version when that is harmless
// (nothing playing). A stuck old service worker is removed as a last resort.

let pendingUpdate = null;
let lastCheck = 0;

export async function checkForUpdate({ force = false, manual = false } = {}) {
  if (location.protocol === 'file:') return { current: VERSION };
  if (native.isNative) {
    if (manual) toast(`${native.isAndroid ? 'تطبيق أندرويد' : 'تطبيق الآيفون'} نسخة ${VERSION} — التحديث يجي كملف ${native.installFile} جديد تثبّته فوقه (أغانيك تبقى)`, { ms: 6000 });
    return { current: VERSION };
  }
  lastCheck = Date.now();
  if (force) {
    // user asked: drop the saved app copy and load fresh files (library data is untouched)
    player.saveQueue();
    const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
    if (reg) await reg.unregister().catch(() => {});
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
    location.reload();
    return { current: VERSION };
  }
  let remote;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    remote = (await r.json()).version;
  } catch {
    if (manual) toast('ما قدرت نتحقق — تأكد من الإنترنت', { error: true });
    return { current: VERSION, remote: null };
  }
  if (!remote || remote === VERSION) {
    if (manual) toast(`عندك آخر نسخة ✓ (${VERSION})`);
    return { current: VERSION, remote };
  }
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
  try { await reg?.update(); } catch { /* offline */ }
  pendingUpdate = remote;
  let tried = null;
  try { tried = sessionStorage.getItem('dd-reloaded-for'); } catch { /* private mode */ }
  if (tried === remote) {
    // already reloaded once for this version and still old: clear the cache layer
    try { sessionStorage.setItem('dd-reloaded-for', remote + ':forced'); } catch { /* ignore */ }
    if (reg) await reg.unregister().catch(() => {});
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
    location.reload();
    return { current: VERSION, remote };
  }
  if (!player.playing || manual) applyUpdate();
  else toast(`تحديث جديد (${remote}) — يتحدّث لما توقف الأغنية`, { action: { label: 'الآن', fn: applyUpdate }, ms: 8000 });
  return { current: VERSION, remote };
}

function applyUpdate() {
  if (!pendingUpdate) return;
  try { sessionStorage.setItem('dd-reloaded-for', pendingUpdate); } catch { /* ignore */ }
  player.saveQueue();
  setTimeout(() => location.reload(), 300);
}

function setupUpdates() {
  setTimeout(() => checkForUpdate(), 2500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > 5 * 60e3) checkForUpdate();
  });
  player.addEventListener('state', () => {
    if (pendingUpdate && !player.playing && document.visibilityState === 'hidden') applyUpdate();
  });
}

boot();
