import { daysBetween, toISO, todayISO } from '@/data/dates';
import { fmtClockAt, fmtDate, fmtRemaining } from '@/data/format';
import type { ISO } from '@/data/model';

/** The calendar day a moment falls on, on this phone's clock. */
export const dayOfMoment = (at: number): ISO => toISO(new Date(at));

/** A moment as a person would say it: "اليوم 6:05 م" / "غداً 10 ص" / "الخميس 10 ديسمبر 6 م". */
export function momentText(at: number): string {
  const day = dayOfMoment(at);
  const n = daysBetween(todayISO(), day);
  const name = n === 0 ? 'اليوم' : n === 1 ? 'غداً' : n === -1 ? 'أمس' : fmtDate(day);
  return `${name} ${fmtClockAt(at)}`;
}

/**
 * Whether a countdown produced by useRemaining has run out. The hook only
 * hands back words, so this compares them with the words it uses for "over".
 */
export const isOver = (remaining: string | null): boolean => remaining === fmtRemaining(0);

/**
 * A booking code as it should sit inside a sentence: a line may otherwise
 * break after its hyphen and leave "FR-" hanging at the end of a line.
 */
export const unbroken = (code: string): string => code.replace(/-/g, '\u2060-\u2060');
