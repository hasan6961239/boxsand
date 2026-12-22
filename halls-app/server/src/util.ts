/// <reference types="@cloudflare/workers-types" />

export type Env = {
  DB: D1Database;
  FILES: KVNamespace;
  TIMEZONE: string;
  /** The Google "Web application" OAuth client id. Public, not a secret. Enables Google sign-in. */
  GOOGLE_WEB_CLIENT_ID?: string;
  /** Extra client ids (comma-separated) whose ID tokens are accepted, e.g. a native Android client. */
  GOOGLE_CLIENT_IDS?: string;
  /**
   * Comma-separated e-mails that are given the admin role when they sign in.
   * Taking an address off the list takes the role away at that account's next sign-in.
   */
  ADMIN_EMAILS?: string;
  /** Secret: the Firebase service-account JSON. Without it no phone notifications are sent. */
  FCM_SERVICE_ACCOUNT?: string;
  /** 'true' only in local development and tests: enables sign-in without Google. */
  DEV_LOGIN?: string;
  /**
   * Secret mixed into every password before it is hashed, so a copy of the
   * database alone cannot be used to guess passwords. Set once: changing it
   * makes every stored password unusable.
   */
  PASSWORD_PEPPER?: string;
  /**
   * Comma-separated ids Sign in with Apple tokens are accepted for: the iPhone
   * app's bundle id (ly.salati.app), and a Services ID for the web later.
   * Empty: Sign in with Apple is off.
   */
  APPLE_CLIENT_IDS?: string;
  /** Secret: the Resala API key (starts with "rsl_"). Enables verification codes by SMS. */
  RESALA_API_KEY?: string;
  /** 'true' sends Resala requests in test mode: nothing is sent or charged. */
  RESALA_TEST?: string;
  /** Verification texts the whole app may send in a day (default 300). */
  SMS_DAILY_LIMIT?: string;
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

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** A month as people say it: "ديسمبر 2026". */
export const arMonth = (month: string): string => `${AR_MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** A day without its weekday: "10 ديسمبر". */
export const arDay = (date: ISO): string => `${Number(date.slice(8, 10))} ${AR_MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** A date as notices write it: "الخميس 10 ديسمبر". */
export function arDate(date: ISO): string {
  const [, m, d] = date.split('-').map(Number);
  return `${AR_DAYS[weekday(date)]} ${d} ${AR_MONTHS[m - 1]}`;
}

/** The same, as an SQL expression over a 'YYYY-MM-DD' column, for notices written by the database itself. */
export const arDateSql = (column: string): string =>
  `(CASE strftime('%w', ${column}) ${AR_DAYS.map((n, i) => `WHEN '${i}' THEN '${n}'`).join(' ')} END) || ' ' || ` +
  `CAST(strftime('%d', ${column}) AS INTEGER) || ' ' || ` +
  `(CASE strftime('%m', ${column}) ${AR_MONTHS.map((n, i) => `WHEN '${String(i + 1).padStart(2, '0')}' THEN '${n}'`).join(' ')} END)`;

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
 * Length in minutes of a hall's daily working window. An end that is not after
 * the start falls on the next day (18:00 to 02:00 is eight hours), so equal
 * times mean around the clock.
 */
export const workSpan = (workFrom: number, workTo: number): number => (workTo > workFrom ? workTo - workFrom : workTo - workFrom + 1440);

/** Is the hall inside its working window at local time `minutes`? */
export const isWorkingTime = (minutes: number, workFrom: number, workTo: number): boolean =>
  (minutes - workFrom + 1440) % 1440 < workSpan(workFrom, workTo);

/**
 * `now` plus `minutes` of the hall's working time. Time outside the daily
 * window does not count, so a request that arrives at 3 a.m. starts its clock
 * when the hall opens.
 */
export function addWorkingMinutes(now: number, minutes: number, workFrom: number, workTo: number, timeZone: string): number {
  const span = workSpan(workFrom, workTo);
  if (span >= 1440 || minutes <= 0) return now + minutes * 60_000;
  // Minutes since the window last opened. At or past its length, the hall is closed.
  let since = (localClock(now, timeZone).minutes - workFrom + 1440) % 1440;
  let wait = minutes;
  if (since >= span) {
    wait += 1440 - since; // until it opens again
    since = 0;
  }
  // Every window used up on the way is followed by a closed stretch that does not count.
  wait += (Math.ceil((since + minutes) / span) - 1) * (1440 - span);
  return Math.floor(now / 60_000) * 60_000 + wait * 60_000;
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

/** Like `int`, but a refusal names the field, so the person knows what to fix. */
export const num = (v: unknown, min: number, max: number, label: string): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.round(n) !== n || n < min || n > max) {
    return fail(400, 'BAD_INPUT', `«${label}»: اكتب رقماً صحيحاً من ${min} إلى ${max.toLocaleString('en-US')}.`);
  }
  return n;
};

/** Libyan mobile number, stored as 09XXXXXXXX. */
export function phoneOf(v: unknown): string | null {
  const d = String(v ?? '').replace(/[\s\-()]/g, '');
  const m = /^(?:\+?218|0)?(9[1-5]\d{7})$/.exec(d);
  return m ? `0${m[1]}` : null;
}

/**
 * Does this text carry a phone number? A hall's number is given out only by
 * the app's own button, which records who asked for it; a number typed into a
 * description would go around that.
 */
export function hasPhone(text: string): boolean {
  const normal = text
    // Arabic-Indic and Persian digits count like 0-9.
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
  const joined = normal
    // "091-234 56 78" and "(091) 2345678" are the same number as "0912345678":
    // spaces (also the invisible ones), dashes, dots, slashes and brackets between digits are dropped.
    .replace(/(?<=\d)[\s​-‏‪-‮⁦-⁩\-‐-―_ـ.·•\/\\()[\]{}]+(?=\d)/g, '');
  // A Libyan mobile (9X and seven more) or a landline with its area code (0XX
  // and seven more). Written in one piece the leading 0 or 218 may be missing;
  // pieced together from groups it must be there, or "9500 - 11500 د.ل" and a
  // date like 2026-12-10 would be taken for numbers.
  const whole = /(?<!\d)(?:(?:00218|218|0)?9[1-5]\d{7}|0[2-8]\d{8})(?!\d)/;
  const pieced = /(?<!\d)(?:(?:00218|218|0)9[1-5]\d{7}|0[2-8]\d{8})(?!\d)/;
  return whole.test(normal) || pieced.test(joined);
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

/** A hall's address in words, for paper: without the map link often pasted in it. */
export const addressWords = (address: string): string =>
  address.replace(/https?:\/\/[^\s،]+/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s،,·:–-]+|[\s،,·:–-]+$/g, '');

/** "300 ضيف · نساء", as far as it is known; '' when nothing is. */
export const guestsWords = (guests: number, kind?: string | null): string =>
  [guests ? `${guests} ضيف` : '', kind === 'men' ? 'رجال' : kind === 'women' ? 'نساء' : ''].filter(Boolean).join(' · ');
