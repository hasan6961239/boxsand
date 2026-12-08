/* ============================================================
   dev-panel.js — لوحة المطور لـ«منظومة خوارزم للمكاتب» (قرار 0034)
   ------------------------------------------------------------
   خادم واحد في حساب Cloudflare متاع صاحب المنظومة. كل كمبيوتر في كل مكتبة
   يبعتله تقريراً كل 10 دقائق (مختوماً بختم التراخيص)، واللوحة تعرض كل المكتبات:
   الاشتراك، الأجهزة، الأخطاء، النسخ الاحتياطية، استخدام Cloudflare، وبياناتهم
   لما تطلبها (بلا سعر شراء ولا ربح ولا كلمات سر — هذي ما تطلعش من المكتبة أبداً).
   ومنها: رسالة، كود تجديد، قفل وفتح، تشغيل وإطفاء الصفحات والمميزات.
   ============================================================

   خطوات الرفع (مرة واحدة):

   1. Storage & Databases ← D1 ← Create، سمّها: khwarizm_panel

   2. Compute (Workers) ← Create ← Start from Hello World ←
      سمّه مثلاً: khwarizm-panel ← Deploy

   3. افتح الـ Worker ← Edit code ← امسح كل الموجود ← الصق هذا الملف كاملاً ← Deploy

   4. Settings ← Bindings ← Add ← D1 database
        Variable name: DB
        D1 database:   khwarizm_panel

   5. Settings ← Variables and Secrets ← Add ← النوع Secret:
        DEV_PASSWORD   كلمة سر اللوحة (12 حرفاً على الأقل)
        LIC_SEAL       ختم التراخيص نفسه اللي في تطبيق «تراخيص خوارزم»
      واختياري (استخدام Cloudflare لكل مكتبة):
        CF_ACCOUNT_ID  رقم الحساب (يبان في الصفحة الرئيسية لـ Cloudflare)
        CF_API_TOKEN   My Profile ← API Tokens ← Create Token ← Custom:
                       Account ← Account Analytics ← Read
      ثم Deploy مرة أخرى. (الجداول يُنشئها الـ Worker وحده.)

   6. عنوان الـ Worker (https://khwarizm-panel.xxxx.workers.dev/) يُكتب وقت بناء المنظومة:
        KHW_PANEL=https://khwarizm-panel.xxxx.workers.dev/

   المسارات:
     POST /r/report        تقرير من كمبيوتر في مكتبة (X-Khw-Sig)، والرد أوامره مختومة
     POST /r/data?...      قطعة من بيانات المكتبة (لما تطلبها من اللوحة)
     /a/...                اللوحة نفسها (كلمة السر، كوكي)
   ============================================================ */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", CROCK = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const enc = new TextEncoder();
const HOUR = 3600e3, DAY = 24 * HOUR;
const SESSION_MS = 12 * HOUR, FAIL_MAX = 5, FAIL_WAIT = 15 * 60e3;
const PART_MAX = 800000;

let ready = false, keyCache = { seal: null, key: null };

function json(o, status, extra) {
  return new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, extra || {}) });
}
function str(v, n) { return String(v == null ? "" : v).slice(0, n || 200); }
function clean8(v) { const s = String(v || "").replace(/\D/g, ""); return s.length === 8 ? s : ""; }

function b32dec(s) {
  let bits = 0, val = 0; const out = [];
  s = String(s || "").trim().toUpperCase().replace(/[\s=]/g, "");
  for (const ch of s) {
    const x = B32.indexOf(ch);
    if (x < 0) return null;
    val = ((val << 5) | x) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((val >> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function sealKey(env) {
  if (keyCache.seal === env.LIC_SEAL && keyCache.key) return keyCache.key;
  const raw = b32dec(env.LIC_SEAL);
  if (!raw || raw.length < 16) return null;
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  keyCache = { seal: env.LIC_SEAL, key };
  return key;
}
function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join(""); }
async function mac(env, prefix, body) {
  const key = await sealKey(env);
  if (!key) return null;
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(prefix + body)));
}
function same(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length || a.length === 0) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function sha(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(String(s)))); }
function rand(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return hex(b); }

/* كود الترخيص (src/License.cs، تطبيق «تراخيص خوارزم»): 12 حرفاً = يوم القفل مخلوطاً + 46 بتاً HMAC */
async function bitsTop(key, msg, n) {
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return new DataView(sig).getBigUint64(0) >> BigInt(64 - n);
}
async function makeCode(key, no8, day) {
  const mask = await bitsTop(key, "khw-mask|" + no8, 14), m = await bitsTop(key, "khw-code|" + no8 + "|" + day, 46);
  let v = ((BigInt(day) ^ mask) << 46n) | m, out = "";
  for (let i = 0; i < 12; i++) { out = CROCK[Number(v & 31n)] + out; v >>= 5n; }
  return out;
}
/* اليوم بتقويم 2026-01-01 = 0، بتوقيت ليبيا */
function todayLy() { return Math.floor((Date.now() + 2 * HOUR - Date.UTC(2026, 0, 1)) / DAY); }
function dayOfDate(v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || "")); return m ? Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(2026, 0, 1)) / DAY) : null; }
function dateOf(day) { return new Date(Date.UTC(2026, 0, 1) + day * DAY).toISOString().slice(0, 10); }

async function init(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS libs (no TEXT PRIMARY KEY, name TEXT, info TEXT, first_at INTEGER, last_at INTEGER, notes TEXT DEFAULT '', script TEXT DEFAULT '', snap_id TEXT DEFAULT '', snap_at INTEGER DEFAULT 0, snap_parts INTEGER DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS pcs (no TEXT, machine TEXT, role TEXT, ver TEXT, last_at INTEGER, info TEXT, PRIMARY KEY (no, machine))"),
    db.prepare("CREATE TABLE IF NOT EXISTS errs (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT, at INTEGER, dev TEXT, src TEXT, msg TEXT, n INTEGER DEFAULT 1)"),
    db.prepare("CREATE INDEX IF NOT EXISTS errs_no ON errs (no, id)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cmds (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT, at INTEGER, type TEXT, body TEXT, state TEXT, done_at INTEGER DEFAULT 0, result TEXT DEFAULT '')"),
    db.prepare("CREATE INDEX IF NOT EXISTS cmds_no ON cmds (no, state)"),
    db.prepare("CREATE TABLE IF NOT EXISTS snap (id TEXT, part INTEGER, data TEXT, PRIMARY KEY (id, part))"),
    db.prepare("CREATE TABLE IF NOT EXISTS sess (tok TEXT PRIMARY KEY, exp INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS fails (ip TEXT PRIMARY KEY, n INTEGER, until INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, ip TEXT, what TEXT)")
  ]);
  ready = true;
}

/* ---------- من المكتبات ---------- */

async function report(request, env) {
  const body = await request.text();
  if (body.length > 300000) return json({ ok: false, error: "big" }, 413);
  const want = await mac(env, "khw-panel|", body);
  if (!want) return json({ ok: false, error: "seal" }, 500);
  if (!same(request.headers.get("x-khw-sig"), want)) return json({ ok: false, error: "sig" }, 403);
  let r;
  try { r = JSON.parse(body); } catch (e) { return json({ ok: false, error: "json" }, 400); }
  const no = clean8(r.no), machine = str(r.machine, 80), role = r.role === "main" ? "main" : "second", now = Date.now();
  if (!no || !machine) return json({ ok: false, error: "no" }, 400);
  const db = env.DB;
  const errs = Array.isArray(r.errs) ? r.errs.slice(0, 40) : [], acks = Array.isArray(r.acks) ? r.acks.slice(0, 40) : [];
  const pcInfo = { ver: str(r.ver, 30), lic: r.lic || null, plock: !!r.plock, link: r.link || null, backup: str(r.backup, 30), os: str(r.os, 80), name: str(r.name, 80) };
  const st = [db.prepare("INSERT INTO pcs (no, machine, role, ver, last_at, info) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (no, machine) DO UPDATE SET role = excluded.role, ver = excluded.ver, last_at = excluded.last_at, info = excluded.info")
    .bind(no, machine, role, pcInfo.ver, now, JSON.stringify(pcInfo))];
  if (role === "main") {
    const info = Object.assign({}, r); delete info.errs; delete info.acks;
    const name = str(r.facts && r.facts.name, 120);
    const host = r.link && r.link.host ? str(r.link.host, 120) : "";
    st.push(db.prepare("INSERT INTO libs (no, name, info, first_at, last_at, script) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (no) DO UPDATE SET name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE libs.name END, info = excluded.info, last_at = excluded.last_at, script = CASE WHEN libs.script = '' THEN excluded.script ELSE libs.script END")
      .bind(no, name, JSON.stringify(info), now, now, host.split(".")[0] || ""));
  } else {
    st.push(db.prepare("INSERT INTO libs (no, name, info, first_at, last_at) VALUES (?, '', '{}', ?, 0) ON CONFLICT (no) DO NOTHING").bind(no, now));
  }
  for (const e of errs) {
    if (!e || typeof e !== "object") continue;
    st.push(db.prepare("INSERT INTO errs (no, at, dev, src, msg, n) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(no, Number(e.ms) > 0 ? Math.min(Number(e.ms), now) : now, str(e.dev || machine, 80), str(e.src, 40), str(e.msg, 500), Math.max(1, Math.min(Number(e.n) || 1, 100000))));
  }
  for (const a of acks) {
    if (!a || !(Number(a.id) > 0)) continue;
    st.push(db.prepare("UPDATE cmds SET state = ?, done_at = ?, result = ? WHERE id = ? AND no = ?")
      .bind(a.ok ? "done" : "failed", now, str(a.msg, 300), Number(a.id), no));
  }
  await db.batch(st);
  if (errs.length && Math.random() < 0.2) {
    await db.prepare("DELETE FROM errs WHERE no = ? AND id < (SELECT COALESCE(MIN(id), 0) FROM (SELECT id FROM errs WHERE no = ? ORDER BY id DESC LIMIT 300))").bind(no, no).run();
  }
  let cmds = [];
  if (role === "main") {
    const q = await db.prepare("SELECT id, type, body FROM cmds WHERE no = ? AND state IN ('new', 'sent') ORDER BY id LIMIT 20").bind(no).all();
    cmds = (q.results || []).map(c => { let b = {}; try { b = JSON.parse(c.body || "{}"); } catch (e) { } return Object.assign(b, { id: c.id, type: c.type }); });
    if (cmds.length) await db.prepare("UPDATE cmds SET state = 'sent' WHERE no = ? AND state = 'new'").bind(no).run();
  }
  const out = JSON.stringify({ ok: true, now, next: cmds.length ? 60 : 600, cmds });
  return new Response(out, { headers: { "content-type": "application/json; charset=utf-8", "x-khw-sig": await mac(env, "khw-panel-cmd|", out) } });
}

async function data(request, env, url) {
  const q = url.searchParams, no = clean8(q.get("no")), id = String(q.get("id") || ""), part = Number(q.get("part")), of = Number(q.get("of"));
  if (!no || !/^[0-9a-f]{16}$/.test(id) || !(of >= 1 && of <= 300) || !(part >= 0 && part < of)) return json({ ok: false, error: "args" }, 400);
  const body = await request.text();
  if (body.length > PART_MAX + 1000) return json({ ok: false, error: "big" }, 413);
  const want = await mac(env, "khw-panel-data|" + no + "|" + id + "|" + part + "|" + of + "|", body);
  if (!want || !same(request.headers.get("x-khw-sig"), want)) return json({ ok: false, error: "sig" }, 403);
  const db = env.DB;
  await db.prepare("INSERT OR REPLACE INTO snap (id, part, data) VALUES (?, ?, ?)").bind(id, part, body).run();
  if (part === of - 1) {
    const c = await db.prepare("SELECT COUNT(*) AS n FROM snap WHERE id = ?").bind(id).first();
    if (!c || Number(c.n) !== of) return json({ ok: false, error: "missing" }, 409);
    const old = await db.prepare("SELECT snap_id FROM libs WHERE no = ?").bind(no).first();
    const st = [db.prepare("UPDATE libs SET snap_id = ?, snap_at = ?, snap_parts = ? WHERE no = ?").bind(id, Date.now(), of, no)];
    if (old && old.snap_id && old.snap_id !== id) st.push(db.prepare("DELETE FROM snap WHERE id = ?").bind(old.snap_id));
    await db.batch(st);
  }
  return json({ ok: true });
}

/* ---------- اللوحة ---------- */

function ipOf(request) { return str(request.headers.get("cf-connecting-ip") || "local", 60); }
function cookieTok(request) { const m = /(?:^|;\s*)kp=([0-9a-f]{64})/.exec(request.headers.get("cookie") || ""); return m ? m[1] : ""; }
async function audit(db, request, what) { await db.prepare("INSERT INTO audit (at, ip, what) VALUES (?, ?, ?)").bind(Date.now(), ipOf(request), str(what, 300)).run(); }

/* كلمة السر: 5 غلطات من نفس العنوان ⇒ ربع ساعة انتظار */
async function checkPw(request, env, pw) {
  const db = env.DB, ip = ipOf(request), now = Date.now();
  const f = await db.prepare("SELECT n, until FROM fails WHERE ip = ?").bind(ip).first();
  if (f && Number(f.until) > now) return { ok: false, status: 429, error: "محاولات كثيرة — استنى ربع ساعة وجرّب" };
  if (!env.DEV_PASSWORD) return { ok: false, status: 500, error: "DEV_PASSWORD مش محطوطة في Cloudflare" };
  if (same(await sha(pw || ""), await sha(env.DEV_PASSWORD))) {
    if (f) await db.prepare("DELETE FROM fails WHERE ip = ?").bind(ip).run();
    return { ok: true };
  }
  const n = (f && Number(f.until) <= now && Number(f.until) > 0 ? 0 : (f ? Number(f.n) : 0)) + 1;
  await db.prepare("INSERT INTO fails (ip, n, until) VALUES (?, ?, ?) ON CONFLICT (ip) DO UPDATE SET n = excluded.n, until = excluded.until")
    .bind(ip, n >= FAIL_MAX ? 0 : n, n >= FAIL_MAX ? now + FAIL_WAIT : 0).run();
  await audit(db, request, "كلمة سر غلط");
  return { ok: false, status: n >= FAIL_MAX ? 429 : 401, error: n >= FAIL_MAX ? "محاولات كثيرة — استنى ربع ساعة وجرّب" : "كلمة السر غلط" };
}

async function signedIn(request, env) {
  const tok = cookieTok(request);
  if (!tok) return false;
  const r = await env.DB.prepare("SELECT exp FROM sess WHERE tok = ?").bind(tok).first();
  return !!(r && Number(r.exp) > Date.now());
}

function parse(s, d) { try { return JSON.parse(s); } catch (e) { return d; } }

async function panelApi(request, env, path, url) {
  const db = env.DB, now = Date.now();
  let body = {};
  if (request.method === "POST") {
    if (request.headers.get("x-panel") !== "1") return json({ ok: false, error: "csrf" }, 403);
    body = parse(await request.text(), {}) || {};
  }
  if (path === "/a/login" && request.method === "POST") {
    const c = await checkPw(request, env, body.pw);
    if (!c.ok) return json({ ok: false, error: c.error }, c.status);
    const tok = rand(32);
    await db.batch([
      db.prepare("DELETE FROM sess WHERE exp < ?").bind(now),
      db.prepare("INSERT INTO sess (tok, exp) VALUES (?, ?)").bind(tok, now + SESSION_MS)
    ]);
    await audit(db, request, "دخول");
    return json({ ok: true }, 200, { "set-cookie": "kp=" + tok + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + Math.floor(SESSION_MS / 1000) });
  }
  if (!(await signedIn(request, env))) return json({ ok: false, error: "login" }, 401);
  if (path === "/a/logout") {
    await db.prepare("DELETE FROM sess WHERE tok = ?").bind(cookieTok(request)).run();
    return json({ ok: true }, 200, { "set-cookie": "kp=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" });
  }
  if (path === "/a/libs") {
    const libs = (await db.prepare("SELECT no, name, info, first_at, last_at, notes, script, snap_at FROM libs ORDER BY last_at DESC").all()).results || [];
    const pcs = (await db.prepare("SELECT no, machine, role, ver, last_at, info FROM pcs").all()).results || [];
    const errs = (await db.prepare("SELECT no, COUNT(*) AS n FROM errs WHERE at > ? GROUP BY no").bind(now - DAY).all()).results || [];
    const en = {}; for (const e of errs) en[e.no] = Number(e.n);
    return json({
      ok: true, now, today: dateOf(todayLy()), seal: !!(await sealKey(env)), usage: !!(env.CF_API_TOKEN && env.CF_ACCOUNT_ID),
      libs: libs.map(l => Object.assign({}, l, { info: parse(l.info, {}), errs24: en[l.no] || 0, pcs: pcs.filter(p => p.no === l.no).map(p => Object.assign({}, p, { info: parse(p.info, {}) })) }))
    });
  }
  if (path === "/a/lib") {
    const no = clean8(url.searchParams.get("no"));
    const l = await db.prepare("SELECT no, name, info, first_at, last_at, notes, script, snap_at, snap_parts FROM libs WHERE no = ?").bind(no).first();
    if (!l) return json({ ok: false, error: "ما لقيناش المكتبة" }, 404);
    const pcs = (await db.prepare("SELECT machine, role, ver, last_at, info FROM pcs WHERE no = ? ORDER BY last_at DESC").bind(no).all()).results || [];
    const errs = (await db.prepare("SELECT at, dev, src, msg, n FROM errs WHERE no = ? ORDER BY id DESC LIMIT 100").bind(no).all()).results || [];
    const cmds = (await db.prepare("SELECT id, at, type, body, state, done_at, result FROM cmds WHERE no = ? ORDER BY id DESC LIMIT 50").bind(no).all()).results || [];
    return json({ ok: true, now, lib: Object.assign({}, l, { info: parse(l.info, {}) }), pcs: pcs.map(p => Object.assign({}, p, { info: parse(p.info, {}) })), errs, cmds: cmds.map(c => Object.assign({}, c, { body: parse(c.body, {}) })) });
  }
  if (path === "/a/snap") {
    const no = clean8(url.searchParams.get("no")), part = url.searchParams.get("part");
    const l = await db.prepare("SELECT snap_id, snap_at, snap_parts FROM libs WHERE no = ?").bind(no).first();
    if (!l || !l.snap_id) return json({ ok: false, error: "ما فيش بيانات — اضغط «جيب بياناتهم»" }, 404);
    if (part === null) {
      await audit(db, request, "فتح بيانات المكتبة " + no);
      return json({ ok: true, id: l.snap_id, at: l.snap_at, parts: l.snap_parts });
    }
    const r = await db.prepare("SELECT data FROM snap WHERE id = ? AND part = ?").bind(l.snap_id, Number(part)).first();
    if (!r) return json({ ok: false, error: "part" }, 404);
    return new Response(r.data, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  if (path === "/a/note" && request.method === "POST") {
    const no = clean8(body.no);
    await db.prepare("UPDATE libs SET notes = ?, script = ? WHERE no = ?").bind(str(body.notes, 4000), str(body.script, 120), no).run();
    return json({ ok: true });
  }
  if (path === "/a/forget" && request.method === "POST") {
    const no = clean8(body.no);
    const c = await checkPw(request, env, body.pw);
    if (!c.ok) return json({ ok: false, error: c.error }, c.status);
    const l = await db.prepare("SELECT snap_id FROM libs WHERE no = ?").bind(no).first();
    await db.batch([
      db.prepare("DELETE FROM libs WHERE no = ?").bind(no), db.prepare("DELETE FROM pcs WHERE no = ?").bind(no),
      db.prepare("DELETE FROM errs WHERE no = ?").bind(no), db.prepare("DELETE FROM cmds WHERE no = ?").bind(no),
      db.prepare("DELETE FROM snap WHERE id = ?").bind(l ? l.snap_id || "" : "")
    ]);
    await audit(db, request, "حذف مكتبة من اللوحة " + no);
    return json({ ok: true });
  }
  if (path === "/a/cmd" && request.method === "POST") return command(request, env, body);
  if (path === "/a/audit") {
    const r = (await db.prepare("SELECT at, ip, what FROM audit ORDER BY id DESC LIMIT 200").all()).results || [];
    return json({ ok: true, rows: r });
  }
  if (path === "/a/usage") return usage(env);
  return json({ ok: false, error: "not found" }, 404);
}

async function command(request, env, body) {
  const db = env.DB, no = clean8(body.no), type = String(body.type || ""), now = Date.now();
  const lib = await db.prepare("SELECT info FROM libs WHERE no = ?").bind(no).first();
  if (!lib) return json({ ok: false, error: "ما لقيناش المكتبة" }, 404);
  let cmd = null, show = {};
  if (type === "code" || type === "lock" || type === "unlock") {
    const c = await checkPw(request, env, body.pw);
    if (!c.ok) return json({ ok: false, error: c.error }, c.status);
    const key = await sealKey(env);
    if (!key) return json({ ok: false, error: "LIC_SEAL مش محطوط في Cloudflare" }, 500);
    if (type === "code") {
      const n = Math.floor(Number(body.days));
      if (!(n === 0 || (n >= 1 && n <= 5000))) return json({ ok: false, error: "المدة غلط" }, 400);
      const info = parse(lib.info, {}), until = info.lic && !info.lic.forever ? dayOfDate(info.lic.until) : null;
      let start = todayLy();
      if (until !== null && until > start) start = until;
      const day = n === 0 ? 0 : start + n + 1;
      if (n !== 0 && !(day >= 1 && day <= 16383)) return json({ ok: false, error: "المدة غلط" }, 400);
      const code = await makeCode(key, no, day);
      cmd = { code };
      show = { code: code.slice(0, 4) + "-" + code.slice(4, 8) + "-" + code.slice(8), last: day === 0 ? "مدى الحياة" : dateOf(day - 1) };
    } else {
      const on = type === "lock", at = Math.floor(now / 1000);
      cmd = { lock: { no, on, at, sig: await mac(env, "khw-plock|", no + "|" + (on ? 1 : 0) + "|" + at) } };
    }
  } else if (type === "msg") {
    const text = str(body.text, 1000).trim();
    if (!text) return json({ ok: false, error: "اكتب الرسالة" }, 400);
    cmd = { text, mid: rand(6) };
  } else if (type === "dev") {
    const off = {};
    if (body.off && typeof body.off === "object") for (const k of Object.keys(body.off).slice(0, 200)) if (body.off[k] && /^(page|feat|isbn):[a-zA-Z0-9_-]{1,40}$/.test(k)) off[k] = 1;
    cmd = { off };
  } else if (type === "data") {
    cmd = {};
  } else return json({ ok: false, error: "type" }, 400);
  /* أمر جديد من نفس النوع يحلّ محل ما لم يصل بعد (القفل والفتح نوع واحد) */
  const kinds = type === "lock" || type === "unlock" ? ["lock", "unlock"] : [type];
  const st = [];
  if (type !== "msg") for (const k of kinds) st.push(db.prepare("UPDATE cmds SET state = 'replaced', done_at = ? WHERE no = ? AND type = ? AND state IN ('new', 'sent')").bind(now, no, k));
  st.push(db.prepare("INSERT INTO cmds (no, at, type, body, state) VALUES (?, ?, ?, ?, 'new')").bind(no, now, type, JSON.stringify(cmd)));
  await db.batch(st);
  const what = { code: "كود تجديد (" + (show.last || "") + ")", lock: "قفل", unlock: "فتح", msg: "رسالة", dev: "الصفحات والمميزات", data: "طلب البيانات" }[type];
  await audit(db, request, what + " — مكتبة " + no);
  return json(Object.assign({ ok: true }, show));
}

async function usage(env) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) return json({ ok: false, error: "not-set" });
  const s = new Date(); s.setUTCHours(0, 0, 0, 0);
  const query = "query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:1000,filter:{datetime_geq:$s,datetime_leq:$e}){sum{requests errors}dimensions{scriptName}}}}}";
  try {
    const r = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + env.CF_API_TOKEN },
      body: JSON.stringify({ query, variables: { a: env.CF_ACCOUNT_ID, s: s.toISOString(), e: new Date().toISOString() } })
    });
    const j = await r.json();
    if (j.errors && j.errors.length) return json({ ok: false, error: str(j.errors[0].message, 300) });
    const acc = j.data && j.data.viewer && j.data.viewer.accounts && j.data.viewer.accounts[0];
    const by = {};
    let total = 0;
    for (const x of (acc && acc.workersInvocationsAdaptive) || []) {
      const n = Number(x.sum && x.sum.requests) || 0, name = x.dimensions && x.dimensions.scriptName || "?";
      by[name] = (by[name] || 0) + n; total += n;
    }
    return json({ ok: true, total, limit: 100000, scripts: by });
  } catch (e) { return json({ ok: false, error: str(e && e.message, 300) }); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, "") || "/";
    if (!env.DB) return new Response("اربط قاعدة D1 باسم DB (الخطوة 4 في أول الملف)", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
    try {
      await init(env.DB);
      if (path === "/r/report" && request.method === "POST") return await report(request, env);
      if (path === "/r/data" && request.method === "POST") return await data(request, env, url);
      if (path.startsWith("/a/")) return await panelApi(request, env, path, url);
      if (path === "/" && request.method === "GET") {
        return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer",
          "content-security-policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" } });
      }
      return json({ ok: false, error: "not found" }, 404);
    } catch (e) {
      return json({ ok: false, error: str(e && e.message, 300) }, 500);
    }
  }
};

const PAGE = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>لوحة المطور — خوارزم</title><meta name="robots" content="noindex">
<style>
:root{--bg:#f3f4f1;--card:#fff;--ink:#16201f;--mut:#667;--line:#e6e9e7;--pri:#0f6e66;--dark:#0f1f1e;--red:#c0392b;--amb:#b9770e;--grn:#1e8449}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,"Segoe UI",Tahoma,"Noto Sans Arabic",sans-serif;background:var(--bg);color:var(--ink);font-size:15px}
.top{background:var(--dark);color:#fff;padding:12px 20px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.top b{font-size:19px}.top button{background:transparent;color:#fff;border:1px solid #fff5;border-radius:8px;padding:6px 12px;cursor:pointer}
.wrap{padding:16px 20px;max-width:1400px;margin:auto}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-bottom:14px}
.card{background:var(--card);border-radius:14px;padding:14px 16px;box-shadow:0 1px 3px #0001}
.card small{color:var(--mut)}.card .v{font-size:26px;font-weight:700;margin-top:4px}
.red{color:var(--red)}.amb{color:var(--amb)}.grn{color:var(--grn)}.mut{color:var(--mut)}
table{width:100%;border-collapse:collapse;background:var(--card);font-size:14px}
th{background:#e8ece9;text-align:right;padding:9px;font-size:13px;color:#445;position:sticky;top:0}
td{padding:9px;border-top:1px solid var(--line);vertical-align:top}
tr.row{cursor:pointer}tr.row:hover td{background:#f6faf9}
.box{background:var(--card);border-radius:14px;box-shadow:0 1px 3px #0001;overflow:auto;margin-bottom:14px}
.pad{padding:14px 16px}
h3{margin:0 0 10px;font-size:16px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-left:6px;background:#aaa}
.btn{background:var(--dark);color:#fff;border:0;border-radius:9px;padding:8px 14px;cursor:pointer;font:inherit}
.btn.lt{background:#e8ece9;color:var(--ink)}.btn.red{background:var(--red);color:#fff}.btn.sm{padding:4px 10px;font-size:13px}
input,select,textarea{font:inherit;padding:8px 10px;border:1px solid #cfd6d3;border-radius:9px;background:#fff;max-width:100%}
textarea{width:100%;min-height:70px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px}
.al{border-right:3px solid var(--red);padding:7px 10px;margin-bottom:7px;background:#fdf2f1;border-radius:6px;font-size:14px;cursor:pointer}
.al.w{border-color:var(--amb);background:#fdf7ec}
.kv{display:grid;grid-template-columns:150px 1fr;gap:6px 10px;font-size:14px}.kv span{color:var(--mut)}
.msg{margin-top:8px;font-size:14px}.msg.bad{color:var(--red)}.msg.ok{color:var(--grn)}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}.tabs button{background:#e8ece9;border:0;border-radius:20px;padding:6px 14px;cursor:pointer;font:inherit}.tabs button.on{background:var(--pri);color:#fff}
.tg{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px}.tg label{background:#f4f6f5;border-radius:8px;padding:7px 9px;display:flex;gap:8px;align-items:center;font-size:14px}
.code{font-family:ui-monospace,monospace;font-size:24px;letter-spacing:2px;direction:ltr;background:#eef6f5;padding:8px 14px;border-radius:10px;display:inline-block}
.login{max-width:380px;margin:12vh auto}.login input{width:100%;margin:10px 0}
[hidden]{display:none!important}
@media(max-width:700px){.kv{grid-template-columns:1fr}.wrap{padding:12px}}
</style></head><body>
<div class="top"><b>لوحة المطور — منظومة خوارزم</b><span><button id="audBtn" hidden>سجل الدخول والأوامر</button> <button id="outBtn" hidden>خروج</button></span></div>
<div id="login" class="login card" hidden><h3>🔒 ادخل كلمة السر</h3><input type="password" id="pw" autocomplete="current-password"><button class="btn" id="go">دخول</button><div class="msg bad" id="lmsg"></div></div>
<div id="main" class="wrap" hidden></div>
<div id="lib" class="wrap" hidden></div>
<script>
(function(){
"use strict";
var $=function(i){return document.getElementById(i)};
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function api(p,b){return fetch(p,b===undefined?{credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json","x-panel":"1"},body:JSON.stringify(b)}).then(function(r){if(r.status===401&&p!=="/a/login"&&p!=="/a/cmd"&&p!=="/a/forget"){show("login");throw new Error("login")}return r.json()})}
function show(v){["login","main","lib"].forEach(function(x){$(x).hidden=x!==v});$("outBtn").hidden=$("audBtn").hidden=v==="login";if(v==="login")setTimeout(function(){$("pw").focus()},50)}
var D=null,CUR=null,SNAP=null,TAB="books",Q="";
function today(){return Math.floor((Date.now()+72e5-Date.UTC(2026,0,1))/864e5)}
function dayOf(v){var m=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(v||""));return m?Math.round((Date.UTC(+m[1],+m[2]-1,+m[3])-Date.UTC(2026,0,1))/864e5):null}
function ago(ms){if(!ms)return"—";var s=Math.max(0,(Date.now()-ms)/1000);if(s<90)return"قبل دقيقة";if(s<3600)return"قبل "+Math.round(s/60)+" دقيقة";if(s<86400)return"قبل "+Math.round(s/3600)+" ساعة";return"قبل "+Math.round(s/86400)+" يوم"}
function stamp(ms){if(!ms)return"—";var d=new Date(ms);return d.toLocaleDateString("ar-LY")+" "+d.toLocaleTimeString("ar-LY",{hour:"2-digit",minute:"2-digit"})}
function left(info){var l=info&&info.lic;if(!l)return null;if(info.plock)return{t:"موقوفة منك",c:"red",d:-1};if(l.forever)return{t:"مدى الحياة",c:"",d:99999};if(l.expired||l.active===false)return{t:"مقفولة (خلص)",c:"red",d:-1};var d=dayOf(l.until);if(d===null)return{t:"—",c:"",d:99999};var n=d-today()+1;return{t:"باقي "+n+" يوم",c:n<=7?"amb":"",d:n,until:l.until}}
function verN(v){var m=/^(\\d+)\\.(\\d+)/.exec(String(v||""));return m?+m[1]*1000+ +m[2]:0}
function alerts(l){var a=[],i=l.info||{},lf=left(i);if(lf&&lf.d>=0&&lf.d<=7)a.push({w:1,t:"الاشتراك يخلص بعد "+lf.d+" يوم"});if(lf&&lf.d<0)a.push({t:lf.t});
if(l.last_at&&Date.now()-l.last_at>2*864e5)a.push({w:1,t:"ما اتصلتش "+ago(l.last_at)});
if(i.backup){var b=Date.parse(String(i.backup).replace(" ","T"));if(b&&Date.now()-b>7*864e5)a.push({w:1,t:"آخر نسخة احتياطية "+ago(b)})}
if(l.errs24)a.push({t:l.errs24+" خطأ في آخر 24 ساعة"});
var mx=0;D.libs.forEach(function(x){mx=Math.max(mx,verN(x.info&&x.info.ver))});if(i.ver&&verN(i.ver)<mx)a.push({w:1,t:"نسختها قديمة ("+i.ver+")"});return a}
function load(){return api("/a/libs").then(function(j){if(!j.ok)return;D=j;renderMain();if(j.usage)api("/a/usage").then(function(u){D.u=u;renderMain()})})}
function renderMain(){var libs=D.libs,exp=0,errs=0;libs.forEach(function(l){var f=left(l.info);if(f&&f.d>=0&&f.d<=7)exp++;errs+=l.errs24});
var u=D.u,us=!D.usage?'<small class="mut">حط CF_API_TOKEN وCF_ACCOUNT_ID</small>':!u?"…":u.ok?Math.round(u.total*100/u.limit)+"%":'<small class="red">'+esc(u.error)+"</small>";
var h='<div class="cards"><div class="card"><small>المكتبات</small><div class="v">'+libs.length+'</div></div><div class="card"><small>اشتراكات تخلص في 7 أيام</small><div class="v amb">'+exp+'</div></div><div class="card"><small>أخطاء آخر 24 ساعة</small><div class="v red">'+errs+'</div></div><div class="card"><small>استخدام Cloudflare اليوم (الحساب كله)</small><div class="v">'+us+"</div></div></div>";
if(!D.seal)h+='<div class="al">LIC_SEAL مش محطوط في Cloudflare: تقارير المكتبات ما تتقبلش.</div>';
var al="";libs.forEach(function(l){alerts(l).forEach(function(a){al+='<div class="al'+(a.w?" w":"")+'" data-no="'+l.no+'"><b>'+esc(l.name||l.no)+":</b> "+esc(a.t)+"</div>"})});
if(al)h+='<div class="box pad"><h3>⚠ تنبيهات</h3>'+al+"</div>";
h+='<div class="box pad" style="padding-bottom:4px"><input id="q" placeholder="دوّر باسم المكتبة أو رقم الترخيص" value="'+esc(Q)+'" style="width:100%;max-width:420px"></div>';
h+='<div class="box"><table><tr><th>المكتبة</th><th>رقم الترخيص</th><th>الاشتراك</th><th>آخر اتصال</th><th>الأجهزة</th><th>الإصدار</th><th>استخدامها اليوم</th><th>أخطاء</th></tr>';
var q=Q.trim();libs.filter(function(l){return!q||String(l.name).indexOf(q)>=0||String(l.no).indexOf(q.replace(/\\D/g,"")||"~")>=0}).forEach(function(l){var i=l.info||{},f=left(i)||{t:"—",c:""},old=!l.last_at||Date.now()-l.last_at>2*864e5;
var dv=i.devices&&i.devices.devices||[],ph=dv.filter(function(d){return d.role==="phone"}).length,pc=l.pcs.length;
var sc=l.script&&u&&u.ok?(u.scripts[l.script]||0).toLocaleString("en"):"—";
h+='<tr class="row" data-no="'+l.no+'"><td><span class="dot" style="background:'+(old?"var(--red)":"var(--grn)")+'"></span>'+esc(l.name||"(بلا اسم)")+'</td><td dir="ltr" style="text-align:right">'+l.no.slice(0,4)+"-"+l.no.slice(4)+'</td><td class="'+f.c+'">'+esc(f.t)+"</td><td>"+ago(l.last_at)+"</td><td>"+pc+" كمبيوتر · "+ph+" هاتف</td><td>"+esc(i.ver||"—")+"</td><td>"+sc+"</td><td"+(l.errs24?' class="red"':"")+">"+l.errs24+"</td></tr>"});
$("main").innerHTML=h+"</table></div>";var qi=$("q");qi.oninput=function(){Q=qi.value;var p=qi.selectionStart;renderMain();$("q").focus();$("q").setSelectionRange(p,p)}}
document.addEventListener("click",function(e){var t=e.target.closest("[data-no]");if(t&&!$("main").hidden){openLib(t.getAttribute("data-no"))}});
function openLib(no){SNAP=null;Q2="";api("/a/lib?no="+no).then(function(j){if(!j.ok)return alert(j.error);CUR=j;renderLib();show("lib");scrollTo(0,0)})}
var Q2="";
function cmdState(c){return{"new":"ينتظر المكتبة","sent":"وصلها","done":"تم ✓","failed":"فشل","replaced":"تبدّل بأمر أحدث"}[c.state]||c.state}
function cmdName(c){var b=c.body||{};return{code:"كود تجديد "+(b.code?b.code.slice(0,4)+"-"+b.code.slice(4,8)+"-"+b.code.slice(8):""),lock:"قفل",unlock:"فتح",msg:"رسالة: "+(b.text||""),dev:"الصفحات والمميزات",data:"طلب البيانات"}[c.type]||c.type}
function renderLib(){var l=CUR.lib,i=l.info||{},f=left(i)||{t:"—",c:""},fc=i.facts||{},dv=fc.dev||{};
var h='<p><button class="btn lt" id="back">← كل المكتبات</button></p><div class="cards"><div class="card"><small>المكتبة</small><div class="v" style="font-size:20px">'+esc(l.name||"(بلا اسم)")+'</div><small dir="ltr">'+l.no.slice(0,4)+"-"+l.no.slice(4)+'</small></div><div class="card"><small>الاشتراك</small><div class="v '+f.c+'" style="font-size:20px">'+esc(f.t)+"</div><small>"+(f.until?"آخر يوم "+esc(f.until):"")+'</small></div><div class="card"><small>آخر اتصال</small><div class="v" style="font-size:20px">'+ago(l.last_at)+'</div></div><div class="card"><small>اليوم</small><div class="v" style="font-size:20px">'+(fc.invToday||0)+' فاتورة</div><small>مبيعات '+(fc.salesToday||0)+"</small></div></div>";
h+='<div class="grid2"><div class="box pad"><h3>معلومات</h3><div class="kv"><span>الإصدار</span><b>'+esc(i.ver||"—")+"</b><span>الكتب</span><b>"+(fc.books||0)+"</b><span>القرطاسية</span><b>"+(fc.stationery||0)+"</b><span>الزبائن</span><b>"+(fc.customers||0)+"</b><span>الديون على الزبائن</span><b>"+(fc.debts||0)+"</b><span>الموظفين</span><b>"+(fc.staff||0)+"</b><span>آخر نسخة احتياطية</span><b>"+esc(i.backup||"—")+"</b><span>خادم الربط</span><b dir=\\"ltr\\" style=\\"text-align:right\\">"+esc(i.link&&i.link.host||"—")+"</b><span>آخر مزامنة</span><b>"+esc(i.link&&(i.link.error?"خطأ: "+i.link.error:i.link.lastOk)||"—")+"</b><span>أول اتصال</span><b>"+stamp(l.first_at)+"</b></div></div>";
h+='<div class="box pad"><h3>ملاحظاتك</h3><textarea id="notes" placeholder="رقم صاحبها، العنوان، كم دفع…">'+esc(l.notes||"")+'</textarea><p class="mut" style="font-size:13px;margin:6px 0">اسم خادمها في Cloudflare (للاستخدام): <input id="script" dir="ltr" value="'+esc(l.script||"")+'" style="width:200px"></p><button class="btn" id="saveNote">احفظ</button><span class="msg" id="nmsg"></span></div></div>';
var dvs=i.devices&&i.devices.devices||[],dnow=i.devices&&i.devices.now||0;
h+='<div class="box"><div class="pad"><h3>الأجهزة</h3></div><table><tr><th>الجهاز</th><th>النوع</th><th>آخر اتصال</th><th>الإصدار</th></tr>';
var seen={};CUR.pcs.forEach(function(p){seen[p.machine]=1;h+="<tr><td>"+esc(p.info&&p.info.name||p.machine)+'</td><td>'+(p.role==="main"?"الكمبيوتر الرئيسي":"كمبيوتر ثاني")+"</td><td>"+ago(p.last_at)+"</td><td>"+esc(p.ver)+"</td></tr>"});
dvs.forEach(function(d){if(d.role!=="phone")return;var at=dnow&&d.seen?l.last_at-(dnow-d.seen):0;h+="<tr><td>"+esc(d.name||d.device)+"</td><td>هاتف</td><td>"+ago(at)+"</td><td>—</td></tr>"});
h+="</table></div>";
h+='<div class="box pad"><h3>التحكم</h3><div class="grid2">';
h+='<div><b>رسالة للمكتبة</b><textarea id="mtext" placeholder="تظهر فوق في المنظومة عندهم"></textarea><button class="btn" data-cmd="msg">ابعت الرسالة</button></div>';
h+='<div><b>كود تجديد</b><p class="mut" style="font-size:13px;margin:4px 0">يتطبق وحده لما المكتبة تتصل، ويبانلك تبعته بالواتساب لو مش متصلة. يبدأ بعد آخر يوم في اشتراكهم.</p><select id="days"><option value="">— المدة —</option><option value="7">7 أيام</option><option value="30">شهر (30 يوم)</option><option value="90">3 أشهر</option><option value="365">سنة</option><option value="0">مدى الحياة</option></select> <input type="password" id="cpw" placeholder="كلمة سر اللوحة" style="width:160px"> <button class="btn" data-cmd="code">اصنع الكود</button><div id="codeOut"></div></div>';
h+='<div><b>القفل</b><p class="mut" style="font-size:13px;margin:4px 0">يقفل المنظومة على كل أجهزة المكتبة لما تتصل بالإنترنت. البيانات تقعد زي ما هي.</p><input type="password" id="lpw" placeholder="كلمة سر اللوحة" style="width:160px"> <button class="btn red" data-cmd="lock">اقفل المكتبة</button> <button class="btn lt" data-cmd="unlock">افتحها</button></div>';
h+='<div><b>بياناتهم</b><p class="mut" style="font-size:13px;margin:4px 0">الكتب والزبائن والديون والفواتير (آخر 3 شهور) — بلا سعر الشراء والربح.</p><button class="btn" data-cmd="data">جيب بياناتهم</button> <button class="btn lt" id="openSnap"'+(l.snap_at?"":" disabled")+'>اعرض آخر نسخة'+(l.snap_at?" ("+ago(l.snap_at)+")":"")+"</button></div>";
h+='</div><div class="msg" id="cmsg"></div>';
if(dv.pages||dv.feats){var off=dv.off||{};h+='<hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><b>الصفحات والمميزات</b> <span class="mut" style="font-size:13px">(الحالة الآن عندهم — شيل العلامة باش تطفّي)</span>';
[["page","الصفحات",dv.pages],["feat","المميزات",dv.feats],["isbn","مصادر البحث عن الكتاب",dv.isbn]].forEach(function(g){if(!g[2]||!g[2].length)return;h+='<p class="mut" style="margin:10px 0 6px">'+g[1]+'</p><div class="tg">';g[2].forEach(function(x){var k=g[0]+":"+x[0];h+='<label><input type="checkbox" data-dev="'+esc(k)+'"'+(off[k]?"":" checked")+"> "+esc(x[1])+"</label>"});h+="</div>"});
h+='<p><button class="btn" data-cmd="dev">ابعت التغييرات</button></p>'}
h+="</div>";
h+='<div class="box"><div class="pad"><h3>الأوامر</h3></div><table><tr><th>الأمر</th><th>وقته</th><th>الحالة</th><th>النتيجة</th></tr>';CUR.cmds.forEach(function(c){h+="<tr><td>"+esc(cmdName(c))+"</td><td>"+stamp(c.at)+'</td><td class="'+(c.state==="done"?"grn":c.state==="failed"?"red":"")+'">'+cmdState(c)+"</td><td>"+esc(c.result||"")+"</td></tr>"});if(!CUR.cmds.length)h+='<tr><td colspan="4" class="mut">ما فيش</td></tr>';h+="</table></div>";
h+='<div class="box"><div class="pad"><h3>الأخطاء</h3></div><table><tr><th>الوقت</th><th>الجهاز</th><th>المكان</th><th>الخطأ</th></tr>';CUR.errs.forEach(function(e){h+="<tr><td>"+stamp(e.at)+"</td><td>"+esc(e.dev)+"</td><td>"+esc(e.src)+'</td><td dir="auto">'+esc(e.msg)+(e.n>1?' <span class="mut">(×'+e.n+")</span>":"")+"</td></tr>"});if(!CUR.errs.length)h+='<tr><td colspan="4" class="mut">ما فيش أخطاء</td></tr>';h+="</table></div>";
h+='<div class="box pad" id="snapBox" hidden></div>';
h+='<div class="box pad"><h3>احذفها من اللوحة</h3><p class="mut" style="font-size:13px">لمكتبة تجربة أو مكتبة ما عادتش عندها المنظومة. لو رجعت تتصل ترجع تبان.</p><input type="password" id="fpw" placeholder="كلمة سر اللوحة" style="width:160px"> <button class="btn lt" id="forget">احذف</button></div>';
$("lib").innerHTML=h;
$("back").onclick=function(){show("main");load()};
$("saveNote").onclick=function(){api("/a/note",{no:l.no,notes:$("notes").value,script:$("script").value.trim()}).then(function(j){$("nmsg").textContent=j.ok?" انحفظت ✓":" "+j.error})};
$("openSnap").onclick=openSnap;
$("forget").onclick=function(){if(!confirm("تحذف «"+(l.name||l.no)+"» من اللوحة؟"))return;api("/a/forget",{no:l.no,pw:$("fpw").value}).then(function(j){if(j.ok){show("main");load()}else alert(j.error)})};
document.querySelectorAll("[data-cmd]").forEach(function(b){b.onclick=function(){sendCmd(b.getAttribute("data-cmd"))}})}
function sendCmd(t){var l=CUR.lib,b={no:l.no,type:t},m=$("cmsg");
if(t==="msg"){b.text=$("mtext").value;if(!b.text.trim())return}
if(t==="code"){if($("days").value===""){m.className="msg bad";m.textContent="اختار المدة";return}b.days=+$("days").value;b.pw=$("cpw").value;if(b.days===0&&!confirm("كود مدى الحياة ما يتسحبش. متأكد؟"))return}
if(t==="lock"||t==="unlock"){b.pw=$("lpw").value;if(t==="lock"&&!confirm("تقفل «"+(l.name||l.no)+"» على كل أجهزتها؟"))return}
if(t==="dev"){b.off={};document.querySelectorAll("[data-dev]").forEach(function(x){if(!x.checked)b.off[x.getAttribute("data-dev")]=1})}
api("/a/cmd",b).then(function(j){if(!j.ok){m.className="msg bad";m.textContent=j.error;return}m.className="msg ok";m.textContent="انبعت ✓ — يوصلها أول ما تتصل (خلال 10 دقائق لو متصلة).";
if(t==="code"){$("codeOut").innerHTML='<p>الكود: <span class="code">'+esc(j.code)+"</span><br><small>آخر يوم: "+esc(j.last)+'</small></p>';$("cpw").value=""}
if(t==="lock"||t==="unlock")$("lpw").value="";if(t==="msg")$("mtext").value="";
api("/a/lib?no="+l.no).then(function(k){if(k.ok){var keep=$("codeOut").innerHTML;CUR=k;renderLib();$("codeOut").innerHTML=keep;$("cmsg").className="msg ok";$("cmsg").textContent=m.textContent}})})}
var COLS={books:[["title","العنوان"],["author","المؤلف"],["publisher","دار النشر"],["barcode","الباركود"],["cat","التصنيف"],["qty","على الرف"],["store","في المخزن"],["price","السعر"]],
stationery:[["name","الصنف"],["barcode","الباركود"],["cat","التصنيف"],["qty","الكمية"],["price","السعر"]],
customers:[["name","الزبون"],["phone","الهاتف"],["balance","الدين"]],
invoices:[["no","رقم"],["date","التاريخ"],["total","الإجمالي"],["paid","المدفوع"],["due","الباقي"],["method","الدفع"],["items","الأصناف"]],
payments:[["date","التاريخ"],["amount","المبلغ"],["note","ملاحظة"]],
expenses:[["date","التاريخ"],["amount","المبلغ"],["cat","البند"],["note","ملاحظة"]]};
var TABN={books:"الكتب",stationery:"القرطاسية",customers:"الزبائن والديون",invoices:"الفواتير",payments:"المدفوعات",expenses:"المصروفات"};
function openSnap(){var box=$("snapBox"),no=CUR.lib.no;box.hidden=false;box.innerHTML="<h3>بياناتهم</h3><p class='mut'>جاري التحميل…</p>";box.scrollIntoView({behavior:"smooth"});
api("/a/snap?no="+no).then(function(j){if(!j.ok){box.innerHTML="<p class='red'>"+esc(j.error)+"</p>";return}var ps=[];for(var i=0;i<j.parts;i++)ps.push(fetch("/a/snap?no="+no+"&part="+i,{credentials:"same-origin"}).then(function(r){return r.text()}));
return Promise.all(ps).then(function(t){var b=atob(t.join("")),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()}).then(function(s){SNAP=JSON.parse(s);SNAP._at=j.at;renderSnap()})}).catch(function(e){box.innerHTML="<p class='red'>ما قدرناش نفتحها: "+esc(e.message)+"</p>"})}
function cell(r,k){var v=r[k];if(k==="items"&&Array.isArray(v))return v.map(function(x){return(x.name||"")+" ×"+(x.qty||1)}).join("، ");if(typeof v==="object"&&v!==null)return JSON.stringify(v);return v==null?"":v}
function renderSnap(){var box=$("snapBox"),h="<h3>بياناتهم <small class='mut'>("+stamp(SNAP._at)+")</small></h3><div class='tabs'>";Object.keys(TABN).forEach(function(k){var n=(SNAP[k]||[]).length;h+='<button data-tab="'+k+'"'+(TAB===k?' class="on"':"")+">"+TABN[k]+" ("+n+")</button>"});
h+="</div><input id='q2' placeholder='دوّر' value='"+esc(Q2)+"' style='width:100%;max-width:360px;margin-bottom:10px'>";var rows=SNAP[TAB]||[],cols=COLS[TAB],q=Q2.trim();
if(q)rows=rows.filter(function(r){return cols.some(function(c){return String(cell(r,c[0])).indexOf(q)>=0})});
h+="<div style='overflow:auto;max-height:70vh'><table><tr>"+cols.map(function(c){return"<th>"+c[1]+"</th>"}).join("")+"</tr>";rows.slice(0,500).forEach(function(r){h+="<tr>"+cols.map(function(c){return'<td dir="auto">'+esc(cell(r,c[0]))+"</td>"}).join("")+"</tr>"});
h+="</table></div>"+(rows.length>500?"<p class='mut'>يبان أول 500 من "+rows.length+" — دوّر باش تلقى الباقي.</p>":"");box.innerHTML=h;
box.querySelectorAll("[data-tab]").forEach(function(b){b.onclick=function(){TAB=b.getAttribute("data-tab");renderSnap()}});var qi=$("q2");qi.oninput=function(){Q2=qi.value;var p=qi.selectionStart;renderSnap();$("q2").focus();$("q2").setSelectionRange(p,p)}}
$("go").onclick=function(){$("lmsg").textContent="";api("/a/login",{pw:$("pw").value}).then(function(j){if(!j.ok){$("lmsg").textContent=j.error;return}$("pw").value="";show("main");load()})};
$("pw").onkeydown=function(e){if(e.key==="Enter")$("go").click()};
$("outBtn").onclick=function(){api("/a/logout",{}).then(function(){show("login")})};
$("audBtn").onclick=function(){api("/a/audit").then(function(j){var h='<p><button class="btn lt" id="back2">← رجوع</button></p><div class="box"><table><tr><th>الوقت</th><th>العنوان</th><th>شن صار</th></tr>';j.rows.forEach(function(r){h+="<tr><td>"+stamp(r.at)+'</td><td dir="ltr">'+esc(r.ip)+"</td><td>"+esc(r.what)+"</td></tr>"});$("lib").innerHTML=h+"</table></div>";show("lib");$("back2").onclick=function(){show("main");load()}})};
api("/a/libs").then(function(j){if(j.ok){D=j;show("main");renderMain();if(j.usage)api("/a/usage").then(function(u){D.u=u;renderMain()})}}).catch(function(){});
setInterval(function(){if(!$("main").hidden)load()},60000);
})();
</script></body></html>`;
