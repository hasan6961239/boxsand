// The sites of the «تنزيل» page. In the iPhone app they open inside دندنة, with
// a «نزّل» button; elsewhere they open outside and a link is pasted back.
import * as api from './api.js';
import * as lib from './library.js';
import * as native from './native.js';
import { player } from './player.js';
import { toast } from './util.js';

/** art: the shape inside the coloured square (24×24). */
export const SITES = [
  { id: 'youtube', name: 'يوتيوب', url: 'https://m.youtube.com/', bg: '#ff0033', art: '<path fill="#fff" d="M9.2 7.3a.9.9 0 0 1 1.36-.77l7 4.2a.9.9 0 0 1 0 1.54l-7 4.2a.9.9 0 0 1-1.36-.77z"/>' },
  { id: 'tiktok', name: 'تيك توك', url: 'https://www.tiktok.com/', bg: '#0b0b0f', art: '<g fill="none" stroke-width="2.6" stroke-linecap="round"><path stroke="#25f4ee" d="M12.2 4.4v10.2a3.3 3.3 0 1 1-3.3-3.3M12.2 4.4c.3 2.6 2 4.2 4.6 4.4"/><path stroke="#fe2c55" d="M13.6 5.4v10.2a3.3 3.3 0 1 1-3.3-3.3M13.6 5.4c.3 2.6 2 4.2 4.6 4.4"/><path stroke="#fff" d="M12.9 4.9v10.2a3.3 3.3 0 1 1-3.3-3.3M12.9 4.9c.3 2.6 2 4.2 4.6 4.4"/></g>' },
  { id: 'instagram', name: 'إنستغرام', url: 'https://www.instagram.com/', bg: 'linear-gradient(45deg,#feda75,#fa7e1e 25%,#d62976 55%,#962fbf 80%,#4f5bd5)', art: '<g fill="none" stroke="#fff" stroke-width="1.9"><rect x="5" y="5" width="14" height="14" rx="4.2"/><circle cx="12" cy="12" r="3.4"/></g><circle cx="16.1" cy="7.9" r="1.1" fill="#fff"/>' },
  { id: 'soundcloud', name: 'ساوند كلاود', url: 'https://m.soundcloud.com/', bg: 'linear-gradient(#ff8a00,#ff3c00)', art: '<path fill="#fff" d="M12 8.1c.7-.5 1.5-.7 2.3-.7 2.2 0 4 1.6 4.3 3.7a2.6 2.6 0 1 1 .4 5.2h-7z"/><path stroke="#fff" stroke-width="1.4" stroke-linecap="round" d="M10 9.3v7M8 10.6v5.7M6 11.6v4.4M4 12.8v2.4"/>' },
  { id: 'facebook', name: 'فيسبوك', url: 'https://m.facebook.com/watch/', bg: '#1877f2', art: '<path fill="#fff" d="M13.4 20v-6.6h2.3l.4-2.8h-2.7V8.9c0-.9.3-1.4 1.5-1.4h1.3V5a16 16 0 0 0-2-.1c-2.2 0-3.6 1.3-3.6 3.7v2H8.3v2.8h2.3V20z"/>' },
  { id: 'x', name: 'إكس', url: 'https://x.com/', bg: '#000', art: '<path fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" d="M6 5.6 18 18.4M17.6 5.6 6.4 18.4"/>' },
];

/** Pages that hold one song or one clip (also used by the native browser). */
export const ONE = [
  '^https?://([a-z]+\\.)?youtube\\.com/(watch\\?(.*&)?v=|shorts/|live/)[\\w-]{11}',
  '^https?://youtu\\.be/[\\w-]{11}',
  '^https?://([a-z]+\\.)?tiktok\\.com/(@[^/]+/(video|photo)/\\d+|t/\\w+|v/\\d+)',
  '^https?://v[mt]\\.tiktok\\.com/\\w+',
  '^https?://([a-z]+\\.)?instagram\\.com/([^/]+/)?(p|reel|reels|tv)/[\\w-]{6,}',
  '^https?://([a-z]+\\.)?soundcloud\\.com/(?!(discover|stream|search|you|upload|charts|pages|terms-of-use|popular|imprint|signin|download|settings|messages|notifications)(/|$|\\?))[^/?#]+/(?!(tracks|sets|albums|likes|reposts|popular-tracks|followers|following|comments|spotlight)(/|$|\\?|#))[^/?#]+',
  '^https?://([a-z]+\\.)?facebook\\.com/(watch/?\\?(.*&)?v=\\d+|reel/\\d+|[^/]+/videos/|share/[vr]/)',
  '^https?://fb\\.watch/\\w+',
  '^https?://(mobile\\.)?(x|twitter)\\.com/[^/]+/status/\\d+',
];
const ONE_RE = ONE.map((p) => new RegExp(p, 'i'));
export const isOne = (url) => ONE_RE.some((r) => r.test(url || ''));

/** The square with the site's shape. */
export function mark(s) {
  const el = document.createElement('span');
  el.className = 'site-ic';
  el.style.background = s.bg;
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${s.art}</svg>`;
  return el;
}

export const inside = () => native.isIOS && !!native.Web;

const CHOICES = () => {
  const mp3 = { id: 'audio:mp3', label: 'أغنية MP3' }, m4a = { id: 'audio:m4a', label: 'أغنية (الجودة الأصلية)' };
  const v = lib.settings.videoQuality || '720';
  const videos = [...new Set([v, '1080', '720', '360'])].map((q) => ({ id: `video:${q}`, label: `فيديو ${q}p` }));
  return [...(lib.settings.audioFormat === 'mp3' ? [mp3, m4a] : [m4a, mp3]), ...videos];
};
const OTHER = [{ id: 'audio:mp3', label: 'صوت بس' }, { id: 'video:max', label: 'فيديو' }];

/** The page's own title without the site's name and the count of notifications. */
export const cleanTitle = (t) => (t || '').replace(/^\(\d+\)\s*/, '').replace(/\s*[-|–·•]\s*(YouTube|TikTok|SoundCloud|Instagram|Facebook|X)\s*$/i, '')
  .replace(/^(YouTube|TikTok.*|Instagram|Facebook|X|SoundCloud.*)$/i, '').trim();

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  native.Web.addListener('pick', async ({ url, title, choice }) => {
    const [kind, q] = (choice || 'audio:m4a').split(':');
    const vid = api.ytId(url);
    const have = vid && lib.findByYt(vid);
    if (have && kind === 'audio') { native.Web.status({ text: `«${have.title}» موجودة في مكتبتك` }); return; }
    native.Web.status({ text: 'بدت تنزل ✓ تقدر تختار غيرها' });
    const m = await api.meta(url).catch(() => ({}));
    api.startDownload({ ...m, id: vid, url, title: m.title || cleanTitle(title), kind, ...(kind === 'video' ? { quality: q } : { format: q }) });
  });
  native.Web.addListener('webPlay', () => { if (player.playing) player.pause(); });
  // what is going on, above the browser's button
  let shown = 0;
  api.onDownloads((list) => {
    if (Date.now() - shown < 700) return;
    shown = Date.now();
    setTimeout(() => native.Web.status({ text: summary(list) }).catch(() => {}), 650);
  });
}

/** «ينزّل 2 · 45%», or how the last one ended. */
export function summary(list) {
  const on = list.filter((d) => ['queued', 'server', 'cobalt', 'transfer', 'saving'].includes(d.status));
  if (on.length) {
    const p = Math.round((on.reduce((a, d) => a + (d.progress || 0), 0) / on.length) * 100);
    return on.length === 1 ? `ينزّل «${(on[0].title || 'الأغنية').slice(0, 40)}» · ${p}%` : `ينزّل ${on.length} · ${p}%`;
  }
  const last = list[list.length - 1];
  if (!last) return '';
  if (last.status === 'done') return `«${(last.title || '').slice(0, 40)}» في مكتبتك ✓`;
  return last.status === 'error' ? 'آخر وحدة ما نزلتش. جرّبها من صفحة التنزيل.' : '';
}

export async function openSite(s, url = s.url) {
  if (!inside()) {
    window.open(url, '_blank');
    toast('انسخ رابط الأغنية وارجع لصقه هني', { ms: 4000 });
    return;
  }
  wire();
  const yt = s.id === 'youtube';
  await native.Web.open({ url, title: s.name, match: ONE, choices: yt ? CHOICES() : OTHER });
  native.Web.status({ text: '' }).catch(() => {});
}
export const openYouTube = (id) => openSite(SITES[0], `https://m.youtube.com/watch?v=${id}`);
