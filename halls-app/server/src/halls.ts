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
  plan_price: number;
  extra_amenities: string;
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
};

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

export type HallBundle = { hall: HallRow; periods: PeriodRow[]; photos: PhotoRow[]; payments: PaymentRow[] };

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** Loads halls with everything that hangs off them, in a fixed number of queries. */
export async function loadHalls(env: Env, where: string, binds: unknown[], withPayments = false): Promise<HallBundle[]> {
  const halls = (await env.DB.prepare(`SELECT * FROM halls WHERE ${where} ORDER BY featured DESC, created_at`).bind(...binds).all<HallRow>()).results;
  if (halls.length === 0) return [];
  const ids = halls.map((h) => h.id);
  const ph = placeholders(ids.length);
  const [periods, photos, payments] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM hall_periods WHERE hall_id IN (${ph}) ORDER BY position, start_min`).bind(...ids),
    env.DB.prepare(`SELECT * FROM hall_photos WHERE hall_id IN (${ph}) ORDER BY position`).bind(...ids),
    withPayments
      ? env.DB.prepare(`SELECT * FROM hall_payment_methods WHERE hall_id IN (${ph}) ORDER BY position`).bind(...ids)
      : env.DB.prepare('SELECT 1 WHERE 0'),
  ]);
  return halls.map((hall) => ({
    hall,
    periods: (periods.results as PeriodRow[]).filter((p) => p.hall_id === hall.id),
    photos: (photos.results as PhotoRow[]).filter((p) => p.hall_id === hall.id),
    payments: (payments.results as PaymentRow[]).filter((p) => p.hall_id === hall.id),
  }));
}

export async function loadHall(env: Env, id: string, withPayments = false): Promise<HallBundle> {
  const [b] = await loadHalls(env, 'id = ?', [id], withPayments);
  return b ?? fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة.');
}

export const photoUrl = (key: string) => `/files/${key}`;

const fromPrice = (b: HallBundle) => {
  if (b.hall.booking_mode === 'hourly') return b.hall.hour_price * b.hall.min_hours;
  const prices = b.periods.filter((p) => p.active).map((p) => p.price);
  return prices.length ? Math.min(...prices) : 0;
};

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
    bookingMode: h.booking_mode,
    periods: b.periods
      .filter((p) => p.active)
      .map((p) => ({ id: p.id, name: p.name, from: p.start_min, to: p.end_min, price: p.price, specialPrice: p.special_price })),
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
    fromPrice: fromPrice(b),
  };
}

/** What the hall's own staff see: contact details and where deposits go. */
export function ownerHall(b: HallBundle) {
  return {
    ...publicHall(b),
    phone: b.hall.phone,
    whatsapp: b.hall.whatsapp,
    payments: b.payments.map(paymentOut),
    plan: b.hall.plan,
    planUntil: b.hall.plan_until || null,
    planPrice: b.hall.plan_price,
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

/** One day of one hall, worked out in memory from rows already fetched. */
export function dayOf(b: HallBundle, date: ISO, today: ISO, bookings: LiveBooking[], blocks: BlockRow[]): DayAvailability {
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
    if (date < today) out.state = 'past';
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

  const active = b.periods.filter((p) => p.active);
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
  if (date < today) out.state = 'past';
  else if (states.length === 0) out.state = 'blocked';
  else if (states.every((s) => s === 'free')) out.state = 'free';
  else if (states.some((s) => s === 'free')) out.state = 'partial';
  else if (states.some((s) => s === 'tentative')) out.state = 'tentative';
  else if (states.every((s) => s === 'blocked')) out.state = 'blocked';
  else out.state = 'booked';
  return out;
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

/** First date from today on which the hall can still be booked. */
export function nextFree(b: HallBundle, today: ISO, bookings: LiveBooking[], blocks: BlockRow[]): ISO | null {
  for (let i = 0; i < LOOKAHEAD_DAYS; i++) {
    const date = addDays(today, i);
    if (hasFree(dayOf(b, date, today, bookings, blocks))) return date;
  }
  return null;
}
