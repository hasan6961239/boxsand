/**
 * The sentences and small sums the hall's settings screens share: lengths of
 * time as the hall's staff would say them, and each area of the settings in
 * one line for the hub.
 */
import { todayISO } from '@/data/dates';
import { fmtClock, fmtDateLong, fmtPhone, fmtRange, hoursText, money, num } from '@/data/format';
import type { OwnedHall } from '@/data/model';

/** What somebody typed into a number box, as Western digits only (Arabic-Indic digits are read too). */
export const digits = (v: string): string => v.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/\D/g, '');

/** A number box's text as a whole number; an empty box is 0. */
export const toInt = (v: string): number => (v ? Number(v) : 0);

/**
 * Minutes from `from` to `to` on a clock. An end that is not after its start
 * is on the next day, so equal times make a whole day.
 */
export const spanMinutes = (from: number, to: number): number => {
  const a = ((from % 1440) + 1440) % 1440;
  const b = ((to % 1440) + 1440) % 1440;
  return b > a ? b - a : b + 1440 - a;
};

/** Does a stretch that starts at `from` run into the next day? Ending exactly at midnight does not count. */
export const pastMidnight = (from: number, to: number): boolean => {
  const b = ((to % 1440) + 1440) % 1440;
  return b !== 0 && b <= ((from % 1440) + 1440) % 1440;
};

/** A length of time in whole and half hours: "7 ساعات"، "ساعة ونصف"، "نصف ساعة". */
export function spanText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const half = minutes % 60 >= 30;
  if (hours === 0) return half ? 'نصف ساعة' : 'أقل من نصف ساعة';
  return half ? `${hoursText(hours)} ونصف` : hoursText(hours);
}

/** A clock reading that stays in one piece when its sentence wraps. */
export const clock = (minutes: number): string => fmtClock(minutes).replace(/ /g, ' ');

function plural(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

export const periodsText = (n: number) => plural(n, 'فترة واحدة', 'فترتان', 'فترات', 'فترة');
export const photosText = (n: number) => plural(n, 'صورة واحدة', 'صورتان', 'صور', 'صورة');
export const methodsText = (n: number) => plural(n, 'طريقة دفع واحدة', 'طريقتا دفع', 'طرق دفع', 'طريقة دفع');
export const amenitiesText = (n: number) => plural(n, 'مرفق واحد', 'مرفقان', 'مرافق', 'مرفقاً');
export const asksText = (n: number) => plural(n, 'طلب واحد', 'طلبان', 'طلبات', 'طلباً');

export const PLAN_LABEL: Record<OwnedHall['plan'], string> = {
  trial: 'فترة تجريبية',
  monthly: 'اشتراك شهري',
  yearly: 'اشتراك سنوي',
  commission: 'عمولة على الحجوزات',
  suspended: 'موقوف',
};

/** The subscription's last day has passed: the hall is hidden from customers until it is renewed. */
export const planEnded = (hall: Pick<OwnedHall, 'plan' | 'planUntil'>): boolean => hall.plan !== 'suspended' && !!hall.planUntil && hall.planUntil < todayISO();

/** "اشتراك شهري (150 د.ل) · حتى الجمعة 15 يناير 2027" */
export function planText(hall: Pick<OwnedHall, 'plan' | 'planUntil' | 'planPrice'>): string {
  const priced = (hall.plan === 'monthly' || hall.plan === 'yearly') && hall.planPrice > 0 ? `${PLAN_LABEL[hall.plan]} (${money(hall.planPrice)})` : PLAN_LABEL[hall.plan];
  if (!hall.planUntil || hall.plan === 'suspended') return priced;
  return planEnded(hall) ? `${priced} · انتهى في ${fmtDateLong(hall.planUntil)}` : `${priced} · حتى ${fmtDateLong(hall.planUntil)}`;
}

/** What a hall still lacks before customers can book it and pay it. Mirrors what the server asks for when publishing. */
export function missingToPublish(hall: OwnedHall): { prices: boolean; payment: boolean; deposit: boolean } {
  return {
    prices: hall.bookingMode === 'hourly' ? hall.hourly.price <= 0 : hall.periods.length === 0,
    payment: hall.payments.length === 0,
    deposit: hall.deposit <= 0,
  };
}

/** One line per area for the hub. `warn` marks an area customers cannot do without. */
export type AreaStatus = { text: string; warn?: boolean };

export function bookingStatus(hall: OwnedHall): AreaStatus {
  if (hall.bookingMode === 'hourly') {
    if (hall.hourly.price <= 0) return { text: 'بالساعة · لم يُحدَّد سعر الساعة بعد', warn: true };
    return { text: `بالساعة · ${money(hall.hourly.price)} للساعة · ${fmtRange(hall.hourly.openFrom, hall.hourly.openTo)}` };
  }
  if (hall.periods.length === 0) return { text: 'بالفترات · لم تُضف أي فترة بعد', warn: true };
  const from = Math.min(...hall.periods.map((p) => p.price));
  return { text: `بالفترات · ${periodsText(hall.periods.length)} · من ${money(from)}` };
}

export function photosStatus(hall: OwnedHall): AreaStatus {
  return hall.photos.length === 0 ? { text: 'لا صور بعد. الصالة بلا صور لا تجذب أحداً', warn: true } : { text: photosText(hall.photos.length) };
}

export function pageStatus(hall: OwnedHall): AreaStatus {
  const parts = [hall.about.trim() ? 'الوصف مكتوب' : 'لا وصف بعد', amenitiesText(hall.amenities.length), `حتى ${num(hall.capacity)} ضيف`];
  if (hall.amenities.length === 0) parts.splice(1, 1, 'لا مرافق محدّدة');
  return { text: parts.join(' · ') };
}

export function moneyStatus(hall: OwnedHall): AreaStatus {
  if (hall.deposit <= 0) return { text: 'لم يُحدَّد العربون بعد', warn: true };
  if (hall.payments.length === 0) return { text: `عربون ${money(hall.deposit)} · لا طريقة دفع بعد`, warn: true };
  return { text: `عربون ${money(hall.deposit)} · ${methodsText(hall.payments.length)}` };
}

export function contactStatus(hall: OwnedHall): AreaStatus {
  const hours = hall.workFrom === hall.workTo % 1440 ? 'تردّ على مدار الساعة' : `تردّ من ${clock(hall.workFrom)} إلى ${clock(hall.workTo)}`;
  return { text: `${fmtPhone(hall.phone)} · ${hours}` };
}
