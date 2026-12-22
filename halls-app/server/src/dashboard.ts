import page from '../admin/index.html';
import script from '../admin/app.js.txt';
import hallScript from '../admin/hall.js.txt';
import styles from '../admin/styles.css';
import hallStyles from '../admin/hall.css';
import honeyLook from '../admin/themes/honey.css';
import emberLook from '../admin/themes/ember.css';
import pastelLook from '../admin/themes/pastel.css';
import navyLook from '../admin/themes/navy.css';
import charcoalLook from '../admin/themes/charcoal.css';
import royalLook from '../admin/themes/royal.css';
import deepseaLook from '../admin/themes/deepsea.css';
import fontArabic from '../admin/fonts/readex-arabic.woff2';
import fontLatin from '../admin/fonts/readex-latin.woff2';
import icon192 from '../admin/icons/icon-192.png';
import icon512 from '../admin/icons/icon-512.png';
import iconMaskable from '../admin/icons/icon-512-maskable.png';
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
  // The looks of a hall's page and the dashboard, loaded by hall.js: the shared rules and the first three, then one file per look.
  '/hall.css': { body: [hallStyles, honeyLook, emberLook, pastelLook, navyLook, charcoalLook, royalLook, deepseaLook].join('\n'), type: 'text/css; charset=utf-8' },
  // What lets a browser put the page on the computer as an app of its own.
  '/manifest.webmanifest': {
    body: JSON.stringify({
      name: 'صالتي — إدارة الصالة',
      short_name: 'صالتي',
      description: 'إدارة الصالة: الحجوزات، بطاقة الحجز، المواعيد، الموظفون، الضيافة والحسابات.',
      lang: 'ar',
      dir: 'rtl',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#4F6C76',
      theme_color: '#4F6C76',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    }),
    type: 'application/manifest+json; charset=utf-8',
  },
};

/** Fonts and icons: bytes that change only with their names, so a browser may keep them a week. */
const BINARY: Record<string, { body: ArrayBuffer; type: string }> = {
  '/fonts/readex-arabic.woff2': { body: fontArabic, type: 'font/woff2' },
  '/fonts/readex-latin.woff2': { body: fontLatin, type: 'font/woff2' },
  '/icons/icon-192.png': { body: icon192, type: 'image/png' },
  '/icons/icon-512.png': { body: icon512, type: 'image/png' },
  '/icons/icon-512-maskable.png': { body: iconMaskable, type: 'image/png' },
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
    const bytes = BINARY[path];
    if (bytes) return c.body(bytes.body, 200, { 'content-type': bytes.type, 'cache-control': 'public, max-age=604800', ...security });
    return c.body(page, 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', ...security });
  });
}
