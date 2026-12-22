/**
 * Offers and occasion prices in words, for the hall's page, the booking form
 * and the hall's own settings.
 */
import { fmtDate, money, weekdaysText } from './format';
import type { Hall, ISO, Offer } from './model';

/** "خصم 25٪"، "خصم 1,000 د.ل"، "بسعر 3,000 د.ل". */
export function offerValue(o: Pick<Offer, 'kind' | 'value'>, hourly = false): string {
  if (o.kind === 'percent') return `خصم ${o.value}٪`;
  if (o.kind === 'amount') return `خصم ${money(o.value)}`;
  return hourly ? `${money(o.value)} للساعة` : `بسعر ${money(o.value)}`;
}

/** When and on what an offer applies: "من الأحد 5 يناير إلى السبت 11 يناير · الفترة المسائية · للعرس". */
export function offerScope(o: Offer, hall: Pick<Hall, 'periods' | 'eventTypes'>): string {
  const when = o.from === o.to ? `يوم ${fmtDate(o.from)}` : `من ${fmtDate(o.from)} إلى ${fmtDate(o.to)}`;
  const parts = [when];
  if (o.weekdays && o.weekdays.length) parts.push(`أيام ${weekdaysText(o.weekdays)} فقط`);
  const period = o.periodId ? hall.periods.find((p) => p.id === o.periodId)?.name : null;
  if (period) parts.push(`فترة ${period}`);
  const event = o.eventTypeId ? hall.eventTypes?.find((t) => t.id === o.eventTypeId)?.name : null;
  if (event) parts.push(`لمناسبات ${event}`);
  return parts.join(' · ');
}

/** The hall's offers customers can still use, soonest first. */
export const runningOffers = (hall: Hall, today: ISO): Offer[] =>
  hall.features?.offers ? (hall.offers ?? []).filter((o) => o.to >= today).sort((a, b) => (a.from < b.from ? -1 : 1)) : [];

/** The occasion with no price of its own: its price is asked for (see PriceRequest). */
export const OTHER_EVENT = 'مناسبة أخرى';

/** The hall's occasions a customer can book at a price already set: without "other", where its price is asked for. */
export const listedEvents = (hall: Hall) => (hall.eventTypes ?? []).filter((t) => !(hall.askPrice && t.name === OTHER_EVENT));

/** Does the hall price its occasions separately (and say which)? */
export const pricesByEvent = (hall: Hall): boolean => !!hall.features?.eventPricing && listedEvents(hall).length > 0;

/** An occasion's own price in a period (or per hour), if the hall set one. */
export function eventPrice(hall: Hall, eventTypeId: string, periodId: string | null) {
  return hall.eventPrices?.find((e) => e.eventTypeId === eventTypeId && e.periodId === periodId) ?? null;
}
