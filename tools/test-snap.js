/* ============================================================
   test-snap.js — الحفظ بالفرق في الشاشة (core.js: snapOf وsnapPatch) وحده، بلا متصفح
   ------------------------------------------------------------
   الشاشة لا تكتب نص كل السجلات مع كل حفظ: لكل سجل «ظل» تقارنه به، وتكتب نص ما تغيّر وحده.
   الخطأ هنا صامت وخطير (تعديل لا يُرسل للبرنامج)، فهذا الاختبار يعدّل بيانات عشوائية آلاف المرات
   بكل ما يخطر (حقل، حقل داخل فاتورة، مفتاح جديد أو محذوف، ترتيب مفاتيح، سجل جديد أولاً وآخراً وفي
   الوسط، حذف، نقل، معرّف مكرر، قسم يصير نصاً، NaN، undefined، تاريخ، دالة، حفظ فشل فأُعيد)
   ويتحقق بعد كل حفظ أن:
     1) ما يبنيه الفرق فوق ما رآه البرنامج = JSON.stringify(البيانات) بالقيمة.
     2) النص كله من الظلال = JSON.stringify(البيانات) حرفياً.
     3) الفهرس المشترك بين النسخ المتتالية يعطي كل نسخة مواضعها هي، ولا يجد فيها ما ليس منها.
     4) ما لم يتغيّر لا يُعاد بناؤه (القسم نفسه، وظل السجل نفسه).
       node tools/test-snap.js [عدد الجولات]
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'core.js'), 'utf8');
const m = /\/\* <snap>[^\n]*\n([\s\S]*?)\/\* <\/snap> \*\//.exec(src);
if (!m) { console.log('  FAIL  لم أجد دوال الحفظ بالفرق في core.js (<snap>)'); process.exit(1); }
const N = new Function(m[1] + '\nreturn { snapOf: snapOf, snapPatch: snapPatch, snapText: snapText, secIndex: secIndex, shOf: shOf, shSame: shSame, snapId: snapId };')();

let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (d === undefined ? '' : ' — ' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 700))); } };

/* عشوائي ثابت البذرة */
let seed = 20261201;
const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const pick = a => a[rnd(a.length)];

/* ما يفعله البرنامج بالفرق (ShopDb.X3Patch)، هنا على القيم: الأصل نصاً، والفرق نصاً */
function applyPatch(baseText, patchText) {
  const b = JSON.parse(baseText), p = JSON.parse(patchText), out = {};
  if (p.x3patch !== 1) throw new Error('ليس فرقاً');
  const isRecs = v => Array.isArray(v) && v.length && v.every(r => N.snapId(r) !== null) && new Set(v.map(N.snapId)).size === v.length;
  for (const k of p.keys) {
    const ps = Object.prototype.hasOwnProperty.call(p.secs, k) ? p.secs[k] : null;
    if (!ps) { if (!(k in b)) throw new Error('قسم جديد بلا نص: ' + k); out[k] = b[k]; continue; }
    if ('t' in ps) { out[k] = ps.t; continue; }
    const base = b[k];
    if (!isRecs(base)) throw new Error('سجلات بلا أصل: ' + k);
    const put = new Map((ps.put || []).map(r => [N.snapId(r), r]));
    if (ps.put && (!ps.put.length || put.size !== ps.put.length || put.has(null))) throw new Error('put غير مفهومة: ' + k);
    const bm = new Map(base.map((r, i) => [N.snapId(r), i]));
    let arr = [];
    if (!ps.order) {
      for (const id of put.keys()) if (!bm.has(id)) throw new Error('سجل جديد بلا مكان: ' + k);
      arr = base.map(r => put.get(N.snapId(r)) || r);
    } else {
      const usedB = new Set(), usedP = new Set();
      for (const e of ps.order) {
        if (typeof e === 'string') { if (bm.has(e) || !put.has(e) || usedP.has(e)) throw new Error('سجل جديد غير مفهوم: ' + k + ' ' + e); usedP.add(e); arr.push(put.get(e)); continue; }
        if (!Array.isArray(e) || e.length !== 2 || e[0] < 0 || e[1] < 1 || e[0] + e[1] > base.length) throw new Error('ترتيب: ' + k);
        for (let i = e[0]; i < e[0] + e[1]; i++) { if (usedB.has(i)) throw new Error('مكرر: ' + k); usedB.add(i); const id = N.snapId(base[i]); arr.push(put.get(id) || base[i]); }
      }
      for (const id of put.keys()) if (bm.has(id) ? !usedB.has(bm.get(id)) : !usedP.has(id)) throw new Error('أُرسل وليس في الترتيب: ' + k);
      if (!arr.length) throw new Error('قائمة فارغة: ' + k);
    }
    out[k] = arr;
  }
  return out;
}

const eq = (a, b) => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => kb[i] === k && eq(a[k], b[k]));
};

let uid = 0;
function store() {
  const s = { meta: { shopName: 'مكتبة', currency: 'د.ل', libraries: ['A', 'B'], shelves: 5 }, books: [], invoices: [], customers: [], counters: { invoice: 0, book: 0 }, log: [], notes: 'نص', empty: [], nums: [{ id: 1, v: 'a' }, { id: 2, v: 'b' }] };
  for (let i = 0; i < 30 + rnd(40); i++) s.books.push({ id: 'b' + (++uid), code: 'K' + String(uid).padStart(4, '0'), title: 'كتاب "' + uid + '" \\ ' + uid, qty: rnd(30), price: rnd(400) / 4, cost: rnd(300) / 8, lib: pick(['A', 'B']), shelf: String(1 + rnd(5)) });
  for (let i = 0; i < 10 + rnd(20); i++) s.invoices.unshift(invoice(s));
  for (let i = 0; i < 5; i++) s.customers.push({ id: 'c' + (++uid), name: 'زبون ' + uid, debt: rnd(100) });
  return s;
}
function invoice(s) {
  const b = pick(s.books) || { id: 'x', title: 'س', price: 1 };
  return { id: 'i' + (++uid), no: ++s.counters.invoice, kind: 'sale', date: '2026-12-01', items: [{ type: 'book', id: b.id, name: b.title, qty: 1 + rnd(3), price: b.price }], total: b.price, paid: b.price, customerId: '' };
}
const COLLS = ['books', 'invoices', 'customers', 'log', 'nums'];
function mutate(s) {
  const c = pick(COLLS), l = Array.isArray(s[c]) ? s[c] : null, r = l && l.length ? pick(l) : null;
  switch (rnd(26)) {
    case 0: case 1: case 2: if (r && typeof r === 'object') r.qty = rnd(50) - 3; break;
    case 3: if (r && typeof r === 'object') r.price = rnd(900) / 8; break;
    case 4: if (r && typeof r === 'object') r.title = 'عنوان "' + rnd(100) + '" \\ جديد'; break;
    case 5: if (r && typeof r === 'object') r['extra' + rnd(3)] = [rnd(9), 'س', { a: rnd(3) }]; break;
    case 6: if (r && typeof r === 'object') { const ks = Object.keys(r).filter(k => k !== 'id'); if (ks.length) delete r[pick(ks)]; } break;
    case 7: if (r && typeof r === 'object') { const ks = Object.keys(r).filter(k => k !== 'id'); if (ks.length) { const k = pick(ks), v = r[k]; delete r[k]; r[k] = v; } } break;   // ترتيب المفاتيح
    case 8: { const inv = pick(s.invoices || []); if (inv && Array.isArray(inv.items) && inv.items.length) { const it = pick(inv.items); if (it && typeof it === 'object') it.qty = rnd(9); } } break;   // حقل داخل فاتورة
    case 9: { const inv = pick(s.invoices || []); if (inv && Array.isArray(inv.items)) { if (rnd(2)) inv.items.push({ type: 'stat', id: 's' + rnd(9), qty: 1 }); else inv.items.pop(); } } break;
    case 10: if (l) l.unshift({ id: 'n' + (++uid), code: 'K' + rnd(60), qty: 3 }); break;            // جديد أولاً
    case 11: if (l) l.push({ id: 'n' + (++uid), qty: 1 }); break;                                    // جديد آخراً
    case 12: if (l) l.splice(rnd(l.length + 1), 0, { id: 'n' + (++uid), qty: 2 }); break;            // جديد في الوسط
    case 13: if (l && l.length) l.splice(rnd(l.length), 1); break;                                   // حذف
    case 14: if (l && l.length > 1) { const a = rnd(l.length), b = rnd(l.length), t = l[a]; l[a] = l[b]; l[b] = t; } break;   // نقل
    case 15: if (l && l.length) { if (rnd(2)) l.pop(); else l.shift(); } break;                      // حذف من الطرفين
    case 16: { const k = rnd(4); if (k === 0) s[c] = []; else if (k === 1) delete s[c]; else if (k === 2) s['key' + rnd(3)] = rnd(2) ? rnd(9) : { x: [1, 2, { y: 'ص' }] }; else s[c] = [{ id: 'z' + (++uid), v: 1 }]; } break;
    case 17: if (l && l.length) { if (rnd(2)) l.push({ name: 'بلا معرّف' }); else if (l[0] && typeof l[0] === 'object') l.push({ id: l[0].id, dup: true }); } break;   // لم تعد سجلات
    case 18: s.meta.shopName = 'مكتبة ' + rnd(100); if (s.counters) s.counters.invoice = 20 + rnd(20); break;
    case 19: { const ks = Object.keys(s), k = pick(ks), v = s[k]; delete s[k]; s[k] = v; } break;   // ترتيب الأقسام
    case 20: if (r && typeof r === 'object') { const k = rnd(6); r.odd = k === 0 ? NaN : k === 1 ? undefined : k === 2 ? new Date(86400000 * rnd(9)) : k === 3 ? function () { } : k === 4 ? Infinity : [1, undefined, 3]; } break;   // ما لا ظل له
    case 21: if (r && typeof r === 'object') delete r.odd; break;
    case 22: if (l && l.length) { const x = l.splice(rnd(l.length), 1)[0]; if (rnd(2)) l.unshift(x); else l.push(x); } break;   // حُذف وعاد في مكان آخر
    case 23: if (r && typeof r === 'object' && r.id !== undefined) { const i = l.indexOf(r); l[i] = JSON.parse(JSON.stringify(r)); } break;   // كائن آخر بالقيم نفسها
    case 24: if (r && typeof r === 'object' && typeof r.id === 'string') r.id = 'r' + (++uid); break;   // معرّف تغيّر
    default: break;
  }
}
/* بيعة كما تحفظها الشاشة: فاتورة أول القائمة، كمية كتاب، العدّاد، وسجل النشاط له حد */
function sale(s) {
  if (!Array.isArray(s.invoices) || !Array.isArray(s.books) || !s.books.length || !s.counters) return;
  const inv = invoice(s);
  s.invoices.unshift(inv);
  const b = s.books.find(x => x && x.id === inv.items[0].id); if (b && typeof b.qty === 'number') b.qty -= 1;
  if (!Array.isArray(s.log)) s.log = [];
  s.log.unshift({ id: 'l' + (++uid), t: 'بيع', no: inv.no });
  while (s.log.length > 8) s.log.pop();
}

/* الفهرس: كل نسخة تعرف مواضعها، ولا تجد ما ليس فيها */
function mapsHold(chain) {
  const all = new Map();
  for (const n of chain) for (const k of n.keys) { const sec = n.secs[k]; if (sec.ids) { if (!all.has(k)) all.set(k, new Set()); for (const id of sec.ids) all.get(k).add(id); } }
  for (const n of chain) for (const k of n.keys) {
    const sec = n.secs[k]; if (!sec.ids) continue;
    const mine = new Set(sec.ids);
    if (mine.size !== sec.ids.length) return k + ': معرّف مكرر في نسخة';
    for (let i = 0; i < sec.ids.length; i++) if (N.secIndex(sec, sec.ids[i]) !== i) return k + ': نسخة فقدت موضع ' + sec.ids[i];
    for (const id of all.get(k)) if (!mine.has(id) && N.secIndex(sec, id) !== -1) return k + ': نسخة تجد ما ليس فيها ' + id;
  }
  return null;
}

const ROUNDS = +(process.argv[2] || 400);
let saves = 0, good = 0, small = 0, reused = 0, failedSaves = 0, first = null, shareBad = null, sharedMaps = 0;
for (let round = 0; round < ROUNDS && !first; round++) {
  const s = store();
  let baseText = JSON.stringify(s), b = N.snapOf(JSON.parse(baseText));     // ما رآه البرنامج بعد التحميل
  const chain = [b];
  const steps = round % 8 === 0 ? 40 : 6;
  for (let step = 0; step < steps && !first; step++) {
    for (let i = rnd(5); i > 0; i--) mutate(s);
    if (rnd(3) === 0) sale(s);
    const want = JSON.stringify(s);
    const before = b;
    const n = N.snapOf(s, b);
    let why = null, patch = null;
    try {
      patch = N.snapPatch(b, n, '');
      const built = applyPatch(baseText, patch);
      if (!eq(built, JSON.parse(want))) why = 'ما بناه الفرق ≠ البيانات';
      else if (N.snapText(n) !== want) why = 'النص من الظلال ≠ JSON.stringify';
      else if (n.keys.some(k => n.secs[k].d)) why = 'بقي ما عُرف من المقارنة معلّقاً بالنسخة';
    } catch (e) { why = 'خطأ: ' + e.message; }
    saves++;
    if (!why) good++; else first = 'جولة ' + round + ' خطوة ' + step + ': ' + why + ' — ' + String(patch).slice(0, 500);
    if (patch && patch.length * 4 < want.length) small++;
    /* ما لم يتغيّر: القسم نفسه، أو ظل السجل نفسه */
    for (const k of n.keys) {
      const ns = n.secs[k], bs = Object.prototype.hasOwnProperty.call(before.secs, k) ? before.secs[k] : null;
      if (!bs) continue;
      if (ns === bs) { reused++; continue; }
      if (ns.t !== undefined && ns.t === bs.t) shareBad = shareBad || k + ': قسم لم يتغيّر نصه أُعيد بناؤه';
      if (ns.ids && bs.ids) {
        const old = new Map(bs.ids.map((id, i) => [id, bs.sh[i]]));
        for (let i = 0; i < ns.ids.length; i++) {
          const o = old.get(ns.ids[i]);
          if (o !== undefined && o !== ns.sh[i] && JSON.stringify(typeof o === 'string' ? o : null) === JSON.stringify(typeof ns.sh[i] === 'string' ? ns.sh[i] : null) && typeof o !== 'string' &&
            N.snapText({ keys: ['x'], secs: { x: { ids: ['a'], sh: [o] } } }) === N.snapText({ keys: ['x'], secs: { x: { ids: ['a'], sh: [ns.sh[i]] } } }))
            shareBad = shareBad || k + ': ظل سجل لم يتغيّر أُعيد بناؤه (' + ns.ids[i] + ')';
        }
        if (ns.map && ns.map === bs.map && ns.ids !== bs.ids) sharedMaps++;
      }
    }
    /* حفظ فشل (الشبكة): البرنامج لم يره، والحفظ القادم على ما رآه قبل */
    if (rnd(6) === 0) { failedSaves++; chain.push(n); continue; }
    b = n; baseText = want; chain.push(n);
  }
  if (!first) { const h = mapsHold(chain); if (h) first = 'جولة ' + round + ': ' + h; }
}
ok(!first && good === saves, 'الحفظ بالفرق = البيانات كلها في ' + saves + ' حفظاً عشوائياً متتالياً (' + failedSaves + ' منها بعد حفظ فشل)', first);
ok(small > saves / 3, 'والفرق صغير حين التغيير صغير (' + small + ' أصغر من ربع الملف)', small);
ok(!shareBad && reused > saves, 'وما لم يتغيّر لا يُعاد بناؤه (' + reused + ' قسماً بقي هو نفسه)', shareBad);
ok(sharedMaps > saves / 20, 'والفهرس يتشاركه الحفظ وما بعده حين يُضاف سجل أولاً أو آخراً (' + sharedMaps + ' مرة)، وكل نسخة تعرف مواضعها هي', sharedMaps);

/* الظل نفسه: ما يساويه JSON.stringify يساويه، وما يختلف نصه يختلف */
{
  const vals = [0, -0, 1, 1.5, '', 'a', 'ا', true, false, null, [], [1], [1, 2], {}, { a: 1 }, { a: 1, b: 2 }, { b: 2, a: 1 }, { a: [1, { b: null }] }, { a: '1' }, { a: 1, b: undefined }, { a: NaN }, { a: null }, { a: Infinity }, [null], [NaN]];
  let bad = null;
  for (const a of vals) for (const c of vals) {
    const sh = N.shOf(a);
    const sameText = JSON.stringify(a) === JSON.stringify(c);
    if (N.shSame(c, sh) !== sameText) bad = bad || JSON.stringify([a, c]) + ' ظل=' + N.shSame(c, sh) + ' نص=' + sameText;
  }
  ok(!bad, 'الظل يساوي ما يساويه JSON.stringify نصاً، ويخالف ما يخالفه (' + vals.length * vals.length + ' زوجاً)', bad);
  const odd = [new Date(0), function () { }, [1, undefined], { f: function () { } }, { d: new Date(5) }, Object.create(null), { constructor: 1 }];
  ok(odd.every(v => { const sh = N.shOf(v); return sh && sh.bad === 1; }) , 'وما لا يكتبه JSON هكذا بالضبط (تاريخ، دالة، عنصر undefined) لا ظل له: يُحفظ نصه ويُقارن به');
}

/* السرعة: مئة ألف كتاب وتسعون ألف فاتورة — بيعة لا تكتب نص كل السجلات */
{
  const big = { meta: { n: 1 }, books: [], invoices: [], counters: { invoice: 0 } };
  for (let i = 0; i < 100000; i++) big.books.push({ id: 'b' + i, code: 'K' + i, barcode: '', cost: 26.25, price: 46, priceW: 41.5, qty: 2, store: 0, min: 1, note: '', created: '2020-10-20 10:00', title: 'مقدمة في التشريح ' + i, author: 'الدكتور علي', publisher: 'مؤسسة النور', cat: 'طب', catFull: 'طب / التشريح', lib: 'A', shelf: '2' });
  for (let i = 0; i < 90000; i++) big.invoices.push({ id: 'i' + i, no: i, kind: 'sale', date: '2021-10-27', at: '2021-10-27 09:00', items: [{ type: 'book', id: 'b' + (i % 1000), name: 'تمارين وحلول ' + i, qty: 1, price: 15.5, cost: 11 }], subtotal: 15.5, discount: 0, total: 15.5, profit: 4.5, method: 'cash', mode: 'retail', customerId: '', paid: 15.5, due: 0 });
  const text = JSON.stringify(big);
  let b = N.snapOf(JSON.parse(text));
  const times = [], sizes = [];
  let okAll = true;
  for (let k = 0; k < 6; k++) {
    big.books[1000 + k].qty -= 1;
    big.invoices.unshift({ id: 'new' + k, no: 90000 + k, kind: 'sale', items: [{ type: 'book', id: 'b' + (1000 + k), qty: 1, price: 46 }], total: 46 });
    big.counters.invoice = 90000 + k;
    const t0 = process.hrtime.bigint();
    const n = N.snapOf(big, b), p = N.snapPatch(b, n, '');
    times.push(Number(process.hrtime.bigint() - t0) / 1e6); sizes.push(p.length);
    const pj = JSON.parse(p);
    okAll = okAll && pj.secs.books.put.length === 1 && !pj.secs.books.order && pj.secs.invoices.put.length === 1 && JSON.stringify(pj.secs.invoices.order) === JSON.stringify(['new' + k, [0, 90000 + k]]) &&
      n.secs.invoices.map === b.secs.invoices.map && n.secs.books.ids === b.secs.books.ids;
    b = n;
  }
  const t0 = process.hrtime.bigint(); JSON.stringify(big); const full = Number(process.hrtime.bigint() - t0) / 1e6;
  times.sort((x, y) => x - y);
  const med = times[times.length >> 1];
  ok(okAll && Math.max(...sizes) < 2000, 'بيعة في مكتبة بمئة ألف كتاب وتسعين ألف فاتورة: الفرق سجلان وترتيب (' + Math.max(...sizes) + ' حرفاً)، والفهرس لا يُبنى من جديد', sizes);
  ok(med < full / 3, 'وتأخذ ' + med.toFixed(0) + ' ms، وكتابة نص الملف كله (ما كان يُفعل مع كل حفظ) ' + full.toFixed(0) + ' ms', times.map(x => +x.toFixed(1)));
  ok(N.snapText(b) === JSON.stringify(big), 'والنص كله من الظلال = JSON.stringify حرفياً (190 ألف سجل)');
}

console.log('\n' + '='.repeat(50) + '\n  نجح: ' + pass + '    فشل: ' + fail + '\n' + '='.repeat(50));
process.exit(fail ? 1 : 0);
