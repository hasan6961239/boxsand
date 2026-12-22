/**
 * What a hall sells and what it costs: ready-made periods, or any stretch of
 * whole hours inside its opening window. Pure functions, mirrored on the
 * server, which has the final say.
 */
import { fromISO, weekday } from './dates';
import { daysText, fmtDate, fmtRange, priceSpan } from './format';
import type { Booking, DayAvailability, Hall, HourlyRules, ISO, Period, SlotChoice } from './model';
import { listedEvents, pricesByEvent } from './offers';
import { quote, type Quote } from './pricing';

const HOUR = 60;

/** Does this date carry the hall's special price (by default Thursday and Friday)? */
export const isSpecialDay = (hall: Pick<Hall, 'specialDays'>, date: ISO): boolean => hall.specialDays.includes(weekday(date));

export const periodPrice = (hall: Pick<Hall, 'specialDays'>, p: Period, date: ISO): number =>
  isSpecialDay(hall, date) ? p.specialPrice : p.price;

export const hourRate = (hall: Pick<Hall, 'specialDays' | 'hourly'>, date: ISO): number =>
  isSpecialDay(hall, date) ? hall.hourly.specialPrice : hall.hourly.price;

/**
 * The hourly opening window as [from, to) in minutes from the day's midnight.
 * A hall that closes after midnight gets a `to` beyond 1440.
 */
export const openWindow = (r: HourlyRules): [number, number] => [r.openFrom, r.openTo > r.openFrom ? r.openTo : r.openTo + 1440];

/** A period's length in minutes; one that ends at or before its start runs past midnight. */
export const periodMinutes = (p: Pick<Period, 'from' | 'to'>): number => (p.to > p.from ? p.to - p.from : p.to + 1440 - p.from);

export const isPeriodChoice = (c: SlotChoice): c is { periodId: string } => 'periodId' in c;

/**
 * What this choice costs on this date, for this occasion: the occasion's or
 * the period's price, the special-day price, then the best offer. The server
 * works it out with the same function.
 */
export const quoteOf = (hall: Hall, date: ISO, choice: SlotChoice, eventTypeId: string | null = null): Quote =>
  quote({ ...hall, features: hall.features ?? undefined }, date, choice, eventTypeId);

/** The rent for this choice on this date, before the deposit is taken off. */
export const priceOf = (hall: Hall, date: ISO, choice: SlotChoice, eventTypeId: string | null = null): number =>
  quoteOf(hall, date, choice, eventTypeId).price;

/** What this time costs before the occasion is known: each occasion's price on the date, the least and the dearest. */
export function quotesOn(hall: Hall, date: ISO, choice: SlotChoice) {
  const quotes = pricesByEvent(hall) ? listedEvents(hall).map((t) => quoteOf(hall, date, choice, t.id)) : [quoteOf(hall, date, choice)];
  const least = quotes.reduce((a, b) => (b.price < a.price ? b : a));
  return { least, most: Math.max(...quotes.map((q) => q.price)) };
}

/** "2,000 – 5,000 د.ل" for a time whose occasion is not chosen yet. */
export function spanOn(hall: Hall, date: ISO, choice: SlotChoice): string {
  const { least, most } = quotesOn(hall, date, choice);
  return priceSpan(least.price, most);
}

/** Whether some offer of the hall touches this date (for marking it on a calendar). */
export const hasOffer = (hall: Hall, date: ISO): boolean => !!hall.features?.offers && (hall.offers ?? []).some((o) => date >= o.from && date <= o.to);

/**
 * The deposit for a booking that costs `price`: its occasion's, or the hall's,
 * but never more than the rent itself (a short hourly booking can cost less).
 * The server applies the same rule.
 */
export const depositFor = (hall: Pick<Hall, 'deposit' | 'eventTypes'>, price: number, eventTypeId: string | null = null): number =>
  Math.min(hall.eventTypes?.find((t) => t.id === eventTypeId)?.deposit ?? hall.deposit, price);

/** The deposits this hall asks for across its occasions, whatever the time costs: the least and the most. */
export function depositSpan(hall: Hall) {
  const all = pricesByEvent(hall) ? listedEvents(hall).map((t) => t.deposit ?? hall.deposit) : [hall.deposit];
  return { least: Math.min(...all), most: Math.max(...all) };
}

/** The same for one time on one date, where the occasion is not chosen yet: never more than the rent. */
export function depositsOn(hall: Hall, date: ISO, choice: SlotChoice) {
  const ids = pricesByEvent(hall) ? listedEvents(hall).map((t) => t.id) : [null];
  const all = ids.map((id) => depositFor(hall, quoteOf(hall, date, choice, id).price, id));
  return { least: Math.min(...all), most: Math.max(...all) };
}

/** Would a hold of the hall's full length outlast the start of this event? It ends when the event begins. */
export function holdUntilStart(hall: Hall, date: ISO, choice: SlotChoice): boolean {
  const from = isPeriodChoice(choice) ? (hall.periods.find((p) => p.id === choice.periodId)?.from ?? 0) : choice.from;
  return fromISO(date).getTime() + from * 60_000 < Date.now() + hall.holdHours * 3_600_000;
}

/** What is still to pay on a booking, as its account has it. Null when this account is not for the one looking. */
export function restOf(b: Pick<Booking, 'status' | 'account' | 'price' | 'deposit'>): number | null {
  if (b.status === 'confirmed' && b.account !== undefined) return b.account ? b.account.rest : null;
  return Math.max(0, b.price - b.deposit);
}

/** "مسائية · 6 م – 12 ص" */
export const periodLabel = (p: Period): string => `${p.name} · ${fmtRange(p.from, p.to)}`;

/** The chosen time in words: a period with its hours, or just the hours. */
export function choiceLabel(hall: Hall, choice: SlotChoice): string {
  if (isPeriodChoice(choice)) {
    const p = hall.periods.find((x) => x.id === choice.periodId);
    return p ? periodLabel(p) : '';
  }
  return fmtRange(choice.from, choice.to);
}

/** " · 3 أيام" for a booking of several days, so every row that names its time says so. */
const daysOf = (b: Pick<Booking, 'group'>): string => (b.group && b.group.days.length > 1 ? ` · ${daysText(b.group.days.length)}` : '');

/** A booking's time as it was booked: "مسائية · 6 م – 12 ص", or "4 م – 9 م" for hours; " · 3 أيام" when it covers several. */
export const bookingSlot = (b: Pick<Booking, 'slotLabel' | 'from' | 'to' | 'group'>): string =>
  (b.slotLabel ? `${b.slotLabel} · ${fmtRange(b.from, b.to)}` : fmtRange(b.from, b.to)) + daysOf(b);

/** The short form for a crowded row: the period's name, or the hours. */
export const bookingSlotShort = (b: Pick<Booking, 'slotLabel' | 'from' | 'to' | 'group'>): string => (b.slotLabel || fmtRange(b.from, b.to)) + daysOf(b);

/**
 * The first day of a booking of several days stands for the whole booking
 * wherever it is answered, paid or owed: in requests, holds, debts and rings.
 * Calendars show every day.
 */
export const isFirstDay = (b: Pick<Booking, 'id' | 'groupId'>): boolean => !b.groupId || b.groupId === b.id;

/** "الخميس 5 يناير، الجمعة 6 يناير" */
export const groupDates = (b: Pick<Booking, 'group' | 'date'>): string => (b.group ? b.group.days.map((d) => fmtDate(d.date)).join('، ') : fmtDate(b.date));

/** The same booking as a choice, e.g. to look its period up on the hall. */
export const choiceOfBooking = (b: Pick<Booking, 'periodId' | 'from' | 'to'>): SlotChoice =>
  b.periodId ? { periodId: b.periodId } : { from: b.from, to: b.to };

/** The choice as route parameters, for handing it from the hall page to the booking form. */
export const choiceParams = (c: SlotChoice): Record<string, string> =>
  isPeriodChoice(c) ? { periodId: c.periodId } : { from: String(c.from), to: String(c.to) };

/** Reads a choice back from route parameters. Null if they do not describe one. */
export function choiceFromParams(p: { periodId?: string | string[]; from?: string | string[]; to?: string | string[] }): SlotChoice | null {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const periodId = one(p.periodId);
  if (periodId) return { periodId };
  const from = Number(one(p.from));
  const to = Number(one(p.to));
  return Number.isInteger(from) && Number.isInteger(to) && to > from && one(p.from) !== undefined ? { from, to } : null;
}

/* ───────────── hourly halls ───────────── */

const isClear = (day: DayAvailability | undefined, from: number, to: number) => !day?.busy.some((b) => b.from < to && b.to > from);

const dayClosed = (day: DayAvailability | undefined) => day?.state === 'blocked' || day?.state === 'past';

/**
 * Hours at which a booking of at least the hall's minimum length can start.
 * `notBefore` drops hours that have already gone by when the date is today.
 */
export function freeStarts(hall: Pick<Hall, 'hourly'>, day: DayAvailability | undefined, notBefore = 0): number[] {
  if (dayClosed(day)) return [];
  const [open, close] = openWindow(hall.hourly);
  const min = hall.hourly.minHours * HOUR;
  const out: number[] = [];
  for (let t = Math.ceil(open / HOUR) * HOUR; t + min <= close; t += HOUR) {
    if (t >= notBefore && isClear(day, t, t + min)) out.push(t);
  }
  return out;
}

/** Every hour a booking that starts at `from` may end at, shortest first. Empty if `from` cannot be booked. */
export function endsFor(hall: Pick<Hall, 'hourly'>, day: DayAvailability | undefined, from: number): number[] {
  if (dayClosed(day)) return [];
  const [open, close] = openWindow(hall.hourly);
  if (from < open || from % HOUR !== 0) return [];
  const out: number[] = [];
  for (let t = from + hall.hourly.minHours * HOUR; t <= close; t += HOUR) {
    if (!isClear(day, from, t)) break;
    out.push(t);
  }
  return out;
}

export type HourCell = { from: number; state: 'free' | 'tentative' | 'booked' | 'closed' };

/** The opening window hour by hour, for drawing the day as a strip. */
export function hourCells(hall: Pick<Hall, 'hourly'>, day: DayAvailability | undefined): HourCell[] {
  const [open, close] = openWindow(hall.hourly);
  const closed = dayClosed(day);
  const cells: HourCell[] = [];
  for (let t = Math.ceil(open / HOUR) * HOUR; t + HOUR <= close; t += HOUR) {
    const hit = day?.busy.find((b) => b.from < t + HOUR && b.to > t);
    cells.push({ from: t, state: closed ? 'closed' : hit ? hit.state : 'free' });
  }
  return cells;
}
