/* ============================================================
   reports.js — لوحة اليوم، التقارير، الإعدادات، النسخ الاحتياطي
   ============================================================ */

var Rep = (function () {

  var range = { from: "", to: "" };

  function S() { return App.S; }

  function sales(from, to) {
    return S().invoices.filter(function (v) {
      if (from && v.date < from) return false;
      if (to && v.date > to) return false;
      return true;
    });
  }

  function sum(arr, f) { return arr.reduce(function (s, x) { return s + App.num(f(x)); }, 0); }

  /* ---------- ما دخل الصندوق فعلاً في فترة ----------

     كان «نقداً في الصندوق» = فواتير النقد وحدها. فغاب عنه:
       • تسديد الديون — زبون سدّد 40 نقداً، والجرد يقول 0، فيُظهر إقفال
         اليوم فائضاً 40 لا يُعرف مصدره.
       • المدفوع مقدّماً عند البيع الآجل — دفع 30 من 100 وأخذ الباقي ديناً،
         والـ30 في الدرج لكنها لا تُحسب.
     والإرجاع من فاتورة آجلة يُنقص الدين أولاً، وما يُردّ نقداً منه
     محفوظ في cashBack. */
  function takings(inv, from, to) {
    var cash = 0, card = 0, upfront = 0, refundCredit = 0;
    inv.forEach(function (v) {
      if (v.method === "cash") cash += App.num(v.total) - App.num(v.due);
      else if (v.method === "card") card += App.num(v.total) - App.num(v.due);
      else if (v.method === "credit") {
        if (v.kind === "return") refundCredit += App.num(v.cashBack);
        else upfront += App.num(v.paid);
      }
    });
    var debtPaid = 0, nPaid = 0;
    S().payments.forEach(function (p) {
      if (from && p.date < from) return;
      if (to && p.date > to) return;
      debtPaid += App.num(p.amount); nPaid++;
    });
    /* ما دُفع لأصحاب الكتب على المباع من الدرج يخرج من النقد — كان يبقى
       «مفروضاً» في الصندوق فيظهر عند الإقفال عجز غير حقيقي بقيمته. */
    var consOut = 0;
    (S().consPayments || []).forEach(function (p) {
      if (!p.fromDrawer) return;
      if (from && p.date < from) return;
      if (to && p.date > to) return;
      consOut += App.num(p.amount);
    });
    /* تسديد المورد من الدرج يخرج من النقد مثل تسديد أصحاب المباع */
    var supOut = 0;
    (S().supPayments || []).forEach(function (p) {
      if (!p.fromDrawer) return;
      if (from && p.date < from) return;
      if (to && p.date > to) return;
      supOut += App.num(p.amount);
    });
    /* المصروفات «من الدرج» (كهرباء، ضيافة...) تخرج من النقد المفروض */
    var expOut = typeof Expenses !== "undefined" ? Expenses.total(from, to, true) : 0;
    /* طرابلس: ما دُفع للمؤلفين من الدرج يخرج من النقد كذلك */
    var authOut = 0;
    (S().authorPays || []).forEach(function (p) {
      if (!p.fromDrawer) return;
      if (from && p.date < from) return;
      if (to && p.date > to) return;
      authOut += App.num(p.amount);
    });
    return {
      salesCash: App.r3(cash), upfront: App.r3(upfront), debtPaid: App.r3(debtPaid), nPaid: nPaid,
      refundCredit: App.r3(refundCredit), consOut: App.r3(consOut), supOut: App.r3(supOut), authOut: App.r3(authOut), expOut: App.r3(expOut),
      cash: App.r3(cash + upfront + debtPaid - refundCredit - consOut - supOut - authOut - expOut),
      card: App.r3(card),
      due: App.r3(inv.reduce(function (s2, v) { return s2 + App.num(v.due); }, 0))
    };
  }

  function monthStart() { return App.today().slice(0, 8) + "01"; }

  /* ============================================================
     لوحة اليوم
     ============================================================ */

  /* عدد القطع صافياً: المباع ناقص المُرجَع.

     أسطر فاتورة الإرجاع تحمل كمية موجبة بينما إجماليها سالب. فجمع
     الكميات من كل الفواتير كان يجعل إرجاع نسختين يزيد «القطع
     المباعة» اثنتين بدل أن ينقصها — رقم يقول عكس الحقيقة. */
  function piecesNet(list) {
    return (list || []).reduce(function (n, v) {
      var q = (v.items || []).reduce(function (a, l) { return a + App.num(l.qty); }, 0);
      return n + (v.kind === "return" ? -q : q);
    }, 0);
  }

  function dashboard() {
    var t = App.today();
    var todayInv = sales(t, t);
    var realSales = todayInv.filter(function (v) { return v.kind !== "return"; });
    var monthInv = sales(monthStart(), t);

    var invValue = 0;
    App.eachItem(function (it) { invValue += App.num(it.qty) * App.num(it.cost); });
    var debts = sum(S().customers, function (c) { return c.balance; });
    var low = App.lowCount();

    var h = '<div class="grid g4" style="margin-bottom:18px">';
    /* أسلوب V5: الرقم الأهم في بطاقة ممتلئة بلون المظهر، ومبيعات الشهر
       في بطاقة داكنة، ولكلٍّ رسمه الصغير. */
    h += card("accent hero", "مبيعات اليوم", App.money0(sum(todayInv, function (v) { return v.total; })),
      realSales.length + " فاتورة · آخر 7 أيام", miniBars(dailyTotals(lastDays(7), 7)));
    if (App.canProfit()) h += card("blue", "ربح اليوم", App.money0(sum(todayInv, function (v) { return v.profit; })), "بعد خصم سعر الشراء");
    else h += card("blue", "عدد القطع المباعة", String(piecesNet(todayInv)), "اليوم");
    /* أيام الشهر نقاطاً (أسلوب «15 Days»): الممتلئة أيامٌ فيها بيع،
       والرمادية أيام مضت بلا بيع، والباهتة أيام لم تأتِ بعد. */
    var ms = new Date(monthStart() + "T00:00:00");
    var mAll = new Date(ms.getFullYear(), ms.getMonth() + 1, 0).getDate();
    var mPts = dailyTotals(monthStart(), mAll);
    var soldDays = mPts.filter(function (p) { return p.d <= t && p.v > 0; }).length;
    h += card("accent night", "مبيعات الشهر", App.money0(sum(monthInv, function (v) { return v.total; })),
      App.dateAr(monthStart()) + " حتى اليوم · " + soldDays + " يوم بيع", miniDots(mPts, t));
    h += card(low ? "warn" : "accent", "أصناف تحتاج شراء", String(low), low ? "راجع صفحة التنبيهات" : "كل شيء متوفر");
    h += "</div>";

    h += '<div class="grid g4" style="margin-bottom:18px">';
    h += card("blue", "قيمة المخزون", App.money0(invValue), "بسعر الجملة");
    h += card(debts > 0 ? "bad" : "accent", "ديون على الزبائن", App.money0(debts), S().customers.filter(function (c) { return App.num(c.balance) > 0; }).length + " زبون");
    var bStore = sum(S().books, function (b) { return App.storeQty(b); });
    h += card("accent", "عدد الكتب", String(S().books.length), bStore
      ? sum(S().books, function (b) { return App.shelfQty(b); }) + " على الرفوف · " + bStore + " في المخزن"
      : sum(S().books, function (b) { return b.qty; }) + " نسخة في الرفوف");
    h += card("accent", "أصناف القرطاسية", String(S().stationery.length), sum(S().stationery, function (p) { return p.qty; }) + " قطعة");
    h += "</div>";

    h += '<div class="grid g2">';

    // آخر الفواتير
    h += '<div class="card"><div class="card-head"><h3>آخر الفواتير</h3><div class="spacer"></div>' +
      '<button class="btn sm ghost" onclick="location.hash=\'#/invoices\'">الكل</button></div>' +
      App.table([
        { h: "رقم", cls: "num", c: function (v) { return v.no; } },
        { h: "الوقت", c: function (v) { return App.esc(String(v.at).slice(11)); } },
        { h: "الأصناف", c: function (v) { return '<span class="sub">' + App.esc(v.items.map(function (l) { return l.name; }).join("، ").slice(0, 34)) + "</span>"; } },
        { h: "الصافي", cls: "num", c: function (v) { return "<b>" + App.money0(v.total) + "</b>"; } },
        { h: "", cls: "act", c: function (v) { return '<button class="btn sm ghost" onclick="Sales.showInvoice(\'' + v.id + '\')">عرض</button>'; } }
      ], S().invoices.slice(0, 8), { emptyIcon: "inbox", emptyTitle: "لم تُسجَّل فواتير بعد", emptyText: "افتح نقطة البيع وابدأ أول عملية." }) +
      "</div>";

    // الأصناف الناقصة
    var lows = App.allItems().filter(function (x) { return App.alertState(x.it) !== "ok"; })
      .sort(function (a, b) { return App.num(a.it.qty) - App.num(b.it.qty); }).slice(0, 8);

    h += '<div class="card"><div class="card-head"><h3>يحتاج انتباهك</h3><div class="spacer"></div>' +
      '<button class="btn sm ghost" onclick="location.hash=\'#/alerts\'">الكل</button></div>' +
      App.table([
        { h: "الصنف", c: function (x) { return '<div class="name">' + App.esc(App.itemName(x.it)) + "</div>"; } },
        { h: "الموقع", c: function (x) { return x.type === "book" ? App.locChip(x.it) : App.esc(x.it.loc || "—"); } },
        { h: "المتبقي", cls: "num", c: function (x) { return "<b>" + App.num(x.it.qty) + "</b>"; } },
        { h: "", cls: "act", c: function (x) { return '<button class="btn sm" onclick="Inv.addStock(\'' + x.type + '\',\'' + x.it.id + '\')">+ كمية</button>'; } }
      ], lows, { emptyIcon: "check", emptyTitle: "لا يوجد نقص", emptyText: "كل الأصناف فوق حد التنبيه." }) +
      "</div></div>";

    return h;
  }

  function card(kind, lbl, val, foot, chart) {
    return '<div class="card stat ' + kind + '"><div class="lbl">' + App.esc(lbl) + "</div>" +
      '<div class="val">' + val + "</div>" +
      (foot ? '<div class="foot">' + App.esc(foot) + "</div>" : "") +
      (chart || "") + "</div>";
  }

  /* ---------- رسوم صغيرة داخل البطاقات ----------
     تقرأ الفواتير فقط ولا تكتب شيئاً. مجموع كل يوم = مجموع صافي فواتيره
     (والإرجاع سالب فيُنقص يومه)، كما في بقية التقارير. */
  function dayKey(d) {
    var p = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function dailyTotals(from, days) {
    var map = {};
    S().invoices.forEach(function (v) { map[v.date] = App.num(map[v.date]) + App.num(v.total); });
    var out = [], d0 = new Date(from + "T00:00:00");
    for (var i = 0; i < days; i++) {
      var d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i);
      var k = dayKey(d);
      out.push({ d: k, v: Math.max(App.num(map[k]), 0) });
    }
    return out;
  }
  function lastDays(n) {
    var t = new Date(App.today() + "T00:00:00");
    return dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() - (n - 1)));
  }

  /* أعمدة آخر 7 أيام — اليوم هو العمود الأخير الأوضح */
  function miniBars(pts) {
    var max = Math.max.apply(null, pts.map(function (p) { return p.v; }).concat([1]));
    var n = pts.length, gap = 3, w = (100 - gap * (n - 1)) / n;
    var bars = pts.map(function (p, i) {
      var h = Math.max(p.v / max * 30, 2);
      return '<rect x="' + (i * (w + gap)).toFixed(2) + '" y="' + (32 - h).toFixed(2) + '" width="' + w.toFixed(2) +
        '" height="' + h.toFixed(2) + '" rx="1.6"' + (i === n - 1 ? ' class="now"' : "") +
        ' style="animation-delay:' + (i * 0.04).toFixed(2) + 's"><title>' + App.esc(App.dateAr(p.d)) + ": " +
        App.money0(p.v) + "</title></rect>";
    }).join("");
    return '<svg class="mini bars" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">' + bars + "</svg>";
  }

  /* نقطة لكل يوم من الشهر — تظهر واحدة بعد الأخرى */
  function miniDots(pts, today) {
    var dots = pts.map(function (p, i) {
      var cls = p.d > today ? "fut" : (p.v > 0 ? "on" : "off");
      if (p.d === today) cls += " now";
      return '<i class="' + cls + '" style="animation-delay:' + (i * 0.018).toFixed(3) + 's" title="' +
        App.esc(App.dateAr(p.d)) + (p.d > today ? "" : ": " + App.esc(App.money0(p.v))) + '"></i>';
    }).join("");
    return '<div class="mini dots">' + dots + "</div>";
  }

  /* ============================================================
     الأرباح والتقارير — مقفلة برمز
     ============================================================ */

  var pv = { tab: "sum" };

  function profits() {
    if (!App.canProfit()) return lockScreen();

    var h = '<div class="row" style="margin-bottom:16px">' +
      '<div class="seg" style="max-width:520px">' +
      '<button class="' + (pv.tab === "sum" ? "on" : "") + '" onclick="Rep.setPv(\'sum\')">ملخص الأرباح</button>' +
      '<button class="' + (pv.tab === "rep" ? "on" : "") + '" onclick="Rep.setPv(\'rep\')">التقارير</button>' +
      '<button class="' + (pv.tab === "stk" ? "on" : "") + '" onclick="Rep.setPv(\'stk\')">جرد بالأرباح</button>' +
      "</div><div class=\"spacer\"></div>" +
      '<span class="badge ok">مفتوح</span>' +
      '<button class="btn ghost" onclick="Rep.relock()">إقفال</button>' +
      '<button class="btn ghost" onclick="Rep.changeCode()">تغيير الرمز</button>' +
      "</div>";

    if (pv.tab === "rep") return h + reports();
    if (pv.tab === "stk") return h + stocktake();
    return h + profitSummary();
  }

  function setPv(t) { pv.tab = t; App.rerender(); }
  function relock() { App.lockProfit(); App.rerender(); App.toast("أُقفل تبويب الأرباح."); }

  function changeCode() {
    App.form({
      title: "تغيير رمز الأرباح",
      size: "narrow",
      values: { code: "" },
      fields: [{ k: "code", label: "الرمز الجديد", required: true, full: true, hint: "احفظه عندك — بدونه لن تفتح الأرباح. لا يُخزَّن الرمز نفسه، بل بصمته فقط." }],
      onSave: function (v) {
        App.setProfitCode(v.code).then(function (res) {
          App.toast(res && res.ok ? "تغيّر الرمز." : "تعذّر تغيير الرمز.", res && res.ok ? "" : "bad");
        });
      }
    });
  }

  function lockScreen() {
    return '<div class="card" style="max-width:520px;margin:60px auto"><div class="card-body center" style="padding:42px 30px">' +
      '<div style="font-size:44px;opacity:.25;margin-bottom:12px">🔒</div>' +
      '<h2 style="font-family:var(--font-head);margin:0 0 8px;font-size:26px">الأرباح والتقارير</h2>' +
      '<p class="muted" style="margin:0 0 22px;line-height:1.8">هذا القسم يعرض أرباحك وتقاريرك الكاملة.<br>' +
      "أدخل الرمز للدخول.</p>" +
      '<input class="inp" id="pCode" type="password" placeholder="الرمز" autocomplete="off" ' +
      'style="max-width:260px;margin:0 auto;text-align:center;font-size:18px" ' +
      'onkeydown="if(event.key===\'Enter\'){event.preventDefault();Rep.doUnlock();}">' +
      '<div style="margin-top:16px"><button class="btn primary lg" onclick="Rep.doUnlock()">دخول</button></div>' +
      /* النسخة العامة: لا رمز افتراضي — صاحب المحل يعيّن رمزه أول مرة */
      (App.feat && App.feat("single") ? '<div style="margin-top:14px"><button class="btn ghost sm" onclick="Rep.firstCode()">أول مرة؟ عيّن رمز الأرباح</button></div>' : "") +
      "</div></div>";
  }

  /* أول رمز للأرباح (النسخة العامة): يُعيَّن مرة، وبعدها يُغيَّر من داخل الأرباح */
  function firstCode() {
    App.apiJson("/api/info").then(function (d) {
      if (d && d.profitSet) { App.toast("رمز الأرباح معيَّن من قبل — اكتبه للدخول.", "warn"); return; }
      App.form({
        title: "رمز الأرباح",
        size: "narrow",
        values: { code: "", again: "" },
        topHtml: '<p class="muted small" style="line-height:1.8;margin:0 0 12px">الرمز يفتح الأرباح وسعر الشراء والتقارير. ' +
          "احفظه عندك: لا يُخزَّن الرمز نفسه بل بصمته، فلا يمكن استرجاعه.</p>",
        fields: [
          { k: "code", label: "الرمز (4 حروف أو أرقام على الأقل)", required: true, full: true },
          { k: "again", label: "اكتبه مرة ثانية", required: true, full: true }
        ],
        saveLabel: "عيّن الرمز",
        onSave: function (v) {
          var c = String(v.code || "").trim();
          if (c.length < 4) { App.toast("الرمز قصير: 4 على الأقل.", "bad"); return false; }
          if (c !== String(v.again || "").trim()) { App.toast("الرمزان غير متطابقين.", "bad"); return false; }
          App.setProfitCode(c).then(function (res) {
            if (!res || !res.ok) { App.toast((res && res.error) || "تعذّر تعيين الرمز.", "bad"); return; }
            App.unlockProfit(c).then(function () { App.rerender(); App.toast("عُيّن رمز الأرباح، والأرباح مفتوحة."); });
          });
        }
      });
    }).catch(function () { App.toast("تعذّر الاتصال بالبرنامج.", "bad"); });
  }

  function doUnlock() {
    var el = document.getElementById("pCode");
    if (!el) return;
    var val = el.value;
    el.value = "";
    App.unlockProfit(val).then(function (ok) {
      if (ok) {
        App.rerender();
        App.toast("أهلاً — الأرباح مفتوحة حتى إغلاق البرنامج.");
      } else App.toast("الرمز غير صحيح.", "bad");
    });
  }

  /* ملخص الأرباح: اليوم والشهر والسنة معاً */
  function profitSummary() {
    var t = App.today();
    var mo = monthStart();
    var yr = t.slice(0, 4) + "-01-01";

    function box(lbl, from, to) {
      var inv = sales(from, to);
      var real = inv.filter(function (v) { return v.kind !== "return"; });
      return { lbl: lbl, sales: sum(inv, function (v) { return v.total; }),
        profit: sum(inv, function (v) { return v.profit; }), n: real.length };
    }
    var d = box("اليوم", t, t), m = box("هذا الشهر", mo, t), y = box("هذه السنة", yr, t);

    var invValue = App.allItems().reduce(function (s2, x) { return s2 + App.num(x.it.qty) * App.num(x.it.cost); }, 0);
    var retail = App.allItems().reduce(function (s2, x) { return s2 + App.num(x.it.qty) * App.num(x.it.price); }, 0);
    var debts = sum(S().customers, function (c) { return c.balance; });

    var h = '<div class="grid g3" style="margin-bottom:18px">';
    [d, m, y].forEach(function (b) {
      h += '<div class="card stat accent" style="padding:20px">' +
        '<div class="lbl">' + b.lbl + "</div>" +
        '<div class="val" style="color:var(--accent)">' + App.money0(b.profit) + "</div>" +
        '<div class="foot">من مبيعات ' + App.money0(b.sales) + " · " + b.n + " فاتورة</div></div>";
    });
    h += "</div>";

    /* صافي الربح بعد المصروفات (الإيجار والرواتب والكهرباء... من الدرج ومن خارجه) */
    var ex = typeof Expenses !== "undefined" ? [Expenses.total(t, t), Expenses.total(mo, t), Expenses.total(yr, t)] : [0, 0, 0];
    if (ex[2] > 0) {
      h += '<div class="card" style="margin-bottom:18px"><div class="card-head"><h3>صافي الربح بعد المصروفات</h3><div class="spacer"></div>' +
        '<a class="btn sm ghost" href="#/expenses">المصروفات</a></div><div class="card-body"><div class="grid g3">';
      [d, m, y].forEach(function (b, i) {
        var net = b.profit - ex[i];
        h += '<div class="card stat ' + (net < 0 ? "bad" : "accent") + '" style="padding:18px;box-shadow:none;border:1px solid var(--line)">' +
          '<div class="lbl">' + b.lbl + "</div>" +
          '<div class="val">' + App.money0(net) + "</div>" +
          '<div class="foot">ربح ' + App.money0(b.profit) + " − مصروفات " + App.money0(ex[i]) + "</div></div>";
      });
      h += "</div></div></div>";
    }

    h += '<div class="grid g3" style="margin-bottom:18px">' +
      card("blue", "قيمة المخزون شراءً", App.money0(invValue), "") +
      card("blue", "قيمته لو بِيع كله", App.money0(retail), "ربح كامن " + App.money0(retail - invValue)) +
      card(debts > 0 ? "bad" : "accent", "ديون على الزبائن", App.money0(debts), "") +
      "</div>";

    // أرباح آخر 12 شهراً
    var months = [], maxP = 1;
    for (var i = 11; i >= 0; i--) {
      var dd = new Date(); dd.setDate(1); dd.setMonth(dd.getMonth() - i);
      var key = dd.getFullYear() + "-" + ((dd.getMonth() + 1) < 10 ? "0" : "") + (dd.getMonth() + 1);
      var inv = S().invoices.filter(function (v) { return String(v.date).slice(0, 7) === key; });
      var p = sum(inv, function (v) { return v.profit; });
      months.push({ key: key, p: p });
      if (Math.abs(p) > maxP) maxP = Math.abs(p);
    }
    h += '<div class="card"><div class="card-head"><h3>أرباح آخر 12 شهراً</h3></div><div class="card-body">' +
      '<div style="display:flex;align-items:flex-end;gap:6px;height:190px;padding-top:10px">';
    months.forEach(function (mm) {
      var pct = Math.max(3, (Math.abs(mm.p) / maxP) * 100);
      h += '<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%" title="' + mm.key + '">' +
        '<div class="num" style="font-size:10px;color:var(--muted);margin-bottom:3px">' + Math.round(mm.p) + "</div>" +
        '<div style="width:100%;max-width:46px;height:' + pct + '%;background:' +
        (mm.p >= 0 ? "var(--accent)" : "var(--stamp)") + ';opacity:.85;border-radius:4px 4px 0 0"></div>' +
        '<div class="num" style="font-size:10px;color:var(--muted);margin-top:5px">' + mm.key.slice(5) + "</div></div>";
    });
    h += "</div></div></div>";
    return h;
  }

  /* ============================================================
     التقارير
     ============================================================ */

  function reports() {
    if (!range.from) { range.from = monthStart(); range.to = App.today(); }
    var inv = sales(range.from, range.to);
    var real = inv.filter(function (v) { return v.kind !== "return"; });
    var rets = inv.filter(function (v) { return v.kind === "return"; });

    var h = '<div class="card" style="margin-bottom:18px"><div class="card-body row">' +
      '<div class="field"><label>من تاريخ</label><input type="date" class="inp" value="' + range.from + '" onchange="Rep.setRange(\'from\',this.value)"></div>' +
      '<div class="field"><label>إلى تاريخ</label><input type="date" class="inp" value="' + range.to + '" onchange="Rep.setRange(\'to\',this.value)"></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn" onclick="Rep.quick(\'today\')">اليوم</button>' +
      '<button class="btn" onclick="Rep.quick(\'week\')">آخر 7 أيام</button>' +
      '<button class="btn" onclick="Rep.quick(\'month\')">هذا الشهر</button>' +
      '<button class="btn" onclick="Rep.quick(\'year\')">هذه السنة</button>' +
      '<button class="btn primary" onclick="Rep.printReport()">طباعة التقرير</button>' +
      "</div></div>";

    h += '<div class="grid g4" style="margin-bottom:18px">';
    h += card("accent", "إجمالي المبيعات", App.money0(sum(inv, function (v) { return v.total; })), real.length + " فاتورة");
    var royR = sum(inv, function (v) { return v.roy; });
    h += card("blue", "صافي الربح", App.money0(sum(inv, function (v) { return v.profit; })),
      "بعد الخصومات والإرجاعات" + (royR ? " وحصة المؤلفين (" + App.money0(royR) + ")" : ""));
    h += card("accent", "متوسط الفاتورة", App.money0(real.length ? sum(real, function (v) { return v.total; }) / real.length : 0), "");
    h += card(rets.length ? "bad" : "accent", "الإرجاعات", App.money0(Math.abs(sum(rets, function (v) { return v.total; }))), rets.length + " عملية");
    h += "</div>";

    // المبيعات يوماً بيوم
    var byDay = {};
    inv.forEach(function (v) { byDay[v.date] = (byDay[v.date] || 0) + App.num(v.total); });
    var days = Object.keys(byDay).sort();
    var max = 1;
    days.forEach(function (d) { if (byDay[d] > max) max = byDay[d]; });

    h += '<div class="card" style="margin-bottom:18px"><div class="card-head"><h3>المبيعات يوماً بيوم</h3></div><div class="card-body">';
    if (!days.length) h += '<div class="empty"><p>لا مبيعات في هذه الفترة.</p></div>';
    else {
      h += '<div style="display:flex;align-items:flex-end;gap:5px;height:180px;padding-top:10px">';
      days.forEach(function (d) {
        var pct = Math.max(3, (byDay[d] / max) * 100);
        h += '<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%" ' +
          'title="' + App.esc(d) + " — " + App.money0(byDay[d]) + '">' +
          '<div class="num" style="font-size:10px;color:var(--muted);margin-bottom:3px">' + Math.round(byDay[d]) + "</div>" +
          '<div style="width:100%;max-width:44px;height:' + pct + '%;background:var(--accent);opacity:.85;border-radius:4px 4px 0 0"></div>' +
          '<div class="num" style="font-size:10px;color:var(--muted);margin-top:5px">' + d.slice(8) + "</div></div>";
      });
      h += "</div>";
    }
    h += "</div></div>";

    // الأكثر مبيعاً + الراكد
    /* المرتجع يُخصم: بيع عشر نسخ ورجعت تسع ليس صنفاً رائجاً، وصاحب
       المحل يقرأ هذه القائمة ليقرّر ماذا يشتري. */
    var counts = {};
    inv.forEach(function (v) {
      var sign = v.kind === "return" ? -1 : 1;
      v.items.forEach(function (l) {
        var k = l.type + ":" + l.id;
        if (!counts[k]) counts[k] = { name: l.name, qty: 0, val: 0, prof: 0, type: l.type, id: l.id };
        counts[k].qty += sign * App.num(l.qty);
        counts[k].val += sign * App.num(l.qty) * App.num(l.price);
        counts[k].prof += sign * App.num(l.qty) * (App.num(l.price) - App.num(l.cost) - (l.au ? App.num(l.ru) : 0));
      });
    });
    var top = Object.keys(counts).map(function (k) { return counts[k]; })
      .filter(function (c) { return c.qty > 0; })
      .sort(function (a, b) { return b.qty - a.qty; }).slice(0, 12);

    var soldIds = {};
    S().invoices.forEach(function (v) {
      if (v.date < daysAgo(60)) return;
      v.items.forEach(function (l) { soldIds[l.type + ":" + l.id] = 1; });
    });
    var dead = App.allItems().filter(function (x) {
      return App.num(x.it.qty) > 0 && !soldIds[x.type + ":" + x.it.id];
    }).sort(function (a, b) {
      return App.num(b.it.qty) * App.num(b.it.cost) - App.num(a.it.qty) * App.num(a.it.cost);
    }).slice(0, 12);

    h += '<div class="grid g2">';
    h += '<div class="card"><div class="card-head"><h3>الأكثر مبيعاً في الفترة</h3></div>' +
      App.table([
        { h: "الصنف", c: function (r) { return App.esc(r.name); } },
        { h: "الكمية", cls: "num", c: function (r) { return "<b>" + r.qty + "</b>"; } },
        { h: "المبيعات", cls: "num", c: function (r) { return App.money0(r.val); } },
        { h: "الربح", cls: "num", c: function (r) { return App.money0(r.prof); } }
      ], top, { emptyIcon: "clipboard", emptyTitle: "لا بيانات", emptyText: "لا مبيعات في هذه الفترة." }) + "</div>";

    h += '<div class="card"><div class="card-head"><h3>بضاعة راكدة</h3><div class="spacer"></div>' +
      '<span class="muted small">لم تُبع منذ 60 يوماً</span></div>' +
      App.table([
        { h: "الصنف", c: function (x) { return App.esc(App.itemName(x.it)); } },
        { h: "الموقع", c: function (x) { return x.type === "book" ? App.locChip(x.it) : App.esc(x.it.loc || "—"); } },
        { h: "الكمية", cls: "num", c: function (x) { return App.num(x.it.qty); } },
        { h: "المال المجمَّد", cls: "num", c: function (x) { return "<b>" + App.money0(App.num(x.it.qty) * App.num(x.it.cost)) + "</b>"; } }
      ], dead, { emptyIcon: "check", emptyTitle: "لا بضاعة راكدة", emptyText: "كل أصنافك تتحرك." }) + "</div>";
    h += "</div>";

    return h;
  }

  function daysAgo(n) {
    var d = new Date(); d.setDate(d.getDate() - n);
    var p = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function setRange(k, v) { range[k] = v; App.rerender(); }

  function quick(k) {
    var t = App.today();
    if (k === "today") { range.from = t; range.to = t; }
    else if (k === "week") { range.from = daysAgo(6); range.to = t; }
    else if (k === "month") { range.from = monthStart(); range.to = t; }
    else { range.from = t.slice(0, 4) + "-01-01"; range.to = t; }
    App.rerender();
  }

  function printReport() {
    var inv = sales(range.from, range.to);
    var real = inv.filter(function (v) { return v.kind !== "return"; });
    var h = '<div class="receipt a4"><h2>' + App.esc(S().meta.shopName || "المحل") + "</h2>" +
      '<div class="c">تقرير المبيعات</div>' +
      '<div class="c">من ' + App.dateAr(range.from) + " إلى " + App.dateAr(range.to) + "</div><hr>" +
      '<div class="tot"><span>عدد الفواتير</span><span class="num">' + real.length + "</span></div>" +
      '<div class="tot"><span>إجمالي المبيعات</span><span class="num">' + App.money0(sum(inv, function (v) { return v.total; })) + "</span></div>" +
      '<div class="tot"><span>الخصومات</span><span class="num">' + App.money0(sum(inv, function (v) { return v.discount; })) + "</span></div>" +
      (App.canProfit() ? '<div class="tot g"><span>صافي الربح</span><span class="num">' +
        App.money0(sum(inv, function (v) { return v.profit; })) + " " + App.esc(S().meta.currency) + "</span></div>" : "") +
      "<hr><div>الديون القائمة على الزبائن: " + App.money0(sum(S().customers, function (c) { return c.balance; })) + "</div>" +
      "<div>قيمة المخزون الحالية: " + App.money0(App.allItems().reduce(function (s, x) { return s + App.num(x.it.qty) * App.num(x.it.cost); }, 0)) + "</div>" +
      "</div>";
    App.printHtml(h);
  }

  /* ============================================================
     الجرد — يومي / شهري / سنوي
     ============================================================ */

  var stk = { kind: "day", date: "", hub: "sales" };

  /* تبويب الجرد: جرد المبيعات · جرد المخزون الفعلي */
  function stockHub() {
    var h = '<div class="row" style="margin-bottom:16px"><div class="seg" style="max-width:' + (App.feat && App.feat("firstCount") ? 720 : 440) + 'px">' +
      '<button class="' + (stk.hub === "sales" ? "on" : "") + '" onclick="Rep.setStk(\'hub\',\'sales\')">جرد المبيعات</button>' +
      '<button class="' + (stk.hub === "phys" ? "on" : "") + '" onclick="Rep.setStk(\'hub\',\'phys\')">جرد المخزون الفعلي</button>' +
      (App.feat && App.feat("firstCount") ? '<button class="' + (stk.hub === "first" ? "on" : "") + '" onclick="Rep.setStk(\'hub\',\'first\')">الجرد الأول</button>' : "") +
      "</div></div>";
    if (stk.hub === "first" && App.feat && App.feat("firstCount")) return h + Count.firstPage();
    if (stk.hub === "phys") return h + (typeof Count !== "undefined" ? Count.page() : "");
    return h + stocktake();
  }

  function stkRange() {
    var d = stk.date || App.today();
    if (stk.kind === "day") return { from: d, to: d, label: App.dateAr(d) };
    if (stk.kind === "month") {
      var m = d.slice(0, 7);
      return { from: m + "-01", to: m + "-31", label: "شهر " + m };
    }
    var y = d.slice(0, 4);
    return { from: y + "-01-01", to: y + "-12-31", label: "سنة " + y };
  }

  function stocktake() {
    if (!stk.date) stk.date = App.today();
    var r = stkRange();
    var inv = sales(r.from, r.to);
    var real = inv.filter(function (v) { return v.kind !== "return"; });
    var rets = inv.filter(function (v) { return v.kind === "return"; });

    function cntBy(m) { return real.filter(function (v) { return v.method === m; }).length; }

    var tk = takings(inv, r.from, r.to);
    var cash = tk.cash;
    var card2 = tk.card;
    var creditTotal = inv.filter(function (v) { return v.method === "credit"; })
      .reduce(function (s2, v) { return s2 + App.num(v.total); }, 0);
    var creditDue = tk.due;
    var total = sum(inv, function (v) { return v.total; });
    var profit = sum(inv, function (v) { return v.profit; });
    var pieces = piecesNet(inv);
    var whole = real.filter(function (v) { return v.mode === "wholesale"; });

    var h = '<div class="card" style="margin-bottom:18px"><div class="card-body row">' +
      '<div class="seg stk-seg" style="max-width:380px">' +
      '<button class="' + (stk.kind === "day" ? "on" : "") + '" onclick="Rep.setStk(\'kind\',\'day\')">يومي</button>' +
      '<button class="' + (stk.kind === "month" ? "on" : "") + '" onclick="Rep.setStk(\'kind\',\'month\')">شهري</button>' +
      '<button class="' + (stk.kind === "year" ? "on" : "") + '" onclick="Rep.setStk(\'kind\',\'year\')">سنوي</button>' +
      "</div>" +
      '<div class="field"><label>التاريخ</label><input type="date" class="inp" value="' + stk.date +
      '" onchange="Rep.setStk(\'date\',this.value)"></div>' +
      '<div class="spacer"></div>' +
      '<div style="font-family:var(--font-head);font-size:20px;font-weight:700">' + App.esc(r.label) + "</div>" +
      '<button class="btn" onclick="Rep.printStocktake()">طباعة الجرد</button>' +
      "</div></div>";

    h += '<div class="grid g4" style="margin-bottom:18px">';
    h += card("accent", "إجمالي المبيعات", App.money0(total), real.length + " فاتورة · " + pieces + " قطعة");
    var royS = sum(inv, function (v) { return v.roy; });
    if (App.canProfit()) h += card("blue", "صافي الربح", App.money0(profit), royS ? "بعد حصة المؤلفين (" + App.money0(royS) + ")" : "");
    else h += card("blue", "عدد القطع", String(pieces), "");
    h += card(rets.length ? "bad" : "accent", "الإرجاعات", App.money0(Math.abs(sum(rets, function (v) { return v.total; }))), rets.length + " عملية");
    h += card("accent", "مبيعات الجملة", App.money0(sum(whole, function (v) { return v.total; })), whole.length + " فاتورة جملة");
    h += "</div>";

    // تقسيم طرق الدفع — قلب الجرد
    h += '<div class="card" style="margin-bottom:18px"><div class="card-head"><h3>تقسيم المقبوضات</h3>' +
      '<div class="spacer"></div><span class="muted small">ما دخل فعلاً في هذه الفترة</span></div>' +
      '<div class="card-body"><div class="grid g3">' +
      '<div class="paybox cash"><div class="pb-t">نقداً في الصندوق</div>' +
      '<div class="pb-v num">' + App.money0(cash) + "</div>" +
      '<div class="pb-s">' + cntBy("cash") + " فاتورة" +
        (tk.debtPaid ? " · تسديد ديون " + App.money0(tk.debtPaid) : "") +
        (tk.upfront ? " · مقدّم آجل " + App.money0(tk.upfront) : "") +
        (tk.refundCredit ? " · رُدّ " + App.money0(tk.refundCredit) : "") +
        (tk.consOut ? " · دُفع لأصحاب المباع " + App.money0(tk.consOut) : "") +
        (tk.supOut ? " · دُفع لموردين " + App.money0(tk.supOut) : "") +
        (tk.authOut ? " · دُفع لمؤلفين " + App.money0(tk.authOut) : "") +
        (tk.expOut ? ' · <b class="exp-out">مصروفات من الدرج ' + App.money0(tk.expOut) + "</b>" : "") + "</div></div>" +
      '<div class="paybox card"><div class="pb-t">' + App.esc(S().meta.cardName || "البطاقة المصرفية") + "</div>" +
      '<div class="pb-v num">' + App.money0(card2) + "</div>" +
      '<div class="pb-s">' + cntBy("card") + " فاتورة</div></div>" +
      '<div class="paybox credit"><div class="pb-t">آجل (لم يُقبض)</div>' +
      '<div class="pb-v num">' + App.money0(creditDue) + "</div>" +
      '<div class="pb-s">من ' + App.money0(creditTotal) + " مبيعات آجلة</div></div>" +
      "</div>" +
      '<div class="row" style="margin-top:16px;padding-top:14px;border-top:2px solid var(--ink)">' +
      '<div style="font-size:18px;font-weight:700">المقبوض فعلياً (نقد + بطاقة)</div><div class="spacer"></div>' +
      '<div class="num" style="font-size:24px;font-weight:700">' + App.money0(cash + card2) + "</div></div>" +
      "</div></div>";

    // إقفال الصندوق — لليوم فقط
    if (stk.kind === "day") {
      var closed = null;
      S().closings.forEach(function (c) { if (c.date === stk.date) closed = c; });
      h += '<div class="card" style="margin-bottom:18px"><div class="card-head"><h3>إقفال الصندوق</h3>' +
        '<div class="spacer"></div>' + (closed ? '<span class="badge ok">أُقفل ' + App.esc(String(closed.at).slice(11)) + "</span>" : '<span class="badge warn">لم يُقفل بعد</span>') +
        "</div><div class="+ '"card-body"' + ">" +
        '<p class="muted small" style="margin-top:0">عُدّ النقد في الدرج واكتبه هنا — يقارنه البرنامج بالمفروض ويخبرك بالفرق.</p>' +
        '<div class="row"><div class="field"><label>النقد المفروض</label>' +
        '<input class="inp num" disabled value="' + App.money0(cash) + '"></div>' +
        '<div class="field"><label>النقد الفعلي في الدرج</label>' +
        '<input class="inp num" id="cashCount" type="number" step="0.25" value="' + (closed ? App.num(closed.counted) : "") + '"></div>' +
        '<button class="btn primary lg" onclick="Rep.closeDay(' + cash + ')">' + (closed ? "تحديث الإقفال" : "إقفال اليوم") + "</button></div>" +
        (closed ? '<div class="row" style="margin-top:12px"><span class="badge ' +
          (Math.abs(App.num(closed.diff)) < 0.01 ? "ok" : "bad") + '">الفرق: ' + App.money0(closed.diff) + "</span></div>" : "") +
        "</div></div>";
    }

    var det = soldDetail(inv);
    h += '<div class="card" style="margin-bottom:18px"><div class="card-head"><h3>الأصناف المباعة</h3>' +
      '<div class="spacer"></div><span class="muted small">' + det.length + " صنف · بعد خصم الإرجاعات</span></div>" +
      App.table([
        { h: "الصنف", c: function (r2) { return '<div class="name">' + App.esc(r2.name) + "</div>"; } },
        { h: "الكمية", cls: "num", c: function (r2) { return "<b>" + r2.qty + "</b>"; } },
        { h: "سعر البيع", cls: "num", c: function (r2) { return App.money0(r2.price); } },
        { h: "إجمالي البيع", cls: "num", c: function (r2) { return App.money0(r2.rev); } }
      ].concat(App.canProfit() ? [
        { h: "سعر الشراء", cls: "num", c: function (r2) { return App.money0(r2.cost); } },
        {
          h: "صافي الربح", cls: "num", c: function (r2) {
            return '<b style="color:' + (r2.prof >= 0 ? "var(--accent)" : "var(--stamp)") + '">' + App.money0(r2.prof) + "</b>";
          }
        }
      ] : []), det, { emptyIcon: "box", emptyTitle: "لم يُبع شيء في هذه الفترة", emptyText: "" }) + "</div>";

    h += '<div class="card"><div class="card-head"><h3>فواتير الفترة</h3></div>' +
      App.table([
        { h: "رقم", cls: "num", c: function (v) { return v.no; } },
        { h: "الوقت", c: function (v) { return '<span class="num small">' + App.esc(String(v.at).slice(11)) + "</span>"; } },
        { h: "النوع", c: function (v) { return v.kind === "return" ? '<span class="badge bad">إرجاع</span>' : (v.mode === "wholesale" ? '<span class="badge info">جملة</span>' : '<span class="badge ok">قطاعي</span>'); } },
        { h: "الدفع", c: function (v) { return Sales.payBadge(v); } },
        { h: "الأصناف", c: function (v) { return '<span class="sub">' + App.esc(v.items.map(function (l) { return l.name; }).join("، ").slice(0, 40)) + "</span>"; } },
        { h: "الصافي", cls: "num", c: function (v) { return "<b>" + App.money0(v.total) + "</b>"; } },
        { h: "", cls: "act", c: function (v) { return '<button class="btn sm" onclick="Sales.showInvoice(\'' + v.id + '\')">عرض</button>'; } }
      ], inv, { emptyIcon: "books", emptyTitle: "لا مبيعات في هذه الفترة", emptyText: "" }) + "</div>";

    return h;
  }

  /* تفصيل الأصناف المباعة: الكمية وسعر الشراء وسعر البيع وصافي الربح */
  function soldDetail(inv) {
    var m = {};
    inv.forEach(function (v) {
      var sign = (v.kind === "return") ? -1 : 1;
      v.items.forEach(function (l) {
        var k = l.type + ":" + l.id;
        if (!m[k]) m[k] = { name: l.name, qty: 0, cost: App.num(l.cost), price: App.num(l.price), rev: 0, prof: 0 };
        var q = sign * App.num(l.qty);
        m[k].qty += q;
        m[k].rev += q * App.num(l.price);
        m[k].prof += q * (App.num(l.price) - App.num(l.cost) - (l.au ? App.num(l.ru) : 0));   // بعد حصة المؤلف
        m[k].price = App.num(l.price);
        m[k].cost = App.num(l.cost);
      });
    });
    var out = [];
    Object.keys(m).forEach(function (k) { if (Math.abs(m[k].qty) > 0.0001) out.push(m[k]); });
    out.sort(function (a, b) { return b.prof - a.prof; });
    return out;
  }

  function setStk(k, v) { stk[k] = v; App.rerender(); }

  function closeDay(expected) {
    var el = document.getElementById("cashCount");
    var counted = App.num(el ? el.value : 0);
    var diff = counted - App.num(expected);
    var idx = -1;
    S().closings.forEach(function (c, i) { if (c.date === stk.date) idx = i; });
    var rec = {
      id: App.uid(), date: stk.date, kind: "day",
      expected: App.num(expected), counted: counted, diff: diff, at: App.nowStamp()
    };
    if (idx >= 0) S().closings[idx] = rec; else S().closings.unshift(rec);
    App.log("إقفال يوم", stk.date + " فرق " + App.money0(diff));
    App.saveNow(); App.rerender();
    if (Math.abs(diff) < 0.01) App.toast("أُقفل اليوم — الصندوق مضبوط تماماً.");
    else App.toast("أُقفل اليوم — فرق " + App.money(diff), "warn");
  }

  function detailTable(inv) {
    var det = soldDetail(inv);
    if (!det.length) return "";
    var h = "<hr><div><b>تفصيل الأصناف المباعة</b></div>" +
      "<table><thead><tr><th>الصنف</th><th>الكمية</th><th>البيع</th><th>الإجمالي</th>" +
      (App.canProfit() ? "<th>الشراء</th><th>الربح</th>" : "") + "</tr></thead><tbody>";
    var tq = 0, tr = 0, tp = 0;
    det.forEach(function (r2) {
      tq += r2.qty; tr += r2.rev; tp += r2.prof;
      h += "<tr><td>" + App.esc(r2.name) + '</td><td class="num">' + r2.qty +
        '</td><td class="num">' + App.money0(r2.price) + '</td><td class="num">' + App.money0(r2.rev) + "</td>" +
        (App.canProfit() ? '<td class="num">' + App.money0(r2.cost) + '</td><td class="num">' + App.money0(r2.prof) + "</td>" : "") +
        "</tr>";
    });
    h += '<tr><td><b>الإجمالي</b></td><td class="num"><b>' + tq + "</b></td><td></td>" +
      '<td class="num"><b>' + App.money0(tr) + "</b></td>" +
      (App.canProfit() ? '<td></td><td class="num"><b>' + App.money0(tp) + "</b></td>" : "") + "</tr>";
    h += "</tbody></table>";
    return h;
  }

  function exportStocktake() {
    var r = stkRange();
    var det = soldDetail(sales(r.from, r.to));
    if (!det.length) { App.toast("لا مبيعات في هذه الفترة.", "warn"); return; }
    App.xls("الجرد-" + r.from + "-" + r.to, "تفصيل الأصناف المباعة — " + r.label, [
      { h: "الصنف", c: function (x) { return x.name; } },
      { h: "الكمية", t: "i", sum: true, c: function (x) { return x.qty; } },
      { h: "سعر البيع", t: "n", c: function (x) { return x.price; } },
      { h: "إجمالي البيع", t: "n", sum: true, c: function (x) { return x.rev; } }
    ].concat(App.canProfit() ? [
      { h: "سعر الشراء", t: "n", c: function (x) { return x.cost; } },
      { h: "صافي الربح", t: "n", sum: true, c: function (x) { return x.prof; } }
    ] : []), det, S().meta.shopName || "");
    App.toast("نُزّل جدول الجرد.");
  }

  function printStocktake() {
    var r = stkRange();
    var inv = sales(r.from, r.to);
    var real = inv.filter(function (v) { return v.kind !== "return"; });
    var tk = takings(inv, r.from, r.to);
    var cash = tk.cash, card2 = tk.card;
    var h = '<div class="receipt a4"><h2>' + App.esc(S().meta.shopName || "المحل") + "</h2>" +
      '<div class="c">تقرير الجرد — ' + App.esc(r.label) + "</div><hr>" +
      '<div class="tot"><span>عدد الفواتير</span><span class="num">' + real.length + "</span></div>" +
      '<div class="tot"><span>إجمالي المبيعات</span><span class="num">' + App.money0(sum(inv, function (v) { return v.total; })) + "</span></div>" +
      "<hr>" +
      '<div class="tot"><span>نقداً</span><span class="num">' + App.money0(cash) + "</span></div>" +
      '<div class="tot"><span>بطاقة مصرفية</span><span class="num">' + App.money0(card2) + "</span></div>" +
      (tk.debtPaid ? '<div class="tot"><span>منها تسديد ديون</span><span class="num">' + App.money0(tk.debtPaid) + "</span></div>" : "") +
      (tk.consOut ? '<div class="tot"><span>دُفع لأصحاب المباع من الدرج</span><span class="num">−' + App.money0(tk.consOut) + "</span></div>" : "") +
      (tk.supOut ? '<div class="tot"><span>دُفع لموردين من الدرج</span><span class="num">−' + App.money0(tk.supOut) + "</span></div>" : "") +
      (tk.authOut ? '<div class="tot"><span>دُفع لمؤلفين من الدرج</span><span class="num">−' + App.money0(tk.authOut) + "</span></div>" : "") +
      (tk.expOut ? '<div class="tot"><span>مصروفات من الدرج</span><span class="num">−' + App.money0(tk.expOut) + "</span></div>" : "") +
      '<div class="tot"><span>آجل (لم يُقبض)</span><span class="num">' + App.money0(tk.due) + "</span></div>" +
      '<div class="tot g"><span>المقبوض فعلياً</span><span class="num">' + App.money0(cash + card2) + " " + App.esc(S().meta.currency) + "</span></div>" +
      "<hr>" +
      (App.canProfit() ? '<div class="tot"><span>صافي الربح</span><span class="num">' +
        App.money0(sum(inv, function (v) { return v.profit; })) + "</span></div>" : "") +
      detailTable(inv) +
      '<br><div style="display:flex;justify-content:space-between"><span>توقيع المسؤول: ..............</span>' +
      "<span>التاريخ: " + App.dateAr(App.today()) + "</span></div></div>";
    App.printHtml(h);
  }

  /* ============================================================
     الإعدادات
     ============================================================ */

  /* الإعدادات تبويبات في مصراتة وطرابلس: كل إعداد في مكانه */
  function settings() { return settingsTabs(); }

  function receiptFields(m) {
    return '<div class="field"><label>مقاس الإيصال</label><select class="inp" onchange="Rep.setMeta(\'receiptWidth\',this.value)">' +
      '<option value="80"' + (m.receiptWidth === "80" ? " selected" : "") + ">طابعة حرارية 80mm</option>" +
      '<option value="58"' + (m.receiptWidth === "58" ? " selected" : "") + ">طابعة حرارية 58mm</option>" +
      '<option value="a4"' + (m.receiptWidth === "a4" ? " selected" : "") + ">ورق A4 عادي</option></select></div>" +
      '<div class="field full"><label>طريقة طباعة الإيصال</label>' +
      '<select class="inp" onchange="Rep.setMeta(\'printMode\',this.value)">' +
      '<option value="image"' + (m.printMode !== "text" ? " selected" : "") + ">صورة — تدعم العربية على كل الطابعات</option>" +
      '<option value="text"' + (m.printMode === "text" ? " selected" : "") + ">نص — أسرع لكن قد يفسد العربي</option></select>" +
      '<div class="hint">إن ظهرت رموز غريبة بدل العربية على الطابعة الحرارية، اترك الخيار على «صورة».</div>' +
      '<button class="btn" style="margin-top:8px" onclick="Rep.testReceipt()">معاينة وطباعة إيصال تجريبي</button></div>';
  }

  function lookFields(m) {
    return '<div class="field full"><label>لون المنظومة</label><div class="theme-row">' +
      App.THEMES.map(function (t2) {
        return '<button class="theme-dot' + (m.theme === t2.k ? " on" : "") + '" title="' + App.esc(t2.t) +
          '" style="background:' + t2.c + '" onclick="Rep.setTheme(\'' + t2.k + '\')"></button>';
      }).join("") + '</div><div class="hint">اضغط اللون الذي يعجبك — يُطبَّق فوراً</div></div>' +
      '<div class="field full"><label>حجم الواجهة</label>' +
      '<div class="seg" style="max-width:560px">' +
      '<button class="' + (m.uiSize === "xs" ? "on" : "") + '" onclick="Rep.setSize(\'xs\')">صغير جداً</button>' +
      '<button class="' + (m.uiSize === "sm" ? "on" : "") + '" onclick="Rep.setSize(\'sm\')">صغير</button>' +
      '<button class="' + (m.uiSize === "md" ? "on" : "") + '" onclick="Rep.setSize(\'md\')">عادي</button>' +
      '<button class="' + (m.uiSize === "lg" ? "on" : "") + '" onclick="Rep.setSize(\'lg\')">كبير</button>' +
      '<button class="' + (m.uiSize === "xl" ? "on" : "") + '" onclick="Rep.setSize(\'xl\')">كبير جداً</button>' +
      '</div><div class="hint">يكبّر الخط والأزرار وصفوف الجداول أو يصغّرها — ' +
      'الصغير يعرض صفوفاً أكثر في الشاشة الواحدة.</div></div>';
  }

  function libsCard(title) {
    return '<div class="card"><div class="card-head"><h3>' + (title || "المكتبات والرفوف") + '</h3></div><div class="card-body">' +
      chips("libraries", "حروف المكتبات (الخزانات)", "مثال: A أو D", true) +
      '<div class="field" style="margin:14px 0"><label>عدد الرفوف في كل مكتبة</label>' +
      '<input class="inp num" type="number" min="1" max="40" value="' + App.num(S().meta.shelves) + '" onchange="Rep.setMeta(\'shelves\',this.value)"></div>' +
      chips("bookCats", "تصنيفات الكتب", "مثال: تاريخ") +
      chips("statCats", "تصنيفات القرطاسية", "مثال: مساطر") +
      chips("units", "وحدات البيع", "مثال: كرتونة") +
      "</div></div>";
  }

  function backupCard() {
    return '<div class="card full" style="grid-column:1/-1"><div class="card-head"><h3>النسخ الاحتياطي وحماية البيانات</h3>' +
      '<div class="spacer"></div><span class="muted small" id="dataPath"></span></div><div class="card-body">' +
      '<p class="muted small" style="margin-top:0;line-height:1.8">بياناتك محفوظة في ملف على هذا الجهاز فقط. يأخذ البرنامج نسخة احتياطية تلقائية أول تشغيل كل يوم، ويحتفظ بنسخة سابقة عند كل حفظ. يُنصح بنسخ مجلد البيانات على فلاشة مرة كل أسبوع.</p>' +
      '<div class="row" style="margin-bottom:14px">' +
      '<button class="btn primary" onclick="Rep.backupNow()">أخذ نسخة احتياطية الآن</button>' +
      '<button class="btn" onclick="Rep.openFolder()">فتح مجلد البيانات</button>' +
      '<button class="btn" onclick="Rep.setBackupDir()">مجلد نسخ إضافي (فلاشة)</button>' +
      '<button class="btn" onclick="Rep.exportAll()">تصدير كل البيانات (ملف واحد)</button>' +
      '<button class="btn" onclick="Rep.importAll()">استعادة من ملف</button>' +
      '</div><div id="bkList"></div></div></div>' +
      archivePage();
  }

  function linkCard() {
    return '<div class="card" style="grid-column:1/-1;border-inline-start:3px solid var(--accent)">' +
      '<div class="card-head"><h3>ربط الأجهزة</h3><div class="spacer"></div><span class="muted small" id="lnkState"></span></div>' +
      '<div class="card-body" id="lnkBody"><span class="muted small">…</span></div></div>';
  }

  function dangerCard() {
    return '<div class="card" style="grid-column:1/-1;border-inline-start:3px solid var(--stamp)">' +
      '<div class="card-head"><h3 style="color:var(--stamp)">منطقة الخطر</h3><div class="spacer"></div>' +
      '<span class="muted small">لا رجعة بعد التنفيذ</span></div><div class="card-body">' +
      '<div class="grid g2">' +
      '<div><h4 style="margin:0 0 6px">مسح جميع البيانات</h4>' +
      '<p class="muted small" style="line-height:1.7;margin:0 0 10px">يمسح المخزون والفواتير والزبائن والديون وكتب المباع والإشعارات — ' +
      "يعود البرنامج كأنك ثبّته للتو. يُؤخذ نسخة احتياطية تلقائياً قبل المسح.</p>" +
      '<button class="btn danger" onclick="Rep.wipeAll()">مسح جميع البيانات</button></div>' +
      '<div><h4 style="margin:0 0 6px">إلغاء تثبيت البرنامج</h4>' +
      '<p class="muted small" style="line-height:1.7;margin:0 0 10px">يحذف البرنامج من الجهاز مع كل البيانات والنسخ الاحتياطية. ' +
      "لن يبقى شيء.</p>" +
      '<button class="btn danger" onclick="Rep.uninstall()">إلغاء التثبيت ومسح كل شيء</button></div>' +
      "</div></div></div>";
  }

  function logCard() {
    return '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3>سجل الحركات</h3><div class="spacer"></div>' +
      '<span class="muted small">آخر 40 عملية</span></div>' +
      App.table([
        { h: "الوقت", c: function (l) { return '<span class="num small">' + App.esc(l.at) + "</span>"; } },
        { h: "العملية", c: function (l) { return App.esc(l.action); } },
        { h: "التفاصيل", c: function (l) { return '<span class="muted">' + App.esc(l.detail) + "</span>"; } }
      ], S().log.slice(0, 40), { emptyIcon: "books", emptyTitle: "لا حركات بعد", emptyText: "" }) + "</div>";
  }

  /* ---------- الإعدادات: تبويبات ----------
     كل إعداد في مكانه: ربط الفروع (كان في «المخزون والفروع») والإشعارات
     (كانت صفحة في الشريط) صارت تبويبات هنا، وفي طرابلس الموظفون والأجهزة أيضاً.
     «السجلات» في طرابلس صفحة في الشريط؛ في مصراتة «سجل الحركات» في تبويب البيانات */
  var setTab = "general";
  var SET_TABS = [
    { k: "general", t: "عام", perm: "settings" },
    { k: "print", t: "الطباعة واللاصقات", perm: "settings" },
    { k: "staff", t: "الموظفون والصلاحيات", perm: "staff", x4: "staff" },
    { k: "devices", t: "الأجهزة والفروع", perm: ["settings", "devices"] },
    { k: "notify", t: "الإشعارات", perm: "settings" },
    { k: "data", t: "النسخ الاحتياطي والبيانات", perm: "settings" },
    /* منظومة خوارزم: لصاحب المنظومة، برمز */
    { k: "dev", t: "خيارات المطور", perm: "settings", x4: "devOpts" }
  ];

  function setTabs() {
    return SET_TABS.filter(function (t) {
      if (t.k === "devices" && App.devOff && App.devOff("feat:phone")) return false;
      return (!t.x4 || (App.feat && App.feat(t.x4))) && App.can(t.perm);
    });
  }

  function goSetTab(k) { setTab = k; App.rerender(); }

  function settingsTabs() {
    /* #/settings?tab=devices: من زر في صفحة أخرى، أو من رابط صفحة قديمة (#/notify) */
    var q = /[?&]tab=([a-z]+)/.exec(location.hash || "");
    if (q) {
      setTab = q[1];
      try { history.replaceState(null, "", "#/settings"); } catch (e) { }
    }
    var tabs = setTabs(), ok = false;
    tabs.forEach(function (t) { if (t.k === setTab) ok = true; });
    if (!ok && tabs.length) setTab = tabs[0].k;
    var one = !!(App.feat && App.feat("single"));
    var h = '<div class="row" style="margin-bottom:16px"><div class="seg set-seg">' +
      tabs.map(function (t) {
        return '<button class="' + (t.k === setTab ? "on" : "") + '" data-tab="' + t.k + '" onclick="Rep.setTab(\'' + t.k + '\')">' +
          App.esc(one && t.k === "devices" ? "الأجهزة وتطبيق الهاتف" : t.t) + "</button>";
      }).join("") + "</div></div>";
    if (setTab === "print") return h + setPrint();
    if (setTab === "staff") return h + Staff.page();
    if (setTab === "devices") return h + (one ? setPhone() : setDevices());
    if (setTab === "notify") return h + Notify.page();
    if (setTab === "data") return h + setData();
    if (setTab === "dev") return h + setDev();
    return h + setGeneral();
  }

  /* ---------- منظومة خوارزم: خيارات المطور ----------
     تنفتح برمز صاحب المنظومة (المحرك يفحصه ببصمته)، وتنقفل بعد 20 دقيقة أو لما يتسكّر البرنامج.
     ما ينطفي يتحفظ في بيانات المكتبة (meta.dev.off) فيوصل كل أجهزتها */
  var devOpen = 0, devTokV = "";
  var DEV_FEATS_UI = [
    ["feat:staff", "الموظفين وتسجيل الدخول بكلمة السر"],
    ["feat:firstCount", "«الجرد الأول» في صفحة الجرد"],
    ["feat:zeroPrice", "سؤال سعر الكتاب اللي سعره صفر عند البيع"],
    ["feat:isbn", "البحث عن بيانات الكتاب في الإنترنت بالباركود"],
    ["feat:net", "مؤشر الإنترنت فوق جنب التاريخ"],
    ["feat:phone", "تبويب «الأجهزة وتطبيق الهاتف» في الإعدادات"]
  ];
  function devIsOpen() { return devOpen > 0 && Date.now() - devOpen < 20 * 60000; }
  /* رمز مؤقت من المحرك بعد فتح خيارات المطور (20 دقيقة) — يلزم لتشغيل/إطفاء المساعد من هنا */
  function devTok() { return devIsOpen() ? devTokV : ""; }
  function setDev() {
    if (!devIsOpen()) {
      devOpen = 0;
      return '<div class="card" style="max-width:560px"><div class="card-head"><h3>🔒 خيارات المطور</h3></div><div class="card-body">' +
        '<p class="muted" style="line-height:1.8;margin:0 0 12px">لصاحب المنظومة بس: تشغيل وإطفاء الصفحات والمميزات، ومعلومات الترخيص. اكتب رمز المطور.</p>' +
        '<div class="row" style="gap:8px"><input class="inp" type="password" id="devCode" autocomplete="off" placeholder="رمز المطور" style="flex:1" ' +
        'onkeydown="if(event.key===\'Enter\'){event.preventDefault();Rep.devUnlock();}">' +
        '<button class="btn primary" id="devGo" onclick="Rep.devUnlock()">افتح</button></div>' +
        '<div id="devMsg" class="small" style="margin-top:8px;color:#b3261e"></div></div></div>';
    }
    var off = (S().meta.dev && S().meta.dev.off) || {};
    var tg = function (k, label) {
      var on = !off[k];
      return '<label class="dev-tg' + (on ? "" : " off") + '"><input type="checkbox" data-dev="' + App.esc(k) + '" ' + (on ? "checked " : "") +
        'onchange="Rep.devSet(this.getAttribute(\'data-dev\'), !this.checked)"><span>' + App.esc(label) + "</span></label>";
    };
    setTimeout(devLoad, 0);
    return '<div class="grid g2">' +
      '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3>الصفحات في الشريط الجانبي</h3><div class="spacer"></div>' +
      '<span class="muted small">اللي تطفيها تختفي من كل أجهزة المكتبة. لوحة اليوم ونقطة البيع والإعدادات ما تنطفيش.</span></div><div class="card-body"><div class="dev-grid">' +
      App.devPages().map(function (p) { return tg("page:" + p[0], p[1]); }).join("") + "</div></div></div>" +
      '<div class="card"><div class="card-head"><h3>المميزات</h3></div><div class="card-body"><div class="dev-grid" style="grid-template-columns:1fr">' +
      DEV_FEATS_UI.map(function (f) { return tg(f[0], f[1]); }).join("") + "</div></div></div>" +
      '<div class="card"><div class="card-head"><h3>مصادر البحث عن الكتاب</h3></div><div class="card-body"><div class="dev-grid" style="grid-template-columns:1fr">' +
      Inv.isbnSrcList().map(function (x) { return tg("isbn:" + x[0], x[1]); }).join("") + "</div></div></div>" +
      (typeof AI !== "undefined" ? AI.devRow() : "") +
      '<div class="card"><div class="card-head"><h3>معلومات</h3></div><div class="card-body"><div class="dev-info" id="devInfo"><span class="muted">يجيب المعلومات…</span></div></div></div>' +
      '<div class="card"><div class="card-head"><h3>أدوات</h3></div><div class="card-body"><div class="row" style="gap:8px;flex-wrap:wrap">' +
      '<button class="btn" onclick="Rep.backupNow()">نسخة احتياطية الآن</button>' +
      '<button class="btn" onclick="Rep.devNet()">فحص الإنترنت الآن</button>' +
      '<button class="btn" onclick="Rep.devLog()">اعرض سجل البرنامج</button>' +
      (App.feat("panel") ? '<button class="btn" onclick="Rep.panelNow()">ابعت تقرير للوحة المطور توّا</button>' : "") +
      '<button class="btn ghost" onclick="Rep.devLock()">🔒 اقفل خيارات المطور</button></div>' +
      '<div id="devLogBox" style="margin-top:12px"></div></div></div></div>';
  }
  function devLoad() {
    var box = document.getElementById("devInfo");
    if (!box) return;
    Promise.all([
      App.apiJson("/api/info").catch(function () { return null; }),
      fetch("/api/act/status", { headers: { "X-Qirtasiya": "1" } }).then(function (r) { return r.json(); }).catch(function () { return null; }),
      App.apiJson("/api/panel/status").catch(function () { return null; })
    ]).then(function (rs) {
      var info = rs[0] || {}, st = rs[1] || {}, pn = rs[2] || {};
      var host = document.getElementById("devInfo");
      if (!host) return;
      var lic = !st.required ? "بلا ترخيص (نسخة تجربة)" : !st.active ? "مقفولة — تستنى كود" : st.forever ? "مدى الحياة (بيع)" : "اشتراك لين " + (st.until || "?");
      var rows = [
        ["المنظومة", (info.app || "") + " — v" + (info.version || "?") + (info.build ? " · " + info.build : "")],
        ["رقم الترخيص", st.licNo || "—"],
        ["الترخيص", lic],
        ["هذا الجهاز", App.isSecond && App.isSecond() ? "كمبيوتر ثاني" : "الكمبيوتر الرئيسي"],
        ["مجلد البيانات", info.dataDir || "—"],
        ["لوحة المطور", !pn.on ? "مش مربوطة في هذه النسخة" : pn.error ? "ما وصلتش: " + pn.error : pn.lastOk ? "متصلة — آخر تقرير " + pn.lastOk : "يستنى أول تقرير…"]
      ];
      host.innerHTML = rows.map(function (r) { return "<span class=\"muted\">" + App.esc(r[0]) + "</span><b>" + App.esc(r[1]) + "</b>"; }).join("");
    });
  }
  function devUnlock() {
    var el = document.getElementById("devCode"), msg = document.getElementById("devMsg"), go = document.getElementById("devGo");
    if (!el) return;
    if (go) go.disabled = true;
    App.apiJson("/api/dev-unlock", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: el.value })
    }).then(function (r) {
      if (go) go.disabled = false;
      if (r && r.ok) { devOpen = Date.now(); devTokV = r.tok || ""; App.rerender(); return; }
      if (msg) msg.textContent = (r && r.error) || "الرمز غلط";
      el.select();
    }).catch(function () { if (go) go.disabled = false; if (msg) msg.textContent = "ما قدرناش نفحصو الرمز الحين."; });
  }
  function devSet(k, isOff) {
    if (!devIsOpen()) { App.toast("خيارات المطور انقفلت — افتحها بالرمز من جديد.", "warn"); App.rerender(); return; }
    var m = S().meta;
    m.dev = m.dev || {};
    m.dev.off = m.dev.off || {};
    if (isOff) m.dev.off[k] = 1; else delete m.dev.off[k];
    App.log("خيارات المطور", (isOff ? "أُطفئ: " : "شُغّل: ") + k);
    App.save();
    App.rebuildNav();
    if (k === "feat:net") { App.netStart(); App.netCheck(); }
    if (k === "feat:staff" && typeof Staff !== "undefined" && Staff.boot) Staff.boot();
    App.rerender();
  }
  function devNet() {
    App.toast("يفحص الاتصال…", "");
    fetch("/api/net", { headers: { "X-Qirtasiya": "1" } }).then(function (r) { return r.json(); }).then(function (r) {
      App.toast(r && r.online ? "متصل بالإنترنت ✓" : "غير متصل بالإنترنت", r && r.online ? "ok" : "bad");
      App.netCheck();
    }).catch(function () { App.toast("ما قدرناش نفحصو.", "bad"); });
  }
  function devLog() {
    var box = document.getElementById("devLogBox");
    if (!box) return;
    App.apiJson("/api/log-tail").then(function (r) {
      box.innerHTML = '<div class="dev-log">' + App.esc((r && r.log) || "السجل فاضي") + "</div>";
    }).catch(function () { box.textContent = "ما قدرناش نقرو السجل."; });
  }
  function devLock() { devOpen = 0; devTokV = ""; App.rerender(); }

  /* ---------- لوحة المطور (قرار 0034) ----------
     كل دقيقة: الأعداد وحالة خيارات المطور للمحرك (يبعتها للوحة مع تقريره كل 10 دقائق)، والرد أوامر الواجهة:
     الصفحات والمميزات، رسالة صاحب المنظومة، وبيانات المكتبة. سعر الشراء والربح وكلمات السر ما يطلعوش أبداً */
  var panelT = null, panelBusy = false;
  function panelDrop(k) { return /cost|profit/i.test(k) || /^(pass(word)?|pin|pw|hash|salt|secret|token|key)$/i.test(k); }
  function panelClean(v, depth) {
    if (Array.isArray(v)) return v.map(function (x) { return panelClean(x, depth + 1); });
    if (v && typeof v === "object") {
      if (depth > 5) return undefined;
      var o = {};
      for (var k in v) {
        if (!Object.prototype.hasOwnProperty.call(v, k) || panelDrop(k)) continue;
        var c = panelClean(v[k], depth + 1);
        if (c !== undefined) o[k] = c;
      }
      return o;
    }
    return v;
  }
  function panelFacts() {
    var s = S(), t = App.today(), inv = 0, sales = 0, debts = 0;
    (s.invoices || []).forEach(function (i) { if (i.date === t && i.kind !== "return") { inv++; sales += App.num(i.total); } });
    (s.customers || []).forEach(function (c) { var b = App.num(c.balance); if (b > 0) debts += b; });
    return {
      name: s.meta.shopName || "", books: (s.books || []).length, stationery: (s.stationery || []).length,
      customers: (s.customers || []).length, debts: App.r3(debts), invToday: inv, salesToday: App.r3(sales), staff: (s.staff || []).length,
      dev: {
        off: (s.meta.dev && s.meta.dev.off) || {}, pages: App.devPages(),
        feats: DEV_FEATS_UI.map(function (f) { return [f[0].slice(5), f[1]]; }), isbn: Inv.isbnSrcList()
      }
    };
  }
  function panelSnap() {
    var s = S(), since = App.addDays ? App.addDays(App.today(), -90) : new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    var recent = function (arr) { return (arr || []).filter(function (x) { return String(x.date || x.at || "") >= since; }); };
    return {
      at: Date.now(), name: s.meta.shopName || "",
      books: panelClean(s.books || [], 0), stationery: panelClean(s.stationery || [], 0),
      customers: panelClean(s.customers || [], 0), suppliers: panelClean(s.suppliers || [], 0),
      invoices: panelClean(recent(s.invoices), 0), payments: panelClean(recent(s.payments), 0), expenses: panelClean(recent(s.expenses), 0)
    };
  }
  function panelPost(path, body) {
    return App.apiJson(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: body });
  }
  function panelAck(id, ok, msg) { panelPost("/api/panel/ack", JSON.stringify({ id: id, ok: !!ok, msg: msg || "" })).catch(function () { }); }
  function panelCmd(c) {
    if (!c || !c.id) return;
    var m = S().meta;
    if (c.type === "dev") {
      m.dev = m.dev || {};
      m.dev.off = {};
      Object.keys(c.off || {}).forEach(function (k) { if (/^(page|feat|isbn):/.test(k)) m.dev.off[k] = 1; });
      App.log("لوحة المطور", "الصفحات والمميزات تغيّرت من لوحة صاحب المنظومة");
      App.save();
      App.rebuildNav();
      App.netStart();
      if (typeof Staff !== "undefined" && Staff.boot) Staff.boot();
      App.rerender();
      panelAck(c.id, true, "تغيّرت");
    } else if (c.type === "msg") {
      m.panelMsg = { mid: String(c.mid || c.id), text: String(c.text || "").slice(0, 1000), at: Date.now() };
      App.save();
      App.paintPanelMsg();
      panelAck(c.id, true, "وصلت");
    } else if (c.type === "data") {
      var snap;
      try { snap = JSON.stringify(panelSnap()); } catch (e) { panelAck(c.id, false, String(e && e.message)); return; }
      panelPost("/api/panel/data", snap).then(function (r) {
        panelAck(c.id, !!(r && r.ok), r && r.ok ? "انبعتت (" + Math.max(1, Math.round(r.size / 1024)) + " ك.ب)" : (r && r.error) || "ما انبعتتش");
      }).catch(function () { panelAck(c.id, false, "ما انبعتتش"); });
    }
  }
  function panelTick() {
    if (panelBusy || !S() || !S().meta) return;
    var body;
    try { body = JSON.stringify(panelFacts()); } catch (e) { return; }
    panelBusy = true;
    panelPost("/api/panel/facts", body).then(function (r) { (r && r.cmds || []).forEach(panelCmd); })
      .catch(function () { }).then(function () { panelBusy = false; });
  }
  function panelStart() {
    if (panelT || !App.feat("panel")) return;
    panelT = setInterval(panelTick, 60000);
    setTimeout(panelTick, 4000);
  }
  function panelNow() {
    panelTick();
    App.apiJson("/api/panel/now", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(function () {
      App.toast("انبعت للوحة المطور — شوف حالتها بعد شوية", "ok");
      setTimeout(devLoad, 8000);
    }).catch(function () { });
  }

  function setGeneral() {
    var m = S().meta;
    var h = '<div class="grid g2">';
    h += '<div class="card"><div class="card-head"><h3>بيانات المكتبة</h3></div><div class="card-body"><div class="form-grid">' +
      inp("shopName", "اسم المكتبة", m.shopName, true) +
      inp("phone", "رقم الهاتف", m.phone) +
      inp("currency", "رمز العملة", m.currency) +
      inp("address", "العنوان", m.address, true) +
      inp("cardName", "اسم البطاقة على التقارير", m.cardName, true) +
      '<div class="field full"><label>شعار المكتبة</label><div class="row" style="gap:12px;align-items:center">' +
      (m.logo ? '<img class="set-logo" src="' + m.logo + '" alt="الشعار">' : '<span class="muted small">لا شعار بعد</span>') +
      '<button class="btn" onclick="Rep.pickLogo()">' + (m.logo ? "تغيير الشعار" : "رفع الشعار") + "</button>" +
      (m.logo ? '<button class="btn ghost" onclick="Rep.dropLogo()">إزالة</button>' : "") +
      '</div><div class="hint">يظهر أعلى أوراق «تصدير الكتب» في Excel و PDF.</div></div>' +
      "</div></div></div>";
    h += '<div class="card"><div class="card-head"><h3>المظهر</h3></div><div class="card-body"><div class="form-grid">' +
      lookFields(m) + "</div></div></div>";
    if (typeof AI !== "undefined") h += AI.settingsCard();
    h += '<div style="grid-column:1/-1">' + libsCard("الخزائن والرفوف والتصنيفات") + "</div>";
    return h + "</div>";
  }

  function setPrint() {
    var m = S().meta, L = Labels.cfg();
    function row(k, v) { return "<tr><td>" + k + '</td><td class="num"><b>' + v + "</b></td></tr>"; }
    return '<div class="grid g2">' +
      '<div class="card"><div class="card-head"><h3>إيصال البيع</h3></div><div class="card-body"><div class="form-grid">' +
      receiptFields(m) + inp("footer", "عبارة أسفل الإيصال", m.footer, true) +
      "</div></div></div>" +
      '<div class="card"><div class="card-head"><h3>لاصقات الباركود</h3><div class="spacer"></div>' +
      '<button class="btn sm" onclick="Labels.settings()">تعديل المقاس</button></div><div class="card-body">' +
      '<table class="tbl set-kv"><tbody>' +
      row("مقاس اللاصقة", App.num(L.w) + " × " + App.num(L.h) + " مم") +
      row("دقة طابعة اللاصقات", App.num(L.dpi) + " نقطة/إنش") +
      row("السعر على اللاصقة", L.showPrice ? "يُطبع" : "لا يُطبع") +
      row("المكان (المكتبة والرف)", L.showLoc ? "يُطبع" : "لا يُطبع") +
      row("أقصى حروف للاسم", App.num(L.maxChars)) +
      "</tbody></table>" +
      '<p class="muted small" style="line-height:1.9;margin:12px 0">اللاصقات تُطبع على طابعة لاصقات حرارية، مثل <bdi dir="ltr">Xprinter XP-365B</bdi>. ' +
      "الكتاب الذي ليس عليه باركود يُولَّد له رمز ويُطبع على لاصقة تُلصق عليه، ثم يُباع بالقارئ مثل غيره.</p>" +
      '<button class="btn" onclick="location.hash=\'#/labels\'">فتح «طباعة اللاصقات»</button>' +
      "</div></div></div>";
  }

  function setDevices() {
    var h = "";
    if (App.can("settings")) {
      h += '<div class="grid g2" style="margin-bottom:16px">' +
        '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3>التحديث</h3></div><div class="card-body" id="syncBox">' +
        '<span class="muted small">…</span></div></div>' +
        '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3 id="devTitle">الأجهزة المربوطة</h3><div class="spacer"></div>' +
        '<span class="muted small" id="devCount"></span></div><div class="card-body" id="devList">' +
        '<span class="muted small">…</span></div></div>' + linkCard() +
        '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3>ربط الفروع والمشاهدة من التلفون</h3>' +
        '<div class="spacer"></div><span id="syncState"></span></div><div class="card-body">' + Stock.linkBlock() + "</div></div></div>";
      setTimeout(function () { loadLink(); loadDevs(); if (Stock.afterRender) Stock.afterRender(); }, 0);
    }
    if (App.feat && App.feat("devices") && App.can("devices")) h += Staff.devicesPage();
    return h;
  }

  /* ---------- النسخة العامة: «تطبيق الهاتف» (single) ----------
     مكتبة واحدة بلا فروع ولا جهاز ثانٍ، فالتبويب شيء واحد: عنوان خادم الربط وكلمة سره، ثم رابط التطبيق
     للهاتف والهواتف المربوطة. خادم الربط لكل زبون وحده (docs/khwarizm-link-server.md)، والتطبيق نفسه
     يُفتح منه (‎/app) — لا موقع آخر. الربط هنا يفعل الاثنين معاً: ربط البرنامج (قائمة الكتب للهاتف)
     و«إعداد الربط» في الشاشة (طلبات البيع والتعديل الآتية من الهاتف) */
  function setPhone() {
    var h = '<div class="grid" style="grid-template-columns:1fr">' +
      '<div class="card" style="border-inline-start:3px solid var(--accent)"><div class="card-head"><h3 id="phTitle">الأجهزة وتطبيق الهاتف</h3>' +
      '<div class="spacer"></div><span class="muted small" id="phState"></span></div>' +
      '<div class="card-body" id="phBody"><span class="muted small">…</span></div></div>' +
      '<div class="card"><div class="card-head"><h3 id="devTitle">الأجهزة المربوطة</h3><div class="spacer"></div>' +
      '<span class="muted small" id="devCount"></span></div><div class="card-body" id="devList">' +
      '<span class="muted small">…</span></div></div></div>';
    setTimeout(loadPhone, 0);
    return h;
  }

  function loadPhone() {
    if (!document.getElementById("phBody")) return;
    App.apiJson("/api/link").then(function (r) {
      link = r && r.ok ? r.data : null;
      paintPhone();
    }).catch(function () { paintPhone(); });
  }

  function paintPhone() {
    var host = document.getElementById("phBody"), st = document.getElementById("phState");
    if (!host) return;
    var L = link || {}, linked = !!(L.linked && L.role), sy = S().sync || {};
    if (!linked) {
      if (st) st.textContent = "غير مربوط";
      var dl = document.getElementById("devList");
      if (dl) dl.innerHTML = '<span class="muted small">تظهر الأجهزة والهواتف هنا بعد الربط.</span>';
      host.innerHTML =
        '<p class="muted small" style="line-height:1.9;margin:0 0 14px">المنظومة تعمل كاملة على كمبيوتر واحد بدون هذا. الربط يضيف: ' +
        "<b>كمبيوترات ثانية</b> في نفس المكتبة (بلا حد للعدد) تبيع وتضيف وتتزامن مع الكمبيوتر الرئيسي كل دقيقة، " +
        "و<b>تطبيق الهاتف</b>: البيع والبحث في الكتب والتعديل والجرد من التلفون. كل هذا يمرّ على الكمبيوتر الرئيسي أولاً. " +
        "يحتاج «خادم ربط» خاصاً بمكتبتك على الإنترنت (يُجهَّز مرة واحدة) — عنوانه وكلمة سره يُكتبان هنا.</p>" +
        '<div class="form-grid">' +
        '<div class="field full"><label>عنوان خادم الربط</label><input class="inp" id="phUrl" dir="ltr" style="text-align:left" placeholder="https://xxxx.workers.dev" value="' + App.esc(sy.url || "") + '"></div>' +
        '<div class="field full"><label>كلمة سر الربط</label><input class="inp" id="phKey" dir="ltr" style="text-align:left" value="' + App.esc(sy.key || "") + '"></div>' +
        '<div class="field full"><label>اسم هذا الجهاز أو اسمك</label><input class="inp" id="phDev" placeholder="مثلاً: كمبيوتر المحل، أو لابتوب أحمد"></div>' +
        "</div>" +
        '<div class="grid g2" style="margin-top:14px">' +
        '<div><h4 style="margin:0 0 6px">هذا الكمبيوتر الرئيسي</h4>' +
        '<p class="muted small" style="line-height:1.7;margin:0 0 10px">كمبيوتر المحل اللي فيه البيانات. يُربط هو أولاً، ومنه رابط تطبيق الهاتف.</p>' +
        '<button class="btn primary" id="phGo" onclick="Rep.phoneLink()">هذا الكمبيوتر الرئيسي — اربط</button></div>' +
        '<div><h4 style="margin:0 0 6px">كمبيوتر ثانٍ في نفس المكتبة</h4>' +
        '<p class="muted small" style="line-height:1.7;margin:0 0 10px">ياخذ نسخة من الكمبيوتر الرئيسي، وما تبيعه أو تضيفه هنا يوصله. ' +
        "الرئيسي لازم يكون مربوطاً قبله.</p>" +
        '<button class="btn" id="phSecond" onclick="Rep.phoneSecond()">اربطه كمبيوتراً ثانياً</button></div></div>' +
        '<div class="row" style="margin-top:12px"><button class="btn ghost" onclick="Stock.workerSetup()">كيف أجهّز خادم الربط؟</button></div>';
      return;
    }
    if (st) st.textContent = L.error ? "يحاول…" : "مربوط";
    if (L.role !== "main") {
      /* كمبيوتر ثانٍ: بياناته من الرئيسي، ورابط الهاتف وفك ربط الأجهزة من هناك */
      var rows = ["<b>هذا كمبيوتر ثانٍ</b>" + (L.main ? " — الكمبيوتر الرئيسي: " + App.esc(L.main) : ""),
        "آخر مزامنة: " + (L.lastOk ? '<span class="num">' + App.esc(L.lastOk) + "</span>" : "لم تتم بعد")];
      if (L.waiting) rows.push('ينتظر الكمبيوتر الرئيسي: <b class="num">' + L.waiting + "</b> عملية — تصله في المزامنة القادمة");
      if (L.failed) rows.push('<span style="color:var(--stamp)">رفض الكمبيوتر الرئيسي ' + L.failed + " عملية</span>");
      if (L.error) rows.push('<span style="color:var(--stamp)">' + App.esc(L.error) + "</span>");
      host.innerHTML = '<div style="line-height:2">' + rows.join("<br>") + "</div>" +
        '<p class="muted small" style="line-height:1.8;margin:10px 0 0">يتزامن مع الكمبيوتر الرئيسي كل دقيقة. رابط تطبيق الهاتف تلقاه في الكمبيوتر الرئيسي.</p>' +
        '<div class="row" style="margin-top:12px"><button class="btn primary" id="lnkNow" onclick="Rep.syncDevicesNow(this)">↻ حدّث الآن</button></div>';
      loadDevs();
      return;
    }
    var appUrl = (typeof Stock !== "undefined" && Stock.appLink) ? Stock.appLink() : "";
    host.innerHTML =
      '<div style="line-height:2"><b>هذا الكمبيوتر الرئيسي</b><br>خادم الربط: <span class="num" dir="ltr">' + App.esc(sy.url || L.url || "") + "</span><br>" +
      "آخر تحديث: " + (L.lastOk ? '<span class="num">' + App.esc(L.lastOk) + "</span>" : "لم يتم بعد") +
      (L.error ? '<br><span style="color:var(--stamp)">' + App.esc(L.error) + "</span>" : "") + "</div>" +
      (appUrl ? '<div style="margin-top:12px"><div class="muted small" style="margin-bottom:5px">رابط التطبيق للهاتف (يفتح مربوطاً)</div>' +
        '<div style="display:flex;gap:8px;align-items:stretch"><input class="inp" id="phLink" readonly value="' + App.esc(appUrl) +
        '" style="flex:1;font-family:monospace;direction:ltr;text-align:left">' +
        '<button class="btn sm" onclick="Stock.copyBox(\'phLink\')">نسخ</button></div>' +
        '<div class="muted small" style="margin-top:6px;line-height:1.8">أرسله للهاتف (واتساب) وافتحه هناك مرة. الآيفون: افتحه في سفاري ← مشاركة ← ' +
        "«إضافة إلى الشاشة الرئيسية». أندرويد: الصقه في أول شاشة من التطبيق. فيه كلمة سر الربط: لهواتف المحل وحدها.</div></div>" : "") +
      '<details style="margin-top:12px"><summary class="muted small" style="cursor:pointer">كمبيوتر ثانٍ في نفس المكتبة؟</summary>' +
      '<div class="muted small" style="line-height:1.9;margin-top:6px">ثبّت المنظومة عليه، وفي «أهلاً بك» اضغط «هذا كمبيوتر ثانٍ للمكتبة»، ' +
      "واكتب عنوان خادم الربط وكلمة سره (نفسهما اللي فوق) ← «اربطه كمبيوتراً ثانياً». بلا حد للعدد، وكلها تظهر في القائمة تحت.</div></details>" +
      '<details style="margin-top:8px"><summary class="muted small" style="cursor:pointer">موقع التطبيق للآيفون</summary>' +
      '<div style="display:flex;gap:8px;margin-top:8px"><input class="inp" id="phSite" dir="ltr" style="flex:1;text-align:left" value="' +
      App.esc((typeof Stock !== "undefined" && Stock.appSite) ? Stock.appSite() : "") + '">' +
      '<button class="btn sm" onclick="Rep.phoneSite()">حفظ</button></div>' +
      '<div class="muted small" style="margin-top:5px">غيّره فقط إن رُفع التطبيق على موقع آخر.</div></details>' +
      '<div class="row" style="margin-top:14px">' +
      '<button class="btn primary" id="lnkNow" onclick="Rep.syncDevicesNow(this)">↻ تحديث الأجهزة والهواتف الآن</button>' +
      '<label class="btn ghost" style="gap:6px"><input type="checkbox" ' + (S().meta.phoneSales !== false ? "checked" : "") +
      ' onchange="Stock.setPhoneSales(this.checked)"> قبول البيع من التلفون</label>' +
      /* منظومة خوارزم: ربط ChatGPT يشوف مجموع الربح (اليوم والشهر) بس لو هذا مشغّل — مطفي من الأول */
      (App.feat("chatgpt") && Stock.setShareProfit ?
        '<label class="btn ghost" style="gap:6px" title="ربح اليوم وربح الشهر بس، لربط ChatGPT. سعر الشراء لكل كتاب ما يطلعش."><input type="checkbox" ' +
        (Stock.shareProfitOn() ? "checked" : "") + ' onchange="Stock.setShareProfit(this.checked)"> مشاركة مجموع الربح</label>' : "") +
      '<div class="spacer"></div><button class="btn" onclick="Rep.phoneStop()">أوقف الربط</button></div>';
    loadDevs();
  }

  function phoneVals() {
    var u = document.getElementById("phUrl"), k = document.getElementById("phKey"), n = document.getElementById("phDev");
    var url = String(u ? u.value : "").trim().replace(/\/+$/, ""), key = String(k ? k.value : "").trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    if (!url || !key) { App.toast("اكتب عنوان خادم الربط وكلمة سره.", "warn"); return null; }
    return { url: url, key: key, name: String(n ? n.value : "").trim() };
  }

  function phoneLink() {
    var v = phoneVals();
    if (!v) return;
    if (!v.name) v.name = "كمبيوتر المحل";
    doLink("main", v, false);
  }

  /* كمبيوتر ثانٍ لنفس المكتبة: فرعها واحد («shop») فلا يُسأل عنه */
  function phoneSecond() {
    var v = phoneVals();
    if (!v) return;
    if (!v.name) v.name = "كمبيوتر ثانٍ";
    v.branch = (S().branch && S().branch.id) || "shop";
    doLink("second", v, false);
  }

  function phoneSite() {
    var e = document.getElementById("phSite");
    var u = String(e ? e.value : "").trim().replace(/\/+$/, "");
    if (u && !/^https?:\/\//i.test(u)) u = "https://" + u;
    S().sync.site = u;
    App.save();
    App.toast("حُفظ موقع التطبيق.");
    paintPhone();
  }

  function phoneStop() {
    App.confirm("يوقف ربط تطبيق الهاتف: الهواتف لا ترى الكتب ولا تبيع بعدها حتى تُربط من جديد. متأكد؟", function () {
      linkCmd("stop").then(function () {
        /* وطلبات الهاتف في الشاشة تتوقف معه */
        S().sync.url = ""; S().sync.key = ""; S().sync.lastHash = "";
        App.save();
        App.toast("أُوقف ربط تطبيق الهاتف.");
        App.rerender();
      }).catch(function (e) { App.toast(e.message, "bad"); });
    }, { yes: "أوقف الربط", danger: true });
  }

  /* أجهزة الفرع وآخر تحديث لكل جهاز (من خادم الربط)، وهواتفه بأسمائها وحالتها */
  function ago(ms) {
    var m = Math.max(0, Math.round(ms / 60000));
    if (m < 1) return "الآن";
    if (m < 60) return "قبل " + (m === 1 ? "دقيقة" : m === 2 ? "دقيقتين" : m + (m <= 10 ? " دقائق" : " دقيقة"));
    if (m < 1440) { var hh = Math.round(m / 60); return "قبل " + (hh === 1 ? "ساعة" : hh === 2 ? "ساعتين" : hh + (hh <= 10 ? " ساعات" : " ساعة")); }
    var d = Math.round(m / 1440);
    return "قبل " + (d === 1 ? "يوم" : d === 2 ? "يومين" : d + (d <= 10 ? " أيام" : " يوماً"));
  }
  function agoStamp(st) {
    var t = Date.parse(String(st || "").replace(" ", "T"));
    return isNaN(t) ? "" : ago(Date.now() - t);
  }
  var BR_EVERY = [{ m: 60, t: "تلقائي: كل ساعة" }, { m: 360, t: "تلقائي: كل 6 ساعات" }, { m: 720, t: "تلقائي: مرتين في اليوم" }, { m: 1440, t: "تلقائي: مرة في اليوم" }];
  function cityName() { var b = S().branch || {}; return b.city || b.name || b.id || ""; }

  /* «التحديث»: داخل الفرع (الأجهزة والهواتف، كل دقيقة) والفروع فيما بينها (مرتين في اليوم افتراضياً) — زرّان منفصلان */
  function paintSyncBox() {
    var host = document.getElementById("syncBox");
    if (!host) return;
    var L = link || {}, linked = !!(L.linked && L.role);
    var others = (L.remotes || []).map(function (r) { return r.name || r.city || r.id; }).filter(Boolean);
    var every = App.num(L.branchEvery) || 720, opt = BR_EVERY.slice();
    if (!opt.some(function (o) { return o.m === every; })) opt.push({ m: every, t: "تلقائي: كل " + every + " دقيقة" });
    var devAt = L.lastOk ? agoStamp(L.lastOk) : "", brAt = L.catAt ? agoStamp(L.catAt) : "";
    host.innerHTML = '<div class="sync-two">' +
      '<div class="sync-pane"><h4>الأجهزة والهواتف — داخل فرع ' + App.esc(cityName()) + "</h4>" +
      '<p class="muted small">' + (linked ? "آخر تحديث: " + (devAt || "لم يتم بعد") : "اربط أجهزة الفرع من «ربط الأجهزة» تحت") +
      " · البيع من الهاتف يوصل خلال دقيقة</p>" +
      '<div class="inp sync-fixed">تلقائي: كل دقيقة (اللي تبدّل بس)</div>' +
      (L.deltaOld ? '<p class="small" style="color:var(--stamp)">خادم الربط يحتاج كوده الجديد باش الهواتف تتحدّث كل دقيقة: «خطوات الربط» تحت ← انسخ الكود ← الصقه في Cloudflare مكان القديم ← Deploy.</p>' : "") +
      '<button class="btn primary" style="width:100%" onclick="Rep.syncDevicesNow(this)">↻ تحديث الأجهزة والهواتف</button></div>' +
      '<div class="sync-pane"><h4>الفروع — ' + App.esc(cityName()) + (others.length ? " ↔ " + App.esc(others.join("، ")) : "") + "</h4>" +
      '<p class="muted small">' + (linked ? "آخر تحديث: " + (brAt || "لم يتم بعد") : "تحتاج ربط هذا الجهاز أولاً: «ربط الأجهزة» تحت ← «هذا جهاز المحل» (على كمبيوتر المحل)") + "</p>" +
      '<select class="inp" onchange="Rep.setBranchEvery(this.value)"' + (linked ? "" : " disabled") + ">" +
      opt.map(function (o) { return '<option value="' + o.m + '"' + (o.m === every ? " selected" : "") + ">" + App.esc(o.t) + "</option>"; }).join("") +
      "</select>" +
      '<button class="btn" style="width:100%" onclick="Rep.syncBranchesNow(this)">↻ تحديث الفروع</button></div></div>';
  }

  /* زرّا التحديث يعملان من صفحة «المخزون والفروع» أيضاً، قبل أن تُفتح الإعدادات */
  function ensureLink() {
    if (link) return Promise.resolve(link);
    return App.apiJson("/api/link").then(function (r) { link = r && r.ok ? r.data : null; return link; }).catch(function () { return null; });
  }

  function busyBtn(b, on) { if (!b) return; b.disabled = !!on; if (on) { b.dataset.t = b.textContent; b.textContent = "لحظة…"; } else if (b.dataset.t) b.textContent = b.dataset.t; }

  function syncDevicesNow(btn) {
    busyBtn(btn, true);
    var done = function (msg, kind) { busyBtn(btn, false); App.toast(msg, kind); link = null; ensureLink().then(function () { paintSyncBox(); loadDevs(); }); };
    var kv = typeof Stock !== "undefined" && Stock.sync ? Stock.sync(false, true) : Promise.resolve();
    Promise.resolve(kv).then(ensureLink).then(function (l) {
      if (!l || !l.linked) return null;
      return App.apiWrite("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "now" }) });
    }).then(function () { done("حُدّثت الأجهزة والهواتف.", "ok"); }, function (e) { done("تعذّر التحديث: " + (e && e.message ? e.message : e), "bad"); });
  }

  function syncBranchesNow(btn) {
    busyBtn(btn, true);
    var done = function (msg, kind) { busyBtn(btn, false); App.toast(msg, kind); link = null; ensureLink().then(paintSyncBox); if (location.hash.indexOf("#/stock") === 0) App.rerender(); };
    var kv = typeof Stock !== "undefined" && Stock.sync ? Stock.sync(true) : Promise.resolve();
    Promise.resolve(kv).then(ensureLink).then(function (l) {
      if (!l || !l.linked) return null;
      return App.apiWrite("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "branches" }) });
    }).then(function () { done("حُدّثت الفروع.", "ok"); }, function (e) { done("تعذّر تحديث الفروع: " + (e && e.message ? e.message : e), "bad"); });
  }

  function setBranchEvery(v) {
    App.apiWrite("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "every", minutes: App.num(v) }) })
      .then(function (r) { if (r && r.data) { link = r.data; paintSyncBox(); } App.toast("تحديث الفروع: " + (BR_EVERY.filter(function (o) { return o.m === App.num(v); })[0] || { t: v }).t.replace("تلقائي: ", "") + ".", "ok"); })
      .catch(function (e) { App.toast("ما تحفظش: " + (e && e.message ? e.message : e), "bad"); });
  }

  function unlinkDev(id, name, phone) {
    App.modal({
      title: "فك ربط «" + name + "»",
      size: "narrow",
      body: '<p style="line-height:1.9;margin-top:0">' + (phone
        ? "الهاتف هذا يطلع من القائمة، وما يقدرش يتحدّث ولا يبيع من جديد إلا لو انربط من الأول."
        : "الكمبيوتر هذا يطلع من القائمة. لو مازال شغّال ومربوط يرجع يظهر — افصله من عنده (الإعدادات ← الأجهزة).") + "</p>",
      actions: [{ label: "فك الربط", kind: "danger", click: function (close) {
        App.apiWrite("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "unlink", device: id }) })
          .then(function () { close(); App.toast("فُكّ ربط «" + name + "».", "ok"); loadDevs(); })
          .catch(function (e) { App.toast(e && e.message ? e.message : String(e), "bad"); });
      } }]
    });
  }

  /* صلاحيات من على الجهاز: دوره في «الموظفون والصلاحيات». قبل تفعيل الموظفين كل جهاز بكل الصلاحيات */
  function permOf(name) {
    var on = typeof Staff !== "undefined" && Staff.on && Staff.on();
    if (!on) return '<span class="muted small">كل الصلاحيات</span>';
    if (!name) return '<span class="muted">—</span>';
    var p = null, roles = (S().roles && S().roles.length) ? S().roles : (Staff.ROLES0 || []);
    (S().staff || []).forEach(function (x) { if (!p && x.name === name) p = x; });
    if (!p) return '<span class="muted">—</span>';
    var r = null;
    roles.forEach(function (x) { if (x.id === p.role) r = x; });
    if (!r) return '<span class="muted">—</span>';
    if (r.admin) return App.esc(r.name) + ' <span class="muted small">(كل الصلاحيات)</span>';
    var n = (r.perms || []).length;
    return App.esc(r.name) + ' <span class="muted small">(' + n + " صلاحية)</span>";
  }

  function loadDevs() {
    var host = document.getElementById("devList");
    if (!host) return;
    var one = !!(App.feat && App.feat("single"));
    var t = document.getElementById("devTitle");
    if (t) t.textContent = one ? "الأجهزة المربوطة" : "الأجهزة المربوطة بفرع " + cityName();
    App.apiJson("/api/link/devices").then(function (r) {
      host = document.getElementById("devList");
      if (!host) return;
      var oldPhones = (typeof Stock !== "undefined" && Stock.phones) ? Stock.phones() : [];
      if (!r || !r.ok) {
        host.innerHTML = '<p class="muted small" style="margin:0;line-height:1.9">' + (r && r.code === "old"
          ? "قائمة الأجهزة تحتاج تحديث كود خادم الربط مرة واحدة: «خطوات الربط» أعلاه ← انسخ الكود ← الصقه في Cloudflare مكان القديم ← Deploy."
          : (r && r.error ? App.esc(r.error) : one ? "هذا الجهاز غير مربوط بعد." : "هذا الجهاز غير مربوط بعد — اربطه من «ربط الأجهزة» تحت.")) + "</p>";
        return;
      }
      var d = r.data || {}, now = +d.now || Date.now(), list = d.devices || [];
      var iAmMain = !!(link && link.role === "main"), seenPh = {};
      var me = typeof Staff !== "undefined" && Staff.current ? Staff.current() : null;
      var rows = list.map(function (x) {
        /* رمز الكمبيوتر حروف ست عشرية فقط، ورمز الهاتف يبدأ بـ ph (خادم قديم يسجّله «second») */
        var seen = +x.seen || 0, phone = x.role === "phone" || /^ph/.test(String(x.device || ""));
        var main = x.device === d.main, mine = x.device === d.me;
        var nm = String(x.name || ""), person = "";
        if (phone) { var p = nm.split("|"); nm = p[0] || "هاتف"; person = p[1] || ""; seenPh[String(x.device).slice(2)] = 1; }
        else if (mine && me) person = me.name || "";
        return { id: x.device, name: nm || (main ? (one ? "الكمبيوتر الرئيسي" : "جهاز المحل") : "كمبيوتر"),
          kind: main ? (one ? "كمبيوتر رئيسي" : "جهاز المحل") : phone ? "هاتف" : one ? "كمبيوتر ثانٍ" : "كمبيوتر",
          person: person, me: mine, phone: phone, main: main, when: seen ? ago(now - seen) : "—",
          at: seen ? new Date(seen).toLocaleString("ar-LY", { hour12: false }) : "", on: now - seen < 150000, seen: seen };
      });
      oldPhones.forEach(function (p) {
        if (seenPh[String(p.id || "").replace(/^phone-/, "")]) return;
        rows.push({ id: "", name: p.name || "هاتف", kind: "هاتف", person: "", me: false, phone: true, old: true,
          when: agoStamp(p.at) || p.at || "—", at: p.at || "", on: false, seen: Date.parse(String(p.at).replace(" ", "T")) || 0 });
      });
      var rank = function (x) { return x.main ? 0 : x.phone ? 2 : 1; };
      rows.sort(function (a, b) { return rank(a) - rank(b) || b.seen - a.seen; });
      var nPc = rows.filter(function (x) { return !x.phone; }).length, nPh = rows.length - nPc;
      var cnt = document.getElementById("devCount");
      if (cnt) cnt.textContent = nPc + " كمبيوتر" + (nPh ? " و" + nPh + " " + (nPh === 1 ? "هاتف" : nPh === 2 ? "هاتفين" : "هواتف") : "");
      host.innerHTML = App.table([
        { h: "الجهاز", c: function (x) { return (x.phone ? "📱 " : "🖥 ") + "<b>" + App.esc(x.name) + "</b>" + (x.me ? ' <span class="badge info">هذا الجهاز</span>' : ""); } },
        { h: "النوع", c: function (x) { return App.esc(x.kind); } },
        { h: "الشخص", c: function (x) { return x.person ? App.esc(x.person) : '<span class="muted">—</span>'; } },
        { h: "الصلاحيات", c: function (x) { return permOf(x.person); } },
        { h: "آخر تحديث", c: function (x) { return App.esc(x.when) + (x.at && !x.old ? '<div class="sub num">' + App.esc(x.at) + "</div>" : ""); } },
        { h: "الحالة", c: function (x) {
          if (x.old) return '<span class="badge">نسخة قديمة</span><div class="sub">حدّث التطبيق باش تظهر حالته</div>';
          return x.on ? '<span class="badge ok">متصل الآن</span>' : '<span class="badge">غير متصل</span>';
        } },
        { h: "", c: function (x) {
          if (!iAmMain || x.main || x.me || !x.id) return "";
          return '<button class="btn sm ghost" onclick="Rep.unlinkDev(\'' + App.esc(x.id) + "','" + App.esc(x.name).replace(/'/g, "") + "'," + (x.phone ? "true" : "false") + ')">فك الربط</button>';
        } }
      ], rows, { emptyTitle: "لا أجهزة بعد", emptyText: "تظهر الأجهزة والهواتف هنا بعد ربطها." }) +
        '<p class="muted small" style="margin:10px 0 0;line-height:1.8">«متصل الآن»: تواصل مع خادم الربط في آخر دقيقتين. الهاتف يظهر وتطبيقه مفتوح، وباسم اللي ربطه.</p>';
    }).catch(function () {
      var h2 = document.getElementById("devList");
      if (h2) h2.innerHTML = '<span class="muted small">تعذّر الاتصال بخادم الربط.</span>';
    });
  }

  function setData() {
    var h = '<div class="grid" style="grid-template-columns:1fr">' + App.actCard() + backupCard() + dangerCard() +
      (App.feat && App.feat("logs") ? "" : logCard()) + "</div>";
    setTimeout(function () { loadBackups(); loadInfo(); }, 0);
    return h;
  }

  /* الشعار صورة صغيرة داخل الإعدادات (S.meta.logo): يُصغَّر إلى 320 نقطة على خلفية بيضاء،
     JPEG — بضع عشرات من الكيلوبايت بدل صورة الهاتف كاملة */
  function pickLogo() {
    App.pickBinary("image/png,image/jpeg,image/webp", function (buf) {
      var url = URL.createObjectURL(new Blob([buf]));
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, hh = img.naturalHeight, k = Math.min(1, 320 / Math.max(w, hh, 1));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k));
        var g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        S().meta.logo = c.toDataURL("image/jpeg", 0.9);
        App.log("الإعدادات", "رُفع شعار المكتبة");
        App.save(); App.rerender();
        App.toast("حُفظ الشعار.");
      };
      img.onerror = function () { URL.revokeObjectURL(url); App.toast("هذا الملف ليس صورة.", "bad"); };
      img.src = url;
    });
  }

  function dropLogo() {
    App.confirm("إزالة الشعار؟ أوراق التصدير تخرج بلا صورة.", function () {
      delete S().meta.logo;
      App.log("الإعدادات", "أُزيل شعار المكتبة");
      App.save(); App.rerender();
    }, { danger: true, yes: "إزالة" });
  }

  /* محرر قائمة بأزرار: كل عنصر بطاقة عليها ✕، وحقل إضافة بجانبها */
  function chips(key, label, ph, letters) {
    var arr = S().meta[key] || [];
    var h = '<div class="field full" style="margin-bottom:16px"><label>' + App.esc(label) + "</label>" +
      '<div class="chips">' +
      arr.map(function (v, i) {
        return '<span class="chip">' + App.esc(v) +
          '<button title="حذف" onclick="Rep.chipDel(\'' + key + "'," + i + ')">✕</button></span>';
      }).join("") +
      (arr.length ? "" : '<span class="muted small">لا يوجد شيء بعد</span>') +
      "</div>" +
      '<div class="row" style="margin-top:8px">' +
      '<input class="inp" id="chip_' + key + '" style="max-width:240px" placeholder="' + App.esc(ph || "") +
      '" onkeydown="if(event.key===\'Enter\'){event.preventDefault();Rep.chipAdd(\'' + key + '\');}">' +
      '<button class="btn primary" onclick="Rep.chipAdd(\'' + key + '\')">+ إضافة</button>' +
      (letters ? '<button class="btn" onclick="Rep.allLetters()">A – Z</button>' +
        '<button class="btn ghost" onclick="Rep.letters(6)">A – F</button>' : "") +
      "</div></div>";
    return h;
  }

  function chipAdd(key) {
    var el = document.getElementById("chip_" + key);
    if (!el) return;
    var v = String(el.value || "").trim();
    if (!v) { App.toast("اكتب شيئاً أولاً.", "warn"); return; }
    var arr = S().meta[key] || [];
    var exists = false;
    arr.forEach(function (x) { if (App.norm(x) === App.norm(v)) exists = true; });
    if (exists) { App.toast("موجود مسبقاً.", "warn"); el.value = ""; return; }
    arr.push(v);
    S().meta[key] = arr;
    App.save(); App.rerender();
    App.toast("أُضيف: " + v);
  }

  function chipDel(key, i) {
    var arr = S().meta[key] || [];
    var v = arr[i];
    if (v === undefined) return;
    App.confirm("حذف «" + v + "» من القائمة؟ الأصناف المسجّلة به تبقى كما هي.", function () {
      arr.splice(i, 1);
      S().meta[key] = arr;
      App.save(); App.rerender();
    }, { danger: true, yes: "حذف" });
  }

  function inp(k, label, val, full) {
    return '<div class="field' + (full ? " full" : "") + '"><label>' + App.esc(label) + "</label>" +
      '<input class="inp" value="' + App.esc(val || "") + '" onchange="Rep.setMeta(\'' + k + '\',this.value)"></div>';
  }

  function setMeta(k, v) {
    S().meta[k] = (k === "shelves") ? Math.max(1, App.num(v)) : v;
    App.save(); App.refreshBadges();
    App.toast("حُفظ الإعداد.");
  }

  function letters(n) {
    var a = [];
    for (var i = 0; i < n; i++) a.push(String.fromCharCode(65 + i));
    S().meta.libraries = a;
    App.save(); App.rerender();
    App.toast("صارت المكتبات: A حتى " + a[a.length - 1]);
  }

  function allLetters() { letters(26); }

  function testReceipt() {
    try { Sales.previewReceipt(); }
    catch (e) { App.toast("تعذّر تجهيز الإيصال التجريبي.", "bad"); }
  }

  function setTheme(v) {
    S().meta.theme = v;
    App.save(); App.applyTheme(); App.rerender();
  }

  function setSize(v) {
    S().meta.uiSize = v;
    App.save(); App.applyUiSize(); App.rerender();
    App.toast("حُفظ حجم الواجهة.");
  }

  function setList(k, v) {
    S().meta[k] = String(v).split(/[،,]/).map(function (x) { return x.trim(); }).filter(Boolean);
    App.save();
    App.toast("حُدّثت القائمة.");
  }

  /* مسح كل البيانات — يتطلب كتابة كلمة تأكيد */
  function wipeAll() {
    if (App.isSecond()) { App.toast("هذا جهاز ثانٍ: مسح البيانات يكون من جهاز المحل.", "warn"); return; }
    var body = document.createElement("div");
    body.innerHTML =
      '<p style="margin-top:0;line-height:1.8">سيُمسح كل ما أدخلته: الكتب والقرطاسية والفواتير والزبائن والديون ' +
      "وكتب المباع والموردين والمخازن وسجل الحركات.</p>" +
      '<p class="muted small" style="line-height:1.7">تبقى إعدادات المحل والربط والإشعارات كما هي. ' +
      "وتُحفظ نسخة احتياطية كاملة قبل المسح تقدر تعود إليها من الأعلى.</p>" +
      '<div class="field" style="margin-top:14px"><label>اكتب كلمة <b>امسح</b> للتأكيد</label>' +
      '<input class="inp" id="wipeWord" placeholder="امسح" autocomplete="off"></div>';

    App.modal({
      title: "مسح جميع البيانات",
      size: "narrow",
      body: body,
      cancelLabel: "تراجع",
      actions: [{
        label: "امسح كل البيانات", kind: "danger", click: function (close, ov) {
          var w = String(ov.querySelector("#wipeWord").value || "").trim();
          if (w !== "امسح") { App.toast("اكتب كلمة «امسح» بالضبط للتأكيد.", "warn"); return; }
          App.saveNow().then(function () {
            return App.api("/api/backup", { method: "POST" }).then(function (r) { return r.json(); }).catch(function () { return null; });
          }).then(function () {
            var s2 = S();
            ["books", "stationery", "customers", "suppliers", "invoices", "payments", "purchases",
              "log", "consignors", "consignments", "consPayments", "closings", "warehouses", "supPayments",
              "authors", "authorPays", "expenses"].forEach(function (k) {
                s2[k] = [];
              });
            s2.counters = { invoice: 0, book: 0, stat: 0 };
            s2.notify.log = [];
            App.log("مسح شامل", "أُفرغت كل البيانات");
            App.saveNow();
            close();
            App.rerender();
            App.toast("مُسحت كل البيانات. النسخة الاحتياطية محفوظة.");
          });
        }
      }]
    });
  }

  function uninstall() {
    var body = document.createElement("div");
    body.innerHTML =
      '<p style="margin-top:0;line-height:1.8">سيُغلق البرنامج ويبدأ إلغاء التثبيت، ويُحذف من الجهاز ' +
      "<b>مع كل البيانات والنسخ الاحتياطية</b> — الفواتير والمخزون والزبائن والديون. لا رجعة.</p>" +
      '<p class="muted small" style="line-height:1.7">إن أردت الاحتفاظ ببياناتك، أغلق هذه النافذة أولاً ' +
      "واستعمل «تصدير كل البيانات» في الأعلى.</p>" +
      '<div class="field" style="margin-top:14px"><label>اكتب كلمة <b>إلغاء التثبيت</b> للتأكيد</label>' +
      '<input class="inp" id="uninWord" placeholder="إلغاء التثبيت" autocomplete="off"></div>';

    App.modal({
      title: "إلغاء التثبيت ومسح كل شيء",
      size: "narrow",
      body: body,
      cancelLabel: "تراجع",
      actions: [{
        label: "نعم، احذف كل شيء", kind: "danger", click: function (close, ov) {
          var w = String(ov.querySelector("#uninWord").value || "").trim();
          if (w !== "إلغاء التثبيت") { App.toast("اكتب العبارة بالضبط للتأكيد.", "warn"); return; }
          App.api("/api/uninstall", { method: "POST" })
            .then(function (r) { return r.json(); })
            .then(function (res) {
              if (res && res.ok) {
                close();
                document.body.innerHTML =
                  '<div style="display:grid;place-items:center;height:100vh;font-family:var(--font-body);text-align:center">' +
                  '<div><h2 style="font-family:var(--font-head)">بدأ إلغاء التثبيت</h2>' +
                  '<p class="muted">تابع الخطوات في نافذة ويندوز التي ظهرت. تقدر إغلاق هذه النافذة.</p></div></div>';
              } else {
                App.toast("تعذّر بدء إلغاء التثبيت: " + ((res && res.error) || "") +
                  " — استعمل: الإعدادات ← التطبيقات في ويندوز.", "bad");
              }
            })
            .catch(function () { App.toast("تعذّر بدء إلغاء التثبيت. استعمل الإعدادات ← التطبيقات في ويندوز.", "bad"); });
        }
      }]
    });
  }

  function loadInfo() {
    App.api("/api/info").then(function (r) { return r.json(); }).then(function (d) {
      var e = document.getElementById("dataPath");
      if (e && d && d.dataDir) e.textContent = d.dataDir;
    }).catch(function () { });
  }

  function loadBackups() {
    var host = document.getElementById("bkList");
    if (!host) return;
    App.api("/api/backups").then(function (r) { return r.json(); }).then(function (list) {
      host.innerHTML = App.table([
        {
          h: "النسخة", c: function (b) {
            return (b.last ? '<b>آخر حفظ سليم قبل المشكلة</b> <span class="badge ok">الأحدث</span><div class="sub num">' + App.esc(b.name) + "</div>"
              : '<span class="num">' + App.esc(b.name) + "</span>") +
              (b.ok === false ? ' <span class="badge bad">تالفة</span>' : "");
          }
        },
        { h: "التاريخ", c: function (b) { return '<span class="num small">' + App.esc(b.date) + "</span>"; } },
        { h: "الحجم", cls: "num", c: function (b) { return (b.size / 1024).toFixed(1) + " KB"; } },
        {
          h: "", cls: "act", c: function (b) {
            return b.ok === false ? '<span class="muted small">لا تصلح</span>'
              : '<button class="btn sm' + (b.last ? " primary" : "") + '" onclick="Rep.restore(\'' + App.esc(b.name) + '\')">استعادة</button>';
          }
        }
      ], list || [], { emptyIcon: "box", emptyTitle: "لا نسخ بعد", emptyText: "ستُؤخذ أول نسخة تلقائياً غداً، أو خذ واحدة الآن." });
    }).catch(function () { host.innerHTML = '<div class="empty"><p>تعذّر قراءة النسخ.</p></div>'; });
  }

  function backupNow() {
    App.saveNow().then(function () {
      return App.api("/api/backup", { method: "POST" }).then(function (r) { return r.json(); });
    }).then(function (res) {
      if (res && res.ok) { App.toast("حُفظت نسخة احتياطية: " + res.name); loadBackups(); }
      else App.toast("تعذّر أخذ النسخة.", "bad");
    }).catch(function () { App.toast("تعذّر أخذ النسخة.", "bad"); });
  }

  function openFolder() { App.api("/api/open-folder", { method: "POST" }); }

  /* شاشة استرجاع بعد ملف تالف.
     قبلها كانت المنظومة تفتح فارغة وتعرض معالج "أهلاً بك" كأنها جديدة،
     فيظن صاحب المحل أنه فقد كل شيء بينما النسخ موجودة. */
  function recoverScreen() {
    App.modal({
      title: "استعادة نسخة احتياطية",
      body: '<p style="line-height:1.9;margin-top:0">ملف البيانات الحالي غير قابل للقراءة — الغالب أن الكهرباء ' +
        'انقطعت أثناء الحفظ. <b>بياناتك لم تضع:</b> اختر آخر نسخة سليمة من القائمة لتعود المنظومة كما كانت.</p>' +
        '<p class="muted small" style="line-height:1.8">لن يُكتب أي شيء فوق الملف الحالي قبل أن تختار.</p>' +
        '<div id="bkList" style="margin-top:14px"></div>'
    });
    setTimeout(loadBackups, 0);
  }

  /* شاشة الملف التالف تفتح «للعرض فقط» بلا ملكية كتابة — والمحرك يرفض
     الاستعادة بلا ملكية، فكان زر «استعادة» لا يفعل شيئاً وصاحب المحل عالق.
     الآن تُطلب الملكية للاستعادة وحدها (يبقى الحفظ العادي موقوفاً)، والفشل
     يظهر برسالته الحقيقية. */
  function restore(name) {
    App.confirm("سيتم استبدال بياناتك الحالية بمحتوى النسخة «" + name +
      "». تُحفظ نسخة من الوضع الحالي قبل الاستبدال.", function () {
        App.ensureWriteToken().then(function () {
          return App.apiWrite("/api/restore", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name })
          });
        }).then(function () {
          App.toast("استُعيدت النسخة. سيُعاد تحميل البرنامج.");
          setTimeout(function () { location.reload(); }, 900);
        }).catch(function (e) {
          App.toast("تعذّرت الاستعادة: " + (e && e.message ? e.message : "سبب غير معروف"), "bad");
        });
      }, { danger: true, yes: "استعادة" });
  }

  /* النسخ كلها كانت داخل مجلد البرنامج على نفس القرص: عطل قرص واحد
     يأخذ البيانات و150 نسخة معها. هذا يضيف وجهة ثانية خارج الجهاز. */
  function setBackupDir() {
    App.form({
      title: "مجلد نسخ إضافي",
      size: "narrow",
      values: { dir: (S().meta.extraBackupDir || "") },
      fields: [{
        k: "dir", label: "مسار المجلد", full: true,
        hint: "ضع مسار فلاشة أو مجلد Google Drive / OneDrive على الجهاز، مثل: D:\\نسخ-المكتبة — واتركه فارغاً لإيقافه."
      }],
      onSave: function (v) {
        S().meta.extraBackupDir = String(v.dir || "").trim();
        App.save();
        App.toast(S().meta.extraBackupDir ? "ستُنسخ كل نسخة احتياطية إلى هذا المجلد أيضاً." : "أُوقف المجلد الإضافي.");
        App.api("/api/backup-dir", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dir: S().meta.extraBackupDir })
        }).catch(function () { });
      }
    });
  }

  /* ---------- أرشفة الفواتير ----------
     كل فاتورة منذ أول يوم كانت تبقى في store.json: كل حفظ يعيد كتابته
     وكل نسخة احتياطية تنسخه. الأرشفة تنقل سنة كاملة إلى ملف مستقل. */

  function archivableYears() {
    var thisYear = App.today().slice(0, 4);
    var by = {};
    S().invoices.forEach(function (v) {
      var y = String(v.date || "").slice(0, 4);
      if (y.length === 4 && y < thisYear) by[y] = (by[y] || 0) + 1;
    });
    return Object.keys(by).sort().map(function (y) { return { year: y, n: by[y] }; });
  }

  function archivePage() {
    var years = archivableYears();
    var size = JSON.stringify(S()).length;
    var h = '<div class="card"><div class="card-head"><h3>أرشفة الفواتير القديمة</h3></div><div class="card-body">' +
      '<p style="line-height:1.9;margin-top:0">حجم ملف بياناتك الآن: <b class="num">' +
      (size / 1048576).toFixed(2) + ' ميجابايت</b>. ' +
      'الأرشفة تنقل فواتير سنة كاملة إلى ملف مستقل، فيصغر الملف ويسرع الحفظ. ' +
      'الفواتير المؤرشفة تبقى محفوظة ويمكن عرضها متى شئت — لكنها تخرج من التقارير والبحث اليومي.</p>';

    if (!years.length) {
      h += '<div class="empty"><h4>لا شيء للأرشفة</h4><p>لا توجد فواتير من سنوات سابقة. تُؤرشف السنة بعد انتهائها.</p></div>';
    } else {
      h += '<div class="row" style="flex-wrap:wrap;gap:10px">';
      years.forEach(function (y) {
        h += '<button class="btn" onclick="Rep.doArchive(\'' + y.year + '\')">أرشف سنة ' + y.year +
          ' <span class="muted small">(' + y.n + ' فاتورة)</span></button>';
      });
      h += "</div>";
    }
    h += '<div id="archList" style="margin-top:18px"></div></div></div>';
    setTimeout(loadArchives, 0);
    return h;
  }

  function loadArchives() {
    var host = document.getElementById("archList");
    if (!host) return;
    App.api("/api/archives").then(function (r) { return r.json(); }).then(function (list) {
      host.innerHTML = "<h4 style=\"margin:0 0 8px\">الأرشيف المحفوظ</h4>" + App.table([
        { h: "السنة", cls: "num", c: function (a) { return "<b>" + App.esc(a.year) + "</b>"; } },
        { h: "الحجم", cls: "num", c: function (a) { return (a.size / 1024).toFixed(0) + " KB"; } },
        { h: "", cls: "act", c: function (a) { return '<button class="btn sm" onclick="Rep.viewArchive(\'' + App.esc(a.year) + '\')">عرض</button>'; } }
      ], list || [], { emptyIcon: "books", emptyTitle: "لا أرشيف بعد", emptyText: "" });
    }).catch(function () { });
  }

  function doArchive(year) {
    var rows = S().invoices.filter(function (v) { return String(v.date || "").slice(0, 4) === year; });
    if (!rows.length) { App.toast("لا فواتير في هذه السنة.", "warn"); return; }
    App.confirm("ستُنقل " + rows.length + " فاتورة من سنة " + year + " إلى ملف أرشيف مستقل.\n\n" +
      "تبقى محفوظة ويمكنك عرضها، لكنها تخرج من التقارير والبحث. تُؤخذ نسخة احتياطية أولاً.",
      function () {
        /* أرشفة سنة سبق أرشفتها (فواتير ظهرت لها لاحقاً: تاريخ جهاز خطأ أو
           استعادة نسخة) كانت تستبدل ملف الأرشيف فتختفي فواتيره الأولى. الآن
           يُقرأ الأرشيف الموجود ويُدمج معه (بلا تكرار) قبل الكتابة. */
        App.api("/api/backup", { method: "POST" }).then(function () {
          return App.api("/api/archive-read?year=" + encodeURIComponent(year))
            .then(function (r) { return r.json(); }).catch(function () { return null; });
        }).then(function (old) {
          var merged = rows.slice();
          if (Array.isArray(old)) {
            var seen = {};
            rows.forEach(function (v) { seen[v.id] = 1; });
            old.forEach(function (v) { if (v && !seen[v.id]) merged.push(v); });
          }
          return App.api("/api/archive", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ year: year, invoices: merged })
          }).then(function (r) { return r.json(); });
        }).then(function (res) {
          if (!res || !res.ok) { App.toast((res && res.error) || "تعذّرت الأرشفة.", "bad"); return; }
          // لا نحذف من الحالة إلا بعد أن يؤكّد القرص أن الأرشيف كُتب
          /* حصة المؤلفين في الفواتير المنقولة تبقى في حسابهم (ما علينا لهم يُحسب من الفواتير) */
          if (typeof People !== "undefined" && People.archRoy) People.archRoy(rows, year);
          S().invoices = S().invoices.filter(function (v) { return String(v.date || "").slice(0, 4) !== year; });
          App.log("أرشفة", "نُقلت " + rows.length + " فاتورة من سنة " + year);
          App.saveNow().then(function () {
            App.toast("أُرشفت " + rows.length + " فاتورة من سنة " + year + ".");
            App.rerender();
          });
        }).catch(function () { App.toast("تعذّرت الأرشفة.", "bad"); });
      }, { yes: "أرشف سنة " + year });
  }

  function viewArchive(year) {
    App.api("/api/archive-read?year=" + encodeURIComponent(year))
      .then(function (r) { return r.json(); })
      .then(function (rows) {
        if (!Array.isArray(rows)) { App.toast("تعذّرت قراءة الأرشيف.", "bad"); return; }
        var total = rows.reduce(function (a, v) { return a + App.num(v.total); }, 0);
        App.modal({
          title: "أرشيف سنة " + year,
          size: "wide",
          body: '<p class="muted" style="margin-top:0">' + rows.length + " فاتورة · إجمالي " +
            App.money0(total) + "</p>" +
            App.table([
              { h: "رقم", cls: "num", c: function (v) { return v.no; } },
              { h: "التاريخ", c: function (v) { return App.esc(v.date); } },
              { h: "الأصناف", c: function (v) { return '<span class="sub">' + App.esc((v.items || []).map(function (l) { return l.name + "×" + l.qty; }).join("، ").slice(0, 60)) + "</span>"; } },
              { h: "الإجمالي", cls: "num", c: function (v) { return App.money0(v.total); } }
            ], rows, { limit: 200, emptyTitle: "الأرشيف فارغ" })
        });
      }).catch(function () { App.toast("تعذّرت قراءة الأرشيف.", "bad"); });
  }

  function exportAll() {
    App.saveNow().then(function () {
      App.download("نسخة-كاملة-" + App.nowStamp().replace(/[: ]/g, "-") + ".json",
        JSON.stringify(S(), null, 1), "application/json");
      App.toast("نُزّل ملف النسخة الكاملة. احفظه على فلاشة.");
    });
  }

  function importAll() {
    if (App.isSecond()) { App.toast("هذا جهاز ثانٍ: استبدال البيانات من ملف يكون على جهاز المحل.", "warn"); return; }
    App.confirm("سيتم استبدال كل البيانات الحالية بمحتوى الملف. تأكد أنك أخذت نسخة احتياطية أولاً.",
      function () {
        App.pickFile(".json,application/json", function (txt) {
          var d;
          try {
            d = JSON.parse(txt);
          } catch (e) {
            App.toast("الملف ليس ملف بيانات صالحاً (JSON).", "bad");
            return;
          }
          if (!d || typeof d !== "object" || !d.meta) {
            App.toast("هذا ليس ملف نسخة من المنظومة — لا يحتوي بيانات المحل.", "bad");
            return;
          }

          var n = (d.books || []).length + (d.stationery || []).length;
          // نسخة من جهاز آخر (أو بلا بصمة): الربط والإشعارات يُسأل عنهما قبل تشغيلهما
          if (d.meta && d.meta.homeFp !== App.deviceFp()) d.meta.cloneCheck = true;
          /* الكتابة تمر بـapiWrite فيظهر سبب الفشل الحقيقي بدل صمت
             كان يبدو معه أن الزر لا يفعل شيئاً.
             وقبلها نسخة احتياطية من البيانات الحالية: ملف قديم اختير بالخطأ
             كان يمسح عمل اليوم بلا رجعة (النسخة اليومية تُؤخذ عند التشغيل فقط). */
          App.saveNow().then(function () {
            return App.apiWrite("/api/backup", { method: "POST" });
          }).then(function () {
            return App.apiWrite("/api/save", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify(d)
            });
          }).then(function () {
            App.toast("استُعيدت البيانات — " + n + " صنف. يُعاد التحميل…", "ok");
            setTimeout(function () { location.reload(); }, 900);
          }).catch(function (err) {
            App.modal({
              title: "تعذّرت الاستعادة",
              body: '<p style="line-height:1.9;margin:0 0 10px">' +
                App.esc(err && err.message ? err.message : "سبب غير معروف") + "</p>" +
                '<p class="muted small" style="line-height:1.85;margin:0">' +
                "لم يتغيّر شيء في بياناتك الحالية. الملف الذي اخترته سليم، " +
                "والمشكلة في قبول البرنامج للكتابة.</p>"
            });
          });
        });
      }, { danger: true, yes: "استبدال البيانات" });
  }

  /* ---------- أول تشغيل ---------- */

  /* أول تشغيل بعد التثبيت: من عنده بيانات سابقة يحتاج مسار المجلد
     الجديد لينسخها إليه. عرضه هنا يمنع ظنّ أن البيانات ضاعت. */
  function firstRun() {
    App.apiJson("/api/info").then(function (d) {
      var dir = (d && d.dataDir) || "";
      askImport(dir);
    }).catch(function () { askImport(""); });
  }

  function askImport(dir) {
    /* النسخة العامة: زبون جديد يفتحها أول مرة — إلى الإعداد مباشرة. من عنده نسخة احتياطية يستعيدها من
       الإعدادات ← النسخ الاحتياطي */
    if (App.feat && App.feat("single")) {
      App.modal({
        title: "أهلاً بك في منظومة خوارزم للمكاتب",
        body: '<p style="line-height:1.95;margin:0 0 8px">منظومة البيع والمخزون لمكتبتك: تعمل على هذا الجهاز وبدون إنترنت.</p>' +
          '<p class="muted small" style="line-height:1.9;margin:0">نبدأ ببيانات المحل (اسمه، وحروف المكتبات وعدد الرفوف)، وتقدر تغيّرها بعدين من «الإعدادات». ' +
          "وإن كانت عندك نسخة احتياطية من قبل: الإعدادات ← «النسخ الاحتياطي والبيانات» ← استعادة.</p>",
        actions: [{ label: "ابدأ الإعداد", kind: "primary", click: function (close) { close(); setupForm(); } },
          /* كمبيوتر ثانٍ لمكتبة عندها المنظومة: لا إعداد، بياناته تأتي من الكمبيوتر الرئيسي */
          { label: "هذا كمبيوتر ثانٍ للمكتبة", click: function (close) { close(); location.hash = "#/settings?tab=devices"; App.route(); } }],
        cancelLabel: "لاحقاً"
      });
      return;
    }
    App.modal({
      title: "أهلاً بك",
      size: "wide",
      body:
        '<p class="muted small" style="line-height:1.9;margin:0 0 16px">' +
        "هذه أول مرة تفتح فيها المنظومة على هذا الجهاز. " +
        "<b>إن كانت عندك بيانات من نسخة سابقة</b> فانقلها الآن قبل أن تبدأ، " +
        "وإلا فاضغط «ابدأ من جديد».</p>" +

        (dir ? '<div style="margin-bottom:16px">' +
          '<div class="muted small" style="margin-bottom:5px">مجلد بيانات هذه النسخة</div>' +
          '<div style="display:flex;gap:8px">' +
          '<input class="inp" id="fpDir" readonly value="' + App.esc(dir) +
          '" style="flex:1;font-family:monospace;direction:ltr;text-align:left">' +
          '<button class="btn sm" onclick="Rep.copyDir()">نسخ</button></div></div>' : "") +

        '<div class="card" style="background:var(--surface-2);box-shadow:none">' +
        '<div class="card-body"><b style="display:block;margin-bottom:8px">خطوات نقل بياناتك</b>' +
        '<ol class="muted small" style="line-height:2;padding-inline-start:20px;margin:0">' +
        "<li>أغلق هذه النافذة بزر <b>«أنقل بياناتي أولاً»</b> تحت — سيُغلق البرنامج.</li>" +
        "<li>افتح المجلد القديم: حيث كان ملف البرنامج، وبجانبه مجلد اسمه " +
        '<span class="num">data</span>.</li>' +
        "<li>انسخ <b>كل ما بداخله</b> إلى المجلد أعلاه.</li>" +
        "<li>شغّل البرنامج من جديد — ستجد كتبك كلها.</li>" +
        "</ol></div></div>",
      actions: [
        {
          label: "ابدأ من جديد", kind: "primary",
          click: function (close) { close(); setupForm(); }
        },
        {
          /* لا نوقف المحرك من تحت الواجهة: كان ذلك يترك النافذة مفتوحة
             على محرك ميت، فتفشل كل محاولة حفظ وتتكدّس التنبيهات.
             نكتفي بالتعليمات، وإغلاق النافذة يوقف البرنامج وحده. */
          label: "أنقل بياناتي أولاً",
          click: function (close) {
            close();
            App.modal({
              title: "انقل بياناتك ثم ارجع",
              body:
                '<p style="line-height:1.95;margin:0 0 12px">' +
                "<b>١.</b> أغلق نافذة البرنامج (زر ✕ في أعلى النافذة).<br>" +
                "<b>٢.</b> انسخ كل ما بداخل مجلد <span class=\"num\">data</span> القديم " +
                "— وفيه <span class=\"num\">store.json</span> — إلى مجلد بيانات هذه النسخة.<br>" +
                "<b>٣.</b> شغّل البرنامج من جديد.</p>"
            });
          }
        }
      ],
      cancelLabel: "لاحقاً"
    });
  }

  /* ---------- ربط الأجهزة (قرار 0025) ----------
     جهاز المحل هو الأساسي ويتحكم في كل شيء، وجهازك جهاز ثانٍ يتزامن معه كل دقيقة.
     الشاشات نفسها على الجهازين، وما تبيعه أو تضيفه في أحدهما يصل الآخر. */
  var link = null;

  function loadLink() {
    if (!document.getElementById("lnkBody")) return;
    App.apiJson("/api/link").then(function (r) {
      link = r && r.ok ? r.data : null;
      paintLink();
    }).catch(function () { });
  }

  function paintLink() {
    if (document.getElementById("phBody")) { paintPhone(); return; }       // النسخة العامة: تبويب «تطبيق الهاتف»
    paintSyncBox();
    var host = document.getElementById("lnkBody"), st = document.getElementById("lnkState");
    if (!host || !link) return;
    if (!link.linked || !link.role) {
      if (st) st.textContent = "غير مربوط";
      host.innerHTML = '<div class="grid g2">' +
        '<div><h4 style="margin:0 0 6px">هذا جهاز المحل</h4>' +
        '<p class="muted small" style="line-height:1.7;margin:0 0 10px">الجهاز الأساسي: يبقى يعمل كما هو، ' +
        "والأجهزة الثانية تتزامن معه كل دقيقة. البيع من التلفون يبقى منه.</p>" +
        '<button class="btn primary" onclick="Rep.linkMain()">هذا جهاز المحل</button></div>' +
        '<div><h4 style="margin:0 0 6px">اربطه جهازاً ثانياً</h4>' +
        '<p class="muted small" style="line-height:1.7;margin:0 0 10px">لجهازك أنت: يصير نسخة من جهاز المحل، ' +
        "وما تبيعه أو تضيفه هنا يصل المحل.</p>" +
        '<button class="btn" onclick="Rep.linkSecond()">اربطه جهازاً ثانياً</button></div></div>';
      return;
    }
    var main = link.role === "main", rows = [];
    rows.push("<b>" + (main ? "هذا جهاز المحل" : "هذا جهاز ثانٍ") + '</b> لفرع <span class="num">' + App.esc(link.branch) + "</span>" +
      (!main && link.main ? " — جهاز المحل: " + App.esc(link.main) : ""));
    rows.push("آخر مزامنة: " + (link.lastOk ? '<span class="num">' + App.esc(link.lastOk) + "</span>" : "لم تتم بعد"));
    if (!main && link.waiting) rows.push('ينتظر جهاز المحل: <b class="num">' + link.waiting + "</b> عملية — تصله في المزامنة القادمة");
    if (!main && link.failed) rows.push('<span style="color:var(--stamp)">رفض جهاز المحل ' + link.failed + " عملية</span>");
    if (link.error) rows.push('<span style="color:var(--stamp)">' + App.esc(link.error) + "</span>");
    if (st) st.textContent = link.error ? "يحاول…" : "مربوط";
    host.innerHTML = '<div style="line-height:2">' + rows.join("<br>") + "</div>" + branchLists(main) +
      '<div class="row" style="margin-top:10px"><button class="btn primary" id="lnkNow" onclick="Rep.linkNow()">حدّث الآن</button>' +
      (main ? '<button class="btn" onclick="Rep.linkStop()">أوقف الربط</button>' : "") + "</div>";
  }

  /* «قوائم الفروع»: ما نشرناه نحن، وكل فرع جلبنا قائمته ومتى — فإن لم يظهر فرع
     في «المخزون والفروع» يبان السبب هنا بدل التخمين */
  function branchLists(main) {
    var red = function (t) { return '<div style="color:var(--stamp)">' + App.esc(t) + "</div>"; };
    var n = function (v) { return '<b class="num">' + Number(v || 0).toLocaleString("en") + "</b>"; };
    var t = function (v) { return '<span class="num">' + App.esc(v || "") + "</span>"; };
    var h = '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line);line-height:2">' +
      '<b>قوائم الفروع</b> <span class="muted small">— كتب كل فرع للفروع الأخرى، تتجدّد حسب مدة «الفروع» في «التحديث» فوق، وفي «حدّث الآن»</span>';
    if (main) {
      h += "<div>قائمة كتبنا: " + (link.catPub ? "نُشرت " + t(link.catPub) + " (" + n(link.catN) + " صنف)" : "لم تُنشر بعد") + "</div>";
      if (link.catPubError) h += red("لم تُنشر قائمتنا: " + link.catPubError);
    }
    var rs = link.remotes || [];
    if (!rs.length) h += '<div class="muted">لم تصل قائمة أي فرع آخر بعد.</div>';
    rs.forEach(function (r) {
      h += "<div>فرع " + App.esc(r.name || r.id) + ": " + n(r.items) + " صنف" +
        (r.at ? ' <span class="muted small">· قائمتهم من ' + t(r.at) + "</span>" : "") +
        (r.fetched ? ' <span class="muted small">· وصلت ' + t(r.fetched) + "</span>" : "") + "</div>";
    });
    if (link.catError) h += red("تعذّر جلب قوائم الفروع: " + link.catError);
    else if (link.catAt) h += '<div class="muted small">آخر سؤال عن قوائم الفروع: ' + t(link.catAt) + "</div>";
    return h + "</div>";
  }

  function linkForm(role) {
    var sy = S().sync || {};
    var fields = [
      { k: "url", label: "عنوان خادم الربط", required: true, full: true, placeholder: "https://maktaba-sync.اسمك.workers.dev" },
      { k: "key", label: "كلمة سر الربط", required: true }
    ];
    if (role === "second") fields.push({ k: "branch", label: "رمز الفرع", required: true, hint: "كما في جهاز المحل: misrata أو tripoli" });
    fields.push({ k: "name", label: "اسم هذا الجهاز", placeholder: role === "main" ? "مثلاً: كمبيوتر المحل" : "مثلاً: لابتوب حسن" });
    App.form({
      title: role === "main" ? "هذا جهاز المحل" : "اربط هذا الجهاز جهازاً ثانياً",
      values: { url: sy.url || "", key: sy.key || "", branch: (S().branch && S().branch.id) || "misrata", name: "" },
      topHtml: '<p class="muted small" style="line-height:1.8;margin:0 0 12px">' + (role === "main"
        ? "عنوان الربط وكلمة السر نفسهما اللذان في «إعداد الربط». قبل الربط تُؤخذ نسخة من بياناتك، والشاشات تبقى كما هي."
        : "جهاز المحل يُربط قبله. بيانات هذا الجهاز تصير نسخة من جهاز المحل، وما عليه الآن يبقى في مجلد backups.") + "</p>",
      fields: fields,
      saveLabel: "اربط",
      onSave: function (v) {
        doLink(role, v, false);
        return false;
      }
    });
  }

  function linkMain() { linkForm("main"); }
  function linkSecond() { linkForm("second"); }

  function doLink(role, v, sure) {
    App.toast(role === "main" ? (App.feat && App.feat("single") ? "يربط تطبيق الهاتف…" : "يربط جهاز المحل…") : "يحمّل نسخة جهاز المحل…");
    App.ensureWriteToken().then(function () { return App.flushSave(); }).then(function () {
      var body = { action: role, url: v.url, key: v.key, name: v.name, branch: v.branch };
      if (role === "main") body.force = sure; else body.replace = sure;
      return App.api("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok) {
        App.toast(role === "main" ? (App.feat && App.feat("single") ? "رُبط تطبيق الهاتف." : "رُبط: هذا جهاز المحل.") : "رُبط: هذا جهاز ثانٍ. يُعاد التحميل…", "ok");
        var reload = function () { setTimeout(function () { location.reload(); }, 700); };
        /* «إعداد الربط» (لقطة التلفون، وطلبات التحويل بين الفروع) بالعنوان وكلمة السر اللذين
           قبلهما الخادم الآن. محل جديد (طرابلس) كانا فارغين فيه، فبقي «الربط غير مفعّل» */
        var sy = S().sync;
        if (role === "main" && (sy.url !== v.url || sy.key !== v.key)) {
          sy.url = v.url; sy.key = v.key;
          App.flushSave().then(reload, reload);
        } else reload();
      } else if (d && d.code === "main-taken" && role === "main") {
        App.confirm(d.error, function () { doLink(role, v, true); }, { yes: "نعم، هذا جهاز المحل" });
      } else if (d && d.code === "has-data" && role === "second") {
        App.confirm(d.error + " متأكد؟", function () { doLink(role, v, true); }, { yes: "استبدل واربط", danger: true });
      } else App.toast((d && d.error) || "تعذّر الربط.", "bad");
    }).catch(function (e) { App.toast(e.message, "bad"); });
  }

  function linkCmd(action) {
    return App.ensureWriteToken().then(function () {
      return App.api("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: action }) });
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok) { link = d.data; paintLink(); return d.data; }
      throw new Error((d && d.error) || "تعذّرت العملية.");
    });
  }

  function linkNow() {
    var b = document.getElementById("lnkNow");
    if (b) { b.disabled = true; b.textContent = "جارٍ التحديث…"; }
    linkCmd("now").then(function (d) {
      if (d && d.error) App.toast(d.error, "bad");
      else App.toast("حُدّث.", "ok");
    }).catch(function (e) { App.toast(e.message, "bad"); loadLink(); });
  }

  function linkStop() {
    App.confirm("يوقف الربط على هذا الجهاز: الجهاز الثاني لا يتزامن معه بعدها. متأكد؟", function () {
      linkCmd("stop").then(function () { App.toast("أُوقف الربط."); }).catch(function (e) { App.toast(e.message, "bad"); });
    }, { yes: "أوقف الربط", danger: true });
  }

  function copyDir() {
    var e = document.getElementById("fpDir");
    if (!e) return;
    try { e.focus(); e.select(); document.execCommand("copy"); App.toast("نُسخ المسار."); }
    catch (x) { App.toast("حدّده وانسخه بالفأرة.", "warn"); }
  }

  function setupForm() {
    App.form({
      title: "إعداد سريع",
      values: { shopName: "", currency: "د.ل", libraries: "A، B، C", shelves: 6 },
      fields: [
        { k: "shopName", label: "اسم المحل", required: true, full: true, placeholder: "مثال: مكتبة النور للقرطاسية" },
        { k: "phone", label: "رقم الهاتف" },
        { k: "currency", label: "رمز العملة" },
        { k: "libraries", label: "حروف المكتبات", full: true, hint: "الخزانات التي ترتّب فيها الكتب — افصل بفاصلة" },
        { k: "shelves", label: "عدد الرفوف في كل مكتبة", type: "number", min: 1, full: true }
      ],
      saveLabel: "ابدأ العمل",
      onSave: function (v) {
        var m = S().meta;
        m.shopName = v.shopName; m.phone = v.phone; m.currency = v.currency || "د.ل";
        m.libraries = String(v.libraries).split(/[،,]/).map(function (x) { return x.trim(); }).filter(Boolean);
        m.shelves = Math.max(1, App.num(v.shelves));
        m.setupDone = true;
        App.log("إعداد", "أول تشغيل");
        App.saveNow();
        App.rerender();
        App.toast("جاهز! ابدأ بإضافة كتبك وأصناف القرطاسية.");
      }
    });
  }

  return {
    copyDir: copyDir, linkMain: linkMain, linkSecond: linkSecond, linkNow: linkNow, linkStop: linkStop,
    phoneLink: phoneLink, phoneSecond: phoneSecond, phoneStop: phoneStop, phoneSite: phoneSite,
    dashboard: dashboard, reports: reports, settings: settings, firstRun: firstRun,
    setTab: goSetTab, devUnlock: devUnlock, devTok: devTok, devSet: devSet, devNet: devNet, devLog: devLog, devLock: devLock, panelStart: panelStart, panelTick: panelTick, panelNow: panelNow, panelFacts: panelFacts, panelSnap: panelSnap, pickLogo: pickLogo, dropLogo: dropLogo, loadDevs: loadDevs,
    syncDevicesNow: syncDevicesNow, syncBranchesNow: syncBranchesNow, setBranchEvery: setBranchEvery, unlinkDev: unlinkDev,
    setRange: setRange, quick: quick, printReport: printReport,
    setMeta: setMeta, setList: setList, letters: letters, allLetters: allLetters,
    stocktake: stocktake, stockHub: stockHub, setStk: setStk, closeDay: closeDay, printStocktake: printStocktake,
    exportStocktake: exportStocktake,
    soldDetail: soldDetail,
    setSize: setSize, setTheme: setTheme, chipAdd: chipAdd, chipDel: chipDel, wipeAll: wipeAll, uninstall: uninstall,
    profits: profits, setPv: setPv, doUnlock: doUnlock, relock: relock, changeCode: changeCode, firstCode: firstCode,
    /* المصروفات: ربح المبيعات في فترة (صافي ربح الشهر في صفحتها) */
    profitBetween: function (from, to) { var inv = sales(from, to); return { sales: sum(inv, function (v) { return v.total; }), profit: sum(inv, function (v) { return v.profit; }) }; },
    testReceipt: testReceipt,
    backupNow: backupNow, openFolder: openFolder, restore: restore,
    recoverScreen: recoverScreen, setBackupDir: setBackupDir,
    archivePage: archivePage, doArchive: doArchive, viewArchive: viewArchive,
    exportAll: exportAll, importAll: importAll,
    __takings: takings
  };
})();
