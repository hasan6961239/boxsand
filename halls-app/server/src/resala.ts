/**
 * Resala (resala.ly): text messages and verification codes to Libyan mobiles.
 * One small typed function per call. The API key is the Worker secret
 * RESALA_API_KEY (it starts with "rsl_"), never written in code.
 *
 * Rules kept here:
 * - Failures are told apart by the response's `type`, never by its message text.
 * - A failed send is never retried automatically: the message may already have gone out.
 * - Only Libyana and Almadar numbers (091–094) can receive.
 * - What Resala answers (it includes the account holder's own details) stays on the server.
 */
import type { Env } from './util';

const BASE = 'https://dev.resala.ly/api/v1';

export type ResalaErrorType =
  | 'AccountExpired'
  | 'InsufficientCredit'
  | 'BadRequest'
  | 'Unauthorized'
  | 'TokenExpired'
  | 'Forbidden'
  | 'NotFound'
  | 'InputValidation'
  /** No answer at all (network), or an answer that is not Resala's error shape. */
  | 'Network'
  | 'Unknown'
  /** RESALA_API_KEY is not set on this server. */
  | 'NotConfigured';

export class ResalaError extends Error {
  constructor(
    public status: number,
    public type: ResalaErrorType,
    message: string,
    /** For InputValidation: the messages for each field, e.g. { phone: ['…'] }. */
    public errors: Record<string, string[]> = {},
  ) {
    super(message);
  }

  /** The account itself cannot send (no credit, expired, bad key): nothing the user can fix. */
  get accountProblem(): boolean {
    return ['AccountExpired', 'InsufficientCredit', 'Unauthorized', 'TokenExpired', 'Forbidden', 'NotConfigured'].includes(this.type);
  }
}

const KNOWN: ResalaErrorType[] = ['AccountExpired', 'InsufficientCredit', 'BadRequest', 'Unauthorized', 'TokenExpired', 'Forbidden', 'NotFound', 'InputValidation'];

type Query = Record<string, string | number | boolean | undefined>;

async function call<T>(env: Env, method: 'GET' | 'POST', path: string, query: Query = {}, body?: unknown): Promise<T> {
  const key = env.RESALA_API_KEY;
  if (!key) throw new ResalaError(0, 'NotConfigured', 'RESALA_API_KEY is not set');
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new ResalaError(0, 'Network', e instanceof Error ? e.message : 'network error');
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const type = typeof data?.type === 'string' && (KNOWN as string[]).includes(data.type) ? (data.type as ResalaErrorType) : 'Unknown';
    const errors = data?.errors && typeof data.errors === 'object' ? (data.errors as Record<string, string[]>) : {};
    throw new ResalaError(res.status, type, typeof data?.message === 'string' ? data.message : `HTTP ${res.status}`, errors);
  }
  return data as T;
}

/** A Libyan mobile as Resala wants it: 0912345678 → 218912345678. Null for numbers it cannot reach. */
export function resalaPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  const local = digits.startsWith('218') ? `0${digits.slice(3)}` : digits.startsWith('9') ? `0${digits}` : digits;
  return /^09[1-4]\d{7}$/.test(local) ? `218${local.slice(1)}` : null;
}

/** Test mode (RESALA_TEST=true): Resala answers as usual but sends nothing and charges nothing. */
const testFlag = (env: Env) => (env.RESALA_TEST === 'true' ? 1 : undefined);

/* ───────────── 1. verification codes ───────────── */

export type PinOptions = {
  /** Shown after the code in the text: "رمز التحقق: 482913 - <service_name>". */
  serviceName?: string;
  len?: 4 | 5 | 6;
  /** A registered sender name, matched exactly; otherwise the account's default is used. */
  sender?: string;
  autofill?: string;
};

export type PinResponse = {
  id: string;
  /** The code that was sent. Checking what the person types against it is our job. */
  pin: string;
  code: string;
  region: string;
  number: string;
  content: string;
  hit_count: number;
  created_at: string;
  updated_at: string;
  /** The sender name actually used. */
  sender_name: string;
};

/** Generates a code, sends it by SMS to `phone` (218XXXXXXXXX) and returns it. */
export function sendPin(env: Env, phone: string, opts: PinOptions = {}): Promise<PinResponse> {
  return call<PinResponse>(env, 'POST', '/pins', { service_name: opts.serviceName, len: opts.len, sender: opts.sender, autofill: opts.autofill, test: testFlag(env) }, { phone });
}

/* ───────────── 2. template messages ───────────── */

/** One recipient of a template: its phone, the template's $1, $2… values, and an optional time. */
export type TemplateRecord = { phone: string; scheduled_at?: string } & { [placeholder: `$${number}`]: string };

export type TemplateSendOptions = { sender?: string; scheduledAt?: string };

export type TemplateSendResponse = {
  is_prod: boolean;
  total_messages: number;
  total_free_messages: number;
  total_sent_free_messages: number;
  total_cost: number;
  succeeded: number;
  failed: number;
  failed_numbers: string[];
  /** Rows skipped (not sent, not charged): not Libyana or Almadar numbers. */
  invalid_numbers: string[];
  /** The sender name actually used on each network. */
  sender_names: Partial<Record<'libyana' | 'almadar' | 'international', string>>;
  sms_template_version: { id: string; version_number: number; body: string; status: string };
};

/** Sends an approved template (made in Resala's dashboard) to many recipients at once. */
export function sendTemplate(env: Env, templateId: string, records: TemplateRecord[], opts: TemplateSendOptions = {}): Promise<TemplateSendResponse> {
  return call<TemplateSendResponse>(env, 'POST', '/messages/send-template', { sms_template_id: templateId, sender: opts.sender, scheduled_at: opts.scheduledAt, test: testFlag(env) }, { records });
}

/* ───────────── 3. the log of sent messages ───────────── */

export type SentMessage = {
  id: string;
  code: string;
  region: string;
  number: string;
  content: string;
  source: string;
  status: string;
  pages: number;
  env: string;
  created_at: string;
  updated_at: string;
};

export type SentViewResponse = { data: SentMessage[]; meta: { total: number; per_page: number; current_page: number; last_page: number } };

export type SentViewOptions = { filters?: string; q?: string; sorts?: string; page?: number; paginate?: number };

export function sentView(env: Env, opts: SentViewOptions = {}): Promise<SentViewResponse> {
  return call<SentViewResponse>(env, 'GET', '/sent-view', { filters: opts.filters, q: opts.q, sorts: opts.sorts, page: opts.page, paginate: opts.paginate });
}
