import { body, type App } from './app';
import { PAY_METHODS, audit } from './bookings';
import { GROUPS, GROUP_TEXT, PRESET_TYPES, presetOf, type Group } from './expenses';
import { allowedFeatures, type HallBundle } from './halls';
import { MAX_MONEY, accountsHall, dayOf, expenseTypeOf, pick, rangeOf, today } from './routes-accounts';
import { mainOf, placeFor, placesOf, stockStatement, totalStatement } from './routes-food';
import { fail, isISO, num, phoneOf, str, uid, type Env, type ISO } from './util';

/**
 * The hall's suppliers and what it buys from them: invoices with their lines
 * (a supply that enters a place of the store, or an expense of a type), and
 * payments made whenever they are made, for an invoice or on the supplier's
 * account. An invoice counts as spent on its date, paid or not; money leaves
 * the daily register only on the day of each payment.
 */

const MAX_SUPPLIERS = 200;
const MAX_LINES = 60;
const MAX_QTY = 10_000_000;
const MAX_UNIT_PRICE = 1_000_000;
const METHOD_TEXT: Record<(typeof PAY_METHODS)[number], string> = { cash: 'نقداً', transfer: 'تحويل', card: 'بطاقة', cheque: 'صك', other: 'أخرى' };

type SupplierRow = { id: string; hall_id: string; name: string; phone: string; supplies: string; notes: string; active: number; created_at: number };
type InvoiceRow = {
  id: string;
  hall_id: string;
  supplier_id: string;
  supplier_name?: string;
  number: string;
  date: ISO;
  total: number;
  note: string;
  by_name: string;
  created_at: number;
  updated_at: number;
};
type LineRow = {
  id: string;
  invoice_id: string;
  position: number;
  name: string;
  qty: number;
  unit: string;
  unit_price: number;
  total: number;
  item_id: string | null;
  item_name?: string | null;
  place_id: string | null;
  place_name?: string | null;
  move_id: string | null;
  grp: string;
  type: string;
  type_name?: string | null;
};
type PaymentRow = {
  id: string;
  supplier_id: string;
  supplier_name?: string;
  invoice_id: string | null;
  invoice_number?: string | null;
  amount: number;
  method: (typeof PAY_METHODS)[number];
  date: ISO;
  note: string;
  by_name: string;
  created_at: number;
};
/** A line as it was asked for, checked. */
type LineIn = { name: string; qty: number; unit: string; unitPrice: number; total: number; itemId: string | null; placeId: string | null; grp: string; type: string };

/* ───────────── checks ───────────── */

/** Suppliers and purchases are a part the developers allow per hall; the accounts permission reaches them. */
async function suppliersHall(c: Parameters<typeof accountsHall>[0]) {
  const got = await accountsHall(c);
  if (!allowedFeatures(got.hall.hall).suppliers) fail(403, 'NOT_ALLOWED', 'الموردون والمشتريات غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
  return got;
}

/** A supplier's number: a mobile, a landline with its code, or an international one. Empty is fine. */
function supplierPhone(v: unknown): string {
  const raw = str(v, 30).replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
  if (!raw) return '';
  const mobile = phoneOf(raw);
  if (mobile) return mobile;
  const d = raw.replace(/[\s\-().]/g, '');
  if (/^0[2-8]\d{6,8}$/.test(d) || /^(?:\+|00)\d{8,14}$/.test(d)) return d;
  return fail(400, 'BAD_PHONE', 'رقم هاتف المورد غير صحيح.');
}

/** A number with at most `places` decimals, in Arabic or Latin digits: 2.5 كيلو, 3.750 د.ل. */
function decimalOf(v: unknown, label: string, places: number, min: number, max: number): number {
  const text = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/[٫,]/, '.') : '';
  const n = text === '' ? NaN : Number(text);
  const f = 10 ** places;
  if (!Number.isFinite(n) || Math.abs(Math.round(n * f) - n * f) > 1e-6 || n < min || n > max) {
    fail(400, 'BAD_INPUT', `«${label}»: اكتب رقماً${min > 0 ? ' أكبر من صفر' : ''}${places ? `، ويجوز كسر بـ${places === 2 ? 'خانتين' : `${places} خانات`}` : ''}.`);
  }
  return Math.round(n * f) / f;
}

const qtyText = (n: number, unit: string) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')}${unit ? ` ${unit}` : ''}`;

/** A statement that fails, and so takes its whole batch back, unless `cond` (SQL) holds when the batch runs. */
const unless = (env: Env, cond: string, binds: unknown[]) => env.DB.prepare(`SELECT json(CASE WHEN ${cond} THEN '1' ELSE 'changed' END) AS ok`).bind(...binds);

/** Runs a batch whose first statement is an `unless`: a race lost between reading and writing is told plainly. */
async function guarded(env: Env, statements: D1PreparedStatement[]) {
  try {
    return await env.DB.batch(statements);
  } catch (e) {
    if (String((e as Error)?.message ?? e).includes('malformed JSON')) fail(409, 'CHANGED', 'تغيّر شيء في هذه اللحظة (المخزن أو الدفعات). حدّث الصفحة وحاول مرة أخرى.');
    throw e;
  }
}

/* ───────────── what is paid and what is left ───────────── */

type Balance = { paid: number; left: number };
type SupplierBalance = { invoiced: number; paid: number; left: number; invoices: number; open: number; last: ISO | null };

/**
 * What is paid and left of every invoice and supplier of a hall. A payment for
 * an invoice settles that invoice; one on the supplier's account settles the
 * oldest invoices first.
 */
async function balancesOf(env: Env, hallId: string) {
  const [inv, pay] = await env.DB.batch([
    env.DB.prepare('SELECT id, supplier_id, date, created_at, total FROM supplier_invoices WHERE hall_id = ? ORDER BY date, created_at').bind(hallId),
    env.DB.prepare('SELECT supplier_id, invoice_id, SUM(amount) AS n FROM supplier_payments WHERE hall_id = ? GROUP BY supplier_id, invoice_id').bind(hallId),
  ]);
  const pinned = new Map<string, number>();
  const free = new Map<string, number>();
  const paidTo = new Map<string, number>();
  for (const p of pay.results as { supplier_id: string; invoice_id: string | null; n: number }[]) {
    if (p.invoice_id) pinned.set(p.invoice_id, (pinned.get(p.invoice_id) ?? 0) + p.n);
    else free.set(p.supplier_id, (free.get(p.supplier_id) ?? 0) + p.n);
    paidTo.set(p.supplier_id, (paidTo.get(p.supplier_id) ?? 0) + p.n);
  }
  const invoice = new Map<string, Balance>();
  const supplier = new Map<string, SupplierBalance>();
  const pool = new Map(free);
  for (const r of inv.results as { id: string; supplier_id: string; date: ISO; total: number }[]) {
    let left = Math.max(0, r.total - (pinned.get(r.id) ?? 0));
    const take = Math.min(left, pool.get(r.supplier_id) ?? 0);
    left -= take;
    pool.set(r.supplier_id, (pool.get(r.supplier_id) ?? 0) - take);
    invoice.set(r.id, { paid: r.total - left, left });
    const s = supplier.get(r.supplier_id) ?? { invoiced: 0, paid: 0, left: 0, invoices: 0, open: 0, last: null };
    s.invoiced += r.total;
    s.invoices += 1;
    if (left > 0) s.open += 1;
    s.last = r.date;
    supplier.set(r.supplier_id, s);
  }
  for (const [id, paid] of paidTo) {
    const s = supplier.get(id) ?? { invoiced: 0, paid: 0, left: 0, invoices: 0, open: 0, last: null };
    s.paid = paid;
    supplier.set(id, s);
  }
  for (const s of supplier.values()) s.left = s.invoiced - s.paid;
  return {
    invoice: (id: string): Balance => invoice.get(id) ?? { paid: 0, left: 0 },
    supplier: (id: string): SupplierBalance => supplier.get(id) ?? { invoiced: 0, paid: 0, left: 0, invoices: 0, open: 0, last: null },
    owed: [...supplier.values()].reduce((n, s) => n + Math.max(0, s.left), 0),
  };
}
type Balances = Awaited<ReturnType<typeof balancesOf>>;

/* ───────────── as the API gives them ───────────── */

const supplierOut = (s: SupplierRow, b: SupplierBalance) => ({
  id: s.id,
  name: s.name,
  phone: s.phone,
  supplies: s.supplies,
  notes: s.notes,
  active: !!s.active,
  at: s.created_at,
  invoiced: b.invoiced,
  paid: b.paid,
  /** What the hall still owes this supplier. */
  left: b.left,
  invoices: b.invoices,
  /** Invoices not yet paid in full. */
  open: b.open,
  lastInvoice: b.last,
});

const lineOut = (l: LineRow) => ({
  id: l.id,
  name: l.name,
  qty: l.qty,
  unit: l.unit,
  unitPrice: l.unit_price,
  total: l.total,
  /** Into the store: the supply, the place it went into. */
  itemId: l.item_id,
  itemName: l.item_name ?? null,
  placeId: l.place_id,
  placeName: l.place_name ?? null,
  /** Otherwise an expense of this group and type. */
  grp: l.item_id ? 'products' : l.grp,
  type: l.item_id ? '' : l.type,
  typeName: l.item_id ? 'مشتريات المخزن' : presetOf(l.type)?.name ?? l.type_name ?? 'أخرى',
});

const paymentOut = (p: PaymentRow) => ({
  id: p.id,
  supplierId: p.supplier_id,
  supplierName: p.supplier_name ?? '',
  invoiceId: p.invoice_id,
  invoiceNumber: p.invoice_number ?? null,
  amount: p.amount,
  method: p.method,
  date: p.date,
  note: p.note,
  byName: p.by_name,
  at: p.created_at,
});

const invoiceOut = (r: InvoiceRow, b: Balance) => ({
  id: r.id,
  supplierId: r.supplier_id,
  supplierName: r.supplier_name ?? '',
  number: r.number,
  date: r.date,
  total: r.total,
  note: r.note,
  byName: r.by_name,
  at: r.created_at,
  updatedAt: r.updated_at,
  paid: b.paid,
  left: b.left,
  /** paid: nothing left; part: some paid; credit: nothing paid yet. */
  status: b.left <= 0 ? 'paid' : b.paid > 0 ? 'part' : 'credit',
});

const INVOICE_SELECT = 'SELECT i.*, s.name AS supplier_name FROM supplier_invoices i JOIN suppliers s ON s.id = i.supplier_id';
const LINE_SELECT = `SELECT l.*, it.name AS item_name, p.name AS place_name, t.name AS type_name FROM supplier_invoice_lines l
  LEFT JOIN store_items it ON it.id = l.item_id LEFT JOIN store_places p ON p.id = l.place_id LEFT JOIN expense_types t ON t.id = l.type`;
const PAYMENT_SELECT = `SELECT p.*, s.name AS supplier_name, i.number AS invoice_number FROM supplier_payments p
  JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN supplier_invoices i ON i.id = p.invoice_id`;

async function supplierOf(env: Env, hallId: string, id: unknown) {
  const row = await env.DB.prepare('SELECT * FROM suppliers WHERE id = ? AND hall_id = ?').bind(str(id, 60), hallId).first<SupplierRow>();
  return row ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا المورد.');
}

async function invoiceOf(env: Env, hallId: string, id: string) {
  const row = await env.DB.prepare(`${INVOICE_SELECT} WHERE i.id = ? AND i.hall_id = ?`).bind(id, hallId).first<InvoiceRow>();
  return row ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذه الفاتورة.');
}

/** An invoice with its lines, the payments made for it, and what is paid and left. */
async function invoiceFull(env: Env, hallId: string, id: string, balances?: Balances) {
  const r = await invoiceOf(env, hallId, id);
  const [lines, pays, b] = await Promise.all([
    env.DB.prepare(`${LINE_SELECT} WHERE l.invoice_id = ? ORDER BY l.position`).bind(id).all<LineRow>(),
    env.DB.prepare(`${PAYMENT_SELECT} WHERE p.invoice_id = ? ORDER BY p.date, p.created_at`).bind(id).all<PaymentRow>(),
    balances ? Promise.resolve(balances) : balancesOf(env, hallId),
  ]);
  return { ...invoiceOut(r, b.invoice(r.id)), lines: lines.results.map(lineOut), payments: pays.results.map(paymentOut) };
}

/** A supplier with every invoice (newest first) and every payment. */
async function supplierFull(env: Env, hallId: string, s: SupplierRow) {
  const [b, inv, pays] = await Promise.all([
    balancesOf(env, hallId),
    env.DB.prepare(`${INVOICE_SELECT} WHERE i.supplier_id = ? ORDER BY i.date DESC, i.created_at DESC LIMIT 500`).bind(s.id).all<InvoiceRow>(),
    env.DB.prepare(`${PAYMENT_SELECT} WHERE p.supplier_id = ? ORDER BY p.date DESC, p.created_at DESC LIMIT 500`).bind(s.id).all<PaymentRow>(),
  ]);
  return { supplier: supplierOut(s, b.supplier(s.id)), invoices: inv.results.map((r) => invoiceOut(r, b.invoice(r.id))), payments: pays.results.map(paymentOut) };
}

/* ───────────── an invoice's lines ───────────── */

type Places = Awaited<ReturnType<typeof placesOf>>;

/** The lines asked for, checked: each one into the store (a supply and its place) or an expense of a type. */
async function linesOf(env: Env, hall: HallBundle, raw: unknown, places: Places): Promise<LineIn[]> {
  if (!Array.isArray(raw) || !raw.length) fail(400, 'NO_LINES', 'اكتب سطراً واحداً على الأقل في الفاتورة.');
  const list = raw as Record<string, unknown>[];
  if (list.length > MAX_LINES) fail(400, 'TOO_MANY', `أقصى عدد للأسطر في الفاتورة ${MAX_LINES}.`);
  const ids = [...new Set(list.map((l) => str(l?.itemId, 60)).filter(Boolean))];
  const items = ids.length
    ? (await env.DB.prepare(`SELECT id, name, unit, active FROM store_items WHERE hall_id = ? AND id IN (${ids.map(() => '?').join(', ')})`).bind(hall.hall.id, ...ids).all<{ id: string; name: string; unit: string; active: number }>()).results
    : [];
  const out: LineIn[] = [];
  for (const [i, l] of list.entries()) {
    const n = i + 1;
    if (!l || typeof l !== 'object') fail(400, 'BAD_INPUT', `السطر ${n} غير صالح.`);
    const itemId = str(l.itemId, 60);
    const item = itemId ? items.find((x) => x.id === itemId) ?? fail(400, 'BAD_INPUT', `السطر ${n}: الصنف المختار غير موجود في المخزن.`) : null;
    if (item && !item.active) fail(409, 'ITEM_OFF', `السطر ${n}: «${item.name}» موقوف في المخزن. أعد تشغيله أو اختر صنفاً آخر.`);
    const name = str(l.name, 80) || item?.name || '';
    if (name.length < 2) fail(400, 'BAD_NAME', `السطر ${n}: اكتب اسم الصنف أو البيان.`);
    const qty = decimalOf(l.qty, `الكمية في السطر ${n}`, 2, 0.01, MAX_QTY);
    const unitPrice = decimalOf(l.unitPrice, `سعر الوحدة في السطر ${n}`, 3, 0, MAX_UNIT_PRICE);
    const total = Math.round(qty * unitPrice);
    const unit = str(l.unit, 20) || item?.unit || '';
    if (item) {
      const place = placeFor(hall, places, l.placeId);
      out.push({ name, qty, unit, unitPrice, total, itemId: item.id, placeId: place.id, grp: '', type: '' });
      continue;
    }
    if (!str(l.grp, 20) || !str(l.type, 60)) fail(400, 'BAD_INPUT', `السطر ${n}: اختر نوع المصروف، أو اربطه بصنف من المخزن.`);
    const t = await expenseTypeOf(env, hall, { grp: l.grp, type: l.type });
    out.push({ name, qty, unit, unitPrice, total, itemId: null, placeId: null, grp: t.grp, type: t.type });
  }
  return out;
}

/** What each place of the store gains (or loses, below zero) when `before` lines become `after` lines. */
function stockChange(before: { item_id: string | null; place_id: string | null; qty: number }[], after: LineIn[]) {
  const change = new Map<string, { itemId: string; placeId: string; delta: number }>();
  const add = (itemId: string, placeId: string, delta: number) => {
    const k = `${itemId}|${placeId}`;
    const c = change.get(k) ?? { itemId, placeId, delta: 0 };
    c.delta = Math.round((c.delta + delta) * 100) / 100;
    change.set(k, c);
  };
  for (const l of before) if (l.item_id && l.place_id) add(l.item_id, l.place_id, -l.qty);
  for (const l of after) if (l.itemId && l.placeId) add(l.itemId, l.placeId, l.qty);
  return [...change.values()].filter((c) => c.delta !== 0);
}

/** Refuses a change that would take a place below zero: what came in with the invoice has since gone out. */
async function enoughFor(env: Env, change: ReturnType<typeof stockChange>, doing: string) {
  for (const c of change.filter((x) => x.delta < 0)) {
    const row = await env.DB
      .prepare('SELECT COALESCE(s.qty, 0) AS qty, i.name, i.unit, p.name AS place FROM store_items i JOIN store_places p ON p.id = ?2 LEFT JOIN store_stock s ON s.item_id = i.id AND s.place_id = p.id WHERE i.id = ?1')
      .bind(c.itemId, c.placeId)
      .first<{ qty: number; name: string; unit: string; place: string }>();
    if ((row?.qty ?? 0) < -c.delta - 0.001) {
      fail(409, 'STOCK_USED', `خرج من «${row?.name ?? ''}» في «${row?.place ?? ''}» بعد هذه الفاتورة، والموجود الآن ${qtyText(row?.qty ?? 0, row?.unit ?? '')} فقط، فلا يمكن ${doing}. سجّل ما دخل فعلاً أو صحّح حركات الخروج أولاً.`);
    }
  }
}

/** SQL (with its binds) that holds while every place losing stock still has enough. */
const enoughSql = (change: ReturnType<typeof stockChange>) => {
  const short = change.filter((c) => c.delta < 0);
  return {
    sql: short.map(() => 'EXISTS (SELECT 1 FROM store_stock WHERE item_id = ? AND place_id = ? AND qty >= ? - 0.001)').join(' AND ') || '1',
    binds: short.flatMap((c) => [c.itemId, c.placeId, -c.delta]),
  };
};

/**
 * Writes an invoice's lines, and the store movements of the lines that go into
 * the store: on the invoice's date, at their cost, from the supplier.
 */
function lineStatements(env: Env, hallId: string, inv: { id: string; number: string; date: ISO; supplierName: string }, lines: LineIn[], by: string, now: number) {
  const db = env.DB;
  const note = inv.number ? `فاتورة مورد رقم ${inv.number}` : 'فاتورة مورد';
  return lines.flatMap((l, i) => {
    const id = uid();
    const moveId = l.itemId ? uid() : null;
    return [
      db
        .prepare(
          `INSERT INTO supplier_invoice_lines (id, invoice_id, hall_id, position, name, qty, unit, unit_price, total, item_id, place_id, move_id, grp, type)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, inv.id, hallId, i, l.name, l.qty, l.unit, l.unitPrice, l.total, l.itemId, l.placeId, moveId, l.grp, l.type),
      ...(l.itemId
        ? [
            db
              .prepare(
                `INSERT INTO store_moves (id, hall_id, item_id, place_id, kind, qty, cost, party, booking_id, date, note, by_name, created_at, invoice_id)
                 VALUES (?, ?, ?, ?, 'in', ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
              )
              .bind(moveId, hallId, l.itemId, l.placeId, l.qty, l.total, inv.supplierName.slice(0, 60), inv.date, note, by, now, inv.id),
          ]
        : []),
    ];
  });
}

/** Each place's count changed by the difference, and each supply's total made the sum of its places again. */
function countStatements(env: Env, hallId: string, change: ReturnType<typeof stockChange>) {
  const items = [...new Set(change.map((c) => c.itemId))];
  return [...change.map((c) => stockStatement(env.DB, { hallId, itemId: c.itemId, placeId: c.placeId, delta: c.delta }, '1')), ...items.map((id) => totalStatement(env.DB, id))];
}

/* ───────────── routes ───────────── */

export function suppliersRoutes(app: App) {
  const base = '/api/owner/halls/:id/accounts';

  /** Every supplier, with what was bought, paid and is left; and all the hall owes its suppliers. */
  app.get(`${base}/suppliers`, async (c) => {
    const { hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const [rows, b] = await Promise.all([
      c.env.DB.prepare('SELECT * FROM suppliers WHERE hall_id = ? ORDER BY active DESC, name').bind(hallId).all<SupplierRow>(),
      balancesOf(c.env, hallId),
    ]);
    return c.json({ suppliers: rows.results.map((s) => supplierOut(s, b.supplier(s.id))), owed: b.owed });
  });

  app.post(`${base}/suppliers`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM suppliers WHERE hall_id = ?').bind(hallId).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_SUPPLIERS) fail(409, 'TOO_MANY', `أقصى عدد للموردين ${MAX_SUPPLIERS}.`);
    const name = str(b.name, 80);
    if (name.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم المورد.');
    if (await c.env.DB.prepare('SELECT 1 AS x FROM suppliers WHERE hall_id = ? AND name = ?').bind(hallId, name).first()) fail(409, 'NAME_TAKEN', 'يوجد مورد بهذا الاسم.');
    const id = uid();
    const row = { id, hall_id: hallId, name, phone: supplierPhone(b.phone), supplies: str(b.supplies, 120), notes: str(b.notes, 300), active: 1, created_at: Date.now() };
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO suppliers (id, hall_id, name, phone, supplies, notes, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)').bind(id, hallId, row.name, row.phone, row.supplies, row.notes, row.created_at),
      audit(c.env, user, 'accounts.supplier', hallId, name),
    ]);
    return c.json(supplierOut(row, { invoiced: 0, paid: 0, left: 0, invoices: 0, open: 0, last: null }));
  });

  /** A new name, number, what they supply, notes; or retired (kept, with its account) and back. */
  app.patch(`${base}/suppliers/:supplier`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const s = await supplierOf(c.env, hallId, c.req.param('supplier'));
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (b.name !== undefined) {
      const name = str(b.name, 80);
      if (name.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم المورد.');
      if (await c.env.DB.prepare('SELECT 1 AS x FROM suppliers WHERE hall_id = ? AND name = ? AND id != ?').bind(hallId, name, s.id).first()) fail(409, 'NAME_TAKEN', 'يوجد مورد بهذا الاسم.');
      put('name', name);
    }
    if (b.phone !== undefined) put('phone', supplierPhone(b.phone));
    if (b.supplies !== undefined) put('supplies', str(b.supplies, 120));
    if (b.notes !== undefined) put('notes', str(b.notes, 300));
    if (b.active !== undefined) put('active', b.active ? 1 : 0);
    if (set.length) {
      await c.env.DB.batch([
        c.env.DB.prepare(`UPDATE suppliers SET ${set.join(', ')} WHERE id = ?`).bind(...binds, s.id),
        audit(c.env, user, 'accounts.supplier.update', hallId, `${s.name}: ${Object.keys(b).join(',')}`),
      ]);
    }
    const row = await supplierOf(c.env, hallId, s.id);
    return c.json(supplierOut(row, (await balancesOf(c.env, hallId)).supplier(s.id)));
  });

  /** A supplier added by mistake goes; one with invoices or payments is retired instead, so its account stays. */
  app.delete(`${base}/suppliers/:supplier`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const s = await supplierOf(c.env, hallId, c.req.param('supplier'));
    const used = await c.env.DB.prepare('SELECT 1 AS x FROM supplier_invoices WHERE supplier_id = ?1 UNION ALL SELECT 1 FROM supplier_payments WHERE supplier_id = ?1 LIMIT 1').bind(s.id).first();
    if (used) fail(409, 'IN_USE', 'لهذا المورد فواتير أو دفعات. أوقفه بدلاً من حذفه حتى يبقى كشف حسابه.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM suppliers WHERE id = ?').bind(s.id), audit(c.env, user, 'accounts.supplier.remove', hallId, s.name)]);
    return c.json({ ok: true });
  });

  /** One supplier: every invoice with what is left of it, and every payment. */
  app.get(`${base}/suppliers/:supplier`, async (c) => {
    const { hall } = await suppliersHall(c);
    return c.json(await supplierFull(c.env, hall.hall.id, await supplierOf(c.env, hall.hall.id, c.req.param('supplier'))));
  });

  /**
   * The supplier's statement (كشف حساب): invoices and payments in order, and
   * what the hall owed after each. ?from= starts from the balance of the day before.
   */
  app.get(`${base}/suppliers/:supplier/statement`, async (c) => {
    const { hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const s = await supplierOf(c.env, hallId, c.req.param('supplier'));
    const from = c.req.query('from') || null;
    const to = c.req.query('to') || today(c.env);
    if ((from && !isISO(from)) || !isISO(to) || (from && to < from)) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
    const start = from ?? '0000-01-01';
    const [before, inv, lines, pays] = await c.env.DB.batch([
      c.env.DB
        .prepare(
          `SELECT (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ?1 AND date < ?2) - (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ?1 AND date < ?2) AS n`,
        )
        .bind(s.id, start),
      c.env.DB.prepare('SELECT * FROM supplier_invoices WHERE supplier_id = ? AND date BETWEEN ? AND ? ORDER BY date, created_at').bind(s.id, start, to),
      c.env.DB
        .prepare('SELECT l.invoice_id, l.name FROM supplier_invoice_lines l JOIN supplier_invoices i ON i.id = l.invoice_id WHERE i.supplier_id = ? AND i.date BETWEEN ? AND ? ORDER BY l.position')
        .bind(s.id, start, to),
      c.env.DB.prepare(`${PAYMENT_SELECT} WHERE p.supplier_id = ? AND p.date BETWEEN ? AND ? ORDER BY p.date, p.created_at`).bind(s.id, start, to),
    ]);
    const names = new Map<string, string[]>();
    for (const l of lines.results as { invoice_id: string; name: string }[]) names.set(l.invoice_id, [...(names.get(l.invoice_id) ?? []), l.name]);
    const opening = (before.results[0] as { n: number }).n;
    const rows = [
      ...(inv.results as InvoiceRow[]).map((r) => {
        const what = names.get(r.id) ?? [];
        return {
          date: r.date,
          at: r.created_at,
          kind: 'invoice' as const,
          id: r.id,
          label: r.number ? `فاتورة رقم ${r.number}` : 'فاتورة',
          detail: what.length > 3 ? `${what.slice(0, 3).join('، ')} و${what.length - 3} غيرها` : what.join('، '),
          debit: r.total,
          credit: 0,
        };
      }),
      ...(pays.results as PaymentRow[]).map((p) => ({
        date: p.date,
        at: p.created_at,
        kind: 'payment' as const,
        id: p.id,
        label: p.invoice_id ? (p.invoice_number ? `دفعة عن فاتورة رقم ${p.invoice_number}` : 'دفعة عن فاتورة') : 'دفعة على الحساب',
        detail: [METHOD_TEXT[p.method] ?? '', p.note].filter(Boolean).join(' · '),
        debit: 0,
        credit: p.amount,
      })),
    ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at));
    let balance = opening;
    const out = rows.map((r) => ({ date: r.date, kind: r.kind, id: r.id, label: r.label, detail: r.detail, debit: r.debit, credit: r.credit, balance: (balance += r.debit - r.credit) }));
    const b = await balancesOf(c.env, hallId);
    return c.json({
      supplier: supplierOut(s, b.supplier(s.id)),
      from,
      to,
      opening,
      rows: out,
      totals: { invoiced: out.reduce((n, r) => n + r.debit, 0), paid: out.reduce((n, r) => n + r.credit, 0) },
      closing: balance,
    });
  });

  /** What a new invoice can name: the suppliers, the store's supplies and places, and the types of expense. */
  app.get(`${base}/purchases/form`, async (c) => {
    const { hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const db = c.env.DB;
    const [suppliers, items, stock, own, places] = await Promise.all([
      db.prepare('SELECT id, name, supplies, active FROM suppliers WHERE hall_id = ? ORDER BY active DESC, name').bind(hallId).all<{ id: string; name: string; supplies: string; active: number }>(),
      db.prepare('SELECT id, name, unit, qty, active FROM store_items WHERE hall_id = ? ORDER BY active DESC, name').bind(hallId).all<{ id: string; name: string; unit: string; qty: number; active: number }>(),
      db.prepare('SELECT item_id, place_id, qty FROM store_stock WHERE hall_id = ?').bind(hallId).all<{ item_id: string; place_id: string; qty: number }>(),
      db.prepare('SELECT id, grp, name, active FROM expense_types WHERE hall_id = ? ORDER BY grp, created_at').bind(hallId).all<{ id: string; grp: Group; name: string; active: number }>(),
      placesOf(c.env, hallId),
    ]);
    const multi = allowedFeatures(hall.hall).multiStore;
    return c.json({
      suppliers: suppliers.results.map((s) => ({ id: s.id, name: s.name, supplies: s.supplies, active: !!s.active })),
      items: items.results.map((i) => ({ id: i.id, name: i.name, unit: i.unit, qty: i.qty, active: !!i.active, stock: stock.results.filter((s) => s.item_id === i.id).map((s) => ({ placeId: s.place_id, qty: s.qty })) })),
      /** Where a supply can go: the main place, and the others while the hall may keep more than one. */
      places: places.filter((p) => multi || p.id === mainOf(hallId)).map((p) => ({ id: p.id, name: p.name, main: p.id === mainOf(hallId), active: !!p.active })),
      types: {
        groups: GROUPS.map((g) => ({ key: g, name: GROUP_TEXT[g] })),
        presets: PRESET_TYPES,
        custom: own.results.map((t) => ({ id: t.id, grp: t.grp, name: t.name, active: !!t.active })),
        canAdd: allowedFeatures(hall.hall).expenseTypes,
      },
    });
  });

  /** Invoices of a stretch of days (?supplierId= for one supplier), with what is left of each; and what was paid to suppliers in those days. */
  app.get(`${base}/purchases`, async (c) => {
    const { hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const { from, to } = rangeOf(c);
    const supplierId = str(c.req.query('supplierId'), 60);
    const [rows, paid, b] = await Promise.all([
      c.env.DB
        .prepare(`${INVOICE_SELECT} WHERE i.hall_id = ? AND i.date BETWEEN ? AND ? ${supplierId ? 'AND i.supplier_id = ?' : ''} ORDER BY i.date DESC, i.created_at DESC LIMIT 500`)
        .bind(hallId, from, to, ...(supplierId ? [supplierId] : []))
        .all<InvoiceRow>(),
      c.env.DB
        .prepare(`SELECT COALESCE(SUM(amount), 0) AS n, COUNT(*) AS k FROM supplier_payments WHERE hall_id = ? AND date BETWEEN ? AND ? ${supplierId ? 'AND supplier_id = ?' : ''}`)
        .bind(hallId, from, to, ...(supplierId ? [supplierId] : []))
        .first<{ n: number; k: number }>(),
      balancesOf(c.env, hallId),
    ]);
    const invoices = rows.results.map((r) => invoiceOut(r, b.invoice(r.id)));
    return c.json({
      from,
      to,
      invoices,
      total: invoices.reduce((n, i) => n + i.total, 0),
      left: invoices.reduce((n, i) => n + i.left, 0),
      /** Money paid to suppliers in these days, for any invoice. */
      paid: { amount: paid?.n ?? 0, payments: paid?.k ?? 0 },
      owed: b.owed,
    });
  });

  app.get(`${base}/purchases/:invoice`, async (c) => {
    const { hall } = await suppliersHall(c);
    return c.json(await invoiceFull(c.env, hall.hall.id, c.req.param('invoice')));
  });

  /**
   * A supplier's invoice: its lines go into the store (on its date, into the
   * place chosen) or are expenses of their type. `payment` records what was
   * paid at once; the rest stays on credit.
   */
  app.post(`${base}/purchases`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const s = await supplierOf(c.env, hallId, b.supplierId);
    if (!s.active) fail(409, 'SUPPLIER_OFF', `«${s.name}» موقوف. أعد تشغيله أولاً لتسجّل له فاتورة.`);
    const date = dayOf(c.env, b.date);
    const number = str(b.number, 40);
    const lines = await linesOf(c.env, hall, b.lines, await placesOf(c.env, hallId));
    const total = lines.reduce((n, l) => n + l.total, 0);
    if (total < 1) fail(400, 'BAD_INPUT', 'مجموع الفاتورة صفر. اكتب أسعار الأصناف.');
    if (total > MAX_MONEY) fail(400, 'BAD_INPUT', 'مجموع الفاتورة كبير جداً.');
    const pay = b.payment && typeof b.payment === 'object' ? (b.payment as Record<string, unknown>) : null;
    const paid = pay ? { amount: num(pay.amount, 1, total, 'المدفوع الآن'), method: pick(PAY_METHODS, pay.method, 'cash'), date: pay.date ? dayOf(c.env, pay.date) : date, note: str(pay.note, 200) } : null;
    const id = uid();
    const now = Date.now();
    const by = user.name ?? '';
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO supplier_invoices (id, hall_id, supplier_id, number, date, total, note, by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hallId, s.id, number, date, total, str(b.note, 200), by, now, now),
      ...lineStatements(c.env, hallId, { id, number, date, supplierName: s.name }, lines, by, now),
      ...countStatements(c.env, hallId, stockChange([], lines)),
      ...(paid
        ? [
            c.env.DB
              .prepare('INSERT INTO supplier_payments (id, hall_id, supplier_id, invoice_id, amount, method, date, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
              .bind(uid(), hallId, s.id, id, paid.amount, paid.method, paid.date, paid.note, by, now + 1),
          ]
        : []),
      audit(c.env, user, 'accounts.purchase', hallId, `${s.name}${number ? ` #${number}` : ''}: ${total}${paid ? ` (paid ${paid.amount})` : ''}`),
    ]);
    return c.json(await invoiceFull(c.env, hallId, id));
  });

  /**
   * An invoice changed: its supplier, number, date or note, and (when `lines` is
   * sent) all its lines. The store follows the difference; refused when what
   * came in has since gone out, or when more is paid than the invoice comes to.
   */
  app.patch(`${base}/purchases/:invoice`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const db = c.env.DB;
    const inv = await invoiceOf(c.env, hallId, c.req.param('invoice'));
    const s = b.supplierId === undefined ? await supplierOf(c.env, hallId, inv.supplier_id) : await supplierOf(c.env, hallId, b.supplierId);
    const moved = s.id !== inv.supplier_id;
    if (moved && !s.active) fail(409, 'SUPPLIER_OFF', `«${s.name}» موقوف. أعد تشغيله أولاً.`);
    const date = b.date === undefined ? inv.date : dayOf(c.env, b.date);
    const number = b.number === undefined ? inv.number : str(b.number, 40);
    const note = b.note === undefined ? inv.note : str(b.note, 200);
    const old = (await db.prepare('SELECT * FROM supplier_invoice_lines WHERE invoice_id = ? ORDER BY position').bind(inv.id).all<LineRow>()).results;
    // Lines not sent stay as they are (their movements follow a new date, number or supplier).
    const lines: LineIn[] =
      b.lines === undefined
        ? old.map((l) => ({ name: l.name, qty: l.qty, unit: l.unit, unitPrice: l.unit_price, total: l.total, itemId: l.item_id, placeId: l.place_id, grp: l.grp, type: l.type }))
        : await linesOf(c.env, hall, b.lines, await placesOf(c.env, hallId));
    const total = lines.reduce((n, l) => n + l.total, 0);
    if (total < 1) fail(400, 'BAD_INPUT', 'مجموع الفاتورة صفر. اكتب أسعار الأصناف.');
    if (total > MAX_MONEY) fail(400, 'BAD_INPUT', 'مجموع الفاتورة كبير جداً.');
    // What is paid must still fit: on this invoice, and on what the supplier (or the one it leaves) is owed.
    const sums = await db
      .prepare(
        `SELECT (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE invoice_id = ?1) AS pinned,
                (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ?2) AS paid,
                (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ?2 AND id != ?1) AS others`,
      )
      .bind(inv.id, inv.supplier_id)
      .first<{ pinned: number; paid: number; others: number }>();
    if (moved && sums!.pinned) fail(409, 'HAS_PAYMENTS', 'على هذه الفاتورة دفعات مسجّلة. احذفها أولاً لتنقل الفاتورة إلى مورد آخر.');
    if (sums!.pinned > total) fail(409, 'PAID_OVER', `المدفوع على هذه الفاتورة ${sums!.pinned} د.ل، أكثر من مجموعها الجديد.`);
    if (sums!.paid > sums!.others + (moved ? 0 : total)) fail(409, 'PAID_OVER', 'دفعات المورد تغطّي هذه الفاتورة. احذف دفعة أو عدّلها أولاً.');
    const change = stockChange(old, lines);
    await enoughFor(c.env, change, 'تعديل الفاتورة هكذا');
    const enough = enoughSql(change);
    const now = Date.now();
    const by = user.name ?? '';
    await guarded(c.env, [
      unless(
        c.env,
        `EXISTS (SELECT 1 FROM supplier_invoices WHERE id = ? AND updated_at = ?) AND ${enough.sql}
         AND (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE invoice_id = ?) <= ?
         AND (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ?) <= (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ? AND id != ?) + ?`,
        [inv.id, inv.updated_at, ...enough.binds, inv.id, total, inv.supplier_id, inv.supplier_id, inv.id, moved ? 0 : total],
      ),
      db.prepare('DELETE FROM store_moves WHERE invoice_id = ?').bind(inv.id),
      db.prepare('DELETE FROM supplier_invoice_lines WHERE invoice_id = ?').bind(inv.id),
      db.prepare('UPDATE supplier_invoices SET supplier_id = ?, number = ?, date = ?, total = ?, note = ?, updated_at = ? WHERE id = ?').bind(s.id, number, date, total, note, now, inv.id),
      ...lineStatements(c.env, hallId, { id: inv.id, number, date, supplierName: s.name }, lines, by, now),
      ...countStatements(c.env, hallId, change),
      audit(c.env, user, 'accounts.purchase.update', hallId, `${s.name}${number ? ` #${number}` : ''}: ${inv.total} → ${total}`),
    ]);
    return c.json(await invoiceFull(c.env, hallId, inv.id));
  });

  /** An invoice written by mistake: what it brought into the store goes back out. Its payments go first. */
  app.delete(`${base}/purchases/:invoice`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const db = c.env.DB;
    const inv = await invoiceOf(c.env, hallId, c.req.param('invoice'));
    const sums = await db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM supplier_payments WHERE invoice_id = ?1) AS pinned,
                (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ?2) AS paid,
                (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ?2 AND id != ?1) AS others`,
      )
      .bind(inv.id, inv.supplier_id)
      .first<{ pinned: number; paid: number; others: number }>();
    if (sums!.pinned) fail(409, 'HAS_PAYMENTS', 'على هذه الفاتورة دفعات مسجّلة. احذف دفعاتها أولاً، فيرجع مالها إلى دفتر اليومية، ثم احذف الفاتورة.');
    if (sums!.paid > sums!.others) fail(409, 'PAID_OVER', 'دفعات المورد على الحساب تغطّي هذه الفاتورة. احذف دفعة أو عدّلها أولاً.');
    const old = (await db.prepare('SELECT * FROM supplier_invoice_lines WHERE invoice_id = ?').bind(inv.id).all<LineRow>()).results;
    const change = stockChange(old, []);
    await enoughFor(c.env, change, 'حذف الفاتورة');
    const enough = enoughSql(change);
    await guarded(c.env, [
      unless(
        c.env,
        `EXISTS (SELECT 1 FROM supplier_invoices WHERE id = ? AND updated_at = ?) AND ${enough.sql}
         AND NOT EXISTS (SELECT 1 FROM supplier_payments WHERE invoice_id = ?)
         AND (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ?) <= (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ? AND id != ?)`,
        [inv.id, inv.updated_at, ...enough.binds, inv.id, inv.supplier_id, inv.supplier_id, inv.id],
      ),
      db.prepare('DELETE FROM store_moves WHERE invoice_id = ?').bind(inv.id),
      db.prepare('DELETE FROM supplier_invoice_lines WHERE invoice_id = ?').bind(inv.id),
      db.prepare('DELETE FROM supplier_invoices WHERE id = ?').bind(inv.id),
      ...countStatements(c.env, hallId, change),
      audit(c.env, user, 'accounts.purchase.remove', hallId, `${inv.supplier_name ?? ''}${inv.number ? ` #${inv.number}` : ''}: ${inv.total}`),
    ]);
    return c.json({ ok: true });
  });

  /* ── payments ── */

  /** Checks a payment: never more than is left on its invoice, or on the supplier's account. */
  const paymentLimit = async (env: Env, hallId: string, supplierId: string, invoiceId: string | null, already = 0) => {
    const b = await balancesOf(env, hallId);
    return invoiceId ? b.invoice(invoiceId).left + already : b.supplier(supplierId).left + already;
  };

  /** Money paid to a supplier, for one invoice (`invoiceId`) or on its account (settling the oldest invoices first). */
  app.post(`${base}/suppliers/:supplier/payments`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const s = await supplierOf(c.env, hallId, c.req.param('supplier'));
    const inv = b.invoiceId ? await invoiceOf(c.env, hallId, str(b.invoiceId, 60)) : null;
    if (inv && inv.supplier_id !== s.id) fail(400, 'BAD_INPUT', 'هذه الفاتورة ليست لهذا المورد.');
    const invoiceId = inv?.id ?? null;
    const amount = num(b.amount, 1, MAX_MONEY, 'المبلغ');
    const limit = await paymentLimit(c.env, hallId, s.id, invoiceId);
    if (limit <= 0) fail(409, 'NOTHING_LEFT', invoiceId ? 'هذه الفاتورة مدفوعة كاملة.' : `لا شيء باقٍ لـ«${s.name}».`);
    if (amount > limit) fail(409, 'TOO_MUCH', `الباقي ${invoiceId ? 'على هذه الفاتورة' : `لـ«${s.name}»`} ${limit} د.ل فقط.`);
    const method = pick(PAY_METHODS, b.method, 'cash');
    const date = dayOf(c.env, b.date);
    const id = uid();
    const fits = `(SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ?) + ? <= (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ?)`;
    const fitsInvoice = invoiceId ? ' AND (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE invoice_id = ?) + ? <= (SELECT total FROM supplier_invoices WHERE id = ?)' : '';
    const results = await c.env.DB.batch([
      c.env.DB
        .prepare(`INSERT INTO supplier_payments (id, hall_id, supplier_id, invoice_id, amount, method, date, note, by_name, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${fits}${fitsInvoice}`)
        .bind(id, hallId, s.id, invoiceId, amount, method, date, str(b.note, 200), user.name ?? '', Date.now(), s.id, amount, s.id, ...(invoiceId ? [invoiceId, amount, invoiceId] : [])),
      audit(c.env, user, 'accounts.supplier_payment', hallId, `${s.name}: ${amount} ${method}`),
    ]);
    if (!results[0].meta.changes) fail(409, 'CHANGED', 'تغيّرت دفعات هذا المورد في هذه اللحظة. حدّث الصفحة وحاول مرة أخرى.');
    const p = await c.env.DB.prepare(`${PAYMENT_SELECT} WHERE p.id = ?`).bind(id).first<PaymentRow>();
    return c.json({ payment: paymentOut(p!), supplier: supplierOut(s, (await balancesOf(c.env, hallId)).supplier(s.id)) });
  });

  /** A payment's amount, day, way or note corrected. */
  app.patch(`${base}/supplier-payments/:payment`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const p = await c.env.DB.prepare(`${PAYMENT_SELECT} WHERE p.id = ? AND p.hall_id = ?`).bind(c.req.param('payment'), hallId).first<PaymentRow>();
    if (!p) fail(404, 'NOT_FOUND', 'لم نعثر على هذه الدفعة.');
    const amount = b.amount === undefined ? p!.amount : num(b.amount, 1, MAX_MONEY, 'المبلغ');
    if (amount > p!.amount) {
      const limit = await paymentLimit(c.env, hallId, p!.supplier_id, p!.invoice_id, p!.amount);
      if (amount > limit) fail(409, 'TOO_MUCH', `أقصى ما تكون عليه هذه الدفعة ${limit} د.ل.`);
    }
    const method = b.method === undefined ? p!.method : pick(PAY_METHODS, b.method, 'cash');
    const date = b.date === undefined ? p!.date : dayOf(c.env, b.date);
    const note = b.note === undefined ? p!.note : str(b.note, 200);
    const fits = `(SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = ? AND id != ?) + ? <= (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = ?)`;
    const fitsInvoice = p!.invoice_id ? ' AND (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE invoice_id = ? AND id != ?) + ? <= (SELECT total FROM supplier_invoices WHERE id = ?)' : '';
    const results = await c.env.DB.batch([
      c.env.DB
        .prepare(`UPDATE supplier_payments SET amount = ?, method = ?, date = ?, note = ? WHERE id = ? AND ${fits}${fitsInvoice}`)
        .bind(amount, method, date, note, p!.id, p!.supplier_id, p!.id, amount, p!.supplier_id, ...(p!.invoice_id ? [p!.invoice_id, p!.id, amount, p!.invoice_id] : [])),
      audit(c.env, user, 'accounts.supplier_payment.update', hallId, `${p!.supplier_name}: ${p!.amount} → ${amount}`),
    ]);
    if (!results[0].meta.changes) fail(409, 'CHANGED', 'تغيّرت دفعات هذا المورد في هذه اللحظة. حدّث الصفحة وحاول مرة أخرى.');
    const row = await c.env.DB.prepare(`${PAYMENT_SELECT} WHERE p.id = ?`).bind(p!.id).first<PaymentRow>();
    return c.json(paymentOut(row!));
  });

  /** A payment written by mistake: its money is back in the register for its day, and the invoice owed again. */
  app.delete(`${base}/supplier-payments/:payment`, async (c) => {
    const { user, hall } = await suppliersHall(c);
    const hallId = hall.hall.id;
    const p = await c.env.DB.prepare(`${PAYMENT_SELECT} WHERE p.id = ? AND p.hall_id = ?`).bind(c.req.param('payment'), hallId).first<PaymentRow>();
    if (!p) fail(404, 'NOT_FOUND', 'لم نعثر على هذه الدفعة.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM supplier_payments WHERE id = ?').bind(p!.id),
      audit(c.env, user, 'accounts.supplier_payment.remove', hallId, `${p!.supplier_name}: ${p!.amount} (${p!.date})`),
    ]);
    return c.json({ ok: true });
  });
}
