import type { Env } from './util';

/**
 * Phone notifications through Firebase Cloud Messaging (HTTP v1).
 * Everything here is best-effort: a booking never fails because a push did.
 * Without the FCM_SERVICE_ACCOUNT secret this module does nothing, and the
 * in-app notices keep working on their own.
 */

type ServiceAccount = { client_email: string; private_key: string; project_id: string };

export type Push = {
  title: string;
  body: string;
  bookingId?: string | null;
  /** The price request it is about, when there is no booking yet. */
  requestId?: string | null;
  /** A request the hall has to answer: delivered on the loud "ring" channel. */
  ring?: boolean;
};

let cachedAccess: { token: string; expires: number; forKey: string } | null = null;

const b64url = (data: ArrayBuffer | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

function serviceAccount(env: Env): ServiceAccount | null {
  if (!env.FCM_SERVICE_ACCOUNT) return null;
  try {
    const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT) as ServiceAccount;
    return sa.client_email && sa.private_key && sa.project_id ? sa : null;
  } catch {
    return null;
  }
}

/** The private key inside the service account's file. Throws if it is cut short or not a key. */
async function signingKey(sa: ServiceAccount): Promise<CryptoKey> {
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

/** Google's answer when it will not sign the server in. */
class Refused extends Error {
  constructor(readonly status: number) {
    super(`FCM auth failed: ${status}`);
  }
}

/** A short-lived Google access token, signed for with the service account's key. */
async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccess && cachedAccess.forKey === sa.client_email && cachedAccess.expires > now + 60) return cachedAccess.token;

  const key = await signingKey(sa);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(signature)}` }),
  });
  if (!res.ok) throw new Refused(res.status);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedAccess = { token: data.access_token, expires: now + data.expires_in, forKey: sa.client_email };
  return data.access_token;
}

const sendTo = (sa: ServiceAccount, token: string, body: unknown) =>
  fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export type PushState = 'off' | 'bad-key' | 'refused' | 'unreachable' | 'ready';

/**
 * Whether notifications can go out: the key is there, it reads as a key, Google
 * signs it in, and Firebase would take a message from it (a trial one, which
 * Google checks and does not deliver). For the dashboard, where the person who
 * set the key can see at once if a wrong one was pasted.
 */
export async function pushState(env: Env): Promise<{ state: PushState; project: string | null; status?: number }> {
  if (!env.FCM_SERVICE_ACCOUNT) return { state: 'off', project: null };
  const sa = serviceAccount(env);
  if (!sa) return { state: 'bad-key', project: null };
  const project = sa.project_id;
  try {
    await signingKey(sa);
  } catch {
    return { state: 'bad-key', project };
  }
  try {
    const token = await accessToken(sa);
    const res = await sendTo(sa, token, { validate_only: true, message: { topic: 'check', notification: { title: 'check', body: 'check' } } });
    if (res.ok) return { state: 'ready', project };
    return { state: res.status >= 500 ? 'unreachable' : 'refused', project, status: res.status };
  } catch (e) {
    // A key Google no longer knows (deleted, or of another project) is a wrong key; anything else is the line.
    if (e instanceof Refused && e.status < 500) return { state: 'bad-key', project, status: e.status };
    return { state: 'unreachable', project };
  }
}

/** Sends one notification to every phone the given accounts are signed in on. */
export async function sendPush(env: Env, userIds: (string | null)[], push: Push): Promise<number> {
  const sa = serviceAccount(env);
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (!sa || ids.length === 0) return 0;
  try {
    // A phone hears about an account only while the session it registered with
    // is alive. Signing out, a session running out, blocking the account and
    // deleting it all silence the phone here, with nothing else to remember.
    const rows = await env.DB
      .prepare(
        `SELECT d.install_id, d.push_token FROM devices d
         JOIN sessions s ON s.token_hash = d.session_hash AND s.user_id = d.user_id AND s.expires_at > ?
         JOIN users u ON u.id = d.user_id AND u.blocked = 0
         WHERE d.push_token IS NOT NULL AND d.user_id IN (${ids.map(() => '?').join(', ')}) LIMIT 20`,
      )
      .bind(Date.now(), ...ids)
      .all<{ install_id: string; push_token: string }>();
    if (rows.results.length === 0) return 0;
    const token = await accessToken(sa);
    let sent = 0;
    const dead: string[] = [];
    await Promise.all(
      rows.results.map(async (device) => {
        const res = await sendTo(sa, token, {
          message: {
            token: device.push_token,
            notification: { title: push.title, body: push.body },
            data: { kind: push.ring ? 'ring' : 'info', bookingId: push.bookingId ?? '', requestId: push.requestId ?? '' },
            android: {
              priority: 'HIGH',
              // A ring that arrives after its hour is up would only confuse.
              ttl: push.ring ? '300s' : '86400s',
              notification: { channel_id: push.ring ? 'ring' : 'default', sound: push.ring ? 'ring' : 'default' },
            },
          },
        });
        if (res.ok) sent++;
        else if (res.status === 404 || res.status === 410) dead.push(device.install_id);
      }),
    );
    // The app was uninstalled or its token rotated: stop sending to it. (One query for all of them.)
    if (dead.length) {
      await env.DB.prepare(`UPDATE devices SET push_token = NULL WHERE install_id IN (${dead.map(() => '?').join(', ')})`).bind(...dead).run();
    }
    return sent;
  } catch (e) {
    console.error('push failed', e);
    return 0;
  }
}
