import { purgeAuthFlows, type User } from './auth';
import { sendPush } from './push';
import { LIVE, isSpecialDay, loadHall, openToCustomers, openWindow, periodSpan, type HallBundle, type HallRow } from './halls';
import { addDays, addWorkingMinutes, dayNumber, fail, int, isISO, isWorkingTime, localClock, phoneOf, str, uid, type Env, type ISO } from './util';

export const MAX_ACTIVE_HOLDS = 2;
/** New bookings one account may place in a day. Each one rings a hall and may store a photo. */
const MAX_BOOKINGS_PER_DAY = 10;
/** Times a booking's receipt photo may be uploaded, and times its receipt may be sent to the hall. */
export const MAX_RECEIPT_UPLOADS = 5;
const MAX_RECEIPT_SENDS = 5;
const MAX_DAYS_AHEAD = 366;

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
  rating: number | null;
  receipt_uploads: number;
  receipt_sends: number;
};

/** Where a booking's receipt photo is kept: one object per booking, replaced on re-upload. */
export const receiptKey = (bookingId: string) => `receipts/${bookingId}`;

export const bookingOut = (b: BookingRow) => ({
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
    ? { reference: b.receipt_ref, hasImage: !!b.receipt_key, methodId: b.receipt_method, at: b.receipt_at }
    : null,
  decisionNote: b.decision_note,
  refundDue: !!b.refund_due,
  refundedAt: b.refunded_at,
  rating: b.rating,
});

export async function getBooking(env: Env, id: string): Promise<BookingRow> {
  const row = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first<BookingRow>();
  return row ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
}

export function notice(env: Env, userId: string, title: string, body: string, bookingId: string | null, kind: 'info' | 'ring' = 'info') {
  return env.DB
    .prepare('INSERT INTO notices (id, user_id, kind, title, body, booking_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), userId, kind, title, body, bookingId, Date.now());
}

/** Everyone who manages the hall gets the same notice. */
export async function noticeHall(env: Env, hallId: string, title: string, body: string, bookingId: string | null, kind: 'info' | 'ring' = 'info') {
  const members = await env.DB.prepare('SELECT user_id FROM hall_members WHERE hall_id = ?').bind(hallId).all<{ user_id: string }>();
  if (members.results.length === 0) return;
  await env.DB.batch(members.results.map((m) => notice(env, m.user_id, title, body, bookingId, kind)));
  await sendPush(env, members.results.map((m) => m.user_id), { title, body, bookingId, ring: kind === 'ring' });
}

export function audit(env: Env, actorId: string | null, action: string, target: string, detail = '') {
  return env.DB
    .prepare('INSERT INTO audit_log (id, actor_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(uid(), actorId, action, target, detail.slice(0, 500), Date.now());
}

async function newCode(env: Env): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const code = `FR-${10000 + Math.floor(Math.random() * 90000)}`;
    if (!(await env.DB.prepare('SELECT 1 FROM bookings WHERE code = ?').bind(code).first())) return code;
  }
  return `FR-${Date.now().toString().slice(-8)}`;
}

type Slot = { periodId: string | null; label: string; startMin: number; endMin: number; price: number };

/** Turns "this period" or "these hours" into a priced stretch of time, or refuses. */
function resolveSlot(b: HallBundle, date: ISO, input: { periodId?: unknown; from?: unknown; to?: unknown }): Slot {
  const h = b.hall;
  const special = isSpecialDay(h, date);
  if (h.booking_mode === 'hourly') {
    const [open, close] = openWindow(h);
    const from = int(input.from, 0, 2880);
    const to = int(input.to, 0, 2880);
    if (from % 60 !== 0 || to % 60 !== 0) fail(400, 'BAD_HOURS', 'اختر ساعات كاملة.');
    if (from < open || to > close || to <= from) fail(400, 'BAD_HOURS', 'الساعات المختارة خارج أوقات عمل الصالة.');
    const hours = (to - from) / 60;
    if (hours < h.min_hours) fail(400, 'TOO_SHORT', `أقل مدة للحجز في هذه الصالة ${h.min_hours} ساعات.`);
    return { periodId: null, label: '', startMin: from, endMin: to, price: hours * (special ? h.special_hour_price : h.hour_price) };
  }
  const p = b.periods.find((x) => x.id === input.periodId && x.active);
  if (!p) return fail(400, 'BAD_SLOT', 'هذه الفترة غير متوفرة في الصالة.');
  return {
    periodId: p.id,
    label: p.name,
    startMin: p.start_min,
    endMin: p.start_min + periodSpan(p),
    price: special ? p.special_price : p.price,
  };
}

type NewBooking = {
  hallId?: unknown;
  date?: unknown;
  periodId?: unknown;
  from?: unknown;
  to?: unknown;
  eventType?: unknown;
  guests?: unknown;
  customerName?: unknown;
  customerPhone?: unknown;
  notes?: unknown;
};

/**
 * Inserts a booking only if nothing live overlaps its hours. The test and the
 * insert are one statement, and D1 runs writes one at a time, so two people
 * booking the same slot at the same instant cannot both get it.
 */
async function insertIfFree(env: Env, row: Omit<BookingRow, 'closed_by' | 'respond_by' | 'receipt_ref' | 'receipt_key' | 'receipt_method' | 'receipt_at' | 'decision_note' | 'refund_due' | 'refunded_at' | 'rating'>, now: number) {
  const db = env.DB;
  const results = await db.batch([
    // Lapsed holds on this hall stop counting first (and free the unique index).
    db.prepare("UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE hall_id = ? AND status = 'tentative' AND expires_at <= ?").bind(row.hall_id, now),
    db
      .prepare(
        `INSERT INTO bookings (id, code, hall_id, user_id, date, period_id, slot_label, start_min, end_min, start_abs, end_abs,
                               status, event_type, guests, customer_name, customer_phone, notes, price, deposit, source, created_at, expires_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM bookings b WHERE b.hall_id = ? AND b.start_abs < ? AND b.end_abs > ? AND ${LIVE})
           AND NOT EXISTS (SELECT 1 FROM blocks k WHERE k.hall_id = ? AND k.date = ? AND (k.period_id IS NULL OR k.period_id = ?))`,
      )
      .bind(
        row.id, row.code, row.hall_id, row.user_id, row.date, row.period_id, row.slot_label, row.start_min, row.end_min, row.start_abs, row.end_abs,
        row.status, row.event_type, row.guests, row.customer_name, row.customer_phone, row.notes, row.price, row.deposit, row.source, row.created_at, row.expires_at,
        row.hall_id, row.end_abs, row.start_abs, now,
        row.hall_id, row.date, row.period_id,
      ),
  ]);
  if (results[1].meta.changes !== 1) fail(409, 'SLOT_TAKEN', 'هذا الموعد لم يعد متاحاً. اختر موعداً آخر.');
}

export async function createBooking(env: Env, user: User, body: NewBooking): Promise<BookingRow> {
  const now = Date.now();
  const hall = await loadHall(env, str(body.hallId, 60));
  if (!hall.hall.published) fail(404, 'NOT_FOUND', 'هذه الصالة غير متاحة للحجز حالياً.');
  if (!isISO(body.date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
  const date = body.date as ISO;
  const today = localClock(now, env.TIMEZONE).date;
  if (date < today) fail(400, 'PAST', 'لا يمكن الحجز في تاريخ مضى.');
  if (date > addDays(today, MAX_DAYS_AHEAD)) fail(400, 'TOO_FAR', 'يمكن الحجز حتى سنة مقدماً.');

  const name = str(body.customerName, 80);
  const phone = phoneOf(body.customerPhone);
  if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم صاحب الحجز.');
  if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');

  const holds = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'tentative' AND expires_at > ?")
    .bind(user.id, now)
    .first<{ n: number }>();
  if ((holds?.n ?? 0) >= MAX_ACTIVE_HOLDS) {
    fail(409, 'TOO_MANY_HOLDS', `لديك ${holds!.n} حجز مبدئي بانتظار العربون. أكمل أحدها أو ألغه قبل حجز موعد جديد.`);
  }

  const slot = resolveSlot(hall, date, body);
  const base = dayNumber(date) * 1440;
  const id = uid();
  await insertIfFree(
    env,
    {
      id,
      code: await newCode(env),
      hall_id: hall.hall.id,
      user_id: user.id,
      date,
      period_id: slot.periodId,
      slot_label: slot.label,
      start_min: slot.startMin,
      end_min: slot.endMin,
      start_abs: base + slot.startMin,
      end_abs: base + slot.endMin,
      status: 'tentative',
      event_type: str(body.eventType, 40),
      guests: int(body.guests, 0, 100000, 0),
      customer_name: name,
      customer_phone: phone!,
      notes: str(body.notes, 300) || null,
      price: slot.price,
      deposit: hall.hall.deposit,
      source: 'app',
      created_at: now,
      expires_at: now + hall.hall.hold_hours * 3_600_000,
    },
    now,
  );
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET phone = COALESCE(phone, ?) WHERE id = ?').bind(phone, user.id),
    notice(env, user.id, 'تم حفظ حجزك المبدئي', `${hall.hall.name} — حوّل العربون وارفع الإيصال لتأكيد الحجز.`, id),
  ]);
  await noticeHall(env, hall.hall.id, 'حجز مبدئي جديد', `${name} حجز مبدئياً يوم ${date}. بانتظار تحويل العربون.`, id);
  return getBooking(env, id);
}

export async function createManualBooking(env: Env, actor: User, hallId: string, body: Record<string, unknown>): Promise<BookingRow> {
  const now = Date.now();
  const hall = await loadHall(env, hallId);
  if (!isISO(body.date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
  const date = body.date as ISO;
  const name = str(body.customerName, 80);
  const phone = phoneOf(body.customerPhone);
  if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم الزبون.');
  if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح.');
  const confirmed = body.status !== 'tentative';
  const slot = resolveSlot(hall, date, body);
  const base = dayNumber(date) * 1440;
  const id = uid();
  await insertIfFree(
    env,
    {
      id,
      code: await newCode(env),
      hall_id: hallId,
      user_id: null,
      date,
      period_id: slot.periodId,
      slot_label: slot.label,
      start_min: slot.startMin,
      end_min: slot.endMin,
      start_abs: base + slot.startMin,
      end_abs: base + slot.endMin,
      status: confirmed ? 'confirmed' : 'tentative',
      event_type: str(body.eventType, 40),
      guests: int(body.guests, 0, 100000, 0),
      customer_name: name,
      customer_phone: phone!,
      notes: str(body.notes, 300) || null,
      price: slot.price,
      deposit: hall.hall.deposit,
      source: 'manual',
      created_at: now,
      expires_at: confirmed ? null : now + hall.hall.hold_hours * 3_600_000,
    },
    now,
  );
  await audit(env, actor.id, 'booking.manual', id, `${hall.hall.name} ${date}`).run();
  return getBooking(env, id);
}

/** The customer says the deposit was sent. From here the hall's phone rings until it answers. */
export async function submitReceipt(env: Env, user: User, id: string, body: Record<string, unknown>): Promise<BookingRow> {
  const now = Date.now();
  const b = await getBooking(env, id);
  if (b.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  if (b.status === 'tentative' && b.expires_at !== null && b.expires_at <= now) {
    await env.DB.prepare("UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE id = ? AND status = 'tentative'").bind(id).run();
    fail(409, 'EXPIRED', 'انتهت مهلة هذا الحجز المبدئي. احجز الموعد من جديد إن كان ما زال متاحاً.');
  }
  if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن إرسال إيصال لهذا الحجز.');
  const reference = str(body.reference, 60);
  const imageKey = str(body.imageKey, 200);
  if (imageKey && !imageKey.startsWith(`receipts/${id}/`)) fail(400, 'BAD_IMAGE', 'صورة الإيصال غير صالحة.');
  const key = imageKey || b.receipt_key;
  if (!reference && !key) fail(400, 'EMPTY', 'أدخل رقم الحوالة أو أرفق صورة الإيصال.');

  const hall = await loadHall(env, b.hall_id);
  const respondBy = addWorkingMinutes(now, hall.hall.respond_minutes, hall.hall.work_from, hall.hall.work_to, env.TIMEZONE);
  const res = await env.DB
    .prepare(
      `UPDATE bookings SET status = 'review', expires_at = NULL, respond_by = ?, receipt_ref = ?, receipt_key = ?, receipt_method = ?, receipt_at = ?
       WHERE id = ? AND status IN ('tentative', 'review')`,
    )
    .bind(respondBy, reference || null, key, str(body.methodId, 60) || null, now, id)
    .run();
  if (res.meta.changes !== 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  await notice(env, user.id, 'وصلنا إيصالك', 'أرسلنا الإيصال إلى الصالة. سيصلك إشعار عند ردّها.', id).run();
  await noticeHall(env, b.hall_id, 'إيصال عربون بانتظار ردّك', `${b.customer_name} حوّل العربون لحجز يوم ${b.date}. اقبل الحجز أو ارفضه.`, id, 'ring');
  return getBooking(env, id);
}

export async function cancelByCustomer(env: Env, user: User, id: string): Promise<BookingRow> {
  const b = await getBooking(env, id);
  if (b.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  if (b.status === 'confirmed') fail(409, 'CONFIRMED', 'الحجز المؤكد يُلغى بالتواصل مع الصالة مباشرة، وفق سياسة الإلغاء.');
  if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'هذا الحجز غير نشط.');
  // A deposit already sent has to come back.
  const paid = b.status === 'review' ? 1 : 0;
  const res = await env.DB
    .prepare("UPDATE bookings SET status = 'cancelled', closed_by = 'customer', expires_at = NULL, respond_by = NULL, refund_due = ? WHERE id = ? AND status IN ('tentative', 'review')")
    .bind(paid, id)
    .run();
  if (res.meta.changes !== 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  await noticeHall(env, b.hall_id, 'ألغى الزبون الحجز', paid ? `${b.customer_name} ألغى حجز يوم ${b.date} بعد تحويل العربون. يجب إرجاع العربون له.` : `${b.customer_name} ألغى حجز يوم ${b.date}.`, id);
  return getBooking(env, id);
}

export async function decide(env: Env, actor: User, id: string, decision: unknown, noteRaw: unknown): Promise<BookingRow> {
  const b = await getBooking(env, id);
  const note = str(noteRaw, 200) || null;
  const hall = await loadHall(env, b.hall_id);
  const sent = b.receipt_at !== null;
  let sql: string;
  let binds: unknown[];
  let toCustomer: [string, string];
  if (decision === 'confirm') {
    if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن تأكيد هذا الحجز في حالته الحالية.');
    sql = "UPDATE bookings SET status = 'confirmed', expires_at = NULL, respond_by = NULL WHERE id = ? AND status IN ('tentative', 'review')";
    binds = [id];
    toCustomer = ['تم تأكيد حجزك', `أكّدت ${hall.hall.name} استلام العربون. موعدكم ${b.date} محفوظ.`];
  } else if (decision === 'reject') {
    if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن رفض هذا الحجز في حالته الحالية.');
    sql = "UPDATE bookings SET status = 'rejected', closed_by = 'hall', expires_at = NULL, respond_by = NULL, decision_note = ?, refund_due = ? WHERE id = ? AND status IN ('tentative', 'review')";
    binds = [note, sent ? 1 : 0, id];
    toCustomer = ['لم يُقبل الحجز', (note ?? `تعذّر على ${hall.hall.name} قبول الحجز.`) + (sent ? ' سترجّع لك الصالة العربون.' : '')];
  } else if (decision === 'cancel') {
    if (b.status !== 'tentative' && b.status !== 'review' && b.status !== 'confirmed') fail(409, 'STATE', 'هذا الحجز غير نشط.');
    const owed = b.source === 'app' && (sent || b.status === 'confirmed') ? 1 : 0;
    sql = "UPDATE bookings SET status = 'cancelled', closed_by = 'hall', expires_at = NULL, respond_by = NULL, decision_note = ?, refund_due = ? WHERE id = ? AND status IN ('tentative', 'review', 'confirmed')";
    binds = [note, owed, id];
    toCustomer = ['أُلغي الحجز من طرف الصالة', (note ?? `ألغت ${hall.hall.name} حجز يوم ${b.date}.`) + (owed ? ' سترجّع لك الصالة العربون.' : '')];
  } else {
    return fail(400, 'BAD_DECISION', 'إجراء غير معروف.');
  }
  const res = await env.DB.prepare(sql).bind(...binds).run();
  if (res.meta.changes !== 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  const extra = [audit(env, actor.id, `booking.${decision}`, id, note ?? '')];
  if (b.user_id) extra.push(notice(env, b.user_id, toCustomer[0], toCustomer[1], id));
  await env.DB.batch(extra);
  await sendPush(env, [b.user_id], { title: toCustomer[0], body: toCustomer[1], bookingId: id });
  return getBooking(env, id);
}

export async function markRefunded(env: Env, actor: User, id: string): Promise<BookingRow> {
  const b = await getBooking(env, id);
  if (!b.refund_due) fail(409, 'STATE', 'لا يوجد عربون مستحق الإرجاع لهذا الحجز.');
  const now = Date.now();
  await env.DB.prepare('UPDATE bookings SET refund_due = 0, refunded_at = ? WHERE id = ?').bind(now, id).run();
  const extra = [audit(env, actor.id, 'booking.refunded', id)];
  if (b.user_id) extra.push(notice(env, b.user_id, 'أُرجع العربون', 'سجّلت الصالة أنها أرجعت لك العربون. تواصل معها إن لم يصلك.', id));
  await env.DB.batch(extra);
  await sendPush(env, [b.user_id], { title: 'أُرجع العربون', body: 'سجّلت الصالة أنها أرجعت لك العربون.', bookingId: id });
  return getBooking(env, id);
}

export async function rate(env: Env, user: User, id: string, starsRaw: unknown): Promise<BookingRow> {
  const stars = int(starsRaw, 1, 5);
  const b = await getBooking(env, id);
  if (b.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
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
 * Runs every minute: closes unpaid holds and requests the hall never
 * answered. Works in small batches because the free plan allows 50 queries per
 * run; whatever is left is picked up a minute later. (Availability never
 * depends on this: a lapsed hold stops counting the moment it lapses.)
 */
export async function sweep(env: Env, now = Date.now()): Promise<{ expired: number; unanswered: number }> {
  const db = env.DB;
  const lapsed = (await db.prepare("SELECT id, user_id, hall_id, date FROM bookings WHERE status = 'tentative' AND expires_at <= ? LIMIT 8").bind(now).all<BookingRow>()).results;
  for (const b of lapsed) {
    const res = await db.prepare("UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE id = ? AND status = 'tentative'").bind(b.id).run();
    if (res.meta.changes === 1 && b.user_id) {
      await notice(env, b.user_id, 'انتهت مهلة الحجز المبدئي', `لم يصل العربون في الوقت المحدد، فأُتيح يوم ${b.date} للحجز من جديد.`, b.id).run();
      await sendPush(env, [b.user_id], { title: 'انتهت مهلة الحجز المبدئي', body: `أُتيح يوم ${b.date} للحجز من جديد.`, bookingId: b.id });
    }
  }
  const silent = (await db.prepare("SELECT id, user_id, hall_id, date, customer_name FROM bookings WHERE status = 'review' AND respond_by <= ? LIMIT 5").bind(now).all<BookingRow>()).results;
  for (const b of silent) {
    const res = await db
      .prepare("UPDATE bookings SET status = 'cancelled', closed_by = 'system', respond_by = NULL, refund_due = 1, decision_note = 'لم تردّ الصالة خلال المهلة' WHERE id = ? AND status = 'review'")
      .bind(b.id)
      .run();
    if (res.meta.changes !== 1) continue;
    const extra = [audit(env, null, 'booking.unanswered', b.id, `hall ${b.hall_id}`)];
    if (b.user_id) extra.push(notice(env, b.user_id, 'أُلغي الحجز: لم تردّ الصالة', 'لم تردّ الصالة على طلبك خلال المهلة. سترجّع لك العربون، وتواصل معها إن تأخرت.', b.id));
    await db.batch(extra);
    await sendPush(env, [b.user_id], { title: 'أُلغي الحجز: لم تردّ الصالة', body: 'سترجّع لك الصالة العربون.', bookingId: b.id });
    await noticeHall(env, b.hall_id, 'أُلغي حجز لعدم الرد', `لم يُردّ على حجز ${b.customer_name} ليوم ${b.date} خلال المهلة فأُلغي. يجب إرجاع العربون للزبون.`, b.id);
  }
  await purgeAuthFlows(env).run();
  return { expired: lapsed.length, unanswered: silent.length };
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
       FROM bookings b JOIN halls h ON h.id = b.hall_id JOIN hall_members m ON m.hall_id = b.hall_id
       WHERE b.status = 'review' AND b.respond_by > ? ORDER BY b.respond_by LIMIT 40`,
    )
    .bind(now)
    .all<{ id: string; customer_name: string; date: ISO; work_from: number; work_to: number; user_id: string }>();
  const minutes = localClock(now, env.TIMEZONE).minutes;
  const pending = new Map<string, { name: string; date: ISO; staff: string[] }>();
  for (const r of rows.results) {
    const open = r.work_to <= r.work_from || (minutes >= r.work_from && minutes < r.work_to);
    if (!open) continue;
    const entry = pending.get(r.id) ?? { name: r.customer_name, date: r.date, staff: [] };
    entry.staff.push(r.user_id);
    pending.set(r.id, entry);
  }
  let rung = 0;
  for (const [id, p] of [...pending].slice(0, 6)) {
    rung += await sendPush(env, p.staff, { title: 'حجز بانتظار ردّك', body: `${p.name} حوّل العربون لحجز يوم ${p.date}. اقبل أو ارفض.`, bookingId: id, ring: true });
  }
  return rung;
}
