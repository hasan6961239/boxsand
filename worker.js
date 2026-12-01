/* ============================================================
   worker.js — صندوق بريد الفروع
   ------------------------------------------------------------
   يُرفع على Cloudflare Workers مجاناً. وظيفته الوحيدة:
   كل فرع يكتب ملفه هو فقط، ويقرأ ملفات الفروع الأخرى.
   لا توجد بيانات مشتركة يكتب فيها اثنان — فلا تعارض ولا تلف.

   لا يمر عبره أي شيء عن مبيعاتك أو زبائنك أو أرباحك:
   فقط أسماء الأصناف وكمياتها وأسعارها ومواقعها، وطلبات التحويل.

   /catalog هو المسار الوحيد بلا كلمة سر: يعطي موقع المكتبة أسماء الكتب
   المتوفرة ومؤلفيها وباركودها وتصنيفها فقط — بلا أسعار ولا كميات.
   ============================================================

   خطوات الرفع (مرة واحدة، من أي جهاز فيه إنترنت):

   1. سجّل في dash.cloudflare.com (مجاناً، بلا بطاقة).

   2. Storage & Databases ← KV ← Create a namespace
      سمّه: SHOP_DATA

   3. Compute (Workers) ← Create ← Start from Hello World ←
      سمّه مثلاً: maktaba-sync ← Deploy

   4. افتح الـ Worker ← Edit code ← امسح كل الموجود ←
      الصق هذا الملف كاملاً ← Deploy

   5. Settings ← Bindings ← Add ← KV Namespace
        Variable name: SHOP
        KV namespace:  SHOP_DATA
      ولمزامنة 4.0 (قرار 0023): Storage & Databases ← D1 ← Create، سمّها
      maktaba_sync، ثم في الـ Worker: Settings ← Bindings ← Add ← D1 database
        Variable name: DB
        D1 database:   maktaba_sync
      (الجداول يُنشئها الـ Worker وحده عند أول ربط.)
      ثم Add ← Secret (أو Environment Variable)
        Variable name: SHOP_SECRET
        Value: اختر كلمة سر طويلة، مثلاً:  Maktaba#Nour!2026$Libya
      ثم Deploy مرة أخرى.

   6. انسخ عنوان الـ Worker (شكله: https://maktaba-sync.<اسمك>.workers.dev)
      وضعه مع نفس كلمة السر في كل جهاز:
      - 4.0: الإعدادات ← الربط بين الأجهزة والفروع ← «هذا جهاز المحل» على
        جهاز محل كل فرع، و«جهاز ثانٍ لفرع مربوط» على الأجهزة الأخرى.
      - 3.x: المخزون ← إعداد الربط، ورمز فرع مختلف لكل فرع.

   مهم: إن كان workers.dev محجوباً عند مزوّد الإنترنت عندك،
   اربط نطاقاً خاصاً بك على نفس الـ Worker من Settings ← Domains
   وضع عنوان النطاق بدل عنوان workers.dev.
   ============================================================ */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,X-Shop-Key",
  "Access-Control-Expose-Headers": "X-Base,X-Ver,X-At,X-N,X-From,X-To",
};

/* فهرس ملفات KV (رموز الفروع والهواتف). أول مرة بلا فهرس: يُبنى من list مرة واحدة */
const KV_INDEX = "index:branches";
/* فوق هذا الحجم (بايتاً) لقطة الفرع تُحفظ بلا تحويل ولا تحليل (حدّ وقت الحساب): انظر /put */
const BIG_PUT = 65536;
const UTF8_ENC = new TextEncoder(), UTF8_DEC = new TextDecoder();

/* أين كائن JSON الكامل في البايتات: [البداية، النهاية بعد آخر «}»]، أو null إن لم يكن كاملاً (مقطوعاً، أو
   بعده شيء). الأقواس والعلامات حروف إنجليزية، وبايتات الحرف العربي في UTF-8 لا تكون منها أبداً، فيُعدّ على
   البايتات بلا تحويل لنص. يكفي ليُرفض المقطوع؛ الصحة الكاملة من كاتبه (المنظومة: JSON.stringify) */
function jsonSpan(b) {
  let n = b.length, i = 0;
  while (n > 0 && (b[n - 1] === 32 || b[n - 1] === 10 || b[n - 1] === 13 || b[n - 1] === 9)) n--;
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) i = 3;
  while (i < n && (b[i] === 32 || b[i] === 10 || b[i] === 13 || b[i] === 9)) i++;
  if (b[i] !== 123 || b[n - 1] !== 125) return null;
  const start = i;
  let depth = 0, inStr = false;
  for (; i < n; i++) {
    const c = b[i];
    if (inStr) { if (c === 92) i++; else if (c === 34) inStr = false; continue; }
    if (c === 34) inStr = true;
    else if (c === 123 || c === 91) depth++;
    else if (c === 125 || c === 93) {
      if (--depth < 0) return null;
      if (depth === 0 && i !== n - 1) return null;
    }
  }
  return depth === 0 && !inStr ? [start, n] : null;
}
async function kvIndex(env) {
  const raw = await env.SHOP.get(KV_INDEX);
  if (raw) { try { const a = JSON.parse(raw); if (Array.isArray(a)) return a; } catch { } }
  const ids = [];
  let cursor;
  do {
    const listed = await env.SHOP.list({ prefix: "branch:", cursor });
    for (const k of listed.keys) ids.push(k.name.slice(7));
    cursor = listed.list_complete ? undefined : listed.cursor;
  } while (cursor);
  await env.SHOP.put(KV_INDEX, JSON.stringify(ids));
  return ids;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

// مقارنة لا تتأثر بتوقيت التنفيذ
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* قائمة الكتب العامة لموقع المكتبة: بلا مفتاح، ولا يخرج منها إلا
   العنوان والمؤلف والباركود والتصنيف للكتب المتوفرة — لا أسعار ولا كميات.
   تُحفظ 5 دقائق في ذاكرة Cloudflare فلا تُستهلك قراءات KV مع كل زائر. */
async function catalog(request, env, ctx) {
  const url = new URL(request.url);
  const want = (url.searchParams.get("branch") || "").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
  const cache = caches.default;
  const cacheKey = new Request(url.origin + "/catalog?branch=" + want);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  let snap = null;
  if (want) {
    // فرع محدد: قراءة واحدة فقط؛ وإن لم يوجد لا نمسح كل الفروع (حتى لا تُستنزف القراءات)
    try { snap = JSON.parse(await env.SHOP.get("branch:" + want) || "null"); } catch { }
  } else {
    const listed = await env.SHOP.list({ prefix: "branch:" });
    for (const k of listed.keys) {
      try {
        const s = JSON.parse(await env.SHOP.get(k.name) || "null");
        if (s && s.kind !== "phone") { snap = s; break; }
      } catch { }
    }
  }
  if (!snap || snap.kind === "phone") {
    const miss = new Response(JSON.stringify({ ok: false, error: "لا توجد بيانات" }), {
      status: 404, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=120", ...CORS },
    });
    if (ctx) ctx.waitUntil(cache.put(cacheKey, miss.clone()));
    return miss;
  }

  const books = (snap.items || [])
    .filter(it => it && it.t === "book" && Number(it.q) > 0 && it.n)
    .map(it => [String(it.n).slice(0, 300), String(it.a || "").slice(0, 200),
                String(it.b || it.k || "").slice(0, 40), String(it.c || "").slice(0, 300)]);
  const res = new Response(JSON.stringify({ ok: true, at: snap.at || snap.serverAt || "", books }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300",
               "X-Content-Type-Options": "nosniff", ...CORS },
  });
  if (ctx) ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

/* ============================================================
   مزامنة 4.0 (قرار 0023) على قاعدة D1 باسم DB
   ------------------------------------------------------------
   - جهاز المحل (الأساسي) يرفع سجل تغييراته قطعاً متتالية، ونسخة كاملة
     من قاعدته عند الربط وكل يوم. الجهاز الثاني يبدأ من النسخة ثم يطبّق
     القطع بعدها بالترتيب، فتصير قاعدته مثل قاعدة المحل.
   - ما يفعله الجهاز الثاني (إضافة كتاب، بيعة...) يصل هنا أمراً، وجهاز
     المحل ينفّذه بقواعده نفسها ثم يرجع للثاني مع السجل: لا رقم فاتورة
     مكرر ولا كتاب مرتين.
   - كل فرع يرفع قائمة كتبه (الكمية والسعر والمكان) ليراها الفرع الآخر.
   الخادم لا يفهم البيانات ولا يفكّها: نصوص مضغوطة يحفظها ويعيدها كما
   هي، فيبقى كل طلب في حدود 10 ميلي ثانية المجانية.
   ============================================================ */

const V2_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS v2_branch(branch TEXT PRIMARY KEY, main TEXT NOT NULL DEFAULT '', chain TEXT NOT NULL DEFAULT '', " +
    "snap INTEGER NOT NULL DEFAULT -1, snap_ver INTEGER NOT NULL DEFAULT 0, snap_parts INTEGER NOT NULL DEFAULT 0, snap_at INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS v2_device(branch TEXT NOT NULL, device TEXT NOT NULL, role TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', " +
    "seen INTEGER NOT NULL, PRIMARY KEY(branch, device))",
  "CREATE TABLE IF NOT EXISTS v2_part(branch TEXT NOT NULL, kind TEXT NOT NULL, ver TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, " +
    "PRIMARY KEY(branch, kind, ver, part))",
  "CREATE TABLE IF NOT EXISTS v2_log(branch TEXT NOT NULL, chain TEXT NOT NULL, seq_from INTEGER NOT NULL, seq_to INTEGER NOT NULL, " +
    "ver INTEGER NOT NULL, at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(branch, chain, seq_from))",
  "CREATE TABLE IF NOT EXISTS v2_cmd(id INTEGER PRIMARY KEY AUTOINCREMENT, branch TEXT NOT NULL, device TEXT NOT NULL, n INTEGER NOT NULL, " +
    "at INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE(branch, device, n))",
  /* آخر أمر للفرع، والأوامر بعد رقم: بالفهرس صف واحد. بدونه كان كل تسليم (كل دقيقة من كل كمبيوتر) وكل سؤال
     من جهاز المحل يقرأ أوامر الفرع كلها، والجدول لا يصغر: الحد المجاني في D1 خمسة ملايين صف مقروء في اليوم،
     ووصلت مصراتة وحدها 96% منه (2026-11-25) */
  "CREATE INDEX IF NOT EXISTS v2_cmd_branch ON v2_cmd(branch, id)",
  "CREATE TABLE IF NOT EXISTS v2_catalog(branch TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', " +
    "n INTEGER NOT NULL DEFAULT 0, ver TEXT NOT NULL, parts INTEGER NOT NULL, at INTEGER NOT NULL)",
  /* ما تغيّر في قائمة الفرع بعد آخر نشر كامل (base): الهواتف تأخذه كل دقيقة بدل القائمة كلها */
  "CREATE TABLE IF NOT EXISTS v2_delta(branch TEXT PRIMARY KEY, base TEXT NOT NULL, ver TEXT NOT NULL, n INTEGER NOT NULL, " +
    "at INTEGER NOT NULL, data TEXT NOT NULL)",
  /* هاتف فُكّ ربطه من المنظومة: تسليمه يُرفض حتى يُربط من جديد (رمز جهاز جديد) */
  "CREATE TABLE IF NOT EXISTS v2_block(branch TEXT NOT NULL, device TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(branch, device))",
];
const V2_MAX_BODY = 1900000;          // صف D1 حدّه 2 ميغا: القطعة الواحدة أقل منه
const V2_MAIN_STALE = 7 * 86400000;   // جهاز محل لم يظهر أسبوعاً يمكن أن يحلّ غيره محله
const V2_KEEP_LOGS = 7 * 86400000;    // قطع السجل قبل آخر نسخة تبقى أسبوعاً للأجهزة المتأخرة

let v2Ready = false;
async function v2Init(db) {
  if (v2Ready) return;
  await db.batch(V2_SCHEMA.map(s => db.prepare(s)));
  v2Ready = true;
}

/* أقصى حجم لأمر واحد من جهاز ثانٍ (بالحروف). صف D1 حتى 2 ميغابايت، والحرف العربي بايتان.
   كان 200 ألف: حفظ كبير من جهاز ثانٍ (تعديل آلاف الكتب) كان يُرفض فيتوقف كل ما بعده.
   البرنامج يقسم الحفظ الكبير أوامر صغيرة، وهذا الحدّ لسجل واحد كبير */
const V2_CMD_MAX = 900000;

function v2Text(text, headers) {
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", ...(headers || {}), ...CORS } });
}

function v2Int(q, k, def) {
  const v = q.get(k);
  if (v === null || v === "") {
    if (def !== undefined) return def;
    throw new Error("الحقل " + k + " ناقص");
  }
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error("الحقل " + k + " ليس رقماً صحيحاً");
  return n;
}

function v2Id(q, k, re) {
  const v = String(q.get(k) || "").trim().toLowerCase();
  if (!re.test(v)) throw new Error("الحقل " + k + " غير صالح");
  return v;
}
const RE_BRANCH = /^[a-z0-9._-]{1,40}$/;
const RE_TOKEN = /^[a-z0-9]{8,40}$/;

async function v2Branch(db, branch) {
  return await db.prepare("SELECT * FROM v2_branch WHERE branch = ?").bind(branch).first();
}

async function v2IsMain(db, branch, device) {
  const b = await v2Branch(db, branch);
  return !!b && b.main === device;
}

/* آخر رقم في سجل سلسلة الفرع الحالية، أو رقم نسختها إن لم يبقَ فيه شيء. النسخة
   اليومية قد تُؤخذ وجهاز المحل لم يرفع آخر ما قبلها بعد: السجل يكمل من حيث وقف،
   ولا تُحسب النسخة نهايته.
   القطع متتالية بلا فجوة ولا تداخل (رفع القطعة يرفض غير ذلك)، فآخر قطعة بدايةً هي آخرها نهايةً: صف واحد
   بالمفتاح. كان MAX(seq_to) يقرأ قطع السلسلة كلها (أسبوع من القطع) في كل تسليم وكل رفع */
async function v2LogTo(db, b) {
  if (!b || !b.chain) return -1;
  const r = await db.prepare("SELECT seq_to AS t FROM v2_log WHERE branch = ? AND chain = ? ORDER BY seq_from DESC LIMIT 1")
    .bind(b.branch, b.chain).first();
  return r && r.t !== null ? r.t : b.snap;
}

async function v2Body(request) {
  const text = await request.text();
  if (text.length > V2_MAX_BODY) throw Object.assign(new Error("القطعة أكبر من حدّ الخادم"), { status: 413 });
  return text;
}

async function v2(request, env, op, q) {
  const db = env.DB;
  await v2Init(db);
  const now = Date.now();
  const branch = v2Id(q, "branch", RE_BRANCH);

  /* كل جهاز يسلّم كل دقيقة: يُسجَّل، ويعرف آخر ما عند الخادم. الهاتف أيضاً (role=phone): يظهر
     باسمه في «الأجهزة المربوطة»، ويعرف رقم آخر تغييرات القائمة في الرد نفسه */
  if (op === "hello" && request.method === "GET") {
    const device = v2Id(q, "device", RE_TOKEN);
    const role = q.get("role") === "main" ? "main" : q.get("role") === "phone" ? "phone" : "second";
    const name = String(q.get("name") || "").slice(0, 80);
    if (role === "phone") {
      const blocked = await db.prepare("SELECT 1 AS k FROM v2_block WHERE branch = ? AND device = ?").bind(branch, device).first();
      if (blocked) return json({ ok: false, code: "unlinked", error: "فُكّ ربط هذا الهاتف من المنظومة" }, 410);
      await db.prepare("INSERT INTO v2_device(branch, device, role, name, seen) VALUES(?, ?, 'phone', ?, ?) " +
        "ON CONFLICT(branch, device) DO UPDATE SET role = 'phone', name = excluded.name, seen = excluded.seen")
        .bind(branch, device, name, now).run();
      const d = await db.prepare("SELECT base, ver, n, at FROM v2_delta WHERE branch = ?").bind(branch).first();
      return json({ ok: true, now, delta: d || null });
    }
    await db.prepare("INSERT INTO v2_device(branch, device, role, name, seen) VALUES(?, ?, ?, ?, ?) " +
      "ON CONFLICT(branch, device) DO UPDATE SET role = excluded.role, name = excluded.name, seen = excluded.seen")
      .bind(branch, device, role, name, now).run();
    let b = await v2Branch(db, branch);
    if (!b) {
      await db.prepare("INSERT OR IGNORE INTO v2_branch(branch) VALUES(?)").bind(branch).run();
      b = await v2Branch(db, branch);
    }
    if (role === "main" && b.main !== device) {
      const cur = b.main ? await db.prepare("SELECT name, seen FROM v2_device WHERE branch = ? AND device = ?").bind(branch, b.main).first() : null;
      if (cur && now - cur.seen < V2_MAIN_STALE && q.get("force") !== "1") {
        return json({ ok: false, code: "main-taken", error: "جهاز آخر مسجّل جهازَ المحل لهذا الفرع",
                      main: { device: b.main, name: cur.name, seen: cur.seen } }, 409);
      }
      await db.prepare("UPDATE v2_branch SET main = ? WHERE branch = ?").bind(device, branch).run();
      b = await v2Branch(db, branch);
    }
    const main = b.main ? await db.prepare("SELECT device, name, seen FROM v2_device WHERE branch = ? AND device = ?").bind(branch, b.main).first() : null;
    const cmd = await db.prepare("SELECT id AS m FROM v2_cmd WHERE branch = ? ORDER BY id DESC LIMIT 1").bind(branch).first();
    const cat = await db.prepare("SELECT MAX(at) AS m FROM v2_catalog WHERE branch <> ?").bind(branch).first();
    return json({
      ok: true, now, main: main || null, chain: b.chain,
      snap: b.snap >= 0 && b.chain ? { id: b.snap, ver: b.snap_ver, parts: b.snap_parts, at: b.snap_at } : null,
      logTo: await v2LogTo(db, b), cmdMax: cmd && cmd.m !== null ? cmd.m : 0, catalogsAt: cat && cat.m !== null ? cat.m : 0,
      cmdChars: V2_CMD_MAX,
    });
  }

  /* نسخة كاملة من قاعدة المحل، قطعة قطعة. اكتمالها يجعلها بداية السلسلة */
  if (op === "snap" && request.method === "POST") {
    const device = v2Id(q, "device", RE_TOKEN), chain = v2Id(q, "chain", RE_TOKEN);
    const id = v2Int(q, "id"), ver = v2Int(q, "ver"), part = v2Int(q, "part"), parts = v2Int(q, "parts");
    if (parts < 1 || parts > 500 || part < 0 || part >= parts) throw new Error("رقم القطعة غير صالح");
    if (!(await v2IsMain(db, branch, device))) return json({ ok: false, code: "not-main", error: "هذا الجهاز ليس جهاز المحل" }, 409);
    const key = chain + ":" + id;
    await db.prepare("INSERT OR REPLACE INTO v2_part(branch, kind, ver, part, data) VALUES(?, 'snap', ?, ?, ?)")
      .bind(branch, key, part, await v2Body(request)).run();
    const have = await db.prepare("SELECT COUNT(*) AS n FROM v2_part WHERE branch = ? AND kind = 'snap' AND ver = ?").bind(branch, key).first();
    if (have.n < parts) return json({ ok: true, complete: false });
    await db.batch([
      db.prepare("UPDATE v2_branch SET chain = ?, snap = ?, snap_ver = ?, snap_parts = ?, snap_at = ? WHERE branch = ?")
        .bind(chain, id, ver, parts, now, branch),
      db.prepare("DELETE FROM v2_part WHERE branch = ? AND kind = 'snap' AND ver <> ?").bind(branch, key),
      db.prepare("DELETE FROM v2_log WHERE branch = ? AND chain <> ?").bind(branch, chain),
      db.prepare("DELETE FROM v2_log WHERE branch = ? AND chain = ? AND seq_to <= ? AND at < ?").bind(branch, chain, id, now - V2_KEEP_LOGS),
    ]);
    return json({ ok: true, complete: true });
  }

  if (op === "snap-part" && request.method === "GET") {
    const chain = v2Id(q, "chain", RE_TOKEN), id = v2Int(q, "id"), part = v2Int(q, "part");
    const r = await db.prepare("SELECT data FROM v2_part WHERE branch = ? AND kind = 'snap' AND ver = ? AND part = ?")
      .bind(branch, chain + ":" + id, part).first();
    if (!r) return json({ ok: false, code: "gone", error: "النسخة تغيّرت، يُعاد التحميل" }, 410);
    return v2Text(r.data);
  }

  /* قطعة من سجل التغييرات: متتالية بلا فجوة، ومن جهاز المحل وحده */
  if (op === "log" && request.method === "POST") {
    const device = v2Id(q, "device", RE_TOKEN), chain = v2Id(q, "chain", RE_TOKEN);
    const from = v2Int(q, "from"), to = v2Int(q, "to"), ver = v2Int(q, "ver");
    if (to < from) throw new Error("قطعة فارغة");
    const b = await v2Branch(db, branch);
    if (!b || b.main !== device) return json({ ok: false, code: "not-main", error: "هذا الجهاز ليس جهاز المحل" }, 409);
    if (b.chain !== chain) return json({ ok: false, code: "chain", error: "السلسلة تغيّرت" }, 409);
    const last = await v2LogTo(db, b);
    if (to <= last) return json({ ok: true, dup: true, last });
    if (from !== last + 1) return json({ ok: false, code: "gap", error: "فجوة في السجل", last }, 409);
    await db.prepare("INSERT INTO v2_log(branch, chain, seq_from, seq_to, ver, at, data) VALUES(?, ?, ?, ?, ?, ?, ?)")
      .bind(branch, chain, from, to, ver, now, await v2Body(request)).run();
    return json({ ok: true, last: to });
  }

  /* القطعة التي فيها الرقم بعد after. 204 = لا جديد، 410 = قُصّت (يُعاد من النسخة) */
  if (op === "log" && request.method === "GET") {
    const chain = v2Id(q, "chain", RE_TOKEN), after = v2Int(q, "after");
    const b = await v2Branch(db, branch);
    if (!b || b.chain !== chain) return json({ ok: false, code: "chain", error: "السلسلة تغيّرت، يُعاد التحميل من النسخة" }, 409);
    /* القطعة التي فيها الرقم المطلوب هي آخر قطعة تبدأ عنده أو قبله (القطع متتالية): صف واحد بالمفتاح، وبياناتها
       لا تُقرأ إلا إن كانت تحويه. كان الشرطان معاً يقرآن القطع من أولها في كل سؤال، ولو كان الجواب «لا جديد»
       (جهاز ثانٍ في طرابلس يسأل كل 4 ثوانٍ) */
    const want = after + 1;
    const r = await db.prepare("SELECT seq_from, seq_to, ver, CASE WHEN seq_to >= ? THEN data END AS data FROM v2_log " +
      "WHERE branch = ? AND chain = ? AND seq_from <= ? ORDER BY seq_from DESC LIMIT 1").bind(want, branch, chain, want).first();
    if (r && r.seq_to >= want) return v2Text(r.data, { "X-From": String(r.seq_from), "X-To": String(r.seq_to), "X-Ver": String(r.ver) });
    if (after >= await v2LogTo(db, b)) return new Response(null, { status: 204, headers: CORS });
    return json({ ok: false, code: "gone", error: "قطع السجل القديمة حُذفت، يُعاد التحميل من النسخة" }, 410);
  }

  /* أمر من جهاز ثانٍ: مرة واحدة ولو أُرسل مرتين */
  if (op === "cmd" && request.method === "POST") {
    const device = v2Id(q, "device", RE_TOKEN), n = v2Int(q, "n");
    const known = await db.prepare("SELECT 1 AS k FROM v2_device WHERE branch = ? AND device = ?").bind(branch, device).first();
    if (!known) return json({ ok: false, code: "unknown-device", error: "جهاز غير مسجّل" }, 409);
    const data = await v2Body(request);
    if (data.length > V2_CMD_MAX) return json({ ok: false, code: "too-big", error: "الأمر أكبر من المسموح" }, 413);
    await db.prepare("INSERT OR IGNORE INTO v2_cmd(branch, device, n, at, data) VALUES(?, ?, ?, ?, ?)").bind(branch, device, n, now, data).run();
    const r = await db.prepare("SELECT id FROM v2_cmd WHERE branch = ? AND device = ? AND n = ?").bind(branch, device, n).first();
    return json({ ok: true, id: r.id });
  }

  /* تغييرات القائمة بعد آخر نشر كامل: جهاز المحل يكتبها (صف واحد يُستبدل)، والهواتف تقرأها */
  if (op === "catdelta" && request.method === "POST") {
    const device = v2Id(q, "device", RE_TOKEN), base = v2Id(q, "base", RE_TOKEN), ver = v2Id(q, "ver", RE_TOKEN);
    if (!(await v2IsMain(db, branch, device))) return json({ ok: false, code: "not-main", error: "هذا الجهاز ليس جهاز المحل" }, 409);
    await db.prepare("INSERT INTO v2_delta(branch, base, ver, n, at, data) VALUES(?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(branch) DO UPDATE SET base = excluded.base, ver = excluded.ver, n = excluded.n, at = excluded.at, data = excluded.data")
      .bind(branch, base, ver, v2Int(q, "n", 0), now, await v2Body(request)).run();
    return json({ ok: true });
  }

  if (op === "catdelta" && request.method === "GET") {
    const r = await db.prepare("SELECT base, ver, n, at, data FROM v2_delta WHERE branch = ?").bind(branch).first();
    if (!r) return new Response(null, { status: 204, headers: CORS });
    return v2Text(r.data, { "X-Base": r.base, "X-Ver": r.ver, "X-At": String(r.at), "X-N": String(r.n) });
  }

  /* فك ربط جهاز من «الأجهزة المربوطة» (جهاز المحل وحده): يخرج من القائمة، والهاتف يُرفض تسليمه */
  if (op === "unlink" && request.method === "POST") {
    const device = v2Id(q, "device", RE_TOKEN), target = v2Id(q, "target", RE_TOKEN);
    const b = await v2Branch(db, branch);
    if (!b || b.main !== device) return json({ ok: false, code: "not-main", error: "فك الربط من جهاز المحل وحده" }, 409);
    if (target === b.main) return json({ ok: false, code: "main", error: "جهاز المحل لا يُفك ربطه من هنا" }, 409);
    const row = await db.prepare("SELECT role FROM v2_device WHERE branch = ? AND device = ?").bind(branch, target).first();
    const batch = [db.prepare("DELETE FROM v2_device WHERE branch = ? AND device = ?").bind(branch, target)];
    if (row && row.role === "phone") batch.push(db.prepare("INSERT OR REPLACE INTO v2_block(branch, device, at) VALUES(?, ?, ?)").bind(branch, target, now));
    await db.batch(batch);
    return json({ ok: true, phone: !!(row && row.role === "phone") });
  }

  /* أجهزة الفرع وآخر تسليم لكل جهاز (للمدير: كم جهازاً مربوطاً، ومتى آخر تحديث) — قراءة فقط */
  if (op === "devices" && request.method === "GET") {
    const b = await v2Branch(db, branch);
    const r = await db.prepare("SELECT device, role, name, seen FROM v2_device WHERE branch = ? ORDER BY seen DESC LIMIT 50").bind(branch).all();
    return json({ ok: true, now, main: b ? b.main : null, devices: r.results || [] });
  }

  if (op === "cmds" && request.method === "GET") {
    const after = v2Int(q, "after", 0), limit = Math.min(Math.max(v2Int(q, "limit", 50), 1), 200);
    const r = await db.prepare("SELECT id, device, n, at, data FROM v2_cmd WHERE branch = ? AND id > ? ORDER BY id LIMIT ?").bind(branch, after, limit).all();
    return json({ ok: true, cmds: r.results || [] });
  }

  /* قائمة كتب الفرع للفروع الأخرى، قطعة قطعة. اكتمالها يحلّ محل السابقة */
  if (op === "catalog" && request.method === "POST") {
    const device = v2Id(q, "device", RE_TOKEN), ver = v2Id(q, "ver", RE_TOKEN);
    const part = v2Int(q, "part"), parts = v2Int(q, "parts"), n = v2Int(q, "n", 0);
    if (parts < 1 || parts > 100 || part < 0 || part >= parts) throw new Error("رقم القطعة غير صالح");
    if (!(await v2IsMain(db, branch, device))) return json({ ok: false, code: "not-main", error: "هذا الجهاز ليس جهاز المحل" }, 409);
    await db.prepare("INSERT OR REPLACE INTO v2_part(branch, kind, ver, part, data) VALUES(?, 'cat', ?, ?, ?)")
      .bind(branch, ver, part, await v2Body(request)).run();
    const have = await db.prepare("SELECT COUNT(*) AS c FROM v2_part WHERE branch = ? AND kind = 'cat' AND ver = ?").bind(branch, ver).first();
    if (have.c < parts) return json({ ok: true, complete: false });
    await db.batch([
      db.prepare("INSERT INTO v2_catalog(branch, name, city, n, ver, parts, at) VALUES(?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(branch) DO UPDATE SET name = excluded.name, city = excluded.city, n = excluded.n, ver = excluded.ver, parts = excluded.parts, at = excluded.at")
        .bind(branch, String(q.get("name") || "").slice(0, 80), String(q.get("city") || "").slice(0, 40), n, ver, parts, now),
      db.prepare("DELETE FROM v2_part WHERE branch = ? AND kind = 'cat' AND ver <> ?").bind(branch, ver),
    ]);
    return json({ ok: true, complete: true });
  }

  if (op === "catalogs" && request.method === "GET") {
    const r = await db.prepare("SELECT branch, name, city, n, ver, parts, at FROM v2_catalog ORDER BY branch").all();
    return json({ ok: true, catalogs: r.results || [] });
  }

  if (op === "catalog-part" && request.method === "GET") {
    const ver = v2Id(q, "ver", RE_TOKEN), part = v2Int(q, "part");
    const r = await db.prepare("SELECT data FROM v2_part WHERE branch = ? AND kind = 'cat' AND ver = ? AND part = ?").bind(branch, ver, part).first();
    if (!r) return json({ ok: false, code: "gone", error: "القائمة تغيّرت" }, 410);
    return v2Text(r.data);
  }

  return json({ ok: false, error: "المسار غير معروف" }, 404);
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (!env.SHOP_SECRET) return json({ ok: false, error: "SHOP_SECRET غير مضبوط" }, 500);

    const url = new URL(request.url);
    const v2At = url.pathname.indexOf("/v2/");
    if (v2At >= 0) {
      const key = request.headers.get("X-Shop-Key") || "";
      if (!safeEqual(key, env.SHOP_SECRET)) return json({ ok: false, error: "unauthorized" }, 401);
      if (!env.DB) return json({ ok: false, code: "no-d1", error: "قاعدة D1 باسم DB غير مربوطة بالـ Worker — راجع الخطوة 5" }, 501);
      try { return await v2(request, env, url.pathname.slice(v2At + 4).replace(/\/+$/, ""), url.searchParams); }
      catch (e) { return json({ ok: false, error: String(e && e.message || e) }, e && e.status || 400); }
    }

    if (!env.SHOP) return json({ ok: false, error: "ربط KV باسم SHOP غير موجود" }, 500);

    if (url.pathname.replace(/\/+$/, "").endsWith("/catalog") && request.method === "GET") {
      return catalog(request, env, ctx);
    }

    const key = request.headers.get("X-Shop-Key") || "";
    if (!safeEqual(key, env.SHOP_SECRET)) return json({ ok: false, error: "unauthorized" }, 401);

    const path = url.pathname.replace(/\/+$/, "");

    // رفع لقطة فرع واحد
    if (path.endsWith("/put") && request.method === "POST") {
      /* وقت الحساب في الخطة المجانية 10 ميلي ثانية. لقطة المحل (مصراتة) نصف ميغا وأكثر، وكان يُصرف عليها:
         تحويل البايتات لنص (عربي: 3.5 ms) ثم التحليل (2.6) ثم إعادة الكتابة (3.2) ثم بايتات من جديد — فوق
         الحدّ فيردّ Cloudflare بالرمز 503. الآن اللقطة الكبيرة تبقى بايتات: يُفحص أنها كائن JSON كامل
         (الأقواس متوازنة خارج النصوص، على البايتات مباشرة: 1.5 ms)، ورمز الفرع من أولها (المنظومة تكتبه
         أول شيء)، وتُحفظ كما وصلت ومعها serverAt. الصغيرة (الهواتف) تُحلَّل كاملة كما كانت */
      const buf = new Uint8Array(await request.arrayBuffer());
      let id = "", body = null;
      if (buf.length > BIG_PUT) {
        const span = jsonSpan(buf);
        const m = span && /^\{\s*"branch"\s*:\s*\{\s*"id"\s*:\s*"([^"\\]{1,40})"/.exec(UTF8_DEC.decode(buf.subarray(span[0], Math.min(span[1], span[0] + 512))));
        if (m) {
          id = m[1].trim();
          const tail = UTF8_ENC.encode(',"serverAt":' + JSON.stringify(new Date().toISOString()) + "}");
          body = new Uint8Array(span[1] - span[0] - 1 + tail.length);
          body.set(buf.subarray(span[0], span[1] - 1), 0);
          body.set(tail, span[1] - span[0] - 1);
          body = body.buffer;
        }
      }
      if (body === null) {
        const raw = UTF8_DEC.decode(buf).trim();
        let snap;
        try { snap = JSON.parse(raw); }
        catch { return json({ ok: false, error: "محتوى غير صالح" }, 400); }
        id = snap && typeof snap === "object" && !Array.isArray(snap) && snap.branch ? String(snap.branch.id || "").trim() : "";
        body = raw.slice(0, -1) + ',"serverAt":' + JSON.stringify(new Date().toISOString()) + "}";
      }
      if (!id || !/^[a-z0-9._-]{1,40}$/i.test(id)) {
        return json({ ok: false, error: "رمز فرع غير صالح" }, 400);
      }
      await env.SHOP.put("branch:" + id.toLowerCase(), body, {
        expirationTtl: 60 * 60 * 24 * 120,   // يُنظَّف تلقائياً بعد 120 يوماً بلا تحديث
      });
      /* فهرس الملفات: /all يقرؤه بدل SHOP.list (الخطة المجانية: ألف list في اليوم فقط،
         ومئة ألف قراءة). يُكتب حين يظهر ملف جديد فقط (فرع أو هاتف جديد) */
      const ids = await kvIndex(env);
      if (ids.indexOf(id.toLowerCase()) < 0) {
        ids.push(id.toLowerCase());
        await env.SHOP.put(KV_INDEX, JSON.stringify(ids));
      }
      return json({ ok: true });
    }

    // قراءة لقطات كل الفروع
    /* v: 3 = بالفهرس (المنظومة والتطبيق يحدّثان كل دقيقة بلا خوف من حدّ list).
       الملفات كما كُتبت (JSON صالح من /put) بلا تحليل: أقل وقت حساب */
    if (path.endsWith("/all") && request.method === "GET") {
      /* بايتات كما هي: تحويل كل لقطة لنص ثم الردّ بايتات من جديد كان يأخذ وحده قرابة حدّ وقت الحساب */
      const ids = await kvIndex(env);
      const parts = [], live = [];
      let size = 0;
      for (const id of ids) {
        const v = await env.SHOP.get("branch:" + id, { type: "arrayBuffer" });
        if (!v || !v.byteLength) continue;        // انتهى عمره (120 يوماً بلا تحديث)
        const u = new Uint8Array(v);
        parts.push(u); live.push(id); size += u.length;
      }
      if (live.length !== ids.length) await env.SHOP.put(KV_INDEX, JSON.stringify(live));
      const pre = UTF8_ENC.encode('{"ok":true,"v":3,"branches":['), post = UTF8_ENC.encode("]}");
      const out = new Uint8Array(pre.length + size + Math.max(parts.length - 1, 0) + post.length);
      let o = 0;
      out.set(pre, o); o += pre.length;
      parts.forEach((u, k) => { if (k) out[o++] = 44; out.set(u, o); o += u.length; });
      out.set(post, o);
      return new Response(out, { headers: { "Content-Type": "application/json; charset=utf-8", ...CORS } });
    }

    return json({ ok: false, error: "المسار غير معروف" }, 404);
  },
};
