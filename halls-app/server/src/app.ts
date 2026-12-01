import { Hono, type Context } from 'hono';

import { userFromRequest, type User } from './auth';
import { ApiError, fail, type Env } from './util';

export type Vars = { user: User | null };
export type App = Hono<{ Bindings: Env; Variables: Vars }>;
export type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

export function createApp(): App {
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();

  // The dashboard is same-origin; the mobile app sends no cookies, only a bearer
  // token, so allowing any origin exposes nothing a direct request could not reach.
  app.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
          'access-control-allow-headers': 'authorization,content-type',
          'access-control-max-age': '86400',
        },
      });
    }
    await next();
    c.res.headers.set('access-control-allow-origin', '*');
  });

  app.use('/api/*', async (c, next) => {
    c.set('user', await userFromRequest(c.req.raw, c.env));
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as 400);
    }
    if (err instanceof SyntaxError) {
      return c.json({ error: { code: 'BAD_JSON', message: 'طلب غير صالح.' } }, 400);
    }
    console.error('unhandled', err);
    return c.json({ error: { code: 'SERVER', message: 'حدث خطأ غير متوقع. حاول مرة أخرى.' } }, 500);
  });

  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'المسار غير موجود.' } }, 404));
  return app;
}

/** A signed-in account. */
export const member = (c: Ctx): User => c.get('user') ?? fail(401, 'AUTH', 'سجّل دخولك أولاً لإتمام هذه الخطوة.');

export const admin = (c: Ctx): User => {
  const u = member(c);
  if (u.role !== 'admin') fail(403, 'FORBIDDEN', 'هذه الصفحة للمشرفين فقط.');
  return u;
};

export const body = async (c: Ctx): Promise<Record<string, unknown>> => {
  const v = await c.req.json().catch(() => ({}));
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
};

/* ───────────── files (KV) ───────────── */

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Stores an uploaded image under `prefix/<random>` and returns its key. */
export async function saveImage(c: Ctx, prefix: string): Promise<string> {
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.includes(type)) fail(415, 'BAD_IMAGE', 'الصورة يجب أن تكون JPG أو PNG أو WebP.');
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) fail(400, 'BAD_IMAGE', 'الصورة فارغة.');
  if (bytes.byteLength > MAX_IMAGE_BYTES) fail(413, 'TOO_LARGE', 'حجم الصورة أكبر من 4 ميغابايت.');
  const key = `${prefix}/${crypto.randomUUID()}`;
  await c.env.FILES.put(key, bytes, { metadata: { type } });
  return key;
}

export async function serveImage(env: Env, key: string, cache: string): Promise<Response> {
  const hit = await env.FILES.getWithMetadata<{ type?: string }>(key, 'arrayBuffer');
  if (!hit.value) return new Response('Not found', { status: 404 });
  return new Response(hit.value, {
    headers: {
      'content-type': hit.metadata?.type ?? 'image/jpeg',
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
    },
  });
}
