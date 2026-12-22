import { daysBetween, toISO, todayISO } from '@/data/dates';
import { fmtClockAt, fmtDate, fmtRemaining } from '@/data/format';
import type { Booking, ISO } from '@/data/model';

/** The calendar day a moment falls on, on this phone's clock. */
export const dayOfMoment = (at: number): ISO => toISO(new Date(at));

/** A moment as the hall's staff would say it: "اليوم 6:05 م" / "أمس 10 ص" / "الخميس 10 ديسمبر 6 م". */
export function momentText(at: number): string {
  const day = dayOfMoment(at);
  const n = daysBetween(todayISO(), day);
  const name = n === 0 ? 'اليوم' : n === 1 ? 'غداً' : n === -1 ? 'أمس' : fmtDate(day);
  return `${name} ${fmtClockAt(at)}`;
}

/**
 * Whether a countdown from useRemaining has run out. The hook hands back
 * words only, so this compares them with the words it uses for "over".
 */
export const isOver = (remaining: string | null): boolean => remaining === fmtRemaining(0);

/** Still holding its time: waiting for a deposit, waiting for the hall, or confirmed. */
export const isLive = (b: Pick<Booking, 'status'>): boolean => b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed';

/** Where a booking's hours end, counted from its own day's midnight (past 1440 when it runs into the next day). */
export const endOf = (b: Pick<Booking, 'from' | 'to'>): number => (b.to > b.from ? b.to : b.to + 1440);

/** "طلب واحد" / "طلبان" / "3 طلبات" / "12 طلباً" */
export function requestsText(n: number): string {
  if (n === 1) return 'طلب واحد';
  if (n === 2) return 'طلبان';
  if (n >= 3 && n <= 10) return `${n} طلبات`;
  return `${n} طلباً`;
}

/** What the hall's staff typed, matched against a booking's customer, phone and code. */
export function matchesSearch(b: Pick<Booking, 'customerName' | 'customerPhone' | 'code'>, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  if (b.customerName.toLowerCase().includes(q)) return true;
  if (b.code.toLowerCase().includes(q)) return true;
  // "091-2345678", "0912345678" and "912345678" all find the same customer; so does the number part of a code.
  if (digits.length >= 3) {
    if (b.customerPhone.replace(/\D/g, '').includes(digits.replace(/^0/, ''))) return true;
    if (b.code.replace(/\D/g, '').includes(digits)) return true;
  }
  return false;
}
