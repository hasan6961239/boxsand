/**
 * The few sentences the hall's page builds from a hall's own settings.
 */
import { DAYS, fmtClock, hoursText, minutesText } from '@/data/format';
import type { Hall } from '@/data/model';

/** A number of hours as it reads after «لمدة» or «خلال»: "ساعة"، "ساعتين"، "48 ساعة". */
export const hoursSpan = (hours: number): string => (hours === 2 ? 'ساعتين' : hoursText(hours));

/** The hall's time to answer as it reads after «خلال»: "ساعة"، "ساعتين"، "45 دقيقة". */
export function answerSpan(minutes: number): string {
  if (minutes > 0 && minutes % 60 === 0) return hoursSpan(minutes / 60);
  return minutes === 2 ? 'دقيقتين' : minutesText(minutes);
}

/** A hall whose working hours start and end at the same time works around the clock. */
export const worksAllDay = (hall: Pick<Hall, 'workFrom' | 'workTo'>): boolean => hall.workFrom === hall.workTo;

/** A clock reading that stays in one piece when its sentence wraps: "9 ص". */
const clock = (minutes: number) => fmtClock(minutes).replace(/ /g, '\u00A0');

/** When the hall answers a receipt, in one sentence. */
export function answerText(hall: Pick<Hall, 'respondMinutes' | 'workFrom' | 'workTo'>): string {
  const span = answerSpan(hall.respondMinutes);
  return worksAllDay(hall)
    ? `بعد إرسال الإيصال تردّ الصالة خلال ${span}.`
    : `بعد إرسال الإيصال تردّ الصالة خلال ${span}، ضمن ساعات عملها من ${clock(hall.workFrom)} إلى ${clock(hall.workTo)}.`;
}

/** Does any of what the hall sells cost something else on its special days? */
export function hasSpecialPrice(hall: Pick<Hall, 'bookingMode' | 'periods' | 'hourly' | 'specialDays'>): boolean {
  if (hall.specialDays.length === 0) return false;
  return hall.bookingMode === 'hourly'
    ? hall.hourly.specialPrice !== hall.hourly.price
    : hall.periods.some((p) => p.specialPrice !== p.price);
}

/**
 * The hall's special days as people say them: "الخميس والجمعة والسبت". A run of
 * days that crosses the start of the week (Saturday) is kept in one piece, so
 * the list begins after its widest gap rather than always at Saturday.
 */
export function specialDaysText(days: number[]): string {
  // Position in a week that starts on Saturday, as the Libyan week does.
  const at = (d: number) => (d + 1) % 7;
  const sorted = [...new Set(days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => at(a) - at(b));
  if (sorted.length < 2) return sorted.map((d) => DAYS[d]).join('');
  let first = 0;
  let widest = -1;
  sorted.forEach((d, i) => {
    const before = sorted[(i + sorted.length - 1) % sorted.length];
    const gap = (at(d) - at(before) + 7) % 7;
    if (gap > widest) {
      widest = gap;
      first = i;
    }
  });
  return [...sorted.slice(first), ...sorted.slice(0, first)].map((d) => DAYS[d]).join(' و');
}
