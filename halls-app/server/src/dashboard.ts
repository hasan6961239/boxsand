import page from '../admin/index.html';
import script from '../admin/app.js.txt';
import hallScript from '../admin/hall.js.txt';
import styles from '../admin/styles.css';
import type { App } from './app';

/**
 * The web dashboard (the developers', and each hall's own page): small files served by the Worker itself.
 * (Workers static assets would need a second, short-lived upload key on every
 * deploy, which the deploy environment cannot send.) Any path that is not the
 * API or a file is the dashboard page, which routes itself in the browser.
 */
const FILES: Record<string, { body: string; type: string }> = {
  '/app.js': { body: script, type: 'text/javascript; charset=utf-8' },
  // A hall's own page, loaded by app.js only for the accounts that manage a hall.
  '/hall.js': { body: hallScript, type: 'text/javascript; charset=utf-8' },
  '/styles.css': { body: styles, type: 'text/css; charset=utf-8' },
};

const security = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

export function dashboardRoutes(app: App) {
  app.get('*', (c) => {
    const path = new URL(c.req.url).pathname;
    if (path.startsWith('/api/') || path.startsWith('/files/')) return c.json({ error: { code: 'NOT_FOUND', message: 'المسار غير موجود.' } }, 404);
    const file = FILES[path];
    if (file) return c.body(file.body, 200, { 'content-type': file.type, 'cache-control': 'no-cache', ...security });
    return c.body(page, 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', ...security });
  });
}
