import { ERP_ALLOWED, purgeAuthFlows, type User } from './auth';
import { sendPush } from './push';
import { quote } from '../../src/data/pricing';
import { LIVE, allowedFeatures, firstForCustomers, hallFeatures, leastDeposit, loadHall, openToCustomers, openWindow, periodSpan, pricingHall, sellable, type HallBundle, type HallRow } from './halls';
import { addDays, addWorkingMinutes, arDate, arDateSql, dayNumber, fail, int, isISO, isWorkingTime, localClock, num, phoneOf, str, uid, type Env, type ISO } from './util';

export const MAX_ACTIVE_HOLDS = 2;
/** New bookings one account may place in a day. Each one rings a hall and may store a photo. */
const MAX_BOOKINGS_PER_DAY = 10;
/** Times a booking's receipt photo may be uploaded, and times its receipt may be sent to the hall. */
export const MAX_RECEIPT_UPLOADS = 5;
const MAX_RECEIPT_SENDS = 5;
const MAX_DAYS_AHEAD = 366;
/** Days one booking may cover, and how far apart its first and last day may be. */
export const MAX_GROUP_DAYS = 7;
const GROUP_SPAN_DAYS = 14;

export type BookingRow = {
  id: string;
  code: string;
  hall_id: string;
  user_id: string | null;
  date: ISO;
  period_id: string | null;
  slot_label: string;
  start_min: number;
  end_min: number;
  start_abs: number;
  end_abs: number;
  status: 'tentative' | 'review' | 'confirmed' | 'rejected' | 'cancelled' | 'expired';
  closed_by: 'customer' | 'hall' | 'system' | null;
  event_type: string;
  guests: number;
  /** Who the guests are; '' when it was not asked. */
  guests_kind?: GuestsKind;
  customer_name: string;
  customer_phone: string;
  notes: string | null;
  price: number;
  deposit: number;
  source: 'app' | 'manual';
  created_at: number;
  expires_at: number | null;
  respond_by: number | null;
  receipt_ref: string | null;
  receipt_key: string | null;
  receipt_method: string | null;
  receipt_at: number | null;
  decision_note: string | null;
  refund_due: number;
  refunded_at: number | null;
  /** 1: a receipt was sent, but the hall says the money never came. */
  deposit_missing?: number;
  confirmed_at?: number | null;
  rating: number | null;
  receipt_uploads: number;
  receipt_sends: number;
  /** The media type of the stored receipt file; null for photos sent before PDFs were taken. */
  receipt_file: string | null;
  /** Several days booked together share the first day's booking id; null for a single day. */
  group_id: string | null;
  event_type_id: string | null;
  /** The price before an offer; null for bookings made before offers existed. */
  list_price: number | null;
  offer_id: string | null;
  /** Who answers for the event besides the customer: kept on every day of the booking. */
  contact1_name?: string;
  contact1_phone?: string;
  contact2_name?: string;
  contact2_phone?: string;
};

/** One day of a booking that covers several. */
type GroupDay = Pick<BookingRow, 'id' | 'group_id' | 'date' | 'slot_label' | 'start_min' | 'end_min' | 'price' | 'list_price' | 'deposit' | 'status' | 'event_type'>;
export type Groups = Map<string, GroupDay[]>;

/** The days of the multi-day bookings among these rows, by group. */
export async function groupsOf(env: Env, rows: Pick<BookingRow, 'group_id'>[]): Promise<Groups> {
  const ids = [...new Set(rows.map((r) => r.group_id).filter((g): g is string => !!g))];
  const groups: Groups = new Map();
  // D1 takes at most 100 values per statement.
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const found = await env.DB
      .prepare(
        `SELECT id, group_id, date, slot_label, start_min, end_min, price, list_price, deposit, status, event_type
         FROM bookings WHERE group_id IN (${part.map(() => '?').join(', ')}) ORDER BY date`,
      )
      .bind(...part)
      .all<GroupDay>();
    for (const d of found.results) groups.set(d.group_id!, [...(groups.get(d.group_id!) ?? []), d]);
  }
  return groups;
}

const groupOut = (days: GroupDay[]) => ({
  id: days[0].group_id,
  days: days.map((d) => ({
    id: d.id,
    date: d.date,
    slotLabel: d.slot_label,
    from: d.start_min,
    to: d.end_min,
    price: d.price,
    listPrice: d.list_price ?? d.price,
    deposit: d.deposit,
    status: d.status,
    eventType: d.event_type,
  })),
  price: days.reduce((n, d) => n + d.price, 0),
  listPrice: days.reduce((n, d) => n + (d.list_price ?? d.price), 0),
  deposit: days.reduce((n, d) => n + d.deposit, 0),
});

/** The first day of a multi-day booking, where its receipt and answers live; the booking itself otherwise. */
export async function leadOf(env: Env, b: BookingRow): Promise<BookingRow> {
  return b.group_id && b.group_id !== b.id ? getBooking(env, b.group_id) : b;
}

/** How a booking's dates read in a notice: "يوم …" or "3 أيام تبدأ يوم …". */
async function whenOf(env: Env, b: BookingRow): Promise<string> {
  if (!b.group_id) return `يوم ${arDate(b.date)}`;
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE group_id = ?').bind(b.group_id).first<{ n: number }>();
  return (n?.n ?? 1) > 1 ? `${daysWord(n!.n)} تبدأ يوم ${arDate(b.date)}` : `يوم ${arDate(b.date)}`;
}

const daysWord = (n: number) => (n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوماً`);

/** A booking and every day booked with it. */
const ALL_DAYS = '(id = ? OR group_id = ?)';

/** A deposit is not given back once a booking was confirmed, unless the hall chooses to. */
const isKept = (b: Pick<BookingRow, 'status' | 'confirmed_at' | 'refund_due' | 'refunded_at'> & { deposit: number }): boolean =>
  b.status === 'cancelled' && !!b.confirmed_at && !b.refund_due && !b.refunded_at && b.deposit > 0;

/** Where a booking's receipt photo is kept: one object per booking, replaced on re-upload. */
export const receiptKey = (bookingId: string) => `receipts/${bookingId}`;

export const bookingOut = (b: BookingRow, groups?: Groups) => ({
  id: b.id,
  code: b.code,
  hallId: b.hall_id,
  userId: b.user_id,
  date: b.date,
  periodId: b.period_id,
  slotLabel: b.slot_label,
  from: b.start_min,
  to: b.end_min,
  status: b.status,
  closedBy: b.closed_by,
  eventType: b.event_type,
  guests: b.guests,
  guestsKind: b.guests_kind || null,
  customerName: b.customer_name,
  customerPhone: b.customer_phone,
  notes: b.notes,
  price: b.price,
  deposit: b.deposit,
  source: b.source,
  createdAt: b.created_at,
  expiresAt: b.expires_at,
  respondBy: b.respond_by,
  receipt: b.receipt_at
    ? {
        reference: b.receipt_ref,
        // `hasImage` is any attached file, as older apps read it; `file` says which kind.
        hasImage: !!b.receipt_key,
        file: b.receipt_key ? (b.receipt_file === 'application/pdf' ? 'pdf' : 'image') : null,
        methodId: b.receipt_method,
        at: b.receipt_at,
      }
    : null,
  decisionNote: b.decision_note,
  refundDue: !!b.refund_due,
  refundedAt: b.refunded_at,
  /** The hall took it once; a deposit it accepted cannot be said to have never come. */
  confirmedAt: b.confirmed_at ?? null,
  /** The hall says the money of the receipt never came: nothing to give back. */
  depositMissing: !!b.deposit_missing,
  /** Called off after it was confirmed, and the deposit stays with the hall, which may still choose to give it back. */
  depositKept: isKept(b),
  rating: b.rating,
  eventTypeId: b.event_type_id ?? null,
  listPrice: b.list_price ?? b.price,
  groupId: b.group_id ?? null,
  group: b.group_id && groups?.get(b.group_id) ? groupOut(groups.get(b.group_id)!) : null,
  /** The two people who answer for the event besides the customer; empty when not given. */
  contacts: [
    { name: b.contact1_name ?? '', phone: b.contact1_phone ?? '' },
    { name: b.contact2_name ?? '', phone: b.contact2_phone ?? '' },
  ],
});

/** Where a confirmed booking's money stands, all its days together, as the hall's accounts work it out. */
export type BookingAccount = {
  /** Food, what was asked of the hall, extra charges and damages, on top of the rent. */
  extras: number;
  /** Paid since the deposit, less what was given back. */
  paid: number;
  /** Still to pay; below zero when more was paid than asked. */
  rest: number;
};

/** The accounts of these bookings that are confirmed, by the id of each one's first day. */
export async function accountsOf(env: Env, rows: Pick<BookingRow, 'id' | 'group_id' | 'status'>[]): Promise<Map<string, BookingAccount>> {
  const leads = [...new Set(rows.filter((r) => r.status === 'confirmed').map((r) => r.group_id ?? r.id))];
  const out = new Map<string, BookingAccount>();
  for (let i = 0; i < leads.length; i += 90) {
    const part = leads.slice(i, i + 90);
    const found = await env.DB
      .prepare(
        `SELECT l.id,
                (SELECT COALESCE(SUM(x.price - x.deposit), 0) FROM bookings x WHERE (x.id = l.id OR x.group_id = l.id) AND x.status = 'confirmed') AS rent,
                (SELECT COALESCE(SUM(f.qty * f.price), 0) FROM booking_food f JOIN bookings x ON x.id = f.booking_id WHERE x.id = l.id OR x.group_id = l.id)
                + (SELECT COALESCE(SUM(amount), 0) FROM booking_charges WHERE booking_id = l.id)
                + (SELECT COALESCE(SUM(qty * price), 0) FROM booking_requirements WHERE booking_id = l.id)
                + (SELECT COALESCE(SUM(customer_share), 0) FROM booking_damages WHERE booking_id = l.id) AS extras,
                (SELECT COALESCE(SUM(CASE kind WHEN 'in' THEN amount ELSE -amount END), 0) FROM booking_payments WHERE booking_id = l.id) AS paid
         FROM bookings l WHERE l.id IN (${part.map(() => '?').join(', ')})`,
      )
      .bind(...part)
      .all<{ id: string; rent: number; extras: number; paid: number }>();
    for (const r of found.results) out.set(r.id, { extras: r.extras, paid: r.paid, rest: r.rent + r.extras - r.paid });
  }
  return out;
}

/**
 * A booking as sent to the apps, with its other days when it covers several.
 * `money`: false for the hall's employees who may not see its accounts.
 */
export async function bookingFull(env: Env, b: BookingRow, money = true) {
  return (await bookingsOut(env, [b], money ? () => true : () => false))[0];
}

/** `money`: which of them come with their account (null for the others). */
export async function bookingsOut(env: Env, rows: BookingRow[], money: (b: BookingRow) => boolean = () => true) {
  const [groups, accounts] = await Promise.all([groupsOf(env, rows), accountsOf(env, rows.filter(money))]);
  return rows.map((b) => ({ ...bookingOut(b, groups), account: accounts.get(b.group_id ?? b.id) ?? null }));
}

export async function getBooking(env: Env, id: string): Promise<BookingRow> {
  const row = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first<BookingRow>();
  return row ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
}

/** `requestId`: the price request it is about, when it is not about a booking. */
export function notice(env: Env, userId: string, title: string, body: string, bookingId: string | null, kind: 'info' | 'ring' = 'info', requestId: string | null = null) {
  return env.DB
    .prepare('INSERT INTO notices (id, user_id, kind, title, body, booking_id, created_at, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), userId, kind, title, body, bookingId, Date.now(), requestId);
}

/**
 * Who answers a hall's requests, as (hall_id, user_id) rows: its owners, and
 * the employees their owner lets accept and reject bookings. They hear the
 * hall's notices and its ring.
 */
export const ANSWERERS = `(SELECT hall_id, user_id FROM hall_members
  UNION SELECT s.hall_id, s.user_id FROM hall_staff s JOIN halls h ON h.id = s.hall_id
  WHERE s.active = 1 AND s.user_id IS NOT NULL AND ${ERP_ALLOWED()} AND EXISTS (SELECT 1 FROM json_each(s.perms) WHERE json_each.value = 'decide'))`;

/** The accounts that answer for a hall, without the blocked ones. */
export async function staffOf(env: Env, hallId: string): Promise<string[]> {
  const rows = await env.DB
    .prepare(`SELECT DISTINCT m.user_id FROM ${ANSWERERS} m JOIN users u ON u.id = m.user_id WHERE m.hall_id = ? AND u.blocked = 0`)
    .bind(hallId)
    .all<{ user_id: string }>();
  return rows.results.map((r) => r.user_id);
}

/** Everyone who manages the hall gets the same notice. */
export async function noticeHall(env: Env, hallId: string, title: string, body: string, bookingId: string | null, kind: 'info' | 'ring' = 'info', requestId: string | null = null) {
  const staff = await staffOf(env, hallId);
  if (staff.length === 0) return;
  await env.DB.batch(staff.map((id) => notice(env, id, title, body, bookingId, kind, requestId)));
  await sendPush(env, staff, { title, body, bookingId, requestId, ring: kind === 'ring' });
}

/**
 * May a deposit be sent to this hall right now? Customers must be able to see
 * the hall, and somebody must be there to answer: money sent to a hall that
 * was switched off, or that nobody manages, could only ever come back.
 */
export async function takesDeposits(env: Env, hall: HallRow): Promise<boolean> {
  return openToCustomers(hall, localClock(Date.now(), env.TIMEZONE).date) && (await staffOf(env, hall.id)).length > 0;
}

/** Who did something: null is the system itself (the every-minute sweep). */
type Actor = (Pick<User, 'id' | 'email'> & Partial<Pick<User, 'provider' | 'provider_sub'>>) | null;

/**
 * The e-mail (for a hall's employee, @username) is written down with the row:
 * a later rename or a deleted account cannot blur who it was.
 */
export function audit(env: Env, actor: Actor, action: string, target: string, detail = '') {
  const who = actor?.email ?? (actor?.provider === 'staff' && actor.provider_sub ? `@${actor.provider_sub}` : null);
  return env.DB
    .prepare('INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), actor?.id ?? null, who, action, target, detail.slice(0, 500), Date.now());
}

/**
 * For the batch that removes a hall's member, after the removal: a hall left
 * with nobody to answer is hidden from customers, and the log says so.
 */
export function ifUnstaffed(env: Env, actor: Actor, hallId: string): D1PreparedStatement[] {
  const nobody = 'NOT EXISTS (SELECT 1 FROM hall_members m WHERE m.hall_id = h.id)';
  return [
    env.DB
      .prepare(
        `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, created_at)
         SELECT ?, ?, ?, 'hall.unstaffed', h.id, CASE WHEN h.published = 1 THEN 'أُخفيت عن الزبائن' ELSE '' END, ? FROM halls h WHERE h.id = ? AND ${nobody}`,
      )
      .bind(uid(), actor?.id ?? null, actor?.email ?? null, Date.now(), hallId),
    env.DB.prepare(`UPDATE halls AS h SET published = 0 WHERE h.id = ? AND h.published = 1 AND ${nobody}`).bind(hallId),
  ];
}

async function newCode(env: Env): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const code = `FR-${10000 + Math.floor(Math.random() * 90000)}`;
    if (!(await env.DB.prepare('SELECT 1 FROM bookings WHERE code = ?').bind(code).first())) return code;
  }
  return `FR-${Date.now().toString().slice(-8)}`;
}

type Slot = { periodId: string | null; label: string; startMin: number; endMin: number; price: number; list: number; offerId: string | null };
type EventChoice = { id: string | null; name: string };

/**
 * Turns "this period" or "these hours" into a priced stretch of time, or refuses.
 * Customers may book only the periods the hall offers; the hall itself may
 * also use one it switched off.
 */
export function resolveSlot(b: HallBundle, date: ISO, input: { periodId?: unknown; from?: unknown; to?: unknown }, event: EventChoice, staff = false): Slot {
  const h = b.hall;
  const pricing = pricingHall(b);
  if (h.booking_mode === 'hourly') {
    const [open, close] = openWindow(h);
    const from = int(input.from, 0, 2880);
    const to = int(input.to, 0, 2880);
    if (from % 60 !== 0 || to % 60 !== 0) fail(400, 'BAD_HOURS', 'اختر ساعات كاملة.');
    if (from < open || to > close || to <= from) fail(400, 'BAD_HOURS', 'الساعات المختارة خارج أوقات عمل الصالة.');
    const hours = (to - from) / 60;
    if (hours < h.min_hours) fail(400, 'TOO_SHORT', `أقل مدة للحجز في هذه الصالة ${h.min_hours} ساعات.`);
    const q = quote(pricing, date, { from, to }, event.id);
    return { periodId: null, label: '', startMin: from, endMin: to, price: q.price, list: q.list, offerId: q.offer?.id ?? null };
  }
  const p = (staff ? b.periods.filter((x) => x.active) : sellable(b)).find((x) => x.id === input.periodId);
  if (!p) return fail(400, 'BAD_SLOT', 'هذه الفترة غير متوفرة في الصالة.');
  const q = quote(pricing, date, { periodId: p.id }, event.id);
  return {
    periodId: p.id,
    label: p.name,
    startMin: p.start_min,
    endMin: p.start_min + periodSpan(p),
    price: q.price,
    list: q.list,
    offerId: q.offer?.id ?? null,
  };
}

/**
 * The occasion booked. A hall that prices occasions separately prices it by
 * the occasion chosen from its list; an app that only sends a name is
 * matched by name, and an occasion the hall does not list costs its general price.
 */
function eventOf(b: HallBundle, input: { eventTypeId?: unknown; eventType?: unknown }, staff = false): EventChoice {
  const name = str(input.eventType, 40);
  if (!hallFeatures(b.hall).eventPricing || b.eventTypes.length === 0) return { id: null, name };
  if (input.eventTypeId !== undefined && input.eventTypeId !== null && input.eventTypeId !== '') {
    const t = b.eventTypes.find((x) => x.id === input.eventTypeId);
    // The hall's own bookings may name anything; customers choose from the hall's list, which sets the price.
    if (!t && !staff) fail(400, 'BAD_EVENT', 'غيّرت الصالة أنواع المناسبات. ارجع واختر نوع المناسبة من جديد.');
    if (t) return { id: t.id, name: t.name };
  }
  // An app that knows only the names: matched by name, or else the hall's general price.
  const t = b.eventTypes.find((x) => name && x.name === name);
  return t ? { id: t.id, name: t.name } : { id: null, name };
}

type DayChoice = { date: ISO; event: EventChoice };

/**
 * The days asked for: one date, or several days (each with its occasion) when
 * the hall takes bookings of more than one day.
 */
export function daysOf(b: HallBundle, body: NewBooking, today: ISO, staff = false): DayChoice[] {
  const one = (date: unknown, event: { eventTypeId?: unknown; eventType?: unknown }): DayChoice => {
    if (!isISO(date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
    if (!staff && (date as ISO) < today) fail(400, 'PAST', 'لا يمكن الحجز في تاريخ مضى.');
    if (!staff && (date as ISO) < firstForCustomers(today)) fail(400, 'TOO_LATE', 'آخر موعد للحجز من التطبيق قبل المناسبة بيوم. لحجز اليوم اتصل بالصالة.');
    if (!staff && (date as ISO) > addDays(today, MAX_DAYS_AHEAD)) fail(400, 'TOO_FAR', 'يمكن الحجز حتى سنة مقدماً.');
    return { date: date as ISO, event: eventOf(b, event, staff) };
  };
  if (!Array.isArray(body.days) || body.days.length <= 1) {
    const first = Array.isArray(body.days) && body.days.length === 1 ? (body.days[0] as Record<string, unknown>) : null;
    return [first ? one(first.date, { eventTypeId: first.eventTypeId ?? body.eventTypeId, eventType: first.eventType ?? body.eventType }) : one(body.date, body)];
  }
  if (!hallFeatures(b.hall).multiDay) fail(400, 'NO_MULTI_DAY', 'هذه الصالة لا تستقبل حجز أكثر من يوم في طلب واحد. احجز كل يوم وحده.');
  if (body.days.length > MAX_GROUP_DAYS) fail(400, 'TOO_MANY_DAYS', `يمكن حجز ${MAX_GROUP_DAYS} أيام على الأكثر في طلب واحد.`);
  const days = body.days.map((d) => {
    const x = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
    return one(x.date, { eventTypeId: x.eventTypeId ?? body.eventTypeId, eventType: x.eventType ?? body.eventType });
  });
  days.sort((a, c) => (a.date < c.date ? -1 : a.date > c.date ? 1 : 0));
  if (new Set(days.map((d) => d.date)).size !== days.length) fail(400, 'SAME_DAY', 'اخترت نفس اليوم مرتين.');
  if (days[days.length - 1].date > addDays(days[0].date, GROUP_SPAN_DAYS - 1)) {
    fail(400, 'GROUP_SPAN', `أيام الحجز الواحد تكون خلال ${GROUP_SPAN_DAYS} يوماً. للأيام الأبعد احجز كل مرة وحدها.`);
  }
  return days;
}

export type NewBooking = {
  hallId?: unknown;
  date?: unknown;
  /** Several days at once: [{ date, eventTypeId? }]. */
  days?: unknown;
  eventTypeId?: unknown;
  periodId?: unknown;
  from?: unknown;
  to?: unknown;
  eventType?: unknown;
  guests?: unknown;
  /** 'men' or 'women'. */
  guestsKind?: unknown;
  /** What the customer will transfer now, where the hall lets them say: at least the hall's deposit. */
  deposit?: unknown;
  customerName?: unknown;
  customerPhone?: unknown;
  notes?: unknown;
};

type NewRow = Omit<
  BookingRow,
  'closed_by' | 'deposit_missing' | 'respond_by' | 'receipt_ref' | 'receipt_key' | 'receipt_method' | 'receipt_at' | 'decision_note' | 'refund_due' | 'refunded_at' | 'rating' | 'receipt_uploads' | 'receipt_sends' | 'receipt_file' | 'confirmed_at'
>;

/**
 * Inserts a booking, one row per day, only if nothing live overlaps any of its
 * days. Each test and insert is one statement, and the whole batch is one
 * transaction that D1 runs alone, so two people booking the same slot at the
 * same instant cannot both get it, and a booking of several days is taken
 * whole or not at all.
 */
async function insertIfFree(env: Env, rows: NewRow[], now: number) {
  const db = env.DB;
  const group = rows[0].group_id;
  const statements = [
    // Lapsed holds on this hall stop counting first (and free the unique index).
    db.prepare("UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE hall_id = ? AND status = 'tentative' AND expires_at <= ?").bind(rows[0].hall_id, now),
    ...rows.map((row, i) =>
      db
        .prepare(
          `INSERT INTO bookings (id, code, hall_id, user_id, date, period_id, slot_label, start_min, end_min, start_abs, end_abs,
                                 status, event_type, guests, customer_name, customer_phone, notes, price, deposit, source, created_at, expires_at,
                                 group_id, event_type_id, list_price, offer_id, confirmed_at,
                                 contact1_name, contact1_phone, contact2_name, contact2_phone, guests_kind)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           WHERE NOT EXISTS (SELECT 1 FROM bookings b WHERE b.hall_id = ? AND b.start_abs < ? AND b.end_abs > ? AND ${LIVE})
             AND NOT EXISTS (SELECT 1 FROM blocks k WHERE k.hall_id = ? AND k.date = ? AND (k.period_id IS NULL OR k.period_id = ?))
             ${i ? 'AND (SELECT COUNT(*) FROM bookings WHERE group_id = ?) = ?' : ''}`,
        )
        .bind(
          row.id, row.code, row.hall_id, row.user_id, row.date, row.period_id, row.slot_label, row.start_min, row.end_min, row.start_abs, row.end_abs,
          row.status, row.event_type, row.guests, row.customer_name, row.customer_phone, row.notes, row.price, row.deposit, row.source, row.created_at, row.expires_at,
          row.group_id, row.event_type_id, row.list_price, row.offer_id, row.status === 'confirmed' ? row.created_at : null,
          row.contact1_name ?? '', row.contact1_phone ?? '', row.contact2_name ?? '', row.contact2_phone ?? '', row.guests_kind ?? '',
          row.hall_id, row.end_abs, row.start_abs, now,
          row.hall_id, row.date, row.period_id,
          // Each later day goes in only if every day before it did.
          ...(i ? [group, i] : []),
        ),
    ),
  ];
  // A day that was taken undoes the days before it, inside the same transaction.
  if (rows.length > 1) {
    statements.push(db.prepare('DELETE FROM bookings WHERE group_id = ? AND (SELECT COUNT(*) FROM bookings WHERE group_id = ?) < ?').bind(group, group, rows.length));
  }
  const results = await db.batch(statements);
  const taken = rows.findIndex((_, i) => results[i + 1].meta.changes !== 1);
  if (taken === -1) return;
  if (rows.length === 1) fail(409, 'SLOT_TAKEN', 'هذا الموعد لم يعد متاحاً. اختر موعداً آخر.');
  fail(409, 'SLOT_TAKEN', `يوم ${arDate(rows[taken].date)} لم يعد متاحاً، فلم يُحجز أي يوم. غيّر هذا اليوم أو احذفه.`);
}

/** The rows of a booking: one per day, the first day's id shared by them all when there are several. */
async function rowsFor(
  env: Env,
  hall: HallBundle,
  days: DayChoice[],
  body: NewBooking,
  base: Omit<NewRow, 'id' | 'code' | 'date' | 'period_id' | 'slot_label' | 'start_min' | 'end_min' | 'start_abs' | 'end_abs' | 'event_type' | 'price' | 'deposit' | 'group_id' | 'event_type_id' | 'list_price' | 'offer_id'>,
  staff: boolean,
): Promise<NewRow[]> {
  const code = await newCode(env);
  const lead = uid();
  return days.map((d, i) => {
    const slot = resolveSlot(hall, d.date, body, d.event, staff);
    const start = dayNumber(d.date) * 1440;
    return {
      ...base,
      id: i === 0 ? lead : uid(),
      code: i === 0 ? code : `${code}-${i + 1}`,
      date: d.date,
      period_id: slot.periodId,
      slot_label: slot.label,
      start_min: slot.startMin,
      end_min: slot.endMin,
      start_abs: start + slot.startMin,
      end_abs: start + slot.endMin,
      event_type: d.event.name,
      price: slot.price,
      // Never more than the rent itself: a short hourly booking can cost less than the hall's deposit.
      deposit: leastDeposit(hall, d.event.id, slot.price),
      group_id: days.length > 1 ? lead : null,
      event_type_id: d.event.id,
      list_price: slot.list,
      offer_id: slot.offerId,
    };
  });
}

export type GuestsKind = '' | 'men' | 'women';

/** Who the guests are, as asked in the app; a hall for one of the two takes only that one. */
export function guestsKindOf(hall: Pick<HallRow, 'audience'>, v: unknown): GuestsKind {
  const kind: GuestsKind = v === 'men' || v === 'women' ? v : '';
  if (kind && hall.audience !== 'both' && hall.audience !== kind) {
    fail(400, 'BAD_GUESTS', hall.audience === 'women' ? 'هذه الصالة للنساء فقط.' : 'هذه الصالة للرجال فقط.');
  }
  return kind;
}

/**
 * The deposit the customer chose to transfer: from the hall's least up to the
 * whole rent, spread over the booking's days (each day keeps its least, and
 * what is above it fills them in order, so no day holds more than its rent).
 */
function takeDeposit(rows: NewRow[], v: unknown) {
  if (v === undefined || v === null || v === '') return;
  const least = rows.reduce((n, r) => n + r.deposit, 0);
  const total = rows.reduce((n, r) => n + r.price, 0);
  const amount = num(v, 0, MAX_MONEY, 'العربون');
  if (amount < least) fail(400, 'LOW_DEPOSIT', `أقل عربون لهذا الحجز ${least.toLocaleString('en-US')} د.ل.`);
  if (amount > total) fail(400, 'HIGH_DEPOSIT', `العربون أكبر من سعر الحجز (${total.toLocaleString('en-US')} د.ل).`);
  let more = amount - least;
  for (const r of rows) {
    const add = Math.min(more, r.price - r.deposit);
    r.deposit += add;
    more -= add;
  }
}

/** A deadline that would outlast the start of the event ends with it. An event already begun (the hall's own entries) keeps its deadline. */
function beforeEvent(env: Env, at: number, startAbs: number, now: number): number {
  const clock = localClock(now, env.TIMEZONE);
  const start = Math.floor(now / 60_000) * 60_000 + (startAbs - (dayNumber(clock.date) * 1440 + clock.minutes)) * 60_000;
  return start > now ? Math.min(at, start) : at;
}

/** `agreed`: the price the hall gave for an occasion it does not list (see price_requests). */
export async function createBooking(env: Env, user: User, body: NewBooking, agreed: number | null = null): Promise<BookingRow> {
  const now = Date.now();
  // An account that manages a hall works the hall's side of the app only; so does an employee's.
  if (user.provider === 'staff') fail(403, 'OWNER_ACCOUNT', 'حسابات موظفي الصالات لا تحجز كزبائن. للحجز سجّل الخروج وادخل بحسابك الشخصي.');
  const manages = await env.DB.prepare('SELECT 1 AS m FROM hall_members WHERE user_id = ? LIMIT 1').bind(user.id).first();
  if (manages) fail(403, 'OWNER_ACCOUNT', 'حسابات أصحاب الصالات لا تحجز كزبائن. للحجز سجّل الخروج وادخل بحساب آخر.');
  const hall = await loadHall(env, str(body.hallId, 60));
  if (!(await takesDeposits(env, hall.hall))) fail(404, 'NOT_FOUND', 'هذه الصالة غير متاحة للحجز حالياً.');
  const today = localClock(now, env.TIMEZONE).date;
  const days = daysOf(hall, body, today);

  const name = str(body.customerName, 80);
  const phone = phoneOf(body.customerPhone);
  if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم صاحب الحجز.');
  if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');

  // A booking of several days counts once.
  const mine = await env.DB
    .prepare(
      `SELECT COUNT(DISTINCT CASE WHEN status = 'tentative' AND expires_at > ? THEN COALESCE(group_id, id) END) AS holds,
              COUNT(DISTINCT CASE WHEN created_at > ? THEN COALESCE(group_id, id) END) AS today
       FROM bookings WHERE user_id = ?`,
    )
    .bind(now, now - 86_400_000, user.id)
    .first<{ holds: number; today: number }>();
  if (mine!.holds >= MAX_ACTIVE_HOLDS) {
    fail(409, 'TOO_MANY_HOLDS', `لديك ${mine!.holds} حجز مبدئي بانتظار العربون. أكمل أحدها أو ألغه قبل حجز موعد جديد.`);
  }
  // Booking and cancelling in a loop would ring halls and fill the photo storage without end.
  if (mine!.today >= MAX_BOOKINGS_PER_DAY) {
    fail(429, 'TOO_MANY', `حجزت ${MAX_BOOKINGS_PER_DAY} مواعيد خلال يوم واحد، وهو الحد الأقصى. حاول غداً.`);
  }

  const rows = await rowsFor(
    env,
    hall,
    days,
    body,
    {
      hall_id: hall.hall.id,
      user_id: user.id,
      status: 'tentative',
      guests: int(body.guests, 0, 100000, 0),
      guests_kind: guestsKindOf(hall.hall, body.guestsKind),
      customer_name: name,
      customer_phone: phone!,
      notes: str(body.notes, 300) || null,
      source: 'app',
      created_at: now,
      expires_at: now + hall.hall.hold_hours * 3_600_000,
    },
    false,
  );
  if (agreed !== null) Object.assign(rows[0], { price: agreed, list_price: agreed, offer_id: null, event_type_id: null, deposit: Math.min(hall.hall.deposit, agreed) });
  if (allowedFeatures(hall.hall).openDeposit) takeDeposit(rows, body.deposit);
  const until = beforeEvent(env, rows[0].expires_at!, rows[0].start_abs, now);
  for (const r of rows) r.expires_at = until;
  await insertIfFree(env, rows, now);
  const id = rows[0].id;
  const when = rows.length > 1 ? `${daysWord(rows.length)} تبدأ يوم ${arDate(rows[0].date)}` : `يوم ${arDate(rows[0].date)}`;
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET phone = COALESCE(phone, ?) WHERE id = ?').bind(phone, user.id),
    notice(env, user.id, 'تم حفظ حجزك المبدئي', `${hall.hall.name} — حوّل العربون وارفع الإيصال لتأكيد الحجز.`, id),
  ]);
  await noticeHall(env, hall.hall.id, 'حجز مبدئي جديد', `${name} حجز مبدئياً ${when}. بانتظار تحويل العربون.`, id);
  return getBooking(env, id);
}

/** How money is paid, as the accounts list it. */
export const PAY_METHODS = ['cash', 'transfer', 'card', 'cheque', 'other'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
const MAX_MONEY = 10_000_000;

/** The two people who answer for an event, as typed: each a name and a number, either may be left empty. */
export function contactsOf(v: unknown): { contact1_name: string; contact1_phone: string; contact2_name: string; contact2_phone: string } {
  const list = Array.isArray(v) ? v : [];
  const one = (i: number) => {
    const c = (list[i] ?? {}) as Record<string, unknown>;
    const name = str(c.name, 80);
    const raw = str(c.phone, 30);
    const phone = raw ? phoneOf(raw) : '';
    if (raw && !phone) fail(400, 'BAD_PHONE', `رقم هاتف المسؤول ${i === 0 ? 'الأول' : 'الثاني'} غير صحيح. اكتب رقماً ليبياً مثل 0912345678.`);
    if (phone && !name) fail(400, 'BAD_NAME', `اكتب اسم المسؤول ${i === 0 ? 'الأول' : 'الثاني'} مع رقمه.`);
    return { name, phone: phone ?? '' };
  };
  const [a, b] = [one(0), one(1)];
  return { contact1_name: a.name, contact1_phone: a.phone, contact2_name: b.name, contact2_phone: b.phone };
}

/** A transfer's details, kept only where the developers allow them for the hall. */
export function transferOf(v: Record<string, unknown>, method: PayMethod, allowed: boolean) {
  if (!allowed || method !== 'transfer') return { bank_from: '', bank_to: '', reference: '' };
  return { bank_from: str(v.bankFrom, 60), bank_to: str(v.bankTo, 60), reference: str(v.reference, 60) };
}

/** What a booking typed in by the hall would cost, day by day, before it is saved (the booking card's rent field). */
export async function quoteManual(env: Env, hallId: string, body: Record<string, unknown>): Promise<{ price: number; days: { date: ISO; price: number; list: number }[] }> {
  const hall = await loadHall(env, hallId);
  const days = daysOf(hall, body as NewBooking, localClock(Date.now(), env.TIMEZONE).date, true);
  const priced = days.map((d) => {
    const slot = resolveSlot(hall, d.date, body as NewBooking, d.event, true);
    return { date: d.date, price: slot.price, list: slot.list };
  });
  return { price: priced.reduce((n, d) => n + d.price, 0), days: priced };
}

export async function createManualBooking(env: Env, actor: User, hallId: string, body: Record<string, unknown>): Promise<BookingRow> {
  const now = Date.now();
  const hall = await loadHall(env, hallId);
  const today = localClock(now, env.TIMEZONE).date;
  const days = daysOf(hall, body as NewBooking, today, true);
  const name = str(body.customerName, 80);
  const phone = phoneOf(body.customerPhone);
  if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم الزبون.');
  if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح.');
  const confirmed = body.status !== 'tentative';
  const allowed = allowedFeatures(hall.hall);
  // From the booking card on the web: the money paid is written down as it is, so no deposit is assumed.
  const card = body.card === true;
  const contacts = allowed.contacts ? contactsOf(body.contacts) : {};
  const agreed = body.price === undefined || body.price === null || body.price === '' ? null : num(body.price, 0, MAX_MONEY, 'قيمة أجرة الصالة');
  const paidIn = card && body.paid && typeof body.paid === 'object' ? (body.paid as Record<string, unknown>) : null;
  const paidAmount = paidIn && paidIn.amount !== undefined && paidIn.amount !== '' && paidIn.amount !== null ? num(paidIn.amount, 0, MAX_MONEY, 'القيمة المدفوعة') : 0;
  // The day the money came (a transfer may have been sent the day before); never a day still to come.
  const paidOn = isISO(paidIn?.date) && (paidIn!.date as ISO) <= today ? (paidIn!.date as ISO) : today;
  const method: PayMethod = PAY_METHODS.includes(paidIn?.method as never) ? (paidIn!.method as PayMethod) : 'cash';
  const rows = await rowsFor(
    env,
    hall,
    days,
    body as NewBooking,
    {
      hall_id: hallId,
      user_id: null,
      status: confirmed ? 'confirmed' : 'tentative',
      guests: int(body.guests, 0, 100000, 0),
      customer_name: name,
      customer_phone: phone!,
      notes: str(body.notes, 300) || null,
      source: 'manual',
      created_at: now,
      expires_at: confirmed ? null : now + hall.hall.hold_hours * 3_600_000,
      ...contacts,
    },
    true,
  );
  // The rent agreed with the customer, for a booking of one day; several days keep each day's own price.
  if (agreed !== null && rows.length === 1) Object.assign(rows[0], { price: agreed, list_price: agreed, offer_id: null, deposit: leastDeposit(hall, rows[0].event_type_id, agreed) });
  if (card) for (const r of rows) r.deposit = 0;
  if (!confirmed) {
    const until = beforeEvent(env, rows[0].expires_at!, rows[0].start_abs, now);
    for (const r of rows) r.expires_at = until;
  }
  await insertIfFree(env, rows, now);
  const lead = rows[0].id;
  await env.DB.batch([
    audit(env, actor, 'booking.manual', lead, `${hall.hall.name} ${rows.map((r) => r.date).join(' ')}`),
    ...(paidAmount > 0
      ? [
          env.DB
            .prepare(
              `INSERT INTO booking_payments (id, hall_id, booking_id, kind, amount, method, date, note, by_name, created_at, bank_from, bank_to, reference)
               VALUES (?, ?, ?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(uid(), hallId, lead, paidAmount, method, paidOn, 'دفعة عند الحجز', actor.name ?? '', now, ...Object.values(transferOf(paidIn!, method, allowed.transfers))),
          audit(env, actor, 'accounts.payment', hallId, `${rows[0].code}: ${paidAmount}`),
        ]
      : []),
  ]);
  return getBooking(env, lead);
}

/** The customer says the deposit was sent. From here the hall's phone rings until it answers. */
export async function submitReceipt(env: Env, user: User, askedId: string, body: Record<string, unknown>): Promise<BookingRow> {
  const now = Date.now();
  const asked = await getBooking(env, askedId);
  if (asked.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  // One receipt for every day of the booking, kept with its first day.
  const b = await leadOf(env, asked);
  const id = b.id;
  if (b.status === 'tentative' && b.expires_at !== null && b.expires_at <= now) {
    await env.DB.prepare(`UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE ${ALL_DAYS} AND status = 'tentative'`).bind(id, id).run();
    fail(409, 'EXPIRED', 'انتهت مهلة هذا الحجز المبدئي. احجز الموعد من جديد إن كان ما زال متاحاً.');
  }
  if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن إرسال إيصال لهذا الحجز.');
  if (b.receipt_sends >= MAX_RECEIPT_SENDS) {
    fail(429, 'TOO_MANY', `أُرسل إيصال هذا الحجز ${MAX_RECEIPT_SENDS} مرات، وهو الحد الأقصى. انتظر ردّ الصالة أو تواصل معها.`);
  }
  const reference = str(body.reference, 60);
  const imageKey = str(body.imageKey, 200);
  // The photo has one fixed place per booking; nothing else can be attached, and only once it was uploaded.
  if (imageKey && (imageKey !== receiptKey(id) || !b.receipt_uploads)) fail(400, 'BAD_IMAGE', 'ملف الإيصال غير صالح. أرفقه من جديد.');
  const key = imageKey || b.receipt_key;
  if (!reference && !key) fail(400, 'EMPTY', 'أدخل رقم الحوالة أو أرفق الإيصال (صورة أو ملف PDF).');

  const hall = await loadHall(env, b.hall_id);
  if (!(await takesDeposits(env, hall.hall))) {
    fail(409, 'HALL_CLOSED', 'هذه الصالة لا تستقبل الحجوزات عبر التطبيق حالياً، فلا تحوّل العربون. إن كنت قد حوّلته فتواصل مع الصالة لاسترجاعه.');
  }
  const first = b.status === 'tentative';
  // Every day carries the receipt (and the type of its file), so each day's page can show it.
  const receipt = [reference || null, key, str(body.methodId, 60) || null, now, key ? b.receipt_file : null];
  const res = first
    ? await env.DB
        .prepare(
          `UPDATE bookings SET status = 'review', expires_at = NULL, respond_by = ?, receipt_ref = ?, receipt_key = ?, receipt_method = ?, receipt_at = ?,
                  receipt_file = COALESCE(?, receipt_file), receipt_sends = receipt_sends + 1 WHERE ${ALL_DAYS} AND status = 'tentative'`,
        )
        .bind(beforeEvent(env, addWorkingMinutes(now, hall.hall.respond_minutes, hall.hall.work_from, hall.hall.work_to, env.TIMEZONE), b.start_abs, now), ...receipt, id, id)
        .run()
    : // A correction. The hall's time to answer keeps running from the first receipt: sending again buys no delay.
      await env.DB
        .prepare(
          `UPDATE bookings SET receipt_ref = ?, receipt_key = ?, receipt_method = ?, receipt_at = ?, receipt_file = COALESCE(?, receipt_file), receipt_sends = receipt_sends + 1
           WHERE ${ALL_DAYS} AND status = 'review' AND (SELECT receipt_sends FROM bookings WHERE id = ?) < ?`,
        )
        .bind(...receipt, id, id, id, MAX_RECEIPT_SENDS)
        .run();
  if (res.meta.changes < 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  const when = await whenOf(env, b);
  if (first) {
    await notice(env, user.id, 'وصلنا إيصالك', 'أرسلنا الإيصال إلى الصالة. سيصلك إشعار عند ردّها.', id).run();
    await noticeHall(env, b.hall_id, 'إيصال عربون بانتظار ردّك', `${b.customer_name} حوّل العربون لحجز ${when}. اقبل الحجز أو ارفضه.`, id, 'ring');
  } else {
    // An ordinary notice: the phones already rang for this request, and keep ringing until it is answered.
    await noticeHall(env, b.hall_id, 'صحّح الزبون إيصال العربون', `${b.customer_name} عدّل إيصال حجز ${when}. راجعه قبل أن تقبل الحجز أو ترفضه.`, id);
  }
  return getBooking(env, id);
}

const CANCELLED = 'ألغى الزبون الحجز';
/** What the hall is told when a customer backs out. A deposit already sent has to come back. */
const cancelledText = (name: string, when: string, paid: boolean) =>
  paid ? `${name} ألغى حجز ${when} بعد تحويل العربون. يجب إرجاع العربون له.` : `${name} ألغى حجز ${when}.`;

export async function cancelByCustomer(env: Env, user: User, askedId: string): Promise<BookingRow> {
  const asked = await getBooking(env, askedId);
  if (asked.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  // Every day of the booking goes together.
  const b = await leadOf(env, asked);
  const id = b.id;
  if (b.status === 'confirmed') fail(409, 'CONFIRMED', 'الحجز المؤكد يُلغى بالتواصل مع الصالة مباشرة، وفق سياسة الإلغاء.');
  if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'هذا الحجز غير نشط.');
  // A deposit already sent has to come back.
  const paid = b.status === 'review' ? 1 : 0;
  const res = await env.DB
    .prepare(`UPDATE bookings SET status = 'cancelled', closed_by = 'customer', expires_at = NULL, respond_by = NULL, refund_due = ? WHERE ${ALL_DAYS} AND status IN ('tentative', 'review')`)
    .bind(paid, id, id)
    .run();
  if (res.meta.changes < 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  await noticeHall(env, b.hall_id, CANCELLED, cancelledText(b.customer_name, await whenOf(env, b), !!paid), id);
  return getBooking(env, id);
}

const LEFT = 'حذف الزبون حسابه: عربون يجب إرجاعه';
const leftText = (name: string, when: string) =>
  `${name} حذف حسابه بعد أن حوّل عربون حجز ${when}، فأُلغي الحجز. يجب إرجاع العربون له، ورقم هاتفه محفوظ في الحجز.`;

/** What a booking keeps of its customer once the account is gone and the hall no longer needs to reach them. */
const FORGOTTEN = "customer_name = 'حساب محذوف', customer_phone = '', notes = NULL, receipt_ref = NULL, receipt_key = NULL";

type ReceiptFile = Pick<BookingRow, 'id' | 'receipt_key' | 'receipt_uploads'>;

/** Deletes the stored receipt photos of these bookings. */
async function dropReceipts(env: Env, rows: ReceiptFile[]): Promise<void> {
  const keys = new Set<string>();
  for (const b of rows) {
    if (b.receipt_key) keys.add(b.receipt_key);
    if (b.receipt_uploads) keys.add(receiptKey(b.id)); // uploaded, even if it was never attached
  }
  await Promise.all([...keys].map((key) => env.FILES.delete(key)));
}

/**
 * Account deletion. Personal data goes; what a hall still needs stays in its
 * ledger, detached: confirmed bookings, and deposits that have to come back.
 * Whatever the account still had open is closed here, and the halls are told
 * in the same transaction, so a deposit is never left waiting on someone who
 * no longer exists.
 */
export async function deleteAccount(env: Env, user: User): Promise<void> {
  const db = env.DB;
  const now = Date.now();
  const today = localClock(now, env.TIMEZONE).date;

  const halls = (
    await db
      .prepare(
        `SELECT h.id, h.name, h.published, (SELECT COUNT(*) FROM hall_members o WHERE o.hall_id = h.id) AS members
         FROM hall_members m JOIN halls h ON h.id = m.hall_id WHERE m.user_id = ?`,
      )
      .bind(user.id)
      .all<{ id: string; name: string; published: number; members: number }>()
  ).results;
  // Customers would go on booking and paying a hall that nobody answers for.
  const orphan = halls.find((h) => h.published && h.members === 1);
  if (orphan) {
    fail(409, 'SOLE_MANAGER', `أنت المدير الوحيد لـ ${orphan.name} وهي ظاهرة للزبائن. أخفِ الصالة أولاً من إعداداتها، أو تواصل مع فريق التطبيق لتسليمها لمدير آخر، ثم احذف حسابك.`);
  }

  // Notices are written by the database from the bookings as they are inside
  // the transaction, so a hall is told about exactly what gets cancelled below.
  const tellHalls = (title: string, text: string, which: string, ...binds: unknown[]) =>
    db
      .prepare(
        `INSERT INTO notices (id, user_id, kind, title, body, booking_id, created_at)
         SELECT lower(hex(randomblob(16))), m.user_id, 'info', ?, replace(replace(?, '{date}', ${arDateSql('b.date')}), '{name}', b.customer_name), b.id, ?
         FROM bookings b JOIN ${ANSWERERS} m ON m.hall_id = b.hall_id JOIN users s ON s.id = m.user_id AND s.blocked = 0
         WHERE b.user_id = ? AND (b.group_id IS NULL OR b.group_id = b.id) AND ${which}`,
      )
      .bind(title, text, now, user.id, ...binds);
  const results = await db.batch([
    tellHalls(LEFT, leftText('{name}', 'يوم {date}'), "b.status = 'review'"),
    db
      .prepare(
        `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, created_at)
         SELECT lower(hex(randomblob(16))), ?, ?, 'booking.account_deleted', b.id, 'عربون مستحق الإرجاع', ? FROM bookings b WHERE b.user_id = ? AND b.status = 'review'`,
      )
      .bind(user.id, user.email, now, user.id),
    tellHalls(CANCELLED, cancelledText('{name}', 'يوم {date}', false), "b.status = 'tentative' AND b.expires_at > ?", now),
    // A deposit already sent is flagged for return, and that booking stays with the hall.
    db
      .prepare("UPDATE bookings SET status = 'cancelled', closed_by = 'customer', respond_by = NULL, refund_due = 1 WHERE user_id = ? AND status = 'review' RETURNING id, hall_id, customer_name, date, group_id")
      .bind(user.id),
    // Dates being held are released; whatever is closed with nothing owed goes with the account.
    db
      .prepare(
        `DELETE FROM bookings WHERE user_id = ? AND refund_due = 0 AND status IN ('tentative', 'expired', 'rejected', 'cancelled')
         RETURNING id, hall_id, customer_name, date, status, expires_at, receipt_key, receipt_uploads, group_id`,
      )
      .bind(user.id),
    // What is left with nothing owed is confirmed bookings. Past ones lose the
    // customer's name and number; coming ones, and bookings whose deposit is
    // still owed, keep them: the hall needs them.
    db.prepare("SELECT id, receipt_key, receipt_uploads FROM bookings WHERE user_id = ? AND refund_due = 0 AND date < ?").bind(user.id, today),
    db.prepare(`UPDATE bookings SET ${FORGOTTEN} WHERE user_id = ? AND refund_due = 0 AND date < ?`).bind(user.id, today),
    db.prepare('UPDATE bookings SET user_id = NULL WHERE user_id = ?').bind(user.id),
    db.prepare('UPDATE devices SET user_id = NULL, session_hash = NULL, push_token = NULL WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(user.id), // cascades: sessions, favourites, notices, memberships
    ...halls.flatMap((h) => ifUnstaffed(env, user, h.id)),
  ]);

  type Gone = Pick<BookingRow, 'id' | 'hall_id' | 'customer_name' | 'date' | 'status' | 'expires_at' | 'group_id'> & ReceiptFile;
  const paid = results[3].results as Gone[];
  const removed = results[4].results as Gone[];
  // One push per booking, from its first day.
  const lead = (b: Gone) => !b.group_id || b.group_id === b.id;
  const pushes = [
    ...paid.filter(lead).map((b) => ({ b, title: LEFT, body: leftText(b.customer_name, `يوم ${arDate(b.date)}`) })),
    ...removed
      .filter((b) => lead(b) && b.status === 'tentative' && (b.expires_at ?? 0) > now)
      .map((b) => ({ b, title: CANCELLED, body: cancelledText(b.customer_name, `يوم ${arDate(b.date)}`, false) })),
  ];
  // The notices above are saved for everyone. Each push costs queries, so only the first few are sent.
  for (const p of pushes.slice(0, 8)) {
    await sendPush(env, await staffOf(env, p.b.hall_id), { title: p.title, body: p.body, bookingId: p.b.id });
  }
  // Best effort: the rows these photos belonged to are gone either way.
  await dropReceipts(env, [...removed, ...(results[5].results as ReceiptFile[])]).catch((e) => console.error('receipt clean-up failed', e));
}

/** What the hall says about the deposit while closing a booking. */
export type DepositWord = {
  /** Before confirming: did the money of the receipt come? Left out, it is taken to have come. */
  received?: unknown;
  /** After confirming: the hall chooses to give the deposit back. Left out, it stays with the hall. */
  refund?: unknown;
};

const NEVER_CAME = 'لم يصل العربون إلى حساب الصالة.';
const PROVE_IT = ' إن كنت قد حوّلته فتواصل مع الصالة ومعك الإيصال.';

export async function decide(env: Env, actor: User, askedId: string, decision: unknown, noteRaw: unknown, word: DepositWord = {}): Promise<BookingRow> {
  // The answer is for the whole booking, every day of it.
  const b = await leadOf(env, await getBooking(env, askedId));
  const id = b.id;
  const when = await whenOf(env, b);
  const note = str(noteRaw, 200) || null;
  const hall = await loadHall(env, b.hall_id);
  const wasConfirmed = b.status === 'confirmed';
  const sent = b.receipt_at !== null && !wasConfirmed;
  const missing = sent && word.received === false;
  // Money that came for a booking never confirmed goes back. Once confirmed it stays, unless the hall chooses otherwise.
  const owed = wasConfirmed ? word.refund === true && b.deposit > 0 : sent && !missing;
  const about = missing ? PROVE_IT : owed ? ' سترجّع لك الصالة العربون.' : wasConfirmed && b.deposit > 0 ? ' العربون لا يُرجَع بعد تأكيد الحجز. تواصل مع الصالة لأي استفسار.' : '';
  let sql: string;
  let binds: unknown[];
  let toCustomer: [string, string];
  if (decision === 'confirm') {
    if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن تأكيد هذا الحجز في حالته الحالية.');
    sql = `UPDATE bookings SET status = 'confirmed', confirmed_at = ?, expires_at = NULL, respond_by = NULL WHERE ${ALL_DAYS} AND status IN ('tentative', 'review')`;
    binds = [Date.now(), id, id];
    toCustomer = ['تم تأكيد حجزك', `أكّدت ${hall.hall.name} استلام العربون. موعدكم ${when} محفوظ.`];
  } else if (decision === 'reject') {
    if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن رفض هذا الحجز في حالته الحالية.');
    sql = `UPDATE bookings SET status = 'rejected', closed_by = 'hall', expires_at = NULL, respond_by = NULL, decision_note = ?, refund_due = ?, deposit_missing = ? WHERE ${ALL_DAYS} AND status IN ('tentative', 'review')`;
    binds = [note ?? (missing ? NEVER_CAME : null), owed ? 1 : 0, missing ? 1 : 0, id, id];
    toCustomer = ['لم يُقبل الحجز', sentence(note ?? (missing ? NEVER_CAME : `تعذّر على ${hall.hall.name} قبول الحجز.`)) + about];
  } else if (decision === 'cancel') {
    if (b.status !== 'tentative' && b.status !== 'review' && b.status !== 'confirmed') fail(409, 'STATE', 'هذا الحجز غير نشط.');
    // Only while it is still what was read above: the deposit's fate depends on it.
    sql = `UPDATE bookings SET status = 'cancelled', closed_by = 'hall', expires_at = NULL, respond_by = NULL, decision_note = ?, refund_due = ?, deposit_missing = ? WHERE ${ALL_DAYS} AND status = ?`;
    binds = [note ?? (missing ? NEVER_CAME : null), owed ? 1 : 0, missing ? 1 : 0, id, id, b.status];
    toCustomer = ['أُلغي الحجز من طرف الصالة', sentence(note ?? (missing ? NEVER_CAME : `ألغت ${hall.hall.name} حجز ${when}.`)) + about];
  } else {
    return fail(400, 'BAD_DECISION', 'إجراء غير معروف.');
  }
  const res = await env.DB.prepare(sql).bind(...binds).run();
  if (res.meta.changes < 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  const extra = [audit(env, actor, `booking.${decision}`, id, [note ?? '', missing ? 'لم يصل العربون' : wasConfirmed && b.deposit > 0 ? (owed ? 'يُرجع العربون' : 'لا يُرجع العربون') : ''].filter(Boolean).join(' · '))];
  if (b.user_id) extra.push(notice(env, b.user_id, toCustomer[0], toCustomer[1], id));
  await env.DB.batch(extra);
  await sendPush(env, [b.user_id], { title: toCustomer[0], body: toCustomer[1], bookingId: id });
  return getBooking(env, id);
}

/** A note typed by the hall, closed with a full stop so what follows reads as its own sentence. */
const sentence = (s: string) => (/[.!؟…]$/.test(s) ? s : `${s}.`);

/** The hall gave the deposit back: one it owed, or one it could have kept. */
export async function markRefunded(env: Env, actor: User, askedId: string): Promise<BookingRow> {
  const b = await leadOf(env, await getBooking(env, askedId));
  const id = b.id;
  if (!b.refund_due && !isKept(b)) fail(409, 'STATE', 'لا يوجد عربون يُرجَع لهذا الحجز.');
  const now = Date.now();
  const res = await env.DB
    .prepare(`UPDATE bookings SET refund_due = 0, refunded_at = ? WHERE ${ALL_DAYS} AND refunded_at IS NULL AND (refund_due = 1 OR (status = 'cancelled' AND confirmed_at IS NOT NULL))`)
    .bind(now, id, id)
    .run();
  if (res.meta.changes < 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  const extra = [audit(env, actor, 'booking.refunded', id)];
  if (b.user_id) extra.push(notice(env, b.user_id, 'أُرجع العربون', 'سجّلت الصالة أنها أرجعت لك العربون. تواصل معها إن لم يصلك.', id));
  await env.DB.batch(extra);
  await sendPush(env, [b.user_id], { title: 'أُرجع العربون', body: 'سجّلت الصالة أنها أرجعت لك العربون.', bookingId: id });
  return getBooking(env, id);
}

/** The hall owes nothing: a receipt was sent, but the money never came. Only for a booking it never confirmed. */
export async function markMissing(env: Env, actor: User, askedId: string): Promise<BookingRow> {
  const b = await leadOf(env, await getBooking(env, askedId));
  const id = b.id;
  if (b.confirmed_at) fail(409, 'STATE', 'أكّدت الصالة استلام هذا العربون من قبل.');
  const res = await env.DB
    .prepare(`UPDATE bookings SET refund_due = 0, deposit_missing = 1 WHERE ${ALL_DAYS} AND refund_due = 1 AND confirmed_at IS NULL`)
    .bind(id, id)
    .run();
  if (res.meta.changes < 1) fail(409, 'STATE', 'لا يوجد عربون يُرجَع لهذا الحجز.');
  const [title, body] = ['العربون لم يصل إلى الصالة', `تقول الصالة إن عربون الحجز ${b.code} لم يصل إلى حسابها.${PROVE_IT}`];
  const extra = [audit(env, actor, 'booking.missing', id)];
  if (b.user_id) extra.push(notice(env, b.user_id, title, body, id));
  await env.DB.batch(extra);
  await sendPush(env, [b.user_id], { title, body, bookingId: id });
  return getBooking(env, id);
}

export async function rate(env: Env, user: User, id: string, starsRaw: unknown): Promise<BookingRow> {
  const stars = int(starsRaw, 1, 5);
  const asked = await getBooking(env, id);
  if (asked.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  const b = await leadOf(env, asked);
  id = b.id;
  const today = localClock(Date.now(), env.TIMEZONE).date;
  if (b.status !== 'confirmed' || b.date >= today) fail(409, 'STATE', 'يمكن التقييم بعد انتهاء المناسبة.');
  await env.DB.batch([
    env.DB.prepare('UPDATE bookings SET rating = ? WHERE id = ?').bind(stars, id),
    env.DB
      .prepare('UPDATE halls SET rating_sum = rating_sum + ?, rating_count = rating_count + ? WHERE id = ?')
      .bind(stars - (b.rating ?? 0), b.rating ? 0 : 1, b.hall_id),
  ]);
  return getBooking(env, id);
}

/**
 * Bookings left behind by deleted accounts stop naming their customer once the
 * event is a month past and no deposit is owed. A few per run. Bookings a hall
 * typed in itself (source 'manual') are its own records and are never touched.
 */
async function forgetDetached(env: Env, now: number): Promise<number> {
  const old = (
    await env.DB
      .prepare(
        `SELECT id, receipt_key, receipt_uploads FROM bookings
         WHERE user_id IS NULL AND source = 'app' AND customer_phone != '' AND refund_due = 0 AND date < ? LIMIT 5`,
      )
      .bind(addDays(localClock(now, env.TIMEZONE).date, -30))
      .all<ReceiptFile>()
  ).results;
  if (old.length === 0) return 0;
  // The photo first: if it cannot be deleted, the row stays as it is and comes up again a minute later.
  await dropReceipts(env, old);
  await env.DB.prepare(`UPDATE bookings SET ${FORGOTTEN} WHERE id IN (${old.map(() => '?').join(', ')})`).bind(...old.map((b) => b.id)).run();
  return old.length;
}

/**
 * Runs every minute: closes unpaid holds and requests the hall never
 * answered. Works in small batches because the free plan allows 50 queries per
 * run, shared with the ringing that follows: 6 holds at 3 queries and 3
 * requests at 6, plus the single ones here, leave it its 7. Whatever is left
 * is picked up a minute later. (Availability never depends on this: a lapsed
 * hold stops counting the moment it lapses.)
 */
export async function sweep(env: Env, now = Date.now()): Promise<{ expired: number; unanswered: number; forgotten: number }> {
  const db = env.DB;
  // A booking of several days is found by its first day; its other days share its clock and go with it.
  const FIRST = '(group_id IS NULL OR group_id = id)';
  const lapsed = (
    await db.prepare(`SELECT id, user_id, hall_id, date, group_id FROM bookings WHERE status = 'tentative' AND expires_at <= ? AND ${FIRST} LIMIT 6`).bind(now).all<BookingRow>()
  ).results;
  for (const b of lapsed) {
    const res = await db.prepare(`UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE ${ALL_DAYS} AND status = 'tentative'`).bind(b.id, b.id).run();
    if (res.meta.changes >= 1 && b.user_id) {
      const freed = b.group_id ? 'أيام هذا الحجز' : `يوم ${arDate(b.date)}`;
      await notice(env, b.user_id, 'انتهت مهلة الحجز المبدئي', `لم يصل العربون في الوقت المحدد، فأُتيح ${freed} للحجز من جديد.`, b.id).run();
      await sendPush(env, [b.user_id], { title: 'انتهت مهلة الحجز المبدئي', body: `أُتيح ${freed} للحجز من جديد.`, bookingId: b.id });
    }
  }
  const silent = (
    await db.prepare(`SELECT id, user_id, hall_id, date, customer_name, group_id FROM bookings WHERE status = 'review' AND respond_by <= ? AND ${FIRST} LIMIT 3`).bind(now).all<BookingRow>()
  ).results;
  for (const b of silent) {
    const res = await db
      .prepare(
        `UPDATE bookings SET status = 'cancelled', closed_by = 'system', respond_by = NULL, refund_due = 1, decision_note = 'لم تردّ الصالة خلال المهلة' WHERE ${ALL_DAYS} AND status = 'review'`,
      )
      .bind(b.id, b.id)
      .run();
    if (res.meta.changes < 1) continue;
    const extra = [audit(env, null, 'booking.unanswered', b.id, `hall ${b.hall_id}`)];
    if (b.user_id) extra.push(notice(env, b.user_id, 'أُلغي الحجز: لم تردّ الصالة', 'لم تردّ الصالة على طلبك خلال المهلة. سترجّع لك العربون، وتواصل معها إن تأخرت.', b.id));
    await db.batch(extra);
    await sendPush(env, [b.user_id], { title: 'أُلغي الحجز: لم تردّ الصالة', body: 'سترجّع لك الصالة العربون.', bookingId: b.id });
    await noticeHall(env, b.hall_id, 'أُلغي حجز لعدم الرد', `لم يُردّ على حجز ${b.customer_name} (${b.group_id ? `أيام تبدأ يوم ${arDate(b.date)}` : `يوم ${arDate(b.date)}`}) خلال المهلة فأُلغي. يجب إرجاع العربون للزبون.`, b.id);
  }
  await purgeAuthFlows(env).run();
  // On its own: if the photo storage refuses, the rest of the run and the ringing still happen.
  const forgotten = await forgetDetached(env, now).catch((e) => (console.error('forgetting old bookings failed', e), 0));
  return { expired: lapsed.length, unanswered: silent.length, forgotten };
}

/**
 * Runs every minute: rings the hall's phones again for each request still
 * waiting for an answer. Only inside the hall's working hours, which is also
 * the only time its one-hour clock is running.
 */
export async function ringPending(env: Env, now = Date.now()): Promise<number> {
  const rows = await env.DB
    .prepare(
      `SELECT b.id, b.customer_name, b.date, h.work_from, h.work_to, m.user_id
       FROM bookings b JOIN halls h ON h.id = b.hall_id JOIN ${ANSWERERS} m ON m.hall_id = b.hall_id
       WHERE b.status = 'review' AND b.respond_by > ? AND (b.group_id IS NULL OR b.group_id = b.id) ORDER BY b.respond_by LIMIT 40`,
    )
    .bind(now)
    .all<{ id: string; customer_name: string; date: ISO; work_from: number; work_to: number; user_id: string }>();
  const minutes = localClock(now, env.TIMEZONE).minutes;
  const pending = new Map<string, { name: string; date: ISO; staff: string[] }>();
  for (const r of rows.results) {
    if (!isWorkingTime(minutes, r.work_from, r.work_to)) continue;
    const entry = pending.get(r.id) ?? { name: r.customer_name, date: r.date, staff: [] };
    entry.staff.push(r.user_id);
    pending.set(r.id, entry);
  }
  let rung = 0;
  for (const [id, p] of [...pending].slice(0, 6)) {
    rung += await sendPush(env, p.staff, { title: 'حجز بانتظار ردّك', body: `${p.name} حوّل العربون لحجز يوم ${arDate(p.date)}. اقبل أو ارفض.`, bookingId: id, ring: true });
  }
  return rung;
}

/**
 * The developers correcting a booking from the dashboard: another date or
 * time (only if it is free), the customer's name and number, the price and
 * deposit, a note. The customer and the hall are told what changed.
 */
export async function adminEdit(env: Env, actor: User, id: string, input: Record<string, unknown>): Promise<BookingRow> {
  const now = Date.now();
  const b = await getBooking(env, id);
  const hall = await loadHall(env, b.hall_id, true);
  const set: string[] = [];
  const binds: unknown[] = [];
  const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
  const changes: string[] = [];

  let move: { date: ISO; slot: Slot } | null = null;
  if (input.date !== undefined || input.periodId !== undefined || input.from !== undefined) {
    if (b.status !== 'tentative' && b.status !== 'review' && b.status !== 'confirmed') fail(409, 'STATE', 'لا يُغيَّر موعد حجز مغلق.');
    const date = input.date === undefined ? b.date : input.date;
    if (!isISO(date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
    if ((date as ISO) < localClock(now, env.TIMEZONE).date) fail(400, 'PAST', 'لا يُنقل حجز إلى تاريخ مضى.');
    const slot = resolveSlot(
      hall,
      date as ISO,
      { periodId: input.periodId ?? b.period_id, from: input.from ?? b.start_min, to: input.to ?? b.end_min },
      { id: b.event_type_id, name: b.event_type },
      true,
    );
    move = { date: date as ISO, slot };
    const base = dayNumber(move.date) * 1440;
    put('date', move.date);
    // On its new day the customer is reminded of the rest afresh.
    put('reminded_at', null);
    put('period_id', slot.periodId);
    put('slot_label', slot.label);
    put('start_min', slot.startMin);
    put('end_min', slot.endMin);
    put('start_abs', base + slot.startMin);
    put('end_abs', base + slot.endMin);
    changes.push(`الموعد: ${arDate(move.date)}${slot.label ? ` (${slot.label})` : ''}`);
  }
  if (input.customerName !== undefined) {
    const name = str(input.customerName, 80);
    if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم صاحب الحجز.');
    put('customer_name', name);
  }
  if (input.customerPhone !== undefined) {
    const phone = phoneOf(input.customerPhone);
    if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    put('customer_phone', phone);
  }
  if (input.price !== undefined) {
    const price = int(input.price, 0, 10_000_000, -1);
    if (price < 0) fail(400, 'BAD_INPUT', 'قيمة غير صالحة في «السعر».');
    put('price', price);
    changes.push(`السعر: ${price} د.ل`);
  }
  if (input.deposit !== undefined) {
    const deposit = int(input.deposit, 0, 10_000_000, -1);
    if (deposit < 0) fail(400, 'BAD_INPUT', 'قيمة غير صالحة في «العربون».');
    put('deposit', deposit);
  }
  if (input.note !== undefined) put('decision_note', str(input.note, 200) || null);
  if (set.length === 0) return b;

  const db = env.DB;
  // Like a new booking, a move happens only if nothing live overlaps the new hours, in one statement.
  const free = move
    ? ` AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.hall_id = ? AND b.id <> ? AND b.start_abs < ? AND b.end_abs > ? AND ${LIVE})
        AND NOT EXISTS (SELECT 1 FROM blocks k WHERE k.hall_id = ? AND k.date = ? AND (k.period_id IS NULL OR k.period_id = ?))`
    : '';
  const freeBinds = move
    ? (() => {
        const base = dayNumber(move.date) * 1440;
        return [b.hall_id, b.id, base + move.slot.endMin, base + move.slot.startMin, now, b.hall_id, move.date, move.slot.periodId];
      })()
    : [];
  const res = await db.batch([
    db.prepare(`UPDATE bookings SET ${set.join(', ')} WHERE id = ?${free}`).bind(...binds, b.id, ...freeBinds),
    audit(env, actor, 'booking.admin_edit', b.id, JSON.stringify(input)),
  ]);
  if (res[0].meta.changes !== 1) fail(409, 'SLOT_TAKEN', 'الموعد الجديد غير متاح: فيه حجز آخر أو أغلقته الصالة.');

  if (changes.length) {
    const text = `عدّلت إدارة التطبيق حجز ${b.code} في ${hall.hall.name}. ${changes.join('، ')}.`;
    if (b.user_id) {
      await notice(env, b.user_id, 'تعديل على حجزك', text, b.id).run();
      await sendPush(env, [b.user_id], { title: 'تعديل على حجزك', body: text, bookingId: b.id });
    }
    await noticeHall(env, b.hall_id, 'تعديل على حجز', text, b.id);
  }
  return getBooking(env, id);
}
