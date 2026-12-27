// Shared UI pieces: track rows, menus, playlist picker, editor, importer,
// YouTube action sheet.
import * as lib from './library.js';
import * as native from './native.js';
import { on, fan, fly } from './motion.js';
import { lyricsOf, linesOf } from './lyrics.js';
import * as tube from './tube.js';
import { openYouTube } from './sites.js';
import * as media from './media.js';
import * as api from './api.js';
import * as taste from './taste.js';
import * as radioApi from './radio.js';
import { player } from './player.js';
import { coverEl, storeArt } from './art.js';
import { collect, importAll } from './importer.js';
import * as backup from './backup.js';
import * as prep from './lyricsprep.js';
import * as jobs from './jobs.js';
import { show, watch } from './jobsui.js';
import {
  h, ic, btn, iconBtn, toast, sheet, actionSheet, confirmDialog, promptDialog, onLongPress,
  fmtTime, fmtCount, songsCount, $, spinner } from './util.js';

export const go = (hash) => {
  if (location.hash === hash) window.dispatchEvent(new Event('samepage')); // the player may be covering it
  location.hash = hash;
};

export function isCurrentTrack(id) {
  return player.current && player.current.trackId === id;
}

// ---------------------------------------------------------------- rows

export function trackRow(t, { onPlay, num, selectable, selected, onSelect, extra } = {}) {
  const row = h('div.trow', { dataset: { id: t.id } });
  if (selectable) {
    row.classList.toggle('sel', !!selected);
    row.append(h('span.check', ic('check')));
  } else if (num != null) {
    row.append(h('span.num', String(num)));
  }
  row.append(coverEl(t));
  const sub = h('div.s');
  if (isCurrentTrack(t.id)) sub.append(h('span.eq' + (player.playing ? '' : '.paused'), h('i'), h('i'), h('i')));
  if (t.kind === 'video') sub.append(h('span.badge-vid', 'فيديو'));
  if (t.liked) sub.append(h('span.liked', ic('heartf')));
  sub.append(h('span.ellipsis', [t.artist || 'فنان غير معروف', t.duration ? fmtTime(t.duration) : ''].filter(Boolean).join(' · ')));
  row.append(h('div.meta', h('div.t', t.title || t.fileName), sub));
  if (extra) row.append(extra);
  if (!selectable) row.append(iconBtn('more', (e) => { e.stopPropagation(); trackMenu(t); }, 'خيارات', 'sm'));
  row.classList.toggle('playing', isCurrentTrack(t.id));
  row.addEventListener('click', () => {
    if (selectable) { row.classList.toggle('sel'); onSelect && onSelect(t.id, row.classList.contains('sel')); return; }
    onPlay && onPlay(t);
  });
  if (!selectable) onLongPress(row, () => trackMenu(t));
  return row;
}

/** Re-mark the playing row inside a container after track changes. */
export function markPlaying(container) {
  for (const r of container.querySelectorAll('.trow[data-id]')) {
    const on = isCurrentTrack(r.dataset.id);
    r.classList.toggle('playing', on);
    const eq = r.querySelector('.eq');
    if (on && !eq) r.querySelector('.s')?.prepend(h('span.eq', h('i'), h('i'), h('i')));
    if (!on && eq) eq.remove();
    if (eq) eq.classList.toggle('paused', !player.playing);
  }
}

export function tile(t, { onClick, sub, round } = {}) {
  const el = h('div.tile' + (round ? '.artist' : ''), coverEl(t, { size: 'full', cls: round ? 'round' : '' }),
    h('div.t', t.title || t.name), sub != null ? h('div.s', sub) : null);
  el.addEventListener('click', () => onClick && onClick(t));
  if (t.id && lib.tracks.has(t.id)) onLongPress(el, () => trackMenu(t));
  return el;
}

// ---------------------------------------------------------------- menus

export function trackMenu(t) {
  const header = h('div.action-head', coverEl(t), h('div.grow',
    h('div.t.ellipsis', t.title), h('div.s.ellipsis', [t.artist, t.album].filter(Boolean).join(' · ') || '—')));
  actionSheet([
    { icon: 'play', label: 'شغّل الآن', fn: () => player.playTracks([t.id], 0, { context: t.title }) },
    { icon: 'playnext', label: 'شغّل التالي', fn: () => { player.playNext({ type: 'track', id: t.id }); toast('ستُشغَّل بعد الأغنية الحالية'); } },
    { icon: 'queue', label: 'أضف لقائمة الانتظار', fn: () => { player.addToQueue({ type: 'track', id: t.id }); toast('أُضيفت لقائمة الانتظار'); } },
    { icon: 'listplus', label: 'أضف لقائمة تشغيل', fn: () => addToPlaylistSheet([t.id]) },
    { icon: t.liked ? 'heartf' : 'heart', label: t.liked ? 'أزل من المفضلة' : 'أضف للمفضلة', fn: async () => { const on = await lib.toggleLike(t.id); toast(on ? 'أُضيفت للمفضلة ❤️' : 'أُزيلت من المفضلة'); } },
    lib.settings.similar ? { icon: 'sparkle', label: 'أغانٍ مشابهة', fn: () => similarSheet(t) } : null,
    t.artist ? { icon: 'user', label: `اذهب إلى ${t.artist}`, fn: () => go('#/artist/' + encodeURIComponent(lib.artistKey(t.artist))) } : null,
    t.album ? { icon: 'disc', label: 'اذهب للألبوم', fn: () => go('#/album/' + encodeURIComponent(lib.albums().find((a) => a.tracks.includes(t))?.key || '')) } : null,
    { icon: 'edit', label: 'عدّل المعلومات', fn: () => editTrack(t) },
    t.ytId ? { icon: 'link', label: 'افتح في يوتيوب', fn: () => window.open(`https://www.youtube.com/watch?v=${t.ytId}`, '_blank') } : null,
    on('mShare') ? { icon: 'share', label: 'شارك', fn: () => shareSong(t) }
      : native.isNative && media.fileOf(t.id) ? { icon: 'share', label: native.isAndroid ? 'شارك الملف' : 'شارك الملف أو احفظه في «الملفات»', fn: () => shareFile(t) } : null,
    { icon: 'trash', label: 'احذف من المكتبة', danger: true, fn: () => deleteTracksFlow([t.id]) },
  ], { header });
}

const shareFile = (t) => native.share(media.fileOf(t.id)).catch(() => { toast('تعذّرت المشاركة', { error: true }); return false; });
/** What can be shared of a song: its file, its name, its words, its link. */
function shareSong(t) {
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); } catch { toast('ما قدرناش ننسخو', { error: true }); return false; } return true; };
  const words = lyricsOf(t), lines = words ? linesOf(words).join('\n').trim() : '';
  const name = [t.title, t.artist].filter(Boolean).join(' - ');
  fan([
    native.isNative && media.fileOf(t.id) ? { icon: 'note', label: 'الملف', colour: '#f2b84b', done: 'الملف', fn: () => shareFile(t) } : null,
    { icon: 'edit', label: 'انسخ الاسم', colour: '#8f9dff', done: 'انتسخ الاسم ✓', fn: () => copy(name) },
    lines ? { icon: 'mic', label: 'انسخ الكلمات', colour: '#ff7ab6', done: 'انتسخت الكلمات ✓', fn: () => copy(`${name}\n\n${lines}`) } : null,
    t.ytId ? { icon: 'link', label: 'انسخ الرابط', colour: '#3fd0b6', done: 'انتسخ الرابط ✓', fn: () => copy(`https://youtu.be/${t.ytId}`) } : null,
  ], t.title);
}

export async function deleteTracksFlow(ids) {
  const ok = await confirmDialog(ids.length === 1 ? 'تحذف هذه الأغنية من التطبيق؟' : `تحذف ${songsCount(ids.length)} من التطبيق؟`, { ok: 'احذف', danger: true });
  if (!ok) return false;
  await lib.deleteTracks(ids);
  toast('تم الحذف');
  return true;
}

/** The song's cover flies from the player (or the middle of the page) to «مكتبتي». */
function flyCover(id) {
  const t = lib.tracks.get(id);
  if (!t || !on('mFly')) return;
  const to = document.querySelector('#tabs a[data-tab="library"] .tab-ic');
  const from = document.querySelector('#mini:not(.hidden) .cover');
  if (from && player.current && player.current.trackId === id) return fly(from, to);
  const c = coverEl(t);
  Object.assign(c.style, { position: 'fixed', width: '96px', height: '96px', left: 'calc(50% - 48px)', top: '46%', zIndex: 95, visibility: 'hidden' });
  document.body.append(c);
  setTimeout(() => { c.style.visibility = ''; fly(c, to); c.remove(); }, 180);
}

export function addToPlaylistSheet(ids) {
  sheet((close) => {
    const wrap = h('div.actions');
    wrap.append(h('button.action', {
      onclick: async () => {
        close();
        const name = await promptDialog('قائمة جديدة', { placeholder: 'اسم القائمة' });
        if (!name) return;
        await lib.createPlaylist(name, ids);
        toast(`أُنشئت «${name}»`);
      },
    }, ic('plus'), h('span', 'قائمة جديدة…')));
    const pls = [...lib.playlists.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const p of pls) {
      wrap.append(h('button.action', {
        onclick: async () => {
          close();
          const n = await lib.addToPlaylist(p.id, ids);
          if (n) flyCover(ids[0]);
          toast(n ? `أُضيفت إلى «${p.name}»` : 'موجودة مسبقاً في القائمة');
        },
      }, ic('queue'), h('span', p.name), h('small', String(p.trackIds.length))));
    }
    return wrap;
  }, { title: 'أضف إلى قائمة' });
}

export function editTrack(t) {
  sheet((close) => {
    const title = h('input.input', { value: t.title || '' });
    const artist = h('input.input', { value: t.artist || '' });
    const album = h('input.input', { value: t.album || '' });
    const lyrics = h('textarea.input', { placeholder: 'الكلمات (اختياري)' });
    lyrics.value = t.lyrics || '';
    const cover = coverEl(t, { size: 'full' });
    cover.style.cssText = 'width:96px;height:96px;border-radius:14px;font-size:34px';
    let shown = cover;
    const picker = h('input', { type: 'file', accept: 'image/*', hidden: true });
    let newArt = null;
    picker.onchange = async () => {
      const f = picker.files[0];
      if (!f) return;
      newArt = await storeArt(f, f.type);
      if (newArt) { const c = coverEl({ ...t, art: newArt }, { size: 'full' }); c.style.cssText = shown.style.cssText; shown.replaceWith(c); shown = c; }
    };
    return h('div',
      h('div.row.gap', { style: { marginBottom: '14px' } }, cover, h('div.grow',
        btn('search', 'دوّر على صورة', async () => {
          (await import('./coversui.js')).chooseCover({ ...t, title: title.value.trim() || t.title, artist: artist.value.trim() }, (id) => { newArt = id; const c = coverEl({ ...t, art: id }, { size: 'full' }); c.style.cssText = shown.style.cssText; shown.replaceWith(c); shown = c; });
        }, 'sm'),
        btn('folder', 'من صوري', () => picker.click(), 'sm'), picker)),
      h('label.field', h('span', 'اسم الأغنية'), title),
      h('label.field', h('span', 'الفنان'), artist),
      h('label.field', h('span', 'الألبوم'), album),
      h('label.field', h('span', 'الكلمات'), lyrics),
      h('div.row.gap', { style: { marginTop: '6px' } },
        h('button.btn.primary.wide', {
          onclick: async () => {
            const patch = { title: title.value.trim() || t.title, artist: artist.value.trim(), album: album.value.trim(), lyrics: lyrics.value.trim() || null };
            if (patch.lyrics !== t.lyrics) { patch.lyricsData = null; patch.lyricsChecked = false; }
            if (newArt) patch.art = newArt;
            await lib.updateTrack(t.id, patch);
            close();
            toast('تم الحفظ');
          },
        }, 'حفظ'),
        h('button.btn.ghost.wide', { onclick: close }, 'إلغاء')),
    );
  }, { title: 'تعديل المعلومات' });
}

// ---------------------------------------------------------------- similar

export function similarSheet(t) {
  sheet((close) => {
    const body = h('div', spinner());
    (async () => {
      try {
        let rows = [];
        if (api.canSearch() && (t.artist || t.ytId)) {
          const items = await taste.ytMix({ ytId: t.ytId, artist: t.artist, title: t.title });
          body.innerHTML = '';
          body.append(h('div.btn-row', btn('play', api.canMix() ? 'شغّل الميكس' : 'شغّل الكل', () => {
            close();
            player.playItems(items.map(ytToItem), 0, { context: `ميكس ${t.title}` });
          }, 'primary')));
          rows = items.map((it) => ytRow(it, () => { close(); ytSheet(it); }));
        } else if (t.artist) {
          const items = await taste.artistTop(t.artist, 20);
          body.innerHTML = '';
          body.append(h('p.muted', { style: { fontSize: '13px', marginBottom: '8px' } }, 'مقاطع تجريبية (30 ثانية). أضف مفتاح يوتيوب في الإعدادات لتشغيل الأغاني كاملة وتحميلها.'));
          rows = items.map((r) => recRow(r, () => { close(); player.playItems([taste.previewItem(r)]); }));
        } else {
          body.innerHTML = '';
          body.append(h('p.muted', 'أضف اسم الفنان لهذه الأغنية لنقدر نقترح لك أغاني مشابهة.'));
        }
        if (rows.length) body.append(h('div.list', rows));
        else if (!body.querySelector('p')) body.append(h('p.muted', 'لم أجد اقتراحات.'));
      } catch (e) {
        body.innerHTML = '';
        body.append(h('p.muted', e.message || 'تعذّر جلب الاقتراحات'));
      }
    })();
    return body;
  }, { title: `مشابهة لـ ${t.title}` });
}

export function recRow(r, onClick, extra) {
  const row = h('div.trow', coverEl({ title: r.title, cover: r.cover }),
    h('div.meta', h('div.t', r.title), h('div.s', h('span.ellipsis', [r.artist, r.reason].filter(Boolean).join(' · ')))),
    extra || null);
  row.addEventListener('click', onClick);
  return row;
}

// ---------------------------------------------------------------- YouTube

export const ytToItem = (it) => ({ type: 'yt', ytId: it.id, title: it.title, artist: it.channel, thumbnail: it.thumbnail, duration: it.duration });

export function ytRow(it, onClick) {
  const have = lib.findByYt(it.id);
  const row = h('div.yrow',
    h('div.thumb', h('img', { src: it.thumbnail, loading: 'lazy', alt: '' }), it.duration ? h('span.dur', fmtTime(it.duration)) : null),
    h('div.grow',
      h('div.t', it.title),
      h('div.s', [it.channel, it.views ? fmtCount(it.views) + ' مشاهدة' : ''].filter(Boolean).join(' · ')),
      have ? h('div.have', ic('check'), 'في مكتبتك') : null));
  row.addEventListener('click', () => onClick(it));
  onLongPress(row, () => onClick(it));
  return row;
}

/** The "tap a video → options" sheet. Works for YouTube and any other supported link. */
export function ytSheet(it) {
  const vid = it.id || api.ytId(it.url);
  const url = it.url || `https://www.youtube.com/watch?v=${vid}`;
  const isYT = !!vid;
  const thumb = it.thumbnail || (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '');
  sheet((close) => {
    let preview = null;
    if (isYT) {
      preview = h('div.preview', h('img', { src: thumb, alt: '' }), h('div.playov', h('span', ic('play'))));
      preview.addEventListener('click', () => {
        // YouTube's embedded player refuses pages inside an iPhone app ("Error 153")
        if (native.isIOS) { close(); openYouTube(vid); return; }
        preview.innerHTML = '';
        player.pause();
        preview.append(h('iframe', {
          src: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&playsinline=1&rel=0`,
          allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true,
        }));
      }, { once: !native.isIOS });
    } else if (thumb) {
      preview = h('div.preview', h('img', { src: thumb, alt: '' }));
    }
    const dl = (kind, quality, format) => {
      close();
      api.startDownload({ id: vid, url, title: it.title, channel: it.channel, duration: it.duration, thumbnail: thumb, kind, quality, format });
      toast('بدت تنزل', { action: { label: 'شوفها', fn: () => go('#/downloads') } });
    };
    const q = (iconName, title, sub, fn, rec) => h('button.qbtn' + (rec ? '.rec' : ''), { onclick: fn }, ic(iconName), h('div', h('b', title), h('small', sub)));
    const have = isYT && lib.findByYt(vid);
    const server = api.hasServer(), phone = isYT && tube.canPhone();
    const audio = phone
      ? [q('note', 'M4A', 'الجودة الأصلية', () => dl('audio', null, 'm4a'), lib.settings.audioFormat !== 'mp3'),
        q('note', 'MP3', 'يشتغل على أي جهاز', () => dl('audio', null, 'mp3'), lib.settings.audioFormat === 'mp3')]
      : server
      ? [q('note', 'M4A', native.isAndroid ? 'أفضل جودة' : 'أفضل جودة للآيفون', () => dl('audio', null, 'm4a'), lib.settings.audioFormat === 'm4a'),
        q('note', 'MP3', '192 كيلوبت', () => dl('audio', null, 'mp3'), lib.settings.audioFormat === 'mp3')]
      : [q('note', 'MP3', 'جودة عالية 256k', () => dl('audio', null, 'mp3'), true)];
    const video = isYT
      ? ['360', '480', '720', '1080'].map((r) => q('video', r + 'p', { 360: 'حجم صغير', 480: 'متوسط', 720: 'HD', 1080: 'Full HD' }[r], () => dl('video', r), lib.settings.videoQuality === r))
      : [q('video', 'فيديو', 'أفضل جودة متاحة', () => dl('video', 'max'), true)];
    return h('div.ysheet', preview,
      h('h3', it.title || (isYT ? 'مقطع يوتيوب' : `مقطع من ${api.siteName(url)}`)),
      h('div.ch', [it.channel, it.duration ? fmtTime(it.duration) : '', !isYT ? api.siteName(url) : ''].filter(Boolean).join(' · ')),
      have ? h('div.banner', ic('check'), h('div', h('b', 'موجودة في مكتبتك'), have.kind === 'video' ? 'كفيديو' : 'كصوت')) : null,
      h('div.qlabel', 'صوت فقط'),
      h('div.qgrid', audio),
      h('div.qlabel', 'فيديو'),
      h('div.qgrid', video),
      isYT ? h('div.actions', { style: { marginTop: '6px' } },
        h('button.action', { onclick: () => { close(); player.playItems([ytToItem({ ...it, id: vid })], 0, { context: 'يوتيوب' }); } }, ic('play'), h('span', 'شغّل توّا بدون تنزيل')),
        h('button.action', { onclick: () => { close(); player.addToQueue(ytToItem({ ...it, id: vid })); toast('أُضيف لقائمة الانتظار'); } }, ic('queue'), h('span', 'أضف لقائمة الانتظار')),
        api.canSearch() ? h('button.action', { onclick: async () => {
          close();
          try {
            const items = await api.related(vid, 25, it);
            player.playItems([ytToItem({ ...it, id: vid }), ...items.map(ytToItem)], 0, { context: api.canMix() ? 'ميكس يوتيوب' : `أغاني ${it.channel || ''}` });
          } catch (e) { toast(e.message, { error: true }); }
        } }, ic('sparkle'), h('span', api.canMix() ? 'شغّل ميكس مشابه' : 'شغّل أغاني مشابهة')) : null,
        h('button.action', { onclick: () => { if (native.isIOS) { close(); openYouTube(vid); } else window.open(`https://www.youtube.com/watch?v=${vid}`, '_blank'); } }, ic('link'), h('span', 'افتح في يوتيوب')),
      ) : null);
  });
}

// ---------------------------------------------------------------- import

export function openImport() {
  if (!backup.canPick) { pickFiles(); return; }
  actionSheet([
    { icon: 'folder', label: 'مجلد كامل فيه أغاني', hint: 'الملفات / iCloud', fn: importFolder },
    { icon: 'note', label: 'ملفات أختارها', hint: 'أغاني، فيديو، ZIP', fn: pickFiles },
  ], { title: 'أضف أغاني لمجلد دندنة' });
}

async function importFolder() {
  let r;
  try { r = await backup.pickSongs(); } catch (e) { toast('ما قدرنا نفتح المجلد: ' + (e.message || e), { error: true }); return; }
  if (!r) return;
  try {
    if (r.library && backup.missing(r).length) { await runRestore(r); return; }
    const items = backup.itemsFrom(r);
    if (!items.length) { toast('ما فيش أغاني في هذا المجلد', { error: true }); return; }
    await runImport(null, items);
  } finally { backup.close(r); }
}

/** Bring songs back from a backup folder, behind the screen. The folder stays open until it resolves. */
export async function runRestore(r) {
  const job = jobs.start('restore', { title: 'ترجيع الأغاني', lane: 'files', run: async (j) => {
    try {
      const x = await backup.restore(r, (p) => j.tell({ done: p.done, total: p.total, text: p.current || '' }), j.signal);
      j.result = x;
      return { state: 'done', bad: !!x.failed, note: `رجعت ${songsCount(x.songs)}${x.playlists ? ` و${x.playlists} قائمة` : ''}${x.failed ? ` · فشل ${x.failed}` : ' ✓'}` };
    } catch (e) { return { state: 'done', bad: true, note: 'ما قدرنا نرجّعو الأغاني: ' + (e.message || e) }; }
  } });
  show(job);
  await job.promise;
  return job.result || null;
}

/** The backup folder again: after the app was closed in the middle, or from the settings. */
export async function restoreAgain() {
  if (!backup.isOn()) return importFolder();
  let r;
  try { r = await backup.reopen(); } catch { toast('ما قدرنا نفتح المجلد — اختاره من جديد', { error: true }); return; }
  try {
    if (backup.missing(r).length) { await runRestore(r); return; }
    const old = jobs.find('restore');
    if (old) jobs.drop(old);
    toast('كل أغاني المجلد موجودة عندك ✓');
  } finally { backup.close(r); }
}

function pickFiles() {
  const input = $('#file-input');
  input.value = '';
  input.onchange = () => {
    const files = [...input.files];
    if (files.length) runImport(files);
  };
  input.click();
}

/**
 * Import picked files — or, with `preItems`, items already collected (iPhone app's Files inbox).
 * quiet: they were found by themselves, so nothing covers the screen. Resolves when the songs are in.
 */
export async function runImport(files, preItems = null, { quiet = false } = {}) {
  if (quiet && preItems && preItems.length <= 3) {
    const r = await importAll(preItems, null);
    if (r.added) toast(`أُضيفت ${songsCount(r.added)} من مجلد دندنة ✓`);
    prep.want(r.ids);
    return;
  }
  const job = jobs.start('import', { title: 'إضافة أغاني', lane: 'files', many: true, run: async (j) => {
    let items;
    try { items = preItems || await collect(files, (s) => j.tell({ text: s })); } catch (e) { return { state: 'done', bad: true, note: e.message || 'تعذّر قراءة الملفات' }; }
    if (!items.length) return { state: 'done', bad: true, note: 'لم أجد ملفات صوت أو فيديو' };
    const res = await importAll(items, (p) => j.tell({ done: p.done, total: p.total, text: p.current || '', stats: [`أُضيف ${p.added}`, p.skipped ? `مكرر ${p.skipped}` : '', p.failed ? `فشل ${p.failed}` : ''].filter(Boolean).join(' · ') }), j.signal);
    j.result = res;
    if (res.ids.length <= 25) prep.want(res.ids); // for more there is "كل المكتبة" in the settings
    return { state: 'done', bad: !res.added && !!res.failed, note: `${j.signal.aborted ? 'وقفنا. ' : ''}أُضيفت ${songsCount(res.added)}${res.skipped ? ` · مكرر ${res.skipped}` : ''}${res.failed ? ` · فشل ${res.failed}` : ' ✓'}` };
  } });
  if (quiet && lib.settings.bgJobs) toast(`لقينا ${songsCount(preItems.length)} في مجلد دندنة، نضيفو فيها`);
  else importScreen(job);
  await job.promise;
}

/** The big circle over the whole screen while songs are added. Leaving it doesn't stop the work. */
function importScreen(job) {
  const ov = $('#importer');
  if (ov._off) ov._off(); // the one before goes on behind the screen
  const R = 50, C = 2 * Math.PI * R;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.innerHTML = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="9"/>
    <circle class="arc" cx="60" cy="60" r="${R}" fill="none" stroke="var(--accent)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" style="transition:stroke-dashoffset .3s"/>`;
  const pct = h('b', '0%'), title = h('h3', 'جاري تجهيز الملفات…'), cur = h('p', ''), st = h('div.stats'), foot = h('div.row.gap');
  const unwatch = watch(job);
  let off = null, state = '';
  const leave = () => { unwatch(); if (off) off(); ov._off = null; ov.classList.add('hidden'); };
  const draw = () => {
    if (job.state === 'gone') { leave(); return; }
    const on = jobs.active(job), p = jobs.part(job);
    svg.querySelector('.arc').setAttribute('stroke-dashoffset', String(C * (1 - (on ? p || 0 : 1))));
    pct.textContent = on ? (job.total ? `${job.done}/${job.total}` : '…') : job.bad ? '!' : '✓';
    title.textContent = job.state === 'waiting' ? 'يستنى دوره…' : on ? (job.total ? `جاري إضافة ${songsCount(job.total)}` : 'جاري تجهيز الملفات…') : job.signal.aborted ? 'تم الإيقاف' : job.bad ? 'ما انضافتش' : 'اكتمل الاستيراد 🎉';
    st.textContent = on ? job.stats : '';
    cur.textContent = on ? job.text : [job.note, ...((job.result && job.result.errors) || []).slice(0, 3)].join('\n');
    if (state === job.state) return;
    state = job.state;
    foot.replaceChildren(...(on ? [
      lib.settings.bgJobs ? h('button.btn.primary', { onclick: leave }, 'كمّل في الخلفية') : null,
      h('button.btn.ghost', { onclick: () => jobs.stop(job) }, 'إيقاف'),
    ].filter(Boolean) : [h('button.btn.primary', { onclick: () => { leave(); if (job.result && job.result.added && location.hash !== '#/library') go('#/library'); } }, 'تم')]));
  };
  ov.replaceChildren(h('div.imp', h('div.ring', svg, pct), title, cur, st, foot));
  ov.classList.remove('hidden');
  draw();
  off = jobs.on((j) => { if (j === job) draw(); });
  ov._off = leave;
}

export function playAllButtons(getIds, context) {
  return h('div.btn-row',
    btn('play', 'تشغيل', () => { const ids = getIds(); if (ids.length) player.playTracks(ids, 0, { context, shuffle: false }); }, 'primary'),
    btn('shuffle', 'عشوائي', () => { const ids = getIds(); if (ids.length) player.playTracks(ids, -1, { context, shuffle: true }); }));
}

// ---------------------------------------------------------------- radio

export function stationInfoSheet(station, now) {
  sheet(() => {
    const box = h('div.stinfo');
    const draw = (st) => {
      box.innerHTML = '';
      const tags = (st.tags || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8);
      const row = (iconName, label, value) => value ? h('div.st-row', ic(iconName), h('span.muted', label), h('b', String(value))) : null;
      box.append(...[
        h('div.st-head', coverEl({ name: st.name, artUrl: st.favicon }, { eager: true }),
          h('div.grow', h('h3', st.name), h('div.muted', [st.country, st.state].filter(Boolean).join(' · ') || 'راديو'))),
        now && now.song ? h('div.st-now', h('span.live', 'الآن'), h('b', now.song)) : null,
        tags.length ? h('div.chips', { style: { margin: '10px 0 4px', padding: '0', flexWrap: 'wrap' } }, tags.map((t) => h('span.chip', t))) : null,
        h('div.st-rows',
          row('globe', 'اللغة', langName(st.language)),
          row('wave', 'الجودة', [st.codec, st.bitrate ? st.bitrate + ' kbps' : ''].filter(Boolean).join(' · ')),
          row('heart', 'تصويت المستمعين', st.votes),
          row('fire', 'مرات التشغيل', st.clickcount),
          row('check', 'آخر فحص للبث', st.lastcheckok === 1 ? 'شغّال ✓' : st.lastcheckok === 0 ? 'متوقف' : null),
          now && now.listeners ? row('user', 'يستمع الآن', now.listeners) : null),
        st.homepage ? h('div.btn-row', btn('link', 'موقع المحطة', () => window.open(st.homepage, '_blank'), 'primary')) : null,
      ].filter(Boolean));
    };
    draw(station);
    radioApi.stationDetails(station).then(draw);
    return box;
  }, { title: 'معلومات المحطة' });
}

const LANGS = { arabic: 'العربية', english: 'الإنجليزية', french: 'الفرنسية', turkish: 'التركية', spanish: 'الإسبانية', italian: 'الإيطالية', german: 'الألمانية', persian: 'الفارسية', urdu: 'الأردية', kurdish: 'الكردية', berber: 'الأمازيغية', tamazight: 'الأمازيغية' };
function langName(s) {
  return (s || '').split(',').map((x) => LANGS[x.trim().toLowerCase()] || x.trim()).filter(Boolean).join('، ');
}
