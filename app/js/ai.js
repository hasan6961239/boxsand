/* ============================================================
   ai.js — «مساعد خوارزم»: دائرة في كل الصفحات تفتح محادثة (قرار 0035)
   ------------------------------------------------------------
   منظومة خوارزم وحدها (feat("ai")). الذكاء يجاوب عن المنظومة وشغل المكتبة بس.
   الأرقام كلها من بيانات المحل نفسها: الذكاء يطلب أداة (بحث صنف، مبيعات فترة…)،
   الشاشة تنفّذها هنا وترجع النتيجة، والذكاء يرتّب الجواب. ما يغيّرش أي بيانات.
   الطريق: الشاشة ← المحرك (/api/ai، مختوم بختم التراخيص) ← لوحة المطور ← شركة الذكاء.
   التشغيل والإطفاء لكل مكتبة من لوحة المطور أو من خيارات المطور؛ وصاحب المكتبة يقدر
   يخفي الدائرة من الإعدادات (S.meta.aiHide). الصلاحيات نفسها: موظف بلا «الأرباح»
   ما يشوفش الربح، وبلا «الزبائن والديون» ما يشوفش الديون.
   ============================================================ */
var AI = (function () {
  "use strict";
  function S() { return App.S; }
  var st = { on: false, cap: 0, used: 0, known: false };
  var hist = [];      // ما يمشي للذكاء: {role:"user",text} | {role:"assistant",prov,raw,text,calls} | {role:"tool",results}
  var view = [];      // ما يبان: {who:"me"|"ai"|"err", text}
  var isOpen = false, busy = false, timer = 0;
  var MAX_ROUNDS = 8;

  /* ---------- الحالة ---------- */
  function shown() {
    return App.feat("ai") && st.on && !!S() && !!S().meta && !S().meta.aiHide && !!document.getElementById("view");
  }
  function refresh() {
    return App.apiJson("/api/ai/status").then(function (r) {
      if (r && r.ok) setState(r);
    }).catch(function () { });
  }
  function setState(r) {
    if (!r) return;
    st.on = !!r.on; st.cap = App.num(r.cap); st.used = App.num(r.used); st.known = true;
    paint();
  }
  function start() {
    if (!App.feat("ai") || timer) return;
    refresh();
    timer = setInterval(function () { refresh(); paint(); }, 60000);
    try { var v = JSON.parse(sessionStorage.getItem("khw.ai") || "null"); if (v && v.h && v.v) { hist = v.h; view = v.v; } } catch (e) { }
  }
  function keep() {
    try { sessionStorage.setItem("khw.ai", JSON.stringify({ h: hist.slice(-40), v: view.slice(-60) })); } catch (e) { }
  }

  /* ---------- الدائرة والنافذة ---------- */
  var ICON = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/><path d="M5 16l.6 1.4L7 18l-1.4.6L5 20l-.6-1.4L3 18l1.4-.6z"/></svg>';
  function paint() {
    var btn = document.getElementById("aiBtn"), box = document.getElementById("aiBox");
    if (!shown()) {
      if (btn) btn.remove();
      if (box) box.remove();
      isOpen = false;
      return;
    }
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "aiBtn"; btn.className = "ai-btn"; btn.type = "button";
      btn.title = "مساعد خوارزم — اسألني عن المنظومة وشغلك";
      btn.setAttribute("aria-label", "مساعد خوارزم");
      btn.innerHTML = ICON;
      btn.onclick = function () { toggle(); };
      document.body.appendChild(btn);
    }
    btn.classList.toggle("on", isOpen);
    if (isOpen && !box) {
      box = document.createElement("div");
      box.id = "aiBox"; box.className = "ai-box";
      box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "مساعد خوارزم");
      box.innerHTML =
        '<div class="ai-head"><b>مساعد خوارزم</b><span class="ai-left" id="aiLeft"></span><span class="spacer"></span>' +
        '<button type="button" class="ai-x" title="محادثة جديدة" onclick="AI.clear()">محادثة جديدة</button>' +
        '<button type="button" class="ai-x" title="سكّر" aria-label="سكّر" onclick="AI.toggle(false)">✕</button></div>' +
        '<div class="ai-msgs" id="aiMsgs"></div>' +
        '<div class="ai-foot"><textarea id="aiIn" rows="1" placeholder="اكتب سؤالك عن المنظومة أو شغلك…" ' +
        'onkeydown="if(event.key===\'Enter\'&&!event.shiftKey){event.preventDefault();AI.send();}"></textarea>' +
        '<button type="button" class="btn primary" id="aiSend" onclick="AI.send()">ابعت</button></div>';
      document.body.appendChild(box);
      setTimeout(function () { var i = document.getElementById("aiIn"); if (i) i.focus(); }, 30);
    }
    if (!isOpen && box) box.remove();
    if (isOpen) paintMsgs();
  }
  function toggle(v) {
    isOpen = v === undefined ? !isOpen : !!v;
    if (isOpen) refresh();
    paint();
  }
  var EXAMPLES = ["كم كمية كتاب … عندي؟", "كم بعت اليوم؟", "كم ربحت الشهر هذا؟", "شن الكتب اللي خلصت؟", "كيف نضيف كتاب جديد؟"];
  function paintMsgs() {
    var m = document.getElementById("aiMsgs");
    if (!m) return;
    var left = document.getElementById("aiLeft");
    if (left) left.textContent = st.cap > 0 ? "باقي اليوم " + Math.max(0, st.cap - st.used) + " من " + st.cap : "";
    var h = "";
    if (!view.length) {
      h += '<div class="ai-hello"><b>مرحبا! أنا مساعد المنظومة.</b><br>اسألني عن الكتب والكميات والمبيعات والزبائن والديون والأرباح، أو كيف تعمل أي حاجة في المنظومة.' +
        '<div class="ai-ex">' + EXAMPLES.map(function (e) {
          return '<button type="button" onclick="AI.example(this.textContent)">' + App.esc(e) + "</button>";
        }).join("") + "</div></div>";
    }
    view.forEach(function (x) {
      h += '<div class="ai-m ' + x.who + '">' + (x.who === "ai" ? fmt(x.text) : App.esc(x.text).replace(/\n/g, "<br>")) + "</div>";
    });
    if (busy) h += '<div class="ai-m ai wait"><span></span><span></span><span></span></div>';
    m.innerHTML = h;
    m.scrollTop = m.scrollHeight;
    var b = document.getElementById("aiSend"); if (b) b.disabled = busy;
  }
  function example(t) {
    var i = document.getElementById("aiIn");
    if (!i) return;
    i.value = t.replace("…", "").replace(/\s+/g, " ");
    i.focus();
  }
  function clear() {
    if (busy) return;
    hist = []; view = []; keep(); paintMsgs();
  }

  /* نص الذكاء: هروب أولاً، ثم عريض وقوائم وجداول بسيطة */
  function fmt(t) {
    var lines = String(t || "").split("\n"), out = [], list = null, table = null;
    function flush() {
      if (list) { out.push("<" + list.t + ">" + list.items.join("") + "</" + list.t + ">"); list = null; }
      if (table) {
        var rows = table.filter(function (r) { return !/^\s*\|?\s*:?-{2,}/.test(r); });
        out.push('<table class="ai-t">' + rows.map(function (r, i) {
          var cells = r.replace(/^\s*\||\|\s*$/g, "").split("|");
          return "<tr>" + cells.map(function (c) { return (i ? "<td>" : "<th>") + inline(c.trim()) + (i ? "</td>" : "</th>"); }).join("") + "</tr>";
        }).join("") + "</table>");
        table = null;
      }
    }
    function inline(s) { return App.esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>"); }
    lines.forEach(function (ln) {
      var m;
      if (/^\s*\|.*\|\s*$/.test(ln)) { if (list) flush(); (table = table || []).push(ln); return; }
      if (table) flush();
      if ((m = /^\s*[-•*]\s+(.*)$/.exec(ln))) { if (!list || list.t !== "ul") { flush(); list = { t: "ul", items: [] }; } list.items.push("<li>" + inline(m[1]) + "</li>"); return; }
      if ((m = /^\s*\d+[.)-]\s+(.*)$/.exec(ln))) { if (!list || list.t !== "ol") { flush(); list = { t: "ol", items: [] }; } list.items.push("<li>" + inline(m[1]) + "</li>"); return; }
      flush();
      var hm = /^\s*#{1,4}\s+(.*)$/.exec(ln);
      out.push(hm ? "<b>" + inline(hm[1]) + "</b><br>" : (ln.trim() ? inline(ln) + "<br>" : "<br>"));
    });
    flush();
    return out.join("").replace(/(<br>){3,}/g, "<br><br>").replace(/^(<br>)+|(<br>)+$/g, "");
  }

  /* ---------- المحادثة ---------- */
  function trimmed() {
    /* آخر 24 خطوة تقريباً، والبداية دائماً سؤال من المستخدم (ما نقطعوش بين طلب أداة ونتيجتها) */
    var h = hist.slice(-24);
    while (h.length && !(h[0].role === "user")) h.shift();
    return h;
  }
  function ctx() {
    var u = "";
    try { if (typeof Staff !== "undefined" && Staff.current) { var me = Staff.current(); u = me ? (me.name || "") : ""; } } catch (e) { }
    return { shop: String(S().meta.shopName || "").slice(0, 80), user: String(u).slice(0, 80), today: App.today(), currency: S().meta.currency || "د.ل" };
  }
  function send() {
    var i = document.getElementById("aiIn");
    if (!i || busy) return;
    var q = i.value.trim();
    if (!q) return;
    if (q.length > 1500) q = q.slice(0, 1500);
    i.value = "";
    if (navigator.onLine === false) { view.push({ who: "me", text: q }, { who: "err", text: "المساعد يحتاج إنترنت — ما فيش اتصال توّا." }); paintMsgs(); return; }
    view.push({ who: "me", text: q });
    hist.push({ role: "user", text: q });
    busy = true; paintMsgs(); keep();
    round(0);
  }
  function done(text, who) {
    busy = false;
    if (text) view.push({ who: who || "ai", text: text });
    keep(); paintMsgs();
  }
  function round(n) {
    if (n >= MAX_ROUNDS) {
      hist.push({ role: "assistant", prov: "", raw: null, text: "ما قدرتش نكمّل الجواب.", calls: [] });
      return done("ما قدرتش نكمّل الجواب — جرّب تسأل بطريقة أبسط.", "err");
    }
    App.apiJson("/api/ai", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgs: trimmed(), tools: TOOLS, ctx: ctx() })
    }).then(function (r) {
      if (r && (r.cap !== undefined)) { st.cap = App.num(r.cap); st.used = App.num(r.used); }
      if (!r || !r.ok) {
        /* السؤال اللي ما تجاوبش يطلع من المحادثة، حتى ما يتلخبطش اللي بعده */
        if (n === 0) hist.pop();
        else hist.push({ role: "assistant", prov: "", raw: null, text: "(انقطع الجواب)", calls: [] });
        if (r && r.off) { st.on = false; done("", ""); App.toast(r.error || "المساعد مطفي في هذه المكتبة."); paint(); return; }
        return done((r && r.error) || "المساعد مش متاح توّا — جرّب بعد شوية.", "err");
      }
      var t = r.turn || {};
      var calls = Array.isArray(t.calls) ? t.calls.slice(0, 8) : [];
      hist.push({ role: "assistant", prov: t.prov || "", raw: t.raw === undefined ? null : t.raw, text: String(t.text || ""), calls: calls });
      if (!calls.length) return done(String(t.text || "").trim() || "…");
      var results = calls.map(function (c) {
        var out;
        try { out = run(c.name, c.args || {}); } catch (e) { out = { error: "صار خطأ في الأداة: " + (e && e.message || e) }; }
        var s = JSON.stringify(out);
        if (s.length > 12000) s = s.slice(0, 12000) + "…(اختُصرت النتيجة)";
        return { id: String(c.id || ""), name: String(c.name || ""), content: s };
      });
      hist.push({ role: "tool", results: results });
      keep();
      round(n + 1);
    }).catch(function () {
      if (n === 0) hist.pop();
      done("ما قدرناش نوصلو للمساعد — تأكد من الإنترنت.", "err");
    });
  }

  /* ---------- الأدوات: تقرأ بيانات المحل بس ---------- */
  var DATE = { type: "string", description: "تاريخ بصيغة YYYY-MM-DD" };
  var TOOLS = [
    { name: "search_items", description: "Search the shop's books and stationery by title, author, publisher, barcode, code or category. Returns price, quantity on the shelf, in the storeroom, total, and stock state. Use it for any question about a specific item or how many copies are available.",
      params: { type: "object", properties: { query: { type: "string", description: "اسم الكتاب أو جزء منه، أو المؤلف، أو الباركود" }, type: { type: "string", enum: ["all", "book", "stationery"] }, limit: { type: "integer", description: "1-25" } }, required: ["query"] } },
    { name: "item_sales", description: "How many copies of one item were sold (and returned) in a date range, its sales value and when it was last sold. Defaults to the last 30 days.",
      params: { type: "object", properties: { query: { type: "string", description: "اسم الصنف أو الباركود" }, from: DATE, to: DATE }, required: ["query"] } },
    { name: "sales_summary", description: "Totals for a date range: number of sale invoices, sales value, returns, pieces sold, cash/card/credit split, profit and expenses (when the user may see profit), and the top-selling items. Use from=to=today for today; this month = first of month to today.",
      params: { type: "object", properties: { from: DATE, to: DATE }, required: ["from", "to"] } },
    { name: "invoices_list", description: "List sale/return invoices in a date range, optionally filtered by invoice number, customer name or item name. Newest first.",
      params: { type: "object", properties: { from: DATE, to: DATE, query: { type: "string" }, limit: { type: "integer", description: "1-30" } } } },
    { name: "customers", description: "Find customers by name or phone with their debt (balance owed to the shop), or list the customers with the biggest debts when no query is given.",
      params: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", description: "1-30" } } } },
    { name: "suppliers", description: "Find suppliers/publishers by name with what the shop owes them and their purchases total, or list suppliers the shop owes the most.",
      params: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", description: "1-30" } } } },
    { name: "low_stock", description: "Items that are out of stock or at/below their alert level, and items low on the shelf that still have copies in the storeroom.",
      params: { type: "object", properties: { state: { type: "string", enum: ["all", "out", "low"] }, limit: { type: "integer", description: "1-40" } } } },
    { name: "stock_overview", description: "Overall stock: number of titles, pieces on shelves and in the storeroom, stock value at selling price (and at cost when allowed), out-of-stock and low counts.",
      params: { type: "object", properties: {} } },
    { name: "expenses_summary", description: "Expenses (rent, salaries, electricity…) in a date range, by category.",
      params: { type: "object", properties: { from: DATE, to: DATE }, required: ["from", "to"] } },
    { name: "guide", description: "How to do things in this system (where a page or button is, steps for selling, returns, adding books, stocktake, labels, backups, staff, etc.). Call it for every how-to question and base the answer on what it returns.",
      params: { type: "object", properties: { topic: { type: "string", description: "الموضوع بكلمات بسيطة، مثلاً: إضافة كتاب، إرجاع فاتورة" } }, required: ["topic"] } }
  ];

  function num(v) { return App.num(v); }
  function r2(v) { return Math.round(num(v) * 100) / 100; }
  function okDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? String(d) : ""; }
  function daysBack(n) { var d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function lim(v, d, max) { v = Math.floor(num(v)); return v >= 1 ? Math.min(v, max) : d; }
  function canSales() { return App.can(["sell", "invoices", "profits"]); }
  function canDebts() { return App.can(["debts", "pay"]); }
  var NO_PERM = function (what) { return { error: "المستخدم الحالي ما عندهوش صلاحية " + what + " — يطلبها من صاحب المكتبة." }; };
  var PROFIT_LOCKED = "الأرباح مقفولة في هذا الجهاز: تنفتح برمز الأرباح من صفحة «الأرباح والتقارير» (أو بصلاحية الأرباح للموظف).";

  function itemOut(x) {
    var it = x.it, o = {
      type: x.type === "book" ? "كتاب" : "قرطاسية", name: App.itemName(it), price: r2(it.price),
      on_shelf: num(App.shelfQty(it)), in_storeroom: num(App.storeQty(it)), total_qty: num(it.qty),
      state: { ok: "متوفر", low: "قارب على النفاد", out: "نفد" }[App.alertState(it)] || App.alertState(it)
    };
    if (it.author) o.author = it.author;
    if (it.publisher) o.publisher = it.publisher;
    if (it.barcode) o.barcode = it.barcode;
    if (it.code) o.code = it.code;
    if (it.cat) o.category = it.cat;
    if (it.loc) o.location = it.loc;
    if (num(it.min)) o.alert_level = num(it.min);
    if (App.canProfit()) o.cost = r2(it.cost);
    return o;
  }
  function findItems(q, type, limit) {
    var list = App.allItems().filter(function (x) { return type === "book" ? x.type === "book" : type === "stationery" ? x.type !== "book" : true; });
    var code = String(q || "").trim();
    var exact = list.filter(function (x) { return code && (String(x.it.barcode || "").trim() === code || String(x.it.code || "").trim().toUpperCase() === code.toUpperCase()); });
    if (exact.length) return exact.slice(0, limit);
    return App.rank(list, q, Inv.itemHay, limit).slice(0, limit);
  }
  function inRange(v, from, to) { return (!from || v.date >= from) && (!to || v.date <= to); }

  var RUN = {
    search_items: function (a) {
      var q = String(a.query || "").trim();
      if (!q) return { error: "اكتب اسم الصنف" };
      var rows = findItems(q, a.type, lim(a.limit, 10, 25));
      return { query: q, found: rows.length, items: rows.map(itemOut) };
    },
    item_sales: function (a) {
      if (!canSales()) return NO_PERM("المبيعات");
      var hit = findItems(String(a.query || ""), "all", 1)[0];
      if (!hit) return { error: "ما لقيناش صنف بهذا الاسم", query: a.query };
      var from = okDate(a.from) || daysBack(30), to = okDate(a.to) || App.today();
      var sold = 0, ret = 0, value = 0, last = "";
      S().invoices.forEach(function (v) {
        (v.items || []).forEach(function (l) {
          if (l.id !== hit.it.id || (l.type === "book") !== (hit.type === "book")) return;
          if (v.kind !== "return" && (!last || v.date > last)) last = v.date;
          if (!inRange(v, from, to)) return;
          var q = num(l.qty);
          if (v.kind === "return") { ret += q; value -= q * num(l.price); } else { sold += q; value += q * num(l.price); }
        });
      });
      return { item: itemOut(hit), from: from, to: to, sold: sold, returned: ret, net: sold - ret, sales_value: r2(value), last_sold: last || "ما تباعش من قبل" };
    },
    sales_summary: function (a) {
      if (!canSales()) return NO_PERM("المبيعات");
      var from = okDate(a.from) || App.today(), to = okDate(a.to) || App.today();
      var inv = S().invoices.filter(function (v) { return inRange(v, from, to); });
      var sales = inv.filter(function (v) { return v.kind !== "return"; }), rets = inv.filter(function (v) { return v.kind === "return"; });
      var by = { cash: 0, card: 0, credit: 0 }, pieces = 0, top = {};
      inv.forEach(function (v) {
        var m = v.method === "card" ? "card" : v.method === "credit" ? "credit" : "cash";
        by[m] += num(v.total);
        (v.items || []).forEach(function (l) {
          var q = num(l.qty) * (v.kind === "return" ? -1 : 1);
          pieces += q;
          var k = l.name || l.id;
          top[k] = (top[k] || 0) + q;
        });
      });
      var total = inv.reduce(function (s, v) { return s + num(v.total); }, 0);
      var o = {
        from: from, to: to, sale_invoices: sales.length, returns: rets.length,
        returns_value: r2(-rets.reduce(function (s, v) { return s + num(v.total); }, 0)),
        net_sales: r2(total), pieces_net: pieces, average_invoice: sales.length ? r2(sales.reduce(function (s, v) { return s + num(v.total); }, 0) / sales.length) : 0,
        cash: r2(by.cash), card: r2(by.card), credit: r2(by.credit),
        unpaid_from_these: r2(inv.reduce(function (s, v) { return s + num(v.due); }, 0)),
        top_items: Object.keys(top).map(function (k) { return { name: k, qty: top[k] }; }).sort(function (x, y) { return y.qty - x.qty; }).slice(0, 10)
      };
      if (App.canProfit()) {
        var profit = inv.reduce(function (s, v) { return s + num(v.profit); }, 0);
        var exp = typeof Expenses !== "undefined" ? Expenses.total(from, to) : 0;
        o.profit = r2(profit); o.expenses = r2(exp); o.net_profit_after_expenses = r2(profit - exp);
      } else o.profit = PROFIT_LOCKED;
      return o;
    },
    invoices_list: function (a) {
      if (!App.can(["invoices", "sell"])) return NO_PERM("الفواتير");
      var from = okDate(a.from), to = okDate(a.to), q = App.norm(a.query || "");
      var cust = {};
      S().customers.forEach(function (c) { cust[c.id] = c.name; });
      var rows = S().invoices.filter(function (v) {
        if (!inRange(v, from, to)) return false;
        if (!q) return true;
        if (String(v.no) === String(a.query).trim()) return true;
        return App.norm((cust[v.customerId] || "") + " " + (v.items || []).map(function (l) { return l.name; }).join(" ")).indexOf(q) >= 0;
      });
      rows = rows.slice().sort(function (x, y) { return String(y.at || y.date) < String(x.at || x.date) ? -1 : 1; });
      var n = lim(a.limit, 15, 30);
      return {
        found: rows.length,
        invoices: rows.slice(0, n).map(function (v) {
          var o = { no: v.no, kind: v.kind === "return" ? "إرجاع" : "بيع", date: v.date, time: String(v.at || "").slice(11, 16), total: r2(v.total),
            method: { cash: "نقداً", card: "بطاقة", credit: "آجل" }[v.method] || v.method, paid: r2(v.paid), due: r2(v.due),
            items: (v.items || []).slice(0, 12).map(function (l) { return l.name + " × " + num(l.qty); }) };
          if (v.customerId && cust[v.customerId]) o.customer = cust[v.customerId];
          if (App.canProfit()) o.profit = r2(v.profit);
          return o;
        })
      };
    },
    customers: function (a) {
      if (!canDebts()) return NO_PERM("الزبائن والديون");
      var q = String(a.query || "").trim(), n = lim(a.limit, 10, 30), list = S().customers.filter(function (c) { return c && !c.del; });
      var rows = q ? App.rank(list, q, function (c) { return [c.name, c.phone]; }, n) :
        list.filter(function (c) { return num(c.balance) > 0; }).sort(function (x, y) { return num(y.balance) - num(x.balance); });
      var last = {};
      S().invoices.forEach(function (v) { if (v.customerId && (!last[v.customerId] || v.date > last[v.customerId])) last[v.customerId] = v.date; });
      return {
        total_debts_all_customers: r2(list.reduce(function (s, c) { return s + Math.max(0, num(c.balance)); }, 0)),
        customers: rows.slice(0, n).map(function (c) { return { name: c.name, phone: c.phone || "", debt: r2(c.balance), last_purchase: last[c.id] || "" }; })
      };
    },
    suppliers: function (a) {
      if (!App.can("debts")) return NO_PERM("الموردين");
      var q = String(a.query || "").trim(), n = lim(a.limit, 10, 30), list = S().suppliers || [];
      var debt = function (s) { return typeof People !== "undefined" && People.supDebt ? num(People.supDebt(s)) : 0; };
      var rows = q ? App.rank(list, q, function (s) { return [s.name, s.phone, s.city]; }, n) :
        list.slice().sort(function (x, y) { return debt(y) - debt(x); });
      return {
        suppliers: rows.slice(0, n).map(function (s) {
          var ps = (S().purchases || []).filter(function (p) { return p.supplierId === s.id; });
          return { name: s.name, phone: s.phone || "", city: s.city || "", shop_owes_them: r2(debt(s)), purchase_invoices: ps.length,
            purchases_total: r2(ps.reduce(function (t, p) { return t + num(p.total); }, 0)) };
        })
      };
    },
    low_stock: function (a) {
      var want = a.state === "out" || a.state === "low" ? a.state : "all", n = lim(a.limit, 20, 40);
      var rows = App.allItems().filter(function (x) { var s = App.alertState(x.it); return s !== "ok" && (want === "all" || s === want); });
      rows.sort(function (x, y) { return num(x.it.qty) - num(y.it.qty); });
      var refill = [];
      App.allItems().forEach(function (x) { if (num(App.shelfQty(x.it)) <= 0 && num(App.storeQty(x.it)) > 0 && refill.length < 15) refill.push({ name: App.itemName(x.it), in_storeroom: num(App.storeQty(x.it)) }); });
      return {
        out_count: App.allItems().filter(function (x) { return App.alertState(x.it) === "out"; }).length,
        low_count: App.allItems().filter(function (x) { return App.alertState(x.it) === "low"; }).length,
        items: rows.slice(0, n).map(itemOut),
        empty_shelf_but_in_storeroom: refill
      };
    },
    stock_overview: function () {
      var o = { book_titles: S().books.length, stationery_items: S().stationery.length, pieces_on_shelves: 0, pieces_in_storeroom: 0, value_at_selling_price: 0, out_of_stock: 0, low: 0 };
      var cost = 0;
      App.allItems().forEach(function (x) {
        var it = x.it, q = num(it.qty);
        o.pieces_on_shelves += num(App.shelfQty(it)); o.pieces_in_storeroom += num(App.storeQty(it));
        o.value_at_selling_price += q * num(it.price); cost += q * num(it.cost);
        var s = App.alertState(it);
        if (s === "out") o.out_of_stock++; else if (s === "low") o.low++;
      });
      o.value_at_selling_price = r2(o.value_at_selling_price);
      if (App.canProfit()) o.value_at_cost = r2(cost); else o.value_at_cost = PROFIT_LOCKED;
      return o;
    },
    expenses_summary: function (a) {
      if (!App.can(["expenses", "profits"])) return NO_PERM("المصروفات");
      if (typeof Expenses === "undefined") return { error: "المصروفات مش موجودة في هذه النسخة" };
      var from = okDate(a.from) || App.today().slice(0, 8) + "01", to = okDate(a.to) || App.today();
      var by = {}, total = 0, drawer = 0;
      Expenses.between(from, to).forEach(function (e) {
        var c = String(e.cat || "أخرى"); by[c] = (by[c] || 0) + num(e.amount); total += num(e.amount);
        if (e.from === "drawer") drawer += num(e.amount);
      });
      return { from: from, to: to, total: r2(total), paid_from_drawer: r2(drawer),
        by_category: Object.keys(by).map(function (k) { return { category: k, amount: r2(by[k]) }; }).sort(function (x, y) { return y.amount - x.amount; }) };
    },
    guide: function (a) { return guideFind(a.topic); }
  };
  function run(name, args) {
    var f = RUN[name];
    if (!f) return { error: "أداة مش معروفة: " + name };
    return f(args && typeof args === "object" ? args : {});
  }

  /* ---------- الدليل: كيف تعمل كل حاجة (أسماء الصفحات والأزرار كما هي في المنظومة) ---------- */
  var GUIDE = [
    { t: "البيع", k: "بيع فاتوره كاشير نقطه زبون باركود سلة دفع نقد بطاقه اجل", b: "من الشريط الجانبي «نقطة البيع». امسح باركود الكتاب بالقارئ أو اكتب اسمه في خانة البحث واختاره، يدخل للفاتورة. عدّل الكمية لو تبي. اختر طريقة الدفع (نقداً، بطاقة، أو آجل على زبون) واحفظ الفاتورة، وتقدر تطبعها. البيع الآجل يحتاج تختار الزبون ويتسجل الباقي ديناً عليه." },
    { t: "إرجاع فاتورة أو جزء منها", k: "ارجاع مرتجع رجع استرجاع فاتوره", b: "من «الفواتير» افتح الفاتورة المطلوبة واضغط «إرجاع»، حدد الكمية المُرجعة من كل صنف، ثم «تسجيل الإرجاع». الكميات ترجع للمخزون وحدها، والفاتورة الآجلة ينقص دينها أولاً." },
    { t: "إضافة كتاب أو صنف قرطاسية جديد", k: "اضافه كتاب جديد صنف قرطاسيه تسجيل ادخال بضاعه سعر شراء دار نشر استيراد اكسل", b: "من الشريط الجانبي «إدخال بضاعة» اضغط «+ كتاب جديد» (أو «+ صنف جديد» للقرطاسية)، واكتب العنوان والمؤلف ودار النشر والباركود والكمية والسعر. اختيار دار النشر يحسب سعر البيع من سعر الشراء. فيه كمان «لصق دفعة كتب» و«استيراد من ملف» (Excel) لكتب كثيرة مرة وحدة." },
    { t: "تعديل بيانات أو سعر كتاب", k: "تعديل سعر بيانات كتاب صنف تغيير", b: "من «المخزون والمخازن» دوّر على الكتاب وافتحه لتعديل بياناته وسعره. تعديل الأسعار يحتاج صلاحية «تعديل الأسعار وسعر الشراء» لو الموظفين مفعّلين." },
    { t: "الكميات: على الرفوف وفي المخزن", k: "كميه مخزن رف رفوف نقل خزين غرفه", b: "كل صنف له كمية كلية؛ جزء منها في المخزن (غرفة الخزين) والباقي على الرفوف. من «المخزون والمخازن» تقدر تنقل نسخ من المخزن للرفوف. «التنبيهات» تعرض اللي نفد أو قارب يخلص." },
    { t: "التنبيهات والنواقص", k: "تنبيه نقص نفد خلص قارب حد التنبيه شراء", b: "صفحة «التنبيهات» فيها الأصناف اللي نفدت تماماً واللي وصلت لحد التنبيه أو أقل، وقيمة النقص المطلوب شراؤه. حد التنبيه يتحط في بيانات كل صنف." },
    { t: "الجرد وإقفال اليوم", k: "جرد اقفال يوم صندوق درج عد فلوس عجز فائض", b: "صفحة «الجرد» فيها جرد مبيعات اليوم وما دخل الصندوق. في آخر اليوم عدّ الفلوس اللي في الدرج واكتبها واضغط «إقفال اليوم»، والمنظومة تقولك لو فيه عجز أو فائض. وفيها كمان جرد المخزون." },
    { t: "الزبائن والديون والتسديد", k: "زبون زباين دين ديون تسديد سداد كشف حساب", b: "من «الزبائن والديون»: «زبون جديد» لإضافة زبون، وكل زبون يبان دينه. لما يسدد اضغط «تسديد» واكتب المبلغ ثم «تسجيل التسديد». وتقدر تطبع كشف حسابه." },
    { t: "الموردون ودور النشر", k: "مورد موردين دار نشر مشتريات فاتوره شراء تسديد مورد", b: "من «الموردون ودور النشر»: «+ مورد جديد»، وكشف حساب كل مورد فيه فواتير الشراء والتسديدات وكم عليك له." },
    { t: "المصروفات", k: "مصروف مصاريف ايجار رواتب كهرباء", b: "من «المصروفات» اضغط «+ مصروف جديد» واختر النوع (إيجار، رواتب، كهرباء…) والمبلغ، وحدد إذا كان من الدرج. المصروفات تنطرح من صافي الربح، واللي من الدرج تنطرح من إقفال اليوم." },
    { t: "الأرباح والتقارير", k: "ربح ارباح تقرير تقارير رمز الارباح صافي", b: "صفحة «الأرباح والتقارير» تعرض ربح اليوم والشهر والسنة وصافي الربح بعد المصروفات وأرباح آخر 12 شهراً، والتقارير لأي فترة. الأرباح محمية برمز الأرباح (أو صلاحية الأرباح للموظف)." },
    { t: "طباعة اللاصقات (الباركود)", k: "لاصق لاصقات باركود طباعه ستيكر", b: "من «طباعة اللاصقات» اختر الأصناف وعدد اللاصقات واطبع. إعدادات الطابعة وحجم اللاصقة في الإعدادات ← «الطباعة واللاصقات»." },
    { t: "البضاعة الراكدة", k: "راكد راكده ما يتباعش قديم", b: "صفحة «البضاعة الراكدة» تعرض الكتب اللي ما تباعتش من مدة طويلة، باش تقرر فيها (تخفيض، إرجاع للمورد…)." },
    { t: "كتب على المباع", k: "مباع امانه صاحب كتاب عموله", b: "صفحة «كتب على المباع» للكتب اللي يجيبها أصحابها وتدفعلهم بعد ما تتباع. فيها حساب كل صاحب وكم تدفعله وربحك." },
    { t: "النسخ الاحتياطي", k: "نسخه احتياطيه باك اب استعاده حفظ فلاشه", b: "الإعدادات ← «النسخ الاحتياطي والبيانات»: نسخة احتياطية الآن، واستعادة نسخة، ومجلد إضافي (فلاشة مثلاً) تنحفظ فيه النسخ كمان. المنظومة تاخذ نسخ وحدها كمان." },
    { t: "الموظفون والصلاحيات", k: "موظف موظفين صلاحيه صلاحيات كلمه سر دخول مستخدم", b: "الإعدادات ← «الموظفون والصلاحيات»: تضيف موظف بكلمة سر وتختار صلاحياته (البيع، الإرجاع، الأسعار، الديون، الأرباح…). كل موظف يدخل باسمه." },
    { t: "تطبيق الهاتف والأجهزة", k: "هاتف موبايل تطبيق جهاز ثاني كمبيوتر ثاني ربط", b: "الإعدادات ← «الأجهزة والفروع»: ربط تطبيق الهاتف، والكمبيوترات الثانية في نفس المكتبة." },
    { t: "إعدادات المحل والفاتورة", k: "اسم المحل شعار فاتوره ايصال طابعه عمله اعدادات", b: "الإعدادات ← «عام»: اسم المحل ورقمه وشكل الإيصال. والطابعة في «الطباعة واللاصقات»." },
    { t: "البحث عن بيانات كتاب بالباركود", k: "بحث باركود انترنت بيانات كتاب isbn", b: "لما تضيف كتاب جديد وتكتب الباركود، تقدر تدوّر على بياناته في الإنترنت من مكتبات عالمية، وتختار النتيجة المناسبة وتتعبى الخانات وحدها." },
    { t: "إخفاء المساعد", k: "اخفاء المساعد دائره ذكاء", b: "صاحب المحل يقدر يخفي دائرة المساعد من الإعدادات ← «عام» ← «مساعد خوارزم»." }
  ];
  function guideFind(topic) {
    var q = App.norm(topic || "").split(" ").filter(function (w) { return w.length > 1; });
    var scored = GUIDE.map(function (g) {
      var hay = App.norm(g.t + " " + g.k + " " + g.b), s = 0;
      q.forEach(function (w) {
        var w2 = w.replace(/^(ال|وال|بال)/, "");
        if (hay.indexOf(w) >= 0) s += 2; else if (w2.length > 2 && hay.indexOf(w2) >= 0) s += 1;
      });
      return { g: g, s: s };
    }).filter(function (x) { return x.s > 0; }).sort(function (a, b) { return b.s - a.s; });
    if (!scored.length) return { note: "ما لقيتش موضوع مطابق. هذي المواضيع الموجودة:", topics: GUIDE.map(function (g) { return g.t; }) };
    return { sections: scored.slice(0, 3).map(function (x) { return { title: x.g.t, how: x.g.b }; }) };
  }

  /* ---------- الإعدادات: صاحب المحل يخفي الدائرة ---------- */
  function settingsCard() {
    if (!App.feat("ai") || !st.on) return "";
    var hide = !!S().meta.aiHide;
    return '<div class="card"><div class="card-head"><h3>مساعد خوارزم</h3></div><div class="card-body">' +
      '<label class="row" style="gap:8px;align-items:center"><input type="checkbox" ' + (hide ? "" : "checked ") +
      'onchange="AI.setHide(!this.checked)"> <span>إظهار دائرة المساعد في كل الصفحات</span></label>' +
      '<p class="muted small" style="margin:8px 0 0">المساعد يجاوب عن المنظومة وشغل المحل بس، ويحتاج إنترنت.' + (st.cap ? " حد الأسئلة: " + st.cap + " في اليوم." : "") + "</p></div></div>";
  }
  function setHide(v) {
    S().meta.aiHide = !!v;
    App.save();
    paint();
    App.toast(v ? "تخفّت دائرة المساعد." : "رجعت دائرة المساعد.");
  }

  /* ---------- خيارات المطور: تشغيل/إطفاء لهذه المكتبة (يمر للوحة المطور) ---------- */
  function devRow() {
    if (!App.feat("ai")) return "";
    return '<div class="card"><div class="card-head"><h3>مساعد الذكاء الاصطناعي</h3></div><div class="card-body">' +
      '<p class="muted small" style="margin:0 0 10px;line-height:1.8">الحالة: <b id="aiDevState">' + (!st.known ? "…" : st.on ? "مشغّل (حد " + st.cap + " سؤال في اليوم)" : "مطفي") + "</b>. " +
      "التشغيل والإطفاء يوصلوا لوحة المطور، ومنها يتبدّل الحد والعقل.</p>" +
      '<button class="btn" onclick="AI.devSet(true)">شغّله لهذه المكتبة</button> <button class="btn ghost" onclick="AI.devSet(false)">طفّيه</button>' +
      '<div id="aiDevMsg" class="small" style="margin-top:8px"></div></div></div>';
  }
  function devSet(on) {
    var msg = document.getElementById("aiDevMsg");
    if (msg) msg.textContent = "يبعت للوحة المطور…";
    App.apiJson("/api/ai/set", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: !!on, tok: (typeof Rep !== "undefined" && Rep.devTok) ? Rep.devTok() : "" }) })
      .then(function (r) {
        if (r && r.ok) { setState(r); if (msg) msg.textContent = on ? "تشغّل ✓" : "تطفّى ✓"; var s = document.getElementById("aiDevState"); if (s) s.textContent = st.on ? "مشغّل (حد " + st.cap + " سؤال في اليوم)" : "مطفي"; }
        else if (msg) msg.textContent = (r && r.error) || "ما وصلش للوحة المطور.";
      }).catch(function () { if (msg) msg.textContent = "ما وصلش للوحة المطور."; });
  }

  return {
    start: start, refresh: refresh, setState: setState, paint: paint, toggle: toggle, send: send, clear: clear, example: example,
    settingsCard: settingsCard, setHide: setHide, devRow: devRow, devSet: devSet,
    /* للتجارب */
    run: run, tools: function () { return TOOLS; }, fmt: fmt, guide: guideFind, state: function () { return st; }
  };
})();
