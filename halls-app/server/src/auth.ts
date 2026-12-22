import { ApiError, csv, fail, sha256, uid, type Env } from './util';

export type User = {
  id: string;
  email: string | null;
  name: string;
  phone: string | null;
  photo_url: string | null;
  provider: string;
  /** The provider's id for the account: for an employee, the username. */
  provider_sub?: string;
  role: 'customer' | 'admin';
  /** 1 when the admin role came from ADMIN_EMAILS, not from the dashboard. */
  admin_by_env: number;
  blocked: number;
  /** Only for accounts that sign in with a phone number. */
  password_hash?: string | null;
  /** The look chosen for the halls' web page ('' = the default). */
  ui_theme?: string;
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


/* ───────────── Apple ───────────── */

let appleKeys: { at: number; keys: Jwk[] } | null = null;

async function appleJwks(): Promise<Jwk[]> {
  if (appleKeys && Date.now() - appleKeys.at < 3_600_000) return appleKeys.keys;
  const res = await fetch('https://appleid.apple.com/auth/keys');
  if (!res.ok) throw new ApiError(503, 'APPLE_UNAVAILABLE', 'تعذّر الاتصال بـ Apple. حاول بعد قليل.');
  const body = (await res.json()) as { keys: Jwk[] };
  appleKeys = { at: Date.now(), keys: body.keys };
  return body.keys;
}

/**
 * Ids Apple issues our tokens to: the iPhone app's bundle id, and later the
 * Services ID that sign-in on the web and on Android would use. Set in
 * APPLE_CLIENT_IDS once the Apple developer account exists; empty means off.
 */
export const appleAudiences = (env: Env) => csv(env.APPLE_CLIENT_IDS);

/**
 * Checks an identity token from Sign in with Apple: Apple's signature, issuer,
 * expiry, that it was issued for OUR app, and that it answers this sign-in
 * (`rawNonce` hashes to the nonce the app put in the request).
 */
export async function verifyAppleIdToken(idToken: string, env: Env, rawNonce: string): Promise<Identity> {
  const bad = () => new ApiError(401, 'BAD_TOKEN', 'تعذّر التحقق من حساب Apple. حاول مرة أخرى.');
  const audiences = appleAudiences(env);
  if (audiences.length === 0) throw new ApiError(503, 'APPLE_NOT_CONFIGURED', 'تسجيل الدخول عبر Apple غير مفعّل بعد.');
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

  let jwk = (await appleJwks()).find((k) => k.kid === header.kid);
  if (!jwk) {
    appleKeys = null; // Apple rotated its keys since we cached them.
    jwk = (await appleJwks()).find((k) => k.kid === header.kid);
  }
  if (!jwk) throw bad();
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw bad();

  if (claims.iss !== 'https://appleid.apple.com') throw bad();
  if (typeof claims.aud !== 'string' || !audiences.includes(claims.aud)) throw bad();
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) throw bad();
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad();
  if (!rawNonce || claims.nonce !== (await sha256(rawNonce))) throw bad();
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return {
    sub: claims.sub,
    email: verified && typeof claims.email === 'string' ? claims.email.toLowerCase() : null,
    // Apple puts no name in the token: the app sends the one Apple gave it, on the first sign-in only.
    name: '',
    picture: null,
  };
}

/* ───────────── sessions ───────────── */

/** Finds or creates the account for an identity and opens a session for it. */
export async function signIn(env: Env, provider: string, who: Identity): Promise<{ token: string; user: User }> {
  return openSession(env, await findOrCreateUser(env, provider, who));
}

/** Is this address one of the admins named in the server's configuration? */
export const listedAdmin = (env: Env, email: string | null): boolean =>
  !!email && csv(env.ADMIN_EMAILS).some((e) => e.toLowerCase() === email.toLowerCase());

async function findOrCreateUser(env: Env, provider: string, who: Identity): Promise<User> {
  const user = await accountFor(env, provider, who);
  if (who.email) await acceptInvites(env, user, who.email);
  return user;
}

/**
 * Halls this e-mail was invited to manage before it had an account (from the
 * dashboard): the account is linked to them now. Only an address the provider
 * has just vouched for counts.
 */
async function acceptInvites(env: Env, user: User, email: string): Promise<void> {
  const db = env.DB;
  const invites = (
    await db.prepare('SELECT i.hall_id, h.name FROM hall_invites i JOIN halls h ON h.id = i.hall_id WHERE i.email = ?').bind(email).all<{ hall_id: string; name: string }>()
  ).results;
  if (invites.length === 0) return;
  const now = Date.now();
  await db.batch([
    ...invites.flatMap((i) => [
      db.prepare('INSERT OR IGNORE INTO hall_members (hall_id, user_id, created_at) VALUES (?, ?, ?)').bind(i.hall_id, user.id, now),
      db
        .prepare('INSERT INTO notices (id, user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(uid(), user.id, 'info', 'أصبحت مديراً لصالة', `تم ربط حسابك بـ ${i.name}. افتح «حسابي» لتجد إدارة الصالة.`, now),
      db
        .prepare("INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, created_at) VALUES (?, ?, ?, 'hall.member.invited', ?, ?, ?)")
        .bind(uid(), user.id, email, i.hall_id, 'قبول دعوة بالبريد عند أول دخول', now),
    ]),
    db.prepare('DELETE FROM hall_invites WHERE email = ?').bind(email),
  ]);
}

async function accountFor(env: Env, provider: string, who: Identity): Promise<User> {
  const now = Date.now();
  const db = env.DB;
  // The first admins are named in configuration; everyone else is promoted from
  // the dashboard. Only the address the provider vouches for in THIS sign-in
  // counts, never one stored at an earlier sign-in.
  const listed = listedAdmin(env, who.email);
  const user = await db.prepare('SELECT * FROM users WHERE provider = ? AND provider_sub = ?').bind(provider, who.sub).first<User>();
  if (!user) {
    const made = await db
      .prepare(
        `INSERT INTO users (id, email, name, photo_url, provider, provider_sub, role, admin_by_env, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(uid(), who.email, who.name.slice(0, 80), who.picture, provider, who.sub, listed ? 'admin' : 'customer', listed ? 1 : 0, now, now)
      .first<User>();
    return made!;
  }
  if (user.blocked) fail(403, 'BLOCKED', 'هذا الحساب موقوف. تواصل مع الدعم.');

  // An admin made by the list carries a mark, so taking the address off the
  // list takes the role away here. Admins made by hand in the dashboard are left alone.
  let role = user.role;
  let byEnv = user.admin_by_env;
  if (listed && role !== 'admin') {
    role = 'admin';
    byEnv = 1;
  } else if (!listed && byEnv) {
    role = 'customer';
    byEnv = 0;
  }
  // The address and the photo follow the provider. An address that another
  // account already holds is not taken over: the stored one stays.
  const fresh = await db
    .prepare(
      `UPDATE users SET role = ?1, admin_by_env = ?2, photo_url = COALESCE(?3, photo_url),
              email = CASE WHEN ?4 IS NULL OR EXISTS (SELECT 1 FROM users o WHERE o.email = ?4 AND o.id != users.id) THEN email ELSE ?4 END
       WHERE id = ?5 RETURNING *`,
    )
    .bind(role, byEnv, who.picture, who.email, user.id)
    .first<User>();
  return fresh!;
}

export async function openSession(env: Env, user: User): Promise<{ token: string; user: User }> {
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

/** The hash the sessions table keeps for the token a request carries, if it carries one. */
async function bearerHash(req: Request): Promise<string | null> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return token ? sha256(token) : null;
}

/** The live session a request belongs to: its account, and the stored hash of its token. */
export async function sessionFromRequest(req: Request, env: Env): Promise<{ user: User; hash: string } | null> {
  const hash = await bearerHash(req);
  if (!hash) return null;
  const row = await env.DB
    .prepare('SELECT u.*, s.expires_at AS session_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
    .bind(hash)
    .first<User & { session_expires: number }>();
  if (!row || row.session_expires < Date.now() || row.blocked) return null;
  return { user: row, hash };
}

export async function signOut(req: Request, env: Env): Promise<void> {
  const hash = await bearerHash(req);
  if (!hash) return;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash),
    // The phone that was signed in with this session no longer belongs to the account.
    env.DB.prepare('UPDATE devices SET user_id = NULL, session_hash = NULL WHERE session_hash = ?').bind(hash),
  ]);
}

/* ───────────── who may do what in a hall ───────────── */

/**
 * What a hall's owner can let an employee do. The owner (a member of the hall)
 * and the developers can do everything; managing employees' accounts and the
 * hall's payment accounts stays with them alone.
 */
export const PERMS = ['bookings', 'decide', 'manual', 'settings', 'staff', 'food', 'accounts'] as const;
export type Perm = (typeof PERMS)[number];
/** 'owner': the owner only. 'any': anyone who works at the hall, even with no permissions. */
export type Need = Perm | 'owner' | 'any';
export type HallAccess = { owner: boolean; staffId: string | null; perms: Perm[] };

const FULL: HallAccess = { owner: true, staffId: null, perms: [...PERMS] };

/**
 * A list of permissions as stored: known names only, and what the others need
 * comes with them (whoever accepts bookings or adds them must see them).
 */
export function permsOf(raw: unknown): Perm[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw || '[]');
    } catch {
      list = [];
    }
  }
  const set = new Set((Array.isArray(list) ? list : []).filter((p): p is Perm => PERMS.includes(p as Perm)));
  if (set.has('decide') || set.has('manual')) set.add('bookings');
  return PERMS.filter((p) => set.has(p));
}

/**
 * The internal system, and with it every employee account, works only while
 * the developers allow it for the hall (allowed unless set to false).
 */
export const ERP_ALLOWED = (h = 'h') => `COALESCE(json_extract(CASE WHEN json_valid(${h}.features) THEN ${h}.features END, '$.erp'), 1) != 0`;

/** What this account may do in this hall, or null when it has nothing to do with it. */
export async function hallAccess(env: Env, user: User | null, hallId: string): Promise<HallAccess | null> {
  if (!user) return null;
  if (user.role === 'admin') return FULL;
  const row = await env.DB
    .prepare(
      `SELECT 1 AS owner, NULL AS id, NULL AS perms FROM hall_members WHERE hall_id = ?1 AND user_id = ?2
       UNION ALL
       SELECT 0, s.id, s.perms FROM hall_staff s JOIN halls h ON h.id = s.hall_id
       WHERE s.hall_id = ?1 AND s.user_id = ?2 AND s.active = 1 AND ${ERP_ALLOWED()}
       ORDER BY 1 DESC LIMIT 1`,
    )
    .bind(hallId, user.id)
    .first<{ owner: number; id: string | null; perms: string | null }>();
  if (!row) return null;
  return row.owner ? FULL : { owner: false, staffId: row.id, perms: permsOf(row.perms) };
}

export const allows = (a: HallAccess | null, need: Need): boolean =>
  !!a && (a.owner || need === 'any' || (need !== 'owner' && a.perms.includes(need)));

/** Halls this account works at: as an owner, or as one of its employees. */
export async function hallIdsOf(env: Env, userId: string): Promise<string[]> {
  const rows = await env.DB
    .prepare(
      `SELECT hall_id FROM (
         SELECT hall_id, created_at FROM hall_members WHERE user_id = ?1
         UNION ALL
         SELECT s.hall_id, s.created_at FROM hall_staff s JOIN halls h ON h.id = s.hall_id WHERE s.user_id = ?1 AND s.active = 1 AND ${ERP_ALLOWED()}
       ) ORDER BY created_at`,
    )
    .bind(userId)
    .all<{ hall_id: string }>();
  return [...new Set(rows.results.map((r) => r.hall_id))];
}

/** May this account do this in the hall? By default only its owner (or a developer) may. */
export async function managesHall(env: Env, user: User | null, hallId: string, need: Need = 'owner'): Promise<boolean> {
  return allows(await hallAccess(env, user, hallId), need);
}

/**
 * Someone who works at the hall and holds what this needs. Anyone else is told
 * the hall does not exist; an employee without the permission is told so.
 */
export async function requireHallAccess(env: Env, user: User, hallId: string, need: Need = 'owner'): Promise<HallAccess> {
  const a = await hallAccess(env, user, hallId);
  if (!a) fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة أو لا تملك صلاحية إدارتها.');
  if (!allows(a, need)) {
    fail(403, 'NO_PERMISSION', need === 'owner' ? 'هذا لصاحب الصالة فقط.' : 'ليست لديك صلاحية لهذا. اطلبها من صاحب الصالة.');
  }
  return a!;
}

export type StaffLink = { id: string; hallId: string; hallName: string; name: string; job: string; perms: Perm[] };

/** The hall an employee account belongs to, while it may still sign in to it. */
export async function staffLinkOf(env: Env, userId: string): Promise<StaffLink | null> {
  const row = await env.DB
    .prepare(
      `SELECT s.id, s.hall_id, s.name, s.job, s.perms, h.name AS hall_name FROM hall_staff s JOIN halls h ON h.id = s.hall_id
       WHERE s.user_id = ? AND s.active = 1 AND ${ERP_ALLOWED()}`,
    )
    .bind(userId)
    .first<{ id: string; hall_id: string; name: string; job: string; perms: string; hall_name: string }>();
  return row ? { id: row.id, hallId: row.hall_id, hallName: row.hall_name, name: row.name, job: row.job, perms: permsOf(row.perms) } : null;
}

export const publicUser = (u: User, hallIds: string[], staff: StaffLink | null = null) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  photoUrl: u.photo_url,
  provider: u.provider,
  role: u.role,
  hallIds,
  /** For an employee's account: the hall, the job and what the owner allows. Null for everyone else. */
  staff,
  /** The look of the halls' web page this account chose; null for the default. */
  theme: u.ui_theme || null,
});

/** The signed-in account as the app sees it. */
export async function meOut(env: Env, u: User) {
  if (u.provider !== 'staff') return publicUser(u, await hallIdsOf(env, u.id));
  const link = await staffLinkOf(env, u.id);
  return publicUser(u, link ? [link.hallId] : [], link);
}

/* ───────────── Google sign-in through the browser ───────────── */

const FLOW_MINUTES = 10;
/**
 * The only two places a finished sign-in may send the browser: the app's own
 * link, and the dashboard. Compared as whole strings on purpose: any rule that
 * looks at the shape of an address has a spelling a browser reads as another site.
 */
const RETURN_TARGETS = ['farahna://auth', '/'];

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
  if (!RETURN_TARGETS.includes(returnTo)) fail(400, 'BAD_RETURN', 'وجهة غير مسموح بها.');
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
  // The return target is checked again: the code may only ever travel to one of the two.
  if (!flow || flow.grant_code || flow.created_at < Date.now() - FLOW_MINUTES * 60_000 || !RETURN_TARGETS.includes(flow.return_to)) {
    throw new ApiError(400, 'FLOW_EXPIRED', 'انتهت صلاحية محاولة الدخول. ارجع للتطبيق وحاول من جديد.');
  }
  const who = await verifyGoogleIdToken(idToken, env, flow.nonce);
  const user = await findOrCreateUser(env, 'google', who);
  const grant = randomToken();
  await env.DB.prepare('UPDATE auth_flows SET grant_code = ?, user_id = ? WHERE id = ? AND grant_code IS NULL').bind(grant, user.id, flow.id).run();
  return `${flow.return_to}?code=${grant}`;
}

/** Step 3. The app trades the one-time code, plus the secret behind its challenge, for a session. */
export async function exchangeGrant(env: Env, code: string, verifier: string): Promise<{ token: string; user: User }> {
  const bad = () => new ApiError(400, 'BAD_CODE', 'تعذّر إتمام تسجيل الدخول. حاول من جديد.');
  if (!code) throw bad();
  // Single use, whatever happens next: finding the code is what burns it, so a
  // try with a wrong or missing secret leaves nothing behind to try again with.
  const flow = await env.DB
    .prepare('DELETE FROM auth_flows WHERE grant_code = ? RETURNING challenge, user_id, created_at')
    .bind(code)
    .first<{ challenge: string; user_id: string | null; created_at: number }>();
  if (!flow || !verifier || !flow.user_id || flow.created_at < Date.now() - FLOW_MINUTES * 60_000) throw bad();
  if ((await sha256Url(verifier)) !== flow.challenge) throw bad();
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(flow.user_id).first<User>();
  if (!user) throw bad();
  return openSession(env, user);
}

export const purgeAuthFlows = (env: Env) => env.DB.prepare('DELETE FROM auth_flows WHERE created_at < ?').bind(Date.now() - 2 * FLOW_MINUTES * 60_000);

/* ───────────── phone number and password ───────────── */

/**
 * PBKDF2 rounds for new passwords. The free Workers plan allows about 10 ms of
 * CPU per request; 30,000 rounds take about 5 ms. The secret pepper is what
 * protects a stolen copy of the database; rounds slow down guessing on top.
 * Stored hashes carry their rounds, so raising this later rehashes at next sign-in.
 */
const PASSWORD_ROUNDS = 30_000;
export const MIN_PASSWORD = 8;

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function passwordKey(env: Env, password: string): Promise<CryptoKey> {
  let material: Uint8Array = new TextEncoder().encode(password);
  if (env.PASSWORD_PEPPER) {
    const hmac = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.PASSWORD_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    material = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, material));
  }
  return crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
}

async function derive(env: Env, password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, await passwordKey(env, password), 256);
  return new Uint8Array(bits);
}

export async function hashPassword(env: Env, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${PASSWORD_ROUNDS}$${b64(salt)}$${b64(await derive(env, password, salt, PASSWORD_ROUNDS))}`;
}

/** Whether `password` is the one stored, and whether the stored form is older than today's. */
export async function checkPassword(env: Env, password: string, stored: string | null | undefined): Promise<{ ok: boolean; stale: boolean }> {
  const parts = (stored ?? '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return { ok: false, stale: false };
  const rounds = Number(parts[1]);
  if (!Number.isInteger(rounds) || rounds < 1000 || rounds > 100_000) return { ok: false, stale: false };
  const expected = unb64(parts[3]);
  const got = await derive(env, password, unb64(parts[2]), rounds);
  // Compared without stopping at the first difference.
  let diff = expected.length ^ got.length;
  for (let i = 0; i < Math.min(expected.length, got.length); i++) diff |= expected[i] ^ got[i];
  return { ok: diff === 0, stale: rounds !== PASSWORD_ROUNDS };
}

const EASY = new Set(['12345678', '123456789', '1234567890', '87654321', 'password', 'qwertyui', '11223344']);

export function validPassword(password: string): void {
  if (password.length < MIN_PASSWORD) fail(400, 'WEAK_PASSWORD', `كلمة السر يجب ألا تقل عن ${MIN_PASSWORD} أحرف أو أرقام.`);
  if (password.length > 72) fail(400, 'WEAK_PASSWORD', 'كلمة السر طويلة جداً.');
  if (/^(.)\1+$/.test(password) || EASY.has(password.toLowerCase())) fail(400, 'WEAK_PASSWORD', 'كلمة السر سهلة التخمين. اختر كلمة سر أصعب.');
}

/* Failed attempts, counted in a window per key ("phone:0912345678", "ip:1.2.3.4"). */
const ATTEMPT_WINDOW = 15 * 60_000;

export async function attemptsLeft(env: Env, key: string, limit: number): Promise<boolean> {
  const row = await env.DB.prepare('SELECT failures, window_start FROM auth_attempts WHERE key = ?').bind(key).first<{ failures: number; window_start: number }>();
  return !row || row.window_start < Date.now() - ATTEMPT_WINDOW || row.failures < limit;
}

export function countAttempt(env: Env, key: string) {
  const now = Date.now();
  return env.DB
    .prepare(
      `INSERT INTO auth_attempts (key, failures, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET failures = CASE WHEN window_start < ?3 THEN 1 ELSE failures + 1 END,
                                      window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END`,
    )
    .bind(key, now, now - ATTEMPT_WINDOW);
}

export const clearAttempts = (env: Env, key: string) => env.DB.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(key);
