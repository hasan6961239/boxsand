// The settings: a short list of sections, a page for each, and «خيارات المطوّر»
// with a switch for every feature (features.js).
import * as lib from './library.js';
import * as db from './db.js';
import * as ytapi from './ytapi.js';
import * as themes from './themes.js';
import * as ai from './ailyrics.js';
import * as native from './native.js';
import * as backup from './backup.js';
import * as prep from './lyricsprep.js';
import * as claude from './claude.js';
import * as covers from './covers.js';
import * as occasions from './occasions.js';
import { GROUPS, all, feature } from './features.js';
import { ICONS, thumb } from './appicons.js';
import * as jobs from './jobs.js';
import { show } from './jobsui.js';
import { fixNamesFlow } from './claudeui.js';
import { VERSION } from './version.js';
import { player } from './player.js';
import { runRestore, restoreAgain, go } from './ui.js';
import { page, head } from './views.js';
import { h, ic, btn, iconBtn, toast, sheet, actionSheet, confirmDialog, emptyState, debounce, fmtBytes, songsCount, norm, spinner } from './util.js';

const PAGES = [
  ['car', 'السيارة', 'أزرار السيارة، الفويس، الودجت', 'radio', carPage],
  ['play', 'التشغيل', 'الفيديو، العشوائي، المشغّل', 'play', playPage],
  ['lyrics', 'الكلمات والترجمة', 'تتجهز وحدها، وتترجم', 'mic', lyricsPage],
  ['songs', 'أغانيك', 'المجلد، النسخة، الأسماء، المساحة', 'folder', songsPage],
  ['download', 'التنزيل', 'الجودة وطرق التنزيل', 'download', downloadPage],
  ['look', 'الشكل', 'الثيمات، الحركات، المناسبات، الأيقونة', 'palette', lookPage],
  ['keys', 'المفاتيح', 'يوتيوب، Gemini، Groq، Claude', 'key', keysPage],
  ['dev', 'خيارات المطوّر', 'شغّل واطفي أي ميزة', 'sliders', devPage],
  ['about', 'حول دندنة', `الإصدار ${VERSION}`, 'info', aboutPage],
];

export function settings(root, id) {
  const p = page(root);
  const s = id && PAGES.find((x) => x[0] === id);
  if (!s) {
    p.append(head('الإعدادات', { back: '#/home' }), h('div.set-group', PAGES.map(([k, name, sub, icon]) =>
      h('a.set-row', { href: '#/settings/' + k }, ic(icon), h('div.lbl', h('b', name), h('small', sub)), ic('chevL')))));
    return null;
  }
  p.append(head(s[1], { back: '#/settings' }));
  return s[4](p) || null;
}

// ---------------------------------------------------------------- rows

const group = (title, ...rows) => [title ? h('div.set-title', title) : null, h('div.set-group', ...rows)].filter(Boolean);
const line = (icon, label, sub, onclick, cls) => h('button.set-row' + (cls ? '.' + cls : ''), { style: { width: '100%', textAlign: 'start' }, onclick },
  ic(icon), h('div.lbl', h('b', label), sub ? h('small', sub) : null));
const here = (f) => (!f.ios || native.isIOS) && (!f.native || native.isNative);

/** The switch (or the choice) of one feature. */
function row(key, { fresh } = {}) {
  const f = feature(key), S = lib.settings;
  if (!here(f)) return null;
  /** Hidden while the switch it belongs to (or the one above that) is off. */
  const tied = (el) => {
    if (!f.needs) return el;
    const show = () => { let ok = true; for (let k = f.needs; k; k = (feature(k) || {}).needs) ok = ok && !!lib.settings[k]; el.hidden = !ok; };
    show();
    const off = lib.on('settings', () => (el._shown && !document.contains(el) ? off() : show()));
    requestAnimationFrame(() => { el._shown = document.contains(el); });
    return el;
  };
  const text = h('div.lbl', h('b', f.label, fresh ? ' ' : null, fresh ? h('span.badge-new', 'جديد') : null), f.sub ? h('small', f.sub) : null);
  if (f.opts) {
    const now = () => (f.opts.find((o) => o[0] === S[key]) || f.opts[0])[1];
    const val = h('span.muted.set-val', now());
    return h('button.set-row', { 'data-key': key, style: { width: '100%', textAlign: 'start' }, onclick: () => actionSheet(f.opts.map(([v, l]) => ({
      icon: v === S[key] ? 'check' : f.group.icon, label: l, fn: async () => { await lib.setSetting(key, v); val.textContent = now(); },
    })), { title: f.label }) }, ic(f.group.icon), text, val);
  }
  if (f.range) {
    const [from, to, unit] = f.range;
    const val = h('span.muted.set-val', `${S[key]} ${unit}`);
    const bar = h('input', { type: 'range', min: from, max: to, step: 1, value: S[key], 'aria-label': f.label });
    bar.addEventListener('input', () => { val.textContent = `${bar.value} ${unit}`; });
    bar.addEventListener('change', () => lib.setSetting(key, +bar.value));
    return tied(h('div.set-row.ranged', { 'data-key': key }, h('div.set-top', text, val), bar));
  }
  const input = h('input', { type: 'checkbox', checked: !!S[key] });
  input.addEventListener('change', () => lib.setSetting(key, input.checked));
  return tied(h('label.set-row', { 'data-key': key }, text, h('span.switch', input, h('i'))));
}

// ---------------------------------------------------------------- pages

function carPage(p) {
  p.append(...group(null, row('carButtons'), row('voiceFirst'), row('quietVoice'), row('carLyrics'), row('carWidget'), row('widgetLyrics')));
  if (native.isIOS) p.append(h('p.set-note', 'الودجت: إعدادات الآيفون ← عام ← CarPlay ← سيارتك ← «الأدوات» ← دندنة. يبي iOS 26 أو أحدث.'));
}

function playPage(p) {
  p.append(...group(null, ...['resumeLast', 'crossfade', 'crossfadeSec', 'videoMode', 'bgAudio', 'sponsorSkip', 'mixNew'].map((k) => row(k))));
}

function lyricsPage(p) {
  const left = prep.notReady().length;
  const start = left || jobs.find('lyrics') ? btn(null, 'ابدأ', lyricsFlow, 'sm primary') : null;
  p.append(...group(null,
    follow(h('div.set-row', ic('library'), h('div.lbl', h('b', 'جهّز كل المكتبة'), h('small')), start), 'lyrics',
      () => { const n = prep.notReady().length; return n ? `${songsCount(n)} ناقصة كلمات أو ترجمة` : 'كل الأغاني جاهزة ✓'; }, start),
    row('bgJobs')));
  p.append(...group(null, ...['lyrLang', 'aiAuto', 'trAuto', 'bothNames', 'aiProvider'].map((k) => row(k))));
  if (!ai.hasAI()) p.append(h('p.set-note', 'باش دندنة تسمع الأغنية وتكتب كلماتها تحتاج مفتاح Gemini أو Groq. ', h('a', { href: '#/settings/keys' }, 'المفاتيح')));
}

function songsPage(p) {
  if (native.isNative) {
    p.append(...group(null,
      line('folder', 'افحص مجلد دندنة الآن', native.isAndroid ? 'يضيف اللي نسخته من الكمبيوتر' : 'الملفات ← على الـiPhone ← دندنة', async () => { (await import('./main.js')).checkInbox(true); }),
      row('autoInbox')));
    if (backup.canPick) p.append(...group('نسخة دائمة من أغانيك', backupRow()));
  }
  const without = () => {
    const m = covers.missing();
    return m.songs || m.artists ? [m.songs ? `${songsCount(m.songs)} بلا صورة` : '', m.artists ? `${m.artists} فنان بلا صورة` : ''].filter(Boolean).join('، ') : 'كلها عندها صور ✓';
  };
  p.append(...group('الصور',
    follow(line('image', 'صور الأغاني والفنانين', ' ', async () => { (await import('./coversui.js')).coversFlow(); }), 'covers', without),
    row('autoArt')));
  p.append(...group('الأسماء',
    claude.hasClaude() && lib.settings.aiNames ? follow(line('sparkle', 'رتّب أسماء المكتبة', ' ', () => fixNamesFlow()), 'names', () => 'Claude يقترح، وانت تختار') : null,
    line('edit', 'صلّح الأسماء المشوّهة', 'اللي تظهر برموز مثل ÚãÑæ', async () => {
      const n = await lib.repairNames();
      lib.emit('tracks');
      toast(n ? `صلّحنا أسماء ${n} أغنية ✓` : 'كل الأسماء سليمة ✓');
    })));

  const st = lib.stats();
  const meter = h('div.meter', h('i', { style: { width: '0%' } }));
  const used = h('small', `${songsCount(st.count)} · ${fmtBytes(st.size)}`);
  const fill = (part, text) => { meter.firstChild.style.width = Math.min(100, part * 100).toFixed(1) + '%'; used.textContent = text; };
  if (native.isNative) {
    native.Files.info().then((i) => { if (i.free) fill(st.size / (st.size + i.free), `${songsCount(st.count)} · ${fmtBytes(st.size)} · باقي ${fmtBytes(i.free)}`); }).catch(() => {});
  } else if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then((e) => { if (e.quota) fill(e.usage / e.quota, `${songsCount(st.count)} · مستخدم ${fmtBytes(e.usage)} من ${fmtBytes(e.quota)}`); });
  }
  const safe = h('small', 'غير مدعوم في هذا المتصفح');
  const tellSafe = (v) => { safe.textContent = v ? 'محمي ✓' : 'مش محمي — اضغط للطلب'; };
  if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(tellSafe);
  p.append(...group('المساحة',
    h('div.set-pad', meter, used),
    native.isNative ? null : h('button.set-row', { style: { width: '100%', textAlign: 'start' }, onclick: async () => {
      if (navigator.storage && navigator.storage.persist) tellSafe(await navigator.storage.persist());
    } }, ic('check'), h('div.lbl', h('b', 'حماية الأغاني من الحذف'), safe))));

  p.append(...group('القوائم والمفضلة',
    line('share', 'احفظ نسخة', 'بدون ملفات الأغاني', exportBackup),
    line('upload', 'رجّع نسخة', null, importBackup)));
  p.append(...group(null, line('trash', 'احذف كل المكتبة', null, async () => {
    if (!(await confirmDialog('تحذف كل الأغاني والقوائم من التطبيق؟ لا يمكن التراجع.', { ok: 'احذف الكل', danger: true }))) return;
    player.pause();
    await lib.deleteTracks(lib.list().map((t) => t.id));
    for (const pl of [...lib.playlists.values()]) await lib.deletePlaylist(pl.id);
    await db.clear('history');
    toast('تم حذف المكتبة');
  }, 'danger')));
}

function downloadPage(p) {
  p.append(...group(null, row('audioFormat'), row('videoQuality'), row('dlPhone')));
}

function lookPage(p) {
  p.append(h('div.set-group', h('div.set-pad', themes.picker())));
  const rows = (id) => GROUPS.find((g) => g.id === id).items.map((f) => row(f.key));
  p.append(...group('التحية والمناسبات', row('homeHello'), row('helloArt'), ...rows('occasions'), occasionTry()));
  p.append(...group('الحركات', ...rows('motion')));
  if (native.isIOS) p.append(...group('أيقونة التطبيق', iconPicker()));
}

/** See an occasion before its day comes. */
function occasionTry() {
  const chips = occasions.LIST.map((o) => h('button.chip' + (occasions.trying() === o.id ? '.on' : ''), { 'data-occ': o.id, onclick: () => {
    const now = occasions.tryOut(o.id);
    for (const c of chips) c.classList.toggle('on', c.dataset.occ === now);
    if (now) go('#/home');
  } }, o.name));
  return h('div.set-pad', h('p.muted', { style: { fontSize: '12.5px', margin: '0 0 10px' } }, 'شوف شكل أي مناسبة توا. ترجع وحدها لما تسكّر التطبيق، أو اضغطها مرة ثانية.'), h('div.chips.wrap', chips));
}

/** The app's icon on the Home Screen. iOS shows its own message after each change. */
function iconPicker() {
  const box = h('div.set-pad.icons-pick', spinner());
  (async () => {
    let now = '', inside = [];
    try { ({ name: now, names: inside } = await native.Files.getIcon()); } catch { /* an older app */ }
    if (!inside || !inside.length) { box.replaceChildren(h('p.muted', 'تغيير الأيقونة مش متاح في هذي النسخة')); return; }
    const tile = (id, name) => h('button.icon-tile' + (id === now ? '.on' : ''), { 'data-icon': id, 'aria-label': name, 'aria-pressed': String(id === now), onclick: async () => {
      if (id === now) return;
      try { await native.Files.setIcon({ name: id }); } catch (e) { toast('الأيقونة ما تبدّلتش: ' + e.message, { error: true }); return; }
      now = id;
      for (const b of box.querySelectorAll('.icon-tile')) { const on = b.dataset.icon === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    } }, h('img', { src: thumb(id), alt: '', loading: 'lazy', decoding: 'async' }), h('small', name));
    box.replaceChildren(
      h('div.icon-grid', tile('', 'الأصلية')),
      ...ICONS.flatMap((c) => { const has = c.icons.filter(([id]) => inside.includes(id)); return has.length ? [h('b.icon-cat', c.name), h('div.icon-grid', has.map(([id, name]) => tile(id, name)))] : []; }));
  })();
  return box;
}

/** Four keys, one button. A key that came with the app is never shown. */
function keysPage(p) {
  const list = [
    { k: 'ytKey', name: 'يوتيوب', use: 'البحث والريلز', ph: 'AIza…', clean: ytapi.cleanKey, shape: ytapi.keyShapeProblem, test: async () => { await ytapi.test(); return 'يشتغل ✓'; } },
    { k: 'geminiKey', name: 'Gemini', use: 'يسمع الأغنية ويكتب كلماتها', ph: 'AIza…', clean: ytapi.cleanKey, test: async () => { await ai.testKey('gemini'); return 'يشتغل ✓'; } },
    { k: 'groqKey', name: 'Groq', use: 'بديل Gemini للكلمات', ph: 'gsk_…', clean: (s) => s.replace(/\s+/g, ''), test: async () => { await ai.testKey('groq'); return 'يشتغل ✓'; } },
    { k: 'claudeKey', name: 'Claude', use: 'الترجمة وترتيب الأسماء', ph: 'sk-ant-…', clean: claude.cleanKey, test: async () => { await claude.testKey(); return 'يشتغل ✓'; } },
  ];
  const checks = list.map((x) => {
    const inbuilt = lib.isBuiltin(x.k);
    const input = h('input.input.ltr', { value: lib.settings[x.k], placeholder: inbuilt ? 'جاهز مع التطبيق' : x.ph, type: 'password', autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: false, 'data-key': x.k });
    const dot = h('span.status-dot'), status = h('small.muted', '');
    const say = (cls, text) => { dot.className = 'status-dot ' + cls; status.textContent = text; };
    const check = async () => {
      input.value = x.clean(input.value);
      if (input.value !== lib.settings[x.k]) await lib.setSetting(x.k, input.value);
      if (!lib.key(x.k)) return say('', 'مش مضاف');
      const bad = x.shape && x.shape(lib.key(x.k));
      if (bad) return say('bad', bad);
      say('', 'يختبر…');
      try { const t = await x.test(); say('ok', lib.isBuiltin(x.k) ? 'جاهز مع التطبيق ✓' : t); } catch (e) { say('bad', e.message); }
      return null;
    };
    say(lib.key(x.k) ? 'ok' : '', !lib.key(x.k) ? 'مش مضاف' : inbuilt ? 'جاهز مع التطبيق ✓' : 'محفوظ');
    p.append(h('div.set-group', h('div.set-pad', h('div.row', { style: { justifyContent: 'space-between', gap: '10px', marginBottom: '8px' } }, h('b', x.name), h('small.muted', x.use)), input,
      h('div.row.gap', { style: { marginTop: '8px' } }, dot, status))));
    return check;
  });
  const save = btn('check', 'احفظ واختبر', async () => { save.disabled = true; await Promise.all(checks.map((c) => c())); save.disabled = false; }, 'primary wide');
  p.append(h('div.btn-row', save), h('p.set-note', 'المفاتيح تتحفظ في جهازك بس، وما تدخلش في أي نسخة. ', h('a', { href: '#/guide' }, 'من وين نجيبهم؟')));
}

/** Every feature with its switch, a search, and the way back to how it came. */
function devPage(p) {
  const q = h('input', { type: 'search', placeholder: 'دوّر على ميزة', enterkeyhint: 'search' });
  const box = h('div');
  const draw = () => {
    box.innerHTML = '';
    const want = norm(q.value);
    const hit = (f, g) => !want || norm(`${f.label} ${f.sub || ''} ${g.name}`).includes(want);
    const fresh = all().filter((f) => f.since === VERSION && here(f));
    if (!want && fresh.length && fresh.length < all().length / 2) box.append(...group('الجديد في هذي النسخة', ...fresh.map((f) => row(f.key, { fresh: true }))));
    let n = 0;
    for (const g of GROUPS) {
      const rows = g.items.filter((f) => here(f) && hit(f, g)).map((f) => row(f.key, { fresh: feature(f.key).since === VERSION }));
      if (rows.length) box.append(...group(g.name, ...rows));
      n += rows.length;
    }
    if (!n) box.append(emptyState('search', 'لا نتائج', `ما فيش ميزة اسمها «${q.value}»`));
  };
  q.addEventListener('input', debounce(draw, 150));
  p.append(h('div.search', ic('search'), q, iconBtn('close', () => { q.value = ''; draw(); }, 'مسح', 'sm clear')), box,
    h('div.btn-row', btn('refresh', 'رجّع الافتراضي', async () => {
      if (!(await confirmDialog('ترجّع كل المفاتيح في هذي الصفحة زي ما جت مع التطبيق؟ أغانيك ومفاتيحك ما تتأثرش.', { ok: 'رجّعها' }))) return;
      for (const f of all()) if (lib.settings[f.key] !== lib.DEFAULTS[f.key]) await lib.setSetting(f.key, lib.DEFAULTS[f.key]);
      draw();
      toast('رجعت زي ما كانت ✓');
    })));
  draw();
}

function aboutPage(p) {
  p.append(...group(null,
    h('a.set-row', { href: '#/guide' }, ic('info'), h('div.lbl', h('b', 'دليل الاستخدام')), ic('chevL')),
    h('a.set-row', { href: '#/stats' }, ic('stats'), h('div.lbl', h('b', 'إحصائيات الاستماع')), ic('chevL')),
    native.isNative
      ? h('div.set-row', ic('note'), h('div.lbl', h('b', `الإصدار ${VERSION}`), h('small', `التحديث ملف ${native.installFile} جديد تثبّته فوق القديم، وأغانيك تبقى`)))
      : line('refresh', `الإصدار ${VERSION}`, 'اضغط للتحقق من التحديث', async () => { (await import('./main.js')).checkForUpdate({ manual: true }); }),
    native.isNative ? null : line('download', 'تحديث إجباري', 'لو التطبيق قاعد على نسخة قديمة', async () => {
      if (await confirmDialog('يمسح نسخة التطبيق المحفوظة ويحمّل آخر نسخة من الإنترنت. أغانيك وقوائمك ما تتأثرش.', { ok: 'حدّث الآن' })) (await import('./main.js')).checkForUpdate({ force: true, manual: true });
    })));
}

// ---------------------------------------------------------------- the songs' permanent copy, saved copies

/** The permanent copy of the songs in a folder the user picks. */
function backupRow() {
  const title = h('b'), sub = h('small'), box = h('div.btn-row', { style: { marginTop: '10px', flexWrap: 'wrap', overflow: 'visible' } });
  const el = h('div.set-pad', { id: 'set-backup' },
    h('p.muted', { style: { fontSize: '12.5px', margin: '0 0 10px' } }, 'تبقى حتى لو مسحت التطبيق. بعد تثبيت جديد اختار نفس المجلد وترجع كل شي.'),
    h('div', title, h('div', sub)), box);
  const draw = () => {
    const st = backup.status, on = backup.isOn();
    title.textContent = on ? `المجلد: ${backup.folderName()}` : 'مش مفعّلة';
    sub.style.color = st.error ? 'var(--danger)' : '';
    sub.textContent = !on ? '' : st.busy ? 'ينسخ الجديد…' : st.error || (st.at ? 'كل الأغاني منسوخة ✓' : 'تنتسخ وحدها بعد كل تغيير');
    box.replaceChildren(
      btn('folder', on ? 'غيّر المجلد' : 'اختار المجلد', pick, on ? 'sm' : 'sm primary'),
      ...(on ? [
        btn('refresh', 'انسخ الآن', async () => { const r = await backup.sync(); toast(r && !r.failed ? (r.copied ? `انتسخت ${songsCount(r.copied)} ✓` : 'كل شي منسوخ ✓') : backup.status.error || 'ما كملتش النسخة', { error: !r || !!r.failed }); }, 'sm'),
        btn('download', 'رجّع منه', restoreAgain, 'sm'),
        btn('close', 'أوقفها', async () => { if (await confirmDialog('نوقفو النسخ لهذا المجلد؟ الأغاني اللي فيه تبقى فيه.', { ok: 'أوقفها' })) { await backup.forget(); draw(); } }, 'sm ghost'),
      ] : []));
  };
  const pick = async () => {
    let r;
    try { r = await backup.choose(); } catch (e) { toast(e.message, { error: true, ms: 7000 }); return; }
    if (!r) return;
    draw();
    try {
      const n = backup.missing(r).length;
      if (n && await confirmDialog(`في هذا المجلد ${songsCount(n)} مش موجودة في التطبيق. نرجّعوها؟`, { ok: 'رجّعها' })) await runRestore(r);
    } finally { backup.close(r); }
    backup.sync();
  };
  const off = backup.onStatus(() => { if (el.isConnected) draw(); else off(); });
  draw();
  return el;
}

/** Lyrics and translation for every song that misses them, behind the screen. Starting again goes on from there. */
export function lyricsFlow() {
  const old = jobs.find('lyrics');
  if (old && jobs.active(old)) return show(old);
  if (!prep.notReady().length) { if (old) jobs.drop(old); return toast('كل الأغاني جاهزة ✓'); }
  if (!ai.hasAI() && !prep.canTranslate()) toast('بدون مفتاح ذكاء اصطناعي ندوّرو على الكلمات في الإنترنت بس', { ms: 5000 });
  return show(jobs.start('lyrics', { title: 'كلمات وترجمة كل الأغاني', run: async (job) => {
    const say = (st) => [st.ok ? `كلمات ${st.ok}` : '', st.translated ? `ترجمة ${st.translated}` : '', st.failed ? `بدون كلمات ${st.failed}` : ''].filter(Boolean).join(' · ');
    const st = await prep.batch((x) => job.tell({ done: x.done, total: x.total, text: x.note || x.current, stats: say(x) }), job.signal);
    if (st.error) return { state: 'paused', note: `${st.error}. الباقي يتكمّل بعدين` };
    if (job.signal.aborted) return st.done ? { state: 'done', note: `وقفنا. ${say(st)}` } : { state: 'gone' };
    return { state: 'done', note: `خلصنا ✓ ${say(st)}` };
  } }));
}

/** Keeps the small text of a row (and its button) in step with the job behind it. */
function follow(el, kind, idle, button) {
  const text = el.querySelector('small'), first = button && button.textContent;
  let shown = false;
  const tell = () => {
    const j = jobs.find(kind), p = j && jobs.part(j);
    text.textContent = !j ? idle() : jobs.active(j) ? `شغّال توا${p == null ? '' : `: ${Math.floor(p * 100)}%`}` : j.note || idle();
    if (button) button.querySelector('span').textContent = j && jobs.active(j) ? 'شوف' : j && j.state === 'paused' ? 'كمّل' : first;
    if (button) button.hidden = !j && !prep.notReady().length; // nothing left to do
  };
  tell();
  const off = jobs.on((j) => { if (shown && !document.contains(el)) off(); else if (j.kind === kind) tell(); });
  requestAnimationFrame(() => { shown = document.contains(el); });
  return el;
}

async function exportBackup() {
  const data = {
    app: 'dandana', version: 1, exportedAt: new Date().toISOString(),
    tracks: lib.list().map((t) => ({
      fileName: t.fileName, size: t.size, ytId: t.ytId, title: t.title, artist: t.artist, album: t.album,
      liked: t.liked, likedAt: t.likedAt, plays: t.plays, lastPlayed: t.lastPlayed, skips: t.skips, lyrics: t.lyrics, addedAt: t.addedAt,
      lyricsData: t.lyricsData, lyricsTr: t.lyricsTr,
    })),
    playlists: [...lib.playlists.values()].map((pl) => ({
      name: pl.name, createdAt: pl.createdAt,
      items: pl.trackIds.map((id) => lib.tracks.get(id)).filter(Boolean).map((t) => ({ fileName: t.fileName, size: t.size, ytId: t.ytId })),
    })),
    settings: lib.settingsWithoutKeys(),
  };
  const name = `dandana-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (native.isNative) {
    try {
      await native.writeBlob('backup/' + name, file, { root: 'caches' });
      await native.share('backup/' + name, 'caches');
    } catch (e) { toast('تعذّر حفظ النسخة: ' + (e.message || e), { error: true }); }
    return;
  }
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'نسخة دندنة الاحتياطية' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = h('a', { href: URL.createObjectURL(file), download: name });
  document.body.append(a); a.click(); a.remove();
}

function importBackup() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    try {
      const data = JSON.parse(await input.files[0].text());
      if (data.app !== 'dandana') throw new Error('ليس ملف نسخة احتياطية من دندنة');
      const byKey = new Map(), byYt = new Map();
      for (const t of lib.tracks.values()) { byKey.set(t.fileName + '|' + t.size, t); if (t.ytId) byYt.set(t.ytId, t); }
      const find = (x) => (x.ytId && byYt.get(x.ytId)) || byKey.get(x.fileName + '|' + x.size);
      let n = 0;
      for (const x of data.tracks || []) {
        const t = find(x);
        if (!t) continue;
        await lib.updateTrack(t.id, {
          title: x.title || t.title, artist: x.artist ?? t.artist, album: x.album ?? t.album,
          liked: x.liked || t.liked, likedAt: x.likedAt || t.likedAt, plays: Math.max(t.plays || 0, x.plays || 0),
          lastPlayed: Math.max(t.lastPlayed || 0, x.lastPlayed || 0) || null, skips: x.skips || t.skips, lyrics: x.lyrics || t.lyrics,
          ...(x.lyricsData && !t.lyricsData ? { lyricsData: x.lyricsData, lyricsTr: x.lyricsTr || null } : {}),
        }, { silent: true });
        n++;
      }
      let pn = 0;
      for (const pl of data.playlists || []) {
        const ids = pl.items.map(find).filter(Boolean).map((t) => t.id);
        if (!ids.length) continue;
        const exist = [...lib.playlists.values()].find((x) => x.name === pl.name);
        if (exist) await lib.addToPlaylist(exist.id, ids); else await lib.createPlaylist(pl.name, ids);
        pn++;
      }
      if (data.settings && data.settings.radioFavs) await lib.setSetting('radioFavs', data.settings.radioFavs);
      lib.emit('tracks');
      toast(`تم استرجاع بيانات ${songsCount(n)} و${pn} قائمة`);
    } catch (e) { toast(e.message, { error: true }); }
  };
  input.click();
}
