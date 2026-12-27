// Network first, so a new version reaches every phone on its next launch;
// the cached copy is used only when offline (or the network is very slow).
// Media lives in IndexedDB, never here. API/relay/radio requests always go
// straight to the network.
const VERSION = 'dandana-v2.1.0';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/version.js', 'js/util.js', 'js/icons.js', 'js/db.js', 'js/library.js', 'js/tags.js', 'js/zip.js',
  'js/art.js', 'js/importer.js', 'js/api.js', 'js/player.js', 'js/radio.js', 'js/lyrics.js',
  'js/taste.js', 'js/ui.js', 'js/nowplaying.js', 'js/views.js', 'js/reels.js',
  'js/cobalt.js', 'js/tube.js', 'js/sites.js', 'js/ytapi.js', 'js/themes.js', 'js/ailyrics.js', 'js/sponsor.js', 'js/native.js', 'js/media.js', 'js/claude.js', 'js/claudeui.js',
  'js/vault.js', 'js/settings.js', 'js/features.js', 'js/motion.js', 'js/occasions.js', 'js/appicons.js', 'js/search.js', 'js/spell.js', 'js/covers.js', 'js/coversui.js', 'js/backup.js', 'js/lyricfiles.js', 'js/lyricsprep.js', 'js/turns.js', 'js/jobs.js', 'js/jobsui.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

const BYPASS = /\/(api|relay)\/|instances\.json$|version\.json$/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || BYPASS.test(url.pathname) || req.headers.get('range')) return;
  e.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  const key = req.mode === 'navigate' ? 'index.html' : req;
  const net = fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(key, res.clone());
    return res;
  });
  net.catch(() => {});
  try {
    return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4500))]);
  } catch {
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    // nothing cached yet (e.g. a big file loaded on first use): keep waiting for the network
    try { return await net; } catch { return Response.error(); }
  }
}
