import { purgeAuthFlows, type User } from './auth';
import { sendPush } from './push';
import { LIVE, isSpecialDay, loadHall, openToCustomers, openWindow, periodSpan, type HallBundle, type HallRow } from './halls';
import { addDays, addWorkingMinutes, arDate, arDateSql, dayNumber, fail, int, isISO, isWorkingTime, localClock, phoneOf, str, uid, type Env, type ISO } from './util';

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
  /** The media type of the stored receipt file; null for photos sent before PDFs were taken. */
  receipt_file: string | null;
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

/** The accounts that answer for a hall: its members, without the blocked ones. */
export async function staffOf(env: Env, hallId: string): Promise<string[]> {
  const rows = await env.DB
    .prepare('SELECT m.user_id FROM hall_members m JOIN users u ON u.id = m.user_id WHERE m.hall_id = ? AND u.blocked = 0')
    .bind(hallId)
    .all<{ user_id: string }>();
  return rows.results.map((r) => r.user_id);
}

/** Everyone who manages the hall gets the same notice. */
export async function noticeHall(env: Env, hallId: string, title: string, body: string, bookingId: string | null, kind: 'info' | 'ring' = 'info') {
  const staff = await staffOf(env, hallId);
  if (staff.length === 0) return;
  await env.DB.batch(staff.map((id) => notice(env, id, title, body, bookingId, kind)));
  await sendPush(env, staff, { title, body, bookingId, ring: kind === 'ring' });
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
type Actor = Pick<User, 'id' | 'email'> | null;

/** The e-mail is written down with the row: a later rename or a deleted account cannot blur who it was. */
export function audit(env: Env, actor: Actor, action: string, target: string, detail = '') {
  return env.DB
    .prepare('INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), actor?.id ?? null, actor?.email ?? null, action, target, detail.slice(0, 500), Date.now());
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
async function insertIfFree(env: Env, row: Omit<BookingRow, 'closed_by' | 'respond_by' | 'receipt_ref' | 'receipt_key' | 'receipt_method' | 'receipt_at' | 'decision_note' | 'refund_due' | 'refunded_at' | 'rating' | 'receipt_uploads' | 'receipt_sends' | 'receipt_file'>, now: number) {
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
  // An account that manages a hall works the hall's side of the app only.
  const manages = await env.DB.prepare('SELECT 1 AS m FROM hall_members WHERE user_id = ? LIMIT 1').bind(user.id).first();
  if (manages) fail(403, 'OWNER_ACCOUNT', 'حسابات أصحاب الصالات لا تحجز كزبائن. للحجز سجّل الخروج وادخل بحساب آخر.');
  const hall = await loadHall(env, str(body.hallId, 60));
  if (!(await takesDeposits(env, hall.hall))) fail(404, 'NOT_FOUND', 'هذه الصالة غير متاحة للحجز حالياً.');
  if (!isISO(body.date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
  const date = body.date as ISO;
  const today = localClock(now, env.TIMEZONE).date;
  if (date < today) fail(400, 'PAST', 'لا يمكن الحجز في تاريخ مضى.');
  if (date > addDays(today, MAX_DAYS_AHEAD)) fail(400, 'TOO_FAR', 'يمكن الحجز حتى سنة مقدماً.');

  const name = str(body.customerName, 80);
  const phone = phoneOf(body.customerPhone);
  if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم صاحب الحجز.');
  if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');

  const mine = await env.DB
    .prepare("SELECT COALESCE(SUM(status = 'tentative' AND expires_at > ?), 0) AS holds, COALESCE(SUM(created_at > ?), 0) AS today FROM bookings WHERE user_id = ?")
    .bind(now, now - 86_400_000, user.id)
    .first<{ holds: number; today: number }>();
  if (mine!.holds >= MAX_ACTIVE_HOLDS) {
    fail(409, 'TOO_MANY_HOLDS', `لديك ${mine!.holds} حجز مبدئي بانتظار العربون. أكمل أحدها أو ألغه قبل حجز موعد جديد.`);
  }
  // Booking and cancelling in a loop would ring halls and fill the photo storage without end.
  if (mine!.today >= MAX_BOOKINGS_PER_DAY) {
    fail(429, 'TOO_MANY', `حجزت ${MAX_BOOKINGS_PER_DAY} مواعيد خلال يوم واحد، وهو الحد الأقصى. حاول غداً.`);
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
      // Never more than the rent itself: a short hourly booking can cost less than the hall's deposit.
      deposit: Math.min(hall.hall.deposit, slot.price),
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
  await noticeHall(env, hall.hall.id, 'حجز مبدئي جديد', `${name} حجز مبدئياً يوم ${arDate(date)}. بانتظار تحويل العربون.`, id);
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
      // Never more than the rent itself: a short hourly booking can cost less than the hall's deposit.
      deposit: Math.min(hall.hall.deposit, slot.price),
      source: 'manual',
      created_at: now,
      expires_at: confirmed ? null : now + hall.hall.hold_hours * 3_600_000,
    },
    now,
  );
  await audit(env, actor, 'booking.manual', id, `${hall.hall.name} ${date}`).run();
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
  const receipt = [reference || null, key, str(body.methodId, 60) || null, now];
  const res = first
    ? await env.DB
        .prepare(
          `UPDATE bookings SET status = 'review', expires_at = NULL, respond_by = ?, receipt_ref = ?, receipt_key = ?, receipt_method = ?, receipt_at = ?,
                  receipt_sends = receipt_sends + 1 WHERE id = ? AND status = 'tentative'`,
        )
        .bind(addWorkingMinutes(now, hall.hall.respond_minutes, hall.hall.work_from, hall.hall.work_to, env.TIMEZONE), ...receipt, id)
        .run()
    : // A correction. The hall's time to answer keeps running from the first receipt: sending again buys no delay.
      await env.DB
        .prepare(
          `UPDATE bookings SET receipt_ref = ?, receipt_key = ?, receipt_method = ?, receipt_at = ?, receipt_sends = receipt_sends + 1
           WHERE id = ? AND status = 'review' AND receipt_sends < ?`,
        )
        .bind(...receipt, id, MAX_RECEIPT_SENDS)
        .run();
  if (res.meta.changes !== 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  if (first) {
    await notice(env, user.id, 'وصلنا إيصالك', 'أرسلنا الإيصال إلى الصالة. سيصلك إشعار عند ردّها.', id).run();
    await noticeHall(env, b.hall_id, 'إيصال عربون بانتظار ردّك', `${b.customer_name} حوّل العربون لحجز يوم ${arDate(b.date)}. اقبل الحجز أو ارفضه.`, id, 'ring');
  } else {
    // An ordinary notice: the phones already rang for this request, and keep ringing until it is answered.
    await noticeHall(env, b.hall_id, 'صحّح الزبون إيصال العربون', `${b.customer_name} عدّل إيصال حجز يوم ${arDate(b.date)}. راجعه قبل أن تقبل الحجز أو ترفضه.`, id);
  }
  return getBooking(env, id);
}

const CANCELLED = 'ألغى الزبون الحجز';
/** What the hall is told when a customer backs out. A deposit already sent has to come back. */
const cancelledText = (name: string, date: string, paid: boolean) =>
  paid ? `${name} ألغى حجز يوم ${date} بعد تحويل العربون. يجب إرجاع العربون له.` : `${name} ألغى حجز يوم ${date}.`;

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
  await noticeHall(env, b.hall_id, CANCELLED, cancelledText(b.customer_name, arDate(b.date), !!paid), id);
  return getBooking(env, id);
}

const LEFT = 'حذف الزبون حسابه: عربون يجب إرجاعه';
const leftText = (name: string, date: string) =>
  `${name} حذف حسابه بعد أن حوّل عربون حجز يوم ${date}، فأُلغي الحجز. يجب إرجاع العربون له، ورقم هاتفه محفوظ في الحجز.`;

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
         FROM bookings b JOIN hall_members m ON m.hall_id = b.hall_id JOIN users s ON s.id = m.user_id AND s.blocked = 0
         WHERE b.user_id = ? AND ${which}`,
      )
      .bind(title, text, now, user.id, ...binds);
  const results = await db.batch([
    tellHalls(LEFT, leftText('{name}', '{date}'), "b.status = 'review'"),
    db
      .prepare(
        `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail, created_at)
         SELECT lower(hex(randomblob(16))), ?, ?, 'booking.account_deleted', b.id, 'عربون مستحق الإرجاع', ? FROM bookings b WHERE b.user_id = ? AND b.status = 'review'`,
      )
      .bind(user.id, user.email, now, user.id),
    tellHalls(CANCELLED, cancelledText('{name}', '{date}', false), "b.status = 'tentative' AND b.expires_at > ?", now),
    // A deposit already sent is flagged for return, and that booking stays with the hall.
    db
      .prepare("UPDATE bookings SET status = 'cancelled', closed_by = 'customer', respond_by = NULL, refund_due = 1 WHERE user_id = ? AND status = 'review' RETURNING id, hall_id, customer_name, date")
      .bind(user.id),
    // Dates being held are released; whatever is closed with nothing owed goes with the account.
    db
      .prepare(
        `DELETE FROM bookings WHERE user_id = ? AND refund_due = 0 AND status IN ('tentative', 'expired', 'rejected', 'cancelled')
         RETURNING id, hall_id, customer_name, date, status, expires_at, receipt_key, receipt_uploads`,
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

  type Gone = Pick<BookingRow, 'id' | 'hall_id' | 'customer_name' | 'date' | 'status' | 'expires_at'> & ReceiptFile;
  const paid = results[3].results as Gone[];
  const removed = results[4].results as Gone[];
  const pushes = [
    ...paid.map((b) => ({ b, title: LEFT, body: leftText(b.customer_name, arDate(b.date)) })),
    ...removed
      .filter((b) => b.status === 'tentative' && (b.expires_at ?? 0) > now)
      .map((b) => ({ b, title: CANCELLED, body: cancelledText(b.customer_name, arDate(b.date), false) })),
  ];
  // The notices above are saved for everyone. Each push costs queries, so only the first few are sent.
  for (const p of pushes.slice(0, 8)) {
    await sendPush(env, await staffOf(env, p.b.hall_id), { title: p.title, body: p.body, bookingId: p.b.id });
  }
  // Best effort: the rows these photos belonged to are gone either way.
  await dropReceipts(env, [...removed, ...(results[5].results as ReceiptFile[])]).catch((e) => console.error('receipt clean-up failed', e));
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
    toCustomer = ['تم تأكيد حجزك', `أكّدت ${hall.hall.name} استلام العربون. موعدكم يوم ${arDate(b.date)} محفوظ.`];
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
    toCustomer = ['أُلغي الحجز من طرف الصالة', (note ?? `ألغت ${hall.hall.name} حجز يوم ${arDate(b.date)}.`) + (owed ? ' سترجّع لك الصالة العربون.' : '')];
  } else {
    return fail(400, 'BAD_DECISION', 'إجراء غير معروف.');
  }
  const res = await env.DB.prepare(sql).bind(...binds).run();
  if (res.meta.changes !== 1) fail(409, 'STATE', 'تغيّرت حالة الحجز. حدّث الصفحة.');
  const extra = [audit(env, actor, `booking.${decision}`, id, note ?? '')];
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
  const extra = [audit(env, actor, 'booking.refunded', id)];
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
  const lapsed = (await db.prepare("SELECT id, user_id, hall_id, date FROM bookings WHERE status = 'tentative' AND expires_at <= ? LIMIT 6").bind(now).all<BookingRow>()).results;
  for (const b of lapsed) {
    const res = await db.prepare("UPDATE bookings SET status = 'expired', closed_by = 'system' WHERE id = ? AND status = 'tentative'").bind(b.id).run();
    if (res.meta.changes === 1 && b.user_id) {
      await notice(env, b.user_id, 'انتهت مهلة الحجز المبدئي', `لم يصل العربون في الوقت المحدد، فأُتيح يوم ${arDate(b.date)} للحجز من جديد.`, b.id).run();
      await sendPush(env, [b.user_id], { title: 'انتهت مهلة الحجز المبدئي', body: `أُتيح يوم ${arDate(b.date)} للحجز من جديد.`, bookingId: b.id });
    }
  }
  const silent = (await db.prepare("SELECT id, user_id, hall_id, date, customer_name FROM bookings WHERE status = 'review' AND respond_by <= ? LIMIT 3").bind(now).all<BookingRow>()).results;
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
    await noticeHall(env, b.hall_id, 'أُلغي حجز لعدم الرد', `لم يُردّ على حجز ${b.customer_name} ليوم ${arDate(b.date)} خلال المهلة فأُلغي. يجب إرجاع العربون للزبون.`, b.id);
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
       FROM bookings b JOIN halls h ON h.id = b.hall_id JOIN hall_members m ON m.hall_id = b.hall_id
       WHERE b.status = 'review' AND b.respond_by > ? ORDER BY b.respond_by LIMIT 40`,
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
    const slot = resolveSlot(hall, date as ISO, {
      periodId: input.periodId ?? b.period_id,
      from: input.from ?? b.start_min,
      to: input.to ?? b.end_min,
    });
    move = { date: date as ISO, slot };
    const base = dayNumber(move.date) * 1440;
    put('date', move.date);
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
