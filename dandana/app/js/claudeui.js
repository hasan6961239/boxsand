// The screens for the Claude features: tidy names (review before saving),
// a playlist from a sentence, and translating / explaining lyrics.
import * as lib from './library.js';
import * as claude from './claude.js';
import * as db from './db.js';
import * as jobs from './jobs.js';
import { show } from './jobsui.js';
import { h, ic, plural, toast, sheet, actionSheet, confirmDialog, promptDialog, songsCount, spinner } from './util.js';

const go = (hash) => { location.hash = hash; };

export function needKey() {
  toast('هذي الميزة تحتاج مفتاح Claude', { action: { label: 'الإعدادات', fn: () => go('#/settings/keys') }, ms: 5000 });
}

/** A "working…" sheet. Closing it cancels the request. */
function busy(title, text) {
  const ctrl = new AbortController();
  let finished = false;
  const status = h('p', text);
  const close = sheet(h('div.empty', spinner(), h('h3', title), status, h('p.muted.claude-by', 'بواسطة Claude')), {
    title: 'Claude', onClose: () => { if (!finished) ctrl.abort(); },
  });
  return {
    signal: ctrl.signal,
    status: (s) => { status.textContent = s; },
    done: () => { finished = true; close(); },
  };
}

// ---------------------------------------------------------------- names

const FOUND = 'namesFound'; // {ids: the songs asked about, seen: [], fixes: [{id, was, title, artist, album}]}, kept while the work goes on
const found = async () => {
  const k = await db.kvGet(FOUND, null);
  // songs deleted or renamed meanwhile are left out
  return k && { ...k, fixes: k.fixes.map((f) => ({ ...f, t: lib.tracks.get(f.id) })).filter((f) => f.t && lib.nameKey(f.t) === f.was) };
};
export const forgetNames = () => db.kvSet(FOUND, null);
const fixCount = (n) => plural(n, 'تصحيح واحد', 'تصحيحين', 'تصحيحات', 'تصحيح');

/** Claude proposes better names for these songs (all when no ids), behind the screen; the user picks what to save. */
export async function fixNamesFlow(ids, { goOn = false } = {}) {
  if (!claude.hasClaude()) return needKey();
  const old = jobs.find('names');
  if (old && jobs.active(old)) return show(old);
  if (old && old.state === 'ready' && !goOn) return reviewFound();
  let keep = old && goOn ? await db.kvGet(FOUND, null) : null;
  const list = (keep ? keep.ids : ids || [...lib.tracks.keys()]).map((id) => lib.tracks.get(id)).filter(Boolean);
  if (!list.length) return toast('ما فيش أغاني');
  if (!keep) {
    const ok = await confirmDialog(`Claude يراجع أسماء ${songsCount(list.length)} ويقترح تصحيحات (يشيل «Official Video» وأسماء القنوات، ويطلّع اسم الفنان من العنوان…). ما يتغير شي إلا اللي تختاره انت.`, { ok: 'ابدأ', title: 'رتّب الأسماء' });
    if (!ok) return;
    keep = { ids: list.map((t) => t.id), seen: [], fixes: [] };
  }
  const seen = new Set(keep.seen), todo = list.filter((t) => !seen.has(t.id)), before = list.length - todo.length;
  show(jobs.start('names', { title: 'ترتيب الأسماء', run: async (job) => {
    const tell = (n) => job.tell({ done: before + n, total: list.length, text: 'Claude يراجع الأسماء', has: keep.fixes.length, stats: keep.fixes.length ? `لقينا ${fixCount(keep.fixes.length)}` : '' });
    tell(0);
    let err = null;
    try {
      await claude.suggestNames(todo, { signal: job.signal, bg: true, onProgress: (n) => tell(n), onPart: (part, fixes) => {
        keep.seen.push(...part.map((t) => t.id));
        keep.fixes.push(...fixes.map((f) => ({ id: f.t.id, was: lib.nameKey(f.t), title: f.title, artist: f.artist, album: f.album })));
        db.kvSet(FOUND, keep);
      } });
    } catch (e) { if (!e.aborted) err = e; }
    const n = keep.fixes.length;
    if (err) return { state: 'paused', note: err.message };
    if (n) return { state: 'ready', note: `لقينا ${fixCount(n)}، شوفها` };
    forgetNames();
    return job.signal.aborted ? { state: 'gone' } : { state: 'done', note: 'الأسماء كلها مرتبة ✓' };
  } }));
}

/** The fixes found so far. */
export async function reviewFound() {
  const k = await found();
  if (k && k.fixes.length) return reviewNames(k.fixes);
  namesDone();
  toast('الأسماء كلها مرتبة ✓');
}
function namesDone() {
  const j = jobs.find('names');
  if (j) jobs.drop(j);
  forgetNames();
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
            namesDone();
            close();
            for (let i = 0; i < pick.length; i++) {
              const f = pick[i];
              await lib.updateTrack(f.t.id, { title: f.title, artist: f.artist, album: f.album }, { silent: i < pick.length - 1 });
            }
            if (pick.length) toast(`اتصلّحت ${songsCount(pick.length)} ✓`);
          },
        }, count),
        h('button.btn.ghost.wide', { onclick: close }, 'بعدين')));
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
  const out = h('div.claude-out', { dir: 'auto' }, spinner());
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
