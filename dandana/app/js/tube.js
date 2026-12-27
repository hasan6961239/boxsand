// YouTube from the phone itself (iPhone app): the app asks YouTube where a
// video's files are (native/…/DandanaWebPlugin.swift, YouTubeKit) and takes
// them straight from there: the original AAC sound, or picture and sound put
// together on the phone. When that fails, and for every other site, the free
// cobalt servers do it.
import * as cobalt from './cobalt.js';
import * as native from './native.js';
import * as lib from './library.js';
import { sleep } from './util.js';

export const canPhone = () => native.isIOS && !!native.Web && lib.settings.dlPhone;

const ytId = (s) => ((s || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/) || [])[1] || null;

const PROBLEMS = {
  videoUnavailable: 'الفيديو مش متاح', videoPrivate: 'الفيديو خاص', membersOnly: 'الفيديو للمشتركين بس',
  videoAgeRestricted: 'الفيديو مقيّد بالعمر', videoRegionBlocked: 'الفيديو محجوب في منطقتك',
  liveStreamError: 'هذا بث مباشر', recordingUnavailable: 'التسجيل مش متاح',
};
const NOBODY = ['videoUnavailable', 'videoPrivate', 'membersOnly', 'liveStreamError', 'recordingUnavailable'];

/**
 * Which files to take. kind: 'audio' | 'video'; quality: '360'…'1080' | 'max';
 * quick: one file that has both, to start sooner (Reels).
 * → {audio, video} (either may be missing; `video` alone has its own sound)
 */
export function choose(streams, { kind = 'audio', quality = '720', quick = false } = {}) {
  const by = (k) => (a, b) => (b[k] || 0) - (a[k] || 0);
  const ok = (streams || []).filter((s) => s.url && s.native !== false && /^(mp4|m4a)$/.test(s.ext));
  const audio = ok.filter((s) => s.audio && !s.video && s.ext === 'm4a').sort(by('bitrate'))[0] || null;
  const whole = ok.filter((s) => s.audio && s.video).sort(by('height'));
  if (kind === 'audio') return audio ? { audio } : whole.length ? { audio: whole[whole.length - 1] } : null;
  const most = quality === 'max' ? 1080 : +quality || 720;
  const fits = (l) => l.filter((s) => (s.height || 0) <= most)[0] || l[l.length - 1] || null;
  const one = fits(whole);
  if (quick && one) return { video: one };
  const picture = audio ? fits(ok.filter((s) => s.video && !s.audio && s.ext === 'mp4').sort((a, b) => by('height')(a, b) || by('bitrate')(a, b))) : null;
  if (picture && (!one || one.height > most || (picture.height <= most && picture.height > one.height))) return { video: picture, audio };
  return one ? { video: one } : null;
}

/** Same promise as cobalt.download, for a YouTube id: {file, root, size, mime, filename, title}. */
export async function download(id, opts = {}, signal) {
  const stop = () => { if (signal && signal.aborted) throw new DOMException('abort', 'AbortError'); };
  const { dir = 'stream', root = 'caches' } = opts.dest || {};
  opts.onStatus && opts.onStatus('يجهّز الملف من يوتيوب…');
  let info;
  try { info = await native.Web.streams({ id }); } catch (e) {
    throw Object.assign(new Error(PROBLEMS[e.code] || 'يوتيوب ما عطاش الملف'), { code: e.code, final: NOBODY.includes(e.code) });
  }
  stop();
  const pick = choose(info.streams, opts);
  if (!pick) throw new Error('ما لقيناش ملف يشتغل على الآيفون');
  const wait = Math.max(...[pick.audio, pick.video].map((s) => (s && s.wait) || 0));
  if (wait > 0) await sleep(Math.min(wait, 60) * 1000 + 300);
  stop();

  const tag = `${dir}/.part-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const jobs = [pick.video && ['video', pick.video], pick.audio && ['audio', pick.audio]].filter(Boolean);
  const files = {}, seen = {};
  const tidy = (paths) => native.Files.remove({ paths, root }).catch(() => {});
  try {
    opts.onStatus && opts.onStatus('ينزّل من يوتيوب…');
    for (const [what, s] of jobs) {
      const f = await native.download(s.url, `${tag}-${what}.${s.ext}`, {
        root, signal, piece: 8 * 1024 * 1024,
        onProgress: (got, total) => {
          seen[what] = [got, total];
          // the picture is most of the work
          const part = (w, share) => (seen[w] && seen[w][1] ? Math.min(1, seen[w][0] / seen[w][1]) * share : 0);
          const f2 = jobs.length === 1 ? part(what, 1) : part('video', 0.85) + part('audio', 0.15);
          opts.onProgress && opts.onProgress(f2 || null, got);
        },
      });
      files[what] = f.path;
    }
    const isAudio = !pick.video;
    if (!isAudio && !pick.audio) {
      return { file: files.video, root, size: (await native.Files.stat({ path: files.video, root })).size, mime: 'video/mp4', filename: name(info.title, 'mp4'), title: info.title, server: 'youtube' };
    }
    opts.onStatus && opts.onStatus(isAudio ? 'يجهّز الأغنية…' : 'يركّب الصوت على الصورة…');
    const to = `${tag}.${isAudio ? 'm4a' : 'mp4'}`;
    const r = await native.Web.join({ ...files, to, root, seconds: length(pick.audio || pick.video) || opts.seconds || 0, title: opts.title || info.title || '', artist: opts.artist || '' });
    stop();
    tidy(Object.values(files));
    return { file: to, root, size: r.size, mime: isAudio ? 'audio/mp4' : 'video/mp4', filename: name(info.title, isAudio ? 'm4a' : 'mp4'), title: info.title, server: 'youtube' };
  } catch (e) {
    tidy([...Object.values(files), ...jobs.map(([w, s]) => `${tag}-${w}.${s.ext}`)]);
    if (e.name === 'AbortError' || (signal && signal.aborted)) throw new DOMException('abort', 'AbortError');
    throw new Error(e.code === 'http' ? `يوتيوب رفض الملف (${e.message})` : e.message || 'فشل النقل');
  }
}
/** YouTube writes the real length in the address (the file itself can claim twice as much). */
const length = (s) => { try { return +new URL(s.url).searchParams.get('dur') || 0; } catch { return 0; } };
const name = (t, ext) => `${(t || 'song').replace(/\.(mp3|m4a|mp4)$/i, '')}.${ext}`;

/**
 * Any link: the phone itself for YouTube, then the free servers.
 * format 'mp3': the servers first (only they make MP3), the phone if they can't.
 */
export async function grab(url, opts = {}, signal) {
  const id = ytId(url);
  const phone = id && canPhone() ? () => download(id, opts, signal) : null;
  const servers = () => cobalt.download(url, opts, signal);
  if (!phone) return servers();
  const ways = opts.kind === 'audio' && opts.format === 'mp3' ? [servers, phone] : [phone, servers];
  let first;
  try { return await ways[0](); } catch (e) {
    if (e.name === 'AbortError' || e.final) throw e;
    first = e;
  }
  try { return await ways[1](); } catch (e) {
    if (e.name === 'AbortError') throw e;
    const [p, s] = ways[0] === phone ? [first, e] : [e, first];
    throw Object.assign(new Error(`ما نزلتش: ${p.message}، والخوادم المجانية ما نفعتش. جرّب بعد شوية.`), { details: [p.message, ...(s.details || [s.message])] });
  }
}
