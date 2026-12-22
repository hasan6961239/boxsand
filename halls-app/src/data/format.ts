import { daysBetween, fromISO, todayISO } from './dates';
import type { Audience, BookingStatus, ISO } from './model';

export const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

/** Indexed by Date.getDay(). */
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** Week header, Saturday first. */
export const WEEK_HEADER = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];

export const dayName = (s: ISO) => DAYS[fromISO(s).getDay()];
export const dayNum = (s: ISO) => fromISO(s).getDate();
export const monthName = (s: ISO) => MONTHS[fromISO(s).getMonth()];

/** الخميس 10 ديسمبر */
export const fmtDate = (s: ISO) => `${dayName(s)} ${dayNum(s)} ${monthName(s)}`;

/** الخميس 10 ديسمبر 2026 */
export const fmtDateLong = (s: ISO) => `${fmtDate(s)} ${fromISO(s).getFullYear()}`;

/** ديسمبر 2026 */
export const fmtMonth = (s: ISO) => `${monthName(s)} ${fromISO(s).getFullYear()}`;

const group = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 4,500 د.ل */
export const money = (n: number) => `${group(n)} د.ل`;

export const num = group;

/** Arabic plural rules for the handful of nouns the app counts. */
function plural(n: number, one: string, two: string, few: string, many: string) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

export const hoursText = (n: number) => plural(n, 'ساعة', 'ساعتان', 'ساعات', 'ساعة');
export const daysText = (n: number) => plural(n, 'يوم', 'يومان', 'أيام', 'يوماً');
export const minutesText = (n: number) => plural(n, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة');
export const hallsText = (n: number) => plural(n, 'صالة', 'صالتان', 'صالات', 'صالة');
/** "صالة واحدة متاحة"، "صالتان متاحتان"، "3 صالات متاحة" */
export const freeHallsText = (n: number) => plural(n, 'صالة واحدة متاحة', 'صالتان متاحتان', 'صالات متاحة', 'صالة متاحة');
export const guestsText = (n: number) => `${group(n)} ضيف`;

/** "300 ضيف · نساء", as far as it is known. */
export const guestsLine = (b: { guests: number; guestsKind?: 'men' | 'women' | null }): string =>
  [b.guests ? guestsText(b.guests) : '', b.guestsKind === 'men' ? 'رجال' : b.guestsKind === 'women' ? 'نساء' : ''].filter(Boolean).join(' · ');

/** "2,000 – 5,000 د.ل" read from the right (hence the mark: two bare numbers would run left to right), or the one price when everything costs the same. */
export const priceSpan = (from: number, to?: number): string => (to && to > from ? `\u200f${group(from)} – ${group(to)} د.ل` : `${group(from)} د.ل`);

/** Time left on a hold: "يوم و6 ساعات" / "5 ساعات و12 دقيقة" / "12 دقيقة". */
export function fmtRemaining(ms: number): string {
  if (ms <= 0) return 'انتهت المهلة';
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return h > 0 ? `${daysText(d)} و${hoursText(h)}` : daysText(d);
  if (h > 0) return m > 0 ? `${hoursText(h)} و${minutesText(m)}` : hoursText(h);
  return minutesText(Math.max(m, 1));
}

/** اليوم / غداً / بعد 5 أيام / قبل 3 أيام */
export function relDay(s: ISO): string {
  const n = daysBetween(todayISO(), s);
  if (n === 0) return 'اليوم';
  if (n === 1) return 'غداً';
  if (n === -1) return 'أمس';
  if (n > 1) return `بعد ${daysText(n)}`;
  return `قبل ${daysText(-n)}`;
}

/**
 * A time of day given as minutes from midnight: 1080 → "6 م", 1110 → "6:30 م".
 * Values past midnight wrap, so 1500 (1 a.m. the next day) → "1 ص".
 */
export function fmtClock(minutes: number): string {
  const t = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(t / 60);
  const m = t % 60;
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${m < 10 ? `0${m}` : m} ${suffix}` : `${h12} ${suffix}`;
}

/** "6 م – 12 ص" */
export const fmtRange = (from: number, to: number) => `${fmtClock(from)} – ${fmtClock(to)}`;

/** A moment in time as a clock reading on this phone: "6:05 م". */
export const fmtClockAt = (at: number) => {
  const d = new Date(at);
  return fmtClock(d.getHours() * 60 + d.getMinutes());
};

/**
 * Weekdays as people say them: "الخميس والجمعة"، "الخميس والجمعة والسبت". The
 * week starts on Saturday, but a run of days that crosses Saturday is kept in
 * one piece, so the list begins after its widest gap.
 */
export function weekdaysText(days: number[]): string {
  const at = (d: number) => (d + 1) % 7;
  const sorted = [...new Set(days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => at(a) - at(b));
  if (sorted.length < 2) return sorted.map((d) => DAYS[d]).join('');
  let first = 0;
  let widest = -1;
  sorted.forEach((d, i) => {
    const gap = (at(d) - at(sorted[(i + sorted.length - 1) % sorted.length]) + 7) % 7;
    if (gap > widest) {
      widest = gap;
      first = i;
    }
  });
  return [...sorted.slice(first), ...sorted.slice(0, first)].map((d) => DAYS[d]).join(' و');
}

export const audienceLabel: Record<Audience, string> = {
  women: 'نسائية',
  men: 'رجالية',
  both: 'للرجال أو للنساء',
};

export const audienceShort: Record<Audience, string> = {
  women: 'نسائية',
  men: 'رجالية',
  both: 'رجال أو نساء',
};

export const statusLabel: Record<BookingStatus, string> = {
  tentative: 'حجز مبدئي',
  review: 'بانتظار ردّ الصالة',
  confirmed: 'مؤكد',
  rejected: 'مرفوض',
  cancelled: 'ملغي',
  expired: 'انتهت المهلة',
};

export const statusTone: Record<BookingStatus, 'amber' | 'brass' | 'green' | 'red' | 'neutral'> = {
  tentative: 'amber',
  review: 'brass',
  confirmed: 'green',
  rejected: 'red',
  cancelled: 'neutral',
  expired: 'neutral',
};

export const EVENT_TYPES = ['عرس', 'خطوبة', 'حنّة', 'فاتحة', 'تخرّج', 'مناسبة أخرى'];

/** Libyan mobile: 09X-XXXXXXX (Libyana 092/094, Al-Madar 091/093, …). */
export const isLibyanMobile = (v: string) => /^(?:\+?218|0)?9[1-5]\d{7}$/.test(v.replace(/[\s-]/g, ''));

/** "0912345678" → "091-2345678" */
export function fmtPhone(v: string): string {
  const d = v.replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3)}` : v;
}

/** International form for tel: and wa.me links. */
export function intlPhone(v: string): string {
  const d = v.replace(/\D/g, '');
  if (d.startsWith('218')) return d;
  if (d.startsWith('0')) return `218${d.slice(1)}`;
  return `218${d}`;
}
