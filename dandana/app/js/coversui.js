// The screens for pictures: find them for the whole library (the user looks
// them over before anything is saved), and choose one for a single song.
import * as lib from './library.js';
import * as covers from './covers.js';
import { canSpell, needsSpelling, spell } from './spell.js';
import { h, toast, sheet, songsCount, spinner } from './util.js';

const pic = (x, cls = '') => { const i = h('img', { alt: '', loading: 'lazy', decoding: 'async', src: x.small || x.big }); const c = h('div.cover' + cls, i); i.onload = () => c.classList.add('has-img'); i.onerror = () => i.remove(); return c; };

export async function coversFlow() {
  const m = covers.missing();
  if (!m.songs && !m.artists) return toast('كل الأغاني والفنانين عندهم صور ✓');
  if (navigator.onLine === false) return toast('ما فيش إنترنت', { error: true });
  const ctl = new AbortController();
  let finished = false;
  const bar = h('div.bar', h('i')), count = h('p', { style: { fontWeight: '700' } }, ''), line = h('p.muted.ellipsis', { style: { fontSize: '13px', minHeight: '20px' } }, 'يبدأ…');
  const close = sheet(() => h('div.dialog', count, bar, line, h('button.btn.wide', { onclick: () => ctl.abort() }, 'يكفي، وريني اللي لقيته')), { title: 'صور الأغاني والفنانين', onClose: () => { if (!finished) { finished = true; ctl.abort(); } } });
  let found = null;
  try {
    found = await covers.findAll({ signal: ctl.signal, onProgress: ({ done, total, text }) => {
      bar.firstChild.style.width = (total ? (done / total) * 100 : 100) + '%';
      count.textContent = `${done} من ${total}`;
      line.textContent = text || '…';
    } });
  } catch {
    if (!finished) { finished = true; close(); }
    return toast('الاتصال مقطوع — جرّب مرة ثانية', { error: true });
  }
  if (finished) return; // closed by the user
  finished = true; close();
  if (!found.songs.length && !found.artists.length) return toast('ما لقيناش صور جديدة');
  review(found);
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
    const saveBtn = h('button.btn.primary.wide', { onclick: async () => {
      saveBtn.disabled = true;
      const pick = (rows) => rows.filter((r) => r.cb.checked).map((r) => r.x);
      const n = await covers.save({ songs: pick(songs), artists: pick(arts) }, (d, t) => { label.textContent = `${d} من ${t}`; });
      close();
      toast(n ? `انحفظت ${n} صورة ✓` : 'ما انحفظ شي — تأكد من الإنترنت', { error: !n });
    } }, label);
    return h('div',
      found.none > 0 ? h('p.muted', { style: { fontSize: '13px', margin: '0 0 8px' } }, `${songsCount(found.none)} ما لقينالهاش صورة`) : null,
      h('div.fixlist', ...part('مش متأكدين، شوفها انت', maybe), ...part('الفنانين', arts), ...part('الأغاني', sure)),
      h('div.row.gap', { style: { marginTop: '12px' } }, saveBtn, h('button.btn.ghost.wide', { onclick: close }, 'إلغاء')));
  }, { title: 'هذي الصور اللي لقيناها', cls: 'tall' });
}

/** Pictures found for one song; onPick(art id) when the user taps one. */
export function chooseCover(t, onPick) {
  sheet((close) => {
    const box = h('div', spinner());
    (async () => {
      let list = [];
      try {
        if (canSpell() && t.id && lib.tracks.has(t.id) && needsSpelling(t)) await spell([t]).catch(() => {});
        list = await covers.choices(t);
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
