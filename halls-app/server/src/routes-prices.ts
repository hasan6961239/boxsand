import { body, member, type App } from './app';
import { hallIdsOf, requireHallAccess } from './auth';
import { audit, bookingFull, createBooking, daysOf, guestsKindOf, notice, noticeHall, resolveSlot, takesDeposits, type NewBooking } from './bookings';
import { allowedFeatures, firstForCustomers, loadHall, type HallBundle } from './halls';
import { sendPush } from './push';
import { addDays, arDate, dayNumber, fail, int, localClock, num, phoneOf, str, uid, type Env, type ISO } from './util';

/*
 * An occasion the hall has no price for. The customer says what it is and
 * asks; the hall answers with a price, or declines; the customer books at that
 * price. Nothing is held in between: the first to book takes the time.
 */

const MAX_WAITING = 5;
const MAX_PER_DAY = 10;
/** How long a price stands after the hall gave it. */
const PRICE_DAYS = 7;
const MAX_PRICE = 10_000_000;

type RequestRow = {
  id: string;
  hall_id: string;
  user_id: string;
  date: ISO;
  period_id: string | null;
  from_min: number | null;
  to_min: number | null;
  slot_label: string;
  start_min: number;
  end_min: number;
  event_name: string;
  guests: number;
  guests_kind: '' | 'men' | 'women';
  customer_name: string;
  customer_phone: string;
  notes: string | null;
  status: 'pending' | 'priced' | 'declined' | 'booked' | 'cancelled';
  price: number | null;
  answer_note: string;
  answered_by: string;
  answered_at: number | null;
  booking_id: string | null;
  created_at: number;
  hall_name?: string;
  deposit?: number;
};

/** Open until the day before its date (the last on which customers book), or until its price has stood long enough. */
const isOver = (r: RequestRow, today: ISO, now: number) =>
  (r.status === 'pending' || r.status === 'priced') && (r.date < firstForCustomers(today) || (r.status === 'priced' && (r.answered_at ?? 0) < now - PRICE_DAYS * 86_400_000));

/** When the price stops standing: after its days, or with the last day on which its date can be booked. */
const priceUntil = (r: RequestRow, now: number, timeZone: string) =>
  Math.min((r.answered_at ?? 0) + PRICE_DAYS * 86_400_000, dayNumber(r.date) * 86_400_000 - localClock(now, timeZone).offsetMs);

const out = (r: RequestRow, env: Env, now: number, today = localClock(now, env.TIMEZONE).date) => ({
  id: r.id,
  hallId: r.hall_id,
  hallName: r.hall_name ?? '',
  date: r.date,
  slotLabel: r.slot_label,
  from: r.start_min,
  to: r.end_min,
  eventName: r.event_name,
  guests: r.guests,
  guestsKind: r.guests_kind || null,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  notes: r.notes,
  status: isOver(r, today, now) ? ('expired' as const) : r.status,
  price: r.price,
  /** The least deposit at that price. */
  minDeposit: r.price === null ? null : Math.min(r.deposit ?? 0, r.price),
  note: r.answer_note,
  answeredAt: r.answered_at,
  /** The price stands until then. */
  priceUntil: r.status === 'priced' && r.answered_at ? priceUntil(r, now, env.TIMEZONE) : null,
  bookingId: r.booking_id,
  createdAt: r.created_at,
});

const SELECT = 'SELECT r.*, h.name AS hall_name, h.deposit AS deposit FROM price_requests r JOIN halls h ON h.id = r.hall_id';
const load = (env: Env, id: string) => env.DB.prepare(`${SELECT} WHERE r.id = ?`).bind(id).first<RequestRow>();
const slotOf = (r: Pick<RequestRow, 'period_id' | 'from_min' | 'to_min'>) => (r.period_id ? { periodId: r.period_id } : { from: r.from_min, to: r.to_min });

function askOn(hall: HallBundle) {
  if (!allowedFeatures(hall.hall).askPrice) fail(403, 'NOT_ALLOWED', 'هذه الصالة لا تستقبل طلبات السعر من التطبيق. تواصل معها مباشرة.');
}

export function pricesRoutes(app: App) {
  /* ── the customer ── */

  app.post('/api/price-requests', async (c) => {
    const user = member(c);
    const b = (await body(c)) as NewBooking & { eventName?: unknown };
    const env = c.env;
    const now = Date.now();
    if (user.provider === 'staff' || (await hallIdsOf(env, user.id)).length) fail(403, 'OWNER_ACCOUNT', 'حسابات الصالات لا تحجز كزبائن. للحجز سجّل الخروج وادخل بحساب آخر.');
    const hall = await loadHall(env, str(b.hallId, 60));
    if (!(await takesDeposits(env, hall.hall))) fail(404, 'NOT_FOUND', 'هذه الصالة غير متاحة للحجز حالياً.');
    askOn(hall);
    const eventName = str(b.eventName, 40);
    if (eventName.length < 3) fail(400, 'BAD_EVENT', 'اكتب نوع المناسبة، مثل: حفل تكريم.');
    const name = str(b.customerName, 80);
    const phone = phoneOf(b.customerPhone);
    if (name.length < 3) fail(400, 'BAD_NAME', 'اكتب اسم صاحب الحجز.');
    if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    // The same checks a booking gets: a day still to come, and a time the hall sells.
    const [{ date }] = daysOf(hall, { ...b, days: undefined, eventTypeId: undefined, eventType: eventName }, localClock(now, env.TIMEZONE).date);
    const slot = resolveSlot(hall, date, b, { id: null, name: eventName });
    const start = dayNumber(date) * 1440;
    const [taken, mine] = await env.DB.batch([
      env.DB
        .prepare(
          `SELECT 1 AS x FROM bookings WHERE hall_id = ?1 AND start_abs < ?3 AND end_abs > ?2 AND (status IN ('review', 'confirmed') OR (status = 'tentative' AND expires_at > ?4))
           UNION SELECT 1 FROM blocks WHERE hall_id = ?1 AND date = ?5 AND (period_id IS NULL OR period_id = ?6) LIMIT 1`,
        )
        .bind(hall.hall.id, start + slot.startMin, start + slot.endMin, now, date, slot.periodId),
      env.DB
        .prepare("SELECT SUM(status = 'pending' AND date >= ?2) AS waiting, SUM(created_at > ?3) AS today FROM price_requests WHERE user_id = ?1")
        .bind(user.id, localClock(now, env.TIMEZONE).date, now - 86_400_000),
    ]);
    if (taken.results.length) fail(409, 'SLOT_TAKEN', 'هذا الموعد لم يعد متاحاً. اختر موعداً آخر.');
    const count = mine.results[0] as { waiting: number | null; today: number | null };
    if ((count.waiting ?? 0) >= MAX_WAITING) fail(429, 'TOO_MANY', `لديك ${MAX_WAITING} طلبات سعر بانتظار الردّ. انتظر ردّ الصالات أو ألغِ أحدها.`);
    if ((count.today ?? 0) >= MAX_PER_DAY) fail(429, 'TOO_MANY', 'أرسلت طلبات كثيرة اليوم. حاول غداً.');

    const id = uid();
    await env.DB
      .prepare(
        `INSERT INTO price_requests (id, hall_id, user_id, date, period_id, from_min, to_min, slot_label, start_min, end_min, event_name, guests, guests_kind,
                                     customer_name, customer_phone, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id, hall.hall.id, user.id, date, slot.periodId, slot.periodId ? null : slot.startMin, slot.periodId ? null : slot.endMin, slot.label, slot.startMin, slot.endMin,
        eventName, int(b.guests, 0, 100000, 0), guestsKindOf(hall.hall, b.guestsKind), name, phone, str(b.notes, 300) || null, now,
      )
      .run();
    await noticeHall(env, hall.hall.id, 'طلب سعر جديد', `${name} يسأل عن سعر «${eventName}» يوم ${arDate(date)}. حدّد السعر ليكمل الحجز.`, null, 'info', id);
    return c.json(out((await load(env, id))!, env, now));
  });

  app.get('/api/price-requests', async (c) => {
    const user = member(c);
    const now = Date.now();
    const rows = await c.env.DB.prepare(`${SELECT} WHERE r.user_id = ? AND r.status != 'cancelled' ORDER BY r.created_at DESC LIMIT 40`).bind(user.id).all<RequestRow>();
    return c.json(rows.results.map((r) => out(r, c.env, now)));
  });

  /** One's own request, by its id; the hall's own people may open it too. */
  app.get('/api/price-requests/:id', async (c) => {
    const user = member(c);
    const now = Date.now();
    const r = (await load(c.env, c.req.param('id'))) ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الطلب.');
    if (r.user_id !== user.id) await requireHallAccess(c.env, user, r.hall_id, 'bookings');
    return c.json(out(r, c.env, now));
  });

  /** Books at the price the hall gave, with the deposit the customer chose. */
  app.post('/api/price-requests/:id/book', async (c) => {
    const user = member(c);
    const now = Date.now();
    const r = (await load(c.env, c.req.param('id'))) ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الطلب.');
    if (r.user_id !== user.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الطلب.');
    if (isOver(r, localClock(now, c.env.TIMEZONE).date, now)) fail(409, 'EXPIRED', 'انتهت صلاحية هذا السعر. أرسل طلباً جديداً.');
    if (r.status !== 'priced' || r.price === null) fail(409, 'STATE', r.status === 'booked' ? 'حُجز هذا الطلب من قبل. تجده في «حجوزاتي».' : 'لم تحدّد الصالة السعر بعد.');
    const b = await createBooking(
      c.env,
      user,
      {
        hallId: r.hall_id, date: r.date, ...slotOf(r), eventType: r.event_name, guests: r.guests, guestsKind: r.guests_kind,
        customerName: r.customer_name, customerPhone: r.customer_phone, notes: r.notes ?? undefined, deposit: (await body(c)).deposit,
      },
      r.price,
    );
    await c.env.DB.prepare("UPDATE price_requests SET status = 'booked', booking_id = ? WHERE id = ?").bind(b.id, r.id).run();
    return c.json(await bookingFull(c.env, b));
  });

  app.post('/api/price-requests/:id/cancel', async (c) => {
    const user = member(c);
    const res = await c.env.DB.prepare("UPDATE price_requests SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status IN ('pending', 'priced', 'declined')").bind(c.req.param('id'), user.id).run();
    if (res.meta.changes !== 1) fail(409, 'STATE', 'لا يمكن إلغاء هذا الطلب.');
    return c.json({ ok: true });
  });

  /* ── the hall ── */

  /** What waits for a price first, then what was answered lately. */
  app.get('/api/owner/halls/:id/price-requests', async (c) => {
    const user = member(c);
    const hallId = c.req.param('id');
    await requireHallAccess(c.env, user, hallId, 'bookings');
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const rows = await c.env.DB
      .prepare(`${SELECT} WHERE r.hall_id = ?1 AND r.status != 'cancelled' AND r.date >= ?2 ORDER BY r.status != 'pending', r.date, r.created_at LIMIT 60`)
      .bind(hallId, addDays(today, -7))
      .all<RequestRow>();
    return c.json(rows.results.map((r) => out(r, c.env, now, today)));
  });

  /** A price (which may be changed until it is booked), or a refusal; either way the customer is told. */
  app.post('/api/owner/price-requests/:id/answer', async (c) => {
    const user = member(c);
    const now = Date.now();
    const env = c.env;
    const today = localClock(now, env.TIMEZONE).date;
    const r = (await load(env, c.req.param('id'))) ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الطلب.');
    await requireHallAccess(env, user, r.hall_id, 'decide');
    const b = await body(c);
    if (r.status === 'booked') fail(409, 'STATE', 'حجز الزبون بهذا السعر، فلا يتغيّر.');
    if (r.status === 'cancelled') fail(409, 'STATE', 'ألغى الزبون هذا الطلب.');
    if (r.date < firstForCustomers(today)) fail(409, 'EXPIRED', 'فات وقت الحجز من التطبيق لهذا الموعد. إن اتفقت مع الزبون فأضف الحجز بنفسك.');
    const declined = b.decline === true;
    const price = declined ? null : num(b.price, 1, MAX_PRICE, 'السعر');
    const note = str(b.note, 200);
    const done = await env.DB
      .prepare("UPDATE price_requests SET status = ?, price = ?, answer_note = ?, answered_by = ?, answered_at = ? WHERE id = ? AND status IN ('pending', 'priced', 'declined')")
      .bind(declined ? 'declined' : 'priced', price, note, user.name ?? '', now, r.id)
      .run();
    if (done.meta.changes !== 1) fail(409, 'STATE', 'تغيّرت حالة الطلب. حدّث الصفحة.');
    const [title, text] = declined
      ? ['اعتذرت الصالة عن طلبك', `${r.hall_name}: «${r.event_name}» يوم ${arDate(r.date)}${note ? ` — ${note}` : ''}`]
      : ['وصل سعر مناسبتك', `${r.hall_name}: «${r.event_name}» يوم ${arDate(r.date)} بسعر ${price!.toLocaleString('en-US')} د.ل. أكمل الحجز من التطبيق.`];
    await env.DB.batch([
      notice(env, r.user_id, title, text, null, 'info', r.id),
      audit(env, user, declined ? 'price.decline' : 'price.answer', r.hall_id, `${r.event_name} ${r.date}${price ? ` ${price}` : ''}`),
    ]);
    await sendPush(env, [r.user_id], { title, body: text, requestId: r.id });
    return c.json(out((await load(env, r.id))!, env, now, today));
  });
}
