import { addDays, addMonths, monthEnd, monthStart, todayISO } from '@/data/dates';
import { fmtDate, MONTHS, money, num } from '@/data/format';
import type { AccountPayment, ExpenseCategory, ISO, PayMethod } from '@/data/model';

/** The same words as the owners' web page, so both read alike. */
export const METHODS: Record<PayMethod, string> = { cash: 'نقداً', transfer: 'تحويل', card: 'بطاقة', cheque: 'صك', other: 'أخرى' };
export const METHOD_ORDER = Object.keys(METHODS) as PayMethod[];

export const EXPENSE_CATEGORIES: Record<ExpenseCategory, string> = {
  food: 'أكل ومتعهدين',
  supplies: 'مستلزمات',
  utilities: 'كهرباء وماء واتصالات',
  maintenance: 'صيانة',
  rent: 'إيجار',
  wages: 'رواتب وأجور',
  marketing: 'دعاية',
  other: 'أخرى',
};
export const CATEGORY_ORDER = Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[];

/** How a payment reads on its line. */
export function paymentTitle(p: AccountPayment): string {
  if (p.kind === 'deposit') return 'العربون';
  if (p.kind === 'refund') return p.note || 'مُرجَع للزبون';
  return p.note || 'دفعة';
}

/**
 * "2,500 د.ل", or "−500 د.ل" for money given back or taken off. The sign is
 * kept on the left of its number, as amounts are written, inside right-to-left text.
 */
export const signed = (n: number) => (n < 0 ? `\u2066−${num(-n)}\u2069 د.ل` : money(n));

/** A bare figure with its sign kept on its left, for tables already headed "بالدينار". */
export const signedNum = (n: number) => (n < 0 ? `\u2066−${num(-n)}\u2069` : num(n));

/** What is left on a booking, in words, whichever way it goes. */
export function remainingText(remaining: number): { label: string; value: string; tone?: 'green' | 'red' | 'amber' } {
  if (remaining > 0) return { label: 'الباقي على الزبون', value: money(remaining), tone: 'amber' };
  if (remaining < 0) return { label: 'للزبون عند الصالة', value: money(-remaining), tone: 'red' };
  return { label: 'الحساب مسدَّد', value: money(0), tone: 'green' };
}

/** "مارس 2027" from "2027-03". */
export const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export type Span = 'month' | 'last' | 'quarter' | 'year';
export const SPANS: { value: Span; label: string }[] = [
  { value: 'month', label: 'هذا الشهر' },
  { value: 'last', label: 'الشهر الماضي' },
  { value: 'quarter', label: 'آخر 3 أشهر' },
  { value: 'year', label: 'هذه السنة' },
];

/** The days a span covers, up to today for the ones still running. */
export function spanDays(span: Span, today: ISO = todayISO()): { from: ISO; to: ISO } {
  if (span === 'last') {
    const m = addMonths(monthStart(today), -1);
    return { from: m, to: monthEnd(m) };
  }
  if (span === 'quarter') return { from: addMonths(monthStart(today), -2), to: monthEnd(today) };
  if (span === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  return { from: monthStart(today), to: monthEnd(today) };
}

/** "من الأحد 1 مارس إلى الثلاثاء 31 مارس" */
export const spanText = (from: ISO, to: ISO) => (from === to ? fmtDate(from) : `من ${fmtDate(from)} إلى ${fmtDate(to)}`);

/** The last few days, to pick when the money changed hands. */
export const recentDays = (today: ISO = todayISO()) => [
  { value: today, label: 'اليوم' },
  { value: addDays(today, -1), label: 'أمس' },
  { value: addDays(today, -2), label: 'قبل يومين' },
];

/** "يوم عمل واحد"، "يوما عمل"، "5 أيام عمل"، "12 يوم عمل" */
export const workDaysText = (n: number) => (n === 1 ? 'يوم عمل واحد' : n === 2 ? 'يوما عمل' : n <= 10 ? `${num(n)} أيام عمل` : `${num(n)} يوم عمل`);
/** "حجز واحد"، "حجزان"، "3 حجوزات"، "11 حجزاً" */
export const bookingsText = (n: number) => (n === 1 ? 'حجز واحد' : n === 2 ? 'حجزان' : n <= 10 ? `${num(n)} حجوزات` : `${num(n)} حجزاً`);
/** "مناسبة واحدة"، "مناسبتان"، "4 مناسبات"، "15 مناسبة" */
export const eventsText = (n: number) => (n === 1 ? 'مناسبة واحدة' : n === 2 ? 'مناسبتان' : n <= 10 ? `${num(n)} مناسبات` : `${num(n)} مناسبة`);
/** "مصروف واحد"، "مصروفان"، "3 مصروفات"، "20 مصروفاً" */
export const expensesText = (n: number) => (n === 1 ? 'مصروف واحد' : n === 2 ? 'مصروفان' : n <= 10 ? `${num(n)} مصروفات` : `${num(n)} مصروفاً`);
/** "مرة واحدة"، "مرتان"، "3 مرات"، "14 مرة" */
export const timesText = (n: number) => (n === 1 ? 'مرة واحدة' : n === 2 ? 'مرتان' : n <= 10 ? `${num(n)} مرات` : `${num(n)} مرة`);
