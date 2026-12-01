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

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export type Identity = { sub: string; email: string | null; name: string; picture: string | null };

/**
 * Checks a Google ID token: signature against Google's published keys, issuer,
 * expiry, and that it was issued for one of OUR client ids. Without the
 * audience check, a token issued to any other app would sign its user in here.
 */
export async function verifyGoogleIdToken(idToken: string, env: Env): Promise<Identity> {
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

  const audiences = csv(env.GOOGLE_CLIENT_IDS);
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
