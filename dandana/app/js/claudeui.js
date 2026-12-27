// The screens for the Claude features: tidy names (review before saving),
// a playlist from a sentence, and translating / explaining lyrics.
import * as lib from './library.js';
import * as claude from './claude.js';
import { h, ic, toast, sheet, actionSheet, confirmDialog, promptDialog, songsCount } from './util.js';

const go = (hash) => { location.hash = hash; };

export function needKey() {
  toast('هذي الميزة تحتاج مفتاح Claude', { action: { label: 'الإعدادات', fn: () => go('#/settings/keys') }, ms: 5000 });
}

/** A "working…" sheet. Closing it cancels the request. */
function busy(title, text) {
  const ctrl = new AbortController();
  let finished = false;
  const status = h('p', text);
  const close = sheet(h('div.empty', h('div.spinner'), h('h3', title), status, h('p.muted.claude-by', 'بواسطة Claude')), {
    title: 'Claude', onClose: () => { if (!finished) ctrl.abort(); },
  });
  return {
    signal: ctrl.signal,
    status: (s) => { status.textContent = s; },
    done: () => { finished = true; close(); },
  };
}

// ---------------------------------------------------------------- names

/** Claude proposes better names for these songs (all when no ids); the user picks what to save. */
export async function fixNamesFlow(ids) {
  if (!claude.hasClaude()) return needKey();
  const list = (ids || [...lib.tracks.keys()]).map((id) => lib.tracks.get(id)).filter(Boolean);
  if (!list.length) return toast('ما فيش أغاني');
  const ok = await confirmDialog(`Claude يراجع أسماء ${songsCount(list.length)} ويقترح تصحيحات (يشيل «Official Video» وأسماء القنوات، ويطلّع اسم الفنان من العنوان…). ما يتغير شي إلا اللي تختاره انت.`, { ok: 'ابدأ', title: 'رتّب الأسماء' });
  if (!ok) return;
  const b = busy('Claude يراجع الأسماء', `0 من ${list.length}`);
  let fixes;
  try {
    fixes = await claude.suggestNames(list, { signal: b.signal, onProgress: (n, total) => b.status(`${n} من ${total}`) });
  } catch (e) {
    b.done();
    if (!e.aborted) toast(e.message, { error: true, ms: 6000 });
    return;
  }
  b.done();
  if (!fixes.length) return toast('الأسماء كلها مرتبة ✓');
  reviewNames(fixes);
}

function reviewNames(fixes) {
  sheet((close) => {
    const rows = fixes.map((f) => {
      const cb = h('input', { type: 'checkbox', checked: true });
      const was = [f.t.title, f.t.artist, f.t.album].filter(Boolean).join(' — ');
      const now = [f.title, f.artist, f.album].filter(Boolean).join(' — ');
      return { f, cb, el: h('label.fixrow', cb, h('div.grow', h('div.was', was || f.t.fileName || '—'), h('div.now', now))) };
    });
    const count = h('span');
    const upd = () => { count.textContent = `احفظ (${rows.filter((r) => r.cb.checked).length})`; };
    rows.forEach((r) => r.cb.addEventListener('change', upd));
    upd();
    const all = h('button.chip', { onclick: () => { const on = !rows.every((r) => r.cb.checked); rows.forEach((r) => { r.cb.checked = on; }); upd(); } }, 'الكل');
    return h('div',
      h('div.row', { style: { justifyContent: 'space-between', marginBottom: '8px' } },
        h('span.muted', { style: { fontSize: '13px' } }, `${songsCount(fixes.length)} فيها تصحيح`), all),
      h('div.fixlist', rows.map((r) => r.el)),
      h('div.row.gap', { style: { marginTop: '12px' } },
        h('button.btn.primary.wide', {
          onclick: async () => {
            const pick = rows.filter((r) => r.cb.checked).map((r) => r.f);
            close();
            for (let i = 0; i < pick.length; i++) {
              const f = pick[i];
              await lib.updateTrack(f.t.id, { title: f.title, artist: f.artist, album: f.album }, { silent: i < pick.length - 1 });
            }
            if (pick.length) toast(`اتصلّحت ${songsCount(pick.length)} ✓`);
          },
        }, count),
        h('button.btn.ghost.wide', { onclick: close }, 'إلغاء')));
  }, { title: 'تصحيحات Claude', cls: 'tall' });
}

// ---------------------------------------------------------------- playlist from a sentence

export async function textPlaylistFlow() {
  if (!claude.hasClaude()) return needKey();
  if (!lib.tracks.size) return toast('أضف أغاني لمكتبتك أولاً');
  const req = await promptDialog('قائمة بالكلام ✨', { placeholder: 'مثلاً: أغاني هادية للسواقة بالليل', ok: 'سوّي القائمة' });
  if (!req) return;
  const b = busy('Claude يختار من أغانيك', `«${req}»`);
  let r;
  try {
    r = await claude.playlistFrom(req, { signal: b.signal });
  } catch (e) {
    b.done();
    if (!e.aborted) toast(e.message, { error: true, ms: 6000 });
    return;
  }
  b.done();
  if (!r.ids.length) return toast(r.note || 'ما لقيت أغاني تناسب هذا الطلب', { ms: 5000 });
  const pl = await lib.createPlaylist(r.name || req, r.ids);
  go('#/playlist/' + pl.id);
  toast(r.note || `${songsCount(r.ids.length)} ✓`, { ms: 5000 });
}

// ---------------------------------------------------------------- lyrics

const arabicShare = (s) => {
  const letters = (s.match(/\p{L}/gu) || []).length;
  return letters ? (s.match(/[؀-ۿ]/g) || []).length / letters : 0;
};

/** Translate / explain menu for the lyrics on screen. */
export function lyricsMenu(meta, lyrics) {
  if (!claude.hasClaude()) return needKey();
  const isArabic = arabicShare(lyrics) > 0.5;
  actionSheet([
    isArabic ? null : { icon: 'globe', label: 'ترجم للعربية', fn: () => answerSheet('الترجمة', (o) => claude.translateLyrics(meta, lyrics, 'ar', o)) },
    { icon: 'globe', label: 'Translate to English', fn: () => answerSheet('Translation', (o) => claude.translateLyrics(meta, lyrics, 'en', o)) },
    { icon: 'info', label: 'اشرح معنى الأغنية', fn: () => answerSheet('معنى الأغنية', (o) => claude.explainLyrics(meta, lyrics, o)) },
  ], { title: 'Claude والكلمات' });
}

/** A sheet that fills in as Claude writes. Closing it stops the request. */
function answerSheet(title, run) {
  const ctrl = new AbortController();
  let finished = false;
  const out = h('div.claude-out', { dir: 'auto' }, h('div.spinner'));
  sheet(h('div', out, h('p.muted.claude-by', 'بواسطة Claude')), { title, cls: 'tall', onClose: () => { if (!finished) ctrl.abort(); } });
  run({ signal: ctrl.signal, onText: (t) => { out.textContent = t; } })
    .then((t) => { finished = true; out.textContent = t || '—'; })
    .catch((e) => {
      finished = true;
      if (e.aborted) return;
      out.innerHTML = '';
      out.append(h('div.empty', ic('info'), h('p', e.message)));
    });
}
