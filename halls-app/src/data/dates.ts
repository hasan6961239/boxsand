import type { ISO } from './model';

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export const toISO = (d: Date): ISO => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Parsed as local midnight, never UTC, so a date never shifts by a day. */
export const fromISO = (s: ISO): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const todayISO = (): ISO => toISO(new Date());

export const addDays = (s: ISO, n: number): ISO => {
  const d = fromISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
};

export const monthStart = (s: ISO): ISO => `${s.slice(0, 7)}-01`;

export const addMonths = (s: ISO, n: number): ISO => {
  const d = fromISO(monthStart(s));
  d.setMonth(d.getMonth() + n);
  return toISO(d);
};

export const daysInMonth = (s: ISO): number => {
  const d = fromISO(monthStart(s));
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
};

export const monthEnd = (s: ISO): ISO => `${s.slice(0, 7)}-${pad(daysInMonth(s))}`;

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (s: ISO): number => fromISO(s).getDay();

/** Column in a week that starts on Saturday, as the Libyan week does. */
export const weekColumn = (s: ISO): number => (weekday(s) + 1) % 7;

/**
 * Thursday and Friday, the busiest wedding nights. Only used to offer quick
 * dates on the home screen; what a day costs is each hall's own setting.
 */
const isPeakDay = (s: ISO): boolean => {
  const w = weekday(s);
  return w === 4 || w === 5;
};

export const daysBetween = (a: ISO, b: ISO): number =>
  Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / 86_400_000);

export const eachDay = (from: ISO, to: ISO): ISO[] => {
  const out: ISO[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

/** The next `count` Thursdays and Fridays starting from today. */
export const upcomingPeakDays = (count: number, from: ISO = todayISO()): ISO[] => {
  const out: ISO[] = [];
  for (let d = from; out.length < count; d = addDays(d, 1)) if (isPeakDay(d)) out.push(d);
  return out;
};

/**
 * Month a booking calendar should open on: the current one, unless it is
 * nearly over, in which case there is nothing left to pick and next month is
 * what the user came for.
 */
export const openingMonth = (today: ISO = todayISO()): ISO =>
  daysInMonth(today) - fromISO(today).getDate() < 5 ? addMonths(today, 1) : monthStart(today);
