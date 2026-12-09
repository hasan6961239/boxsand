/* ============================================================
   demo/shim.js — «نسخة التجربة الأونلاين» لمنظومة خوارزم (قرار 0036)
   ------------------------------------------------------------
   المنظومة الحقيقية تكلّم المحرك (Program.cs) على /api/...؛ هنا ما فيش محرك:
   نلتقط fetch ونرد من المتصفح نفسه، وبيانات كل حساب تجربة في متصفح الزبون بس
   (localStorage)، تبدا من بيانات تجريبية (demo/seed.json) ما فيها شي حقيقي.
   الربط والإشعارات والمساعد ولوحة المطور مش في التجربة.
   على شاكلة tools/dev-server.js (نفس عقد الـ API).
   ============================================================ */
(function () {
  "use strict";
  var D = window.KHW_DEMO = window.KHW_DEMO || {};
  var realFetch = window.fetch.bind(window);
  var FULL = "في النسخة الكاملة بس — هذي نسخة تجربة";
  var PROFIT0 = "1234";

  function who() { return String(D.user || "x").replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "x"; }
  function key(k) { return "khw.demo." + k + "." + who(); }
  function get(k) { try { return localStorage.getItem(key(k)); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(key(k), v); return true; } catch (e) { return false; } }
  function res(o, status) {
    return new Response(typeof o === "string" ? o : JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayStr(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  /* البيانات التجريبية: آخر يوم فيها يصير «امبارح» عند أول فتح، باش اللوحة والتقارير يبانو حيّين */
  function shift(s) {
    var end = s._demoEnd;
    delete s._demoEnd;
    if (!end) return s;
    var y = new Date(); y.setDate(y.getDate() - 1);
    var from = new Date(end + "T12:00:00"), to = new Date(dayStr(y) + "T12:00:00");
    var n = Math.round((to - from) / 864e5);
    if (!n) return s;
    function mv(v) {
      if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
      var d = new Date(v.slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() + n);
      return dayStr(d) + v.slice(10);
    }
    ["invoices", "payments"].forEach(function (k) {
      (s[k] || []).forEach(function (x) { x.date = mv(x.date); x.at = mv(x.at); });
    });
    return s;
  }
  function load() {
    var s = get("s");
    if (s && s.length > 2) return Promise.resolve(s);
    return realFetch("demo/seed.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (o) {
      var t = JSON.stringify(shift(o));
      put("s", t);
      return t;
    });
  }
  function reset() {
    ["s", "b", "p", "a"].forEach(function (k) { try { localStorage.removeItem(key(k)); } catch (e) { } });
  }
  D.reset = reset;

  function body(init) { try { return JSON.parse((init && init.body) || "{}") || {}; } catch (e) { return {}; } }
  function list(k) { try { return JSON.parse(get(k) || "[]") || []; } catch (e) { return []; } }

  /* ---------- بيانات الكتاب من الباركود: من المتصفح مباشرة (المصادر اللي تسمح بهذا) ---------- */
  function first(a) { return a && a.length ? a[0] : ""; }
  function year(v) { var m = /(\d{4})/.exec(String(v || "")); return m ? m[1] : ""; }
  function hit(o) { return o && o.title ? { ok: true, found: true, title: o.title, author: o.author || "", publisher: o.publisher || "", year: o.year || "", pages: o.pages || 0 } : { ok: true, found: false }; }
  var ISBN = {
    google: function (c) {
      return realFetch("https://www.googleapis.com/books/v1/volumes?q=isbn:" + c).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
        var v = j && j.items && j.items[0] && j.items[0].volumeInfo;
        return hit(v && { title: v.title + (v.subtitle ? " — " + v.subtitle : ""), author: (v.authors || []).join("، "), publisher: v.publisher, year: year(v.publishedDate), pages: v.pageCount });
      });
    },
    openlib: function (c) {
      return realFetch("https://openlibrary.org/api/books?bibkeys=ISBN:" + c + "&format=json&jscmd=data").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
        var v = j && j["ISBN:" + c];
        return hit(v && { title: v.title + (v.subtitle ? " — " + v.subtitle : ""), author: (v.authors || []).map(function (a) { return a.name; }).join("، "), publisher: (first(v.publishers) || {}).name, year: year(v.publish_date), pages: v.number_of_pages });
      });
    },
    archive: function (c) {
      return realFetch("https://archive.org/advancedsearch.php?q=isbn%3A" + c + "&fl%5B%5D=title&fl%5B%5D=creator&fl%5B%5D=publisher&fl%5B%5D=date&rows=1&output=json").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
        var v = j && j.response && j.response.docs && j.response.docs[0];
        function one(x) { return Array.isArray(x) ? x.join("، ") : (x || ""); }
        return hit(v && { title: one(v.title), author: one(v.creator), publisher: one(v.publisher), year: year(v.date) });
      });
    }
  };
  function isbn(u, multi) {
    var c = String(u.searchParams.get("code") || "").replace(/[^0-9X]/gi, "").toUpperCase();
    if (c.length !== 13 && c.length !== 10) return Promise.resolve(res({ ok: false, error: "رقم الباركود لازم يكون 13 رقم (أو 10)" }));
    var fail = function () { return res({ ok: false, error: "ما قدرناش نوصلو للإنترنت — تأكد من الاتصال، أو اكتب البيانات بيدك" }); };
    if (multi) {
      var f = ISBN[u.searchParams.get("src")];
      return f ? f(c).then(res, fail) : Promise.resolve(res({ ok: true, found: false }));
    }
    return ISBN.google(c).then(function (r) { return r.found ? r : ISBN.openlib(c); }).then(function (r) { if (r.found) r.source = "Google Books / Open Library"; return res(r); }, fail);
  }

  function api(path, u, init) {
    var m = String((init && init.method) || "GET").toUpperCase(), b;
    switch (path) {
      case "/api/info":
        return res({ ok: true, version: D.version || "1.4", edition: "khwarizm", app: "منظومة خوارزم للمكاتب", build: "تجربة", dataDir: "المتصفح (نسخة تجربة)", port: 0, db: false, hasData: true, profitSet: true, demo: true });
      case "/api/act/status": case "/api/act/activate": case "/api/act/join":
        return res({ ok: true, required: false, active: true, forever: true, demo: true });
      case "/api/load": return load().then(function (t) { return res(t); });
      case "/api/save":
        b = (init && init.body) || "";
        try { var o = JSON.parse(b); if (!o || typeof o !== "object" || Array.isArray(o)) throw 0; } catch (e) { return res({ ok: false, error: "محتوى غير صالح — لم يُكتب شيء" }); }
        return res(put("s", b) ? { ok: true } : { ok: false, error: "مساحة المتصفح امتلت — في التجربة: «↺ من جديد» في الشريط تحت" });
      case "/api/claim": return res({ ok: true, token: "demo" });
      case "/api/heartbeat": case "/api/release": case "/api/backup-dir": case "/api/open-folder": return res({ ok: true });
      case "/api/backup":
        var bk = list("b"), name = "backup-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".json", cur = get("s") || "null";
        bk.unshift({ name: name, size: cur.length, date: name.slice(7, 17) + " " + name.slice(18, 23).replace("-", ":"), data: cur });
        put("b", JSON.stringify(bk.slice(0, 3)));
        return res({ ok: true, name: name });
      case "/api/backups": return res(list("b").map(function (x) { return { name: x.name, size: x.size, date: x.date }; }));
      case "/api/restore":
        b = body(init);
        var hitB = list("b").filter(function (x) { return x.name === b.name; })[0];
        if (!hitB) return res({ ok: false, error: "النسخة غير موجودة" });
        put("s", hitB.data); return res({ ok: true });
      case "/api/profit-unlock": return res({ ok: String(body(init).code || "").trim() === (get("p") || PROFIT0) });
      case "/api/profit-code":
        b = String(body(init).code || "").trim();
        if (b.length < 4) return res({ ok: false, error: "الرمز قصير جداً" });
        put("p", b); return res({ ok: true });
      case "/api/archive":
        b = body(init);
        if (!/^\d{4}$/.test(String(b.year || ""))) return res({ ok: false, error: "سنة غير صالحة" });
        var ar = {}; try { ar = JSON.parse(get("a") || "{}") || {}; } catch (e) { }
        ar[b.year] = b.invoices || [];
        return res(put("a", JSON.stringify(ar)) ? { ok: true, file: "archive/invoices-" + b.year + ".json" } : { ok: false, error: "مساحة المتصفح امتلت" });
      case "/api/archives":
        var al = {}; try { al = JSON.parse(get("a") || "{}") || {}; } catch (e) { }
        return res(Object.keys(al).sort().reverse().map(function (y) { return { year: y, size: JSON.stringify(al[y]).length }; }));
      case "/api/archive-read":
        var a2 = {}; try { a2 = JSON.parse(get("a") || "{}") || {}; } catch (e) { }
        var yr = u.searchParams.get("year");
        return a2[yr] ? res(a2[yr]) : res({ ok: false, error: "لا يوجد أرشيف لهذه السنة" });
      case "/api/device": return res({ ok: true, fp: "DEMO-0000-0000" });
      case "/api/isbn": return isbn(u, false);
      case "/api/isbn2": return isbn(u, true);
      case "/api/net": return res({ ok: true, online: navigator.onLine !== false });
      case "/api/link":
        if (m === "POST") return res({ ok: false, error: "ربط الأجهزة " + FULL });
        return res({ ok: true, data: { role: "", linked: false, db: false, x3: false, device: "نسخة تجربة" } });
      case "/api/log-tail": return res({ ok: true, text: "" });
      case "/api/preset": return res({ ok: false });
      case "/api/panel/status": return res({ ok: true, on: false });
      case "/api/uninstall": case "/api/quit": return res({ ok: false, error: "هذي نسخة تجربة في المتصفح" });
    }
    if (path === "/api/sync" || path.indexOf("/api/link/") === 0) return res({ ok: false, error: "الربط بالتلفون والأجهزة " + FULL });
    if (path === "/api/notify") return res({ ok: false, error: "الإشعارات " + FULL });
    if (path.indexOf("/api/ai") === 0) return res({ ok: false, error: "المساعد " + FULL });
    return res({ ok: false, error: FULL }, path.indexOf("/api/x3/") === 0 ? 404 : 200);
  }

  window.fetch = function (input, init) {
    var raw = typeof input === "string" ? input : (input && input.url) || "";
    var u;
    try { u = new URL(raw, location.href); } catch (e) { return realFetch(input, init); }
    if (u.origin === location.origin && u.pathname.indexOf("/api/") === 0) {
      try { return Promise.resolve(api(u.pathname, u, init)); } catch (e) { return Promise.resolve(res({ ok: false, error: String(e && e.message || e) }, 500)); }
    }
    return realFetch(input, init);
  };
})();
