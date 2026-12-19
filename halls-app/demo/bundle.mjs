// صالتي — نسخة العرض: إعدادات esbuild المشتركة بين البناء والفحص.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const SERVER = resolve(HERE, '../server');

/** The server's migrations, in order, as strings the engine runs on a new database. */
function migrationsPlugin() {
  return {
    name: 'demo-migrations',
    setup(b) {
      b.onResolve({ filter: /^demo:migrations$/ }, () => ({ path: 'migrations', namespace: 'demo' }));
      b.onLoad({ filter: /.*/, namespace: 'demo' }, () => {
        const dir = join(SERVER, 'migrations');
        const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
        return { contents: `export const MIGRATIONS = ${JSON.stringify(files.map((f) => readFileSync(join(dir, f), 'utf8')))};`, loader: 'js' };
      });
    },
  };
}

/** The web pages the Worker serves itself are not needed here: the demo page is the dashboard. */
function noDashboardPlugin() {
  return {
    name: 'demo-no-dashboard',
    setup(b) {
      b.onResolve({ filter: /^\.\/dashboard$/ }, (args) => (args.importer.startsWith(join(SERVER, 'src')) ? { path: 'dashboard', namespace: 'demo-stub' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'demo-stub' }, () => ({
        contents: "export function dashboardRoutes(app) { app.get('*', (c) => c.json({ error: { code: 'NOT_FOUND', message: 'المسار غير موجود.' } }, 404)); }",
        loader: 'js',
      }));
    },
  };
}

export const engineOptions = {
  bundle: true,
  plugins: [migrationsPlugin(), noDashboardPlugin()],
  loader: { '.html': 'text', '.txt': 'text', '.css': 'text', '.woff2': 'binary', '.png': 'binary' },
  logLevel: 'warning',
  legalComments: 'none',
};
