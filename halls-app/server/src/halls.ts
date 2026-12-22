import type { PricingHall } from '../../src/data/pricing';
import { addDays, dayNumber, fail, jsonArray, weekday, type Env, type ISO } from './util';

export type HallRow = {
  id: string;
  city_id: string;
  name: string;
  area: string;
  address: string;
  audience: 'women' | 'men' | 'both';
  capacity: number;
  about: string;
  notes: string;
  accent: string;
  amenities: string;
  booking_mode: 'periods' | 'hourly';
  open_from: number;
  open_to: number;
  hour_price: number;
  special_hour_price: number;
  min_hours: number;
  special_days: string;
  deposit: number;
  hold_hours: number;
  remind_days: number;
  respond_minutes: number;
  work_from: number;
  work_to: number;
  cancellation: string;
  phone: string;
  whatsapp: string | null;
  published: number;
  featured: number;
  plan: string;
  plan_until: string | null;
  commission_pct: number;
  rating_sum: number;
  rating_count: number;
  created_at: number;
  photo_uploads: number;
  photo_uploads_day: string;
  logo_key: string | null;
  plan_price: number;
  extra_amenities: string;
  /** What the developers allow this hall (JSON); a feature is allowed unless set to false. */
  features: string;
  /** What the owner has turned on (JSON). */
  options: string;
  /** Printed under a booking's invoice, as its contract (migration 0011). */
  contract_terms?: string;
  cash_opening?: number;
  cash_opening_date?: string | null;
};

export type PeriodRow = {
  id: string;
  hall_id: string;
  name: string;
  start_min: number;
  end_min: number;
  price: number;
  special_price: number;
  position: number;
  active: number;
  /** 0: kept, but not offered to customers (switched off by the owner). */
  enabled: number;
};

/** `deposit`: the least deposit for this occasion; null for the hall's own. */
export type EventTypeRow = { id: string; hall_id: string; name: string; position: number; active: number; deposit: number | null };
export type EventPriceRow = { hall_id: string; event_type_id: string; period_id: string; price: number; special_price: number };
export type OfferRow = {
  id: string;
  hall_id: string;
  title: string;
  kind: 'price' | 'percent' | 'amount';
  value: number;
  date_from: string;
  date_to: string;
  weekdays: string | null;
  period_id: string | null;
  event_type_id: string | null;
  active: number;
  created_at: number;
};

/** The features a hall can use; see migration 0008. */
export const FEATURES = [
  'eventPricing', 'offers', 'multiDay', 'erp', 'contacts', 'transfers', 'requirements', 'goods', 'workOrder', 'schedule', 'themes',
  'ledger', 'dayClose', 'withdrawals', 'expenseTypes', 'payroll', 'staffEntries',
  'depositPercent', 'hallLogo', 'bookingPaper', 'customerFood', 'multiStore',
  'suppliers', 'damages', 'openDeposit', 'askPrice', 'restReminder', 'eventDeposit', 'hideDays',
] as const;
/** Parts that work as soon as the developers allow them: the hall has no switch of its own for these. */
export const SYSTEM_FEATURES: readonly Feature[] = [
  'erp', 'contacts', 'transfers', 'requirements', 'goods', 'workOrder', 'schedule', 'themes',
  'ledger', 'dayClose', 'withdrawals', 'expenseTypes', 'payroll', 'staffEntries',
  'depositPercent', 'hallLogo', 'bookingPaper', 'customerFood', 'multiStore',
  'suppliers', 'damages', 'openDeposit', 'askPrice', 'restReminder', 'eventDeposit',
];
export type Feature = (typeof FEATURES)[number];

const jsonObject = (s: string | null | undefined): Record<string, unknown> => {
  try {
    const v = JSON.parse(s || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

/** What the developers allow this hall: everything, unless switched off. */
export const allowedFeatures = (h: Pick<HallRow, 'features'>): Record<Feature, boolean> =>
  Object.fromEntries(FEATURES.map((f) => [f, jsonObject(h.features)[f] !== false])) as Record<Feature, boolean>;

/** What works for this hall now: allowed by the developers and turned on by its owner (the system itself needs no turning on). */
export function hallFeatures(h: Pick<HallRow, 'features' | 'options'>): Record<Feature, boolean> {
  const allowed = allowedFeatures(h);
  const on = jsonObject(h.options);
  return {
    eventPricing: allowed.eventPricing && on.eventPricing === true,
    offers: allowed.offers && on.offers === true,
    multiDay: allowed.multiDay && on.multiDay === true,
    erp: allowed.erp,
    contacts: allowed.contacts,
    transfers: allowed.transfers,
    requirements: allowed.requirements,
    goods: allowed.goods,
    workOrder: allowed.workOrder,
    schedule: allowed.schedule,
    themes: allowed.themes,
    ledger: allowed.ledger,
    dayClose: allowed.dayClose,
    withdrawals: allowed.withdrawals,
    expenseTypes: allowed.expenseTypes,
    payroll: allowed.payroll,
    staffEntries: allowed.staffEntries,
    depositPercent: allowed.depositPercent,
    hallLogo: allowed.hallLogo,
    bookingPaper: allowed.bookingPaper,
    customerFood: allowed.customerFood,
    multiStore: allowed.multiStore,
    suppliers: allowed.suppliers,
    damages: allowed.damages,
    openDeposit: allowed.openDeposit,
    askPrice: allowed.askPrice,
    restReminder: allowed.restReminder,
    eventDeposit: allowed.eventDeposit,
    hideDays: allowed.hideDays && on.hideDays === true,
  };
}

/** The owner's own switches, as stored. */
export const ownerOptions = (h: Pick<HallRow, 'options'>): Record<string, boolean> =>
  Object.fromEntries(FEATURES.filter((f) => !SYSTEM_FEATURES.includes(f)).map((f) => [f, jsonObject(h.options)[f] === true]));

type PhotoRow = { id: string; hall_id: string; file_key: string; position: number };
type PaymentRow = { id: string; hall_id: string; kind: 'bank' | 'wallet'; provider: string; holder: string; number: string; position: number };

export type LiveBooking = { hall_id: string; period_id: string | null; start_abs: number; end_abs: number; status: string };
export type BlockRow = { id: string; hall_id: string; date: ISO; period_id: string | null; reason: string | null };

export type SlotState = 'free' | 'tentative' | 'booked' | 'blocked';
export type DayState = 'free' | 'partial' | 'tentative' | 'booked' | 'blocked' | 'past';

/** A period's length; one that ends at or before its start runs past midnight. */
export const periodSpan = (p: { start_min: number; end_min: number }) =>
  p.end_min > p.start_min ? p.end_min - p.start_min : p.end_min + 1440 - p.start_min;

/** The hourly opening window as [from, to) minutes from the day's midnight. */
export const openWindow = (h: HallRow): [number, number] => [h.open_from, h.open_to > h.open_from ? h.open_to : h.open_to + 1440];

export const isSpecialDay = (h: HallRow, date: ISO) => jsonArray<number>(h.special_days, [4, 5]).includes(weekday(date));

/** The hall's subscription ran out: its "valid until" date is before today. A plan with no date does not run out. */
export const planEnded = (h: Pick<HallRow, 'plan_until'>, today: ISO): boolean => !!h.plan_until && h.plan_until < today;

/**
 * The one rule for "customers may see this hall, book it and call it": its
 * owner shows it, the app's team has not switched it off, and its
 * subscription has not run out. Its own staff and admins reach it either way.
 */
export const openToCustomers = (h: Pick<HallRow, 'published' | 'plan' | 'plan_until'>, today: ISO): boolean => !!h.published && h.plan !== 'suspended' && !planEnded(h, today);
/** The same rule for queries that list halls. Binds one value: today. */
export const OPEN_TO_CUSTOMERS = "published = 1 AND plan != 'suspended' AND (plan_until IS NULL OR plan_until = '' OR plan_until >= ?)";

/** SQL condition for "this booking still occupies its time". Binds one value: now. */
export const LIVE = "(b.status IN ('review', 'confirmed') OR (b.status = 'tentative' AND b.expires_at > ?))";

export type HallBundle = {
  hall: HallRow;
  periods: PeriodRow[];
  photos: PhotoRow[];
  payments: PaymentRow[];
  eventTypes: EventTypeRow[];
  eventPrices: EventPriceRow[];
  offers: OfferRow[];
};

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** Loads halls with everything that hangs off them, in a fixed number of queries. */
export async function loadHalls(env: Env, where: string, binds: unknown[], withPayments = false): Promise<HallBundle[]> {
  const halls = (await env.DB.prepare(`SELECT * FROM halls WHERE ${where} ORDER BY featured DESC, created_at`).bind(...binds).all<HallRow>()).results;
  if (halls.length === 0) return [];
  const ids = halls.map((h) => h.id);
  const ph = placeholders(ids.length);
  const [periods, photos, payments, eventTypes, eventPrices, offers] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM hall_periods WHERE hall_id IN (${ph}) ORDER BY position, start_min`).bind(...ids),
    env.DB.prepare(`SELECT * FROM hall_photos WHERE hall_id IN (${ph}) ORDER BY position`).bind(...ids),
    withPayments
      ? env.DB.prepare(`SELECT * FROM hall_payment_methods WHERE hall_id IN (${ph}) ORDER BY position`).bind(...ids)
      : env.DB.prepare('SELECT 1 WHERE 0'),
    env.DB.prepare(`SELECT * FROM hall_event_types WHERE hall_id IN (${ph}) AND active = 1 ORDER BY position`).bind(...ids),
    env.DB.prepare(`SELECT * FROM hall_event_prices WHERE hall_id IN (${ph})`).bind(...ids),
    env.DB.prepare(`SELECT * FROM hall_offers WHERE hall_id IN (${ph}) ORDER BY date_from, created_at`).bind(...ids),
  ]);
  const of = <T extends { hall_id: string }>(r: D1Result, id: string) => (r.results as T[]).filter((x) => x.hall_id === id);
  return halls.map((hall) => ({
    hall,
    periods: of<PeriodRow>(periods, hall.id),
    photos: of<PhotoRow>(photos, hall.id),
    payments: of<PaymentRow>(payments, hall.id),
    eventTypes: of<EventTypeRow>(eventTypes, hall.id),
    eventPrices: of<EventPriceRow>(eventPrices, hall.id),
    offers: of<OfferRow>(offers, hall.id),
  }));
}

export async function loadHall(env: Env, id: string, withPayments = false): Promise<HallBundle> {
  const [b] = await loadHalls(env, 'id = ?', [id], withPayments);
  return b ?? fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة.');
}

export const photoUrl = (key: string) => `/files/${key}`;

/** Periods customers can book: not deleted, and not switched off by the owner. */
export const sellable = (b: HallBundle) => b.periods.filter((p) => p.active && p.enabled !== 0);

/** The occasion that has no price of its own: customers ask the hall for one (see price_requests). */
export const OTHER_EVENT = 'مناسبة أخرى';

/** What an occasion asks for as its least deposit, where the developers allow a hall one per occasion. */
const ownDeposit = (h: Pick<HallRow, 'features'>, t: EventTypeRow | undefined): number | null => (allowedFeatures(h).eventDeposit && t?.deposit ? t.deposit : null);

/** The least deposit for a day's booking: its occasion's or the hall's, and never more than the rent itself. */
export const leastDeposit = (b: HallBundle, eventTypeId: string | null, price: number): number =>
  Math.min(ownDeposit(b.hall, b.eventTypes.find((t) => t.id === eventTypeId)) ?? b.hall.deposit, price);

/** The occasions a customer can book at a price already set. */
const pricedTypes = (b: HallBundle) => {
  if (!hallFeatures(b.hall).eventPricing) return [];
  return allowedFeatures(b.hall).askPrice ? b.eventTypes.filter((t) => t.name !== OTHER_EVENT) : b.eventTypes;
};

/**
 * The least and the most a booking can cost, over the hall's periods, its
 * occasions and its special days, before any offer. 0 while nothing is priced.
 */
export function priceRange(b: HallBundle): { from: number; to: number } {
  const h = b.hall;
  const hourly = h.booking_mode === 'hourly';
  const slots = hourly ? [{ id: '', price: h.hour_price, special_price: h.special_hour_price }] : sellable(b);
  const types = pricedTypes(b);
  const special = jsonArray<number>(h.special_days, [4, 5]).length > 0;
  const prices: number[] = [];
  for (const s of slots) {
    for (const t of types.length ? types : [null]) {
      const own = t ? b.eventPrices.find((e) => e.event_type_id === t.id && e.period_id === s.id) : undefined;
      const p = own ?? s;
      prices.push(p.price, ...(special ? [p.special_price] : []));
    }
  }
  const set = prices.filter((x) => x > 0).map((x) => x * (hourly ? h.min_hours : 1));
  return set.length ? { from: Math.min(...set), to: Math.max(...set) } : { from: 0, to: 0 };
}

export const offerOut = (o: OfferRow) => ({
  id: o.id,
  title: o.title,
  kind: o.kind,
  value: o.value,
  from: o.date_from,
  to: o.date_to,
  weekdays: o.weekdays ? jsonArray<number>(o.weekdays, []) : null,
  periodId: o.period_id,
  eventTypeId: o.event_type_id,
  active: !!o.active,
});

/** The prices and offers that apply to customers now, in the shape the shared price calculator reads. */
export function pricingOf(b: HallBundle, today: ISO) {
  const f = hallFeatures(b.hall);
  const types = new Set(b.eventTypes.map((t) => t.id));
  return {
    features: { eventPricing: f.eventPricing, offers: f.offers, multiDay: f.multiDay, hideDays: f.hideDays },
    eventTypes: f.eventPricing ? b.eventTypes.map((t) => ({ id: t.id, name: t.name, deposit: ownDeposit(b.hall, t) })) : [],
    eventPrices: f.eventPricing
      ? b.eventPrices
          .filter((e) => types.has(e.event_type_id))
          .map((e) => ({ eventTypeId: e.event_type_id, periodId: e.period_id || null, price: e.price, specialPrice: e.special_price }))
      : [],
    offers: f.offers ? b.offers.filter((o) => o.active && o.date_to >= today).map(offerOut) : [],
  };
}

/** What any visitor may see. The phone number is not part of it. */
export function publicHall(b: HallBundle) {
  const h = b.hall;
  return {
    id: h.id,
    cityId: h.city_id,
    name: h.name,
    area: h.area,
    address: h.address,
    audience: h.audience,
    capacity: h.capacity,
    about: h.about,
    notes: h.notes,
    accent: h.accent,
    amenities: jsonArray<string>(h.amenities, []),
    extraAmenities: jsonArray<string>(h.extra_amenities, []).filter((a) => typeof a === 'string'),
    photos: b.photos.map((p) => ({ id: p.id, url: photoUrl(p.file_key) })),
    logo: h.logo_key && allowedFeatures(h).hallLogo ? photoUrl(h.logo_key) : null,
    bookingMode: h.booking_mode,
    periods: sellable(b).map((p) => ({ id: p.id, name: p.name, from: p.start_min, to: p.end_min, price: p.price, specialPrice: p.special_price })),
    hourly: { openFrom: h.open_from, openTo: h.open_to, price: h.hour_price, specialPrice: h.special_hour_price, minHours: h.min_hours },
    specialDays: jsonArray<number>(h.special_days, [4, 5]),
    deposit: h.deposit,
    holdHours: h.hold_hours,
    respondMinutes: h.respond_minutes,
    workFrom: h.work_from,
    // One spelling of midnight, so "from equals to" always reads as around the clock.
    workTo: h.work_to % 1440,
    cancellation: h.cancellation,
    hasWhatsapp: !!h.whatsapp,
    rating: h.rating_count ? Math.round((h.rating_sum / h.rating_count) * 10) / 10 : 0,
    ratingCount: h.rating_count,
    published: !!h.published,
    featured: !!h.featured,
    fromPrice: priceRange(b).from,
    toPrice: priceRange(b).to,
    /** The customer writes the deposit, `deposit` being the least; and asks for the price of an occasion not listed. */
    openDeposit: allowedFeatures(h).openDeposit,
    askPrice: allowedFeatures(h).askPrice,
    ...pricingOf(b, todayIn(Date.now())),
  };
}

/** What the shared price calculator needs, as customers see it today. */
export const pricingHall = (b: HallBundle, now = Date.now()): PricingHall => ({
  bookingMode: b.hall.booking_mode,
  // Switched-off periods too: the hall's own bookings may still use them.
  periods: b.periods.filter((p) => p.active).map((p) => ({ id: p.id, price: p.price, specialPrice: p.special_price })),
  hourly: { price: b.hall.hour_price, specialPrice: b.hall.special_hour_price },
  specialDays: jsonArray<number>(b.hall.special_days, [4, 5]),
  ...pricingOf(b, todayIn(now)),
});

/** Today in Libya, for which offers are still running. */
const todayIn = (now: number): ISO => new Date(now + 2 * 3_600_000).toISOString().slice(0, 10) as ISO;

/** What the hall's own staff see: contact details and where deposits go. */
export function ownerHall(b: HallBundle) {
  return {
    ...publicHall(b),
    phone: b.hall.phone,
    whatsapp: b.hall.whatsapp,
    /** Days before the event at which its customer is reminded of what is left to pay; 0 for never. */
    remindDays: b.hall.remind_days,
    payments: b.payments.map(paymentOut),
    plan: b.hall.plan,
    planUntil: b.hall.plan_until || null,
    planPrice: b.hall.plan_price,
    // Every period, switched off ones too, so editing them never loses one.
    periods: b.periods
      .filter((p) => p.active)
      .map((p) => ({ id: p.id, name: p.name, from: p.start_min, to: p.end_min, price: p.price, specialPrice: p.special_price, enabled: p.enabled !== 0 })),
    allowed: allowedFeatures(b.hall),
    options: ownerOptions(b.hall),
    erp: hallFeatures(b.hall).erp,
    // For managing them: every occasion with its prices, every offer, past ones too.
    eventTypesAll: b.eventTypes.map((t) => ({
      id: t.id,
      name: t.name,
      deposit: ownDeposit(b.hall, t),
      prices: b.eventPrices.filter((e) => e.event_type_id === t.id).map((e) => ({ periodId: e.period_id || null, price: e.price, specialPrice: e.special_price })),
    })),
    offersAll: b.offers.map(offerOut),
  };
}

export const paymentOut = (p: PaymentRow) => ({ id: p.id, kind: p.kind, provider: p.provider, holder: p.holder, number: p.number });

/* ───────────── availability ───────────── */

export type DayAvailability = {
  date: ISO;
  state: DayState;
  /** Periods mode: state of each period. */
  periods: Record<string, SlotState>;
  /** Hourly mode: taken stretches, as minutes from this day's midnight. */
  busy: { from: number; to: number; state: 'tentative' | 'booked' }[];
};

export async function liveBookings(env: Env, hallIds: string[], from: ISO, to: ISO, now: number): Promise<LiveBooking[]> {
  if (hallIds.length === 0) return [];
  // One day of margin on each side catches events that run past midnight.
  const lo = (dayNumber(from) - 1) * 1440;
  const hi = (dayNumber(to) + 2) * 1440;
  const rows = await env.DB
    .prepare(
      `SELECT b.hall_id, b.period_id, b.start_abs, b.end_abs, b.status FROM bookings b
       WHERE b.hall_id IN (${placeholders(hallIds.length)}) AND b.start_abs < ? AND b.end_abs > ? AND ${LIVE}`,
    )
    .bind(...hallIds, hi, lo, now)
    .all<LiveBooking>();
  return rows.results;
}

export async function blocksFor(env: Env, hallIds: string[], from: ISO, to: ISO): Promise<BlockRow[]> {
  if (hallIds.length === 0) return [];
  const rows = await env.DB
    .prepare(`SELECT * FROM blocks WHERE hall_id IN (${placeholders(hallIds.length)}) AND date >= ? AND date <= ?`)
    .bind(...hallIds, from, to)
    .all<BlockRow>();
  return rows.results;
}

/** The first date customers may book: tomorrow. The day itself is the hall's own to fill, by phone or at the door. */
export const firstForCustomers = (today: ISO): ISO => addDays(today, 1);

/**
 * One day of one hall, worked out in memory from rows already fetched.
 * `first`: the first date that can still be booked, by whoever asks.
 */
export function dayOf(b: HallBundle, date: ISO, first: ISO, bookings: LiveBooking[], blocks: BlockRow[]): DayAvailability {
  const h = b.hall;
  const base = dayNumber(date) * 1440;
  const mine = bookings.filter((x) => x.hall_id === h.id);
  const dayBlocks = blocks.filter((x) => x.hall_id === h.id && x.date === date);
  const wholeDayBlocked = dayBlocks.some((x) => x.period_id === null);
  const out: DayAvailability = { date, state: 'free', periods: {}, busy: [] };

  if (h.booking_mode === 'hourly') {
    const [from, to] = openWindow(h);
    const taken = mine
      .filter((x) => x.start_abs < base + to && x.end_abs > base + from)
      .map((x) => ({
        from: Math.max(x.start_abs - base, from),
        to: Math.min(x.end_abs - base, to),
        state: x.status === 'confirmed' ? ('booked' as const) : ('tentative' as const),
      }))
      .sort((a, c) => a.from - c.from);
    out.busy = taken;
    if (date < first) out.state = 'past';
    else if (wholeDayBlocked) out.state = 'blocked';
    else if (taken.length === 0) out.state = 'free';
    else {
      // Is there still a gap long enough to book?
      let cursor = from;
      let longest = 0;
      for (const t of taken) {
        longest = Math.max(longest, t.from - cursor);
        cursor = Math.max(cursor, t.to);
      }
      longest = Math.max(longest, to - cursor);
      if (longest >= h.min_hours * 60) out.state = 'partial';
      else out.state = taken.some((t) => t.state === 'tentative') ? 'tentative' : 'booked';
    }
    return out;
  }

  const active = sellable(b);
  for (const p of active) {
    const start = base + p.start_min;
    const end = start + periodSpan(p);
    let state: SlotState = 'free';
    if (wholeDayBlocked || dayBlocks.some((x) => x.period_id === p.id)) state = 'blocked';
    else {
      // Overlap, not id equality: a booking made under an older set of periods still holds its hours.
      const hits = mine.filter((x) => x.start_abs < end && x.end_abs > start);
      if (hits.some((x) => x.status === 'confirmed')) state = 'booked';
      else if (hits.length) state = 'tentative';
    }
    out.periods[p.id] = state;
  }
  const states = Object.values(out.periods);
  if (date < first) out.state = 'past';
  else if (states.length === 0) out.state = 'blocked';
  else if (states.every((s) => s === 'free')) out.state = 'free';
  else if (states.some((s) => s === 'free')) out.state = 'partial';
  else if (states.some((s) => s === 'tentative')) out.state = 'tentative';
  else if (states.every((s) => s === 'blocked')) out.state = 'blocked';
  else out.state = 'booked';
  return out;
}

/**
 * A day as customers see it. A hall may keep to itself which of its days are
 * taken: every day to come then reads as open, and a booking on a taken one is
 * refused when it is sent.
 */
export function customerDay(b: HallBundle, date: ISO, first: ISO, bookings: LiveBooking[], blocks: BlockRow[]): DayAvailability {
  return hallFeatures(b.hall).hideDays ? dayOf(b, date, first, [], []) : dayOf(b, date, first, bookings, blocks);
}

export const hasFree = (d: DayAvailability) => d.state === 'free' || d.state === 'partial';

/**
 * Rows of many halls, split by hall once. A list of halls works out up to 120
 * days for each one, and every day would otherwise look through every row of
 * every hall again.
 */
export function byHall<T extends { hall_id: string }>(rows: T[]): (hallId: string) => T[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const g = groups.get(r.hall_id);
    if (g) g.push(r);
    else groups.set(r.hall_id, [r]);
  }
  return (hallId) => groups.get(hallId) ?? [];
}

export const LOOKAHEAD_DAYS = 120;

/** The first date, from `first` on, on which the hall can still be booked. */
export function nextFree(b: HallBundle, first: ISO, bookings: LiveBooking[], blocks: BlockRow[]): ISO | null {
  for (let i = 0; i < LOOKAHEAD_DAYS; i++) {
    const date = addDays(first, i);
    if (hasFree(dayOf(b, date, first, bookings, blocks))) return date;
  }
  return null;
}
