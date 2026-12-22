import { body, member, readImage, storeImage, type App, type Ctx } from './app';
import { allows, hallIdsOf, requireHallAccess, type HallAccess, type Need, type User } from './auth';
import { audit, bookingFull, bookingsOut, createManualBooking, decide, getBooking, markMissing, markRefunded } from './bookings';
import { FEATURES, LIVE, SYSTEM_FEATURES, allowedFeatures, loadHall, loadHalls, ownerHall, photoUrl, type HallBundle } from './halls';
import { fail, hasPhone, isISO, localClock, num, phoneOf, str, uid, workSpan, type Env } from './util';

export const ACCENTS = ['wine', 'emerald', 'navy', 'plum', 'terracotta', 'teal', 'charcoal', 'gold'];
export const AMENITIES = [
  'generator', 'ac', 'parking', 'kitchen', 'bridal', 'kosha', 'sound', 'prayer', 'kids', 'access', 'security',
  'lighting', 'screens', 'cctv', 'wifi', 'elevator', 'restrooms', 'stage', 'dj', 'flowers', 'catering', 'tables',
  'cake', 'photo', 'dressing', 'garden', 'heating', 'fire', 'cleaning', 'waiters', 'private_entrance', 'women_staff', 'valet',
];
/** Amenities a hall writes in its own words: how many, and how long each may be. */
const MAX_EXTRA_AMENITIES = 12;
const MAX_AMENITY_LENGTH = 30;
const MAX_PHOTOS = 12;
/** Photo uploads per hall in one day. Each is a write against a small daily storage quota that all halls share. */
const MAX_PHOTO_UPLOADS_PER_DAY = 30;
const MAX_PERIODS = 6;
const MAX_EVENT_TYPES = 12;
const MAX_OFFERS = 20;
/** What a hall that starts pricing occasions separately begins with. Prices are left to the owner. */
// The same names the app has always offered, so that older apps match them, and the birth celebration.
export const DEFAULT_EVENT_TYPES = ['عرس', 'خطوبة', 'حنّة', 'فاتحة', 'تخرّج', 'عقيقة', 'مناسبة أخرى'];
/** The shortest working day a hall may set. Its hour to answer a request only runs inside that window. */
const MIN_WORK_MINUTES = 240;

/** Text that every visitor can read, with the name each field goes by in a message. */
const PUBLIC_TEXT = [
  ['name', 'اسم الصالة'],
  ['area', 'المنطقة'],
  ['address', 'العنوان'],
  ['about', 'وصف الصالة'],
  ['notes', 'الملاحظات'],
  ['cancellation', 'سياسة الإلغاء'],
];

/**
 * A hall's number reaches customers only through the app's own button, which
 * records who asked for it: that record is what the hall pays for. A number
 * written into text that everyone can read would go around it.
 */
export function refusePhones(input: Record<string, unknown>) {
  const texts: [unknown, string][] = PUBLIC_TEXT.map(([key, label]) => [input[key], label]);
  if (Array.isArray(input.periods)) for (const p of input.periods) texts.push([(p as Record<string, unknown> | null)?.name, 'اسم الفترة']);
  if (Array.isArray(input.extraAmenities)) for (const a of input.extraAmenities) texts.push([a, 'المرافق']);
  if (Array.isArray(input.eventTypes)) for (const t of input.eventTypes) texts.push([(t as Record<string, unknown> | null)?.name, 'اسم المناسبة']);
  if (Array.isArray(input.offers)) for (const o of input.offers) texts.push([(o as Record<string, unknown> | null)?.title, 'عنوان العرض']);
  for (const [text, label] of texts) {
    if (typeof text === 'string' && hasPhone(text)) {
      fail(400, 'PHONE_IN_TEXT', `لا يُكتب رقم هاتف في ${label}. رقم الصالة يظهر للزبائن من زر «إظهار رقم الصالة» داخل التطبيق، ويُسجَّل لكم كل من طلبه.`);
    }
  }
}

/** The hall in the URL, after checking the caller works there and may do what this needs. */
export async function hallOf(c: Ctx, need: Need): Promise<{ user: User; hall: HallBundle; access: HallAccess }> {
  const user = member(c);
  const id = c.req.param('id')!;
  const access = await requireHallAccess(c.env, user, id, need);
  return { user, hall: await loadHall(c.env, id, true), access };
}

/**
 * Applies the settings a hall's own staff may change. Admin-only fields
 * (featured, plan, city, name…) are worked out in the admin routes and handed
 * in as `also`, so that one save is one transaction: a refused field saves nothing.
 */
export async function applyHallSettings(
  env: Env,
  actor: User,
  b: HallBundle,
  input: Record<string, unknown>,
  also: D1PreparedStatement[] = [],
  /** What the developers allow, when this same save changes it. */
  features?: string,
) {
  const h = b.hall;
  const db = env.DB;
  const set: string[] = [];
  const binds: unknown[] = [];
  const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
  refusePhones(input);

  if (input.about !== undefined) put('about', str(input.about, 800));
  if (input.notes !== undefined) put('notes', str(input.notes, 400));
  if (input.cancellation !== undefined) put('cancellation', str(input.cancellation, 400));
  if (input.accent !== undefined) put('accent', ACCENTS.includes(input.accent as string) ? input.accent : fail(400, 'BAD_INPUT', 'لون غير معروف.'));
  if (input.amenities !== undefined) {
    const list = Array.isArray(input.amenities) ? input.amenities.filter((a) => AMENITIES.includes(a as string)) : [];
    put('amenities', JSON.stringify([...new Set(list)]));
  }
  if (input.extraAmenities !== undefined) {
    const raw = Array.isArray(input.extraAmenities) ? input.extraAmenities : [];
    const list = [...new Set(raw.map((a) => str(a, MAX_AMENITY_LENGTH)).filter((a) => a.length >= 2))];
    if (list.length > MAX_EXTRA_AMENITIES) fail(400, 'BAD_INPUT', `أقصى عدد للمرافق المكتوبة ${MAX_EXTRA_AMENITIES}.`);
    put('extra_amenities', JSON.stringify(list));
  }
  if (input.phone !== undefined) put('phone', phoneOf(input.phone) ?? fail(400, 'BAD_PHONE', 'رقم هاتف الصالة غير صحيح.'));
  if (input.whatsapp !== undefined) {
    const w = input.whatsapp ? phoneOf(input.whatsapp) : null;
    if (input.whatsapp && !w) fail(400, 'BAD_PHONE', 'رقم الواتساب غير صحيح.');
    put('whatsapp', w);
  }
  if (input.capacity !== undefined) put('capacity', num(input.capacity, 0, 100000, 'السعة'));
  if (input.deposit !== undefined) put('deposit', num(input.deposit, 0, 10_000_000, 'العربون'));
  if (input.holdHours !== undefined) put('hold_hours', num(input.holdHours, 1, 168, 'مهلة تحويل العربون (ساعات)'));
  if (input.remindDays !== undefined) put('remind_days', num(input.remindDays, 0, 30, 'أيام التذكير بالباقي'));
  if (input.workFrom !== undefined || input.workTo !== undefined) {
    // An end that is not after the start is on the next day (18:00 to 02:00);
    // equal times mean around the clock. 24:00 is stored as 0, like a period's end.
    const from = input.workFrom === undefined ? h.work_from : num(input.workFrom, 0, 1439, 'بداية ساعات العمل');
    const to = (input.workTo === undefined ? h.work_to : num(input.workTo, 0, 1440, 'نهاية ساعات العمل')) % 1440;
    // The hall's hour to answer a paid request runs only inside this window: a
    // window of a few minutes a day would stretch that hour over weeks.
    if (workSpan(from, to) < MIN_WORK_MINUTES) fail(400, 'SHORT_HOURS', 'ساعات عمل الصالة يجب ألا تقل عن 4 ساعات في اليوم، حتى يصل ردّكم على الحجوزات في وقته.');
    put('work_from', from);
    put('work_to', to);
  }
  if (input.specialDays !== undefined) {
    const days = Array.isArray(input.specialDays) ? input.specialDays.filter((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6) : [];
    put('special_days', JSON.stringify([...new Set(days)].sort()));
  }
  const mode = input.bookingMode === undefined ? h.booking_mode : input.bookingMode;
  if (mode !== 'periods' && mode !== 'hourly') fail(400, 'BAD_INPUT', 'نظام حجز غير معروف.');
  if (input.bookingMode !== undefined) put('booking_mode', mode);

  const hourly = (input.hourly ?? {}) as Record<string, unknown>;
  // Hourly rules only matter for a hall sold by the hour; a hall sold by periods
  // keeps whatever they were, so blank hourly boxes in a form cannot block its save.
  if (mode === 'hourly') {
    if (hourly.openFrom !== undefined) put('open_from', num(hourly.openFrom, 0, 1380, 'بداية ساعات الحجز'));
    if (hourly.openTo !== undefined) put('open_to', num(hourly.openTo, 0, 1440, 'نهاية ساعات الحجز'));
    if (hourly.price !== undefined) put('hour_price', num(hourly.price, 0, 1_000_000, 'سعر الساعة'));
    if (hourly.specialPrice !== undefined) put('special_hour_price', num(hourly.specialPrice, 0, 1_000_000, 'سعر الساعة في الأيام الخاصة'));
    if (hourly.minHours !== undefined) put('min_hours', num(hourly.minHours, 1, 24, 'أقل مدة للحجز'));
  }

  const stmts: D1PreparedStatement[] = [];

  // Periods: rows that are sent are kept or created; rows that are missing are retired.
  let activePeriods = b.periods.filter((p) => p.active).length;
  let enabledPeriods = input.periods !== undefined ? 0 : b.periods.filter((p) => p.active && p.enabled !== 0).length;
  if (input.periods !== undefined) {
    const list = Array.isArray(input.periods) ? (input.periods as Record<string, unknown>[]) : [];
    if (list.length > MAX_PERIODS) fail(400, 'BAD_INPUT', `أقصى عدد للفترات ${MAX_PERIODS}.`);
    const kept = new Set<string>();
    list.forEach((p, i) => {
      const name = str(p.name, 30);
      if (!name) fail(400, 'BAD_INPUT', 'اكتب اسماً لكل فترة.');
      const from = num(p.from, 0, 1439, `بداية فترة «${name}»`);
      const to = num(p.to, 0, 1440, `نهاية فترة «${name}»`);
      const price = num(p.price, 1, 10_000_000, `سعر فترة «${name}»`);
      const special = num(p.specialPrice || p.price, 1, 10_000_000, `سعر الأيام الخاصة لفترة «${name}»`);
      const existing = b.periods.find((x) => x.id === p.id);
      // Switched off: kept with its prices, but not offered to customers. An app that does not send it keeps what was set.
      const enabled = p.enabled === undefined ? (existing ? existing.enabled : 1) : p.enabled ? 1 : 0;
      if (enabled) enabledPeriods++;
      if (existing) {
        kept.add(existing.id);
        stmts.push(
          db
            .prepare('UPDATE hall_periods SET name = ?, start_min = ?, end_min = ?, price = ?, special_price = ?, position = ?, active = 1, enabled = ? WHERE id = ?')
            .bind(name, from, to % 1440, price, special, i, enabled, existing.id),
        );
      } else {
        stmts.push(
          db
            .prepare('INSERT INTO hall_periods (id, hall_id, name, start_min, end_min, price, special_price, position, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(uid(), h.id, name, from, to % 1440, price, special, i, enabled),
        );
      }
    });
    for (const p of b.periods) if (!kept.has(p.id)) stmts.push(db.prepare('UPDATE hall_periods SET active = 0 WHERE id = ?').bind(p.id));
    activePeriods = list.length;
  }

  // What the owner turns on, within what the developers allow.
  const allowed = allowedFeatures({ features: features ?? h.features });
  let options: Record<string, unknown> = {};
  try {
    options = JSON.parse(h.options || '{}') ?? {};
  } catch {
    options = {};
  }
  if (input.options !== undefined) {
    const asked = (input.options ?? {}) as Record<string, unknown>;
    for (const f of FEATURES) {
      if (SYSTEM_FEATURES.includes(f) || asked[f] === undefined) continue;
      if (asked[f] && !allowed[f]) fail(403, 'NOT_ALLOWED', 'هذه الخاصية غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
      options[f] = !!asked[f];
    }
    put('options', JSON.stringify(options));
  }

  // Occasions and their prices: the list sent replaces the list kept. An
  // occasion left out is retired, not deleted, so bookings that name it keep it.
  const periodIds = new Set(b.periods.filter((p) => p.active).map((p) => p.id));
  const typeIds = new Set(b.eventTypes.map((t) => t.id));
  // The occasions an offer may name: those kept, once the list sent replaces the list kept.
  let offerTypeIds = typeIds;
  if (input.eventTypes !== undefined) {
    const list = Array.isArray(input.eventTypes) ? (input.eventTypes as Record<string, unknown>[]) : [];
    if (list.length > MAX_EVENT_TYPES) fail(400, 'BAD_INPUT', `أقصى عدد لأنواع المناسبات ${MAX_EVENT_TYPES}.`);
    const names = new Set<string>();
    const kept = new Set<string>();
    stmts.push(db.prepare('DELETE FROM hall_event_prices WHERE hall_id = ?').bind(h.id));
    list.forEach((t, i) => {
      const name = str(t.name, 30);
      if (name.length < 2) fail(400, 'BAD_INPUT', 'اكتب اسماً لكل مناسبة.');
      if (names.has(name)) fail(400, 'BAD_INPUT', `المناسبة «${name}» مكررة.`);
      names.add(name);
      const known = typeof t.id === 'string' && typeIds.has(t.id) ? t.id : null;
      const id = known ?? uid();
      if (known) {
        kept.add(known);
        stmts.push(db.prepare('UPDATE hall_event_types SET name = ?, position = ?, active = 1 WHERE id = ?').bind(name, i, id));
      } else {
        stmts.push(db.prepare('INSERT INTO hall_event_types (id, hall_id, name, position) VALUES (?, ?, ?, ?)').bind(id, h.id, name, i));
      }
      // Its own least deposit; an empty box means the hall's. An app that does not know of it leaves it as it is.
      if (t.deposit !== undefined && allowed.eventDeposit) {
        const own = t.deposit === null || t.deposit === '' || Number(t.deposit) === 0 ? null : num(t.deposit, 1, 10_000_000, `عربون «${name}»`);
        stmts.push(db.prepare('UPDATE hall_event_types SET deposit = ? WHERE id = ?').bind(own, id));
      }
      const prices = Array.isArray(t.prices) ? (t.prices as Record<string, unknown>[]) : [];
      const seen = new Set<string>();
      for (const pr of prices) {
        const periodId = pr.periodId ? String(pr.periodId) : '';
        // An empty box means "the period's own price".
        if (pr.price === undefined || pr.price === null || pr.price === '' || Number(pr.price) === 0) continue;
        if (periodId && !periodIds.has(periodId)) fail(400, 'BAD_INPUT', 'احفظ الفترات أولاً، ثم حدّد أسعار المناسبات.');
        if (seen.has(periodId)) continue;
        seen.add(periodId);
        const price = num(pr.price, 1, 10_000_000, `سعر «${name}»`);
        const special = pr.specialPrice ? num(pr.specialPrice, 1, 10_000_000, `سعر «${name}» في الأيام الخاصة`) : price;
        stmts.push(
          db.prepare('INSERT INTO hall_event_prices (hall_id, event_type_id, period_id, price, special_price) VALUES (?, ?, ?, ?, ?)').bind(h.id, id, periodId, price, special),
        );
      }
    });
    for (const t of b.eventTypes) if (!kept.has(t.id)) stmts.push(db.prepare('UPDATE hall_event_types SET active = 0 WHERE id = ?').bind(t.id));
    offerTypeIds = kept;
  } else if (input.options !== undefined && options.eventPricing && b.eventTypes.length === 0) {
    // Turning occasion prices on for the first time starts from the usual occasions, priced like the periods.
    DEFAULT_EVENT_TYPES.forEach((name, i) =>
      stmts.push(db.prepare('INSERT INTO hall_event_types (id, hall_id, name, position) VALUES (?, ?, ?, ?)').bind(uid(), h.id, name, i)),
    );
  }

  // Offers: the list sent replaces the list kept.
  if (input.offers !== undefined) {
    const list = Array.isArray(input.offers) ? (input.offers as Record<string, unknown>[]) : [];
    if (list.length > MAX_OFFERS) fail(400, 'BAD_INPUT', `أقصى عدد للعروض ${MAX_OFFERS}.`);
    const now = Date.now();
    stmts.push(db.prepare('DELETE FROM hall_offers WHERE hall_id = ?').bind(h.id));
    for (const o of list) {
      const title = str(o.title, 40);
      if (title.length < 2) fail(400, 'BAD_INPUT', 'اكتب عنواناً لكل عرض، مثل «عرض الصيف».');
      const kind = o.kind === 'percent' || o.kind === 'amount' ? o.kind : o.kind === 'price' ? 'price' : fail(400, 'BAD_INPUT', `نوع العرض «${title}» غير معروف.`);
      const value =
        kind === 'percent'
          ? num(o.value, 1, 90, `نسبة الخصم في «${title}»`)
          : num(o.value, kind === 'price' ? 0 : 1, 10_000_000, kind === 'price' ? `سعر العرض «${title}»` : `قيمة الخصم في «${title}»`);
      if (!isISO(o.from) || !isISO(o.to)) fail(400, 'BAD_DATE', `حدّد من أي يوم وإلى أي يوم يستمر العرض «${title}».`);
      if ((o.to as string) < (o.from as string)) fail(400, 'BAD_DATE', `تاريخ نهاية العرض «${title}» قبل بدايته.`);
      const weekdays = Array.isArray(o.weekdays) ? [...new Set(o.weekdays.filter((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort() : [];
      const periodId = o.periodId ? String(o.periodId) : null;
      if (periodId && !periodIds.has(periodId)) fail(400, 'BAD_INPUT', `الفترة المختارة في العرض «${title}» غير موجودة.`);
      const eventTypeId = o.eventTypeId ? String(o.eventTypeId) : null;
      if (eventTypeId && !offerTypeIds.has(eventTypeId)) fail(400, 'BAD_INPUT', `المناسبة المختارة في العرض «${title}» غير موجودة. احفظ المناسبات أولاً.`);
      stmts.push(
        db
          .prepare(
            `INSERT INTO hall_offers (id, hall_id, title, kind, value, date_from, date_to, weekdays, period_id, event_type_id, active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            str(o.id, 60) || uid(),
            h.id,
            title,
            kind,
            value,
            o.from,
            o.to,
            weekdays.length && weekdays.length < 7 ? JSON.stringify(weekdays) : null,
            periodId,
            eventTypeId,
            o.active === false ? 0 : 1,
            now,
          ),
      );
    }
  }

  let paymentCount = b.payments.length;
  if (input.payments !== undefined) {
    const list = Array.isArray(input.payments) ? (input.payments as Record<string, unknown>[]).slice(0, 8) : [];
    stmts.push(db.prepare('DELETE FROM hall_payment_methods WHERE hall_id = ?').bind(h.id));
    list.forEach((p, i) => {
      const kind = p.kind === 'wallet' ? 'wallet' : 'bank';
      const provider = str(p.provider, 60);
      const holder = str(p.holder, 60);
      const number = str(p.number, 40);
      if (!provider || !holder || !number) fail(400, 'BAD_INPUT', 'أكمل بيانات طريقة الدفع.');
      stmts.push(
        db.prepare('INSERT INTO hall_payment_methods (id, hall_id, kind, provider, holder, number, position) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(str(p.id, 60) || uid(), h.id, kind, provider, holder, number, i),
      );
    });
    paymentCount = list.length;
  }

  // A hall customers can see must be bookable and payable.
  const published = input.published === undefined ? !!h.published : !!input.published;
  if (input.published !== undefined) put('published', published ? 1 : 0);
  if (published) {
    const hourPrice = hourly.price !== undefined ? Number(hourly.price) : h.hour_price;
    if (mode === 'periods' && activePeriods === 0) fail(400, 'NO_PERIODS', 'أضف فترة واحدة على الأقل قبل إظهار الصالة للزبائن.');
    if (mode === 'periods' && enabledPeriods === 0) fail(400, 'NO_PERIODS', 'كل الفترات متوقفة. شغّل فترة واحدة على الأقل، أو أخفِ الصالة.');
    if (mode === 'hourly' && hourPrice <= 0) fail(400, 'NO_PRICE', 'حدّد سعر الساعة قبل إظهار الصالة للزبائن.');
    if (paymentCount === 0) fail(400, 'NO_PAYMENT', 'أضف طريقة دفع واحدة على الأقل حتى يستطيع الزبائن تحويل العربون.');
    const deposit = input.deposit !== undefined ? Number(input.deposit) : h.deposit;
    if (deposit <= 0) fail(400, 'NO_DEPOSIT', 'حدّد قيمة العربون قبل إظهار الصالة للزبائن.');
    const capacity = input.capacity !== undefined ? Number(input.capacity) : h.capacity;
    if (capacity <= 0) fail(400, 'NO_CAPACITY', 'حدّد سعة الصالة (عدد الضيوف) قبل إظهارها للزبائن.');
  }

  if (set.length) stmts.unshift(db.prepare(`UPDATE halls SET ${set.join(', ')} WHERE id = ?`).bind(...binds, h.id));
  stmts.push(...also, audit(env, actor, 'hall.update', h.id, Object.keys(input).join(',')));
  await db.batch(stmts);
}

export function ownerRoutes(app: App) {
  app.get('/api/owner/halls', async (c) => {
    const u = member(c);
    const ids = await hallIdsOf(c.env, u.id);
    if (ids.length === 0) return c.json([]);
    const halls = await loadHalls(c.env, `id IN (${ids.map(() => '?').join(', ')})`, ids, true);
    return c.json(halls.map(ownerHall));
  });

  app.get('/api/owner/halls/:id', async (c) => c.json(ownerHall((await hallOf(c, 'any')).hall)));

  app.patch('/api/owner/halls/:id', async (c) => {
    const { user, hall, access } = await hallOf(c, 'settings');
    const input = await body(c);
    // Where customers send their money stays with the owner, whoever else may change the hall.
    if (!access.owner && input.payments !== undefined) fail(403, 'NO_PERMISSION', 'طرق الدفع يغيّرها صاحب الصالة فقط.');
    await applyHallSettings(c.env, user, hall, input);
    return c.json(ownerHall(await loadHall(c.env, hall.hall.id, true)));
  });

  app.get('/api/owner/halls/:id/bookings', async (c) => {
    const { hall, access } = await hallOf(c, 'bookings');
    // Every day of a booking of several days, each on its own date, with the whole booking attached.
    const rows = await c.env.DB.prepare('SELECT * FROM bookings WHERE hall_id = ? ORDER BY date, start_min').bind(hall.hall.id).all();
    // What is left to pay, for the events of today and still to come: the lists show it, and only to those who see the accounts.
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const money = allows(access, 'accounts');
    return c.json(await bookingsOut(c.env, rows.results as never, (b) => money && b.date >= today));
  });

  app.post('/api/owner/halls/:id/bookings', async (c) => {
    const { user, hall, access } = await hallOf(c, 'manual');
    return c.json(await bookingFull(c.env, await createManualBooking(c.env, user, hall.hall.id, await body(c)), allows(access, 'accounts')));
  });

  app.post('/api/owner/bookings/:id/decision', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    const access = await requireHallAccess(c.env, u, b.hall_id, 'decide');
    const input = await body(c);
    return c.json(await bookingFull(c.env, await decide(c.env, u, b.id, input.decision, input.note, { received: input.received, refund: input.refund }), allows(access, 'accounts')));
  });

  app.post('/api/owner/bookings/:id/refunded', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    const access = await requireHallAccess(c.env, u, b.hall_id, 'decide');
    return c.json(await bookingFull(c.env, await markRefunded(c.env, u, b.id), allows(access, 'accounts')));
  });

  /** A receipt was sent, but the money never came: the hall owes nothing. */
  app.post('/api/owner/bookings/:id/missing', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    const access = await requireHallAccess(c.env, u, b.hall_id, 'decide');
    return c.json(await bookingFull(c.env, await markMissing(c.env, u, b.id), allows(access, 'accounts')));
  });

  /* ───────────── closing days ───────────── */

  app.get('/api/owner/halls/:id/blocks', async (c) => {
    const { hall } = await hallOf(c, 'bookings');
    const rows = await c.env.DB.prepare('SELECT id, date, period_id, reason FROM blocks WHERE hall_id = ? ORDER BY date').bind(hall.hall.id).all<{ id: string; date: string; period_id: string | null; reason: string | null }>();
    return c.json(rows.results.map((r) => ({ id: r.id, date: r.date, periodId: r.period_id, reason: r.reason })));
  });

  app.post('/api/owner/halls/:id/blocks', async (c) => {
    const { user, hall } = await hallOf(c, 'manual');
    const input = await body(c);
    if (!isISO(input.date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
    const date = input.date as string;
    const periodId = input.periodId ? str(input.periodId, 60) : null;
    const period = periodId ? hall.periods.find((p) => p.id === periodId) : null;
    if (periodId && !period) fail(400, 'BAD_SLOT', 'هذه الفترة غير موجودة.');
    const db = c.env.DB;
    const hallId = hall.hall.id;
    if (!input.blocked) {
      // Opening one period of a day that was closed whole opens the day.
      await db.prepare('DELETE FROM blocks WHERE hall_id = ? AND date = ? AND (? IS NULL OR period_id IS NULL OR period_id = ?)').bind(hallId, date, periodId, periodId).run();
      return c.json({ ok: true });
    }
    const now = Date.now();
    const busy = await db
      .prepare(`SELECT 1 AS hit FROM bookings b WHERE b.hall_id = ? AND b.date = ? AND (? IS NULL OR b.period_id = ?) AND ${LIVE} LIMIT 1`)
      .bind(hallId, date, periodId, periodId, now)
      .first();
    if (busy) fail(409, 'HAS_BOOKING', 'يوجد حجز نشط في هذا اليوم. ألغِ الحجز أولاً ثم أغلق اليوم.');
    await db.batch([
      db.prepare('DELETE FROM blocks WHERE hall_id = ? AND date = ? AND (? IS NULL OR period_id = ?)').bind(hallId, date, periodId, periodId),
      db.prepare('INSERT INTO blocks (id, hall_id, date, period_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), hallId, date, periodId, str(input.reason, 100) || null, now),
      audit(c.env, user, 'hall.block', hallId, `${date} ${period?.name ?? 'اليوم كله'}`),
    ]);
    return c.json({ ok: true });
  });

  /* ───────────── photos ───────────── */

  app.post('/api/owner/halls/:id/photos', async (c) => {
    const { user, hall } = await hallOf(c, 'settings');
    if (hall.photos.length >= MAX_PHOTOS) fail(409, 'TOO_MANY', `أقصى عدد للصور ${MAX_PHOTOS}. احذف صورة أولاً.`);
    const image = await readImage(c);
    // Counted before it is stored, per hall and per day in the halls' time zone:
    // adding and deleting in a loop would otherwise use up the storage quota for everyone.
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const counted = await c.env.DB
      .prepare(
        `UPDATE halls SET photo_uploads = CASE WHEN photo_uploads_day = ?1 THEN photo_uploads + 1 ELSE 1 END, photo_uploads_day = ?1
         WHERE id = ?2 AND (photo_uploads_day != ?1 OR photo_uploads < ?3)`,
      )
      .bind(today, hall.hall.id, MAX_PHOTO_UPLOADS_PER_DAY)
      .run();
    if (counted.meta.changes !== 1) fail(429, 'TOO_MANY', `رُفعت ${MAX_PHOTO_UPLOADS_PER_DAY} صورة لهذه الصالة اليوم، وهو الحد اليومي. أكمل غداً.`);
    const key = `halls/${hall.hall.id}/${uid()}`;
    await storeImage(c.env, key, image);
    const id = uid();
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO hall_photos (id, hall_id, file_key, position) VALUES (?, ?, ?, ?)').bind(id, hall.hall.id, key, (hall.photos.at(-1)?.position ?? -1) + 1),
      audit(c.env, user, 'hall.photo.add', hall.hall.id),
    ]);
    return c.json({ id, url: photoUrl(key) });
  });

  /** The hall's logo: one picture, replaced by the next upload. Counted with the photos against the daily limit. */
  app.post('/api/owner/halls/:id/logo', async (c) => {
    const { user, hall } = await hallOf(c, 'settings');
    if (!allowedFeatures(hall.hall).hallLogo) fail(403, 'NOT_ALLOWED', 'شعار الصالة غير متاح لصالتك حالياً.');
    const image = await readImage(c);
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const counted = await c.env.DB
      .prepare(
        `UPDATE halls SET photo_uploads = CASE WHEN photo_uploads_day = ?1 THEN photo_uploads + 1 ELSE 1 END, photo_uploads_day = ?1
         WHERE id = ?2 AND (photo_uploads_day != ?1 OR photo_uploads < ?3)`,
      )
      .bind(today, hall.hall.id, MAX_PHOTO_UPLOADS_PER_DAY)
      .run();
    if (counted.meta.changes !== 1) fail(429, 'TOO_MANY', `رُفعت ${MAX_PHOTO_UPLOADS_PER_DAY} صورة لهذه الصالة اليوم، وهو الحد اليومي. أكمل غداً.`);
    const key = `halls/${hall.hall.id}/logo-${uid()}`;
    await storeImage(c.env, key, image);
    const old = hall.hall.logo_key;
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE halls SET logo_key = ? WHERE id = ?').bind(key, hall.hall.id),
      audit(c.env, user, 'hall.logo', hall.hall.id),
    ]);
    if (old) await c.env.FILES.delete(old);
    return c.json({ logo: photoUrl(key) });
  });

  app.delete('/api/owner/halls/:id/logo', async (c) => {
    const { user, hall } = await hallOf(c, 'settings');
    const old = hall.hall.logo_key;
    if (!old) return c.json({ logo: null });
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE halls SET logo_key = NULL WHERE id = ?').bind(hall.hall.id),
      audit(c.env, user, 'hall.logo.remove', hall.hall.id),
    ]);
    await c.env.FILES.delete(old);
    return c.json({ logo: null });
  });

  app.delete('/api/owner/halls/:id/photos/:photo', async (c) => {
    const { user, hall } = await hallOf(c, 'settings');
    const photo = hall.photos.find((p) => p.id === c.req.param('photo'));
    if (!photo) fail(404, 'NOT_FOUND', 'الصورة غير موجودة.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM hall_photos WHERE id = ?').bind(photo!.id),
      audit(c.env, user, 'hall.photo.remove', hall.hall.id),
    ]);
    await c.env.FILES.delete(photo!.file_key);
    return c.json({ ok: true });
  });

  /** New order of the gallery; the first photo is the hall's cover. */
  app.put('/api/owner/halls/:id/photos/order', async (c) => {
    const { hall } = await hallOf(c, 'settings');
    const order = (await body(c)).order;
    if (!Array.isArray(order)) fail(400, 'BAD_INPUT', 'ترتيب غير صالح.');
    const known = new Set(hall.photos.map((p) => p.id));
    const stmts = (order as unknown[]).filter((id) => known.has(id as string)).map((id, i) => c.env.DB.prepare('UPDATE hall_photos SET position = ? WHERE id = ?').bind(i, id));
    if (stmts.length) await c.env.DB.batch(stmts);
    return c.json({ ok: true });
  });

  /** Who opened the hall's number, newest first. */
  app.get('/api/owner/halls/:id/contacts', async (c) => {
    const { hall } = await hallOf(c, 'bookings');
    const rows = await c.env.DB
      .prepare(
        `SELECT e.id, e.kind, e.created_at, u.name, u.phone FROM contact_events e LEFT JOIN users u ON u.id = e.user_id
         WHERE e.hall_id = ? ORDER BY e.created_at DESC LIMIT 100`,
      )
      .bind(hall.hall.id)
      .all<{ id: string; kind: string; created_at: number; name: string | null; phone: string | null }>();
    return c.json(rows.results.map((r) => ({ id: r.id, kind: r.kind, at: r.created_at, name: r.name ?? 'حساب محذوف', phone: r.phone })));
  });
}
