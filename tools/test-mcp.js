/* ============================================================
   test-mcp.js — ربط ChatGPT (MCP) في خادم المكتبة: قراءة بس
   ------------------------------------------------------------
   على fake-cloud.js (cloud/worker.js نفسه). بيانات تجربة (demo) بس.
     node tools/test-mcp.js
   ============================================================ */
'use strict';
const C = require('./fake-cloud');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; const d = detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)); failures.push(name + d); console.log('  FAIL  ' + name + d); }
}

const KEY = 'demoMcpKey_0123456789abcdef';
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const yest = new Date(Date.now() + 2 * 3600e3 - 864e5).toISOString().slice(0, 10);

function demoSnap(extra) {
  const items = [
    { k: 'B1', t: 'book', n: 'الأمير الصغير', a: 'أنطوان دو سانت إكزوبيري', b: '9789953000001', c: 'روايات', q: 7, st: 2, p: 25, m: 2, l: '3', s: '2', d: 'دار التجربة', nt: 'طبعة ملونة', pw: 20 },
    { k: 'B2', t: 'book', n: 'مقدمة ابن خلدون', a: 'ابن خلدون', b: '9789953000002', c: 'تاريخ', q: 0, p: 60, m: 1 },
    { k: 'B3', t: 'book', n: 'كليلة ودمنة', a: 'ابن المقفع', b: '9789953000003', c: 'أدب', q: 1, p: 15, m: 3 },
    { k: 'B4', t: 'book', n: 'ديوان قديم', a: 'شاعر', b: '9789953000004', q: 4, p: 10, sl: 200, ls: '2026-01-01' },
    { k: 'B5', t: 'book', n: 'كتاب على المباع', b: '9789953000005', q: 0, p: 5, m: 1, na: 1 },
    { k: 'S1', t: 'stat', n: 'قلم أزرق', a: 'بيك', b: '3086123000001', q: 120, p: 1.5, loc: 'الواجهة' },
  ];
  for (let i = 0; i < 1900; i++) items.push({ k: 'X' + i, t: 'book', n: 'كتاب تجربة رقم ' + i, a: 'مؤلف ' + (i % 50), b: '978' + String(1e9 + i), c: 'عام', q: i % 9, p: 10 + i % 30, l: String(i % 8), s: String(i % 6) });
  return Object.assign({
    branch: { id: 'shop', name: 'مكتبة التجربة', city: 'طرابلس' },
    at: today + ' 10:00',
    items,
    dash: {
      today, cur: 'د.ل',
      days: { [today]: { v: 140.5, n: 5, q: 9 }, [yest]: { v: 80, n: 3, q: 4 } },
      recent: [
        { no: 12, d: today, at: '09:50', t: 50, m: 'cash', k: 'sale', c: '', n: 'الأمير الصغير', q: 2, li: [['الأمير الصغير', 2, 25]] },
        { no: 11, d: yest, at: '18:10', t: 30, m: 'credit', k: 'sale', c: 'زبون تجربة', due: 20, li: [['كليلة ودمنة', 2, 15]], by: 'موظف' },
      ],
      credit: [{ no: 11, d: yest, c: 'زبون تجربة', cid: 'c1', t: 30, pd: 10, due: 20 }],
    },
    cust: [{ id: 'c1', n: 'زبون تجربة', ph: '0910000000', b: 20 }, { id: 'c2', n: 'زبون دائن', ph: '0920000000', b: -5 }],
    sup: [{ id: 's1', n: 'مورد تجربة', ph: '0930000000', b: 300 }],
    staff: [{ n: 'موظف', h: 'hash-should-not-leak' }],
  }, extra || {});
}

(async () => {
  const cloud = await C.start({ secret: 's3cret', env: { MCP_KEY: KEY }, timing: true });
  const off = await C.start({ secret: 's3cret' });
  const url = (c, k) => c.url + '/mcp/' + (k === undefined ? KEY : k);
  const rpc = async (body, c, k, method) => {
    const r = await fetch(url(c || cloud, k), { method: method || 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: method === 'GET' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) { }
    return { status: r.status, j, text, h: r.headers };
  };
  let n = 1;
  const call = async (name, args) => {
    const r = await rpc({ jsonrpc: '2.0', id: n++, method: 'tools/call', params: { name, arguments: args || {} } });
    const res = r.j && r.j.result;
    let data = null;
    try { data = JSON.parse(res.content[0].text); } catch (e) { }
    return { r, res, data, text: res && res.content && res.content[0] && res.content[0].text };
  };
  const put = (c, snap) => fetch(c.url + '/put', { method: 'POST', headers: { 'X-Shop-Key': 's3cret', 'Content-Type': 'application/json' }, body: JSON.stringify(snap) });

  try {
    console.log('\n== الحارس ==');
    let r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, off);
    ok(r.status === 404, 'بلا MCP_KEY في الخادم: المدخل مطفي (404)', r.status);
    r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, cloud, 'wrong-key-wrong-key-wrong');
    ok(r.status === 404, 'سر غلط: 404 (ما يقولش إن المدخل موجود)', r.status);
    r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, cloud, 's3cret');
    ok(r.status === 404, 'كلمة سر الربط (SHOP_SECRET) ما تفتحش مدخل ChatGPT', r.status);
    const short = await C.start({ secret: 's3cret', env: { MCP_KEY: 'short' } });
    r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, short, 'short');
    ok(r.status === 404, 'سر أقصر من 20 حرف: المدخل يبقى مطفي', r.status);
    await short.close();
    r = await rpc(null, cloud, undefined, 'GET');
    ok(r.status === 405, 'GET (بث): 405 — بلا بث', r.status);
    const opt = await fetch(url(cloud), { method: 'OPTIONS' });
    ok(/Mcp-Protocol-Version/.test(opt.headers.get('access-control-allow-headers') || ''), 'OPTIONS: ترويسات MCP مسموحة', opt.headers.get('access-control-allow-headers'));

    console.log('\n== البروتوكول ==');
    r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    ok(r.status === 200 && r.j.result.protocolVersion === '2025-03-26' && r.j.result.capabilities.tools && r.j.result.serverInfo.name, 'initialize: نفس نسخة العميل، وأدوات', r.j);
    ok(/application\/json/.test(r.h.get('content-type') || ''), 'الرد JSON', r.h.get('content-type'));
    r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
    ok(r.j.result.protocolVersion === '2025-06-18', 'نسخة غير معروفة: آخر نسخة عندنا', r.j.result.protocolVersion);
    r = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    ok(r.status === 202 && !r.text, 'إشعار: 202 بلا ردّ', r.status);
    r = await rpc({ jsonrpc: '2.0', id: 'p', method: 'ping' });
    ok(r.j && r.j.id === 'p' && r.j.result && !Object.keys(r.j.result).length, 'ping', r.j);
    r = await rpc('{bad json');
    ok(r.status === 400 && r.j.error.code === -32700, 'JSON معطوب: -32700', r.j);
    r = await rpc({ jsonrpc: '2.0', id: 3, method: 'nope' });
    ok(r.j.error && r.j.error.code === -32601, 'طريقة مش معروفة: -32601', r.j);
    r = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/list' });
    const tools = (r.j.result && r.j.result.tools) || [];
    const names = tools.map(t => t.name).sort().join(',');
    ok(names === 'debts,fetch,overview,profit,recent_invoices,sales_summary,search,stock_alerts', 'tools/list: ثمانية أدوات', names);
    ok(tools.every(t => t.annotations && t.annotations.readOnlyHint === true && t.annotations.destructiveHint === false && t.inputSchema && t.inputSchema.type === 'object'), 'كل الأدوات قراءة بس (readOnlyHint)', tools.map(t => t.annotations));
    r = await rpc([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 'b', method: 'tools/list' }]);
    ok(Array.isArray(r.j) && r.j.length === 2 && r.j[0].id === 'a' && r.j[1].id === 'b', 'دفعة: ردّين (الإشعار بلا ردّ)', r.j && r.j.length);
    r = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'delete_all', arguments: {} } });
    ok(r.j.error && r.j.error.code === -32602, 'أداة مش موجودة: -32602', r.j);

    console.log('\n== بلا بيانات بعد ==');
    let c = await call('search', { query: 'الأمير' });
    ok(c.res && c.res.isError && /No data/.test(c.text), 'قبل أول رفع من المنظومة: رسالة واضحة', c.res);

    await put(cloud, demoSnap());
    await new Promise(res => setTimeout(res, 20));
    console.log('\n== الأدوات (بعد 20 ثانية ذاكرة: نفرّغها) ==');
    // الذاكرة 20 ثانية: نبدّل الوقت بدل الانتظار
    const realNow = Date.now; let shift = 0; Date.now = () => realNow() + shift;
    shift += 21000;

    c = await call('search', { query: 'الامير الصغير' });
    ok(c.data && c.data.results[0] && c.data.results[0].title === 'الأمير الصغير', 'البحث بلا همزة يلقى «الأمير الصغير»', c.data || c.res);
    const it = c.data && c.data.results[0];
    ok(it && it.qty === 7 && it.on_shelves === 5 && it.in_storeroom === 2 && it.price === 25 && it.place === 'خزانة 3 · رف 2', 'الكمية (رفوف وغرفة) والسعر والمكان', it);
    ok(c.data && c.data.currency === 'د.ل' && c.data.shop === 'مكتبة التجربة' && typeof c.data.minutes_since_upload === 'number', 'العملة واسم المكتبة وعمر البيانات', c.data);
    c = await call('search', { query: '9789953000003' });
    ok(c.data && c.data.results.length === 1 && c.data.results[0].title === 'كليلة ودمنة', 'البحث بالباركود', c.data);
    c = await call('search', { query: 'خلدون' });
    ok(c.data && c.data.results[0].title === 'مقدمة ابن خلدون' && c.data.results[0].qty === 0, 'البحث بالمؤلف، والنافد يبان بكمية 0', c.data);
    c = await call('search', { query: 'قلم' });
    ok(c.data && c.data.results[0].type === 'stationery' && c.data.results[0].brand === 'بيك' && c.data.results[0].place === 'الواجهة', 'القرطاسية: الماركة والمكان', c.data);
    c = await call('search', { query: 'كتاب تجربة', limit: 5 });
    ok(c.data && c.data.results.length === 5 && c.data.total_matches === 1900, 'الحد (limit) وعدد كل النتائج', c.data && { n: c.data.results.length, t: c.data.total_matches });
    c = await call('search', { query: 'الأمير المريخي' });
    ok(c.data && c.data.results[0] && c.data.results[0].title === 'الأمير الصغير' && c.data.note, 'ما في تطابق كامل: الأقرب مع ملاحظة', c.data);

    c = await call('fetch', { id: 'book:B1' });
    ok(c.data && c.data.item.publisher === 'دار التجربة' && c.data.item.wholesale_price === 20 && c.data.item.min_qty === 2 && c.data.item.note === 'طبعة ملونة', 'fetch: الناشر وسعر الجملة والحد والملاحظة', c.data);
    c = await call('fetch', { id: 'zzz' });
    ok(c.res && c.res.isError, 'fetch بمعرّف غلط: خطأ واضح', c.res);

    c = await call('overview');
    ok(c.data && c.data.titles.books === 1905 && c.data.titles.stationery === 1 && c.data.customers === 2, 'نظرة عامة: عدد الكتب والقرطاسية والزبائن', c.data);

    c = await call('sales_summary');
    ok(c.data && c.data.today.sales === 140.5 && c.data.today.invoices === 5 && c.data.yesterday.sales === 80, 'المبيعات: اليوم وأمس', c.data);
    ok(c.data && c.data.last_7_days.sales === 220.5 && c.data.last_7_days.by_day.length === 7, 'آخر 7 أيام', c.data && c.data.last_7_days);
    c = await call('sales_summary', { date: yest });
    ok(c.data && c.data.requested_day.sales === 80, 'مبيعات يوم معيّن', c.data && c.data.requested_day);

    c = await call('recent_invoices', { limit: 5 });
    ok(c.data && c.data.count === 2 && c.data.invoices[0].no === 12 && c.data.invoices[0].lines[0].name === 'الأمير الصغير', 'آخر الفواتير بسطورها', c.data);
    c = await call('recent_invoices', { date: yest });
    ok(c.data && c.data.count === 1 && c.data.invoices[0].customer === 'زبون تجربة' && c.data.invoices[0].unpaid === 20, 'فواتير يوم معيّن: الزبون والباقي', c.data);

    c = await call('stock_alerts');
    const outT = c.data ? c.data.out_of_stock.items.map(x => x.title) : [], lowT = c.data ? c.data.low_stock.items.map(x => x.title) : [];
    ok(outT.indexOf('مقدمة ابن خلدون') >= 0 && lowT.indexOf('كليلة ودمنة') >= 0 && lowT.indexOf('الأمير الصغير') < 0, 'التنبيهات: نفد وقارب (زي تطبيق الهاتف)', { outT: outT.slice(0, 5), lowT: lowT.slice(0, 5) });
    ok(outT.indexOf('كتاب على المباع') < 0, 'تنبيه محذوف (كتب على المباع): ما يطلعش', outT.slice(0, 5));
    ok(c.data && c.data.stale.items[0] && c.data.stale.items[0].title === 'ديوان قديم' && c.data.stale.items[0].idle_days === 200, 'الراكد بأيام الركود', c.data && c.data.stale);

    c = await call('debts');
    ok(c.data && c.data.customers_owe_us.total === 20 && c.data.we_owe_customers.total === 5 && c.data.we_owe_suppliers.total === 300 && c.data.unpaid_credit_invoices[0].remaining === 20, 'الديون: علينا ولنا والآجل', c.data);
    c = await call('debts', { name: 'مورد' });
    ok(c.data && c.data.we_owe_suppliers.count === 1 && c.data.customers_owe_us.count === 0, 'الديون باسم واحد', c.data);

    c = await call('profit');
    ok(c.data && c.data.enabled === false && !('today_profit' in c.data), 'الربح مطفي: يقول إنه مطفي، بلا أرقام', c.data);

    console.log('\n== ما يطلعش لـ ChatGPT ==');
    let allText = '';
    for (const [t, a] of [['search', { query: 'زبون' }], ['debts', {}], ['recent_invoices', {}], ['overview', {}], ['fetch', { id: 'book:B1' }], ['stock_alerts', {}]]) allText += (await call(t, a)).text;
    ok(!/09[1-3]0000000/.test(allText), 'أرقام هواتف الزبائن والموردين ما تطلعش', allText.match(/09\d{8}/));
    ok(!/hash-should-not-leak/.test(allText), 'بيانات الموظفين ما تطلعش', '');

    console.log('\n== الربح لو صاحب المكتبة شغّله ==');
    await put(cloud, demoSnap({ pf: { day: today, d: 33.25, m: 410 } }));
    shift += 21000;
    c = await call('profit');
    ok(c.data && c.data.enabled === true && c.data.today_profit === 33.25 && c.data.month_profit === 410, 'مجموع الربح: اليوم والشهر', c.data);

    console.log('\n== الاشتراك منتهي (نفس قفل الهاتف) ==');
    await put(cloud, demoSnap({ lic: { until: '2020-01-01', lockDay: '2020-01-08', forever: false } }));
    shift += 21000;
    c = await call('overview');
    ok(c.res && c.res.isError && /subscription/.test(c.text), 'اشتراك منتهي: الأدوات توقف', c.res);
    await put(cloud, demoSnap({ lic: { until: '', lockDay: '2020-01-08', forever: true } }));
    shift += 21000;
    c = await call('overview');
    ok(c.data && !c.res.isError, 'مدى الحياة: تخدم', c.res);

    console.log('\n== مكتبة كبيرة: اللقطة بلا كتب ==');
    await put(cloud, demoSnap({ items: [] }));
    shift += 21000;
    c = await call('search', { query: 'الأمير' });
    ok(c.res && c.res.isError && /not available/.test(c.text), 'البحث: يقول إن القائمة مش متاحة', c.res);
    c = await call('sales_summary');
    ok(c.data && c.data.today.sales === 140.5, 'والمبيعات تخدم', c.data);

    console.log('\n== وقت الحساب (الخطة المجانية 10 ميلي ثانية) ==');
    await put(cloud, demoSnap());
    shift += 21000;
    cloud.timing.length = 0;
    await call('search', { query: 'تجربة 77' });       // أول مرة: قراءة KV وتحليل
    await call('search', { query: 'كليلة' });          // من الذاكرة
    const t = cloud.timing.filter(x => x.path.indexOf('/mcp/') === 0).map(x => Math.round(x.cpu * 10) / 10);
    console.log('  ms:', t.join(', '));
    ok(t.length === 2 && t[1] < 15, 'البحث في 1900 كتاب من الذاكرة: سريع', t);

    Date.now = realNow;
  } catch (e) {
    fail++; failures.push(String(e && e.stack || e)); console.log(e);
  } finally {
    await cloud.close(); await off.close();
  }
  console.log('\n' + pass + ' pass, ' + fail + ' fail');
  if (fail) { console.log(failures.join('\n')); process.exit(1); }
})();
