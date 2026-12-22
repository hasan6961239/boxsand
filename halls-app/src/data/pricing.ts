/**
 * What a booking costs. Shared by the app and the server, so the price a
 * customer sees is the price the booking records. Pure: no app or server code.
 *
 * The order: the occasion's price when the hall prices occasions separately
 * (otherwise the period's or the hour's price), the special-day price on the
 * hall's special days, then the best offer that applies, never below zero.
 */

export type ISODate = string;

export type PricingPeriod = { id: string; price: number; specialPrice: number };

export type EventPrice = {
  eventTypeId: string;
  /** Null for a hall sold by the hour: then the prices are per hour. */
  periodId: string | null;
  price: number;
  specialPrice: number;
};

export type Offer = {
  id: string;
  title: string;
  /** price: a set price (per hour by the hour); percent: % off; amount: so much off the booking. */
  kind: 'price' | 'percent' | 'amount';
  value: number;
  from: ISODate;
  to: ISODate;
  /** Only these weekdays (0 = Sunday), or every day. */
  weekdays: number[] | null;
  periodId: string | null;
  eventTypeId: string | null;
};

export type PricingHall = {
  bookingMode: 'periods' | 'hourly';
  periods: PricingPeriod[];
  hourly: { price: number; specialPrice: number };
  specialDays: number[];
  eventPrices?: EventPrice[];
  offers?: Offer[];
  features?: { eventPricing?: boolean; offers?: boolean };
};

export type Choice = { periodId: string } | { from: number; to: number };

export type Quote = {
  /** The price before any offer. */
  list: number;
  /** What the booking costs. */
  price: number;
  offer: Offer | null;
  special: boolean;
};

export const weekdayOf = (date: ISODate): number => new Date(`${date}T00:00:00Z`).getUTCDay();

const isPeriod = (c: Choice): c is { periodId: string } => 'periodId' in c;

/** Whether an offer covers this date, period and occasion. */
export function offerApplies(o: Offer, date: ISODate, periodId: string | null, eventTypeId: string | null): boolean {
  if (date < o.from || date > o.to) return false;
  if (o.weekdays && o.weekdays.length && !o.weekdays.includes(weekdayOf(date))) return false;
  if (o.periodId && o.periodId !== periodId) return false;
  if (o.eventTypeId && o.eventTypeId !== eventTypeId) return false;
  return true;
}

export function quote(hall: PricingHall, date: ISODate, choice: Choice, eventTypeId: string | null = null): Quote {
  const special = hall.specialDays.includes(weekdayOf(date));
  const periodId = isPeriod(choice) ? choice.periodId : null;
  const hours = isPeriod(choice) ? 0 : (choice.to - choice.from) / 60;
  const byEvent = hall.features?.eventPricing && eventTypeId ? hall.eventPrices?.find((e) => e.eventTypeId === eventTypeId && e.periodId === periodId) : undefined;

  let list: number;
  if (isPeriod(choice)) {
    const p = hall.periods.find((x) => x.id === choice.periodId);
    const base = byEvent ?? p;
    list = base ? (special ? base.specialPrice : base.price) : 0;
  } else {
    const rate = byEvent ? (special ? byEvent.specialPrice : byEvent.price) : special ? hall.hourly.specialPrice : hall.hourly.price;
    list = rate * hours;
  }

  let price = list;
  let offer: Offer | null = null;
  if (hall.features?.offers) {
    for (const o of hall.offers ?? []) {
      if (!offerApplies(o, date, periodId, eventTypeId)) continue;
      const candidate =
        o.kind === 'price' ? (isPeriod(choice) ? o.value : o.value * hours) : o.kind === 'percent' ? Math.round((list * (100 - o.value)) / 100) : list - o.value;
      const value = Math.max(0, Math.round(candidate));
      // Only an offer that lowers the price counts, and the lowest wins.
      if (value < price) {
        price = value;
        offer = o;
      }
    }
  }
  return { list, price, offer, special };
}
