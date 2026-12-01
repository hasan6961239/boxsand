/* ============================================================
   test-cloud.js — خادم الربط (cloud/worker.js) نفسه، مسارات مزامنة 4.0
   ------------------------------------------------------------
   على fake-cloud.js (D1 على node:sqlite). يجرّب العقد الذي يعتمد عليه
   البرنامج: التسليم، جهاز المحل الواحد، النسخة قطعة قطعة، السجل بلا
   فجوة ولا تكرار، الأوامر مرة واحدة، قوائم الفروع، وتغيّر السلسلة.
     node tools/test-cloud.js
   ============================================================ */
'use strict';
const C = require('./fake-cloud');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; const d = detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)); failures.push(name + d); console.log('  FAIL  ' + name + d); }
}

(async () => {
  const cloud = await C.start({ secret: 's3cret' });
  const base = cloud.url + '/v2/';
  const call = async (method, op, q, body, key) => {
    const r = await fetch(base + op + '?' + new URLSearchParams(q), {
      method, headers: { 'X-Shop-Key': key === undefined ? 's3cret' : key }, body
    });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { }
    return { status: r.status, j, text, h: r.headers };
  };
  const B = 'misrata', MAIN = 'mainaaaa1111', SEC = 'secbbbb22222', OTHER = 'othercccc333';
  const chain1 = 'chainone1111', chain2 = 'chaintwo2222';
  try {
    console.log('\n== الحارس ==');
    let r = await call('GET', 'hello', { branch: B, device: MAIN, role: 'main' }, undefined, 'wrong');
    ok(r.status === 401, 'كلمة سر خاطئة: 401', r.status);
    r = await call('GET', 'hello', { branch: 'bad branch!', device: MAIN, role: 'main' });
    ok(r.status === 400 && /branch/.test(r.j.error), 'رمز فرع غير صالح يُرفض', r.j);
    const noD1 = await C.start({ secret: 'x', noD1: true });
    const r0 = await fetch(noD1.url + '/v2/hello?branch=a&device=abcdefgh', { headers: { 'X-Shop-Key': 'x' } });
    const j0 = await r0.json();
    ok(r0.status === 501 && j0.code === 'no-d1', 'بلا D1 مربوطة: رسالة واضحة بخطوة الربط', j0);
    const old = await fetch(noD1.url + '/all', { headers: { 'X-Shop-Key': 'x' } });
    ok(old.status === 200, 'والمسارات القديمة (3.x والتلفون) تعمل كما كانت', old.status);

    console.log('\n== لقطات KV: /all بالفهرس لا بـ list (الخطة المجانية: ألف list في اليوم) ==');
    const kvPut = b => fetch(noD1.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 'x', 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    await kvPut({ branch: { id: 'misrata', name: 'مصراتة' }, items: [{ n: 'كتاب' }] });
    await kvPut({ branch: { id: 'tripoli', name: 'طرابلس' }, items: [] });
    await kvPut({ kind: 'phone', branch: { id: 'phone-abc12345', name: 'هاتف' }, orders: [] });
    await kvPut({ branch: { id: 'misrata', name: 'مصراتة' }, items: [{ n: 'كتاب ثانٍ' }] });
    const st = noD1.env.SHOP.stats, l0 = st.list;
    let all = null;
    for (let i = 0; i < 20; i++) all = await (await fetch(noD1.url + '/all', { headers: { 'X-Shop-Key': 'x' } })).json();
    ok(all.ok && all.v === 3 && all.branches.length === 3 && all.branches.find(b => b.branch.id === 'misrata').items[0].n === 'كتاب ثانٍ',
      'الفروع والهاتف كلها في /all، وآخر لقطة لكل فرع، ومعها v: 3', all);
    ok(st.list - l0 === 0, 'عشرون /all بلا أي list (كانت list في كل مرة)', st.list - l0);
    const puts = st.put;
    await kvPut({ branch: { id: 'misrata', name: 'مصراتة' }, items: [] });
    ok(st.put - puts === 1, 'رفع لقطة فرع معروف: كتابة واحدة (لا يُكتب الفهرس ثانية)', st.put - puts);
    noD1.env.SHOP.map.delete('branch:tripoli');
    all = await (await fetch(noD1.url + '/all', { headers: { 'X-Shop-Key': 'x' } })).json();
    ok(all.branches.length === 2 && JSON.parse(noD1.env.SHOP.map.get('index:branches')).indexOf('tripoli') < 0, 'لقطة انتهى عمرها تخرج من الفهرس');
    /* لقطة بحجم مصراتة (نصف ميغا): تُحفظ كما وصلت ومعها serverAt — لا تُكتب من جديد (كانت تتجاوز حدّ
       وقت الحساب 10 ms فيردّ Cloudflare بالرمز 503) */
    const bigSnap = { branch: { id: 'misrata', name: 'مصراتة' }, at: '2026-11-12 18:00', items: Array.from({ length: 1800 }, (_, i) => ({ k: 'K' + i, t: 'book', n: 'كتاب رقم ' + i + ' }', a: 'مؤلف', b: '978' + i, q: i % 9, p: 12.5, nt: 'ملاحظة طويلة '.repeat(8) })) };
    /* بمسافات بين الحقول: إعادة الكتابة (القديمة) تحذفها، والحفظ كما وصل يُبقيها */
    const bigRaw = JSON.stringify(bigSnap, null, 1);
    /* الخادم يعمل في العملية نفسها: يُعدّ كم مرة حُلّل نصّ كبير (اللقطة الكبيرة لا تُحلَّل: حدّ وقت الحساب) */
    const realParse = JSON.parse;
    let bigParses = 0;
    JSON.parse = function (t) { if (typeof t === 'string' && t.length > 65536) bigParses++; return realParse.apply(this, arguments); };
    const pr = await fetch(noD1.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 'x', 'Content-Type': 'application/json' }, body: bigRaw + '\n' });
    JSON.parse = realParse;
    ok(pr.status === 200 && bigParses === 0, 'اللقطة الكبيرة لا تُحلَّل في الخادم (حدّ وقت الحساب 10 ms في الخطة المجانية: كان يردّ 503)', { status: pr.status, bigParses });
    const stored = noD1.env.SHOP.map.get('branch:misrata');
    ok(pr.status === 200 && stored.indexOf(bigRaw.slice(0, -1)) === 0 && /,"serverAt":"\d{4}-\d\d-\d\dT[^"]+"\}$/.test(stored) && JSON.parse(stored).items.length === 1800,
      'لقطة كبيرة (' + Math.round(bigRaw.length / 1024) + ' ك.ب): تُحفظ نصّها كما وصل ومعها serverAt (بلا إعادة كتابة)', stored && stored.slice(-60));
    all = await (await fetch(noD1.url + '/all', { headers: { 'X-Shop-Key': 'x' } })).json();
    ok(all.ok && all.branches.find(b => b.branch.id === 'misrata').items[1799].n === 'كتاب رقم 1799 }', 'و/all يقرؤها سليمة');
    const bad = await fetch(noD1.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 'x', 'Content-Type': 'application/json' }, body: bigRaw.slice(0, -3) });
    const arr = await fetch(noD1.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 'x', 'Content-Type': 'application/json' }, body: '[{"branch":{"id":"x"}}]' });
    ok(bad.status === 400 && arr.status === 400 && JSON.parse(noD1.env.SHOP.map.get('branch:misrata')).items.length === 1800, 'ونصّ مقطوع أو غير كائن يُرفض ولا يمسّ المحفوظ', [bad.status, arr.status]);
    /* كبيرة لكن الفرع ليس أول شيء فيها: تُحلَّل كما كانت (سليمة تُحفظ) */
    const late = JSON.stringify({ at: 'x', items: bigSnap.items, branch: { id: 'misrata', name: 'مصراتة' } });
    const lr = await fetch(noD1.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 'x', 'Content-Type': 'application/json' }, body: late });
    ok(lr.status === 200 && JSON.parse(noD1.env.SHOP.map.get('branch:misrata')).at === 'x', 'وكبيرة رمز فرعها ليس في أولها: تُحلَّل وتُحفظ كما كانت', lr.status);
    /* لقطة الهاتف (صغيرة، kind أولاً) كما كانت */
    const phr = await fetch(noD1.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 'x', 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'phone', at: 'y', branch: { id: 'phone-zz123456', name: 'هاتف' }, orders: [] }) });
    ok(phr.status === 200 && JSON.parse(noD1.env.SHOP.map.get('branch:phone-zz123456')).kind === 'phone', 'ولقطة الهاتف الصغيرة كما كانت');
    await noD1.close();

    console.log('\n== جهاز المحل ==');
    r = await call('GET', 'hello', { branch: B, device: MAIN, role: 'main', name: 'جهاز المحل' });
    ok(r.j.ok && r.j.main.device === MAIN && r.j.snap === null && r.j.logTo === -1, 'أول جهاز محل يُسجَّل، بلا نسخة بعد', r.j);
    r = await call('GET', 'hello', { branch: B, device: OTHER, role: 'main' });
    ok(r.status === 409 && r.j.code === 'main-taken' && r.j.main.name === 'جهاز المحل', 'جهاز محل ثانٍ للفرع نفسه يُرفض ويُقال من هو الأول', r.j);
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second', name: 'جهازي' });
    ok(r.j.ok && r.j.main.device === MAIN, 'الجهاز الثاني يُسجَّل ويعرف جهاز المحل', r.j);

    console.log('\n== النسخة الكاملة ==');
    r = await call('POST', 'snap', { branch: B, device: SEC, chain: chain1, id: 10, ver: 4, part: 0, parts: 2 }, 'AAA');
    ok(r.status === 409 && r.j.code === 'not-main', 'الجهاز الثاني لا يرفع نسخة', r.j);
    r = await call('POST', 'snap', { branch: B, device: MAIN, chain: chain1, id: 10, ver: 4, part: 1, parts: 2 }, 'PART1');
    ok(r.j.ok && r.j.complete === false, 'قطعة من اثنتين: لم تكتمل', r.j);
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second' });
    ok(r.j.snap === null, 'ولا تظهر قبل اكتمالها', r.j.snap);
    r = await call('POST', 'snap', { branch: B, device: MAIN, chain: chain1, id: 10, ver: 4, part: 0, parts: 2 }, 'PART0');
    ok(r.j.complete === true, 'اكتملت', r.j);
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second' });
    ok(r.j.chain === chain1 && r.j.snap.id === 10 && r.j.snap.parts === 2 && r.j.snap.ver === 4 && r.j.logTo === 10, 'النسخة بداية السلسلة', r.j);
    r = await call('GET', 'snap-part', { branch: B, chain: chain1, id: 10, part: 0 });
    const r1 = await call('GET', 'snap-part', { branch: B, chain: chain1, id: 10, part: 1 });
    ok(r.text === 'PART0' && r1.text === 'PART1', 'القطع تعود كما رُفعت', [r.text, r1.text]);

    console.log('\n== السجل ==');
    r = await call('POST', 'log', { branch: B, device: MAIN, chain: chain1, from: 11, to: 20, ver: 4 }, 'LOG11');
    ok(r.j.ok && r.j.last === 20, 'قطعة 11–20 بعد النسخة', r.j);
    r = await call('POST', 'log', { branch: B, device: MAIN, chain: chain1, from: 11, to: 20, ver: 4 }, 'LOG11');
    ok(r.j.ok && r.j.dup, 'إعادة رفعها (بعد انقطاع) لا تكرّرها', r.j);
    r = await call('POST', 'log', { branch: B, device: MAIN, chain: chain1, from: 25, to: 30, ver: 4 }, 'X');
    ok(r.status === 409 && r.j.code === 'gap' && r.j.last === 20, 'فجوة تُرفض ويُقال آخر رقم', r.j);
    r = await call('POST', 'log', { branch: B, device: SEC, chain: chain1, from: 21, to: 22, ver: 4 }, 'X');
    ok(r.status === 409 && r.j.code === 'not-main', 'الجهاز الثاني لا يرفع سجلاً', r.j);
    r = await call('POST', 'log', { branch: B, device: MAIN, chain: chain1, from: 21, to: 35, ver: 4 }, 'LOG21');
    ok(r.j.last === 35, 'قطعة 21–35', r.j);
    r = await call('GET', 'log', { branch: B, chain: chain1, after: 10 });
    ok(r.text === 'LOG11' && r.h.get('x-from') === '11' && r.h.get('x-to') === '20' && r.h.get('x-ver') === '4', 'بعد 10: القطعة 11–20 بأرقامها', [r.text, r.h.get('x-to')]);
    r = await call('GET', 'log', { branch: B, chain: chain1, after: 25 });
    ok(r.text === 'LOG21', 'بعد 25: القطعة التي فيها 26 (21–35)، والجهاز يتجاوز ما طبّقه', r.text);
    r = await call('GET', 'log', { branch: B, chain: chain1, after: 35 });
    ok(r.status === 204, 'بعد آخر رقم: لا جديد (204)', r.status);
    r = await call('GET', 'log', { branch: B, chain: chain2, after: 10 });
    ok(r.status === 409 && r.j.code === 'chain', 'سلسلة قديمة: يُعاد من النسخة', r.j);
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second' });
    ok(r.j.logTo === 35, 'التسليم يقول آخر رقم', r.j.logTo);

    console.log('\n== النسخة اليومية والسجل لم يلحقها ==');
    r = await call('POST', 'snap', { branch: B, device: MAIN, chain: chain1, id: 40, ver: 4, part: 0, parts: 1 }, 'DAILY');
    ok(r.j.complete, 'نسخة يومية برقم 40 والسجل عند 35', r.j);
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second' });
    ok(r.j.snap.id === 40 && r.j.logTo === 35, 'السجل لا يقفز لرقم النسخة', r.j);
    r = await call('POST', 'log', { branch: B, device: MAIN, chain: chain1, from: 36, to: 45, ver: 4 }, 'LOG36');
    ok(r.j.ok && r.j.last === 45, 'جهاز المحل يكمل من حيث وقف (36–45)', r.j);
    r = await call('GET', 'log', { branch: B, chain: chain1, after: 40 });
    ok(r.text === 'LOG36', 'وجهاز يبدأ من النسخة اليومية يجد ما بعد 40', r.text);
    r = await call('GET', 'log', { branch: B, chain: chain1, after: 20 });
    ok(r.text === 'LOG21', 'والمتأخر قبلها يكمل من السجل بلا إعادة تحميل', r.text);

    console.log('\n== أوامر الجهاز الثاني ==');
    r = await call('POST', 'cmd', { branch: B, device: 'nobodyxx99', n: 1 }, '{}');
    ok(r.status === 409 && r.j.code === 'unknown-device', 'جهاز غير مسجّل لا يرسل أوامر', r.j);
    const cmd = JSON.stringify({ user: 1, cmd: 'item.add', body: { title: 'كتاب' } });
    r = await call('POST', 'cmd', { branch: B, device: SEC, n: 1 }, cmd);
    const id1 = r.j.id;
    r = await call('POST', 'cmd', { branch: B, device: SEC, n: 1 }, cmd);
    ok(r.j.id === id1, 'الأمر نفسه مرتين: رقم واحد', [id1, r.j.id]);
    r = await call('POST', 'cmd', { branch: B, device: SEC, n: 2 }, JSON.stringify({ user: 1, cmd: 'sale', body: {} }));
    r = await call('GET', 'cmds', { branch: B, after: 0 });
    ok(r.j.cmds.length === 2 && r.j.cmds[0].n === 1 && JSON.parse(r.j.cmds[0].data).cmd === 'item.add', 'جهاز المحل يقرأ الأوامر بالترتيب', r.j);
    r = await call('GET', 'cmds', { branch: B, after: id1 });
    ok(r.j.cmds.length === 1 && r.j.cmds[0].n === 2, 'وبعد آخر ما نفّذه فقط', r.j);
    r = await call('GET', 'hello', { branch: B, device: MAIN, role: 'main' });
    ok(r.j.cmdMax === r.j.cmdMax && r.j.cmdMax >= 2, 'التسليم يقول آخر رقم أمر', r.j.cmdMax);
    ok(r.j.cmdChars === 900000, 'والحدّ الذي يقبله لأمر واحد (البرنامج يقسم ما فوق 150 ألفاً)', r.j.cmdChars);
    r = await call('POST', 'cmd', { branch: B, device: SEC, n: 3 }, 'x'.repeat(900001));
    ok(r.status === 413 && r.j && r.j.code === 'too-big', 'أمر أكبر من الحدّ يُرفض بـ413 (فيقسمه البرنامج)', r.status);

    console.log('\n== قوائم الفروع ==');
    await call('GET', 'hello', { branch: 'tripoli', device: OTHER, role: 'main', name: 'محل طرابلس' });
    r = await call('POST', 'catalog', { branch: 'tripoli', device: OTHER, ver: 'catver000001', part: 0, parts: 1, n: 3, name: 'مكتبة طرابلس', city: 'طرابلس' }, 'CAT-T');
    ok(r.j.complete, 'طرابلس ترفع قائمتها', r.j);
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second' });
    ok(r.j.catalogsAt > 0, 'مصراتة تعرف أن قائمة فرع آخر تغيّرت', r.j.catalogsAt);
    r = await call('GET', 'catalogs', { branch: B });
    const t = r.j.catalogs.find(c => c.branch === 'tripoli');
    ok(t && t.name === 'مكتبة طرابلس' && t.n === 3 && t.ver === 'catver000001', 'قائمة الفروع بأسمائها وعدد أصنافها', r.j);
    r = await call('GET', 'catalog-part', { branch: 'tripoli', ver: 'catver000001', part: 0 });
    ok(r.text === 'CAT-T', 'وتُقرأ', r.text);
    r = await call('POST', 'catalog', { branch: 'tripoli', device: SEC, ver: 'catver000002', part: 0, parts: 1 }, 'X');
    ok(r.status === 409, 'غير جهاز المحل لا يرفع قائمة الفرع', r.status);
    r = await call('POST', 'catalog', { branch: 'tripoli', device: OTHER, ver: 'catver000002', part: 0, parts: 2 }, 'A');
    r = await call('GET', 'catalogs', { branch: B });
    ok(r.j.catalogs.find(c => c.branch === 'tripoli').ver === 'catver000001', 'قائمة لم تكتمل لا تحلّ محل القديمة', r.j);

    console.log('\n== جهاز محل جديد (تغيّر السلسلة) ==');
    r = await call('GET', 'hello', { branch: B, device: OTHER, role: 'main', force: '1', name: 'الجهاز الجديد' });
    ok(r.j.ok && r.j.main.device === OTHER, 'بموافقة صريحة يحلّ جهاز جديد محل القديم', r.j);
    r = await call('POST', 'log', { branch: B, device: MAIN, chain: chain1, from: 36, to: 40, ver: 4 }, 'OLD');
    ok(r.status === 409 && r.j.code === 'not-main', 'والقديم لم يعد يرفع', r.j);
    r = await call('POST', 'snap', { branch: B, device: OTHER, chain: chain2, id: 3, ver: 4, part: 0, parts: 1 }, 'SNAP2');
    r = await call('GET', 'hello', { branch: B, device: SEC, role: 'second' });
    ok(r.j.chain === chain2 && r.j.snap.id === 3 && r.j.logTo === 3, 'نسخته تبدأ سلسلة جديدة', r.j);
    r = await call('GET', 'log', { branch: B, chain: chain1, after: 20 });
    ok(r.status === 409 && r.j.code === 'chain', 'والجهاز الثاني على القديمة يُعاد من النسخة الجديدة', r.j);
    const left = cloud.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM v2_log WHERE chain = ?").get(chain1).n;
    ok(left === 0, 'وسجل السلسلة القديمة حُذف من الخادم', left);
    const parts = cloud.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM v2_part WHERE kind = 'snap'").get().n;
    ok(parts === 1, 'ونسختها القديمة كذلك', parts);

    console.log('\n== الهواتف: الاسم والحالة، وتغييرات القائمة كل دقيقة، وفك الربط ==');
    const PH = 'phabdo123456789';
    r = await call('GET', 'hello', { branch: B, device: PH, role: 'phone', name: 'عبد الرحمن|عبد الرحمن' });
    ok(r.j.ok && r.j.delta === null && r.j.main === undefined, 'تسليم الهاتف: خفيف (بلا ما يخص أجهزة الكمبيوتر)، ولا تغييرات بعد', r.j);
    r = await call('GET', 'devices', { branch: B });
    const ph = r.j.devices.find(d => d.device === PH);
    ok(ph && ph.role === 'phone' && ph.name === 'عبد الرحمن|عبد الرحمن' && Date.now() - ph.seen < 5000, 'الهاتف في «الأجهزة المربوطة» باسمه ونوعه وآخر ظهور', ph);
    r = await call('GET', 'catdelta', { branch: B });
    ok(r.status === 204, 'لا تغييرات منشورة: 204', r.status);
    const delta1 = JSON.stringify({ base: 'catver000009', items: [['book', 'K1', 'كتاب', '', '', '', 4]], gone: ['K9'] });
    r = await call('POST', 'catdelta', { branch: B, device: SEC, base: 'catver000009', ver: 'dver00000001', n: 2 }, delta1);
    ok(r.status === 409 && r.j.code === 'not-main', 'جهاز غير جهاز المحل لا ينشر تغييرات', r.j);
    r = await call('POST', 'catdelta', { branch: B, device: OTHER, base: 'catver000009', ver: 'dver00000001', n: 2 }, delta1);
    ok(r.j && r.j.ok, 'جهاز المحل ينشر التغييرات', r.j);
    r = await call('GET', 'hello', { branch: B, device: PH, role: 'phone', name: 'عبد الرحمن|' });
    ok(r.j.delta && r.j.delta.ver === 'dver00000001' && r.j.delta.base === 'catver000009' && r.j.delta.n === 2, 'التسليم التالي يقول إن فيه تغييرات جديدة ورقمها', r.j);
    r = await call('GET', 'catdelta', { branch: B });
    ok(r.status === 200 && r.text === delta1 && r.h.get('x-ver') === 'dver00000001' && r.h.get('x-base') === 'catver000009', 'الهاتف يأخذها كما نُشرت مع رقمها وقاعدتها', r.h.get('x-ver'));
    await call('POST', 'catdelta', { branch: B, device: OTHER, base: 'catver000009', ver: 'dver00000002', n: 1 }, '{"items":[]}');
    const rows = cloud.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM v2_delta WHERE branch = ?").get(B).n;
    ok(rows === 1, 'صف واحد لكل فرع يُستبدل (لا يكبر الخادم)', rows);
    r = await call('POST', 'unlink', { branch: B, device: SEC, target: PH });
    ok(r.status === 409, 'فك الربط من جهاز غير جهاز المحل: مرفوض', r.j);
    r = await call('POST', 'unlink', { branch: B, device: OTHER, target: OTHER });
    ok(r.status === 409 && r.j.code === 'main', 'جهاز المحل لا يفك ربط نفسه', r.j);
    r = await call('POST', 'unlink', { branch: B, device: OTHER, target: PH });
    ok(r.j.ok && r.j.phone === true, 'جهاز المحل يفك ربط الهاتف', r.j);
    r = await call('GET', 'devices', { branch: B });
    ok(!r.j.devices.find(d => d.device === PH), 'خرج من القائمة', r.j.devices.map(d => d.device));
    r = await call('GET', 'hello', { branch: B, device: PH, role: 'phone', name: 'عبد الرحمن|' });
    ok(r.status === 410 && r.j.code === 'unlinked', 'وتسليمه بعدها يقول له «فُكّ ربطك»، ولا يرجع للقائمة', r.j);
    r = await call('GET', 'hello', { branch: B, device: 'phnew000000001', role: 'phone', name: 'عبد الرحمن|' });
    ok(r.j.ok, 'ربطه من جديد (رمز جهاز جديد) يعمل', r.j);
    r = await call('POST', 'unlink', { branch: B, device: OTHER, target: SEC });
    ok(r.j.ok && r.j.phone === false, 'فك ربط كمبيوتر ثانٍ: يخرج من القائمة فقط (يرجع إن بقي شغّالاً)', r.j);

    console.log('\n== كلفة كل دقيقة على D1: لا استعلام يقرأ الجدول كله (الحد المجاني 5 ملايين صف مقروء في اليوم) ==');
    /* مصراتة وصلت 96% من الحد (2026-11-25) بكمبيوتر واحد: كل تسليم كان يقرأ أوامر الفرع كلها (MAX(id) بلا فهرس)
       وقطع السجل كلها (MAX(seq_to))، والجهاز الثاني يقرأ القطع من أولها في كل سؤال. هنا جدولان بحجم أشهر من الشغل */
    const big = await C.start({ secret: 'big', timing: true });
    try {
      const bcall = async (method, op, q, body) => {
        const x = await fetch(big.url + '/v2/' + op + '?' + new URLSearchParams(q), { method, headers: { 'X-Shop-Key': 'big' }, body });
        const text = await x.text();
        let j = null;
        try { j = JSON.parse(text); } catch (e) { }
        return { status: x.status, j, text, h: x.headers };
      };
      const BB = 'bigshop', BM = 'bigmain00001', BS = 'bigsecond002', bchain = 'bigchain0001';
      await bcall('GET', 'hello', { branch: BB, device: BM, role: 'main' });
      await bcall('GET', 'hello', { branch: BB, device: BS, role: 'second' });
      await bcall('POST', 'snap', { branch: BB, device: BM, chain: bchain, id: 0, ver: 4, part: 0, parts: 1 }, 'SNAP');
      const raw = big.env.DB.raw, PIECES = 60000, CMDS = 200000, at = Date.now();
      raw.exec('BEGIN');
      const insL = raw.prepare("INSERT INTO v2_log(branch, chain, seq_from, seq_to, ver, at, data) VALUES(?, ?, ?, ?, 4, ?, ?)");
      for (let i = 0; i < PIECES; i++) insL.run(BB, bchain, i * 5 + 1, i * 5 + 5, at, 'P' + i);
      const insC = raw.prepare("INSERT INTO v2_cmd(branch, device, n, at, data) VALUES(?, ?, ?, ?, '{}')");
      for (let i = 0; i < CMDS; i++) insC.run(BB, BS, i + 1, at);
      for (let i = 0; i < 50; i++) insC.run('othershop', 'otherdev0001', i + 1, at);       // أرقامها أكبر، وليست لهذا الفرع
      raw.exec('COMMIT');
      const head = PIECES * 5;
      r = await bcall('GET', 'hello', { branch: BB, device: BS, role: 'second' });
      ok(r.j.logTo === head && r.j.cmdMax === CMDS, 'التسليم: آخر رقم في السجل، وآخر أمر لهذا الفرع وحده', [r.j.logTo, r.j.cmdMax]);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: 0 });
      ok(r.text === 'P0' && r.h.get('x-from') === '1' && r.h.get('x-to') === '5', 'السجل بعد 0: أول قطعة', [r.text, r.h.get('x-from')]);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: 7 });
      ok(r.text === 'P1' && r.h.get('x-from') === '6' && r.h.get('x-to') === '10', 'رقم وسط قطعة: القطعة التي تحويه', [r.text, r.h.get('x-from')]);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: head - 1 });
      ok(r.text === 'P' + (PIECES - 1) && r.h.get('x-to') === String(head), 'آخر رقم: آخر قطعة', [r.text, r.h.get('x-to')]);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: head });
      ok(r.status === 204, 'بعد آخر رقم: لا جديد (204)', r.status);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: head + 1000 });
      ok(r.status === 204, 'وأبعد منه كذلك', r.status);
      r = await bcall('GET', 'cmds', { branch: BB, after: CMDS - 2, limit: 50 });
      ok(r.j.cmds.length === 2 && r.j.cmds[0].id === CMDS - 1 && r.j.cmds[1].id === CMDS, 'الأوامر بعد رقم: أوامر الفرع وحده بالترتيب', r.j.cmds.map(c => c.id));
      r = await bcall('POST', 'log', { branch: BB, device: BM, chain: bchain, from: head + 1, to: head + 3, ver: 4 }, 'NEW');
      ok(r.j.ok && r.j.last === head + 3, 'رفع قطعة بعد الأخيرة', r.j);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: head });
      ok(r.text === 'NEW' && r.h.get('x-from') === String(head + 1), 'والجهاز الثاني يأخذها', [r.text, r.h.get('x-from')]);
      /* قطع قديمة قُصّت (بعد النسخة اليومية بأسبوع) */
      raw.prepare("DELETE FROM v2_log WHERE branch = ? AND seq_to <= 1000").run(BB);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: 10 });
      ok(r.status === 410 && r.j.code === 'gone', 'قطعة قُصّت: 410 فيعيد الجهاز التحميل من النسخة', [r.status, r.j]);
      r = await bcall('GET', 'log', { branch: BB, chain: bchain, after: 1000 });
      ok(r.text === 'P200' && r.h.get('x-from') === '1001', 'وأول ما بقي يُقرأ', [r.text, r.h.get('x-from')]);

      /* دقيقة شغل، أربعين مرة: جهاز المحل، جهاز ثانٍ، هاتف، «لا جديد» في السجل والأوامر، ورفع قطعة مكررة */
      big.timing.length = 0;
      big.env.DB.stats.sql.clear();
      for (let i = 0; i < 40; i++) {
        await bcall('GET', 'hello', { branch: BB, device: BM, role: 'main' });
        await bcall('GET', 'hello', { branch: BB, device: BS, role: 'second' });
        await bcall('GET', 'hello', { branch: BB, device: 'bigphone0003', role: 'phone', name: 'هاتف|' });
        await bcall('GET', 'log', { branch: BB, chain: bchain, after: head + 3 });
        await bcall('GET', 'cmds', { branch: BB, after: CMDS, limit: 50 });
        await bcall('POST', 'log', { branch: BB, device: BM, chain: bchain, from: head + 1, to: head + 3, ver: 4 }, 'NEW');
      }
      const hot = [...big.env.DB.stats.sql.keys()], heavy = [];
      for (const sql of hot) {
        if (!/^\s*SELECT/i.test(sql)) continue;
        const plan = raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(...new Array((sql.match(/\?/g) || []).length).fill(1)).map(x => x.detail).join(' | ');
        const tiny = /\bv2_catalog\b/.test(sql);                 // صف واحد لكل فرع
        if (!tiny && (/\bSCAN\b/.test(plan) || /TEMP B-TREE/.test(plan) || /\b(MAX|MIN|COUNT|SUM)\s*\(/i.test(sql))) heavy.push(sql + ' ⇐ ' + plan);
      }
      ok(hot.length >= 8 && heavy.length === 0, 'استعلامات الدقيقة (' + hot.length + '): لا مسح لجدول، ولا ترتيب مؤقت، ولا MAX/COUNT على جدول يكبر', heavy);
      const d1s = big.timing.map(t => t.d1).sort((a, b) => a - b), med = d1s[d1s.length >> 1], p90 = d1s[Math.floor(d1s.length * 0.9)];
      ok(d1s.length === 240 && med < 1 && p90 < 3, 'ووقت D1 للطلب على ' + CMDS.toLocaleString('en') + ' أمر و' + PIECES.toLocaleString('en') +
        ' قطعة: الوسيط ' + med.toFixed(3) + ' ms و90% تحت ' + p90.toFixed(3) + ' ms (كان بالميلي ثوانٍ لكل تسليم)', [med, p90]);
    } finally {
      await big.close();
    }
  } catch (e) {
    fail++; failures.push('توقف: ' + (e && e.stack || e));
    console.log('  FAIL  توقف: ' + (e && e.stack || e));
  } finally {
    await cloud.close();
  }
  console.log('\n' + '='.repeat(50));
  console.log('  نجح: ' + pass + '    فشل: ' + fail);
  console.log('='.repeat(50));
  if (fail) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
  process.exit(0);
})();
