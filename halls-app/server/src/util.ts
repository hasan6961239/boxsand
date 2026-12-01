/// <reference types="@cloudflare/workers-types" />

export type Env = {
  DB: D1Database;
  FILES: KVNamespace;
  ASSETS: Fetcher;
  TIMEZONE: string;
  /** The Google "Web application" OAuth client id. Public, not a secret. Enables Google sign-in. */
  GOOGLE_WEB_CLIENT_ID?: string;
  /** Extra client ids (comma-separated) whose ID tokens are accepted, e.g. a native Android client. */
  GOOGLE_CLIENT_IDS?: string;
  /** Comma-separated e-mails that are given the admin role when they sign in. */
  ADMIN_EMAILS?: string;
  /** Secret: the Firebase service-account JSON. Without it no phone notifications are sent. */
  FCM_SERVICE_ACCOUNT?: string;
  /** 'true' only in local development and tests: enables sign-in without Google. */
  DEV_LOGIN?: string;
};

/** An error whose message is written for the person using the app. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const fail = (status: number, code: string, message: string): never => {
  throw new ApiError(status, code, message);
};

export const uid = () => crypto.randomUUID();

/* ───────────── time ───────────── */

export type ISO = string; // 'YYYY-MM-DD'

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isISO(s: unknown): s is ISO {
  if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

const EPOCH_DAY = Date.UTC(2000, 0, 1) / 86_400_000;

/** Days since 2000-01-01. */
export function dayNumber(date: ISO): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000 - EPOCH_DAY;
}

export function dateOfDay(n: number): ISO {
  const t = new Date((n + EPOCH_DAY) * 86_400_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export const addDays = (date: ISO, n: number): ISO => dateOfDay(dayNumber(date) + n);

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (date: ISO): number => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** The wall clock in the halls' time zone at instant `now`. */
export function localClock(now: number, timeZone: string): { date: ISO; minutes: number; offsetMs: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const y = get('year');
  const mo = get('month');
  const d = get('day');
  const h = get('hour');
  const mi = get('minute');
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const offsetMs = asUtc - Math.floor(now / 60_000) * 60_000;
  return { date: `${y}-${pad(mo)}-${pad(d)}`, minutes: h * 60 + mi, offsetMs };
}

/**
 * `now` plus `minutes` of the hall's working time. Time outside the daily
 * window [workFrom, workTo) does not count, so a request that arrives at 3 a.m.
 * starts its clock when the hall opens.
 */
export function addWorkingMinutes(now: number, minutes: number, workFrom: number, workTo: number, timeZone: string): number {
  // A window that is empty or wraps midnight is treated as "always open".
  if (workTo <= workFrom) return now + minutes * 60_000;
  const clock = localClock(now, timeZone);
  let day = dayNumber(clock.date);
  let m = clock.minutes;
  let left = minutes;
  for (let guard = 0; guard < 400; guard++) {
    if (m < workFrom) m = workFrom;
    if (m >= workTo) {
      day += 1;
      m = workFrom;
      continue;
    }
    const room = workTo - m;
    if (left <= room) {
      m += left;
      break;
    }
    left -= room;
    day += 1;
    m = workFrom;
  }
  return (day + EPOCH_DAY) * 86_400_000 + m * 60_000 - clock.offsetMs;
}

/* ───────────── validation ───────────── */

export const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const int = (v: unknown, min: number, max: number, fallback?: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.round(n) !== n || n < min || n > max) {
    if (fallback !== undefined) return fallback;
    return fail(400, 'BAD_INPUT', 'قيمة غير صالحة في الطلب.');
  }
  return n;
};

/** Libyan mobile number, stored as 09XXXXXXXX. */
export function phoneOf(v: unknown): string | null {
  const d = String(v ?? '').replace(/[\s\-()]/g, '');
  const m = /^(?:\+?218|0)?(9[1-5]\d{7})$/.exec(d);
  return m ? `0${m[1]}` : null;
}

export const jsonArray = <T,>(s: string | null | undefined, fallback: T[]): T[] => {
  try {
    const v = JSON.parse(s ?? '');
    return Array.isArray(v) ? (v as T[]) : fallback;
  } catch {
    return fallback;
  }
};

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const csv = (s: string | undefined) =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
