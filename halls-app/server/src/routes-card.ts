import { body, member, type App, type Ctx } from './app';
import { allows } from './auth';
import { audit, contactsOf, quoteManual } from './bookings';
import { allowedFeatures, type Feature } from './halls';
import { hallOf } from './routes-owner';
import { addDays, fail, int, isISO, localClock, num, phoneOf, str, uid, type Env, type ISO } from './util';

/**
 * The booking card, on the halls' web page: who answers for the event, what
 * the customer asks of the hall besides the food, what they hand over to the
 * hall and take back, and the work orders sent to the hall's supervisor.
 */

const LIVE = ['tentative', 'review', 'confirmed'];
const MAX_MONEY = 10_000_000;
const MAX_LINES = 60;
const MAX_QTY = 100_000;
/** The looks an account may choose for the halls' web page. */
import { THEMES } from './themes';

export { THEMES };

type Lead = { id: string; code: string; status: string; group_id: string | null; date: ISO; customer_name: string; days: number };
type RequirementRow = { id: string; name: string; qty: number; unit: string; price: number; note: string; position: number; by_name: string; created_at: number };
type HandoverRow = {
  id: string;
  kind: 'in' | 'out';
  person_name: string;
  person_role: string;
  person_phone: string;
  staff_name: string;
  date: ISO;
  note: string;
  by_name: string;
  created_at: number;
};
type LineRow = { id: string; handover_id: string; item_id: string | null; name: string; qty: number; unit: string; note: string };
type OrderRow = { id: string; number: number; supervisor: string; note: string; by_name: string; created_at: number };

/** The hall, if the developers allow it this part of the card. */
async function cardHall(c: Ctx, need: Parameters<typeof hallOf>[1], feature?: Feature) {
  const got = await hallOf(c, need);
  if (feature && !allowedFeatures(got.hall.hall)[feature]) fail(403, 'NOT_ALLOWED', 'هذه الخاصية غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
  return got;
}

/** A booking of the hall, by any of its days: its first day, where the card is kept. */
async function leadOf(env: Env, hallId: string, id: string): Promise<Lead> {
  const one = await env.DB.prepare('SELECT id, group_id FROM bookings WHERE id = ? AND hall_id = ?').bind(id, hallId).first<{ id: string; group_id: string | null }>();
  if (!one) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  const leadId = one!.group_id ?? one!.id;
  const row = await env.DB
    .prepare('SELECT id, code, status, group_id, date, customer_name, (SELECT COUNT(*) FROM bookings WHERE group_id = ?1) AS days FROM bookings WHERE id = ?1 AND hall_id = ?2')
    .bind(leadId, hallId)
    .first<Lead>();
  return row ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
}

const today = (env: Env) => localClock(Date.now(), env.TIMEZONE).date;

/** A day things changed hands: today unless given, and never later than tomorrow. */
function dayOf(env: Env, v: unknown): ISO {
  const now = today(env);
  if (v === undefined || v === null || v === '') return now;
  if (!isISO(v)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');
  if ((v as ISO) > addDays(now, 1)) fail(400, 'BAD_DATE', 'لا يُسجَّل يوم لم يأتِ بعد.');
  return v as ISO;
}

const requirementOut = (r: RequirementRow) => ({ id: r.id, name: r.name, qty: r.qty, unit: r.unit, price: r.price, total: r.qty * r.price, note: r.note, byName: r.by_name, at: r.created_at });

async function cardOf(env: Env, hallId: string, lead: Lead) {
  const [reqs, handovers, lines, orders, staff] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM booking_requirements WHERE booking_id = ? ORDER BY position, created_at').bind(lead.id),
    env.DB.prepare('SELECT * FROM goods_handovers WHERE booking_id = ? ORDER BY created_at').bind(lead.id),
    env.DB.prepare('SELECT id, handover_id, item_id, name, qty, unit, note FROM goods_lines WHERE booking_id = ? ORDER BY rowid').bind(lead.id),
    env.DB.prepare('SELECT id, number, supervisor, note, by_name, created_at FROM work_orders WHERE booking_id = ? ORDER BY created_at DESC').bind(lead.id),
    // Names to pick the supervisor from; nothing else about the employees.
    env.DB.prepare('SELECT name FROM hall_staff WHERE hall_id = ? AND active = 1 ORDER BY name').bind(hallId),
  ]);
  const all = lines.results as LineRow[];
  const back = (itemId: string) => all.filter((l) => l.item_id === itemId).reduce((n, l) => n + l.qty, 0);
  const received = (handovers.results as HandoverRow[]).filter((x) => x.kind === 'in');
  const items = received.flatMap((x) =>
    all.filter((l) => l.handover_id === x.id).map((l) => ({ id: l.id, handoverId: x.id, name: l.name, qty: l.qty, unit: l.unit, note: l.note, returned: back(l.id), date: x.date })),
  );
  const requirements = (reqs.results as RequirementRow[]).map(requirementOut);
  return {
    bookingId: lead.id,
    code: lead.code,
    live: LIVE.includes(lead.status),
    requirements,
    requirementsTotal: requirements.reduce((n, r) => n + r.total, 0),
    goods: {
      handovers: (handovers.results as HandoverRow[]).map((x) => ({
        id: x.id,
        kind: x.kind,
        personName: x.person_name,
        personRole: x.person_role,
        personPhone: x.person_phone,
        staffName: x.staff_name,
        date: x.date,
        note: x.note,
        byName: x.by_name,
        at: x.created_at,
        lines: all.filter((l) => l.handover_id === x.id).map((l) => ({ id: l.id, itemId: l.item_id, name: l.name, qty: l.qty, unit: l.unit, note: l.note })),
      })),
      items,
      /** What is still with the hall, line by line. */
      held: items.filter((i) => i.returned < i.qty).length,
    },
    workOrders: (orders.results as OrderRow[]).map((o) => ({ id: o.id, number: o.number, supervisor: o.supervisor, note: o.note, byName: o.by_name, at: o.created_at })),
    staffNames: (staff.results as { name: string }[]).map((s) => s.name),
  };
}

/** A whole number of something: at least one. */
const qtyOf = (v: unknown, label: string) => num(v, 1, MAX_QTY, label);

export function cardRoutes(app: App) {
  /** Everything on a booking's card besides the booking itself (which the hall's list of bookings carries). */
  app.get('/api/owner/halls/:id/card/:booking', async (c) => {
    const { hall } = await cardHall(c, 'bookings');
    const lead = await leadOf(c.env, hall.hall.id, c.req.param('booking'));
    return c.json(await cardOf(c.env, hall.hall.id, lead));
  });

  /** What a booking would cost before it is typed in: the rent the card suggests. */
  app.post('/api/owner/halls/:id/quote', async (c) => {
    const { hall } = await cardHall(c, 'manual');
    return c.json(await quoteManual(c.env, hall.hall.id, await body(c)));
  });

  /** Who answers for the event, and the rent agreed with the customer. */
  app.patch('/api/owner/halls/:id/card/:booking', async (c) => {
    const { user, hall } = await cardHall(c, 'manual');
    const b = await body(c);
    const hallId = hall.hall.id;
    const lead = await leadOf(c.env, hallId, c.req.param('booking'));
    const allowed = allowedFeatures(hall.hall);
    const statements: D1PreparedStatement[] = [];
    const changed: string[] = [];
    if (b.contacts !== undefined) {
      if (!allowed.contacts) fail(403, 'NOT_ALLOWED', 'هذه الخاصية غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
      const k = contactsOf(b.contacts);
      statements.push(
        c.env.DB
          .prepare('UPDATE bookings SET contact1_name = ?, contact1_phone = ?, contact2_name = ?, contact2_phone = ? WHERE hall_id = ? AND (id = ? OR group_id = ?)')
          .bind(k.contact1_name, k.contact1_phone, k.contact2_name, k.contact2_phone, hallId, lead.id, lead.id),
      );
      changed.push('contacts');
    }
    if (b.price !== undefined) {
      // One day's rent; a booking of several days keeps each day's own price (a discount goes on its account).
      if (lead.days > 1) fail(400, 'SEVERAL_DAYS', 'لحجز أكثر من يوم: يبقى لكل يوم سعره، وتُسجَّل التخفيضات في حساب الحجز.');
      if (!LIVE.includes(lead.status)) fail(409, 'STATE', 'هذا الحجز مغلق، فلا تُعدَّل أجرته.');
      const price = num(b.price, 0, MAX_MONEY, 'قيمة أجرة الصالة');
      statements.push(c.env.DB.prepare('UPDATE bookings SET price = ?, list_price = ?, offer_id = NULL WHERE id = ? AND hall_id = ?').bind(price, price, lead.id, hallId));
      changed.push(`price ${price}`);
    }
    if (statements.length) {
      statements.push(audit(c.env, user, 'booking.card', lead.id, `${lead.code}: ${changed.join(', ')}`));
      await c.env.DB.batch(statements);
    }
    return c.json({ ok: true });
  });

  /** What the customer asks of the hall besides the food. The list sent replaces the list kept. */
  app.put('/api/owner/halls/:id/card/:booking/requirements', async (c) => {
    // Whoever keeps the hall's bookings by hand, or its accounts (the list is on the bill).
    const { user, hall, access } = await cardHall(c, 'any', 'requirements');
    if (!allows(access, 'manual') && !allows(access, 'accounts')) fail(403, 'NO_PERMISSION', 'متطلبات الحجز لصاحب الصالة، أو لمن يضيف الحجوزات أو يدير الحسابات.');
    const b = await body(c);
    const hallId = hall.hall.id;
    const lead = await leadOf(c.env, hallId, c.req.param('booking'));
    if (!LIVE.includes(lead.status)) fail(409, 'STATE', 'هذا الحجز مغلق، فلا تُضاف له متطلبات.');
    const list = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : fail(400, 'BAD_INPUT', 'قائمة المتطلبات غير صالحة.');
    if (list.length > MAX_LINES) fail(400, 'TOO_MANY', `أقصى عدد للأصناف ${MAX_LINES}.`);
    const before = new Map(
      ((await c.env.DB.prepare('SELECT * FROM booking_requirements WHERE booking_id = ?').bind(lead.id).all<RequirementRow>()).results ?? []).map((r) => [r.id, r]),
    );
    const now = Date.now();
    const rows = list.map((it, i) => {
      const name = str(it.name, 80);
      if (name.length < 2) fail(400, 'BAD_NAME', `اكتب اسم الصنف في السطر ${i + 1}.`);
      const kept = typeof it.id === 'string' ? before.get(it.id) : undefined;
      return {
        id: kept?.id ?? uid(),
        name,
        qty: qtyOf(it.qty, `الكمية في السطر ${i + 1}`),
        unit: str(it.unit, 20),
        price: num(it.price ?? 0, 0, MAX_MONEY, `سعر الوحدة في السطر ${i + 1}`),
        note: str(it.note, 200),
        by_name: kept?.by_name ?? user.name ?? '',
        created_at: kept?.created_at ?? now,
      };
    });
    const total = rows.reduce((n, r) => n + r.qty * r.price, 0);
    if (total > MAX_MONEY) fail(400, 'TOO_MUCH', 'مجموع المتطلبات كبير جداً.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM booking_requirements WHERE booking_id = ?').bind(lead.id),
      ...rows.map((r, i) =>
        c.env.DB
          .prepare('INSERT INTO booking_requirements (id, hall_id, booking_id, name, qty, unit, price, note, position, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(r.id, hallId, lead.id, r.name, r.qty, r.unit, r.price, r.note, i, r.by_name, r.created_at),
      ),
      audit(c.env, user, 'booking.requirements', lead.id, `${lead.code}: ${rows.length} · ${total}`),
    ]);
    return c.json((await cardOf(c.env, hallId, lead)).requirements);
  });

  /** Things the customer hands over to the hall ('in'), or takes back ('out'). */
  app.post('/api/owner/halls/:id/card/:booking/goods', async (c) => {
    const { user, hall } = await cardHall(c, 'manual', 'goods');
    const b = await body(c);
    const hallId = hall.hall.id;
    const lead = await leadOf(c.env, hallId, c.req.param('booking'));
    const kind = b.kind === 'out' ? 'out' : 'in';
    const list = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]) : [];
    if (!list.length) fail(400, 'EMPTY', kind === 'in' ? 'أدرج صنفاً واحداً على الأقل.' : 'اكتب كمية ما يُرجَع لصنف واحد على الأقل.');
    if (list.length > MAX_LINES) fail(400, 'TOO_MANY', `أقصى عدد للأصناف ${MAX_LINES}.`);
    const personName = str(b.personName, 80);
    const rawPhone = str(b.personPhone, 30);
    const personPhone = rawPhone ? phoneOf(rawPhone) : '';
    if (rawPhone && !personPhone) fail(400, 'BAD_PHONE', 'رقم الهاتف غير صحيح. اكتب رقماً ليبياً مثل 0912345678.');
    if (personName.length < 2) fail(400, 'BAD_NAME', kind === 'in' ? 'اكتب اسم من سلّم الأصناف.' : 'اكتب اسم من استلم الأصناف.');
    const staffName = str(b.staffName, 80);
    if (kind === 'out' && staffName.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم من أرجع الأصناف من الصالة.');
    const id = uid();
    const now = Date.now();
    let lines: { id: string; item_id: string | null; name: string; qty: number; unit: string; note: string }[];
    if (kind === 'in') {
      lines = list.map((it, i) => {
        const name = str(it.name, 80);
        if (name.length < 2) fail(400, 'BAD_NAME', `اكتب اسم الصنف في السطر ${i + 1}.`);
        return { id: uid(), item_id: null, name, qty: qtyOf(it.qty, `الكمية في السطر ${i + 1}`), unit: str(it.unit, 20), note: str(it.note, 200) };
      });
    } else {
      // A return names what was received, and never gives back more than is still with the hall.
      const card = await cardOf(c.env, hallId, lead);
      const byId = new Map(card.goods.items.map((i) => [i.id, i]));
      const seen = new Set<string>();
      lines = list
        .filter((it) => int(it.qty, 0, MAX_QTY, 0) > 0)
        .map((it) => {
          const item = byId.get(str(it.itemId, 60));
          if (!item || seen.has(item.id)) fail(400, 'BAD_INPUT', 'صنف غير موجود في أصناف الزبون.');
          seen.add(item!.id);
          const qty = int(it.qty, 1, MAX_QTY, 0);
          if (qty > item!.qty - item!.returned) fail(409, 'TOO_MUCH', `بقي عند الصالة من «${item!.name}» ${item!.qty - item!.returned} فقط.`);
          return { id: uid(), item_id: item!.id, name: item!.name, qty, unit: item!.unit, note: str(it.note, 200) };
        });
      if (!lines.length) fail(400, 'EMPTY', 'اكتب كمية ما يُرجَع لصنف واحد على الأقل.');
    }
    await c.env.DB.batch([
      c.env.DB
        .prepare(
          'INSERT INTO goods_handovers (id, hall_id, booking_id, kind, person_name, person_role, person_phone, staff_name, date, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(id, hallId, lead.id, kind, personName, kind === 'in' ? str(b.personRole, 60) : '', personPhone ?? '', staffName, dayOf(c.env, b.date), str(b.note, 200), user.name ?? '', now),
      ...lines.map((l) =>
        c.env.DB
          .prepare('INSERT INTO goods_lines (id, hall_id, booking_id, handover_id, item_id, name, qty, unit, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(l.id, hallId, lead.id, id, l.item_id, l.name, l.qty, l.unit, l.note),
      ),
      audit(c.env, user, kind === 'in' ? 'goods.in' : 'goods.out', lead.id, `${lead.code}: ${lines.length}`),
    ]);
    return c.json((await cardOf(c.env, hallId, lead)).goods);
  });

  /** A handover written by mistake. A receipt that was given back from goes only after its returns. */
  app.delete('/api/owner/halls/:id/goods/:handover', async (c) => {
    const { user, hall } = await cardHall(c, 'manual', 'goods');
    const hallId = hall.hall.id;
    const x = await c.env.DB.prepare('SELECT id, booking_id, kind FROM goods_handovers WHERE id = ? AND hall_id = ?').bind(c.req.param('handover'), hallId).first<{ id: string; booking_id: string; kind: string }>();
    if (!x) fail(404, 'NOT_FOUND', 'لم نعثر على هذا التسليم.');
    if (x!.kind === 'in') {
      const used = await c.env.DB
        .prepare('SELECT 1 AS hit FROM goods_lines WHERE item_id IN (SELECT id FROM goods_lines WHERE handover_id = ?) LIMIT 1')
        .bind(x!.id)
        .first();
      if (used) fail(409, 'RETURNED', 'أُرجع شيء من هذه الأصناف. احذف الترجيع أولاً ثم احذف الاستلام.');
    }
    const lead = await leadOf(c.env, hallId, x!.booking_id);
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM goods_lines WHERE handover_id = ?').bind(x!.id),
      c.env.DB.prepare('DELETE FROM goods_handovers WHERE id = ?').bind(x!.id),
      audit(c.env, user, 'goods.remove', lead.id, `${lead.code}: ${x!.kind}`),
    ]);
    return c.json((await cardOf(c.env, hallId, lead)).goods);
  });

  /** A work order to the hall's supervisor, numbered in the hall. */
  app.post('/api/owner/halls/:id/card/:booking/work-orders', async (c) => {
    const { user, hall } = await cardHall(c, 'manual', 'workOrder');
    const b = await body(c);
    const hallId = hall.hall.id;
    const lead = await leadOf(c.env, hallId, c.req.param('booking'));
    const supervisor = str(b.supervisor, 80);
    if (supervisor.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم مشرف الصالة أو اختره.');
    const id = uid();
    // The next number of the hall; a second order at the same instant would break the unique index and is tried again.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await c.env.DB.batch([
          c.env.DB
            .prepare(
              `INSERT INTO work_orders (id, hall_id, booking_id, number, supervisor, note, by_name, created_at)
               VALUES (?, ?, ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM work_orders WHERE hall_id = ?), ?, ?, ?, ?)`,
            )
            .bind(id, hallId, lead.id, hallId, supervisor, str(b.note, 400), user.name ?? '', Date.now()),
          audit(c.env, user, 'booking.work_order', lead.id, `${lead.code}: ${supervisor}`),
        ]);
        break;
      } catch (e) {
        if (attempt === 2 || !String(e).includes('UNIQUE')) throw e;
      }
    }
    const o = await c.env.DB.prepare('SELECT id, number, supervisor, note, by_name, created_at FROM work_orders WHERE id = ?').bind(id).first<OrderRow>();
    return c.json({ id: o!.id, number: o!.number, supervisor: o!.supervisor, note: o!.note, byName: o!.by_name, at: o!.created_at });
  });

  /** The look of the halls' web page this account chose; kept with the account, so it follows it to any computer. */
  app.put('/api/me/theme', async (c) => {
    const u = member(c);
    const b = await body(c);
    if (typeof b.theme !== 'string' || !THEMES.includes(b.theme)) fail(400, 'BAD_INPUT', 'شكل غير معروف.');
    await c.env.DB.prepare('UPDATE users SET ui_theme = ? WHERE id = ?').bind(b.theme, u.id).run();
    return c.json({ theme: b.theme });
  });
}
