import { Hono, type Context } from 'hono';

import { sessionFromRequest, type User } from './auth';
import { ApiError, fail, type Env } from './util';

/** Who is calling, and the stored hash of the session token they called with. */
export type Vars = { user: User | null; session: string | null };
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
    const session = await sessionFromRequest(c.req.raw, c.env);
    c.set('user', session?.user ?? null);
    c.set('session', session?.hash ?? null);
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
// The app and the dashboard shrink photos to 1600 px first, which is a few hundred kilobytes.
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export type Upload = { bytes: ArrayBuffer; type: string };

/** Reads an uploaded image from the request, or refuses it. Nothing is stored yet. */
export async function readImage(c: Ctx): Promise<Upload> {
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.includes(type)) fail(415, 'BAD_IMAGE', 'الصورة يجب أن تكون JPG أو PNG أو WebP.');
  const tooLarge = () => fail(413, 'TOO_LARGE', 'حجم الصورة أكبر من 3 ميغابايت.');
  // An honest client says the size up front, so a huge file is refused before it is read.
  if (Number(c.req.header('content-length')) > MAX_IMAGE_BYTES) tooLarge();
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) fail(400, 'BAD_IMAGE', 'الصورة فارغة.');
  if (bytes.byteLength > MAX_IMAGE_BYTES) tooLarge();
  return { bytes, type };
}

const PDF = 'application/pdf';

/**
 * Reads a receipt from the request: a photo, or a PDF (a bank's app often
 * exports the transfer as one). Nothing is stored yet.
 */
export async function readReceipt(c: Ctx): Promise<Upload> {
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== PDF && !IMAGE_TYPES.includes(type)) fail(415, 'BAD_FILE', 'الإيصال يجب أن يكون صورة (JPG أو PNG أو WebP) أو ملف PDF.');
  const tooLarge = () => fail(413, 'TOO_LARGE', 'حجم ملف الإيصال أكبر من 3 ميغابايت. صوّر الإيصال بدلاً منه، أو أرسل رقم الحوالة.');
  if (Number(c.req.header('content-length')) > MAX_IMAGE_BYTES) tooLarge();
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) fail(400, 'BAD_FILE', 'ملف الإيصال فارغ.');
  if (bytes.byteLength > MAX_IMAGE_BYTES) tooLarge();
  // A PDF starts with these five bytes; anything else sent as one is not.
  if (type === PDF && new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') fail(415, 'BAD_FILE', 'هذا الملف ليس ملف PDF صالحاً.');
  return { bytes, type };
}

/** Stores an image under `key`, replacing whatever was there. */
export async function storeImage(env: Env, key: string, image: Upload): Promise<void> {
  try {
    await env.FILES.put(key, image.bytes, { metadata: { type: image.type } });
  } catch (e) {
    // Usually the day's storage quota is used up: say that it is the storage, not "unexpected error".
    console.error('image store failed', e);
    fail(503, 'STORAGE', 'تعذّر حفظ الصورة الآن بسبب ضغط على خدمة التخزين. حاول مرة أخرى لاحقاً.');
  }
}

export async function serveImage(env: Env, key: string, cache: string): Promise<Response> {
  const hit = await env.FILES.getWithMetadata<{ type?: string }>(key, 'arrayBuffer');
  if (!hit.value) return new Response('Not found', { status: 404 });
  const type = hit.metadata?.type ?? 'image/jpeg';
  const headers: Record<string, string> = { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' };
  // A PDF is offered to be saved or opened by the viewer, never shown as a page of this site.
  if (type === PDF) headers['content-disposition'] = 'attachment; filename="receipt.pdf"';
  return new Response(hit.value, { headers });
}
