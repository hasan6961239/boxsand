/* ============================================================
   build-demo.js — يبني «نسخة التجربة الأونلاين» (قرار 0036) في build/demo
   ------------------------------------------------------------
     KHW_PANEL=https://...workers.dev/ KHW_CONTACT=2189xxxxxxxx node tools/build-demo.js
   KHW_PANEL: لوحة المطور (هي اللي تتأكد من حسابات التجربة) — لازم.
   KHW_CONTACT: رقم واتساب في شاشة الدخول (اختياري) — يدخل build/demo بس، مش المستودع.
   الناتج ملفات ثابتة تترفع كما هي (Netlify): index.html = الدخول، app.html = المنظومة.
   الفرق عن المنظومة الحقيقية: المحرك وهمي في المتصفح (demo/shim.js)، والبيانات تجريبية
   (tools/gen)، وبلا خيارات المطور ولا لوحة ولا مساعد ولا ChatGPT.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.join(__dirname, '..'), APP = path.join(ROOT, 'app'), OUT = path.join(ROOT, 'build', 'demo');
const panel = String(process.env.KHW_PANEL || '').trim();
const wa = String(process.env.KHW_CONTACT || '').replace(/\D/g, '');
if (!/^https:\/\/[^/\s]+\/?$/.test(panel) && !/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(panel)) { console.error('KHW_PANEL لازم: عنوان لوحة المطور (https://...)'); process.exit(1); }

function must(text, from, to, what) {
  if (text.indexOf(from) < 0) throw new Error('ما لقيتش ' + what + ' — تغيّر الملف؟');
  return text.split(from).join(to);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'js'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'demo'), { recursive: true });

const ver = (fs.readFileSync(path.join(ROOT, 'src', 'Program.cs'), 'utf8').match(/AppVersionKhwarizm\s*=\s*"([^"]+)"/) || [])[1] || '';
const build = new Date().toISOString().slice(0, 16).replace(/\D/g, '');

/* الشاشات كما هي، إلا: مميزات مش في التجربة، ومصادر الكتب اللي تخدم من المتصفح */
for (const f of fs.readdirSync(path.join(APP, 'js'))) {
  if (!f.endsWith('.js')) continue;
  let t = fs.readFileSync(path.join(APP, 'js', f), 'utf8');
  if (f === 'core.js') t = must(t, ', devOpts: 1, panel: 1, ai: 1, chatgpt: 1 }', ' }', 'مميزات خوارزم في core.js');
  if (f === 'inventory.js') t = must(t,
    '["google", "Google Books"], ["openlib", "Open Library"], ["archive", "أرشيف الإنترنت"],\n    ["loc", "مكتبة الكونغرس"], ["bnf", "المكتبة الوطنية الفرنسية"], ["dnb", "المكتبة الوطنية الألمانية"]',
    '["google", "Google Books"], ["openlib", "Open Library"], ["archive", "أرشيف الإنترنت"]', 'مصادر الكتب في inventory.js');
  fs.writeFileSync(path.join(OUT, 'js', f), t);
}
fs.copyFileSync(path.join(APP, 'styles.css'), path.join(OUT, 'styles.css'));
fs.copyFileSync(path.join(APP, 'icon-khwarizm.png'), path.join(OUT, 'icon.png'));

/* app.html: نفس index.html بنسخة خوارزم، والملفات يحمّلها الباب بعد التأكد من الحساب */
let html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
html = must(html, '<body>', '<body data-edition="khwarizm">', '<body>');
/* المنظومة مصممة لشاشة كمبيوتر: في التلفون تبان كاملة مصغّرة (يكبّر بأصابعه) بدل ما تنقص من الجنب */
html = must(html, '<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=1280">', 'viewport');
html = must(html, '<title>منظومة المكتبة والقرطاسية</title>', '<title>منظومة خوارزم للمكاتب — تجربة</title>\n<meta name="robots" content="noindex, nofollow">', 'العنوان');
html = must(html, 'href="styles.css"', 'href="styles.css?v=' + build + '"', 'styles.css');
const a = html.indexOf('<script src="js/jsbarcode.js"></script>'), b = html.indexOf('<script>App.boot();</script>');
if (a < 0 || b < a) throw new Error('ما لقيتش ملفات المنظومة في index.html');
html = html.slice(0, a) + '<script src="config.js?v=' + build + '"></script>\n<script src="demo/shim.js?v=' + build + '"></script>\n<script src="demo/gate.js?v=' + build + '"></script>' +
  html.slice(b + '<script>App.boot();</script>'.length);
fs.writeFileSync(path.join(OUT, 'app.html'), html);

/* ترتيب الملفات في الباب لازم يطابق index.html */
const order = [...fs.readFileSync(path.join(APP, 'index.html'), 'utf8').matchAll(/<script src="js\/([a-z0-9]+)\.js"><\/script>/g)].map(m => m[1]);
const gate = fs.readFileSync(path.join(ROOT, 'demo', 'gate.js'), 'utf8');
const listed = JSON.parse((gate.match(/var SCRIPTS = (\[[^\]]*\])/) || [])[1].replace(/\s+/g, ' '));
if (order.join() !== listed.join()) throw new Error('ملفات demo/gate.js مش نفس index.html: ' + order.join());

fs.copyFileSync(path.join(ROOT, 'demo', 'shim.js'), path.join(OUT, 'demo', 'shim.js'));
fs.copyFileSync(path.join(ROOT, 'demo', 'gate.js'), path.join(OUT, 'demo', 'gate.js'));
fs.copyFileSync(path.join(ROOT, 'demo', 'login.html'), path.join(OUT, 'index.html'));
fs.writeFileSync(path.join(OUT, 'config.js'), 'window.KHW_DEMO = ' + JSON.stringify({ panel: panel.replace(/\/*$/, '/'), wa, version: ver, build }) + ';\n');

/* البيانات التجريبية: مكتبة صغيرة صناعية (tools/gen، لا شيء من محل حقيقي)، آخر 5 أسابيع من الفواتير */
const { generate } = require('./gen/generate');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'khw-demo-'));
const end = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
generate({ profile: 'misrata', books: 150, stationery: 80, customers: 30, salesPerDay: 8, years: 1, store3: 0.1, end, out: tmp });
const s = JSON.parse(fs.readFileSync(path.join(tmp, 'store3.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
s.meta.shopName = 'مكتبة تجريبية';
s.branch = Object.assign(s.branch, { id: 'demo', name: 'مكتبة تجريبية', city: '' });
/* الديون من سنة كاملة والفواتير من 5 أسابيع: نخلّو ديون قليلة ومعقولة */
s.customers.forEach((c, i) => { c.balance = i % 4 === 0 ? Math.min(c.balance, 25 + (i * 7) % 60) : 0; });
s._demoEnd = end;
fs.writeFileSync(path.join(OUT, 'demo', 'seed.json'), JSON.stringify(s));

/* Netlify: الصفحات ما تتخزّنش، وما تتفتحش داخل موقع ثاني، وما تظهرش في البحث */
fs.writeFileSync(path.join(OUT, '_headers'), [
  '/*', '  X-Frame-Options: DENY', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: no-referrer', '  X-Robots-Tag: noindex, nofollow',
  '/index.html', '  Cache-Control: no-store', '/app.html', '  Cache-Control: no-store', '/config.js', '  Cache-Control: no-store', '/demo/seed.json', '  Cache-Control: no-store', ''
].join('\n'));
fs.writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(OUT, 'netlify.toml'), '[build]\n  publish = "."\n  command = ""\n');

const size = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log('build/demo جاهز — ' + Math.round(size(OUT) / 1024) + ' KB، إصدار ' + ver + '، ' + s.books.length + ' كتاب و' + s.stationery.length + ' قرطاسية و' + s.invoices.length + ' فاتورة');
