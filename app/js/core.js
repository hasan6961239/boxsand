/* ============================================================
   core.js — الحالة، الحفظ، الأدوات المشتركة، التنقل
   ============================================================ */

var App = (function () {

  var S = null;              // الحالة الكاملة
  var pendingProfitCode = "";   // رمز أرباح من نسخة قديمة، يُنقل إلى النواة عند الإقلاع
  var saveTimer = null;
  var saving = false;
  var dirty = false;
  /* تطبيق طرابلس يعلّم body (قرار 0026): محله الجديد بلونه البنفسجي */
  var EDITION = (document.body && document.body.getAttribute("data-edition")) || "misrata";
  /* X4 (طرابلس): ما يُبنى لها لا يصل مصراتة قبل صوره وموافقة صاحب المشروع. يُقرأ كل مرة
     (الاختبار يغيّره على صفحة مفتوحة) */
  function isX4() { return !!document.body && document.body.getAttribute("data-edition") === "tripoli"; }

  /* ما تفعّله كل نسخة (قرار 0031). مصراتة: لا شيء منها، كما كانت. طرابلس: كل ما بُني لها، كما كانت.
     «منظومة خوارزم» (النسخة العامة، مكتبة واحدة مستقلة): شكل مصراتة، ومن طرابلس الموظفون والصلاحيات
     والسجلات والجرد الأول والسعر عند البيع؛ ولها وحدها single: فرع واحد بلا فروع أخرى ولا جهاز ثانٍ،
     وchatgpt: مفتاح «مشاركة مجموع الربح» لربط ChatGPT */
  var FEATS = {
    tripoli: {
      staff: 1, logs: 1, bigLog: 1, firstCount: 1, zeroPrice: 1, phoneShop: 1,
      subjects: 1, exportPage: 1, oldImport: 1, authors: 1, devices: 1, fastSync: 1, hideMoney: 1, terms4: 1
    },
    khwarizm: { staff: 1, logs: 1, bigLog: 1, firstCount: 1, zeroPrice: 1, phoneShop: 1, single: 1, isbnMulti: 1, net: 1, devOpts: 1, panel: 1, ai: 1, chatgpt: 1 }
  };
  /* منظومة خوارزم: ما يطفيه صاحب المنظومة من «خيارات المطور» (S.meta.dev.off، يصل كل أجهزة المكتبة).
     «page:<صفحة>» يخفيها من الشريط، و«feat:<ميزة>» يطفيها. مصراتة وطرابلس: لا شيء من هذا */
  var DEV_FEATS = { staff: 1, firstCount: 1, zeroPrice: 1, net: 1 };
  function edName() { return (document.body && document.body.getAttribute("data-edition")) || "misrata"; }
  function devOff(k) {
    if (edName() !== "khwarizm") return false;
    var d = S && S.meta && S.meta.dev;
    return !!(d && d.off && d.off[k]);
  }
  function feat(f) {
    var m = FEATS[edName()];
    if (!(m && m[f])) return false;
    return !(DEV_FEATS[f] && devOff("feat:" + f));
  }

  /* ---------- النموذج الافتراضي ---------- */

  function blank() {
    return {
      meta: {
        version: 1,
        shopName: "",
        phone: "",
        address: "",
        currency: "د.ل",
        receiptWidth: "80",
        printMode: "image",
        autoPrint: true,
        uiSize: "lg",
        cardName: "البطاقة المصرفية",
        theme: EDITION === "tripoli" ? "violet" : EDITION === "khwarizm" ? "teal" : "green",
        lastBook: { lib: "", shelf: "", cat: "", publisher: "", qty: 2, min: 0 },
        lastStat: { cat: "", loc: "", unit: "", qty: 2, min: 0 },
        quickPicks: [],
        footer: "شكراً لزيارتكم",
        libraries: ["A", "B", "C"],
        shelves: 6,
        bookCats: ["مدرسي", "ديني", "روايات", "أطفال", "جامعي", "تنمية بشرية", "متنوع"],
        statCats: ["أقلام", "دفاتر", "ورق", "أدوات مكتبية", "حقائب", "رسم وألوان", "متنوع"],
        units: ["قطعة", "علبة", "دزينة", "رزمة", "طقم", "متر", "كيلو"],
        setupDone: false
      },
      branch: { id: "", name: "", city: "", phone: "", label: "", no: 0 },
      sync: { url: "", key: "", site: "", auto: true, everyMin: 10, lastAt: "", lastOk: false, lastError: "", lastHash: "" },
      notify: {
        enabled: false, server: "https://ntfy.sh", topic: "",
        kinds: { low: true, out: true, sale: false, bigsale: false, debt: true, pay: false, transfer: true, daily: true },
        bigAmount: 100, dailyHour: 20, lastDaily: "", log: []
      },
      consignors: [], consignments: [], consPayments: [], closings: [], publishers: [],
      supPayments: [],
      /* طرابلس: المؤلفون الذين لهم حصة من كل نسخة تُباع، وما دُفع لهم */
      authors: [], authorPays: [],
      /* المصروفات (expenses.js) */
      expenses: [],
      counts: [], countSession: null,
      remotes: [],
      warehouses: [],
      outbox: [],
      books: [], stationery: [], customers: [], suppliers: [],
      invoices: [], payments: [], purchases: [], log: [],
      counters: { invoice: 0, book: 0, stat: 0 }
    };
  }

  function heal(s) {
    var b = blank();
    if (!s || typeof s !== "object") return b;
    for (var k in b) { if (!(k in s) || s[k] === null) s[k] = b[k]; }
    for (var m in b.meta) { if (!(m in s.meta) || s.meta[m] === null) s.meta[m] = b.meta[m]; }
    if (!s.meta.lastBook || typeof s.meta.lastBook !== "object") s.meta.lastBook = b.meta.lastBook;
    if (!s.meta.lastStat || typeof s.meta.lastStat !== "object") s.meta.lastStat = b.meta.lastStat;
    if (!Array.isArray(s.meta.quickPicks)) s.meta.quickPicks = [];
    /* الرمز صار مجزّأً في النواة. من غيّر رمزه في نسخة قديمة كان رمزه
       مخزّناً هنا — ننقله أولاً ثم نمسحه، وإلا عاد الرمز الافتراضي بصمت
       وفقد صاحب المحل رمزه الذي اختاره. */
    if (s.meta.profitCode) { pendingProfitCode = String(s.meta.profitCode); delete s.meta.profitCode; }
    for (var br in b.branch) { if (!(br in s.branch) || s.branch[br] === null) s.branch[br] = b.branch[br]; }
    repairBranch(s);
    for (var sy in b.sync) { if (!(sy in s.sync) || s.sync[sy] === null) s.sync[sy] = b.sync[sy]; }
    if (!s.notify || typeof s.notify !== "object") s.notify = b.notify;
    for (var nk in b.notify) { if (!(nk in s.notify) || s.notify[nk] === null) s.notify[nk] = b.notify[nk]; }
    for (var kk in b.notify.kinds) { if (!(kk in s.notify.kinds)) s.notify.kinds[kk] = b.notify.kinds[kk]; }
    for (var c in b.counters) { if (typeof s.counters[c] !== "number") s.counters[c] = b.counters[c]; }
    ["books", "stationery", "customers", "suppliers", "invoices", "payments", "purchases", "log",
      "remotes", "warehouses", "outbox",
      "consignors", "consignments", "consPayments", "closings", "publishers", "counts", "supPayments", "staff", "roles",
      "authors", "authorPays", "expenses"]
      .forEach(function (k) { if (!Array.isArray(s[k])) s[k] = []; });
    return s;
  }

  /* ---------- الاتصال بالنواة ----------
     كل نداء يحمل ترويسة X-Qirtasiya. الترويسة المخصّصة تُجبر المتصفح على
     طلب preflight قبل أي نداء من أصل آخر، والنواة لا ترسل ترويسات CORS —
     فلا تستطيع صفحة ويب خارجية أن تكتب في بياناتك ولو كانت المنظومة تعمل. */

  var ownerToken = "";          // رمز النافذة المالكة — بدونه لا يُقبل الحفظ
  var readOnly = false;         // نافذة ثانية، أو ملف بيانات تالف
  var blockReason = "";

  function api(path, opts) {
    opts = opts || {};
    var h = { "X-Qirtasiya": "1" };
    for (var k in (opts.headers || {})) h[k] = opts.headers[k];
    if (ownerToken) h["X-Owner"] = ownerToken;
    return fetch(path, {
      method: opts.method || "GET",
      headers: h,
      body: opts.body,
      keepalive: !!opts.keepalive
    }).then(function (r) {
      /* انتهت مدة التفعيل والمنظومة مفتوحة: المحرك يرفض كل شيء، والشاشة تقفل */
      if (r.status === 403 && path.indexOf("/api/act/") !== 0) {
        r.clone().json().then(function (d) { if (d && d.locked) actLocked(); }).catch(function () { });
      }
      return r;
    });
  }

  /* ---------- التفعيل (قرار 0028، والرمز الثابت قرار 0030) ----------
     المحرك يرفض كل شيء بلا تفعيل (لا قراءة ولا كتابة ولا ربط)؛ هنا الشاشة وحدها:
     صاحب المنظومة يكتب رمز التفعيل على الجهاز نفسه. بعد التفعيل تُعاد الصفحة. */
  var act = { required: false, active: true };
  var actOn = false;

  function actStatus() {
    return fetch("/api/act/status", { headers: { "X-Qirtasiya": "1" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  /* قبل أي شيء: نسخة قديمة من المحرك بلا تفعيل (أو خطأ) لا تمنع الفتح — المحرك هو الحَكَم */
  function actCheck() {
    return actStatus().then(function (d) {
      if (d && d.ok) act = d;
      if (act.required && !act.active) { actScreen(); return false; }
      return true;
    });
  }

  /* وسط العمل: إعادة الصفحة تقف عند شاشة التفعيل قبل أي مؤقت أو رسم */
  function actLocked() {
    if (actOn) return;
    actStatus().then(function (d) {
      if (d && d.ok) act = d;
      if (act.required && !act.active && !actOn) { actOn = true; location.reload(); }
    });
  }

  /* خانة الرمز: مخفية بنقاط (اللي واقف ما يقراهاش)، و«إظهار» للتأكد منها */
  function actField(id) {
    /* منظومة خوارزم: كود قصير ظاهر (XXXX-XXXX-XXXX)، لا رمز سري */
    if (act.general) return '<div class="act-in"><input id="' + id + '" class="inp act-code" type="text" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="XXXX-XXXX-XXXX"></div>' +
      '<p class="muted small act-ar" data-ar="' + id + '" hidden>⚠️ الكيبورد على العربي — بدّله للإنجليزي (Alt + Shift)</p>';
    return '<div class="act-in"><input id="' + id + '" class="inp act-code" type="password" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="اكتب الرمز هنا">' +
      '<button type="button" class="btn act-eye" data-eye="' + id + '">إظهار</button></div>' +
      '<p class="muted small act-ar" data-ar="' + id + '" hidden>⚠️ الكيبورد على العربي — بدّله للإنجليزي (Alt + Shift)</p>';
  }

  /* حروف عربية في الخانة = لغة الكيبورد؛ نقولها قبل الضغط على «تفعيل» */
  function actWatch(root) {
    root.addEventListener("input", function (e) {
      var t = e.target;
      if (!t || !t.classList || !t.classList.contains("act-code")) return;
      var w = root.querySelector('[data-ar="' + t.id + '"]');
      if (w) w.hidden = !/[\u0621-\u064A\u0671-\u06D3]/.test(t.value);
    });
    root.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-eye]") : null;
      if (!b) return;
      var i = document.getElementById(b.getAttribute("data-eye"));
      if (!i) return;
      i.type = i.type === "password" ? "text" : "password";
      b.textContent = i.type === "password" ? "إظهار" : "إخفاء";
      i.focus();
    });
  }

  /* ---------- ترخيص منظومة خوارزم (قرار 0032) ----------
     رقم ترخيص المكتبة وزر واتساب لصاحب المنظومة، وكود التفعيل يُكتب على أي كمبيوتر فيتفعّل الكل.
     كمبيوتر جديد لمكتبة مفعّلة يُربط كمبيوتراً ثانياً من هنا نفسه فيأخذ ترخيصها */
  function waNum() { return String(act.contact || "").replace(/\D/g, ""); }
  function waShow() {
    var n = waNum();
    if (!/^218\d{9}$/.test(n)) return n;
    var l = "0" + n.slice(3);
    return l.slice(0, 3) + "-" + l.slice(3, 6) + "-" + l.slice(6, 9) + "-" + l.slice(9);
  }
  function waLink() {
    var n = waNum();
    if (!n) return "";
    /* آخر يوم في الاشتراك الحالي (تجديد قبل النهاية يبدأ بعده) وتاريخ الكمبيوتر عند المنظومة (ساعة تقدّمت مرة) */
    var t = "السلام عليكم، نبي " + (act.expired || act.active ? "تجديد اشتراك" : "تفعيل") + " منظومة خوارزم للمكاتب.\nرقم الترخيص: " + (act.licNo || "") +
      (act.until ? "\nالاشتراك الحالي حتى: " + act.until : "") + (act.today ? "\nتاريخ الكمبيوتر: " + act.today : "");
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(t);
  }
  function waBtn() {
    var u = waLink();
    return u ? '<a class="btn lic-wa" href="' + esc(u) + '" target="_blank" rel="noopener">💬 تواصل عبر واتساب' +
      (waShow() ? ' <bdi dir="ltr">' + esc(waShow()) + "</bdi>" : "") + "</a>" : "";
  }

  function licScreen() {
    actOn = true;
    var exp = !!act.expired, plock = !!act.plock;
    document.body.innerHTML =
      '<div class="act-screen"><div class="card act-card">' +
      '<img class="lic-logo" src="icon.png" alt="">' +
      "<h2>" + (plock ? "المنظومة موقوفة — يرجى التواصل مع صاحب المنظومة" : exp ? "يرجى التواصل لتجديد الاشتراك" : "تفعيل منظومة خوارزم للمكاتب") + "</h2>" +
      '<p class="muted act-lead">' + (plock
        ? "صاحب المنظومة وقّف المنظومة في هذه المكتبة، على كل أجهزتها. بياناتك محفوظة زي ما هي.<br>تواصل معاه، وتفتح وحدها لما يفتحها."
        : exp
        ? "انتهى الاشتراك يوم <b dir=\"ltr\">" + esc(act.until || "") + "</b>، والمنظومة مقفولة على كل أجهزة المكتبة.<br>بعد التجديد اكتب الكود هنا."
        : act.second && !act.licNo ? "هذا كمبيوتر ثانٍ لم تصله بيانات الكمبيوتر الرئيسي، أو قاعدته منسوخة من جهاز آخر: اربطه من جديد تحت."
        : act.second ? "هذا كمبيوتر ثانٍ: يتفعّل وحده لما يتفعّل الكمبيوتر الرئيسي، أو اكتب كود المكتبة هنا."
        : "المنظومة تحتاج كود تفعيل لهذه المكتبة.<br>أرسل رقم الترخيص لصاحب المنظومة، ويرسلك الكود.") + "</p>" +
      '<div class="lic-no"><span class="muted small">رقم الترخيص</span><b dir="ltr" id="licNo">' + esc(act.licNo || "—") + "</b></div>" +
      waBtn() +
      '<div class="field"><label for="actCode">كود التفعيل</label>' + actField("actCode") + "</div>" +
      '<p class="act-msg" hidden></p>' +
      '<button type="button" class="btn primary lg act-go" data-act="go">تفعيل</button>' +
      (act.second && act.licNo ? "" : '<details class="lic-join"' + (act.second ? " open" : "") + '><summary>هذا كمبيوتر ثانٍ لمكتبة عندها المنظومة؟</summary>' +
        '<p class="muted small">يأخذ ترخيص المكتبة وبياناتها من الكمبيوتر الرئيسي، بلا كود. العنوان وكلمة السر تلقاهم في الكمبيوتر الرئيسي: ' +
        "الإعدادات ← «الأجهزة وتطبيق الهاتف».</p>" +
        '<input class="inp" id="ljUrl" dir="ltr" placeholder="https://xxxx.workers.dev" autocomplete="off">' +
        '<input class="inp" id="ljKey" dir="ltr" placeholder="كلمة سر الربط" autocomplete="off">' +
        '<input class="inp" id="ljName" placeholder="اسم هذا الجهاز أو اسمك" autocomplete="off">' +
        '<button type="button" class="btn" data-act="join">اربطه كمبيوتراً ثانياً</button>' +
        '<p class="act-msg lj-msg" hidden></p></details>') +
      '<p class="muted small act-foot">الكود يُكتب على أي كمبيوتر في المكتبة فيتفعّل الكل، والهواتف معها.' +
      (act.today ? '<br>تاريخ هذا الكمبيوتر عند المنظومة: <bdi dir="ltr">' + esc(act.today) + "</bdi>" : "") + "</p>" +
      "</div></div>";
    document.body.className = "act-body";
    actWatch(document.body);
    document.body.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-act]") : null;
      if (!b) return;
      if (b.getAttribute("data-act") === "go") actGo();
      else if (b.getAttribute("data-act") === "join") licJoin(b, false);
    });
    var inp = document.getElementById("actCode");
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") actGo(); });
    inp.focus();
    /* تجدّد على كمبيوتر آخر في المكتبة: يصل بالمزامنة، وهذه الشاشة تفتح وحدها.
       وتُرسم من جديد لو تغيّر ما فيها (رقم الترخيص بعد الربط، كمبيوتر ثانٍ، انتهى الاشتراك) */
    setInterval(function () {
      actStatus().then(function (d) {
        if (d && d.ok && (d.active || (d.licNo || "") !== (act.licNo || "") || !!d.second !== !!act.second || !!d.expired !== !!act.expired || !!d.plock !== !!act.plock)) location.reload();
      });
    }, 20000);
  }

  function licJoin(btn, replace) {
    var v = function (id) { var e = document.getElementById(id); return e ? String(e.value || "").trim() : ""; };
    var m = document.querySelector(".lj-msg");
    var say = function (t, good) { if (m) { m.textContent = t || ""; m.hidden = !t; m.className = "act-msg lj-msg" + (good ? " good" : ""); } };
    if (!v("ljUrl") || !v("ljKey")) { say("اكتب عنوان خادم الربط وكلمة سره."); return; }
    btn.disabled = true; say("يحمّل نسخة الكمبيوتر الرئيسي… قد يأخذ دقيقة.", true);
    fetch("/api/act/join", {
      method: "POST", headers: { "X-Qirtasiya": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ url: v("ljUrl"), key: v("ljKey"), name: v("ljName") || "كمبيوتر ثانٍ", replace: !!replace })
    }).then(function (r) { return r.json(); }).then(function (d) {
      btn.disabled = false;
      if (d && d.ok) {
        if (d.active) { say("رُبط وتفعّل مع الكمبيوتر الرئيسي ✓ لحظة وتفتح المنظومة…", true); setTimeout(function () { location.reload(); }, 1200); }
        else {
          /* الشاشة تُرسم من جديد برقم ترخيص المكتبة (من الكمبيوتر الرئيسي) بدل رقم هذا الجهاز */
          say("رُبط بالكمبيوتر الرئيسي، لكن المكتبة غير مفعّلة بعد: لحظة وتظهر رقم ترخيصها، وبعدها اكتب كود المكتبة.", true);
          setTimeout(function () { location.reload(); }, 2500);
        }
        return;
      }
      /* بيانات تُستبدل، أو عمليات لم تصل (قاعدة منسوخة من جهاز آخر لا ترسلها أبداً): يُسأل، ونسختها تبقى في backups */
      if (d && (d.code === "has-data" || d.code === "unsent") && !replace) {
        if (window.confirm(d.error + " متأكد؟")) licJoin(btn, true); else say("");
        return;
      }
      say((d && d.error) || "تعذّر الربط.");
    }).catch(function () { btn.disabled = false; say("ما قدرناش نوصلو لمحرك المنظومة — سكّرها وافتحها مرة تانية."); });
  }

  function actScreen() {
    if (act.general) { licScreen(); return; }
    actOn = true;
    var exp = !!act.expired;
    document.body.innerHTML =
      '<div class="act-screen"><div class="card act-card">' +
      '<div class="act-ico">🔒</div>' +
      "<h2>" + (exp ? "انتهت مدة التفعيل" : "تفعيل المنظومة") + "</h2>" +
      '<p class="muted act-lead">' + (exp
        ? "انتهى التفعيل على هذا الجهاز يوم <b dir=\"ltr\">" + esc(act.until || "") + "</b>.<br>اكتب رمز تفعيل جديد."
        : "المنظومة غير مفعّلة على هذا الجهاز.<br>اكتب رمز التفعيل.") + "</p>" +
      '<div class="field"><label for="actCode">رمز التفعيل</label>' + actField("actCode") + "</div>" +
      '<p class="act-msg" hidden></p>' +
      '<button type="button" class="btn primary lg act-go" data-act="go">تفعيل</button>' +
      '<p class="muted small act-foot">بعد التفعيل يبقى الجهاز مفعّلاً حتى لو انمسحت المنظومة وتثبّتت من جديد.</p>' +
      "</div></div>";
    document.body.className = "act-body";
    actWatch(document.body);
    document.body.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-act]") : null;
      if (b && b.getAttribute("data-act") === "go") actGo();
    });
    var inp = document.getElementById("actCode");
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") actGo(); });
    inp.focus();
  }

  function actMsg(t, good) {
    var m = document.querySelector(".act-msg");
    if (!m) return;
    m.textContent = t || ""; m.hidden = !t;
    m.className = "act-msg" + (good ? " good" : "");
  }

  function actGo() {
    var inp = document.getElementById("actCode"), go = document.querySelector(".act-go");
    if (go.disabled) return;
    go.disabled = true;
    go.textContent = "لحظة…";
    actMsg("");
    fetch("/api/act/activate", {
      method: "POST",
      headers: { "X-Qirtasiya": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ code: inp.value })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok && d.active) {
        act = d;
        actMsg("تم التفعيل ✓ " + (d.forever ? "مدى الحياة" : "حتى " + d.until) + " — لحظة وتفتح المنظومة…", true);
        setTimeout(function () { location.reload(); }, 1200);
        return;
      }
      go.disabled = false; go.textContent = "تفعيل";
      actMsg((d && d.error) || "ما قدرناش نفعّلو — جرّب مرة تانية.");
      inp.select();
    }).catch(function () {
      go.disabled = false; go.textContent = "تفعيل";
      actMsg("ما قدرناش نوصلو لمحرك المنظومة — سكّرها وافتحها مرة تانية.");
    });
  }

  /* بطاقة في الإعدادات: الحالة، ورمز جديد (تمديد المدة أو مدى الحياة) */
  function actCard() {
    if (!act.required) return "";
    if (act.general) {
      var gs = act.forever ? "مفعّلة مدى الحياة" : act.active ? "الاشتراك حتى <b dir=\"ltr\">" + esc(act.until) + "</b>" : "غير مفعّلة";
      return '<div class="card"><div class="card-head"><h3>الاشتراك</h3></div><div class="card-body act-set">' +
        '<p style="margin-top:0;line-height:1.9">' + gs + '<br>رقم الترخيص: <b dir="ltr">' + esc(act.licNo || "—") + "</b></p>" +
        (act.forever ? "" : '<div class="field"><label for="actNew">كود جديد (تجديد أو مدى الحياة)</label>' + actField("actNew") + "</div>" +
          '<div class="row" style="gap:8px;margin-top:10px"><button class="btn primary" onclick="App.actRenew()">تفعيل الكود</button>' + waBtn() + "</div>") +
        "</div></div>";
    }
    var st = act.forever ? (act.kind === "upgrade" ? "مفعّلة للأبد (كانت تعمل على هذا الجهاز قبل التفعيل)" : "مفعّلة مدى الحياة")
      : act.active ? "مفعّلة حتى <b dir=\"ltr\">" + esc(act.until) + "</b>" : "غير مفعّلة";
    return '<div class="card"><div class="card-head"><h3>التفعيل</h3></div><div class="card-body act-set">' +
      '<p style="margin-top:0">' + st + "</p>" +
      (act.forever ? "" : '<div class="field"><label for="actNew">رمز جديد (لتمديد المدة أو مدى الحياة)</label>' + actField("actNew") + "</div>" +
        '<button class="btn primary" onclick="App.actRenew()">تفعيل الرمز</button>') +
      "</div></div>";
  }

  var actSetWatched = false;
  function actRenew() {
    var inp = document.getElementById("actNew");
    apiJson("/api/act/activate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: inp ? inp.value : "" }) })
      .then(function (d) {
        if (d && d.ok) { act = d; toast(d.forever ? "تم التفعيل مدى الحياة." : (act.general ? "تم التجديد: الاشتراك حتى " : "تم التفعيل حتى ") + d.until + ".", "ok"); rerender(); paintActBar(); }
        else toast((d && d.error) || "ما قدرناش نفعّلو الرمز.", "bad");
      }).catch(function () { toast("ما قدرناش نوصلو لمحرك المنظومة.", "bad"); });
  }

  /* قبل انتهاء المدة بثلاثة أيام: شريط تنبيه فوق الصفحات */
  function paintActBar() {
    if (!actSetWatched) { actSetWatched = true; actWatch(document.body); }
    var old = document.getElementById("actBar");
    if (old) old.remove();
    if (!act.required || !act.active || act.forever || act.hoursLeft > 72) return;
    var d = Math.floor(act.hoursLeft / 24), hh = act.hoursLeft % 24;
    var left = d >= 1 ? (d === 1 ? "يوم" : d === 2 ? "يومين" : d + " أيام") : (hh <= 1 ? "أقل من ساعة" : hh + " ساعات");
    var bar = document.createElement("div");
    bar.id = "actBar";
    bar.className = "act-bar";
    if (act.general) {
      bar.innerHTML = "⏳ اشتراك المنظومة ينتهي بعد <b>" + left + '</b> (آخر يوم <span dir="ltr">' + esc(act.until) + "</span>) — بعدها تقفل على كل الأجهزة. " +
        "تواصل لتجديد الاشتراك. " + (waLink() ? '<a href="' + esc(waLink()) + '" target="_blank" rel="noopener">واتساب</a>' : "") +
        '<a href="#/settings?tab=data">إدخال كود جديد</a>';
    } else
    bar.innerHTML = "⏳ التفعيل على هذا الجهاز ينتهي بعد <b>" + left + '</b> (<span dir="ltr">' + esc(act.until) + "</span>). " +
      "كلّم صاحب المنظومة يدخل رمز جديد قبل ما تقفل. " +
      '<a href="#/settings?tab=data">إدخال رمز جديد</a>';
    var view = document.getElementById("view");
    if (view && view.parentNode) view.parentNode.insertBefore(bar, view);
  }

  function apiJson(path, opts) {
    return api(path, opts).then(function (r) { return r.json(); });
  }

  /* نداء كتابة يفشل بصوت مسموع.

     fetch لا يرفض الوعد عند 403 أو 409 — يرفض عند انقطاع الشبكة فقط.
     فكل نداء كُتب `api(...).then(نجاح)` كان يعلن النجاح ولو ردّ الخادم
     «ليست النافذة المالكة». هكذا بدا زر الاستعادة وكأنه لا يفعل شيئاً:
     يقول «استُعيدت البيانات» ثم يعيد التحميل على لا شيء.

     هذه الدالة ترفض الوعد برسالة مفهومة، فلا يمر فشل بصمت. */
  function apiWrite(path, opts) {
    return api(path, opts).then(function (r) {
      return r.text().then(function (t) {
        var d = null;
        try { d = JSON.parse(t); } catch (e) { }

        if (r.status === 409 || (d && d.notOwner)) {
          throw new Error("المنظومة مفتوحة في نافذة أخرى. أغلقها أو اضغط «تحكّم من هذه النافذة».");
        }
        if (!r.ok) {
          throw new Error((d && d.error) ? d.error : ("تعذّرت العملية (رمز " + r.status + ")"));
        }
        if (d && d.ok === false && !d.forgot) {
          throw new Error(d.error || "تعذّرت العملية.");
        }
        return d;
      });
    });
  }

  /* ---------- التحميل والحفظ ---------- */

  /* الملف التالف لا يُبتلع بصمت: نتوقف ونعرض شاشة استرجاع.
     البدء بحالة فارغة ثم الحفظ فوقها كان يمحو ما تبقّى من البيانات. */
  function load() {
    return api("/api/load").then(function (r) { x3Seen(r); return r.text(); })
      .then(function (txt) {
        var t = String(txt == null ? "" : txt).trim();
        if (t === "" || t === "null") { S = heal(null); return S; }   // أول تشغيل
        var parsed;
        try { parsed = JSON.parse(t); }
        catch (e) {
          S = heal(null);
          block("ملف البيانات تالف — لم تُفتح أي بيانات، ولن يُحفظ شيء فوقه.");
          return S;
        }
        x3Snap(parsed);
        S = heal(parsed);
        return S;
      })
      .catch(function () {
        S = heal(null);
        block("تعذّر الاتصال بمحرك البرنامج.");
        return S;
      });
  }

  /* ---------- على الأساس الجديد (قرار 0025) ----------
     بعد ربط الأجهزة البيانات في قاعدة البرنامج، وقد يغيّرها الجهاز الآخر. النواة
     تعطي مع كل تحميل وحفظ رقم ما رأته هذه النافذة (rev) فتحفظ ما غيّرته هي وحده،
     وتعلن في النبض أن شيئاً تغيّر (gen). نعيد التحميل والنافذة ساكنة: لا حفظ
     معلّق، ولا نافذة حوار مفتوحة، ولا كتابة في خانة. قبل الربط لا يصل شيء من هذا. */
  var x3 = { rev: "", gen: -1, stale: false, edits: 0, busy: false };

  function x3Seen(r) {
    var rev = r.headers.get("X-X3-Rev"), gen = r.headers.get("X-X3-Gen"), p = r.headers.get("X-X3-Patch");
    if (rev) x3.rev = rev;
    if (gen !== null && gen !== "") x3.gen = +gen;
    x3p.on = !!rev && (p === "1" || p === "2");
    x3p.verify = p === "2";
  }

  function x3Saved(res) {
    if (!res) return;
    if (res.rev) x3.rev = res.rev;
    if (typeof res.gen === "number") x3.gen = res.gen;
    if (res.reload) { x3.stale = true; setTimeout(x3Idle, 50); }
  }

  function saveHeaders() {
    var h = { "Content-Type": "application/json" };
    if (x3.rev) h["X-X3-Rev"] = x3.rev;
    /* الشاشة عندها نص ما رآه البرنامج: إن نسي نسختها يطلبه (forgot) بدل أن يقارن بما في القاعدة */
    if (canTeach()) h["X-X3-Base"] = "1";
    return h;
  }

  /* البرنامج نسي ما رأته هذه النافذة (أُعيد تشغيله وهي مفتوحة، أو حُمّل الملف مرات كثيرة من غيرها).
     كان الحفظ بعدها يُقارن بما في القاعدة كله: ما غيّره جهاز آخر في الأثناء يُحسب «تراجعاً» من هذه
     النافذة فيُمسح، وفواتيره تُحذف. الآن تذكّره الشاشة بما رأته (نصه عندها في x3p.snap)، فيبقى
     حفظها فرقاً عنه. true: صار يعرفها (برقم جديد) */
  function canTeach() { return !!(x3p.on && x3p.snap && x3.rev && x3p.rev === x3.rev && x3p.teach < 2); }
  function teachBase() {
    if (!canTeach()) return Promise.resolve(false);
    x3p.teach++;
    return api("/api/x3/base", { method: "POST", headers: { "Content-Type": "application/json" }, body: snapText(x3p.snap) })
      .then(function (r) { return r.json(); })
      .then(function (b) {
        if (!b || !b.ok || !b.rev) return false;
        x3.rev = b.rev; x3p.rev = b.rev;
        return true;
      }).catch(function () { return false; });
  }

  /* ---------- الحفظ بالفرق (X4) ----------
     مع 61 ألف كتاب وسنة فواتير الملف 47 ميغا، وكل حفظ كان يرسله كله: ثانيتان ونصف حتى
     «محفوظ». الآن تُرسل الأقسام والسجلات التي تغيّرت منذ آخر ما رآه البرنامج (snap)، وترتيب
     السجلات إن تغيّر، والبرنامج يبني منها النسخة الجديدة (ShopDb.X3Patch) ويكمل كما كان. النواة
     تعلن أنها تفهمه (X-X3-Patch)، وأي رفض منها ({full:true}) يرجع للحفظ الكامل. السجلات: مصفوفة
     غير فارغة، كل عنصرها كائن بمعرّف (نص أو عدد صحيح) لا يتكرر — كما يعرّفها البرنامج (X3ScanRecords).

     snap كان نص كل سجل كما يكتبه JSON.stringify، وكل حفظ يكتب نصوص السجلات كلها من جديد ليقارنها:
     مع مئة ألف كتاب وخمس سنين فواتير ثانية كاملة مع كل بيعة، و160 ميغا نصوصاً في الذاكرة. الآن لكل
     سجل «ظل»: قيمه كما كانت (shOf)، والحفظ يقارن السجل بظله بلا كتابة نص (shSame)، ولا يُكتب إلا نص
     ما تغيّر. والنص كله حين يُحتاج (تذكير البرنامج، الاختبار) يُكتب من الظل */
  var x3p = { on: false, verify: false, snap: null, rev: "", teach: 0 };

  /* <snap> من هنا إلى </snap>: دوال بلا اعتماد على الشاشة، يختبرها tools/test-snap.js وحدها */
  function snapId(r) {
    if (!r || typeof r !== "object" || Array.isArray(r)) return null;
    var id = r.id;
    if (typeof id === "string") return id.length ? id : null;
    if (typeof id === "number" && Number.isSafeInteger(id)) return String(id);
    return null;
  }

  /* الظل: القيمة البسيطة هي نفسها (والنص هو نفسه في الذاكرة، لا نسخة)، والمصفوفة [SH_ARR، عناصرها]،
     والكائن [SH_OBJ، مفتاح، قيمة، …] بترتيب مفاتيحه. ما لا يكتبه JSON.stringify هكذا بالضبط (دالة،
     عنصر undefined، كائن ليس عادياً كالتاريخ) لا ظل له (SH_BAD): يُحفظ نص السجل نفسه ويُقارن به */
  var SH_OBJ = { o: 1 }, SH_ARR = { a: 1 }, SH_BAD = { bad: 1 };

  function shOf(v) {
    if (v === null) return null;
    var t = typeof v, out, i, x, k;
    if (t === "string" || t === "boolean") return v;
    if (t === "number") return isFinite(v) ? v : null;          // JSON يكتب NaN وما لا نهاية له null
    if (t !== "object") return SH_BAD;
    if (Array.isArray(v)) {
      out = new Array(v.length + 1); out[0] = SH_ARR;
      for (i = 0; i < v.length; i++) { x = shOf(v[i]); if (x === SH_BAD) return SH_BAD; out[i + 1] = x; }
      return out;
    }
    if (v.constructor !== Object) return SH_BAD;
    out = [SH_OBJ];
    for (k in v) {
      x = v[k];
      if (x === undefined) continue;                            // JSON لا يكتبه
      if (k === "__proto__") return SH_BAD;
      x = shOf(x);
      if (x === SH_BAD) return SH_BAD;
      out.push(k, x);
    }
    return out;
  }

  /* هل القيمة الآن كظلها؟ (أي: هل يكتبها JSON.stringify بالنص نفسه) — بلا كتابة نص ولا ذاكرة جديدة */
  function shSame(v, sh) {
    if (v === sh) return true;
    if (v === null || typeof v !== "object") return typeof v === "number" && sh === null && !isFinite(v);
    if (sh === null || typeof sh !== "object") return false;
    var i, n, k, x, s;
    if (Array.isArray(v)) {
      n = v.length;
      if (sh[0] !== SH_ARR || sh.length !== n + 1) return false;
      for (i = 0; i < n; i++) { x = v[i]; s = sh[i + 1]; if (x !== s && !shSame(x, s)) return false; }
      return true;
    }
    if (sh[0] !== SH_OBJ || v.constructor !== Object) return false;
    i = 1; n = sh.length;
    for (k in v) {
      x = v[k];
      if (x === undefined) continue;
      if (i >= n || sh[i] !== k) return false;
      s = sh[i + 1];
      if (x !== s && !shSame(x, s)) return false;      // القيمة البسيطة التي لم تتغيّر: بلا نداء
      i += 2;
    }
    return i === n;
  }

  /* القيمة من ظلها (لكتابة نصها) */
  function unsh(sh) {
    if (sh === null || typeof sh !== "object") return sh;
    var i, out;
    if (sh[0] === SH_ARR) {
      out = new Array(sh.length - 1);
      for (i = 1; i < sh.length; i++) out[i - 1] = unsh(sh[i]);
      return out;
    }
    out = {};
    for (i = 1; i < sh.length; i += 2) out[sh[i]] = unsh(sh[i + 1]);
    return out;
  }

  /* ما يُحفظ عن السجل: ظله، أو نصه إن لم يكن له ظل */
  function shEntry(r) { var s = shOf(r); return s === SH_BAD ? JSON.stringify(r) : s; }
  function shText(e) { return typeof e === "string" ? e : JSON.stringify(unsh(e)); }
  function recSame(r, e) { return typeof e === "string" ? JSON.stringify(r) === e : shSame(r, e); }
  function secTexts(s) {
    var out = new Array(s.sh.length), i;
    for (i = 0; i < out.length; i++) out[i] = shText(s.sh[i]);
    return out;
  }

  /* فهرس قسم السجلات: المعرّف ← موضعه. النسخ المتتالية من القسم تتشاركه (بيعة تضيف فاتورة أول القائمة:
     الفهرس نفسه ومعه المعرّف الجديد) بدل بنائه من مئة ألف سجل مع كل حفظ: موضع المعرّف في نسخة =
     map.m.get(id) + off، ويُتحقق منه من معرّفاتها هي؛ ما حُذف منها أو لم يدخلها بعد ‎-1. tip: آخر
     قائمة معرّفات مُدّ لها، وغيرها تبني فهرسها هي (كما في البرنامج: ShopDb.X3Index) */
  function secIndex(s, id) {
    var mp = s.map, x;
    if (!mp) {
      var m = new Map(), ids = s.ids, i;
      for (i = 0; i < ids.length; i++) m.set(ids[i], i);
      mp = s.map = { m: m, tip: ids };
      s.off = 0;
    }
    x = mp.m.get(id);
    if (x === undefined) return -1;
    x += s.off;
    return x >= 0 && x < s.ids.length && s.ids[x] === id ? x : -1;
  }

  function secOwn(secs, k) { return Object.prototype.hasOwnProperty.call(secs, k) ? secs[k] : undefined; }

  function secT(v, ps) {
    var t = JSON.stringify(v);
    return ps && ps.t === t ? ps : { t: t };
  }

  /* قسم واحد: نصه كله (t)، أو سجلاته: معرّفاتها (ids) وظل كل سجل (sh). ps: القسم نفسه في آخر ما رآه
     البرنامج — ما لم يتغيّر منه يبقى هو نفسه (القسم كله، أو ظل السجل)، وما تغيّر يُذكر في d ليُكتب
     الفرق منه مباشرة (snapPatch) */
  function snapSec(v, ps) {
    if (!Array.isArray(v) || !v.length) return secT(v, ps);
    if (ps && ps.ids) return snapOver(v, ps) || secT(v, ps);
    var n = v.length, ids = new Array(n), sh = new Array(n), m = new Map(), i, id;
    for (i = 0; i < n; i++) {
      id = snapId(v[i]);
      if (id === null || m.has(id)) return secT(v, ps);
      m.set(id, i); ids[i] = id; sh[i] = shEntry(v[i]);
    }
    return { ids: ids, sh: sh, map: { m: m, tip: ids }, off: 0, d: null };
  }

  function snapOver(v, ps) {
    var n = v.length, pids = ps.ids, psh = ps.sh, sh = psh, put = null, i = 0, r;
    /* الشائع: المعرّفات نفسها بترتيبها — موضعاً بموضع */
    if (n === pids.length) {
      for (; i < n; i++) {
        r = v[i];
        if (snapId(r) !== pids[i]) break;
        if (recSame(r, psh[i])) continue;
        if (sh === psh) { sh = psh.slice(); put = []; }
        sh[i] = shEntry(r);
        put.push(i);
      }
      if (i === n) return sh === psh ? ps : { ids: pids, sh: sh, map: ps.map, off: ps.off, d: { base: ps, put: put, runs: null } };
    }
    return snapMoved(v, ps);
  }

  /* تغيّر الترتيب: سجل جديد، أو محذوف، أو منقول. null: لم تعد مصفوفة سجلات */
  function snapMoved(v, ps) {
    var n = v.length, pids = ps.ids, psh = ps.sh, pn = pids.length;
    var ids = new Array(n), sh = new Array(n), put = [], runs = [], used = new Uint8Array(pn);
    var fresh = null, freshAt = [], e = 0, rs = -1, rl = 0, nruns = 0, before = 0, i, r, id, bi, x;
    for (i = 0; i < n; i++) {
      r = v[i];
      id = snapId(r);
      if (id === null) return null;
      bi = e < pn && pids[e] === id ? e : secIndex(ps, id);
      if (bi >= 0) {
        if (used[bi]) return null;                 // معرّف مكرر
        used[bi] = 1;
        e = bi + 1;
        id = pids[bi];
        x = psh[bi];
        if (!recSame(r, x)) { x = shEntry(r); put.push(i); }
        if (rl && bi === rs + rl) rl++;
        else { if (rl) { runs.push([rs, rl]); nruns++; } rs = bi; rl = 1; }
      } else {
        if (!fresh) fresh = new Set();
        if (fresh.has(id)) return null;            // معرّف مكرر
        fresh.add(id);
        freshAt.push(i);
        x = shEntry(r);
        put.push(i);
        if (rl) { runs.push([rs, rl]); nruns++; rl = 0; }
        else if (!nruns) before++;
        runs.push(id);
      }
      ids[i] = id; sh[i] = x;
    }
    if (rl) { runs.push([rs, rl]); nruns++; }
    var s = { ids: ids, sh: sh, map: null, off: 0, d: { base: ps, put: put, runs: runs } };
    /* الباقي من الأصل قطعة واحدة متصلة بترتيبها وحولها الجديد (بيعة: فاتورة جديدة أولاً): الفهرس نفسه
       بإزاحة، ومعه الجديد — إن كان الأصل آخر ما مُدّ له، ولا معرّف جديد فيه من قبل (سجل حُذف ثم عاد) */
    if (nruns === 1 && secIndex(ps, pids[rs]) === rs && ps.map.tip === pids) {
      var m = ps.map.m, off = ps.off + before - rs, free = true;
      for (i = 0; i < freshAt.length && free; i++) free = !m.has(ids[freshAt[i]]);
      if (free) {
        for (i = 0; i < freshAt.length; i++) m.set(ids[freshAt[i]], freshAt[i] - off);
        ps.map.tip = ids;
        s.map = ps.map; s.off = off;
      }
    }
    return s;
  }

  /* الملف مقطّعاً: المفاتيح بترتيب JSON.stringify، ولكل قسم نصه أو سجلاته. prev: آخر ما رآه البرنامج */
  function snapOf(o, prev) {
    var keys = [], secs = {}, ks = Object.keys(o), i, k, v;
    for (i = 0; i < ks.length; i++) {
      k = ks[i]; v = o[k];
      if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
      keys.push(k);
      secs[k] = snapSec(v, prev ? secOwn(prev.secs, k) : undefined);
    }
    return { keys: keys, secs: secs };
  }

  /* ما عُرف من المقارنة يُستعمل مرة (snapPatch) ثم يُنسى: وإلا بقيت كل نسخة سابقة معلّقة بالتي بعدها */
  function snapDone(n) {
    for (var i = 0; i < n.keys.length; i++) { var s = n.secs[n.keys[i]]; if (s.d) s.d = null; }
    return n;
  }

  /* = JSON.stringify(الملف) حرفياً، من قطعه */
  function snapText(n) {
    var out = new Array(n.keys.length), i, k, s;
    for (i = 0; i < n.keys.length; i++) {
      k = n.keys[i]; s = n.secs[k];
      out[i] = JSON.stringify(k) + ":" + (s.t !== undefined ? s.t : "[" + secTexts(s).join(",") + "]");
    }
    return "{" + out.join(",") + "}";
  }

  /* الترتيب الجديد: [من، كم] من ترتيب النسخة السابقة، أو معرّف سجل جديد */
  function snapRuns(bs, ids) {
    var out = [], rs = -1, rl = 0, i, bi;
    for (i = 0; i < ids.length; i++) {
      bi = secIndex(bs, ids[i]);
      if (bi >= 0 && rl && bi === rs + rl) { rl++; continue; }
      if (rl) { out.push([rs, rl]); rl = 0; }
      if (bi < 0) out.push(ids[i]);
      else { rs = bi; rl = 1; }
    }
    if (rl) out.push([rs, rl]);
    return out;
  }

  /* قسم سجلات لم يُبنَ على bs (نسختان مستقلتان): بالمرور على السجلات كلها */
  function snapRecs(bs, ns) {
    var put = [], same = ns.ids.length === bs.ids.length, i, bi, t;
    for (i = 0; i < ns.ids.length; i++) {
      bi = ns.ids === bs.ids ? i : secIndex(bs, ns.ids[i]);
      if (bi < 0) { put.push(shText(ns.sh[i])); same = false; continue; }
      if (bi !== i) same = false;
      if (bs.sh[bi] === ns.sh[i]) continue;
      t = shText(ns.sh[i]);
      if (shText(bs.sh[bi]) !== t) put.push(t);
    }
    if (same && !put.length) return null;
    var p = [];
    if (put.length) p.push('"put":[' + put.join(",") + "]");
    if (!same) p.push('"order":' + JSON.stringify(snapRuns(bs, ns.ids)));
    return "{" + p.join(",") + "}";
  }

  /* قسم سجلات بُني على bs (snapOver): ما تغيّر معروف، يُكتب نصه وحده */
  function snapDiffed(ns, d) {
    var p = [], put = d.put, t, i;
    if (put.length) {
      t = new Array(put.length);
      for (i = 0; i < put.length; i++) t[i] = shText(ns.sh[put[i]]);
      p.push('"put":[' + t.join(",") + "]");
    }
    if (d.runs) p.push('"order":' + JSON.stringify(d.runs));
    return p.length ? "{" + p.join(",") + "}" : null;
  }

  /* ما تغيّر من b إلى n (ShopDb.X3Patch يقرؤه). full: نص الملف كله للمقارنة (في الاختبار) */
  function snapPatch(b, n, full) {
    var out = [], i, k, ns, bs, part;
    for (i = 0; i < n.keys.length; i++) {
      k = n.keys[i]; ns = n.secs[k]; bs = secOwn(b.secs, k); part = null;
      if (ns === bs) continue;
      if (ns.t !== undefined) { if (!bs || bs.t !== ns.t) part = '{"t":' + ns.t + "}"; }
      else if (!bs || !bs.ids) part = '{"t":[' + secTexts(ns).join(",") + "]}";
      else part = ns.d && ns.d.base === bs ? snapDiffed(ns, ns.d) : snapRecs(bs, ns);
      if (part) out.push(JSON.stringify(k) + ":" + part);
    }
    snapDone(n);
    return '{"x3patch":1,"keys":' + JSON.stringify(n.keys) + ',"secs":{' + out.join(",") + "}" +
      (full ? ',"full":' + (full === true ? snapText(n) : full) : "") + "}";
  }
  /* </snap> */

  /* ما رآه البرنامج للتو (التحميل): قبل heal، فما يصلحه heal يُرسل مع أول حفظ */
  function x3Snap(o) {
    x3p.snap = null; x3p.rev = "";
    if (!x3p.on || !x3.rev || !o || typeof o !== "object" || Array.isArray(o)) return;
    x3p.snap = snapOf(o); x3p.rev = x3.rev;
  }

  /* نص الحفظ: فرقٌ إن عرفنا ما رآه البرنامج، وإلا الملف كله. snap: ما يصير معروفاً إن نجح. في
     الاختبار (verify) يُرسل مع الفرق نص ما في الشاشة فعلاً، فيقارن به البرنامج ما بناه (X3CHECK) */
  function saveBody(full) {
    if (!x3p.on || !x3.rev) return { path: "/api/save", body: JSON.stringify(S), snap: null };
    var base = x3p.snap && x3p.rev === x3.rev ? x3p.snap : null;
    var n = snapOf(S, base);
    if (!full && base)
      return { path: "/api/x3/patch", body: snapPatch(base, n, x3p.verify ? JSON.stringify(S) : ""), snap: n };
    return { path: "/api/save", body: JSON.stringify(S), snap: snapDone(n) };
  }

  /* ---------- جهاز آخر غيّر شيئاً: ما تغيّر وحده (X4) ----------
     كان كل تغيير من جهاز آخر يعيد تحميل الملف كله (ثانية ونصف مع سنة فواتير، والشاشة متوقفة).
     الآن تطلب الشاشة ما تغيّر منذ ما رأته (/api/x3/since، بشكل الحفظ بالفرق نفسه) وتطبّقه على
     ما في الذاكرة: السجل الذي لم يتغيّر يبقى هو نفسه. أي شك (null): التحميل كله كما كان */
  function x3Apply(p) {
    var snap = x3p.snap;
    if (!snap || !p || p.x3patch !== 1 || !Array.isArray(p.keys) || !p.secs || typeof p.secs !== "object") return null;
    var next = {}, secs = {}, i, j, q, k, ps, bs, cur, put, ids, sh, arr, map, list, e, o, bad;
    function take(bi) {
      var id = bs.ids[bi];
      if (snapId(cur[bi]) !== id) return false;
      var x = put.get(id);
      if (x) { arr.push(x); sh.push(shEntry(x)); put.delete(id); }
      else { arr.push(cur[bi]); sh.push(bs.sh[bi]); }
      ids.push(id);
      return true;
    }
    for (i = 0; i < p.keys.length; i++) {
      k = p.keys[i]; ps = secOwn(p.secs, k); bs = secOwn(snap.secs, k);
      if (!ps) {
        if (!bs || !(k in S)) return null;
        /* لم يتغيّر عند البرنامج: ما في الذاكرة هو نفسه (السجلات بمعرّفاتها وترتيبها) */
        if (bs.ids) {
          cur = S[k];
          if (!Array.isArray(cur) || cur.length !== bs.ids.length) return null;
          for (j = 0; j < cur.length; j++) if (snapId(cur[j]) !== bs.ids[j]) return null;
        }
        next[k] = S[k]; secs[k] = bs;
        continue;
      }
      if ("t" in ps) { next[k] = ps.t; secs[k] = snapSec(ps.t); continue; }
      cur = S[k];
      if (!bs || !bs.ids || !Array.isArray(cur) || cur.length !== bs.ids.length) return null;
      put = new Map(); list = Array.isArray(ps.put) ? ps.put : [];
      for (j = 0; j < list.length; j++) { e = snapId(list[j]); if (e === null) return null; put.set(e, list[j]); }
      ids = []; sh = []; arr = []; bad = false;
      if (!ps.order) { for (j = 0; j < bs.ids.length && !bad; j++) bad = !take(j); }
      else for (j = 0; j < ps.order.length && !bad; j++) {
        e = ps.order[j];
        if (Array.isArray(e)) { for (q = e[0]; q < e[0] + e[1] && !bad; q++) bad = q < 0 || q >= bs.ids.length || !take(q); }
        else { o = put.get(e); if (!o) bad = true; else { arr.push(o); sh.push(shEntry(o)); ids.push(e); put.delete(e); } }
      }
      if (bad || put.size || !arr.length) return null;
      if (!ps.order) secs[k] = { ids: bs.ids, sh: sh, map: bs.map, off: bs.off, d: null };
      else {
        map = new Map();
        for (j = 0; j < ids.length; j++) { if (map.has(ids[j])) return null; map.set(ids[j], j); }
        secs[k] = { ids: ids, sh: sh, map: { m: map, tip: ids }, off: 0, d: null };
      }
      next[k] = arr;
    }
    return { s: next, snap: { keys: p.keys.slice(), secs: secs } };
  }

  function x3Took(req, res) {
    if (res && res.ok) x3p.teach = 0;
    if (!req.snap) return;
    if (res && res.ok && res.rev) { x3p.snap = req.snap; x3p.rev = res.rev; }
  }

  function x3Idle() {
    if (!x3.stale || x3.busy || readOnly || saving || dirty || modalStack.length) return;
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && String(a.value || "").length) return;
    x3.busy = true;
    var edits = x3.edits;
    bar("run", 0, "يحدّث البيانات…");
    if (x3p.on && x3p.snap && x3p.rev === x3.rev) {
      return api("/api/x3/since", { headers: { "X-X3-Rev": x3.rev } }).then(function (r) {
        var rev = r.headers.get("X-X3-Rev"), gen = r.headers.get("X-X3-Gen");
        return r.text().then(function (t) {
          x3.busy = false; bar(null);
          if (edits !== x3.edits || saving || dirty) return;
          var p = null;
          try { p = JSON.parse(t); } catch (e) { }
          var res = p && !p.full && rev ? x3Apply(p) : null;
          if (!res) { x3p.snap = null; x3p.rev = ""; return x3Idle(); }    // التحميل كله
          x3.rev = rev;
          if (gen !== null && gen !== "") x3.gen = +gen;
          x3p.snap = res.snap; x3p.rev = rev;
          S = heal(res.s);
          x3.stale = false;
          rerender();
        });
      }).catch(function () { x3.busy = false; bar(null); });
    }
    return api("/api/load").then(function (r) {
      var rev = r.headers.get("X-X3-Rev"), gen = r.headers.get("X-X3-Gen");
      return r.text().then(function (t) {
        x3.busy = false; bar(null);
        if (edits !== x3.edits || saving || dirty) return;      // عُدّل شيء أثناء التحميل: المرة القادمة
        var parsed = null;
        try { parsed = JSON.parse(t); } catch (e) { }
        if (!parsed || typeof parsed !== "object") return;
        if (rev) x3.rev = rev;
        if (gen !== null && gen !== "") x3.gen = +gen;
        x3Snap(parsed);
        S = heal(parsed);
        x3.stale = false;
        rerender();
        setTimeout(warmSearch, 400);
      });
    }).catch(function () { x3.busy = false; bar(null); });
  }

  function block(reason) {
    readOnly = true;
    blockReason = reason;
    setState("blocked");
  }
  function isReadOnly() { return readOnly; }
  function readOnlyReason() { return blockReason; }

  function setState(txt) {
    var el = document.getElementById("saveState");
    if (!el) return;
    if (txt === "saving") el.innerHTML = '<span class="dot-live saving"></span> جارٍ الحفظ…';
    else if (txt === "error") el.innerHTML = '<span class="dot-live bad"></span> لم يُحفظ!';
    else if (txt === "blocked") el.innerHTML = '<span class="dot-live bad"></span> للعرض فقط';
    else el.innerHTML = '<span class="dot-live"></span> محفوظ';
  }

  var firstDirtyAt = 0;

  function save() {
    if (readOnly) return;
    fixStores();
    dirty = true;
    x3.edits++;
    if (!firstDirtyAt) firstDirtyAt = Date.now();
    badgesSoon();
    if (saveTimer) clearTimeout(saveTimer);
    // لا يتأخر الحفظ أكثر من ثانيتين مهما تتابعت التعديلات
    if (!saving && Date.now() - firstDirtyAt > 2000) { saveNow(); return; }
    /* كان الانتظار نصف ثانية: تعديل ثم إغلاق النافذة فوراً كان يضيّع التعديل،
       لأن الحفظ عند الإغلاق لا يحمل أكثر من 64 كيلوبايت. الحفظ المتتابع
       يتجمّع على أي حال (saving)، فالانتظار القصير يكفي لتجميع الكتابة. */
    saveTimer = setTimeout(saveNow, 80);
  }

  function saveNow() {
    if (readOnly) return Promise.resolve();
    fixStores();
    /* البيع يحفظ بـsaveNow مباشرة دون المرور بـsave()، فكانت «dirty» تبقى
       false: إن فشل الحفظ (المحرك متوقف) ظنّ «أعد المحاولة» أن لا شيء
       معلّقاً وأعاد التحميل فضاعت الفاتورة. أي طلب حفظ = تغيير لم يُكتب بعد. */
    dirty = true;
    x3.edits++;
    if (saving) {
      dirty = true;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, 300);
      return Promise.resolve();
    }
    saving = true;
    setState("saving");
    badgesSoon();
    /* مكتبة كبيرة (مئة ألف كتاب وسنين فواتير): معرفة ما تغيّر تمرّ على السجلات كلها، عشرات الملي ثانية.
       تُؤجَّل هي والإرسال إلى ما بعد رسم الشاشة، فتظهر الفاتورة أولاً. «غير محفوظ» معلَّم من الآن (dirty):
       إغلاق النافذة في تلك اللحظة يحفظ (beforeunload)، وإن وصل الحفظ مرتين فالبرنامج لا يطبّقه ثانيةً.
       المكتبة الصغيرة كما كانت: الإرسال في لحظته */
    if (snapMs > 20) {
      return new Promise(function (done) {
        afterPaint(function () {
          var p;
          try { p = sendSave(); }
          catch (e) { saving = false; setState("error"); p = undefined; }
          done(p);
        });
      });
    }
    return sendSave();
  }

  /* مدة آخر تقطيع للبيانات قبل الحفظ (saveBody) */
  var snapMs = 0;

  /* بعد أن تُرسم الشاشة. نافذة مخفية لا تُرسم: بعد 80 ms على كل حال */
  function afterPaint(fn) {
    var ran = false;
    function run() { if (!ran) { ran = true; fn(); } }
    try { requestAnimationFrame(function () { setTimeout(run, 0); }); } catch (e) { }
    setTimeout(run, 80);
  }

  function sendSave() {
    if (readOnly) { saving = false; return Promise.resolve(); }
    var t0 = Date.now();
    var req = saveBody(false);
    snapMs = Date.now() - t0;
    var mark = x3.edits;                  // ما عُدّل حتى هذا الحفظ
    return api(req.path, {
      method: "POST",
      headers: saveHeaders(),
      body: req.body
    }).then(function (r) { return r.json(); })
      .then(function (res) {
        saving = false;
        if (res && res.ok) {
          x3Took(req, res);
          if (savedMore(res, mark)) return saveNow();
          dirty = false; firstDirtyAt = 0; setState("ok"); x3Saved(res); return;
        }
        /* البرنامج نسي ما رأته هذه النافذة: تذكّره به ثم تحفظ فرقاً عنه (لا مقارنةً بالقاعدة كلها) */
        if (res && res.forgot) {
          saving = true;
          return teachBase().then(function (ok) {
            saving = false;
            if (!ok) { x3p.snap = null; x3p.rev = ""; }
            return saveNow();
          });
        }
        /* البرنامج لم يقبل الفرق (لم يفهمه): الملف كله الآن */
        if (res && res.full) { x3p.snap = null; x3p.rev = ""; return saveNow(); }
        /* الجهاز الثاني رفض حفظاً (مسح البيانات كلها مثلاً): ما في الشاشة يرجع لما في القاعدة */
        if (res && res.reload) {
          /* ما في الشاشة لم يعد ما رآه البرنامج: يُحمَّل كله لا ما تغيّر وحده */
          x3p.snap = null; x3p.rev = "";
          dirty = false; firstDirtyAt = 0; setState("ok");
          toast(res.error || "تعذّر الحفظ.", "bad");
          x3.stale = true; x3Idle();
          return;
        }
        /* المحرك أُعيد تشغيله فلا مالك له (free): هذه النافذة هي الوحيدة —
           نأخذ الملكية ونعيد الحفظ بدل التحوّل إلى «للعرض فقط» وضياع ما بيع. */
        if (res && res.notOwner && res.free) { dirty = true; reclaimAndSave(); return; }
        // نافذة أخرى أخذت الملكية — نتوقف فوراً بدل الكتابة فوق عملها
        if (res && res.notOwner) { lostOwnership(); return; }
        setState("error");
        toast("تعذّر حفظ البيانات على القرص.", "bad");
      })
      .catch(function () {
        saving = false; setState("error");
        /* الانقطاع حالة مستمرة لا حدث يتكرّر: شريط ثابت مرة واحدة. */
        showDisconnected();
      });
  }

  /* عُدّل شيء والحفظ في الطريق (بيعة ثانية، «تأكيد استلام» تحويل، تسديد...): ما حُفظ ليس كل ما في
     الشاشة. كانت «dirty» تُمسح مع ردّ الحفظ الأول، فإن قال الردّ «جهاز آخر غيّر شيئاً» أُعيد تحميل
     ما في القاعدة فوق التعديل الذي لم يُكتب بعد وضاع (المحاكاة الكاملة: كمية تحويل مستلَم اختفت،
     وبيعة سُجّلت والحفظ في الطريق لم تصل القاعدة). الآن يبقى «غير محفوظ» حتى يُكتب آخر تعديل،
     ولا تحديث من القاعدة قبله. true: بقي ما يُحفظ (والمنادي يحفظه فوراً) */
  function savedMore(res, mark) {
    if (x3.edits === mark) return false;
    if (res && res.rev) x3.rev = res.rev;
    if (res && typeof res.gen === "number") x3.gen = res.gen;
    if (res && res.reload) x3.stale = true;       // يُحدَّث بعد أن يُكتب الباقي
    dirty = true;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    return true;
  }

  /* حفظ مؤكَّد قبل عملية تقرأ الملف من القرص (النقل لـ 4.0): ينتظر الحفظ الجاري،
     ثم يكتب الحالة كما هي الآن، ويرفض الوعد إن لم تُكتب. saveNow لا يكفي هنا:
     إن وجد حفظاً جارياً أجّل نفسه ورجع فوراً، ولا يرفض عند الفشل. */
  function flushSave() {
    if (readOnly) return Promise.reject(new Error(blockReason || "هذه النافذة للعرض فقط."));
    return new Promise(function (done) {
      (function wait() { if (!saving) done(); else setTimeout(wait, 100); })();
    }).then(function () {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      fixStores();
      saving = true;
      setState("saving");
      return flushWrite();
    });
  }
  function flushWrite() {
    var req = saveBody(true);
    var mark = x3.edits;
    return apiWrite(req.path, { method: "POST", headers: saveHeaders(), body: req.body })
      .then(function (res) {
        /* البرنامج نسي ما رأته هذه النافذة: تذكّره به ثم تحفظ (saveNow: forgot) */
        if (res && res.forgot) {
          return teachBase().then(function (ok) {
            if (!ok) { x3p.snap = null; x3p.rev = ""; }
            return flushWrite();
          });
        }
        saving = false;
        x3Took(req, res);
        /* ما طُلب حفظه كُتب؛ وما عُدّل والحفظ في الطريق يُحفظ الآن، ولا يُمسح «غير محفوظ» قبله */
        if (savedMore(res, mark)) { saveNow(); return; }
        dirty = false; firstDirtyAt = 0; setState("ok"); x3Saved(res);
      }, function (e) { saving = false; setState("error"); throw e; });
  }

  var disconnectedShown = false;

  function showDisconnected() {
    if (disconnectedShown) return;
    disconnectedShown = true;
    toast("انقطع الاتصال بمحرك البرنامج.", "bad");

    var bar = document.getElementById("discBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "discBar";
      bar.className = "disc-bar";
      bar.innerHTML =
        "<b>انقطع الاتصال بمحرك البرنامج.</b> " +
        "<span>آخر تعديلاتك لم تُحفظ. أغلق النافذة وشغّل البرنامج من جديد — " +
        "ما حُفظ قبل الانقطاع سليم.</span>" +
        '<button class="btn sm" onclick="App.retryConnect()">أعد المحاولة</button>';
      document.body.appendChild(bar);
    }
    bar.hidden = false;
  }

  function clearDisconnected() {
    disconnectedShown = false;
    var bar = document.getElementById("discBar");
    if (bar) bar.hidden = true;
  }

  /* يتأكد أن النواة عادت قبل أن يزيل الشريط — لا يخفيه على أمل */
  /* المحرك عاد: كان «أعد المحاولة» يعيد التحميل مباشرة، فتضيع فاتورة بيعت
     أثناء التوقف (والإيصال طُبع). الآن تُؤخذ الملكية من المحرك الجديد
     ويُحفظ المعلّق أولاً، ثم يُعاد التحميل. */
  function retryConnect() {
    apiJson("/api/info").then(function (d) {
      if (d && d.ok) {
        clearDisconnected();
        ownerToken = "";
        claim(false).then(function (ok) {
          if (ok && dirty) return saveNow().then(function () { return !dirty; });
          return ok;
        }).then(function (ok) {
          if (!ok) { toast("عاد المحرك لكن نافذة أخرى تملك الحفظ — أغلقها ثم أعد المحاولة.", "bad"); return; }
          toast("عاد الاتصال وحُفظ كل شيء. يُعاد التحميل…", "ok");
          setTimeout(function () { location.reload(); }, 700);
        });
      } else showStillDown();
    }).catch(showStillDown);
  }

  function showStillDown() {
    toast("المحرك ما زال متوقفاً. أغلق النافذة وشغّل البرنامج من جديد.", "bad");
  }

  window.addEventListener("beforeunload", function (e) {
    if (readOnly) return;
    /* حفظ لم يكتمل: المتصفح يسأل قبل الإغلاق، فيكتمل الحفظ خلال ثوانٍ
       بدل أن يضيع آخر تعديل (الحفظ عند الإغلاق محدود بـ64 كيلوبايت). */
    if (dirty || saving) { e.preventDefault(); e.returnValue = "لم يكتمل حفظ آخر تعديل بعد."; }
    // fetch مع keepalive بدل sendBeacon — لأن sendBeacon لا يحمل ترويسات مخصّصة
    /* بالفرق يصل ولو كان الملف كبيراً: الفرق بيعة أو اثنتان، أقل بكثير من 64 كيلوبايت */
    if (dirty) {
      try {
        var req = saveBody(false);
        api(req.path, {
          method: "POST",
          headers: saveHeaders(),
          body: req.body,
          keepalive: true
        });
      } catch (e) { }
    }
    releaseOwnership();
  });
  window.addEventListener("pagehide", releaseOwnership);

  /* sendBeacon هو الوحيد الذي يصل دائماً أثناء الإغلاق، لكنه لا يحمل
     ترويسات مخصّصة — فنمرّر الرمز في العنوان. النواة تقبله لهذا المسار
     وحده، ولا يفعل شيئاً سوى تحرير القفل. */
  function releaseOwnership() {
    if (!ownerToken) return;
    var url = "/api/release?t=" + encodeURIComponent(ownerToken);
    var sent = false;
    try { sent = !!(navigator.sendBeacon && navigator.sendBeacon(url, "")); } catch (e) { }
    if (!sent) { try { api(url, { method: "POST", body: "{}", keepalive: true }); } catch (e) { } }
    ownerToken = "";
  }

  /* ---------- ملكية النافذة ----------
     نافذتان مفتوحتان كانتا تدهسان عمل بعضهما: كل واحدة تحمل نسخة كاملة
     في ذاكرتها، وآخر من يحفظ يمسح ما قبله. الآن نافذة واحدة فقط تملك
     حق الكتابة، والباقي للعرض. */

  function claim(force) {
    return apiJson("/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: !!force })
    }).then(function (res) {
      if (res && res.ok && res.token) {
        ownerToken = res.token;
        readOnly = false; blockReason = "";
        setState("ok");
        startHeartbeat();
        return true;
      }
      return false;
    }).catch(function () { return false; });
  }

  /* ملكية الكتابة لعملية واحدة (الاستعادة) دون الخروج من وضع «للعرض فقط»:
     الحفظ العادي يبقى موقوفاً، فلا تُكتب البيانات الفارغة فوق الملف التالف. */
  function ensureWriteToken() {
    if (ownerToken) return Promise.resolve(true);
    return apiJson("/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: false })
    }).then(function (res) {
      if (res && res.ok && res.token) { ownerToken = res.token; return true; }
      throw new Error("المنظومة مفتوحة في نافذة أخرى — أغلقها ثم أعد المحاولة.");
    });
  }

  var reclaiming = false;
  function reclaimAndSave() {
    if (reclaiming) return;
    reclaiming = true;
    ownerToken = "";
    claim(false).then(function (ok) {
      reclaiming = false;
      if (!ok) { lostOwnership(); return; }
      if (dirty) saveNow();
    });
  }

  var hbTimer = null;
  function beat() {
    if (readOnly || !ownerToken) return;
    /* ومعه النسخة التي عليها هذه النافذة (قرار 0025): البرنامج لا ينساها */
    apiJson("/api/heartbeat", { method: "POST", body: "{}", headers: x3.rev ? { "X-X3-Rev": x3.rev } : {} })
      .then(function (res) {
        if (res && res.notOwner && res.free) reclaimAndSave();      // المحرك أُعيد تشغيله
        else if (res && res.notOwner) lostOwnership();
        else if (res && typeof res.gen === "number" && !saving && res.gen !== x3.gen) x3.stale = true;
        if (res && catchUp(+res.behind || 0)) return;       // يلحق جهاز المحل: التحميل مرة واحدة بعد اكتماله
        x3Idle();
      })
      .catch(function () { });
  }
  function startHeartbeat() {
    if (hbTimer) clearInterval(hbTimer);
    /* طرابلس: تغيير جهاز آخر يظهر خلال ثوانٍ (البرنامج يتبادل كل 4 ثوانٍ) */
    hbTimer = setInterval(beat, feat("fastSync") ? 2000 : 5000);
  }

  /* ---------- شريط التحميل (طرابلس) ----------
     جهاز ثانٍ يلحق جهاز المحل بعد غياب: الشريط يمتلئ بما بقي، والشاشة تعيد التحميل مرة واحدة
     في آخره (كانت تعيده مع كل قطعة فيبدو الوقت يتقدّم قفزةً قفزة). وإعادة التحميل نفسها شريط متحرّك */
  var barEl = null, catchMax = 0;
  function bar(mode, pct, label) {
    if (!feat("fastSync")) return;
    if (!mode) { if (barEl) { barEl.remove(); barEl = null; } return; }
    if (!barEl) {
      barEl = document.createElement("div");
      barEl.id = "qiBar"; barEl.className = "qi-bar";
      barEl.innerHTML = "<i></i><span></span>";
      document.body.appendChild(barEl);
    }
    barEl.classList.toggle("run", mode === "run");
    barEl.querySelector("i").style.width = mode === "run" ? "" : Math.max(4, Math.min(100, pct)) + "%";
    var sp = barEl.querySelector("span");
    sp.textContent = label || "";
    sp.hidden = !label;
  }
  function catchUp(n) {
    if (n > 0) {
      catchMax = Math.max(catchMax, n);
      var pct = Math.round(100 * (1 - n / catchMax));
      bar("fill", pct, "يلحق جهاز المحل… " + pct + "%");
      return true;
    }
    if (catchMax) { catchMax = 0; bar(null); }
    return false;
  }
  /* ويندوز يبطّئ مؤقّتات النافذة المصغّرة إلى مرة كل دقيقة ويوقفها عند
     السكون. عند العودة إليها ننبض فوراً بدل انتظار الدورة القادمة. */
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") beat();
  });
  window.addEventListener("focus", beat);

  function lostOwnership() {
    saving = false;
    ownerToken = "";
    block("نافذة أخرى من المنظومة أخذت التحكّم. هذه النافذة للعرض فقط.");
    rerender();
  }

  function takeOver() {
    claim(true).then(function (ok) {
      if (ok) location.reload();
      else toast("تعذّر أخذ التحكّم.", "bad");
    });
  }

  /* ---------- أدوات عامة ---------- */

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* أيقونات SVG — أوضح من الرموز النصية وتتلوّن مع الثيم */
  var ICONS = {
    dash: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z",
    shield: "M12 2l8 3v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5l8-3zm-3 10l2 2 4-4",
    logs: "M5 3h14v18H5V3zm3 5h8M8 12h8M8 16h5",
    device: "M3 4h18v12H3V4zm5 17h8M12 16v5",
    pos: "M3 3h2l.4 2M7 13h10l3-8H5.4M7 13L5.4 5M7 13l-2 4h13M9 21a1 1 0 100-2 1 1 0 000 2zm8 0a1 1 0 100-2 1 1 0 000 2z",
    invoice: "M6 2h9l5 5v15H6V2zm9 0v5h5M9 12h8M9 16h8M9 8h3",
    stocktake: "M9 3h6v3H9V3zM7 5H5v16h14V5h-2M8.5 11.5l1.5 1.5 3-3M8.5 16.5l1.5 1.5 3-3",
    store: "M3 9l2-5h14l2 5M3 9v11h18V9M3 9h18M9 20v-6h6v6",
    goods: "M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3",
    bell: "M12 3a5 5 0 00-5 5v4l-2 3h14l-2-3V8a5 5 0 00-5-5zm-2 15a2 2 0 004 0",
    people: "M9 11a3 3 0 100-6 3 3 0 000 6zm7 8v-1a4 4 0 00-4-4H6a4 4 0 00-4 4v1m14-9a3 3 0 100-6m5 15v-1a4 4 0 00-3-3.8",
    consign: "M4 4h7v16H4V4zm9 0h7v16h-7V4zM7 8h1m8 0h1",
    truck: "M3 6h10v9H3V6zm10 3h4l3 3v3h-7V9zM7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm10 0a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
    chart: "M4 20V10m5 10V4m5 16v-7m5 7V8",
    send: "M4 4l16 8-16 8 3-8-3-8z",
    gear: "M12 15a3 3 0 100-6 3 3 0 000 6zm8-3l2-1-2-4-2 .6a8 8 0 00-2-1.2L15.5 4h-4L11 6.4a8 8 0 00-2 1.2L7 7l-2 4 2 1a8 8 0 000 2l-2 1 2 4 2-.6a8 8 0 002 1.2l.5 2.4h4l.5-2.4a8 8 0 002-1.2l2 .6 2-4-2-1a8 8 0 000-2z",
    cash: "M2 7h20v10H2V7zm10 5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM5 10v.01M19 14v.01",
    card: "M2 6h20v12H2V6zm0 4h20M6 15h4",
    clock: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-14v5l3 2",
    stale: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-14v5l3 2M3 3l18 18",
    tag: "M20 12l-8 8-9-9V3h8l9 9zM7.5 7.5h.01",
    /* المخزون: صناديق على رفّين — لا مربع زخرفي */
    boxes: "M3 4h7v7H3V4zm11 0h7v7h-7V4zM3 13h7v7H3v-7zm11 0h7v7h-7v-7z",
    /* الإشعارات: جرس بموجتَي إرسال */
    signal: "M12 4a4 4 0 00-4 4v3l-1.5 2.5h11L16 11V8a4 4 0 00-4-4zm-1.5 13a1.5 1.5 0 003 0M4.2 5.2a9 9 0 000 12.6M19.8 5.2a9 9 0 010 12.6",
    /* الجرد: لوح عدّ لا سلة مهملات */
    clipboard: "M9 3h6v3H9V3zM7 5H5v16h14V5h-2M9 11h6M9 15h6",
    check: "M4 12.5l5.5 5.5L20 7",
    search: "M11 4a7 7 0 100 14 7 7 0 000-14zm9 16l-4-4",
    inbox: "M3 13h5l1.5 3h5L16 13h5M3 13l3-8h12l3 8v6H3v-6z",
    box: "M3 7l9-4 9 4v10l-9 4-9-4V7zm0 0l9 4 9-4M12 11v10",
    books: "M4 5h4v15H4V5zm6 0h4v15h-4V5zm7.5.6l3.4 1-3.6 14.3-3.4-1L17.5 5.6z",
    home: "M4 11l8-7 8 7v9H4v-9zm6 9v-6h4v6",
    inward: "M12 4v10m0 0l-4-4m4 4l4-4M5 20h14",
    outward: "M12 20V10m0 0l-4 4m4-4l4 4M5 4h14",
    empty: "M5 5h14v14H5V5z"
  };

  function icon(name, size) {
    var d = ICONS[name];
    if (!d) return "";
    var sz = size || 18;
    return '<svg class="ic" width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  function esc(s) {
    if (s === null || s === undefined) return "";
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* تطبيع الأرقام قبل قراءتها.
     "١٥" كانت تصير 0 و "1,5" كانت تصير 15 — والاثنتان تصلان من استيراد
     ملفات Excel العربية ومن اللصق، حيث لا يفلتر المتصفح شيئاً. */
  function digits(s) {
    return String(s)
      .replace(/[٠-٩]/g, function (d) {              // ٠١٢٣٤٥٦٧٨٩
        return String.fromCharCode(d.charCodeAt(0) - 0x0630);
      })
      .replace(/[۰-۹]/g, function (d) {              // ۰۱۲۳۴۵۶۷۸۹
        return String.fromCharCode(d.charCodeAt(0) - 0x06C0);
      })
      .replace(/٫/g, ".")                                  // الفاصلة العشرية العربية ٫
      .replace(/،/g, ",")                                  // الفاصلة العربية ، تُعامل كالفاصلة
      .replace(/[٬  ]/g, "");                    // فاصل الآلاف العربي والمسافات غير المرئية
  }

  function num(v) {
    if (v === null || v === undefined) return 0;
    if (typeof v === "number") return isFinite(v) ? v : 0;
    var s = digits(v)
      .replace(/,(?=\d{1,2}(?:\D|$))/, ".")   // 1,5 → 1.5  (فاصلة عشرية)
      .replace(/,/g, "")                      // 1,500 → 1500 (فاصل آلاف)
      .replace(/[^\d.\-]/g, "");
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }

  /* هل النص يحمل رقماً فعلاً؟ نميّز بين خانة فارغة وخانة لم نفهمها،
     حتى ينبّه الاستيراد على الصفوف التي لم تُقرأ بدل ابتلاعها. */
  function hasNumber(v) {
    return /\d/.test(digits(v == null ? "" : v));
  }

  /* ---------- كل حقل رقمي يقبل الأرقام العربية ----------

     <input type="number"> يرفض «٣٠» بصمت: تبقى الخانة فارغة ويُقرأ صفراً،
     بلا أي تنبيه. كان هذا في 17 حقلاً: المدفوع عند البيع الآجل (فيُسجَّل
     المبلغ كله ديناً)، كمية الإرجاع، الكمية والخصم في نقطة البيع، العدّ
     في الجرد، الكمية والتكلفة عند استلام البضاعة، النقد عند إقفال
     الصندوق… وأُصلح سابقاً في نماذج الإضافة وحدها.

     الإصلاح من الجذر لا حقلاً حقلاً: كل حقل number يُحوَّل عند ظهوره إلى
     نص بلوحة أرقام، وما يُكتب فيه يُطبَّع إلى أرقام لاتينية قبل أن يقرأه
     أي معالج. فلا يفوت حقلٌ يُضاف لاحقاً. */
  function numericField(el) {
    el.type = "text";
    el.setAttribute("inputmode", "decimal");
    el.setAttribute("autocomplete", "off");
    el.setAttribute("data-num", "1");
    /* حقل number كان يُرسم من اليسار دائماً. نصٌّ في صفحة عربية يُرسم
       من اليمين، فينزل المؤشّر قبل «0» وتصير كتابة «5» ⇦ «50». */
    el.setAttribute("dir", "ltr");
  }
  function numericFields(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && root.matches('input[type="number"]')) { numericField(root); return; }
    var l = root.querySelectorAll('input[type="number"]');
    for (var i = 0; i < l.length; i++) numericField(l[i]);
  }
  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        for (var i = 0; i < m.addedNodes.length; i++) {
          if (m.addedNodes[i].nodeType === 1) { numericFields(m.addedNodes[i]); binButtons(m.addedNodes[i]); }
        }
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
    /* الضغط على حقل رقمي يحدّد محتواه، فالكتابة تستبدل «0» ولا تُلحق به */
    document.addEventListener("focusin", function (e) {
      var el = e.target;
      if (!el || !el.hasAttribute || !el.hasAttribute("data-num")) return;
      var was = el.value;
      setTimeout(function () {
        // إن بدأت الكتابة قبل التحديد فلا نحدّد — وإلا مُسح ما كُتب للتو
        if (document.activeElement === el && el.value === was) { try { el.select(); } catch (x) { } }
      }, 0);
    }, true);
    // مرحلة الالتقاط: يُطبَّع النص قبل oninput/onchange الخاصة بالحقل
    document.addEventListener("input", function (e) {
      var el = e.target;
      if (!el || !el.hasAttribute || !el.hasAttribute("data-num")) return;
      var norm = digits(el.value).replace(/[^\d.,\-]/g, "");
      if (norm !== el.value) {
        var at = el.selectionStart;
        el.value = norm;
        try { el.setSelectionRange(at, at); } catch (x) { }
      }
    }, true);
  }

  /* تقريب المال لثلاث خانات — الدينار ألف درهم.
     بلا هذا تُخزَّن 3 × 0.1 = 0.30000000000000004، وتتراكم الكسور في
     الأرصدة فيبقى زبون «عليه 0.00» في قائمة المدينين. */
  function r3(v) {
    var n = num(v);
    return Math.round((n + (n >= 0 ? 1e-9 : -1e-9)) * 1000) / 1000;
  }

  function money(v) {
    return num(v).toFixed(2) + " " + (S && S.meta ? S.meta.currency : "د.ل");
  }

  function money0(v) {
    return num(v).toFixed(2);
  }

  function norm(s) {
    return String(s || "").toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .replace(/ؤ/g, "و").replace(/ئ/g, "ي")
      .replace(/\s+/g, " ").trim();
  }

  /* ============================================================
     البحث المتسامح — يلقى الصنف ولو في الكتابة غلط
     ------------------------------------------------------------
     كل صنف يأخذ درجة:
       300  النص كما كُتب موجود فيه (البحث القديم نفسه)
       200  كل الكلمات موجودة فيه بأي ترتيب («هومز شيرلوك»)
       1-99 «قريب»: كل كلمة تشبه كلمة فيه بحرف غلط (حرفين في الكلمة
            الطويلة من 7 أحرف)، والحروف المتشابهة نطقاً حرف واحد
            (ظ=ض، ذ=ز=د، ث=ت، ص=س، ط=ت)، و«ال» لا تُحسب
     الأرقام والأكواد لا تُقرَّب أبداً: باركود بخانة غلط صنفٌ آخر.
     ============================================================ */

  function fold(s) {
    return norm(digits(s))
      .replace(/[ـء]/g, "")
      .replace(/ظ/g, "ض").replace(/[ذز]/g, "د").replace(/ث/g, "ت")
      .replace(/ص/g, "س").replace(/ط/g, "ت")
      .replace(/[^ء-يa-z0-9]+/g, " ")
      .replace(/\s+/g, " ").trim();
  }

  function fzStem(w) {
    if (w.length > 5 && w.indexOf("وال") === 0) return w.slice(3);
    if (w.length > 4 && w.indexOf("ال") === 0) return w.slice(2);
    return w;
  }

  /* كلمات النص بعد الطيّ — تُحفظ لأن نفس الأصناف تُفحص مع كل حرف */
  var FZC = {}, FZN = 0;
  function fzWords(s) {
    var k = String(s || "");
    var w = FZC[k];
    if (w) return w;
    if (++FZN > 20000) { FZC = {}; FZN = 1; }
    w = fold(k).split(" ").filter(Boolean).map(fzStem);
    FZC[k] = w;
    return w;
  }

  /* مسافة التحرير (مع تبديل حرفين متجاورين)، تتوقف حين تتجاوز الحدّ */
  function fzDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var pp = null, p = [], c, i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      c = [i];
      var low = i;
      for (j = 1; j <= b.length; j++) {
        var v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1);
        c[j] = v;
        if (v < low) low = v;
      }
      if (low > max) return max + 1;
      pp = p; p = c;
    }
    return p[b.length];
  }

  /* أقرب كلمة في الصنف لكلمة البحث: المسافة وموضعها، أو null */
  function fzWord(q, words) {
    var best = null;
    var exactOnly = q.length < 3 || /\d/.test(q);
    var max = q.length >= 7 ? 2 : 1;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], d;
      if (w.indexOf(q) >= 0) d = 0;
      else if (exactOnly || /\d/.test(w)) continue;
      else if (q.length === 3) {
        // الكلمة القصيرة تشبه كل شيء — نقارنها بكلمات بطولها فقط
        if (w.length > 4) continue;
        d = fzDist(q, w, 1);
      } else {
        d = fzDist(q, w, max);
        // ما زلت تكتب: «شرلو» تبدأ بها «شيرلوك»
        for (var L = q.length - 1; L <= q.length + 1 && d > 0; L++) {
          if (L < 3 || L >= w.length) continue;
          d = Math.min(d, fzDist(q, w.slice(0, L), max) + 0.25);
        }
      }
      // +0.25 للكلمة غير المكتملة يرتّبها بعد الكاملة، ولا يُخرجها من الحدّ
      if (Math.floor(d) <= max && (!best || d < best.d)) best = { d: d, at: i };
      if (best && best.d === 0) break;
    }
    return best;
  }

  /* المطابقة الحرفية وحدها: 300 أو 200 أو 0 — سريعة */
  function matchExact(q, hay) {
    var nq = norm(q);
    if (!nq) return 300;
    var nh = norm(hay);
    if (nh.indexOf(nq) >= 0) return 300;
    var qs = nq.split(" ");
    for (var i = 0; i < qs.length; i++) if (nh.indexOf(qs[i]) < 0) return 0;
    return 200;
  }

  /* درجة القرب لما لم يطابق حرفياً: 1..90 أو 0 */
  function matchNear(q, hay) { return matchNearW(fzWords(q), fzWords(hay)); }

  /* الكلمات نفسها مطويّة من قبل (rank يحفظها مع الصنف) */
  function fzWords0(s) { return fold(s).split(" ").filter(Boolean).map(fzStem); }

  function matchNearW(qw, hw) {
    if (!qw.length || !hw.length) return 0;
    var sum = 0, pos = 0;
    for (var k = 0; k < qw.length; k++) {
      var m = fzWord(qw[k], hw);
      if (!m) return 0;
      sum += m.d; pos += Math.min(m.at, 12);
    }
    return Math.max(1, Math.round(90 - sum * 15 - pos / qw.length));
  }

  function match(q, hay) { return matchExact(q, hay) || matchNear(q, hay); }

  /* ------------------------------------------------------------
     ترتيب المطابق: الاسم أهمّ من باقي الخانات
     ------------------------------------------------------------
     كان كل صنف فيه الكلمات «في أي مكان» (التصنيف، الوصف، المؤلف) يُعدّ
     مطابقاً، ويُعرض بترتيب الملف — فـ«الفيزياء الأساسية» نفسه يطلع
     الحادي عشر وراء كتب تصنيفها «العلوم الأساسية: الفيزياء…»، وفي البيع
     (8 نتائج) ما يطلعش أصلاً. الآن كل نتيجة تأخذ درجة:
       1000 الاسم هو نفس البحث حرفاً بحرف
        900 الاسم يبدأ به           850 في بداية كلمة من الاسم
        800 داخل الاسم              750 خانة أخرى هي نفس البحث (كود، باركود، مؤلف)
        700 كل الكلمات في الاسم بأي ترتيب
        500 كل الكلمات موجودة وبعضها في الاسم
        400 النص كما كُتب في خانة أخرى
        300 الكلمات متفرّقة في الخانات الأخرى فقط
     والمتساوي: الاسم الأقصر أولاً (الأقرب لما كتبت)، ثم الترتيب الأصلي.
     hayOf يُرجع [الاسم، ...باقي الخانات]، أو نصاً واحداً يُعامل كاسم. */
  var SEP = " ¦ ";
  function isWordStart(s, p) {
    if (p === 0) return true;
    var notL = function (c) { return !/[ء-يa-z0-9]/.test(c); };
    if (notL(s.charAt(p - 1))) return true;
    // «فيزياء» في «الفيزياء»، «حضارة» في «والحضارة»
    if (p >= 2 && s.substr(p - 2, 2) === "ال" && (p === 2 || notL(s.charAt(p - 3)))) return true;
    return p >= 3 && s.substr(p - 3, 3) === "وال" && (p === 3 || notL(s.charAt(p - 4)));
  }

  /* القوائم الكبيرة (كتب فرع آخر، 22 ألف صنف): تطبيع كل خانة مع كل حرف كان أكثر من عُشر
     ثانية. ما طُبِّع مرة يُحفظ بنصه نفسه، فما تغيّر نصه يُطبَّع من جديد وحده */
  var hayCache = new Map();
  /* وما له سجل (كتاب، فاتورة): التطبيع محفوظ مع السجل نفسه، ومع كل حرف تُقارن خاناته بما
     طُبِّع (11 مقارنة) بدل جمعها نصاً واحداً والبحث عنه في الذاكرة — 61 ألف كتاب مع كل حرف.
     حتى 3 أشكال للسجل الواحد (البيع، جدول الكتب، الاختيار السريع يبحث كلٌّ بخاناته) */
  var hayOwn = new WeakMap();
  function sameHay(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return a === b;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function hayParts(h, own) {
    if (own && typeof own === "object") {
      var list = hayOwn.get(own);
      if (list) for (var i = 0; i < list.length; i++) if (sameHay(list[i].h, h)) return list[i].p;
      var made = hayPartsOf(h);
      if (!list) { list = []; hayOwn.set(own, list); }
      if (list.length >= 3) list.shift();
      list.push({ h: Array.isArray(h) ? h.slice() : h, p: made });
      return made;
    }
    var key = Array.isArray(h) ? "\u0001" + h.join("\u0001") : "\u0002" + String(h == null ? "" : h);
    var hit = hayCache.get(key);
    if (hit) return hit;
    var p = hayPartsOf(h);
    if (hayCache.size > 150000) hayCache.clear();
    hayCache.set(key, p);
    return p;
  }

  function hayPartsOf(h) {
    if (!Array.isArray(h)) return { name: norm(h), other: "", raw: String(h || "") };
    var others = h.slice(1).map(function (x) { return x == null ? "" : String(x); });
    return {
      name: norm(h[0]),
      other: others.length ? norm(SEP + others.join(SEP) + SEP) : "",
      raw: String(h[0] || "") + " " + others.join(" ")
    };
  }

  /* أول حرف في البيع بعد الفتح كان يطبّع كل الأصناف مرة واحدة (63 ألفاً: 0.4 ث). تُطبَّع في الخلفية
     بعد الفتح وبعد كل تحميل كامل، 3000 صنف كل مرة، فلا تتوقف الشاشة */
  function warmSearch() {
    if (typeof Inv === "undefined" || !Inv.itemHay || !S) return;
    var mine = S, list = allItems(), i = 0;
    (function step() {
      if (S !== mine) return;
      var end = Math.min(i + 3000, list.length);
      for (; i < end; i++) hayParts(Inv.itemHay(list[i]), list[i].it);
      if (i < list.length) setTimeout(step, 30);
    })();
  }

  function exactScore(nq, qs, p) {
    var nh = p.name, no = p.other;
    if (nh === nq) return 1000;
    var at = nh.indexOf(nq);
    if (at === 0) return 900;
    if (at > 0) {
      for (var k = at; k >= 0; k = nh.indexOf(nq, k + 1)) if (isWordStart(nh, k)) return 850;
      return 800;
    }
    if (no && no.indexOf(SEP.trim() + " " + nq + " " + SEP.trim()) >= 0) return 750;
    var inName = 0, i;
    for (i = 0; i < qs.length; i++) {
      if (nh.indexOf(qs[i]) >= 0) inName++;
      else if (no.indexOf(qs[i]) < 0) return 0;
    }
    if (inName === qs.length) return 700;
    if (inName) return 500;
    return no.indexOf(nq) >= 0 ? 400 : 300;
  }

  /* يفلتر القائمة بالبحث ويرتّبها: المطابق بالأقرب للاسم أولاً، ثم
     «القريب» من الأقرب للأبعد. rows.fz.first = أول صفّ قريب (أو -1)،
     rows.fz.names = كم نتيجة اسمها هو نفس البحث بالضبط.
     مع limit: لا يُحسب القريب إلا إذا لم يكفِ المطابق. */
  function rank(rows, q, hayOf, limit) {
    var nq = norm(q);
    if (!nq) return rows;
    var qs = nq.split(" ");
    var exact = [], near = [], rest = [];
    rows.forEach(function (r, i) {
      var p = hayParts(hayOf(r), r && typeof r === "object" ? (r.it && typeof r.it === "object" ? r.it : r) : null);
      var s = exactScore(nq, qs, p);
      if (s) exact.push({ r: r, s: s, l: s >= 700 ? p.name.length : 0, i: i });
      else rest.push(p, r);
    });
    var byRank = function (a, b) { return b.s - a.s || a.l - b.l || a.i - b.i; };
    var names = 0;
    exact.forEach(function (x) { if (x.s === 1000) names++; });
    if (limit && exact.length >= limit) {
      /* أول limit بالترتيب نفسه دون ترتيب الكل: حرف واحد في البيع يطابق 60 ألف كتاب، وترتيبها كلها
         لثمانية نتائج كان ثلث ثانية */
      var best = [];
      for (var e = 0; e < exact.length; e++) {
        var x = exact[e];
        if (best.length === limit && byRank(x, best[limit - 1]) >= 0) continue;
        var at = best.length;
        while (at > 0 && byRank(x, best[at - 1]) < 0) at--;
        best.splice(at, 0, x);
        if (best.length > limit) best.pop();
      }
      var top = best.map(function (x) { return x.r; });
      top.fz = { first: -1, q: q, names: Math.min(names, limit) };
      return top;
    }
    /* القوائم الضخمة (آلاف الفواتير): القريب فقط لما ما فيش مطابق — حتى
       لا تثقل الكتابة */
    if (rows.length <= 4000 || !exact.length) {
      /* كلمات كل صنف مطويّة تُحفظ معه (p.fw): كانت تُحفظ في 20 ألف خانة فقط، فمع 61 ألف
         كتاب يُطوى كل شيء من جديد مع كل حرف (نصف ثانية حين لا يطابق شيء حرفياً) */
      var qw = fzWords(q), qn = qw.length;
      for (var i = 0; i < rest.length; i += 2) {
        var p = rest[i], sc = matchNearW(qw, p.fw || (p.fw = fzWords0(p.raw)));
        if (!sc) continue;
        // الاسم القريب أهمّ من كلمة قريبة في الوصف أو التصنيف، والاسم
        // القصير الذي تغطيه كلماتك أقرب من الطويل
        var fn = p.fn || (p.fn = fzWords0(p.name));
        var sn = p.other ? matchNearW(qw, fn) : sc;
        if (sn) {
          var nw = fn.length;
          sc = sn + 100 + Math.round(10 * qn / Math.max(nw, qn, 1));
        }
        near.push({ r: rest[i + 1], s: sc });
      }
    }
    exact.sort(byRank);
    near.sort(function (a, b) { return b.s - a.s; });
    // البعيد جداً عن أقرب نتيجة ضجيج لا يفيد
    if (near.length) near = near.filter(function (x) { return x.s >= near[0].s - 20; });
    var out = exact.map(function (x) { return x.r; }).concat(near.map(function (x) { return x.r; }));
    if (limit) out = out.slice(0, limit);
    out.fz = { first: near.length && exact.length < out.length ? exact.length : -1, q: q, names: names };
    return out;
  }

  /* عنوان فاصل قبل أول نتيجة قريبة — في القوائم المنسدلة والجداول */
  function nearLabel(rows) {
    if (!rows || !rows.fz || rows.fz.first < 0) return "";
    return rows.fz.first === 0
      ? "ما لقيناش نتيجة مطابقة لـ«" + rows.fz.q + "» — هل تقصد؟"
      : "نتائج قريبة (فيها اختلاف بسيط في الكتابة)";
  }

  /* عدد النتائج المطابقة فعلاً (قبل القريبة) — Enter لا يضيف غيرها */
  function exactCount(rows) {
    return rows && rows.fz && rows.fz.first >= 0 ? rows.fz.first : (rows ? rows.length : 0);
  }

  /* رأس «هل تقصد؟» في القوائم المنسدلة، قبل أول نتيجة قريبة */
  function sugHead(rows, i) {
    if (!rows || !rows.fz || rows.fz.first !== i) return "";
    return '<div class="s-head">' + icon("search", 14) + " " + esc(nearLabel(rows)) + "</div>";
  }

  function today() {
    var d = new Date(), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function nowStamp() {
    var d = new Date(), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return today() + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function dateAr(iso) {
    if (!iso) return "";
    var d = new Date(String(iso).slice(0, 10) + "T00:00:00");
    if (isNaN(d.getTime())) return iso;
    try {
      return d.toLocaleDateString("ar-LY-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
    } catch (e) { return iso; }
  }

  function log(action, detail) {
    var e = { id: uid(), at: nowStamp(), action: action, detail: detail || "" };
    /* X4: باسم الموظف والجهاز، والسجل أطول (لا يُحذف من الشاشة) */
    if (typeof Staff !== "undefined") Staff.stamp(e);
    S.log.unshift(e);
    var cap = feat("bigLog") ? 20000 : 3000;
    if (S.log.length > cap) S.log.length = cap;
  }

  /* ---------- الصلاحيات (X4، staff.js) ----------
     قبل تفعيل الموظفين، وفي مصراتة: كل شيء مسموح كما كان */
  function can(perm) { return typeof Staff === "undefined" || Staff.can(perm); }
  function allow(perm, retry) { return typeof Staff === "undefined" || Staff.allow(perm, retry); }
  /* صفحات لا تنطفي من «خيارات المطور»: لوحة اليوم ونقطة البيع والإعدادات (فيها خيارات المطور نفسها) */
  var DEV_FIXED = { dash: 1, pos: 1, settings: 1 };
  function pageOk(p) {
    if (p.x4 && !feat(p.x4)) return false;
    if (p.k && !DEV_FIXED[p.k] && devOff("page:" + p.k)) return false;
    return !p.perm || can(p.perm);
  }

  /* ---------- الأصناف ---------- */

  function listOf(type) { return type === "book" ? S.books : S.stationery; }

  function itemName(it) { return it ? (it.title || it.name || "") : ""; }

  /* البحث عن صنف برقمه: فهرس (رقم ← موضع) لكل قائمة، يُبنى مرة ويُتحقق من الموضع
     مع كل سؤال. كان يمرّ على القائمة كلها في كل سؤال: لقطة «تحديث الآن» تسأل عن
     31 ألف سطر في المخازن، كل سؤال يمرّ على 63 ألف صنف = 14 ثانية متجمّدة. القائمة
     تغيّرت (جديدة، أو صنف حُذف أو أُضيف قبله): يُعاد بناء الفهرس. رقم غير موجود:
     مرور كامل كما كان (نادر: صنف محذوف بقي في مخزن) */
  var fidx = {};
  function findItem(type, id) {
    var a = listOf(type);
    if (!a) return null;
    var c = fidx[type];
    if (c && c.a === a) {
      var at = c.m[id];
      if (at !== undefined && a[at] && a[at].id === id) return a[at];
      if (at === undefined && c.n === a.length) {
        for (var i = 0; i < a.length; i++) if (a[i].id === id) { c.n = -1; return a[i]; }   // الفهرس قديم: يُبنى في السؤال القادم
        return null;
      }
    }
    var m = Object.create(null);
    for (var j = 0; j < a.length; j++) { var x = a[j]; if (x && m[x.id] === undefined) m[x.id] = j; }
    fidx[type] = { a: a, m: m, n: a.length };
    var k = m[id];
    return k !== undefined ? a[k] : null;
  }

  function allItems() {
    var out = [];
    S.books.forEach(function (b) { out.push({ it: b, type: "book" }); });
    S.stationery.forEach(function (p) { out.push({ it: p, type: "stat" }); });
    return out;
  }

  /* كل الأصناف بالترتيب نفسه، بلا قائمة جديدة: fn(الصنف، نوعه). ما يُحسب مع كل تنقل وكل حفظ (شارات
     القائمة، fixStores) كان يبني قائمة بمئة ألف كائن في كل مرة */
  function eachItem(fn) {
    S.books.forEach(function (b) { fn(b, "book"); });
    S.stationery.forEach(function (p) { fn(p, "stat"); });
  }

  /* سعر البيع حسب نوع المعاملة: قطاعي أو جملة */
  function sellPrice(it, mode) {
    if (mode === "wholesale" && num(it.priceW) > 0) return num(it.priceW);
    return num(it.price);
  }

  function stockState(it) {
    if (it.uncounted) return "ok";          // X4: لم يُجرد بعد — كميته غير معروفة، لا «نفد»
    var q = num(it.qty), m = num(it.min);
    if (q <= 0) return "out";
    if (m > 0 && q <= m) return "low";
    return "ok";
  }

  function stockBadge(it) {
    if (it.uncounted) return '<span class="badge">لم يُجرد</span>';
    var st = stockState(it);
    /* بالسالب: بيعت نسخ أكثر من المسجّل (آخر نسخة من جهازين في اللحظة نفسها) — يُعدّ الرف */
    if (num(it.qty) < 0) return '<span class="badge bad" title="بيعت نسخ أكثر من المسجّل: عدّ الرف وصحّح الكمية">بالسالب: عدّ الرف</span>';
    if (st === "out") return '<span class="badge bad">نفدت</span>';
    if (st === "low") return '<span class="badge warn">قاربت على النفاد</span>';
    return '<span class="badge ok">متوفرة</span>';
  }

  /* التنبيهات: كتب على المباع لا يُنبَّه عليها (ليست بضاعتنا نطلبها من جديد)، وتنبيه حذفه
     المستخدم (alertOff = الكمية لحظة الحذف) لا يعود حتى تدخل كمية جديدة (fixStores يمسحه).
     شارة الكتاب في القوائم (stockBadge) تبقى على stockState: «نفدت» صحيحة في القائمة */
  function alertMuted(it) {
    return !!it.consId || (it.alertOff !== undefined && it.alertOff !== null && num(it.qty) <= num(it.alertOff));
  }
  function alertState(it) { return alertMuted(it) ? "ok" : stockState(it); }

  function lowCount() {
    var n = 0;
    eachItem(function (it) { if (alertState(it) !== "ok") n++; });
    return n;
  }

  /* ---------- غرفة الخزين ----------
     it.qty يبقى كما كان: كل ما عندك من الصنف في المحل. it.store جزءٌ
     منه موجود في غرفة الخزين، والباقي على الرفوف. فكل ما يحسب على
     qty (القيمة، الجرد، التنبيهات، الفروع) لا يتغيّر، والكتب المسجّلة
     قبل هذه الميزة كلها «على الرفوف» (store غير موجود = صفر). */
  function storeQty(it) {
    var s = num(it.store);
    return s > 0 ? Math.min(s, Math.max(num(it.qty), 0)) : 0;
  }
  function shelfQty(it) { return num(it.qty) - storeQty(it); }
  /* البيع يُنقص qty. إن بيعت نسخة لم تبقَ على الرفوف فهي من المخزن،
     فيصير store = qty. يُستدعى قبل كل حفظ فيغطّي كل طرق الإنقاص. */
  function fixStores() {
    eachItem(function (it) {
      /* تنبيه محذوف: دخلت كمية جديدة فوق ما كانت لحظة الحذف ⇦ يرجع التنبيه عادياً */
      if (it.alertOff !== undefined && num(it.qty) > num(it.alertOff)) delete it.alertOff;
      if (it.store === undefined) return;
      var s = storeQty(it);
      if (s !== it.store) {
        if (s > 0) it.store = s; else delete it.store;
      }
    });
  }
  /* نقل بين الرفوف والمخزن — المجموع لا يتغيّر.
     dir: "in" = من المخزن إلى الرفوف، "out" = من الرفوف إلى المخزن */
  function moveStock(it, n, dir) {
    n = Math.floor(num(n));
    if (n <= 0) return 0;
    var st = storeQty(it), sh = shelfQty(it);
    if (dir === "in") n = Math.min(n, st); else n = Math.min(n, Math.max(sh, 0));
    if (n <= 0) return 0;
    var ns = dir === "in" ? st - n : st + n;
    if (ns > 0) it.store = ns; else delete it.store;
    it.updated = nowStamp();
    log(dir === "in" ? "نقل للرفوف" : "نقل للمخزن", itemName(it) + " × " + n);
    return n;
  }
  /* يستقبل كمية واصلة ويضع جزءاً منها في المخزن */
  function receiveStock(it, add, toStore) {
    add = num(add); toStore = Math.min(Math.max(num(toStore), 0), add);
    it.qty = num(it.qty) + add;
    if (toStore > 0) it.store = storeQty(it) + toStore;
  }
  /* نفد أو قلّ على الرفوف وله نسخ في المخزن */
  function restockList() {
    var out = [];
    eachItem(function (it, type) {
      var st = storeQty(it);
      if (!st) return;
      var sh = shelfQty(it), mn = num(it.min);
      if (sh > mn) return;
      var want = Math.max(mn ? mn * 2 : 2, 1) - sh;
      out.push({ type: type, it: it, shelf: sh, store: st, suggest: Math.max(1, Math.min(st, want)) });
    });
    out.sort(function (a, b) { return a.shelf - b.shelf; });
    return out;
  }

  function nextCode(type) {
    if (type === "book") { S.counters.book++; return "K" + String(S.counters.book).padStart(4, "0"); }
    S.counters.stat++; return "Q" + String(S.counters.stat).padStart(4, "0");
  }

  function locPin() { return '<span class="bc-pin">◉</span>'; }

  function locChip(it) {
    if (!it.lib && !it.shelf) return storeQty(it) > 0 && shelfQty(it) <= 0
      ? '<span class="loc none"><span class="shelf">في المخزن</span></span>'
      : '<span class="loc none"><span class="lib">?</span><span class="shelf">بلا موقع</span></span>';
    return '<span class="loc"><span class="lib">' + esc(it.lib || "?") + '</span>' +
      '<span class="shelf">رف ' + esc(it.shelf || "?") + '</span></span>';
  }

  /* ---------- التنبيهات المنبثقة ---------- */

  var lastToast = { msg: "", at: 0 };

  function toast(msg, kind) {
    var host = document.getElementById("toasts");

    /* نفس الرسالة مرتين متتاليتين لا تُفيد شيئاً. وحين يتكرّر الخلل
       (كانقطاع النواة، ويعيد الحفظ المحاولة كل ثانية) كانت التنبيهات
       تتكدّس بالعشرات حتى تغطّي الشاشة ولا يقرأ منها شيئاً. */
    var now = Date.now();
    if (msg === lastToast.msg && now - lastToast.at < 6000) {
      var prev = host.lastChild;
      if (prev && prev.__msg === msg) {
        prev.__n = (prev.__n || 1) + 1;
        prev.textContent = msg + " (×" + prev.__n + ")";
        lastToast.at = now;
        return;
      }
    }
    lastToast.msg = msg; lastToast.at = now;

    var t = document.createElement("div");
    t.className = "toast" + (kind ? " " + kind : "");
    t.textContent = msg;
    t.__msg = msg;
    host.appendChild(t);
    setTimeout(function () {
      t.style.transition = "opacity .25s"; t.style.opacity = "0";
      setTimeout(function () { t.remove(); }, 260);
    }, kind === "bad" ? 5200 : 2800);
  }

  /* ---------- النوافذ ---------- */

  var modalStack = [];

  /* أعلى نافذة مفتوحة تُغلق (كزر ✕) */
  function closeTop() {
    var ov = modalStack[modalStack.length - 1];
    var x = ov && ov.querySelector("[data-x]");
    if (x) x.click();
  }

  function modal(opts) {
    var host = document.getElementById("modalHost");
    var ov = document.createElement("div");
    ov.className = "overlay";
    ov.innerHTML =
      '<div class="modal ' + (opts.size || "") + '">' +
      '<div class="m-head"><h3>' + esc(opts.title || "") + '</h3><div class="spacer"></div>' +
      '<button class="btn ghost sm" data-x>✕</button></div>' +
      '<div class="m-body"></div>' +
      (opts.foot === false ? "" : '<div class="m-foot"></div>') +
      '</div>';
    var body = ov.querySelector(".m-body");
    if (typeof opts.body === "string") body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);

    var foot = ov.querySelector(".m-foot");
    if (foot && opts.actions) {
      opts.actions.forEach(function (a) {
        var b = document.createElement("button");
        b.className = "btn " + (a.kind || "");
        b.textContent = a.label;
        b.onclick = function () { a.click(close, ov); };
        foot.appendChild(b);
      });
      var sp = document.createElement("div"); sp.className = "spacer"; foot.appendChild(sp);
      var cx = document.createElement("button");
      cx.className = "btn ghost"; cx.textContent = opts.cancelLabel || "إغلاق";
      cx.onclick = function () { close(); };
      foot.appendChild(cx);
    }

    function close() {
      ov.remove();
      modalStack = modalStack.filter(function (x) { return x !== ov; });
      if (opts.onClose) opts.onClose();
    }
    ov.querySelector("[data-x]").onclick = close;
    ov.onclick = function (e) { if (e.target === ov) close(); };

    host.appendChild(ov);
    morphFrom(ov.querySelector(".modal"));
    modalStack.push(ov);
    var first = ov.querySelector(".m-body input,.m-body select,.m-body textarea") || ov.querySelector("button.primary");
    if (first) setTimeout(function () { first.focus(); }, 60);
    return { el: ov, close: close, body: body };
  }

  function confirm(msg, onYes, opts) {
    opts = opts || {};
    modal({
      title: opts.title || "تأكيد",
      size: "narrow",
      body: '<p style="margin:0;line-height:1.7">' + esc(msg) + "</p>",
      actions: [{
        label: opts.yes || "تأكيد",
        kind: opts.danger ? "danger" : "primary",
        click: function (close) { close(); onYes(); }
      }],
      cancelLabel: "إلغاء"
    });
  }

  /* ---------- بناء النماذج ---------- */

  /* يقرأ قيم النموذج الحالية — يستعمله خطاف التغيير */
  function readForm(fields, scope) {
    var out = {};
    fields.forEach(function (fl) {
      var e = scope.querySelector("#f_" + fl.k);
      if (!e) return;
      out[fl.k] = (fl.type === "number" || fl.type === "money") ? num(e.value) : e.value;
    });
    return out;
  }

  function setField(scope, key, value) {
    var e = scope.querySelector("#f_" + key);
    if (e) e.value = value;
  }

  function form(opts) {
    var vals = {};
    var f = opts.fields.filter(function (x) { return x; });   // حقل null = غير مطلوب في هذه النافذة
    var host = document.createElement("div");
    if (opts.topHtml) {
      var top = document.createElement("div");
      top.innerHTML = opts.topHtml;
      host.appendChild(top);
    }
    var wrap = document.createElement("div");
    wrap.className = "form-grid";
    host.appendChild(wrap);

    f.forEach(function (fl) {
      var d = document.createElement("div");
      d.className = "field" + (fl.full ? " full" : "");
      var id = "f_" + fl.k;
      var v = (opts.values && opts.values[fl.k] !== undefined && opts.values[fl.k] !== null)
        ? opts.values[fl.k] : (fl.def !== undefined ? fl.def : "");

      var ctrl;
      if (fl.type === "select") {
        ctrl = document.createElement("select");
        (fl.options || []).forEach(function (o) {
          var op = document.createElement("option");
          op.value = (typeof o === "object") ? o.v : o;
          op.textContent = (typeof o === "object") ? o.t : o;
          if (String(op.value) === String(v)) op.selected = true;
          ctrl.appendChild(op);
        });
      } else if (fl.type === "textarea") {
        ctrl = document.createElement("textarea");
        ctrl.value = v;
      } else {
        ctrl = document.createElement("input");
        /* خانات المال والكميات نصّية بلوحة أرقام، لا type=number:
           حقل number يرفض الأرقام العربية بصمت فتبقى الخانة فارغة.
           هنا نقبلها ونحوّلها أمام المستخدم. */
        if (fl.type === "number" || fl.type === "money") {
          ctrl.type = "text";
          ctrl.setAttribute("inputmode", "decimal");
          ctrl.setAttribute("data-numeric", fl.type);
          if (fl.min !== undefined) ctrl.setAttribute("data-min", fl.min);
          ctrl.addEventListener("input", function () {
            var norm = digits(ctrl.value).replace(/[^\d.,\-]/g, "");
            if (norm !== ctrl.value) {
              var at = ctrl.selectionStart;
              ctrl.value = norm;
              try { ctrl.setSelectionRange(at, at); } catch (e) { }
            }
          });
          ctrl.addEventListener("blur", function () {
            if (!ctrl.value.trim()) return;
            var n = num(ctrl.value);
            if (fl.min !== undefined && n < num(fl.min)) n = num(fl.min);
            ctrl.value = String(n);
          });
        } else {
          ctrl.type = fl.type || "text";
        }
        if (fl.type === "money") ctrl.step = "0.01";
        if (fl.step) ctrl.step = fl.step;
        if (fl.min !== undefined && ctrl.type !== "text") ctrl.min = fl.min;
        ctrl.value = v;
        if (fl.list) {
          var dl = document.createElement("datalist");
          dl.id = id + "_dl";
          (fl.list || []).forEach(function (o) {
            var op = document.createElement("option"); op.value = o; dl.appendChild(op);
          });
          d.appendChild(dl);
          ctrl.setAttribute("list", dl.id);
        }
      }
      ctrl.className = "inp";
      ctrl.id = id;
      if (fl.placeholder) ctrl.placeholder = fl.placeholder;
      if (opts.onChange) {
        var ev = (fl.type === "select") ? "change" : "input";
        ctrl.addEventListener(ev, function () {
          try { opts.onChange(fl.k, ctrl.value, wrap, readForm(f, wrap)); }
          catch (e) { }
        });
      }

      var lb = document.createElement("label");
      lb.htmlFor = id;
      lb.innerHTML = esc(fl.label) + (fl.required ? ' <span style="color:var(--stamp)">*</span>' : "");
      d.appendChild(lb);
      d.appendChild(ctrl);
      if (fl.hint) {
        var h = document.createElement("div"); h.className = "hint"; h.textContent = fl.hint; d.appendChild(h);
      }
      wrap.appendChild(d);
    });

    var m = modal({
      title: opts.title,
      size: opts.size,
      body: host,
      cancelLabel: "إلغاء",
      actions: [{
        label: opts.saveLabel || "حفظ",
        kind: "primary",
        click: function (close, ov) {
          var missing = null;
          var scope = ov || document;
          f.forEach(function (fl) {
            var e = scope.querySelector("#f_" + fl.k) || document.getElementById("f_" + fl.k);
            var val = e.value;
            if (fl.type === "number" || fl.type === "money") val = num(val);
            else val = String(val).trim();
            if (fl.required && (val === "" || val === null)) missing = missing || fl.label;
            vals[fl.k] = val;
          });
          if (missing) { toast("الحقل مطلوب: " + missing, "warn"); return; }
          if (opts.onSave(vals) !== false) close();
        }
      }]
    });
    return m;
  }

  /* ---------- جدول ---------- */

  function table(cols, rows, opts) {
    opts = opts || {};
    cols = cols.filter(function (c) { return c; });   // عمود null = مخفي (مثل سعر الشراء والأرباح مقفلة)
    if (!rows.length) {
      /* اسم من مجموعة الأيقونات يُرسم شكلاً متجهاً؛ وأي شيء آخر يُطبع
         كما هو، فلا ينكسر نداء قديم. */
      var ei = opts.emptyIcon || "empty";
      var big = ICONS[ei]
        ? '<div class="big">' + icon(ei, 44) + "</div>"
        : '<div class="big">' + ei + "</div>";
      return '<div class="empty">' + big +
        "<h4>" + esc(opts.emptyTitle || "لا توجد بيانات بعد") + "</h4>" +
        "<p>" + esc(opts.emptyText || "") + "</p>" +
        (opts.emptyAction || "") + "</div>";
    }
    /* حدّ للصفوف المرسومة: بلا هذا كانت صفحة الفواتير ترسم كل فاتورة
       في التاريخ — 21,900 صفاً و481 ألف عنصر جمّدت النافذة دقيقتين. */
    var shown = rows, hidden = 0, rest = null;
    if (opts.limit && rows.length > opts.limit) {
      shown = rows.slice(0, opts.limit);
      hidden = rows.length - opts.limit;
    }
    /* رسم تدريجي: 900 كتاب = 29 ألف عنصر كانت تُرسم دفعة واحدة فتتجمّد
       الصفحة ثانية كاملة. الآن تُرسم أول دفعة فوراً، والباقي كلما اقترب
       التمرير من آخر الجدول. البيانات نفسها لا تتغيّر. */
    if (opts.lazy && shown.length > opts.lazy + 20) {
      rest = shown.slice(opts.lazy);
      shown = shown.slice(0, opts.lazy);
    }

    var nearAt = rows.fz && rows.fz.first >= 0 ? rows.fz.first : -1;
    function rowHtml(r, i) {
      var cls = opts.rowClass ? opts.rowClass(r) : "";
      var t = i === nearAt
        ? '<tr class="near-sep"><td colspan="' + cols.length + '">' + icon("search", 15) + " " + esc(nearLabel(rows)) + "</td></tr>"
        : "";
      t += '<tr class="' + cls + (i >= nearAt && nearAt >= 0 ? " near" : "") + '">';
      cols.forEach(function (c) {
        t += '<td class="' + (c.cls || "") + '">' + c.c(r, i) + "</td>";
      });
      return t + "</tr>";
    }

    var h = '<div class="table-wrap"><table class="tbl"><thead><tr>';
    cols.forEach(function (c) { h += "<th>" + esc(c.h) + "</th>"; });
    h += "</tr></thead><tbody>";
    shown.forEach(function (r, i) { h += rowHtml(r, i); });
    /* علامة «المزيد» صف داخل الجدول نفسه، لا تحته: الجدول في صندوق تمرير بارتفاع ثابت
       (.table-wrap)، فكانت العلامة تحته تبقى ظاهرة دائماً فتُلحق الدفعات بلا توقف حتى
       تُرسم الـ61 ألف كتاب كلها في الخلفية — وهو اللاج الذي رآه المستخدم. صار يُلحق 100
       فقط حين تنزل لآخر الجدول */
    if (rest) {
      var at = shown.length;
      h += lazyRow(function (n) {
        var part = rest.splice(0, n), out = "";
        part.forEach(function (r) { out += rowHtml(r, at++); });
        return { html: out, left: rest.length };
      }, cols.length, rest.length, rows.length - hidden);
    }
    h += "</tbody></table></div>";
    if (hidden > 0) {
      h += '<div class="row" style="padding:14px 16px;align-items:center;gap:12px">' +
        '<span class="muted small">معروض ' + shown.length + " من " + rows.length + " — " +
        hidden + ' غير معروضة</span><div class="spacer"></div>' +
        (opts.moreAction ? '<button class="btn" onclick="' + opts.moreAction + '">عرض المزيد</button>' : "") +
        "</div>";
    }
    return h;
  }

  /* ---------- الرسم التدريجي ----------
     علامة صغيرة آخر القائمة؛ حين تصلها بالتمرير تُلحق الدفعة التالية (100).
     في الجدول العلامة صف داخل tbody فتنزل مع كل دفعة؛ وفي شبكة البطاقات
     ("self") بعد الشبكة. المراقب على صندوق التمرير الذي فيه القائمة نفسه
     (.table-wrap أو #view)، لا على النافذة: صندوق داخل الصفحة كان يُخفي
     عن المراقب أين تقف القائمة فعلاً */
  var LAZY_STEP = 100;
  var lazySeq = 0, lazyFns = {}, lazyObs = [];
  function lazyNote(left, total) {
    return total
      ? "معروض " + (total - left).toLocaleString("en") + " من " + total.toLocaleString("en") + " — انزل لعرض " + Math.min(LAZY_STEP, left) + " أخرى"
      : "انزل لعرض " + left.toLocaleString("en") + " صنفاً آخر";
  }
  function lazyMore(next, into, left, total) {
    var id = "lz" + (++lazySeq);
    lazyFns[id] = { next: next, into: into, total: total || 0 };
    setTimeout(function () { watchLazy(id); }, 0);
    return '<div class="lazy-more" data-lazy="' + id + '"><span>' + lazyNote(left, total) + "</span></div>";
  }
  function lazyRow(next, colspan, left, total) {
    var id = "lz" + (++lazySeq);
    lazyFns[id] = { next: next, into: "row", total: total || 0 };
    setTimeout(function () { watchLazy(id); }, 0);
    return '<tr class="lazy-row" data-lazy="' + id + '"><td colspan="' + colspan + '"><div class="lazy-more"><span>' +
      lazyNote(left, total) + "</span></div></td></tr>";
  }
  function lazyStep(el) {
    var id = el.getAttribute("data-lazy"), job = lazyFns[id];
    if (!job) return;
    var res = job.next(LAZY_STEP);
    if (job.into === "row") el.insertAdjacentHTML("beforebegin", res.html);
    else {
      var prev = el.previousElementSibling;
      var host = prev && (job.into === "self" ? prev : prev.querySelector(job.into));
      if (!host) return;
      host.insertAdjacentHTML("beforeend", res.html);
    }
    if (res.left > 0) {
      var tx = el.querySelector(".lazy-more span") || el.querySelector("span");
      if (tx) tx.textContent = lazyNote(res.left, job.total);
    } else {
      delete lazyFns[id];
      unwatch(el);
      el.parentNode.removeChild(el);
    }
  }
  function unwatch(el) { lazyObs.forEach(function (o) { o.io.unobserve(el); }); }
  /* مراقب لكل صندوق تمرير: يُلحق الدفعة قبل الوصول للآخر بقليل (400 بكسل) */
  function obsFor(root) {
    for (var i = 0; i < lazyObs.length; i++) if (lazyObs[i].root === root) return lazyObs[i].io;
    var io = new IntersectionObserver(function (ents) {
      ents.forEach(function (en) {
        if (!en.isIntersecting) return;
        var t = en.target;
        /* بعد الإلحاق: إن بقيت العلامة ظاهرة (شاشة طويلة) نتحقق ثانية في الإطار التالي */
        setTimeout(function () {
          if (!t.isConnected) return;
          lazyStep(t);
          if (t.isConnected) { io.unobserve(t); io.observe(t); }
        }, 0);
      });
    }, { root: root, rootMargin: "0px 0px 400px 0px" });
    lazyObs.push({ root: root, io: io });
    return io;
  }
  function watchLazy(id) {
    var el = document.querySelector('[data-lazy="' + id + '"]');
    if (!el) { delete lazyFns[id]; return; }             // رُسمت الصفحة من جديد قبل الوصول
    if (typeof IntersectionObserver === "undefined") {    // احتياط: كل شيء دفعة واحدة
      while (lazyFns[id]) lazyStep(el);
      return;
    }
    var root = (el.closest && el.closest(".table-wrap")) || document.getElementById("view") || null;
    if (root && !root.contains(el)) root = null;
    obsFor(root).observe(el);
    // تنظيف ما بقي من قوائم رُسمت فوقها صفحة أخرى، ومراقبي صناديق لم تعد في الصفحة
    Object.keys(lazyFns).forEach(function (k) {
      if (k !== id && !document.querySelector('[data-lazy="' + k + '"]')) delete lazyFns[k];
    });
    lazyObs = lazyObs.filter(function (o) {
      if (!o.root || o.root.isConnected) return true;
      o.io.disconnect();
      return false;
    });
  }

  /* ---------- دائرة التحميل ----------
     الضغط على صفحة في الشريط يُظهر الدائرة أولاً، ثم تُفتح الصفحة في
     الإطار التالي. الدائرة تدور بخيط الرسم المستقل فتبقى تدور حتى لو
     انشغلت المنظومة ثانية كاملة. لا تظهر أصلاً إن فُتحت الصفحة بسرعة. */
  var busyEl = null;
  function busyShow(label) {
    if (!busyEl) {
      busyEl = document.createElement("div");
      busyEl.className = "busy-veil";
      busyEl.setAttribute("aria-hidden", "true");
      busyEl.innerHTML = '<div class="bv-card"><span class="bv-spin"></span><span class="bv-t"></span></div>';
    }
    busyEl.querySelector(".bv-t").textContent = label || "لحظة…";
    var host = document.getElementById("view");
    (host && host.parentNode ? host.parentNode : document.body).appendChild(busyEl);
    busyEl.classList.remove("on");
    void busyEl.offsetWidth;
    busyEl.classList.add("on");
  }
  function busyHide() {
    if (!busyEl || !busyEl.parentNode) return;
    // بعد أن يُرسم الإطار الثقيل نفسه، لا قبله
    requestAnimationFrame(function () {
      setTimeout(function () {
        if (busyEl && busyEl.parentNode) { busyEl.classList.remove("on"); busyEl.parentNode.removeChild(busyEl); }
      }, 0);
    });
  }
  /* يشغّل عملاً ثقيلاً بعد أن تظهر الدائرة */
  function busy(label, fn) {
    busyShow(label);
    requestAnimationFrame(function () {
      setTimeout(function () {
        try { fn(); } finally { busyHide(); }
      }, 0);
    });
  }
  if (typeof document !== "undefined") {
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("#nav .nav-item");
      if (!b || !b.dataset.k || e.button) return;
      var to = "#/" + b.dataset.k;
      if (location.hash === to) return;
      e.stopPropagation();                               // التنقّل يتم هنا بعد ظهور الدائرة
      var lbl = b.querySelector("span:not(.count)");
      busyShow("يفتح " + (lbl ? lbl.textContent : "") + "…");
      requestAnimationFrame(function () {
        setTimeout(function () {
          location.hash = to;                            // route() يخفي الدائرة بعد الرسم
          setTimeout(busyHide, 4000);                    // احتياط
        }, 0);
      });
    }, true);
  }

  /* ---------- ملفات ---------- */

  function download(name, content, mime) {
    var blob = new Blob(["\ufeff" + content], { type: (mime || "text/csv") + ";charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }

  /* جدول Excel حقيقي — يفتح بأعمدة منسّقة وعربية سليمة بلا إعدادات */
  function xls(filename, title, cols, rows, meta2) {
    var h = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
      'xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">' +
      '<head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">' +
      "<style>" +
      "body{font-family:Calibri,Arial,sans-serif;direction:rtl}" +
      "h2{color:#17222E;margin:0 0 4px}" +
      "p.sub{color:#6B7A87;margin:0 0 12px;font-size:12px}" +
      "table{border-collapse:collapse}" +
      "th{background:#0E6E62;color:#fff;font-weight:bold;padding:8px 10px;border:1px solid #0B564C;text-align:right;white-space:nowrap}" +
      "td{padding:6px 10px;border:1px solid #C9D3DA;text-align:right;mso-number-format:'\\@'}" +
      "td.n{mso-number-format:'0\\.00';text-align:left}" +
      "td.i{mso-number-format:'0';text-align:left}" +
      "tr.alt td{background:#F3F7F6}" +
      "tr.tot td{background:#E4F1EE;font-weight:bold;border-top:2px solid #0E6E62}" +
      "</style></head><body>" +
      "<h2>" + esc(title) + "</h2>" +
      '<p class="sub">' + esc(meta2 || "") + " — " + esc(dateAr(today())) + "</p>" +
      "<table><thead><tr>";
    cols.forEach(function (c) { h += "<th>" + esc(c.h) + "</th>"; });
    h += "</tr></thead><tbody>";

    rows.forEach(function (r, i) {
      h += '<tr class="' + (i % 2 ? "alt" : "") + '">';
      cols.forEach(function (c) {
        var v = c.c(r);
        var cls = c.t === "n" ? "n" : (c.t === "i" ? "i" : "");
        h += '<td class="' + cls + '">' + (v === null || v === undefined ? "" : esc(v)) + "</td>";
      });
      h += "</tr>";
    });

    // سطر الإجماليات للأعمدة الرقمية
    var hasTot = false;
    cols.forEach(function (c) { if (c.sum) hasTot = true; });
    if (hasTot && rows.length) {
      h += '<tr class="tot">';
      cols.forEach(function (c, ci) {
        if (ci === 0) { h += "<td>الإجمالي</td>"; return; }
        if (!c.sum) { h += "<td></td>"; return; }
        var t = 0;
        rows.forEach(function (r) { t += num(c.c(r)); });
        h += '<td class="' + (c.t === "i" ? "i" : "n") + '">' + (c.t === "i" ? t : t.toFixed(2)) + "</td>";
      });
      h += "</tr>";
    }

    h += "</tbody></table></body></html>";
    download(filename + ".xls", h, "application/vnd.ms-excel");
  }

  function csvCell(v) {
    var s = String(v === null || v === undefined ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv(rows) {
    return rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
  }

  /* الفاصل يُكتشف من سطر العناوين: Excel يحفظ CSV بفاصل «إعدادات
     المنطقة» في ويندوز، وهو «;» في كثير منها. كان الفاصل «,» مفروضاً،
     فيدخل الصف كله في خانة الاسم ويُحفظ الكتاب بسعر 0 — بلا أي تنبيه. */
  function csvDelimiter(text) {
    var first = "", q = false;
    for (var i = 0; i < text.length && i < 4000; i++) {
      var ch = text[i];
      if (ch === '"') q = !q;
      else if (!q && (ch === "\n" || ch === "\r")) break;
      else if (!q) first += ch;
    }
    var best = ",", n = (first.match(/,/g) || []).length;
    [";", "\t"].forEach(function (d) {
      var c = first.split(d).length - 1;
      if (c > n) { best = d; n = c; }
    });
    return best;
  }

  function parseCsv(text) {
    text = text.replace(/^\ufeff/, "");
    var sep = csvDelimiter(text);
    var rows = [], row = [], cur = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else {
        if (ch === '"') q = true;
        else if (ch === sep) { row.push(cur); cur = ""; }
        else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
        else if (ch !== "\r") cur += ch;
      }
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.join("").trim() !== ""; });
  }

  /* ترميز الملف يُكتشف لا يُفترض: «CSV» العادي في Excel العربي يُحفظ
     بترميز ويندوز العربي (1256) لا UTF-8. كان يُقرأ UTF-8 دائماً فتدخل
     الأسماء العربية رموزاً مكسورة — بلا تنبيه. الآن: UTF-8 صارم أولاً،
     فإن لم يكن صالحاً قُرئ بترميز ويندوز العربي. */
  function decodeText(buf) {
    if (typeof TextDecoder === "undefined") return null;
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch (e) {
      try { return new TextDecoder("windows-1256").decode(buf); }
      catch (e2) { return new TextDecoder("utf-8").decode(buf); }
    }
  }

  /* الملف كما هو (بايتات): ملفات Excel ‏(xlsx) */
  function pickBinary(accept, cb) {
    var i = document.createElement("input");
    i.type = "file"; i.accept = accept;
    i.onchange = function () {
      if (!i.files.length) return;
      var f = i.files[0], fr = new FileReader();
      fr.onload = function () { cb(fr.result, f.name); };
      fr.readAsArrayBuffer(f);
    };
    i.click();
  }

  /* ---------- قراءة ملف Excel ‏(xlsx) بلا مكتبات ----------
     xlsx ملف zip فيه XML: أول ورقة (xl/worksheets/sheet1.xml) ونصوصها المشتركة
     (xl/sharedStrings.xml). فك الضغط بـ DecompressionStream المدمج في المتصفح.
     النتيجة صفوف، كل صف مصفوفة خانات نصية بترتيب الأعمدة (A، B، ...)، كـ parseCsv.
     ملف المنظومة القديمة في طرابلس 61 ألف سطر: لا يُطلب من الموظف تحويله CSV */
  function readXlsx(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    function str(o, n) { var t = ""; for (var i = 0; i < n; i++) t += String.fromCharCode(u8[o + i]); return t; }
    var eocd = -1;
    for (var p = u8.length - 22; p >= Math.max(0, u8.length - 70000); p--) if (dv.getUint32(p, true) === 0x06054b50) { eocd = p; break; }
    if (eocd < 0) return Promise.reject(new Error("ليس ملف Excel ‏(xlsx)."));
    var count = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true), files = {};
    for (var k = 0; k < count; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
      var nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true);
      var local = dv.getUint32(off + 42, true), name = decodeText(buf.slice(off + 46, off + 46 + nlen)) || str(off + 46, nlen);
      files[name] = { method: method, csize: csize, local: local };
      off += 46 + nlen + xlen + clen;
    }
    function read(name) {
      var e = files[name];
      if (!e) return Promise.resolve(null);
      var lo = e.local, start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      var data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return Promise.resolve(new TextDecoder("utf-8").decode(data));
      if (e.method !== 8 || typeof DecompressionStream === "undefined") return Promise.reject(new Error("ضغط غير مدعوم في الملف."));
      var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(stream).text();
    }
    var sheets = Object.keys(files).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); })
      .sort(function (a, b) { return +a.match(/(\d+)\.xml$/)[1] - +b.match(/(\d+)\.xml$/)[1]; });
    if (!sheets.length) return Promise.reject(new Error("لا ورقة في الملف."));
    function unxml(t) {
      return t.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, e) {
        var l = e.toLowerCase();
        if (l === "amp") return "&"; if (l === "lt") return "<"; if (l === "gt") return ">"; if (l === "quot") return '"'; if (l === "apos") return "'";
        return String.fromCodePoint(l.charAt(1) === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
      });
    }
    function texts(x) {
      var out = "", re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m;
      while ((m = re.exec(x))) out += m[1];
      return unxml(out);
    }
    return Promise.all([read("xl/sharedStrings.xml"), read(sheets[0])]).then(function (r) {
      var shared = [];
      if (r[0]) { var re = /<si>([\s\S]*?)<\/si>|<si\/>/g, m; while ((m = re.exec(r[0]))) shared.push(m[1] ? texts(m[1]) : ""); }
      var rows = [], rr = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g, rm;
      while ((rm = rr.exec(r[1]))) {
        var row = [], cr = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm, auto = 0;
        while ((cm = cr.exec(rm[1] || ""))) {
          var at = cm[1], ref = /\br="([A-Z]+)\d+"/.exec(at), col = auto;
          if (ref) { col = 0; for (var i = 0; i < ref[1].length; i++) col = col * 26 + (ref[1].charCodeAt(i) - 64); col--; }
          auto = col + 1;
          var tt = /\bt="([^"]+)"/.exec(at), body = cm[2] || "", v = "";
          if (tt && tt[1] === "inlineStr") v = texts(body);
          else {
            var vm = /<v>([\s\S]*?)<\/v>/.exec(body);
            v = vm ? unxml(vm[1]) : "";
            if (tt && tt[1] === "s") v = shared[+v] || "";
          }
          while (row.length < col) row.push("");
          row[col] = v;
        }
        rows.push(row);
      }
      return rows;
    });
  }

  function pickFile(accept, cb) {
    var i = document.createElement("input");
    i.type = "file"; i.accept = accept;
    i.onchange = function () {
      if (!i.files.length) return;
      var f = i.files[0];
      var fr = new FileReader();
      fr.onload = function () {
        var txt = decodeText(fr.result);
        if (txt !== null) { cb(txt, f.name); return; }
        var fr2 = new FileReader();                    // متصفح بلا TextDecoder
        fr2.onload = function () { cb(fr2.result, f.name); };
        fr2.readAsText(f, "utf-8");
      };
      fr.readAsArrayBuffer(f);
    };
    i.click();
  }

  /* طباعة صورة — الطابعات الحرارية تطبعها رسماً فلا تفسد العربية */
  function printImage(dataUrl, widthMm) {
    var area = document.getElementById("printArea");
    area.innerHTML = "";
    var img = document.createElement("img");
    img.style.width = (widthMm || 72) + "mm";
    img.style.display = "block";
    img.style.margin = "0 auto";
    img.onload = function () { setTimeout(function () { window.print(); }, 120); };
    img.onerror = function () { toast("تعذّر تجهيز الإيصال للطباعة.", "bad"); };
    img.src = dataUrl;
    area.appendChild(img);
  }

  function printHtml(html) {
    document.getElementById("printArea").innerHTML = html;
    setTimeout(function () { window.print(); }, 120);
  }

  /* ---------- التنقل ---------- */

  var PAGES = [
    { g: "البيع" },
    { k: "dash", t: "لوحة اليوم", ic: "dash", f: function () { return Rep.dashboard(); },
      after: function () { countUp(document.getElementById("view")); } },
    { k: "pos", perm: "sell", t: "نقطة البيع", ic: "pos", f: function () { return Sales.pos(); } },
    { k: "invoices", perm: "invoices", t: "الفواتير", ic: "invoice", f: function () { return Sales.invoices(); } },
    { k: "stocktake", perm: ["sell", "count"], t: "الجرد", ic: "stocktake", f: function () { return Rep.stockHub(); } },
    { g: "المخزون" },
    { k: "stock", perm: "stock", t: "المخزون والفروع", t1: "المخزون والمخازن", ic: "boxes", f: function () { return Stock.page(); }, badge2: true },
    { k: "subjects", perm: ["sell", "items", "goods", "stock"], x4: "subjects", t: "التخصصات", ic: "books", f: function () { return Inv.subjectsPage(); } },
    { k: "export", perm: ["sell", "items", "goods", "stock"], x4: "exportPage", t: "تصدير الكتب", ic: "outward", f: function () { return Exp.page(); }, after: function () { Exp.afterRender(); } },
    { k: "purchases", perm: ["items", "goods"], t: "إدخال بضاعة", ic: "goods", f: function () { return Inv.goods(); } },
    { k: "alerts", perm: ["goods", "items"], t: "التنبيهات", ic: "bell", f: function () { return Inv.alerts(); }, badge: true, badge6: true },
    { k: "stale", perm: "stale", t: "البضاعة الراكدة", ic: "stale", f: function () { return Stale.page(); }, badge4: true },
    { k: "labels", perm: "labels", t: "طباعة اللاصقات", ic: "tag", f: function () { return Labels.page(); }, badge5: true },
    { g: "الحسابات" },
    { k: "customers", perm: ["debts", "pay"], t: "الزبائن والديون", ic: "people", f: function () { return People.customers(); } },
    { k: "consign", perm: "consign", t: "كتب على المباع", ic: "consign", f: function () { return Consign.page(); }, badge3: true },
    /* طرابلس: المؤلفون (لهم حصة من كل نسخة تُباع) في الصفحة نفسها، بتبويب */
    { k: "suppliers", perm: "debts", t: "الموردون ودور النشر", t4: "المؤلفون ودور النشر", ic: "truck", f: function () { return People.suppliers(); } },
    /* إيجار ورواتب وكهرباء...: «من الدرج» ينطرح من الإقفال، وكلها من الربح */
    { k: "expenses", perm: "expenses", t: "المصروفات", ic: "cash", f: function () { return Expenses.page(); } },
    { g: "أخرى" },
    { k: "profits", perm: "profits", t: "الأرباح والتقارير", ic: "chart", f: function () { return Rep.profits(); } },
    /* inSet: صارت تبويباً داخل الإعدادات (الرابط القديم يفتح التبويب) */
    { k: "notify", perm: "settings", inSet: "notify", t: "الإشعارات", ic: "signal", f: function () { return Notify.page(); } },
    { k: "settings", perm: ["settings", "staff", "devices"], t: "الإعدادات", ic: "gear", f: function () { return Rep.settings(); } },
    /* X4 (طرابلس) */
    { k: "staff", perm: "staff", x4: "staff", inSet: "staff", t: "الموظفون والصلاحيات", ic: "shield", f: function () { return Staff.page(); } },
    { k: "logs", perm: "logs", x4: "logs", t: "السجلات", ic: "logs", f: function () { return Staff.logsPage(); } },
    { k: "devices", perm: "devices", x4: "devices", inSet: "devices", t: "الأجهزة", ic: "device", f: function () { return Staff.devicesPage(); } }
  ];

  /* اسم الصفحة: طرابلس قد يكون لها اسم آخر (t4) */
  function pageName(p) { return (feat("terms4") && p.t4) || (feat("single") && p.t1) || p.t; }

  function buildNav() {
    var nav = document.getElementById("nav");
    var h = "";
    PAGES.forEach(function (p, i) {
      if (p.g) {
        /* عنوان مجموعة لا صفحة مسموحة تحته لا يظهر */
        var any = false;
        for (var j = i + 1; j < PAGES.length && !PAGES[j].g; j++) if (pageOk(PAGES[j]) && !PAGES[j].inSet) any = true;
        if (any) h += '<div class="group-label">' + esc(p.g) + "</div>";
        return;
      }
      if (!pageOk(p) || p.inSet) return;
      h += '<button class="nav-item" data-k="' + p.k + '" onclick="location.hash=\'#/' + p.k + '\'">' +
        icon(p.ic, 19) + "<span>" + esc(pageName(p)) + "</span>" +
        (p.badge ? '<span class="count" data-lowcount hidden></span>' : "") +
        (p.badge2 ? '<span class="count bad" data-reqcount hidden title="عمليات تحويل مطلوبة"></span>' : "") +
        (p.badge3 ? '<span class="count" data-conscount hidden></span>' : "") +
        (p.badge4 ? '<span class="count" data-stalecount hidden></span>' : "") +
        (p.badge5 ? '<span class="count bad" data-lblcount hidden></span>' : "") +
        (p.badge6 ? '<span class="count rs" data-restockcount hidden title="تحتاج نقلاً من المخزن إلى الرفوف"></span>' : "") +
        "</button>";
    });
    nav.innerHTML = h;
    wireNavTips(nav);
    fitRail();
    fitRailSoon();
    watchRail();
  }

  /* ---------- الشريط الجانبي يتّسع لكل تبويباته ----------
     طرابلس 17 تبويباً: على شاشة قصيرة (768) كان باقيها تحت الحافة، يُنزل له بعجلة الماوس بلا
     أي علامة (شريط التمرير مخفي). الآن: إن لم تكفِ المساحة تُضغط الأزرار والفواصل والشعار بقدر
     الحاجة فقط (حتى 30 بكسل للزر)، والتصميم كما هو تماماً على الشاشة التي تكفي. وإن لم يكفِ
     الضغط (شاشة قصيرة جداً، أو حجم واجهة كبير): يبقى التمرير ومعه سهم «في الأسفل بقية» */
  var railT = null;
  /* كم يزيد ما في الشريط عن المساحة الظاهرة (من آخر تبويب، لا من scrollHeight: الكبسولة المنزلقة
     تتحرّك بتحويل فتزيده وهماً) */
  function navOver(nav) {
    var items = nav.querySelectorAll(".nav-item"), last = items[items.length - 1];
    if (!last) return 0;
    return last.offsetTop + last.offsetHeight + (parseFloat(getComputedStyle(nav).paddingBottom) || 0) - nav.clientHeight;
  }
  function fitRail() {
    var rail = document.getElementById("rail"), nav = document.getElementById("nav");
    if (!rail || !nav) return;
    rail.classList.remove("fit", "fit-s");
    ["--nav-h", "--nav-gap", "--nav-sep"].forEach(function (k) { rail.style.removeProperty(k); });
    var items = nav.querySelectorAll(".nav-item"), seps = nav.querySelectorAll(".group-label");
    if (items.length && navOver(nav) > 1) {
      var was = items[0].getBoundingClientRect().height || 34;
      rail.classList.add("fit");                      // الشعار والذيل أصغر: مساحة التبويبات تكبر
      var cs = getComputedStyle(nav);
      var avail = nav.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var gap = 2, sep = 4;
      var h = Math.floor((avail - seps.length * (1 + sep * 2)) / items.length) - gap;
      /* شاشة قصيرة (720) وتبويبات كثيرة (طرابلس 18): مسافات أضيق قبل أن ينزل الزر عن 30 */
      if (h < 30) { gap = 1; sep = 2; h = Math.floor((avail - seps.length * (1 + sep * 2)) / items.length) - gap; }
      h = Math.max(30, Math.min(h, Math.floor(was)));
      rail.style.setProperty("--nav-gap", gap + "px");
      rail.style.setProperty("--nav-sep", sep + "px");
      rail.style.setProperty("--nav-h", h + "px");
      /* بقي بكسل أو اثنان من التقريب: ينقص الزر حتى يكفي (ولا ينزل عن 30) */
      for (var k = 0; k < 6 && h > 30 && navOver(nav) > 1; k++) {
        h--;
        rail.style.setProperty("--nav-h", h + "px");
      }
      if (h < 40) rail.classList.add("fit-s");
    }
    railMore();
    if (typeof moveGlider === "function") { try { moveGlider(); } catch (e) { } }
  }
  function fitRailSoon() { clearTimeout(railT); railT = setTimeout(fitRail, 120); }
  /* الذيل (حالة الحفظ والإصدار) يتغيّر طوله بعد الرسم: «جارٍ الحفظ…» سطران، والإصدار يصل من
     البرنامج بعد لحظة. تغيّر طوله = يُعاد الحساب، وإلا دُفع الذيل تحت حافة الشاشة */
  var railObs = null;
  function watchRail() {
    if (railObs || typeof ResizeObserver === "undefined") return;
    var foot = document.querySelector("#rail .rail-foot"), rail = document.getElementById("rail");
    if (!foot || !rail) return;
    var last = "";
    railObs = new ResizeObserver(function () {
      var k = Math.round(foot.offsetHeight) + "|" + Math.round(rail.clientHeight);
      if (k === last) return;
      last = k;
      fitRailSoon();
    });
    railObs.observe(foot);
    railObs.observe(rail);
  }
  function railMore() {
    var rail = document.getElementById("rail"), nav = document.getElementById("nav");
    if (!rail || !nav) return;
    var extra = navOver(nav), over = extra > 1;
    var down = over && nav.scrollTop < extra - 2;
    rail.classList.toggle("more-down", down);
    rail.classList.toggle("more-up", over && nav.scrollTop > 2);
    var b = document.getElementById("navMore");
    if (down && !b) {
      b = document.createElement("button");
      b.id = "navMore"; b.type = "button"; b.title = "باقي التبويبات";
      b.setAttribute("aria-label", "باقي التبويبات");
      b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
      b.onclick = function () { nav.scrollBy({ top: Math.round(nav.clientHeight * 0.7), behavior: "smooth" }); };
      rail.appendChild(b);
    }
    if (b) {
      b.hidden = !down;
      var foot = rail.querySelector(".rail-foot");
      b.style.bottom = ((foot ? foot.offsetHeight : 0) + 4) + "px";
    }
    if (!nav.__more) { nav.__more = true; nav.addEventListener("scroll", railMore); }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("resize", fitRailSoon);
    window.addEventListener("load", fitRailSoon);
  }

  /* ---------- تلميح اسم الصفحة ----------
     الشريط الجانبي أيقونات فقط (أسلوب V5). اسم كل صفحة يظهر في كبسولة
     سوداء بجانب الأيقونة عند المرور أو التركيز بلوحة المفاتيح. الكبسولة
     عنصر ثابت خارج الشريط، فلا يقصّها تمرير الشريط ولا حوافّه. */
  var navTip = null;
  function wireNavTips(nav) {
    if (!nav || nav.__tips) return;
    nav.__tips = true;
    function show(btn) {
      var lbl = btn && btn.querySelector("span:not(.count)");
      if (!lbl) return;
      if (!navTip) {
        navTip = document.createElement("div");
        navTip.className = "nav-tip";
        document.body.appendChild(navTip);
      }
      navTip.textContent = lbl.textContent;
      var r = btn.getBoundingClientRect();
      navTip.style.top = Math.round(r.top + r.height / 2) + "px";
      navTip.style.left = "0px";
      navTip.classList.add("on");
      var w = navTip.offsetWidth;
      // الشريط يمين الشاشة ⇦ التلميح يساره؛ ولو انقلب الاتجاه فيمينه
      var x = r.left > window.innerWidth / 2 ? r.left - w - 12 : r.right + 12;
      navTip.style.left = Math.round(x) + "px";
    }
    function hide() { if (navTip) navTip.classList.remove("on"); }
    nav.addEventListener("mouseover", function (e) {
      var b = e.target.closest && e.target.closest(".nav-item");
      if (b) show(b); else hide();
    });
    nav.addEventListener("mouseleave", hide);
    nav.addEventListener("focusin", function (e) {
      var b = e.target.closest && e.target.closest(".nav-item");
      if (b) show(b);
    });
    nav.addEventListener("focusout", hide);
    nav.addEventListener("click", hide);
    nav.addEventListener("scroll", hide);
  }

  /* ---------- الأرقام تعدّ صعوداً ----------
     عند فتح اللوحة تعدّ أرقام البطاقات من الصفر إلى قيمتها في أقل من
     نصف ثانية، وتنتهي بالنص الأصلي حرفاً بحرف. لا تعمل لمن ضبط جهازه
     على تقليل الحركة. */
  function reducedMotion() {
    try { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
    catch (e) { return false; }
  }
  function countUp(root) {
    if (!root || reducedMotion()) return;
    var els = root.querySelectorAll(".stat .val");
    Array.prototype.forEach.call(els, function (el) {
      var final = el.textContent;
      var m = /^\s*(-?)([\d,]+(?:\.(\d+))?)\s*$/.exec(final);
      if (!m) return;
      var target = parseFloat(m[2].replace(/,/g, "")) * (m[1] ? -1 : 1);
      if (!target) return;
      var dec = m[3] ? m[3].length : 0, t0 = null, DUR = 420;
      function frame(ts) {
        if (!el.isConnected) return;
        if (t0 === null) t0 = ts;
        var k = Math.min((ts - t0) / DUR, 1);
        var e = 1 - Math.pow(1 - k, 3);                 // تباطؤ عند الوصول
        if (k < 1) { el.textContent = (target * e).toFixed(dec); requestAnimationFrame(frame); }
        else el.textContent = final;                    // النص الأصلي بالضبط
      }
      el.textContent = (0).toFixed(dec);
      requestAnimationFrame(frame);
    });
  }

  /* ---------- علامة ✓ بعد إتمام البيع ----------
     تظهر وسط الشاشة لحظة وتختفي وحدها. لا تلتقط الفأرة ولا لوحة المفاتيح،
     فالكاشير يمسح الكتاب التالي فوراً كأنها غير موجودة. */
  function celebrate(title, sub) {
    var old = document.querySelector(".done-pop");
    if (old) old.parentNode.removeChild(old);
    var el = document.createElement("div");
    el.className = "done-pop";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<div class="dp-card"><svg class="dp-check" viewBox="0 0 52 52">' +
      '<circle class="dp-c" cx="26" cy="26" r="23"/><path class="dp-t" d="M15 27l7.5 7.5L37.5 19"/></svg>' +
      '<div class="dp-title">' + esc(title || "") + "</div>" +
      (sub ? '<div class="dp-sub num">' + esc(sub) + "</div>" : "") + "</div>";
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add("out"); }, reducedMotion() ? 700 : 1050);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, reducedMotion() ? 900 : 1400);
  }

  /* ============================================================
     المظهر 2.2 — حركات من الفيديوهات التي أرسلها صاحب المحل
     كلها شكلٌ فقط: لا تغيّر ما يفعله أي زر، ولا تؤخّره لحظة، ولا تلمس
     البيانات. ولا تعمل لمن ضبط جهازه على تقليل الحركة.
     ============================================================ */

  /* (1) كبسولة تنزلق في الشريط إلى الصفحة المفتوحة (Navigation Tabs V5).
     كانت الصفحة المفتوحة تُلوَّن فجأة؛ الآن تنتقل الكبسولة إليها. */
  function moveGlider() {
    var nav = document.getElementById("nav");
    if (!nav) return;
    var g = nav.querySelector(".nav-glider");
    if (!g) {
      g = document.createElement("div");
      g.className = "nav-glider";
      g.setAttribute("aria-hidden", "true");
      nav.insertBefore(g, nav.firstChild);
    }
    var on = nav.querySelector(".nav-item.on");
    if (!on || !on.offsetHeight) { g.classList.remove("show"); return; }
    g.style.height = on.offsetHeight + "px";
    g.style.width = on.offsetWidth + "px";
    g.style.transform = "translate(" + on.offsetLeft + "px," + on.offsetTop + "px)";
    if (!g.classList.contains("show")) {
      g.classList.add("show");
      void g.offsetWidth;                       // أول ظهور بلا انزلاق
    }
    g.classList.add("ready");
  }
  if (typeof window !== "undefined") {
    window.addEventListener("resize", function () { moveGlider(); });
  }

  var lastPt = null, segFrom = null;
  if (typeof document !== "undefined") {
    document.addEventListener("pointerdown", function (e) {
      lastPt = { x: e.clientX, y: e.clientY, t: Date.now() };
      /* (2) المفاتيح المقسّمة: تُحفظ مكان الخيار الحالي قبل الضغط لتنزلق
         الكبسولة منه إلى الخيار الجديد بعد أن تُرسم الصفحة. */
      segFrom = null;
      var b = e.target.closest && e.target.closest(".seg button");
      if (!b || b.classList.contains("on") || reducedMotion()) return;
      var seg = b.parentNode, on = seg.querySelector("button.on");
      if (!on) return;
      var sr = seg.getBoundingClientRect(), r = on.getBoundingClientRect();
      segFrom = { i: Array.prototype.indexOf.call(document.querySelectorAll(".seg"), seg),
        x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height };
    }, true);
    document.addEventListener("click", function (e) {
      var bb = e.target.closest && e.target.closest(".bin-btn");
      if (bb) eatLabel(bb);
      /* ✕ في سطر السلة: السطر ينسحب أولاً ثم يُحذف (خُمس ثانية) */
      var xb = e.target.closest && e.target.closest(".cart-line > .x");
      if (xb && typeof Sales !== "undefined") {
        var line = xb.parentNode;
        e.stopPropagation();
        if (line.classList.contains("leaving")) return;   // ضغطتان سريعتان لا تحذفان سطرين
        line.classList.add("leaving");
        setTimeout(function () { Sales.delLine(+line.getAttribute("data-i")); }, reducedMotion() ? 0 : 190);
        return;
      }
      if (!segFrom) return;
      var f = segFrom;
      segFrom = null;
      setTimeout(function () { glideSeg(f); }, 0);
    }, true);
  }
  function glideSeg(f) {
    var seg = document.querySelectorAll(".seg")[f.i];
    var on = seg && seg.querySelector("button.on");
    if (!on) return;
    var sr = seg.getBoundingClientRect(), r = on.getBoundingClientRect();
    var x = r.left - sr.left, y = r.top - sr.top;
    if (Math.abs(x - f.x) < 2 && Math.abs(y - f.y) < 2) return;
    var old = seg.querySelector(".seg-ghost");
    if (old) old.parentNode.removeChild(old);
    var gh = document.createElement("span");
    gh.className = "seg-ghost";
    gh.setAttribute("aria-hidden", "true");
    var bl = seg.clientLeft, bt = seg.clientTop;          // الإطار لا يُحسب في الإزاحة
    gh.style.cssText = "width:" + f.w + "px;height:" + f.h + "px;transform:translate(" + (f.x - bl) + "px," + (f.y - bt) + "px)";
    seg.appendChild(gh);
    on.classList.add("seg-landing");
    void gh.offsetWidth;
    gh.style.width = r.width + "px";
    gh.style.height = r.height + "px";
    gh.style.transform = "translate(" + (x - bl) + "px," + (y - bt) + "px)";
    setTimeout(function () {
      on.classList.remove("seg-landing");
      if (gh.parentNode) gh.parentNode.removeChild(gh);
    }, 340);
  }

  /* (3) زر «حذف»: سلة يُفتح غطاؤها فتبتلع الكلمة (The Bin Eats The Label).
     الحركة تبدأ مع الضغط نفسه ولا تنتظر؛ نافذة التأكيد تفتح كما كانت. */
  var BIN_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<g class="bin-lid"><path d="M3.5 6.5h17"/><path d="M9.5 6.3V4.6c0-.6.5-1.1 1.1-1.1h2.8c.6 0 1.1.5 1.1 1.1v1.7"/></g>' +
    '<path d="M5.8 9l.9 10.3c.1 1 .9 1.7 1.9 1.7h6.8c1 0 1.8-.7 1.9-1.7L18.2 9"/><path d="M10 12v5.5M14 12v5.5"/></svg>';
  function binButtons(root) {
    if (!root || !root.querySelectorAll) return;
    var l = root.matches && root.matches("button.btn") ? [root] : root.querySelectorAll("button.btn");
    for (var i = 0; i < l.length; i++) {
      var b = l[i];
      if (b.__bin || b.children.length || b.textContent.trim() !== "حذف") continue;
      b.__bin = true;
      b.classList.add("bin-btn");
      b.innerHTML = '<span class="bin" aria-hidden="true">' + BIN_SVG + '</span><span class="bin-lbl">حذف</span>';
    }
  }
  var binAt = 0;
  function eatLabel(b) {
    if (reducedMotion()) return;
    binAt = Date.now();
    b.classList.remove("eat");
    void b.offsetWidth;
    b.classList.add("eat");
    clearTimeout(b.__eat);
    b.__eat = setTimeout(function () { b.classList.remove("eat"); }, 1100);
  }

  /* (4) النافذة تنمو من مكان الضغطة نفسه كما تنفتح بطاقة «Flow».
     من لوحة المفاتيح (بلا ضغطة قريبة) تنفتح من وسطها كالعادة. */
  function morphFrom(m) {
    if (!m || reducedMotion()) return;
    /* نافذة تأكيد الحذف: لا تنمو فوق السلة، والتغبيش يتأخّر قليلاً
       فتُرى السلة وهي تبتلع الكلمة خلف النافذة. */
    if (Date.now() - binAt < 400) { m.parentNode.classList.add("after-bin"); return; }
    if (!lastPt || Date.now() - lastPt.t > 1500) return;
    var r = m.getBoundingClientRect();
    if (!r.width) return;
    var ox = Math.max(-r.width, Math.min(r.width * 2, lastPt.x - r.left));
    var oy = Math.max(-r.height, Math.min(r.height * 2, lastPt.y - r.top));
    m.style.transformOrigin = Math.round(ox) + "px " + Math.round(oy) + "px";
    m.classList.add("morph");
  }

  function branchLabel() {
    if (feat("single")) return "";           // مكتبة واحدة: لا «منظومة رقم…» ولا «فرع…»
    var b = S.branch;
    var city = hasBadChars(b.city) ? "" : (b.city || "");
    if (num(b.no) > 0) return "منظومة رقم " + num(b.no) + (city ? " (" + city + ")" : "");
    if (b.label && !hasBadChars(b.label)) return b.label;
    return city ? "فرع " + city : "";
  }

  /* شارة كبيرة تميّز المنظومة عن الأخرى — تظهر في كل الصفحات */
  function paintBranchTag() {
    var host = document.getElementById("branchTag");
    if (!host) return;
    var lbl = branchLabel();
    if (!lbl) { host.innerHTML = ""; host.className = "branch-tag"; document.body.classList.remove("br-two"); return; }
    var which = (num(S.branch.no) === 2 || /tripoli/i.test(S.branch.id)) ? "two" : "one";
    host.className = "branch-tag " + which;
    host.textContent = lbl;
    document.body.classList.toggle("br-two", which === "two");
  }

  var THEMES = [
    { k: "green", t: "أخضر", c: "#0E6E62" },
    { k: "blue", t: "أزرق", c: "#1D5F8A" },
    { k: "violet", t: "بنفسجي", c: "#6B4593" },
    { k: "wine", t: "نبيذي", c: "#8C2F39" },
    { k: "amber", t: "برتقالي", c: "#B26B10" },
    { k: "teal", t: "فيروزي", c: "#0F6B75" },
    { k: "slate", t: "رمادي", c: "#3D4A57" },
    { k: "indigo", t: "نيلي", c: "#4F46E5" },
    { k: "coral", t: "مرجاني", c: "#E0644C" }
  ];

  function applyTheme() {
    var th = (S && S.meta && S.meta.theme) ? S.meta.theme : "green";
    var b = document.body;
    THEMES.forEach(function (t2) { b.classList.remove("th-" + t2.k); });
    b.classList.add("th-" + th);
  }

  function applyUiSize() {
    var sz = (S && S.meta && S.meta.uiSize) ? S.meta.uiSize : "lg";
    var b = document.body;
    b.classList.remove("ui-xs", "ui-sm", "ui-md", "ui-lg", "ui-xl");
    b.classList.add("ui-" + sz);
    fitRailSoon();
  }

  /* ختم النسخة في أسفل الشريط: الإصدار وتاريخ البناء.
     كانت كل النسخ تقول «v2.0» فلا يُعرف أي ملف يعمل. */
  function paintVersion() {
    var e = document.getElementById("ver");
    if (!e) return;
    apiJson("/api/info").then(function (d) {
      if (!d || !d.ok) return;
      var v = "v" + (d.version || "?");
      /* التاريخ في جزء وحده: الشريط المضغوط يخفيه (يبقى في التلميح) فيقصر الذيل سطراً */
      e.innerHTML = '<span class="v-num">' + esc(v) + "</span>" + (d.build ? '<span class="v-build"> · ' + esc(d.build) + "</span>" : "");
      e.title = "الإصدار " + (d.version || "?") +
        (d.build ? "\nتاريخ البناء: " + d.build : "") +
        "\nمجلد البيانات: " + (d.dataDir || "");
      fitRailSoon();                         // الذيل تغيّر طوله: التبويبات تُحسب من جديد
    }).catch(function () { });
  }

  /* شارات القائمة التي تُعدّ من الأصناف كلها (التنبيهات، الراكدة، اللاصقات، «انقل للرفوف»): كانت أربعة
     مرورات على كل الأصناف مع كل تنقل. الآن مرور واحد، ويبقى العدّ ما لم يُطلب حفظ ولم تُستبدل البيانات
     ولم يتغيّر اليوم. وبعد كل حفظ يُطلب تُحدَّث الشارات (badgesSoon): شاشة رُسمت قبل أن يُطلب الحفظ لا
     تبقى شارتها على القديم */
  var badgeMemo = { s: null, edits: -1, day: "", n: null };
  function itemBadges() {
    var day = today();
    if (badgeMemo.n && badgeMemo.s === S && badgeMemo.edits === x3.edits && badgeMemo.day === day) return badgeMemo.n;
    var n = { low: 0, stale: 0, labels: 0, restock: 0 }, isStale = null, needs = null;
    try { if (typeof Stale !== "undefined" && Stale.counter) isStale = Stale.counter(); } catch (e) { isStale = null; }
    if (typeof Labels !== "undefined" && Labels.needsLabel) needs = Labels.needsLabel;
    eachItem(function (it, type) {
      if (alertState(it) !== "ok") n.low++;
      var st = storeQty(it);
      if (st && shelfQty(it) <= num(it.min)) n.restock++;
      if (isStale) { try { if (isStale(it, type)) n.stale++; } catch (e) { isStale = null; n.stale = 0; } }
      if (needs) { try { if (needs(it)) n.labels++; } catch (e) { needs = null; n.labels = 0; } }
    });
    badgeMemo = { s: S, edits: x3.edits, day: day, n: n };
    return n;
  }

  var badgesTimer = null;
  function badgesSoon() {
    if (badgesTimer) return;
    badgesTimer = setTimeout(function () {
      badgesTimer = null;
      try { if (document.getElementById("brandName")) refreshBadges(); } catch (e) { }
    }, 0);
  }

  function refreshBadges() {
    var counts = itemBadges();
    var n = counts.low;
    document.querySelectorAll("[data-lowcount]").forEach(function (e) {
      if (n > 0) { e.hidden = false; e.textContent = n; } else e.hidden = true;
    });
    document.getElementById("brandName").textContent = S.meta.shopName || "المكتبة والقرطاسية";
    var sub = document.querySelector(".brand .sub");
    if (sub) sub.textContent = branchLabel() || "نظام بيع ومخزون — يعمل بدون إنترنت";
    paintBranchTag();
    try {
      var bl = branchLabel();
      document.title = (bl ? bl + " — " : "") + (EDITION === "tripoli" ? "منظومة طرابلس" : EDITION === "khwarizm" ? "منظومة خوارزم للمكاتب" : "منظومة المكتبة والقرطاسية");
    } catch (e) { }
    var consN = (typeof Consign !== "undefined") ? Consign.activeCount() : 0;
    document.querySelectorAll("[data-conscount]").forEach(function (e) {
      if (consN > 0) { e.hidden = false; e.textContent = consN; } else e.hidden = true;
    });
    var pend = (typeof Stock !== "undefined") ? Stock.pendingCount() : 0;
    document.querySelectorAll("[data-reqcount]").forEach(function (e) {
      if (pend > 0) { e.hidden = false; e.textContent = pend; } else e.hidden = true;
    });
    var staleN = counts.stale;
    document.querySelectorAll("[data-stalecount]").forEach(function (e) {
      if (staleN > 0) { e.hidden = false; e.textContent = staleN; } else e.hidden = true;
    });
    var lblN = counts.labels;
    document.querySelectorAll("[data-lblcount]").forEach(function (e) {
      if (lblN > 0) { e.hidden = false; e.textContent = lblN; } else e.hidden = true;
    });
    var rsN = counts.restock;
    document.querySelectorAll("[data-restockcount]").forEach(function (e) {
      if (rsN > 0) { e.hidden = false; e.textContent = rsN; } else e.hidden = true;
    });
  }

  /* رمز الأرباح: كان مخزّناً بالنص الصريح في store.json ويُقدَّم على
     /api/load — أي موظف يفتحه في تبويب يقرأه. صار مجزّأً في النواة،
     والواجهة لا تعرفه إطلاقاً. */
  var profitOK = false;
  /* X4 بعد تفعيل الموظفين: صلاحية «الأرباح» بدل رمزها */
  function canProfit() { return (typeof Staff !== "undefined" && Staff.on()) ? Staff.can("profits") : profitOK; }
  function unlockProfit(code) {
    return apiJson("/api/profit-unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: String(code).trim() })
    }).then(function (res) {
      profitOK = !!(res && res.ok);
      return profitOK;
    }).catch(function () { return false; });
  }
  function setProfitCode(code) {
    return apiJson("/api/profit-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: String(code).trim() })
    }).catch(function () { return { ok: false }; });
  }
  function lockProfit() { profitOK = false; }

  var current = "";

  function route() {
    var k = (location.hash || "#/dash").replace("#/", "").split("?")[0];
    var page = null;
    PAGES.forEach(function (p) { if (p.k === k) page = p; });
    if (!page) { location.hash = "#/dash"; return; }
    if (page.inSet) { location.replace("#/settings?tab=" + page.inSet); return; }
    if (!pageOk(page)) {
      var first = null;
      PAGES.forEach(function (p) { if (!first && !p.g && pageOk(p)) first = p; });
      if (first && first.k !== k) { location.hash = "#/" + first.k; return; }
    }
    /* حركة دخول الصفحة عند الانتقال إليها فقط، لا مع كل ضغطة فلتر */
    var entering = k !== current;
    current = k;

    document.querySelectorAll(".nav-item").forEach(function (b) {
      b.classList.toggle("on", b.dataset.k === k);
    });
    document.getElementById("pageTitle").textContent = pageName(page);
    paintBranchTag();
    applyUiSize();
    applyTheme();

    var view = document.getElementById("view");
    view.classList.toggle("flush", k === "pos");
    view.classList.toggle("enter", entering);
    view.scrollTop = 0;
    view.innerHTML = page.f() || "";
    if (page.after) page.after();
    if (k === "pos" && Sales.afterRender) Sales.afterRender();
    if (k === "stock" && typeof Stock !== "undefined" && Stock.afterRender) Stock.afterRender();
    refreshBadges();
    moveGlider();
    busyHide();
  }

  function rerender() { route(); paintBlockBar(); }

  /* إعادة رسم الصفحة وخانة البحث ما زالت تحت يدك: يرجع المؤشر لمكانه
     ولا تقفز الصفحة لأعلاها */
  function rerenderKeep(id) {
    var el = document.getElementById(id);
    var a = el ? el.selectionStart : null, b = el ? el.selectionEnd : null;
    var vw = document.getElementById("view"), top = vw ? vw.scrollTop : 0;
    rerender();
    if (vw) vw.scrollTop = top;
    var n = document.getElementById(id);
    if (!n) return;
    n.focus();
    if (a !== null) { try { n.setSelectionRange(a, b); } catch (x) { } }
  }

  /* ---------- حقل بحث يفهم قارئ الباركود ----------

     القارئ يكتب الرمز دفعة واحدة. بلا معالجة يبقى الرمز السابق في الحقل
     فيلتصق به الجديد ولا يطابق شيئاً.

     كان التمييز بالسكون: «توقّف أكثر من 0.7 ثانية ثم كتب ⇦ امسح». فكان
     صاحب المحل يكتب اسم كتاب، ويتردّد نصف ثانية عند حرف، فيُمسح كل ما
     كتبه. التوقّف لا يميّز القارئ من الإنسان — الإنسان يتوقّف أيضاً.

     الذي يميّزهما السرعة: القارئ يكتب الحرف كل 5–30 جزءاً من الألف من
     الثانية، وأسرع كاتب على لوحة المفاتيح لا يقترب من ذلك. فلا يُمسح
     القديم إلا بدليل قاطع على القارئ:
       • Enter — القارئ يضغطه آخر كل رمز. ما يُكتب بعده بداية جديدة.
       • أو أربعة أحرف متتالية كلٌّ منها بعد سابقه بأقل من 50 جزءاً من
         الألف — لا يصنعها إلا قارئ، ولو كان مضبوطاً بلا Enter.
     كتابتك مهما أبطأت أو تردّدت لا تُمسح أبداً. */

  var SCAN_GAP = 50;      // أقصى فاصل بين حرفين من القارئ (جزء من الألف من الثانية)
  var SCAN_RUN = 4;       // أحرف سريعة متتالية تكفي للجزم بأنه قارئ

  function scanField(el, onEnter) {
    if (!el || el.__scan) return;
    el.__scan = true;
    var lastAt = 0, done = false;
    var before = null;    // نص الحقل لحظة بدء الدفعة الحالية
    var run = 0;          // أحرف الدفعة السريعة الحالية

    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        done = true;
        run = 0; before = null;
        if (onEnter) onEnter(el.value.trim(), el);
        return;
      }
      var typing = e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!typing) return;

      // بعد Enter: ما يُكتب الآن رمز أو بحث جديد
      if (done) { el.value = ""; done = false; }

      var now = Date.now();
      if (now - lastAt > SCAN_GAP) { before = el.value; run = 1; }
      else run++;
      lastAt = now;

      // دفعة لا يكتبها إلا قارئ: احذف ما كان قبلها وأبقِ الرمز الجديد وحده
      if (run === SCAN_RUN && before && el.value.indexOf(before) === 0) {
        el.value = el.value.slice(before.length);
        before = "";
      }
    });
    el.addEventListener("focus", function () { try { el.select(); } catch (x) { } });
  }

  /* ---------- الساعة ---------- */

  /* ---------- لوحة المطور (قرار 0034): رسالة صاحب المنظومة فوق، وأخطاء الواجهة توصل اللوحة ---------- */
  var panelErrN = 0;
  function panelBoot() {
    if (!feat("panel")) return;
    window.addEventListener("error", function (e) { panelErr("الواجهة", (e && e.message || "خطأ") + (e && e.filename ? " — " + String(e.filename).split("/").pop() + ":" + (e.lineno || 0) : "")); });
    window.addEventListener("unhandledrejection", function (e) { var r = e && e.reason; panelErr("الواجهة", "وعد مرفوض: " + (r && r.message || String(r || ""))); });
    paintPanelMsg();
    if (typeof Rep !== "undefined" && Rep.panelStart) Rep.panelStart();
  }
  function panelErr(src, msg) {
    if (panelErrN++ > 30) return;
    try { fetch("/api/panel/err", { method: "POST", headers: { "X-Qirtasiya": "1", "Content-Type": "application/json" }, body: JSON.stringify({ src: src, msg: String(msg).slice(0, 400) }) }).catch(function () { }); } catch (e) { }
  }
  function paintPanelMsg() {
    var m = S && S.meta && S.meta.panelMsg, el = document.getElementById("panelMsg");
    var seen = "";
    try { seen = localStorage.getItem("khw.msg") || ""; } catch (e) { }
    if (!feat("panel") || !m || !m.text || seen === String(m.mid)) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement("div");
      el.id = "panelMsg"; el.className = "panel-msg";
      document.body.appendChild(el);
    }
    var key = String(m.mid);
    if (el.getAttribute("data-mid") === key) return;
    el.setAttribute("data-mid", key);
    el.innerHTML = '<span class="pm-ic">✉</span><div class="pm-t"><b>رسالة من صاحب المنظومة</b><p>' + esc(m.text) + '</p></div><button type="button" class="btn sm">تمام</button>';
    el.querySelector("button").onclick = function () { try { localStorage.setItem("khw.msg", key); } catch (e) { } el.remove(); };
  }

  function tickClock() {
    var d = new Date();
    var p = function (x) { return (x < 10 ? "0" : "") + x; };
    var el = document.getElementById("clock");
    if (el) el.textContent = dateAr(today()) + " — " + p(d.getHours()) + ":" + p(d.getMinutes());
    paintNet();
    if (feat("panel")) paintPanelMsg();
  }

  /* ---------- منظومة خوارزم: مؤشر الإنترنت (جنب التاريخ) ----------
     المحرك يفحص الاتصال (/api/net، نتيجة كل 20 ثانية). أخضر «متصل»، أحمر «غير متصل منذ…».
     وقت الانقطاع يبقى بعد إعادة فتح الصفحة، إلا لو مرت أكثر من 5 دقائق بلا فحص (البرنامج كان مسكّر) */
  var net = { on: null, down: 0, timer: null };
  function agoAr(ms) {
    var m = Math.floor(ms / 60000);
    if (m < 1) return "أقل من دقيقة";
    if (m === 1) return "دقيقة";
    if (m === 2) return "دقيقتين";
    if (m < 60) return m + (m <= 10 ? " دقائق" : " دقيقة");
    var h = Math.floor(m / 60);
    if (h === 1) return "ساعة";
    if (h === 2) return "ساعتين";
    if (h < 24) return h + (h <= 10 ? " ساعات" : " ساعة");
    var dd = Math.floor(h / 24);
    return dd === 1 ? "يوم" : dd === 2 ? "يومين" : dd + (dd <= 10 ? " أيام" : " يوم");
  }
  function netEl() {
    var el = document.getElementById("netDot");
    if (el || !feat("net")) return el;
    var clock = document.getElementById("clock");
    if (!clock || !clock.parentNode) return null;
    el = document.createElement("div");
    el.id = "netDot";
    el.className = "net-dot";
    clock.parentNode.insertBefore(el, clock);
    return el;
  }
  function paintNet() {
    var el = document.getElementById("netDot");
    if (!feat("net")) { if (el) el.remove(); return; }
    el = netEl();
    if (!el) return;
    var cls = net.on === null ? "wait" : net.on ? "on" : "off";
    var txt = net.on === null ? "يفحص الاتصال…" : net.on ? "متصل بالإنترنت" : "غير متصل بالإنترنت منذ " + agoAr(Date.now() - net.down);
    el.className = "net-dot " + cls;
    el.innerHTML = '<i></i><span>' + esc(txt) + "</span>";
  }
  function netCheck() {
    if (!feat("net")) { paintNet(); return; }
    fetch("/api/net", { headers: { "X-Qirtasiya": "1" } }).then(function (r) { return r.json(); }).then(function (r) {
      var on = !!(r && r.online), now = Date.now();
      var st = null;
      try { st = JSON.parse(localStorage.getItem("khw.net") || "null"); } catch (e) { }
      if (on) net.down = 0;
      else if (!net.down) net.down = (st && st.down && now - (st.seen || 0) < 300000) ? st.down : now;
      net.on = on;
      try { localStorage.setItem("khw.net", JSON.stringify({ down: net.down, seen: now })); } catch (e) { }
      paintNet();
    }).catch(function () { paintNet(); });
  }
  function netStart() {
    if (!feat("net") || net.timer) return;
    netCheck();
    net.timer = setInterval(netCheck, 30000);
  }

  /* ---------- الإقلاع ---------- */

  var CITY_AR = { misrata: "مصراتة", tripoli: "طرابلس", benghazi: "بنغازي", zawiya: "الزاوية", sabha: "سبها" };

  /* النص الذي أفسده ترميز المثبّت يظهر كعلامات استفهام — نصلحه تلقائياً */
  function hasBadChars(v) {
    return /\?\?/.test(String(v || ""));
  }

  function repairBranch(s2) {
    if (!s2 || !s2.branch) return;
    var b = s2.branch;
    if (hasBadChars(b.label)) b.label = "";
    if (hasBadChars(b.city)) b.city = CITY_AR[b.id] || "";
    if (hasBadChars(b.name)) b.name = "";
    if (!b.no) {
      if (b.id === "misrata") b.no = 1;
      else if (b.id === "tripoli") b.no = 2;
    }
  }

  /* بصمة هذا الجهاز: بها تُعرف بيانات المحل إن فُتحت على جهاز آخر (الترخيص
     أُلغي، قرار 0020). أي خلل في الرد يبقي البرنامج يعمل كما هو */
  function deviceInfo() {
    return api("/api/device")
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.fp) dev.fp = d.fp; if (d && d.second) dev.second = true; })
      .catch(function () { });
  }

  function applyPreset() {
    /* منظومة خوارزم: مكتبة واحدة فرعها «shop» دائماً. ملف من منظومة قرطاسية (فرعه misrata أو tripoli)
       كان يبقي فرعه القديم: القاعدة تُربط بـ«shop» والشاشة ترفع ورقة المحل باسم آخر، فالهاتف يقول
       «فرع لم يصل بعد» (حصل في تجربة ملف مصراتة 2026-12-09) */
    if (S.branch && S.branch.id && !act.general) return Promise.resolve();
    return api("/api/preset").then(function (r) { return r.json(); }).then(function (p) {
      if (!p || !p.ok || !p.branchId) return;
      if (S.branch && S.branch.id) {
        if (act.general && S.branch.id !== p.branchId) { S.branch.id = p.branchId; save(); }
        return;
      }
      S.branch.id = p.branchId;
      if (p.branchName && !S.branch.name) S.branch.name = p.branchName;
      if (p.city && !S.branch.city && !hasBadChars(p.city)) S.branch.city = p.city;
      if (p.no && !S.branch.no) S.branch.no = num(p.no);
      if (!S.branch.city && CITY_AR[S.branch.id]) S.branch.city = CITY_AR[S.branch.id];
      repairBranch(S);   // يستنتج الرقم من رمز الفرع إن لم يصل
      save();
    }).catch(function () { });
  }

  var dev = { fp: "", second: false };

  /* ---------- جهاز المحل ----------
     ملف النسخة يحمل إعدادات الإشعارات والربط. استعادته على جهاز آخر (تجربة،
     جهاز ثانٍ، أو جهاز جديد قبل نقل المحل إليه) كانت تجعله يرسل إشعارات بيع
     حقيقية لتلفون صاحب المحل، ويرفع مخزونه للتطبيق والموقع باسم الفرع فوق
     مخزون المحل، وقد يسجّل طلبات التلفون عنده — حصل فعلاً أثناء المراجعة.
     الآن: البيانات تعرف بصمة جهاز المحل؛ على جهاز آخر يتوقف الربط والإشعارات
     ونسأل قبل تشغيلهما. */
  var outHold = false;
  function outboundOn() {
    return !!((S.sync && S.sync.url) || (S.notify && S.notify.enabled && S.notify.topic));
  }
  function homeCheck() {
    /* جهاز ثانٍ مربوط بجهاز المحل (قرار 0025): الربط والإشعارات من جهاز المحل وحده */
    if (dev.second) { outHold = true; return; }
    var fp = dev.fp || "", m = S.meta;
    if (!fp) return;
    if (!m.homeFp && !m.cloneCheck) {          // أول تشغيل بهذه النسخة على جهاز المحل
      if (outboundOn()) { m.homeFp = fp; save(); }
      return;
    }
    if (m.homeFp === fp && !m.cloneCheck) return;
    if (!outboundOn()) { m.homeFp = fp; delete m.cloneCheck; save(); return; }
    outHold = true;
    if (m.notHome === fp) return;              // أُجيب «لا» على هذا الجهاز من قبل
    modal({
      title: "بيانات المحل على جهاز آخر",
      size: "narrow",
      body: '<p style="line-height:1.9;margin-top:0">هذه البيانات فيها <b>ربط مع التلفون والموقع</b> و<b>إشعارات المبيعات</b>، ' +
        "وهي آتية من جهاز آخر. أوقفناهما هنا حتى تختار:</p>" +
        '<ul style="line-height:1.9;margin:0;padding-inline-start:20px">' +
        "<li><b>هذا جهاز المحل الآن</b> (نقلت المحل إليه): يعملان من هنا.</li>" +
        "<li><b>جهاز ثانٍ أو تجربة</b>: يبقيان موقوفين هنا، فلا تصل إشعارات وهمية ولا يُرفع مخزون هذا الجهاز للتطبيق.</li></ul>",
      cancelLabel: "جهاز ثانٍ أو تجربة",
      onClose: function () { if (outHold && S.meta.notHome !== fp) { S.meta.notHome = fp; save(); } },
      actions: [{ label: "هذا جهاز المحل الآن", kind: "primary", click: function (close) { claimHome(); close(); } }]
    });
  }
  function claimHome() {
    if (dev.second) { toast("هذا جهاز ثانٍ: جهاز المحل هو الذي يعمل منه الربط والإشعارات.", "warn"); return; }
    S.meta.homeFp = dev.fp; delete S.meta.cloneCheck; delete S.meta.notHome;
    outHold = false;
    save();
    if (typeof Stock !== "undefined") Stock.startAuto();
    toast("الربط والإشعارات تعمل الآن من هذا الجهاز.", "ok");
    rerender();
  }
  function outboundHeld() { return outHold; }
  function holdBanner() {
    if (!outHold) return "";
    if (dev.second) {
      return '<div class="row" style="gap:10px;margin-bottom:14px;padding:10px 12px;background:var(--amber-wash);border-radius:var(--r);flex-wrap:wrap">' +
        "<b>هذا جهاز ثانٍ</b>" +
        '<span class="muted small">الربط مع التلفون والإشعارات تعمل من جهاز المحل، وما تبيعه هنا يصله.</span></div>';
    }
    return '<div class="row" style="gap:10px;margin-bottom:14px;padding:10px 12px;background:var(--amber-wash);border-radius:var(--r);flex-wrap:wrap">' +
      "<b>الربط والإشعارات موقوفة على هذا الجهاز</b>" +
      '<span class="muted small">البيانات آتية من جهاز المحل — حتى لا تصل إشعارات أو مخزون من جهاز ثانٍ.</span>' +
      '<div class="spacer"></div><button class="btn sm" onclick="App.claimHome()">هذا جهاز المحل الآن</button></div>';
  }

  /* شريط ثابت أعلى الصفحة عندما تكون النافذة للعرض فقط.
     الصمت هنا كان هو المشكلة: المستخدم يعمل ولا يُحفظ شيء. */
  function paintBlockBar() {
    var host = document.getElementById("blockBar");
    if (!host) {
      host = document.createElement("div");
      host.id = "blockBar";
      document.body.insertBefore(host, document.body.firstChild);
    }
    if (!readOnly) { host.className = ""; host.innerHTML = ""; return; }
    host.className = "block-bar";
    var isCorrupt = blockReason.indexOf("تالف") >= 0;
    host.innerHTML =
      '<b>' + esc(blockReason) + "</b>" +
      '<span>' + (isCorrupt
        ? "بياناتك على الأرجح سليمة في النسخ الاحتياطية — استعد آخر نسخة."
        : "أي تعديل هنا لن يُحفظ.") + "</span>" +
      '<div class="spacer"></div>' +
      (isCorrupt
        ? '<button class="btn primary" onclick="Rep.recoverScreen()">استعادة نسخة احتياطية</button>'
        : '<button class="btn primary" onclick="App.takeOver()">تحكّم من هذه النافذة</button>');
  }

  function boot() {
    /* التفعيل أولاً: بلا تفعيل لا تُحمَّل البيانات ولا تُرسم أي صفحة */
    actCheck().then(function (go) {
      if (!go) return;
      bootApp();
      setInterval(function () { actStatus().then(function (d) { if (d && d.ok) { act = d; paintActBar(); } }); }, act.general ? 600000 : 1800000);
    });
  }

  /* في الشاشة نفسها بيانات محل (لا الافتراضي الفاضي) */
  function screenHasData() {
    return !!((S.books && S.books.length) || (S.stationery && S.stationery.length) ||
      (S.invoices && S.invoices.length) || (S.customers && S.customers.length));
  }

  function bootApp() {
    /* دور الجهاز (جهاز المحل أو جهاز ثانٍ) يُعرف قبل أول رسم: ما يُثبَّت على كل الأصناف عند
       الفتح (Stale.backfill) لا يكون من الجهاز الثاني */
    load().then(function () { return deviceInfo(); }).then(function () {
      setTimeout(warmSearch, 1200);
      buildNav();
      if (typeof Staff !== "undefined") Staff.boot();
      paintVersion();
      paintActBar();
      /* المصروفات المتكررة كل شهر تُسجَّل في يومها ولو لم تُفتح صفحتها (تدخل الإقفال والأرباح) */
      if (typeof Expenses !== "undefined") setTimeout(function () { if (!readOnly) Expenses.recur(); }, 3000);
      window.addEventListener("hashchange", route);
      tickClock(); setInterval(tickClock, 20000);
      netStart();
      panelBoot();
      /* مساعد الذكاء الاصطناعي (خوارزم وحدها، قرار 0035) */
      if (feat("ai") && typeof AI !== "undefined") AI.start();

      document.addEventListener("keydown", function (e) {
        if (e.key === "F2") { e.preventDefault(); location.hash = "#/pos"; }
        if (e.key === "Escape" && modalStack.length) {
          var top = modalStack[modalStack.length - 1];
          var x = top.querySelector("[data-x]"); if (x) x.click();
        }
      });

      /* ملف تالف: لا نطلب الملكية ولا نكتب شيئاً */
      var claimed = readOnly ? Promise.resolve(false) : claim(false);

      claimed.then(function (ok) {
        if (!ok && !readOnly) {
          block("المنظومة مفتوحة في نافذة أخرى. هذه النافذة للعرض فقط.");
        }
        paintBlockBar();

        // ترحيل رمز الأرباح من نسخة قديمة — مرة واحدة، ومن النافذة المالكة وحدها
        if (ok && pendingProfitCode) {
          var oldCode = pendingProfitCode; pendingProfitCode = "";
          setProfitCode(oldCode).then(function (res) {
            if (res && res.ok) { save(); log("ترحيل", "نُقل رمز الأرباح إلى التخزين المجزّأ"); }
            else pendingProfitCode = oldCode;   // نعيد المحاولة في الإقلاع القادم
          });
        }

        return applyPreset().then(function () {
          /* محل شغّال تخطّى «الإعداد السريع» («لاحقاً» في «أهلاً بك»): كتبه أو فواتيره في الشاشة نفسها،
             فهو مُعدّ. كانت «أهلاً بك» تطلع له كل مرة يفتح. الحفظ هنا آمن: البيانات وصلت الشاشة */
          if (!S.meta.setupDone && !readOnly && ok && screenHasData()) {
            S.meta.setupDone = true;
            save();
            log("الإعداد", "المحل فيه بيانات: «أهلاً بك» ما تطلعش بعد اليوم");
          }
          if (!S.meta.setupDone && !readOnly) {
            /* «أهلاً بك» لجهاز بلا بيانات فقط. إن وصلت الشاشةَ بياناتٌ فارغة والبرنامج عنده بيانات
               (قاعدة فيها كتب أو فواتير)، فالضغط على «ابدأ من جديد» خطر: نطلب إعادة الفتح بدلها */
            return apiJson("/api/info").then(function (inf) {
              if (inf && inf.hasData) {
                block("بيانات هذا الجهاز ما وصلتش للشاشة. سكّر البرنامج وافتحه من جديد.");
                paintBlockBar(); route();
                return;
              }
              route(); Rep.firstRun();
            }, function () { route(); Rep.firstRun(); });
          }
          else {
            route();
            if (readOnly) return;               // نافذة عرض: بلا مزامنة ولا إشعارات
            homeCheck();
            if (outHold) return;                // بيانات المحل على جهاز آخر: بلا ربط ولا إشعارات حتى يُسأل
            if (typeof Stock !== "undefined") Stock.startAuto();
            if (typeof Notify !== "undefined") {
              Notify.maybeDaily();
              setInterval(function () { Notify.maybeDaily(); }, 3600000);
            }
          }
        });
      });
    });
  }

  return {
    boot: boot, rerender: rerender, route: route,
    get S() { return S; },
    save: save, saveNow: saveNow, flushSave: flushSave,
    uid: uid, esc: esc, num: num, r3: r3, countUp: countUp, celebrate: celebrate, busy: busy, lazyMore: lazyMore, hasNumber: hasNumber, digits: digits,
    money: money, money0: money0, norm: norm, match: match, rank: rank, nearLabel: nearLabel, fold: fold, exactCount: exactCount, sugHead: sugHead,
    api: api, apiJson: apiJson, apiWrite: apiWrite, ensureWriteToken: ensureWriteToken,
    actCard: actCard, actRenew: actRenew,
    /* منظومة خوارزم: آخر يوم في الاشتراك للهواتف (لقطة المحل)، فتقفل وحدها بتاريخها لما ينتهي */
    lic: function () { return act.general && act.required ? { until: act.until || "", lockDay: act.lockDay || "", forever: !!act.forever, no: act.licNo || "", wa: waNum() } : null; },
    outboundHeld: outboundHeld, claimHome: claimHome, holdBanner: holdBanner, deviceFp: function () { return dev.fp; },
    isSecond: function () { return !!dev.second; },
    /* على الأساس الجديد (قرار 0025): النواة تعطي رقم ما رأته الشاشة مع كل تحميل */
    isX3: function () { return !!x3.rev; },
    isX4: isX4, feat: feat, devOff: devOff,
    /* خيارات المطور: الصفحات اللي تنطفي (بأسمائها) */
    devPages: function () {
      return PAGES.filter(function (p) { return p.k && !p.inSet && !DEV_FIXED[p.k] && (!p.x4 || (FEATS[edName()] || {})[p.x4]); })
        .map(function (p) { return [p.k, pageName(p)]; });
    }, netStart: netStart, netCheck: netCheck, paintPanelMsg: paintPanelMsg, panelErr: panelErr, edition: function () { return EDITION; }, can: can, allow: allow, closeTop: closeTop, rebuildNav: function () { buildNav(); refreshBadges(); }, fitRail: fitRail,
    /* للاختبار: الحفظ بالفرق */
    __snap: {
      of: snapOf, text: snapText, patch: snapPatch, apply: x3Apply,
      ready: function () { return !!(x3p.on && x3p.snap && x3p.rev === x3.rev); },
      /* القياس (bench-x3.js): نسخة سابقة كأن جهازاً آخر غيّر ما بعدها، ثم إعادة التحميل كما تجري */
      state: function (st) {
        if (!st) return { snap: x3p.snap, rev: x3.rev, gen: x3.gen };
        x3p.snap = st.snap; x3p.rev = st.rev; x3.rev = st.rev; x3.gen = st.gen; x3.stale = true;
      },
      idle: function () { return Promise.resolve(x3Idle()); }
    },
    isReadOnly: isReadOnly, readOnlyReason: readOnlyReason, takeOver: takeOver,
    retryConnect: retryConnect,
    paintBlockBar: paintBlockBar, setProfitCode: setProfitCode, scanField: scanField,
    today: today, nowStamp: nowStamp, dateAr: dateAr, log: log,
    listOf: listOf, itemName: itemName, findItem: findItem, allItems: allItems, eachItem: eachItem,
    /* يزيد مع كل حفظ يُطلب: ما حُسب من البيانات مرة يبقى صالحاً ما لم يزد (وما لم تُستبدل S نفسها) */
    edits: function () { return x3.edits; },
    stockState: stockState, alertState: alertState, alertMuted: alertMuted, stockBadge: stockBadge, lowCount: lowCount, sellPrice: sellPrice,
    storeQty: storeQty, shelfQty: shelfQty, moveStock: moveStock, receiveStock: receiveStock, restockList: restockList,
    nextCode: nextCode, locChip: locChip, locPin: locPin,
    toast: toast, modal: modal, confirm: confirm, form: form, table: table, setField: setField,
    canProfit: canProfit, unlockProfit: unlockProfit, lockProfit: lockProfit,
    paintBranchTag: paintBranchTag, branchLabel: branchLabel, applyUiSize: applyUiSize,
    icon: icon, applyTheme: applyTheme, THEMES: THEMES,
    download: download, toCsv: toCsv, parseCsv: parseCsv, pickFile: pickFile, pickBinary: pickBinary, readXlsx: readXlsx, xls: xls,
    printHtml: printHtml, printImage: printImage, refreshBadges: refreshBadges, rerenderKeep: rerenderKeep
  };
})();
