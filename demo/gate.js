/* ============================================================
   demo/gate.js — باب «نسخة التجربة»: ما تفتحش المنظومة إلا بحساب تجربة صالح
   ------------------------------------------------------------
   الحساب يتأكد منه «لوحة المطور» (cloud/dev-panel.js، /d/check). بعدها بس
   تتحمّل ملفات المنظومة بالترتيب. التأكد يتعاود كل 10 دقائق: حساب خلص أو وقّفته
   من اللوحة ⇒ يرجع لشاشة الدخول.
   ============================================================ */
(function () {
  "use strict";
  var D = window.KHW_DEMO = window.KHW_DEMO || {};
  var SCRIPTS = ["jsbarcode", "core", "inventory", "branches", "notify", "consign", "count", "sales", "people",
    "expenses", "stale", "labels", "staff", "reports", "ai"];
  var tok = "", user = "";
  try { tok = localStorage.getItem("khw.demo.tok") || ""; user = localStorage.getItem("khw.demo.u") || ""; } catch (e) { }

  function out(msg) {
    try { localStorage.removeItem("khw.demo.tok"); } catch (e) { }
    location.replace("index.html" + (msg ? "?m=" + encodeURIComponent(msg) : ""));
  }
  function check() {
    return fetch(String(D.panel || "").replace(/\/*$/, "/") + "d/check", {
      method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ tok: tok }), cache: "no-store"
    }).then(function (r) { return r.json(); });
  }
  function daysLeft(until) { return Math.max(0, Math.ceil((Number(until) - Date.now()) / 864e5)); }
  function bar(r) {
    var el = document.createElement("div");
    el.id = "demoBar";
    el.setAttribute("style", "position:fixed;left:12px;bottom:12px;z-index:99999;background:#16191d;color:#fff;border-radius:999px;padding:7px 14px;font:600 13px system-ui,sans-serif;display:flex;gap:10px;align-items:center;box-shadow:0 6px 20px rgba(0,0,0,.25);direction:rtl");
    var n = daysLeft(r.until);
    el.innerHTML = '<span>🧪 نسخة تجربة · باقي ' + n + (n === 1 ? " يوم" : " أيام") + ' · رمز الأرباح 1234</span>' +
      '<a href="#" id="demoReset" style="color:#9fe3ea;text-decoration:none" title="يرجّع البيانات التجريبية من الأول">↺ من جديد</a>' +
      '<a href="#" id="demoOut" style="color:#ffb4a8;text-decoration:none">خروج</a>';
    document.body.appendChild(el);
    document.getElementById("demoOut").onclick = function (e) {
      e.preventDefault();
      fetch(String(D.panel || "").replace(/\/*$/, "/") + "d/out", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ tok: tok }) }).catch(function () { });
      out("");
    };
    document.getElementById("demoReset").onclick = function (e) {
      e.preventDefault();
      if (!confirm("نرجّعو البيانات التجريبية من الأول؟ كل اللي درته في التجربة يتمسح.")) return;
      if (D.reset) D.reset();
      location.reload();
    };
  }
  function boot(i) {
    if (i >= SCRIPTS.length) { window.App.boot(); return; }
    var s = document.createElement("script");
    s.src = "js/" + SCRIPTS[i] + ".js?v=" + (D.build || "");
    s.onload = function () { boot(i + 1); };
    s.onerror = function () { document.body.innerHTML = '<p style="padding:40px;font:18px system-ui">ما قدرناش نحمّلو المنظومة — تأكد من الإنترنت وحدّث الصفحة.</p>'; };
    document.body.appendChild(s);
  }
  function fail(t) {
    var w = document.createElement("div");
    w.setAttribute("style", "position:fixed;inset:0;background:#f3f2ee;display:grid;place-items:center;z-index:99999;font:18px system-ui,sans-serif;text-align:center;padding:20px;direction:rtl");
    w.innerHTML = "<div><p>" + t + '</p><button onclick="location.reload()" style="font:inherit;padding:10px 22px;border-radius:999px;border:0;background:#11707a;color:#fff">جرّب مرة ثانية</button></div>';
    document.body.appendChild(w);
  }

  if (!tok) { out(""); return; }
  D.user = user;
  check().then(function (r) {
    if (!r || !r.ok) { out((r && r.error) || "ادخل من جديد"); return; }
    D.until = r.until;
    var go = function () { bar(r); boot(0); };
    if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
    setInterval(function () {
      check().then(function (x) { if (x && x.ok === false) out(x.error || "انتهت التجربة"); }).catch(function () { });
    }, 10 * 60e3);
  }).catch(function () {
    var f = function () { fail("ما قدرناش نتأكدو من حسابك — تأكد من الإنترنت."); };
    if (document.body) f(); else document.addEventListener("DOMContentLoaded", f);
  });
})();
