/**
 * The few sentences the hall's page builds from a hall's own settings.
 */
import { fmtClock, hoursText, minutesText, weekdaysText } from '@/data/format';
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

/** The hall's special days as people say them (the shared helper keeps a run across Saturday whole). */
export const specialDaysText = weekdaysText;
