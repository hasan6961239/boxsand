// صالتي — نسخة العرض: يبني ملف HTML واحداً فيه كل شيء (الخادم، الصفحة، الخطوط، الصالة التجريبية)،
// ونسخة منه لبرنامج الويندوز.
//   node build.mjs              → dist/salati-demo.html و electron/app/
//   node build.mjs --stub-seed  → بصالة فارغة (للتجربة قبل اكتمال البيانات)

import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, SERVER, engineOptions } from './bundle.mjs';

const ADMIN = join(SERVER, 'admin');
const DIST = join(HERE, 'dist');
const OUT = join(HERE, 'out');
mkdirSync(DIST, { recursive: true });
mkdirSync(OUT, { recursive: true });

/** The two modules of the web page, by the addresses they import each other with. */
function pagePlugin(stubSeed) {
  return {
    name: 'demo-page',
    setup(b) {
      b.onResolve({ filter: /^\/(app|hall)\.js$/ }, (args) => ({ path: join(ADMIN, `${args.path.slice(1)}.txt`), namespace: 'page' }));
      b.onLoad({ filter: /.*/, namespace: 'page' }, (args) => ({ contents: readFileSync(args.path, 'utf8'), loader: 'js', resolveDir: ADMIN }));
      if (stubSeed) {
        b.onResolve({ filter: /^\.\/seed\.js$/ }, () => ({ path: join(OUT, 'seed-stub.js') }));
      }
    },
  };
}

const stubSeed = process.argv.includes('--stub-seed') || !existsSync(join(HERE, 'src', 'seed.js'));
if (stubSeed) {
  writeFileSync(join(OUT, 'seed-stub.js'), `
import { ACCOUNTS } from '${join(HERE, 'src', 'engine.js').replace(/\\/g, '/')}';
export async function seed({ call }) {
  const admin = (await call('POST', '/api/auth/dev', ACCOUNTS.admin)).token;
  const owner = (await call('POST', '/api/auth/dev', ACCOUNTS.owner)).token;
  const me = await call('GET', '/api/me', undefined, owner);
  const cities = await call('GET', '/api/cities');
  const hall = await call('POST', '/api/admin/halls', { name: 'قاعة النخيل' }, admin);
  await call('PATCH', '/api/admin/halls/' + hall.id, { cityId: cities[0].id, area: 'الزروق', capacity: 450, published: true, deposit: 1000, payments: [{ kind: 'bank', provider: 'مصرف الجمهورية', holder: 'قاعة النخيل', number: '1234567' }],
    periods: [{ name: 'صباحية', from: 600, to: 900, price: 3500, specialPrice: 4000 }, { name: 'مسائية', from: 1080, to: 1410, price: 6000, specialPrice: 7000 }] }, admin);
  await call('POST', '/api/admin/halls/' + hall.id + '/members', { userId: me.id ?? me.user?.id }, admin);
  return { tokens: { admin, owner }, hallId: hall.id, customers: [], nextIndex: 0 };
}
export async function simulateRequest() { throw new Error('stub'); }
`);
  console.log('تنبيه: البناء بصالة فارغة (seed.js غير موجود أو طُلب --stub-seed).');
}

const t0 = Date.now();
// One number for the web pages and the demo made of them (server/src/version.ts).
const VERSION = /VERSION = '([\d.]+)'/.exec(readFileSync(join(HERE, '..', 'server', 'src', 'version.ts'), 'utf8'))[1];
const program = JSON.parse(readFileSync(join(HERE, 'electron', 'package.json'), 'utf8')).version;
if (program !== VERSION) throw new Error(`رقم الإصدار مختلف: server/src/version.ts فيه ${VERSION} و electron/package.json فيه ${program}.`);

const result = await build({
  ...engineOptions,
  plugins: [pagePlugin(stubSeed), ...engineOptions.plugins],
  entryPoints: [join(HERE, 'src', 'entry.js')],
  platform: 'browser',
  format: 'iife',
  target: ['chrome110', 'edge110', 'firefox115', 'safari16'],
  minify: true,
  write: false,
  // sql.js reaches for these only when it runs in Node.
  external: ['node:fs', 'node:crypto', 'node:path', 'fs', 'crypto', 'path'],
  define: { 'process.env.NODE_ENV': '"production"', __VERSION__: JSON.stringify(VERSION) },
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const b64 = (file) => readFileSync(file).toString('base64');
const fonts = {
  '/fonts/readex-arabic.woff2': `data:font/woff2;base64,${b64(join(ADMIN, 'fonts', 'readex-arabic.woff2'))}`,
  '/fonts/readex-latin.woff2': `data:font/woff2;base64,${b64(join(ADMIN, 'fonts', 'readex-latin.woff2'))}`,
};
// The shared rules and the first three looks, then one file per look (the same order the server serves them in).
const LOOKS = ['honey', 'ember', 'pastel', 'navy', 'charcoal', 'royal', 'deepsea'];
let hallCss = [readFileSync(join(ADMIN, 'hall.css'), 'utf8'), ...LOOKS.map((t) => readFileSync(join(ADMIN, 'themes', `${t}.css`), 'utf8'))].join('\n');
for (const [path, data] of Object.entries(fonts)) hallCss = hallCss.split(path).join(data);
const baseCss = readFileSync(join(ADMIN, 'styles.css'), 'utf8');
const demoCss = readFileSync(join(HERE, 'src', 'demo.css'), 'utf8');
const icon = `data:image/png;base64,${b64(join(ADMIN, 'icons', 'icon-192.png'))}`;

const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>صالتي — نسخة عرض لأصحاب الصالات</title>
<link rel="icon" type="image/png" href="${icon}">
<meta name="theme-color" content="#4F6C76">
<style id="base-css">${baseCss}</style>
<style id="hall-css">${hallCss}</style>
<style id="demo-css">${demoCss}</style>
</head>
<body style="background:#4F6C76">
<div id="app"></div>
<div id="toast" role="status" aria-live="polite"></div>
<script>${script}</script>
</body>
</html>
`;
const file = join(DIST, 'salati-demo.html');
writeFileSync(file, html);
// The same file under its version's name: the one that is handed out.
writeFileSync(join(DIST, `salati-demo-${VERSION}.html`), html);

// The demo's own site (site/worker.js) serves the same page.
const site = join(DIST, 'site');
mkdirSync(site, { recursive: true });
writeFileSync(join(site, 'index.html'), html);

// The Windows program carries the same page.
const appDir = join(HERE, 'electron', 'app');
mkdirSync(appDir, { recursive: true });
copyFileSync(file, join(appDir, 'salati-demo.html'));

console.log(`dist/salati-demo-${VERSION}.html — ${(html.length / 1024 / 1024).toFixed(2)} MB في ${Date.now() - t0}ms`);
