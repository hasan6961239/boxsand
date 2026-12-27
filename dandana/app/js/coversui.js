// The screens for pictures: find them for the whole library (the user looks
// them over before anything is saved), and choose one for a single song.
import * as lib from './library.js';
import * as covers from './covers.js';
import * as jobs from './jobs.js';
import { show } from './jobsui.js';
import { canSpell, needsSpelling, spell } from './spell.js';
import { h, plural, toast, sheet, songsCount, spinner } from './util.js';

const pic = (x, cls = '') => { const i = h('img', { alt: '', loading: 'lazy', decoding: 'async', src: x.small || x.big }); const c = h('div.cover' + cls, i); i.onload = () => c.classList.add('has-img'); i.onerror = () => i.remove(); return c; };

const LANE = 'pictures'; // one search at a time
const pics = (n) => plural(n, 'صورة وحدة', 'صورتين', 'صور', 'صورة');

/** Look for the pictures that are missing, behind the screen. Goes on from where it stopped (goOn: without asking). */
export async function coversFlow({ goOn = false } = {}) {
  const old = jobs.find('covers');
  if (old && jobs.active(old)) return show(old);
  if (old && old.state === 'ready' && !goOn) return reviewFound();
  const out = (old && await covers.kept()) || covers.nothing();
  const m = covers.missing();
  if (!m.songs && !m.artists) { if (old) { jobs.drop(old); covers.keep(null); } return toast('كل الأغاني والفنانين عندهم صور ✓'); }
  if (navigator.onLine === false) return toast('ما فيش إنترنت', { error: true });
  show(jobs.start('covers', { title: 'صور الأغاني والفنانين', lane: LANE, run: (job) => find(job, out) }));
}

async function find(job, out) {
  const keep = () => covers.keep(out).catch(() => {});
  const timer = setInterval(keep, 4000);
  const tell = () => { const n = covers.count(out); return { has: n, stats: n ? `لقينا ${pics(n)}` : '' }; };
  let cut = false;
  try {
    await covers.findAll({ out, signal: job.signal, onProgress: (p) => job.tell({ ...p, ...tell() }), onFound: () => job.tell(tell()) });
  } catch (e) { cut = true; console.warn('covers', e); } finally { clearInterval(timer); await keep(); }
  const n = covers.count(out);
  job.tell({ has: n });
  if (cut) return { state: 'paused', note: n ? `النت تقطّع. لقينا ${pics(n)} لين توا` : 'النت تقطّع قبل ما نكمّلو' };
  if (n) return { state: 'ready', note: `لقينا ${pics(n)}، شوفها` };
  await covers.keep(null);
  return job.signal.aborted ? { state: 'gone' } : { state: 'done', note: 'ما لقيناش صور جديدة' };
}

/** The pictures found so far: the user looks them over before anything is saved. */
export async function reviewFound() {
  const found = await covers.kept();
  if (found && covers.count(found)) return review(found);
  const old = jobs.find('covers');
  if (old) jobs.drop(old);
  covers.keep(null);
  toast('كل الأغاني اللي لقينالها صور عندها صور توا ✓');
}

/** Save the chosen pictures behind the screen (without `pick`: those left from last time). */
export async function savePictures(pick) {
  if (pick) await covers.keepPick(pick); else pick = await covers.keptPick();
  const old = jobs.find('coversSave');
  if (!pick || !covers.count(pick)) { if (old) jobs.drop(old); return; }
  const job = jobs.start('coversSave', { title: 'حفظ الصور', run: async (j) => {
    const all = covers.count(pick);
    const n = await covers.save(pick, (done, total, text) => j.tell({ done, total, text }), j.signal);
    if (!n && !j.signal.aborted) return { state: 'paused', note: 'ما انحفظ شي. تأكد من الإنترنت' };
    await covers.keepPick(null);
    return { state: 'done', note: `انحفظت ${pics(n)} ✓${n < all && !j.signal.aborted ? ` · ${all - n} ما نزلتش` : ''}` };
  } });
  if (lib.settings.bgJobs) toast('نحفظو في الصور، وانت كمّل عادي'); else show(job);
}

function review(found) {
  sheet((close) => {
    const item = (x, title, sub, on, round) => {
      const cb = h('input', { type: 'checkbox', checked: on });
      return { x, cb, el: h('label.fixrow.cov', cb, pic(x.found, round ? '.round' : ''), h('div.grow', h('div.now.ellipsis', title), h('div.was.ellipsis', sub))) };
    };
    const songs = found.songs.map((x) => item(x, x.t.title || x.t.fileName, x.face ? 'صورة الفنان' : [x.found.title, x.found.artist].filter(Boolean).join(' — '), x.sure));
    const arts = found.artists.map((x) => item(x, x.a.name, x.found.name || '', true, true));
    const maybe = songs.filter((r) => !r.x.sure), sure = songs.filter((r) => r.x.sure);
    const all = [...arts, ...songs];
    const label = h('span');
    const upd = () => { label.textContent = `احفظ (${all.filter((r) => r.cb.checked).length})`; };
    all.forEach((r) => r.cb.addEventListener('change', upd));
    upd();
    const part = (name, rows) => (rows.length ? [h('div.fixhead', h('b', name), h('button.chip', { onclick: () => { const on = !rows.every((r) => r.cb.checked); rows.forEach((r) => { r.cb.checked = on; }); upd(); } }, 'الكل')), ...rows.map((r) => r.el)] : []);
    const pick = (rows) => rows.filter((r) => r.cb.checked).map((r) => r.x);
    const saveBtn = h('button.btn.primary.wide', { onclick: () => {
      const chosen = { songs: pick(songs), artists: pick(arts) };
      const job = jobs.find('covers');
      if (job) jobs.drop(job);
      covers.keep(null);
      close();
      savePictures(chosen);
    } }, label);
    return h('div',
      found.none > 0 ? h('p.muted', { style: { fontSize: '13px', margin: '0 0 8px' } }, `${songsCount(found.none)} ما لقينالهاش صورة`) : null,
      h('div.fixlist', ...part('مش متأكدين، شوفها انت', maybe), ...part('الفنانين', arts), ...part('الأغاني', sure)),
      h('div.row.gap', { style: { marginTop: '12px' } }, saveBtn, h('button.btn.ghost.wide', { onclick: close }, 'بعدين')));
  }, { title: 'هذي الصور اللي لقيناها', cls: 'tall' });
}

/** Pictures found for one song; onPick(art id) when the user taps one. */
export function chooseCover(t, onPick) {
  sheet((close) => {
    const box = h('div', spinner());
    (async () => {
      let list = [];
      try {
        list = await covers.choices(t);
        // nothing sure under the written name: try the other spelling too
        if (!list.some((x) => x.score >= 2) && canSpell() && t.id && lib.tracks.has(t.id) && needsSpelling(t)) {
          await spell([t]).catch(() => {});
          if (lib.altOf(t)) list = await covers.choices(t);
        }
      } catch { box.replaceChildren(h('p.muted', 'ما قدرناش نوصلو للإنترنت')); return; }
      if (!list.length) { box.replaceChildren(h('p.muted', 'ما لقيناش صور لهذا الاسم. جرّب تصلّح اسم الأغنية أو الفنان.')); return; }
      box.replaceChildren(h('div.grid.covs', list.slice(0, 12).map((x) => h('button.covpick', { onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { const id = await covers.store(x.big); if (!id) throw new Error('الصورة ما نزلتش'); close(); onPick(id); } catch { b.disabled = false; toast('الصورة ما نزلتش', { error: true }); }
      } }, pic(x), h('b.ellipsis', x.title), h('small.ellipsis', x.artist)))));
    })();
    return box;
  }, { title: 'اختار صورة', cls: 'tall' });
}
