import { ApiError, csv, fail, sha256, uid, type Env } from './util';

export type User = {
  id: string;
  email: string | null;
  name: string;
  phone: string | null;
  photo_url: string | null;
  provider: string;
  role: 'customer' | 'admin';
  blocked: number;
  created_at: number;
  last_seen_at: number;
};

const SESSION_DAYS = 90;

/* ───────────── Google ───────────── */

type Jwk = JsonWebKey & { kid: string };
let googleKeys: { at: number; keys: Jwk[] } | null = null;

async function googleJwks(): Promise<Jwk[]> {
  if (googleKeys && Date.now() - googleKeys.at < 3_600_000) return googleKeys.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) throw new ApiError(503, 'GOOGLE_UNAVAILABLE', 'تعذّر الاتصال بـ Google. حاول بعد قليل.');
  const body = (await res.json()) as { keys: Jwk[] };
  googleKeys = { at: Date.now(), keys: body.keys };
  return body.keys;
}

/** Client ids whose tokens we accept: the web client, plus any native ones added later. */
export const googleAudiences = (env: Env) => [...new Set([...(env.GOOGLE_WEB_CLIENT_ID ? [env.GOOGLE_WEB_CLIENT_ID] : []), ...csv(env.GOOGLE_CLIENT_IDS)])];

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export type Identity = { sub: string; email: string | null; name: string; picture: string | null };

/**
 * Checks a Google ID token: signature against Google's published keys, issuer,
 * expiry, and that it was issued for one of OUR client ids. Without the
 * audience check, a token issued to any other app would sign its user in here.
 */
export async function verifyGoogleIdToken(idToken: string, env: Env, expectedNonce?: string): Promise<Identity> {
  const bad = () => new ApiError(401, 'BAD_TOKEN', 'تعذّر التحقق من حساب Google. حاول مرة أخرى.');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw bad();
  let header: { kid?: string; alg?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  } catch {
    throw bad();
  }
  if (header.alg !== 'RS256' || !header.kid) throw bad();

  const audiences = googleAudiences(env);
  if (audiences.length === 0) throw new ApiError(503, 'GOOGLE_NOT_CONFIGURED', 'تسجيل الدخول عبر Google غير مفعّل بعد.');

  let jwk = (await googleJwks()).find((k) => k.kid === header.kid);
  if (!jwk) {
    googleKeys = null; // Google rotated its keys since we cached them.
    jwk = (await googleJwks()).find((k) => k.kid === header.kid);
  }
  if (!jwk) throw bad();

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw bad();

  const iss = claims.iss;
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') throw bad();
  if (typeof claims.aud !== 'string' || !audiences.includes(claims.aud)) throw bad();
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) throw bad();
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad();
  // In the browser flow the token must be the answer to OUR request, not one replayed from elsewhere.
  if (expectedNonce !== undefined && claims.nonce !== expectedNonce) throw bad();
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return {
    sub: claims.sub,
    email: verified && typeof claims.email === 'string' ? claims.email.toLowerCase() : null,
    name: typeof claims.name === 'string' ? claims.name : '',
    picture: typeof claims.picture === 'string' ? claims.picture : null,
  };
}

/* ───────────── sessions ───────────── */

/** Finds or creates the account for an identity and opens a session for it. */
export async function signIn(env: Env, provider: string, who: Identity): Promise<{ token: string; user: User }> {
  return openSession(env, await findOrCreateUser(env, provider, who));
}

async function findOrCreateUser(env: Env, provider: string, who: Identity): Promise<User> {
  const now = Date.now();
  const db = env.DB;
  let user = await db.prepare('SELECT * FROM users WHERE provider = ? AND provider_sub = ?').bind(provider, who.sub).first<User>();
  if (!user) {
    const id = uid();
    await db
      .prepare(
        'INSERT INTO users (id, email, name, photo_url, provider, provider_sub, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(id, who.email, who.name.slice(0, 80), who.picture, provider, who.sub, now, now)
      .run();
    user = (await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>())!;
  }
  if (user.blocked) fail(403, 'BLOCKED', 'هذا الحساب موقوف. تواصل مع الدعم.');

  // The first admins are named in configuration; everyone else is promoted from the dashboard.
  const shouldBeAdmin = !!user.email && csv(env.ADMIN_EMAILS).map((e) => e.toLowerCase()).includes(user.email);
  if (shouldBeAdmin && user.role !== 'admin') {
    await db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(user.id).run();
    user.role = 'admin';
  }
  return user;
}

async function openSession(env: Env, user: User): Promise<{ token: string; user: User }> {
  if (user.blocked) fail(403, 'BLOCKED', 'هذا الحساب موقوف. تواصل مع الدعم.');
  const now = Date.now();
  const db = env.DB;
  // The client keeps the token; the database keeps only its hash.
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const token = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await db.batch([
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), user.id, now, now + SESSION_DAYS * 86_400_000),
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now, user.id),
  ]);
  return { token, user };
}

export async function userFromRequest(req: Request, env: Env): Promise<User | null> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const row = await env.DB
    .prepare('SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
    .bind(await sha256(token))
    .first<User & { session_expires: number }>();
  if (!row || row.session_expires < Date.now() || row.blocked) return null;
  return row;
}

export async function signOut(req: Request, env: Env): Promise<void> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
}

export async function hallIdsOf(env: Env, userId: string): Promise<string[]> {
  const rows = await env.DB.prepare('SELECT hall_id FROM hall_members WHERE user_id = ? ORDER BY created_at').bind(userId).all<{ hall_id: string }>();
  return rows.results.map((r) => r.hall_id);
}

/** A member of the hall, or an admin. Anything else is told the hall does not exist. */
export async function requireHallAccess(env: Env, user: User, hallId: string): Promise<void> {
  if (user.role === 'admin') return;
  const row = await env.DB.prepare('SELECT 1 AS ok FROM hall_members WHERE hall_id = ? AND user_id = ?').bind(hallId, user.id).first();
  if (!row) fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة أو لا تملك صلاحية إدارتها.');
}

export const publicUser = (u: User, hallIds: string[]) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  photoUrl: u.photo_url,
  provider: u.provider,
  role: u.role,
  hallIds,
});

/* ───────────── Google sign-in through the browser ───────────── */

const FLOW_MINUTES = 10;
/** Where a finished sign-in may send the browser: the app's own link, or a path on this site. */
const APP_RETURN = 'farahna://auth';

const randomToken = (bytes = 24) => {
  const raw = new Uint8Array(bytes);
  crypto.getRandomValues(raw);
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function sha256Url(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Step 1. The app opens this in a browser. `challenge` is the SHA-256 of a
 * secret the app keeps; only whoever holds that secret can finish the sign-in,
 * so another app that grabs the return link gains nothing.
 */
export async function startGoogleFlow(env: Env, origin: string, challenge: string, returnTo: string): Promise<string> {
  if (!env.GOOGLE_WEB_CLIENT_ID) throw new ApiError(503, 'GOOGLE_NOT_CONFIGURED', 'تسجيل الدخول عبر Google غير مفعّل بعد.');
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) fail(400, 'BAD_INPUT', 'طلب غير صالح.');
  const sameSite = returnTo.startsWith('/') && !returnTo.startsWith('//') && !returnTo.includes('\\');
  if (returnTo !== APP_RETURN && !sameSite) fail(400, 'BAD_RETURN', 'وجهة غير مسموح بها.');
  const id = randomToken();
  const nonce = randomToken();
  await env.DB.prepare('INSERT INTO auth_flows (id, nonce, challenge, return_to, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, nonce, challenge, returnTo, Date.now()).run();
  const q = new URLSearchParams({
    client_id: env.GOOGLE_WEB_CLIENT_ID,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: 'id_token',
    response_mode: 'form_post',
    scope: 'openid email profile',
    state: id,
    nonce,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Step 2. Google posts the ID token here. Returns where to send the browser next. */
export async function finishGoogleFlow(env: Env, state: string, idToken: string): Promise<string> {
  const flow = await env.DB.prepare('SELECT * FROM auth_flows WHERE id = ?').bind(state).first<{ id: string; nonce: string; return_to: string; grant_code: string | null; created_at: number }>();
  if (!flow || flow.grant_code || flow.created_at < Date.now() - FLOW_MINUTES * 60_000) {
    throw new ApiError(400, 'FLOW_EXPIRED', 'انتهت صلاحية محاولة الدخول. ارجع للتطبيق وحاول من جديد.');
  }
  const who = await verifyGoogleIdToken(idToken, env, flow.nonce);
  const user = await findOrCreateUser(env, 'google', who);
  const grant = randomToken();
  await env.DB.prepare('UPDATE auth_flows SET grant_code = ?, user_id = ? WHERE id = ? AND grant_code IS NULL').bind(grant, user.id, flow.id).run();
  return `${flow.return_to}${flow.return_to.includes('?') ? '&' : '?'}code=${grant}`;
}

/** Step 3. The app trades the one-time code, plus the secret behind its challenge, for a session. */
export async function exchangeGrant(env: Env, code: string, verifier: string): Promise<{ token: string; user: User }> {
  const bad = () => new ApiError(400, 'BAD_CODE', 'تعذّر إتمام تسجيل الدخول. حاول من جديد.');
  if (!code || !verifier) throw bad();
  const flow = await env.DB.prepare('SELECT * FROM auth_flows WHERE grant_code = ?').bind(code).first<{ id: string; challenge: string; user_id: string | null; created_at: number }>();
  if (!flow) throw bad();
  // Single use, whatever happens next.
  await env.DB.prepare('DELETE FROM auth_flows WHERE id = ?').bind(flow.id).run();
  if (!flow.user_id || flow.created_at < Date.now() - FLOW_MINUTES * 60_000) throw bad();
  if ((await sha256Url(verifier)) !== flow.challenge) throw bad();
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(flow.user_id).first<User>();
  if (!user) throw bad();
  return openSession(env, user);
}

export const purgeAuthFlows = (env: Env) => env.DB.prepare('DELETE FROM auth_flows WHERE created_at < ?').bind(Date.now() - 2 * FLOW_MINUTES * 60_000);
