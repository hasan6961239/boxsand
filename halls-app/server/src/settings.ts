import { FAMILY_IDS } from './themes';
import { fail, str, type Env } from './util';

/**
 * What the developers set from the dashboard without a new app build. Read by
 * the app through /api/config, so a changed number reaches every phone.
 */
export type AppSettings = {
  /** The developers' WhatsApp, for hall owners (renewing a subscription) and for customers. */
  supportWhatsapp: string;
  supportPhone: string;
  supportEmail: string;
  /** The families of looks switched off for everyone, comma-separated (Soft Teal is never among them). */
  themesOff: string;
  /** 'on' while people may sign in with a phone number; anything else and nobody can (the app shows "soon"). */
  phoneLogin: string;
};

const DEFAULTS: AppSettings = { supportWhatsapp: '', supportPhone: '', supportEmail: '', themesOff: '', phoneLogin: '' };
const KEYS = Object.keys(DEFAULTS) as (keyof AppSettings)[];

export async function readSettings(env: Env): Promise<AppSettings> {
  const rows = await env.DB.prepare('SELECT key, value FROM app_settings').all<{ key: string; value: string }>();
  const out = { ...DEFAULTS };
  for (const r of rows.results) {
    if (!(KEYS as string[]).includes(r.key)) continue;
    try {
      const v = JSON.parse(r.value);
      if (typeof v === 'string') out[r.key as keyof AppSettings] = v;
    } catch {
      // A value that cannot be read is left at its default.
    }
  }
  return out;
}

/** A Libyan number as the app dials it: 09XXXXXXXX, or the international form. Empty clears it. */
function supportNumber(v: unknown, label: string): string {
  const s = str(v, 30).replace(/[\s-]/g, '');
  if (!s) return '';
  if (!/^(\+?218|00218|0)?9\d{8}$/.test(s) && !/^\+?\d{8,15}$/.test(s)) fail(400, 'BAD_PHONE', `رقم غير صالح في «${label}».`);
  return s;
}

/** The statements that store the settings given, each checked first. */
export function writeSettings(env: Env, input: Record<string, unknown>): D1PreparedStatement[] {
  const now = Date.now();
  const next: Partial<AppSettings> = {};
  if (input.supportWhatsapp !== undefined) next.supportWhatsapp = supportNumber(input.supportWhatsapp, 'واتساب الدعم');
  if (input.supportPhone !== undefined) next.supportPhone = supportNumber(input.supportPhone, 'هاتف الدعم');
  if (input.supportEmail !== undefined) {
    const email = str(input.supportEmail, 120).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail(400, 'BAD_EMAIL', 'اكتب بريداً إلكترونياً صحيحاً للدعم.');
    next.supportEmail = email;
  }
  if (input.themesOff !== undefined) {
    const list = Array.isArray(input.themesOff) ? input.themesOff : String(input.themesOff).split(',');
    const off = [...new Set(list.map((v) => String(v).trim()).filter((v) => v && v !== 'teal'))];
    const bad = off.find((v) => !FAMILY_IDS.includes(v));
    if (bad) fail(400, 'BAD_INPUT', `مظهر غير معروف: ${bad}`);
    next.themesOff = off.join(',');
  }
  if (input.phoneLogin !== undefined) next.phoneLogin = input.phoneLogin === true || input.phoneLogin === 'on' ? 'on' : '';
  return Object.entries(next).map(([k, v]) =>
    env.DB.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(k, JSON.stringify(v), now),
  );
}

/** The families switched off, as a list. */
export const themesOffOf = (s: AppSettings | null): string[] => (s?.themesOff ? s.themesOff.split(',').filter(Boolean) : []);

/** Signing in with a phone number: off until the developers switch it on, and off when it cannot be told. */
export const phoneLoginOn = (s: AppSettings | null): boolean => s?.phoneLogin === 'on';
