/**
 * Confirming that a phone number is the person's own: a code sent by SMS
 * (Resala), typed back into the app. Each message costs money, so sends are
 * limited per number, per network address and per day for the whole app.
 */
import { attemptsLeft, countAttempt } from './auth';
import { resalaPhone, ResalaError, sendPin } from './resala';
import { fail, localClock, sha256, type Env } from './util';

export type CodePurpose = 'register' | 'reset';

const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const CODE_LENGTH = 6;
/** Seconds before another code may be sent to the same number. */
export const RESEND_SECONDS = 60;
/** Codes per number, and per network address, in 15 minutes. */
const SENDS_PER_PHONE = 3;
const SENDS_PER_ADDRESS = 10;
/** The whole app's ceiling per day unless SMS_DAILY_LIMIT says otherwise. */
const DEFAULT_DAILY_LIMIT = 300;

/** Codes are on once the Resala key is set. Without it, phone accounts are made without a code. */
export const codesEnabled = (env: Env) => !!env.RESALA_API_KEY;

const codeHash = (env: Env, phone: string, purpose: CodePurpose, code: string) => sha256(`${purpose}:${phone}:${code}:${env.PASSWORD_PEPPER ?? ''}`);

/** Tells the developers, at most every 15 minutes, that codes cannot be sent (no credit, expired account…). */
async function alertAdmins(env: Env, text: string): Promise<void> {
  if (!(await attemptsLeft(env, 'sms-alert', 1))) return;
  const now = Date.now();
  await env.DB.batch([
    countAttempt(env, 'sms-alert'),
    env.DB
      .prepare(`INSERT INTO notices (id, user_id, kind, title, body, created_at) SELECT lower(hex(randomblob(16))), id, 'info', ?, ?, ? FROM users WHERE role = 'admin' AND blocked = 0`)
      .bind('رسائل التحقق متوقفة', text, now),
  ]);
}

/**
 * Sends a code to `phone` (09XXXXXXXX) for `purpose`. The caller has checked
 * whether an account with this number should or should not exist.
 */
export async function sendCode(env: Env, phone: string, purpose: CodePurpose, ip: string): Promise<{ resendIn: number; length: number }> {
  const to = resalaPhone(phone);
  if (!to) fail(400, 'NOT_REACHABLE', 'رسائل التحقق تصل لأرقام ليبيانا والمدار فقط (تبدأ بـ 091 أو 092 أو 093 أو 094).');
  const now = Date.now();
  const last = await env.DB.prepare('SELECT sent_at FROM phone_codes WHERE phone = ? AND purpose = ?').bind(phone, purpose).first<{ sent_at: number }>();
  if (last && now - last.sent_at < RESEND_SECONDS * 1000) {
    const wait = Math.ceil((RESEND_SECONDS * 1000 - (now - last.sent_at)) / 1000);
    fail(429, 'WAIT', `أُرسل كود لهذا الرقم قبل قليل. تقدر تطلب كوداً جديداً بعد ${wait} ثانية.`);
  }
  const [phoneOk, addressOk] = await Promise.all([attemptsLeft(env, `sms:${phone}`, SENDS_PER_PHONE), attemptsLeft(env, `sms-ip:${ip}`, SENDS_PER_ADDRESS)]);
  if (!phoneOk || !addressOk) fail(429, 'TOO_MANY', 'طلبت أكواداً كثيرة في وقت قصير. انتظر ربع ساعة ثم حاول من جديد.');
  const day = localClock(now, env.TIMEZONE).date;
  const limit = Number(env.SMS_DAILY_LIMIT) || DEFAULT_DAILY_LIMIT;
  const today = await env.DB.prepare('SELECT sent FROM sms_daily WHERE day = ?').bind(day).first<{ sent: number }>();
  if ((today?.sent ?? 0) >= limit) {
    await alertAdmins(env, `وصل عدد رسائل التحقق اليوم إلى الحد (${limit})، فتوقف الإرسال حتى الغد. ارفع الحد من إعدادات الخادم (SMS_DAILY_LIMIT) إن كان الإقبال حقيقياً.`);
    fail(503, 'SMS_LIMIT', 'خدمة رسائل التحقق مشغولة اليوم. حاول غداً أو تواصل مع الدعم.');
  }

  // Counted before sending: a send that fails after reaching Resala may still have gone out, and is not retried.
  await env.DB.batch([
    countAttempt(env, `sms:${phone}`),
    countAttempt(env, `sms-ip:${ip}`),
    env.DB.prepare('INSERT INTO sms_daily (day, sent) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET sent = sent + 1').bind(day),
  ]);
  let pin: string;
  try {
    pin = (await sendPin(env, to!, { len: CODE_LENGTH, serviceName: 'Salati' })).pin;
  } catch (e) {
    if (e instanceof ResalaError) {
      if (e.type === 'InputValidation') fail(400, 'NOT_REACHABLE', 'رسائل التحقق تصل لأرقام ليبيانا والمدار فقط (تبدأ بـ 091 أو 092 أو 093 أو 094).');
      if (e.accountProblem) {
        const why = e.type === 'InsufficientCredit' ? 'انتهى رصيد «رسالة».' : e.type === 'AccountExpired' ? 'انتهت صلاحية حساب «رسالة».' : 'مفتاح «رسالة» غير مقبول.';
        await alertAdmins(env, `${why} لا تصل أكواد التحقق للزبائن حتى يُحلّ ذلك من لوحة «رسالة».`);
        fail(503, 'SMS_UNAVAILABLE', 'خدمة رسائل التحقق متوقفة مؤقتاً. حاول لاحقاً أو تواصل مع الدعم.');
      }
      console.error('resala send failed', e.status, e.type);
    } else {
      console.error('resala send failed', e);
    }
    fail(502, 'SMS_FAILED', 'تعذّر إرسال الكود الآن. انتظر دقيقة ثم اطلب كوداً جديداً.');
  }
  await env.DB
    .prepare(
      `INSERT INTO phone_codes (phone, purpose, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT(phone, purpose) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`,
    )
    .bind(phone, purpose, await codeHash(env, phone, purpose, pin!), now + CODE_MINUTES * 60_000, now)
    .run();
  return { resendIn: RESEND_SECONDS, length: CODE_LENGTH };
}

/** Checks a typed code; refuses with a reason the person can act on. A right code is used up. */
export async function useCode(env: Env, phone: string, purpose: CodePurpose, code: unknown): Promise<void> {
  const typed = typeof code === 'string' ? code.replace(/\D/g, '') : '';
  const row = await env.DB.prepare('SELECT code_hash, expires_at, attempts FROM phone_codes WHERE phone = ? AND purpose = ?').bind(phone, purpose).first<{ code_hash: string; expires_at: number; attempts: number }>();
  if (!row) fail(400, 'NO_CODE', 'اطلب كود التحقق أولاً.');
  if (row!.expires_at < Date.now()) fail(400, 'CODE_EXPIRED', 'انتهت صلاحية الكود. اطلب كوداً جديداً.');
  if (row!.attempts >= CODE_TRIES) fail(429, 'CODE_LOCKED', 'أدخلت كوداً خاطئاً مرات كثيرة. اطلب كوداً جديداً.');
  if (!typed || (await codeHash(env, phone, purpose, typed)) !== row!.code_hash) {
    await env.DB.prepare('UPDATE phone_codes SET attempts = attempts + 1 WHERE phone = ? AND purpose = ?').bind(phone, purpose).run();
    fail(400, 'BAD_CODE', 'الكود غير صحيح.');
  }
  await env.DB.prepare('DELETE FROM phone_codes WHERE phone = ? AND purpose = ?').bind(phone, purpose).run();
}

