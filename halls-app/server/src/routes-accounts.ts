import { body, type App, type Ctx } from './app';
import { allows } from './auth';
import { PAY_METHODS, audit, transferOf } from './bookings';
import { allowedFeatures, loadHall, type HallBundle } from './halls';
import { GROUPS, GROUP_TEXT, LEGACY, PRESET_TYPES, legacyCategory, presetOf, type Group } from './expenses';
import { wagesOwed } from './routes-ledger';
import { hallOf } from './routes-owner';
import { PAPER_KINDS, clockText, escape, logoMark, longDate, moneyText, paidPercent, paperPage, paperPolicy, type PaperKind } from './papers';
import { erpOn } from './routes-staff';
import { addDays, addressWords, guestsWords, arDate, fail, isISO, localClock, num, str, uid, type Env, type ISO } from './util';

/** What the hall spends on, in the order a statement lists it. */
export const EXPENSE_CATEGORIES = ['food', 'supplies', 'utilities', 'maintenance', 'rent', 'wages', 'marketing', 'other'] as const;
const METHODS = PAY_METHODS;
const LIVE = ['tentative', 'review', 'confirmed'];
export const MAX_MONEY = 10_000_000;
const MAX_REPORT_DAYS = 370;
const MAX_CHARGES = 30;
const MAX_DAMAGES = 30;
const MAX_TERMS = 3000;
/** How long an invoice link opens, in seconds. */
const INVOICE_TTL = 15 * 60;

const METHOD_TEXT: Record<(typeof METHODS)[number], string> = { cash: 'نقداً', transfer: 'تحويل', card: 'بطاقة', cheque: 'صك', other: 'أخرى' };
const UNIT_WORD: Record<string, string> = { person: 'شخص', tray: 'صينية', piece: 'قطعة', kg: 'كيلو', event: 'للمناسبة' };

type DayRow = {
  id: string;
  code: string;
  group_id: string | null;
  date: ISO;
  slot_label: string;
  start_min: number;
  end_min: number;
  status: string;
  event_type: string;
  guests: number;
  guests_kind: string;
  customer_name: string;
  customer_phone: string;
  price: number;
  list_price: number | null;
  deposit: number;
  source: string;
  created_at: number;
  receipt_at: number | null;
  refund_due: number;
  refunded_at: number | null;
  confirmed_at: number | null;
  contact1_name: string;
  contact1_phone: string;
  contact2_name: string;
  contact2_phone: string;
};
const DAY_COLS =
  'id, code, group_id, date, slot_label, start_min, end_min, status, event_type, guests, guests_kind, customer_name, customer_phone, price, list_price, deposit, source, created_at, receipt_at, refund_due, refunded_at, confirmed_at, contact1_name, contact1_phone, contact2_name, contact2_phone';

type PaymentRow = {
  id: string;
  booking_id: string;
  kind: 'in' | 'refund';
  amount: number;
  method: (typeof METHODS)[number];
  date: ISO;
  note: string;
  by_name: string;
  created_at: number;
  bank_from: string;
  bank_to: string;
  reference: string;
};
type RequirementRow = { id: string; name: string; qty: number; unit: string; price: number; note: string };
type ChargeRow = { id: string; booking_id: string; label: string; amount: number; by_name: string; created_at: number };
/** Something damaged or lost at an event: its whole cost, and the customer's share of it. */
type DamageRow = { id: string; hall_id: string; booking_id: string; what: string; cost: number; customer_share: number; date: ISO; note: string; by_name: string; created_at: number };
type FoodRow = { name: string; unit: string; qty: number; price: number };
type ExpenseRow = {
  id: string;
  category: (typeof EXPENSE_CATEGORIES)[number];
  grp: Group;
  type: string;
  type_name?: string | null;
  amount: number;
  date: ISO;
  party: string;
  note: string;
  booking_id: string | null;
  booking_code?: string | null;
  booking_customer?: string | null;
  /** Set on the hall's share of a damage: it follows the damage, and is changed from there. */
  damage_id?: string | null;
  by_name: string;
  created_at: number;
};

/* ───────────── checks ───────────── */

/** A hall's accounts: for its owner, and employees allowed to keep them. */
export async function accountsHall(c: Ctx) {
  const got = await hallOf(c, 'accounts');
  erpOn(got.hall);
  return got;
}

/** Damage at events is a part the developers allow per hall. */
function damagesOn(hall: HallBundle) {
  if (!allowedFeatures(hall.hall).damages) fail(403, 'NOT_ALLOWED', 'الأضرار غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
}

export const pick = <T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] => (list.includes(v as never) ? (v as T[number]) : fallback);
export const today = (env: Env) => localClock(Date.now(), env.TIMEZONE).date;

/** A day the money changed hands: today unless given, never in the future. */
export function dayOf(env: Env, v: unknown): ISO {
  const now = today(env);
  if (v === undefined || v === null || v === '') return now;
  if (!isISO(v)) fail(400, 'BAD_DATE', 'تاريخ غير صحيح.');
  if ((v as ISO) > addDays(now, 1)) fail(400, 'BAD_DATE', 'لا يُسجَّل مبلغ بتاريخ قادم.');
  return v as ISO;
}

export function rangeOf(c: Ctx): { from: ISO; to: ISO } {
  const from = c.req.query('from');
  const to = c.req.query('to') ?? from;
  if (!isISO(from) || !isISO(to) || to! < from!) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
  if (to! > addDays(from!, MAX_REPORT_DAYS)) fail(400, 'BAD_DATE', 'أقصى مدة سنة.');
  return { from: from!, to: to! };
}

/* ───────────── one booking's account ───────────── */

/** Every day of the booking a day belongs to; the first is the one that holds the account. */
async function daysOf(env: Env, hallId: string, id: string): Promise<{ lead: DayRow; days: DayRow[] }> {
  const one = await env.DB.prepare('SELECT id, group_id FROM bookings WHERE id = ? AND hall_id = ?').bind(id, hallId).first<{ id: string; group_id: string | null }>();
  if (!one) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
  const leadId = one!.group_id ?? one!.id;
  const rows = await env.DB.prepare(`SELECT ${DAY_COLS} FROM bookings WHERE hall_id = ? AND (id = ? OR group_id = ?) ORDER BY date`).bind(hallId, leadId, leadId).all<DayRow>();
  const days = rows.results;
  return { lead: days.find((d) => d.id === leadId) ?? days[0], days };
}

/**
 * The deposit: it came in once the hall confirmed the booking (or owes it
 * back), and stays in the account, even if the booking is cancelled later,
 * until it is given back. It came on the day the customer sent the receipt (a
 * booking typed in by the hall: the day it was confirmed).
 */
function depositOf(env: Env, lead: DayRow, days: DayRow[]) {
  const amount = days.reduce((n, d) => n + d.deposit, 0);
  const came = days.some((d) => d.status === 'confirmed' || d.confirmed_at || d.refund_due || d.refunded_at);
  const backAt = days.map((d) => d.refunded_at).find((t) => !!t) ?? null;
  return {
    amount: came ? amount : 0,
    date: localClock((lead.source === 'app' ? lead.receipt_at : null) ?? lead.confirmed_at ?? lead.created_at, env.TIMEZONE).date,
    method: lead.source === 'app' ? ('transfer' as const) : ('cash' as const),
    back: came && backAt ? { amount, date: localClock(backAt, env.TIMEZONE).date } : null,
    owed: came && !backAt && days.some((d) => !!d.refund_due),
  };
}

const qtyText = (qty: number, unit: string) => (unit === 'event' ? (qty === 1 ? 'للمناسبة' : `${qty} × للمناسبة`) : `${qty} ${UNIT_WORD[unit] ?? ''}`);

async function accountOf(env: Env, hallId: string, id: string, withPhone: boolean) {
  const { lead, days } = await daysOf(env, hallId, id);
  const ids = days.map((d) => d.id);
  const marks = ids.map(() => '?').join(', ');
  const [food, charges, payments, extras, damaged] = await env.DB.batch([
    env.DB.prepare(`SELECT name, unit, qty, price FROM booking_food WHERE booking_id IN (${marks}) ORDER BY created_at`).bind(...ids),
    env.DB.prepare('SELECT * FROM booking_charges WHERE booking_id = ? ORDER BY created_at').bind(lead.id),
    env.DB.prepare('SELECT * FROM booking_payments WHERE booking_id = ? ORDER BY date, created_at').bind(lead.id),
    env.DB.prepare('SELECT id, name, qty, unit, price, note FROM booking_requirements WHERE booking_id = ? ORDER BY position, created_at').bind(lead.id),
    env.DB.prepare('SELECT * FROM booking_damages WHERE booking_id = ? ORDER BY date, created_at').bind(lead.id),
  ]);
  const damages = damaged.results as DamageRow[];
  const live = days.filter((d) => LIVE.includes(d.status));
  const deposit = depositOf(env, lead, days);
  const several = days.length > 1;
  const lines: BillLine[] = [
    // A booking that is over owes no rent and no food; what is left on it is its extras (a cancellation fee).
    ...live.map((d) => ({
      kind: 'rent' as const,
      id: null,
      label: several ? `إيجار اليوم ${days.indexOf(d) + 1} · ${arDate(d.date)}` : 'إيجار القاعة',
      detail: d.slot_label,
      amount: d.price,
      qty: 1,
      unit: d.slot_label || 'يوم',
      unitPrice: d.price,
      note: '',
    })),
    ...(live.length ? (food.results as FoodRow[]) : [])
      .filter((f) => f.qty * f.price > 0)
      .map((f) => ({ kind: 'food' as const, id: null, label: f.name, detail: qtyText(f.qty, f.unit), amount: f.qty * f.price, qty: f.qty, unit: UNIT_WORD[f.unit] ?? '', unitPrice: f.price, note: '' })),
    // What the customer asked of the hall besides the food, as written on the booking card.
    ...(live.length ? (extras.results as RequirementRow[]) : [])
      .filter((r) => r.qty * r.price > 0)
      .map((r) => ({ kind: 'extra' as const, id: r.id, label: r.name, detail: `${r.qty}${r.unit ? ` ${r.unit}` : ''}`, amount: r.qty * r.price, qty: r.qty, unit: r.unit, unitPrice: r.price, note: r.note })),
    ...(charges.results as ChargeRow[]).map((ch) => ({ kind: 'charge' as const, id: ch.id, label: ch.label, detail: ch.by_name, amount: ch.amount, qty: null, unit: '', unitPrice: null, note: '' })),
    // The customer's share of what was damaged or lost: on the bill whatever became of the booking, as an extra is.
    ...damages
      .filter((d) => d.customer_share > 0)
      .map((d) => {
        const part = d.customer_share < d.cost ? `من كلفة ${moneyText(d.cost)}` : '';
        return { kind: 'damage' as const, id: d.id, label: `أضرار: ${d.what}`, detail: part, amount: d.customer_share, qty: null, unit: '', unitPrice: null, note: part };
      }),
  ];
  const list = [
    ...(deposit.amount > 0 ? [{ id: null, kind: 'deposit' as const, amount: deposit.amount, method: deposit.method, date: deposit.date, note: 'العربون', byName: '', auto: true, transfer: null }] : []),
    ...(payments.results as PaymentRow[]).map((p) => ({
      id: p.id,
      kind: p.kind,
      amount: p.amount,
      method: p.method,
      date: p.date,
      note: p.note,
      byName: p.by_name,
      auto: false,
      transfer: p.method === 'transfer' && (p.bank_from || p.bank_to || p.reference) ? { bankFrom: p.bank_from, bankTo: p.bank_to, reference: p.reference } : null,
    })),
    ...(deposit.back ? [{ id: null, kind: 'refund' as const, amount: deposit.back.amount, method: deposit.method, date: deposit.back.date, note: 'إرجاع العربون', byName: '', auto: true, transfer: null }] : []),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const sum = (kind: string) => lines.filter((l) => l.kind === kind).reduce((n, l) => n + l.amount, 0);
  const paid = list.reduce((n, p) => n + (p.kind === 'refund' ? -p.amount : p.amount), 0);
  const asked = sum('rent') + sum('food') + sum('extra') + sum('charge') + sum('damage');
  // Called off after it was confirmed: the deposit stays with the hall, so it is no credit of the
  // customer's. It covers the fees and damages of the booking first; what was given back of it is gone.
  const kept = live.length === 0 && deposit.amount > 0 && !deposit.owed && !deposit.back ? Math.max(0, Math.min(deposit.amount, paid - asked)) : 0;
  if (kept > 0) lines.push({ kind: 'kept', id: null, label: 'عربون لا يُرجَع', detail: 'أُلغي الحجز بعد تأكيده', amount: kept, qty: null, unit: '', unitPrice: null, note: '' });
  const bill = asked + kept;
  return {
    booking: {
      id: lead.id,
      code: lead.code,
      customerName: lead.customer_name,
      /** Only for those allowed to see the hall's customers. */
      customerPhone: withPhone ? lead.customer_phone : null,
      /** Who answers for the event besides the customer: their numbers only for those allowed to see the hall's customers. */
      contacts: [
        { name: lead.contact1_name, phone: withPhone ? lead.contact1_phone : '' },
        { name: lead.contact2_name, phone: withPhone ? lead.contact2_phone : '' },
      ].filter((x) => x.name),
      eventType: lead.event_type,
      guests: lead.guests,
      guestsKind: lead.guests_kind || null,
      status: lead.status,
      live: live.length > 0,
      /** When the hall accepted the booking, and with it the deposit. */
      confirmedAt: lead.confirmed_at,
      date: days[0].date,
      days: days.map((d) => ({ id: d.id, date: d.date, slotLabel: d.slot_label, startMin: d.start_min, endMin: d.end_min, status: d.status, price: d.price })),
    },
    lines,
    payments: list,
    totals: { rent: sum('rent'), food: sum('food'), extras: sum('extra'), charges: sum('charge'), damages: sum('damage'), kept, bill, paid, remaining: bill - paid, paidPercent: paidPercent(paid, bill) },
    /** A deposit the hall must still give back. */
    depositOwed: deposit.owed ? deposit.amount : 0,
    /** What was damaged or lost at the event, and how its cost is shared. */
    damages: damages.map(damageOut),
  };
}

type BillLine = {
  kind: 'rent' | 'food' | 'extra' | 'charge' | 'damage' | 'kept';
  id: string | null;
  label: string;
  detail: string;
  amount: number;
  qty: number | null;
  unit: string;
  unitPrice: number | null;
  note: string;
};

const damageOut = (d: DamageRow) => ({
  id: d.id,
  what: d.what,
  cost: d.cost,
  customerShare: d.customer_share,
  hallShare: d.cost - d.customer_share,
  date: d.date,
  note: d.note,
  byName: d.by_name,
  at: d.created_at,
});

/* ───────────── the statement ───────────── */

const monthOf = (d: string) => d.slice(0, 7);

async function reportOf(env: Env, hall: HallBundle['hall'], from: ISO, to: ISO) {
  const db = env.DB;
  const hallId = hall.id;
  // A day's wage counts on the day it was marked paid (older ones: on the day of work).
  const offset = localClock(Date.now(), env.TIMEZONE).offsetMs;
  const PAID_DAY = `CASE WHEN paid_at IS NULL THEN date ELSE date((paid_at + ${Math.round(offset)}) / 1000, 'unixepoch') END`;
  const [rent, food, charges, received, spent, wages, store, deposits, dues, refunds, extras, payroll, taken, bought, damaged, suppliers] = await db.batch([
    // Sales: what confirmed events in these days are worth, by the day of the event.
    db.prepare(`SELECT substr(date, 1, 7) AS m, SUM(price) AS n, COUNT(DISTINCT COALESCE(group_id, id)) AS events FROM bookings WHERE hall_id = ? AND status = 'confirmed' AND date BETWEEN ? AND ? GROUP BY m`).bind(hallId, from, to),
    db
      .prepare(
        `SELECT substr(b.date, 1, 7) AS m, SUM(f.qty * f.price) AS n FROM booking_food f JOIN bookings b ON b.id = f.booking_id
         WHERE f.hall_id = ? AND b.status = 'confirmed' AND b.date BETWEEN ? AND ? GROUP BY m`,
      )
      .bind(hallId, from, to),
    db
      .prepare(
        `SELECT substr(b.date, 1, 7) AS m, SUM(ch.amount) AS n FROM booking_charges ch JOIN bookings b ON b.id = ch.booking_id
         WHERE ch.hall_id = ? AND b.date BETWEEN ? AND ? GROUP BY m`,
      )
      .bind(hallId, from, to),
    // Money in and back out, by the day it changed hands.
    db.prepare(`SELECT substr(date, 1, 7) AS m, kind, SUM(amount) AS n FROM booking_payments WHERE hall_id = ? AND date BETWEEN ? AND ? GROUP BY m, kind`).bind(hallId, from, to),
    // Money spent.
    db
      .prepare(
        `SELECT substr(e.date, 1, 7) AS m, e.grp, e.type, e.category, MIN(t.name) AS type_name, SUM(e.amount) AS n
         FROM hall_expenses e LEFT JOIN expense_types t ON t.id = e.type WHERE e.hall_id = ? AND e.date BETWEEN ? AND ? GROUP BY m, e.grp, e.type, e.category`,
      )
      .bind(hallId, from, to),
    db.prepare(`SELECT substr(d, 1, 7) AS m, SUM(wage) AS n FROM (SELECT wage, ${PAID_DAY} AS d FROM staff_shifts WHERE hall_id = ? AND paid = 1) WHERE d BETWEEN ? AND ? GROUP BY m`).bind(hallId, from, to),
    // Store purchases written on the store itself; what came in with a supplier's invoice is counted with the invoice.
    db.prepare(`SELECT substr(date, 1, 7) AS m, SUM(cost) AS n FROM store_moves WHERE hall_id = ? AND kind = 'in' AND cost IS NOT NULL AND invoice_id IS NULL AND date BETWEEN ? AND ? GROUP BY m`).bind(hallId, from, to),
    // Deposits the hall holds or held: each booking once, with the day it came in and the day it went back.
    db
      .prepare(
        `SELECT COALESCE(group_id, id) AS lead, SUM(deposit) AS deposit,
                MAX(CASE WHEN id = COALESCE(group_id, id) THEN COALESCE(CASE WHEN source = 'app' THEN receipt_at END, confirmed_at, created_at) END) AS came_at,
                MAX(refunded_at) AS back_at
         FROM bookings WHERE hall_id = ? AND deposit > 0 GROUP BY lead
         HAVING MAX(CASE WHEN status = 'confirmed' OR confirmed_at IS NOT NULL OR refund_due = 1 OR refunded_at IS NOT NULL THEN 1 ELSE 0 END) = 1`,
      )
      .bind(hallId),
    // What customers of confirmed bookings still owe, whatever the day.
    db
      .prepare(
        `SELECT l.lead, b.code, b.customer_name, l.date, l.rent, l.deposit,
                (SELECT COALESCE(SUM(f.qty * f.price), 0) FROM booking_food f JOIN bookings x ON x.id = f.booking_id WHERE x.hall_id = ?1 AND COALESCE(x.group_id, x.id) = l.lead) AS food,
                (SELECT COALESCE(SUM(amount), 0) FROM booking_charges WHERE booking_id = l.lead) AS charges,
                (SELECT COALESCE(SUM(qty * price), 0) FROM booking_requirements WHERE booking_id = l.lead) AS extras,
                (SELECT COALESCE(SUM(customer_share), 0) FROM booking_damages WHERE booking_id = l.lead) AS damages,
                (SELECT COALESCE(SUM(CASE kind WHEN 'in' THEN amount ELSE -amount END), 0) FROM booking_payments WHERE booking_id = l.lead) AS paid
         FROM (SELECT COALESCE(group_id, id) AS lead, MIN(date) AS date, SUM(price) AS rent, SUM(deposit) AS deposit
               FROM bookings WHERE hall_id = ?1 AND status = 'confirmed' GROUP BY lead) l
         JOIN bookings b ON b.id = l.lead
         ORDER BY l.date LIMIT 500`,
      )
      .bind(hallId),
    db
      .prepare(
        `SELECT COALESCE(group_id, id) AS lead, MIN(code) AS code, MIN(customer_name) AS customer_name, MIN(date) AS date, SUM(deposit) AS deposit
         FROM bookings WHERE hall_id = ? AND refund_due = 1 AND refunded_at IS NULL GROUP BY lead ORDER BY date LIMIT 100`,
      )
      .bind(hallId),
    // What customers asked of the hall besides the food, by the day of the event.
    db
      .prepare(
        `SELECT substr(b.date, 1, 7) AS m, SUM(r.qty * r.price) AS n FROM booking_requirements r JOIN bookings b ON b.id = r.booking_id
         WHERE r.hall_id = ? AND b.status = 'confirmed' AND b.date BETWEEN ? AND ? GROUP BY m`,
      )
      .bind(hallId, from, to),
    // Pay given to employees through the payroll (advances and payments), by the day it was given.
    db.prepare(`SELECT substr(date, 1, 7) AS m, SUM(amount) AS n FROM staff_entries WHERE hall_id = ? AND kind IN ('advance', 'payment') AND date BETWEEN ? AND ? GROUP BY m`).bind(hallId, from, to),
    // What the owner took out: less money in the hall, not an expense.
    db.prepare(`SELECT substr(date, 1, 7) AS m, SUM(amount) AS n FROM owner_withdrawals WHERE hall_id = ? AND date BETWEEN ? AND ? GROUP BY m`).bind(hallId, from, to),
    // Suppliers' invoices: all of each is spent on its date, paid or not. A line into the store is a store purchase; the others, expenses of their type.
    db
      .prepare(
        `SELECT substr(i.date, 1, 7) AS m, CASE WHEN l.item_id IS NULL THEN 0 ELSE 1 END AS stock, l.grp, l.type, MIN(t.name) AS type_name, SUM(l.total) AS n
         FROM supplier_invoice_lines l JOIN supplier_invoices i ON i.id = l.invoice_id LEFT JOIN expense_types t ON t.id = l.type
         WHERE i.hall_id = ? AND i.date BETWEEN ? AND ? GROUP BY m, stock, l.grp, l.type`,
      )
      .bind(hallId, from, to),
    // The customers' share of damage at their events, by the day of the damage.
    db.prepare(`SELECT substr(date, 1, 7) AS m, SUM(customer_share) AS n FROM booking_damages WHERE hall_id = ? AND date BETWEEN ? AND ? GROUP BY m`).bind(hallId, from, to),
    // What the hall still owes each supplier, whatever the day.
    db
      .prepare(
        `SELECT * FROM (SELECT s.id, s.name,
                  (SELECT COALESCE(SUM(total), 0) FROM supplier_invoices WHERE supplier_id = s.id) - (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments WHERE supplier_id = s.id) AS owed
                FROM suppliers s WHERE s.hall_id = ?) WHERE owed > 0 ORDER BY owed DESC LIMIT 500`,
      )
      .bind(hallId),
  ]);

  type M = { m: string; n: number };
  const months = new Map<string, { month: string; sales: number; received: number; spent: number }>();
  const at = (m: string) => months.get(m) ?? (months.set(m, { month: m, sales: 0, received: 0, spent: 0 }), months.get(m)!);
  const total = (rows: unknown[]) => (rows as M[]).reduce((n, r) => n + (r.n ?? 0), 0);
  for (const r of [...rent.results, ...food.results, ...extras.results, ...charges.results, ...damaged.results] as M[]) at(r.m).sales += r.n ?? 0;

  let depositsIn = 0;
  let depositsBack = 0;
  for (const d of deposits.results as { deposit: number; came_at: number; back_at: number | null }[]) {
    const came = localClock(d.came_at, env.TIMEZONE).date;
    if (came >= from && came <= to) (depositsIn += d.deposit), (at(monthOf(came)).received += d.deposit);
    if (d.back_at) {
      const back = localClock(d.back_at, env.TIMEZONE).date;
      if (back >= from && back <= to) (depositsBack += d.deposit), (at(monthOf(back)).received -= d.deposit);
    }
  }
  let paymentsIn = 0;
  let paymentsBack = 0;
  for (const r of received.results as (M & { kind: string })[]) {
    if (r.kind === 'in') paymentsIn += r.n;
    else paymentsBack += r.n;
    at(r.m).received += r.kind === 'in' ? r.n : -r.n;
  }
  const byCategory = Object.fromEntries(EXPENSE_CATEGORIES.map((k) => [k, 0])) as Record<(typeof EXPENSE_CATEGORIES)[number], number>;
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number>;
  const types = new Map<string, { grp: Group; type: string; name: string; amount: number }>();
  const addType = (grp: Group, type: string, name: string, n: number) => {
    const k = `${grp}:${type}`;
    const t = types.get(k) ?? (types.set(k, { grp, type, name, amount: 0 }), types.get(k)!);
    t.amount += n;
  };
  for (const r of spent.results as (M & { category: (typeof EXPENSE_CATEGORIES)[number]; grp: Group; type: string; type_name: string | null })[]) {
    byCategory[r.category] = (byCategory[r.category] ?? 0) + r.n;
    const grp = GROUPS.includes(r.grp) ? r.grp : 'other';
    byGroup[grp] += r.n;
    addType(grp, r.type || 'other', presetOf(r.type)?.name ?? r.type_name ?? 'أخرى', r.n);
    at(r.m).spent += r.n;
  }
  for (const r of [...wages.results, ...store.results, ...payroll.results, ...bought.results] as M[]) at(r.m).spent += r.n ?? 0;
  const paidWages = total(wages.results);
  const paidPayroll = total(payroll.results);
  const storeBought = total(store.results);
  // What is counted from its own records: wages and pay under workers and staff, store purchases under products.
  byGroup.staff += paidWages + paidPayroll;
  byGroup.products += storeBought;
  if (paidWages) addType('staff', 'auto:wages', 'أجور الحضور المدفوعة', paidWages);
  if (paidPayroll) addType('staff', 'auto:payroll', 'رواتب وسُلف مدفوعة', paidPayroll);
  if (storeBought) addType('products', 'auto:store', 'مشتريات المخزن', storeBought);
  // Suppliers' invoices: what entered the store with the store's purchases, every other line under its own type. Each once.
  let purchases = 0;
  for (const r of bought.results as (M & { stock: number; grp: Group; type: string; type_name: string | null })[]) {
    purchases += r.n;
    if (r.stock) {
      byGroup.products += r.n;
      addType('products', 'auto:store', 'مشتريات المخزن', r.n);
      continue;
    }
    const grp = GROUPS.includes(r.grp) ? r.grp : 'other';
    const type = r.type || 'other';
    byGroup[grp] += r.n;
    addType(grp, type, presetOf(type)?.name ?? r.type_name ?? 'أخرى', r.n);
    const cat = legacyCategory(grp, type) as (typeof EXPENSE_CATEGORIES)[number];
    byCategory[cat] = (byCategory[cat] ?? 0) + r.n;
  }
  // The apps that know only the first categories see salaries with the wages.
  byCategory.wages += paidPayroll;

  const sales = {
    rent: total(rent.results),
    food: total(food.results),
    extras: total(extras.results),
    charges: total(charges.results),
    damages: total(damaged.results),
    events: (rent.results as { events: number }[]).reduce((n, r) => n + r.events, 0),
  };
  const receivedTotal = depositsIn + paymentsIn - depositsBack - paymentsBack;
  const spentAuto = { wages: paidWages, store: storeBought, payroll: paidPayroll, purchases };
  const spentTotal = Object.values(byGroup).reduce((n, v) => n + v, 0);
  const withdrawn = total(taken.results);
  const owed = await wagesOwed(env, hallId, today(env));
  const owing = (dues.results as { lead: string; code: string; customer_name: string; date: ISO; rent: number; deposit: number; food: number; extras: number; charges: number; damages: number; paid: number }[])
    .map((r) => {
      const bill = r.rent + r.food + r.extras + r.charges + r.damages;
      return { bookingId: r.lead, code: r.code, customerName: r.customer_name, date: r.date, bill, remaining: bill - r.deposit - r.paid };
    })
    .filter((r) => r.remaining > 0);
  return {
    from,
    to,
    sales: { ...sales, total: sales.rent + sales.food + sales.extras + sales.charges + sales.damages },
    received: { deposits: depositsIn, payments: paymentsIn, refunds: depositsBack + paymentsBack, total: receivedTotal },
    spent: { byCategory, byGroup, byType: [...types.values()].sort((a, b) => b.amount - a.amount), groups: GROUP_TEXT, ...spentAuto, total: spentTotal },
    net: receivedTotal - spentTotal,
    /** What the owner took out in these days: not an expense, so not in the net. */
    withdrawn,
    months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    dues: {
      customers: owing,
      customersTotal: owing.reduce((n, r) => n + r.remaining, 0),
      refunds: (refunds.results as { lead: string; code: string; customer_name: string; date: ISO; deposit: number }[]).map((r) => ({ bookingId: r.lead, code: r.code, customerName: r.customer_name, date: r.date, amount: r.deposit })),
      wages: owed.total,
      wageShifts: owed.shifts,
      wageStaff: owed.staff,
      /** What the hall owes its suppliers (where the app team allows suppliers). */
      suppliers: allowedFeatures(hall).suppliers
        ? (() => {
            const list = (suppliers.results as { id: string; name: string; owed: number }[]).map((r) => ({ supplierId: r.id, name: r.name, owed: r.owed }));
            return { total: list.reduce((n, r) => n + r.owed, 0), list };
          })()
        : null,
    },
  };
}

const expenseOut = (r: ExpenseRow) => ({
  id: r.id,
  category: r.category,
  grp: r.grp || LEGACY[r.category]?.[0] || 'other',
  type: r.type || LEGACY[r.category]?.[1] || 'other',
  typeName: presetOf(r.type)?.name ?? r.type_name ?? presetOf(LEGACY[r.category]?.[1] ?? 'other')?.name ?? 'أخرى',
  amount: r.amount,
  date: r.date,
  party: r.party,
  note: r.note,
  bookingId: r.booking_id,
  booking: r.booking_id && r.booking_code ? { code: r.booking_code, customerName: r.booking_customer ?? '' } : null,
  /** The damage this is the hall's share of: it is changed or removed from there. */
  damageId: r.damage_id ?? null,
  byName: r.by_name,
  at: r.created_at,
});
const FROM_DAMAGE = 'هذا المصروف نصيب الصالة من أضرار مناسبة، ويتبعها. عدّله من بطاقة الحجز ← «الأضرار».';
const EXPENSE_SELECT =
  'SELECT e.*, b.code AS booking_code, b.customer_name AS booking_customer, t.name AS type_name FROM hall_expenses e LEFT JOIN bookings b ON b.id = e.booking_id LEFT JOIN expense_types t ON t.id = e.type';

/**
 * The group and type of an expense: a ready type of the group, or one the hall
 * added (where the developers allow those). The apps that send only a first
 * category get the type it stands for.
 */
export async function expenseTypeOf(env: Env, hall: HallBundle, b: Record<string, unknown>, fallback?: { grp: Group; type: string }) {
  if (b.grp === undefined && b.type === undefined) {
    if (b.category !== undefined) {
      const [grp, type] = LEGACY[String(b.category)] ?? LEGACY.other;
      return { grp, type, category: legacyCategory(grp, type) };
    }
    const f = fallback ?? { grp: 'other' as Group, type: 'other' };
    return { ...f, category: legacyCategory(f.grp, f.type) };
  }
  const grp = GROUPS.includes(b.grp as Group) ? (b.grp as Group) : fail(400, 'BAD_INPUT', 'اختر مجموعة المصروف.');
  const type = str(b.type, 60);
  const preset = presetOf(type);
  if (preset) {
    if (preset.grp !== grp) fail(400, 'BAD_INPUT', 'هذا النوع ليس من هذه المجموعة.');
    return { grp, type, category: legacyCategory(grp, type) };
  }
  if (!allowedFeatures(hall.hall).expenseTypes) fail(403, 'NOT_ALLOWED', 'الأنواع الخاصة غير متاحة لصالتك حالياً. اختر نوعاً من القائمة.');
  const own = await env.DB.prepare('SELECT id, grp FROM expense_types WHERE id = ? AND hall_id = ?').bind(type, hall.hall.id).first<{ id: string; grp: Group }>();
  if (!own) fail(400, 'BAD_INPUT', 'نوع المصروف غير موجود.');
  if (own!.grp !== grp) fail(400, 'BAD_INPUT', 'هذا النوع ليس من هذه المجموعة.');
  return { grp, type, category: legacyCategory(grp, type) };
}

async function bookingIdOf(env: Env, hallId: string, v: unknown): Promise<string | null> {
  if (v === null || v === undefined || v === '') return null;
  const row = await env.DB.prepare('SELECT COALESCE(group_id, id) AS lead FROM bookings WHERE id = ? AND hall_id = ?').bind(str(v, 60), hallId).first<{ lead: string }>();
  return row?.lead ?? fail(400, 'BAD_INPUT', 'الحجز المختار غير موجود.');
}

/* ───────────── the invoice ───────────── */

export type Account = Awaited<ReturnType<typeof accountOf>>;

/** A booking's invoice and contract, to print or keep as a PDF. Every value is escaped. */
export function invoicePage(b: HallBundle, a: Account, issued: ISO, nonce: string): string {
  const h = b.hall;
  const k = a.booking;
  const row = (label: string, value: string) => `<tr><th>${escape(label)}</th><td>${value}</td></tr>`;
  const when = k.days.map((d, i) => `${k.days.length > 1 ? `اليوم ${i + 1}: ` : ''}${escape(longDate(d.date))} · ${escape(d.slotLabel ? `${d.slotLabel} · ` : '')}${escape(clockText(d.startMin))} – ${escape(clockText(d.endMin))}`).join('<br>');
  // The columns of the hall's own invoice form: item, quantity, unit, unit price, total, notes.
  const lines = a.lines
    .map(
      (l, i) =>
        `<tr><td class="n">${i + 1}</td><td>${escape(l.label)}${l.kind === 'rent' && l.detail ? `<div class="sub">${escape(l.detail)}</div>` : ''}</td>` +
        `<td class="c">${l.qty === null || l.kind === 'rent' ? '—' : escape(String(l.qty))}</td><td class="c">${l.kind === 'rent' ? '—' : escape(l.unit || '—')}</td>` +
        `<td class="num">${l.unitPrice === null || l.kind === 'rent' ? '—' : escape(moneyText(l.unitPrice))}</td><td class="num">${escape(moneyText(l.amount))}</td>` +
        `<td class="sub">${escape(l.note || '')}</td></tr>`,
    )
    .join('');
  const how = (p: Account['payments'][number]) =>
    [METHOD_TEXT[p.method], p.transfer?.bankFrom ? `من ${p.transfer.bankFrom}` : '', p.transfer?.bankTo ? `إلى ${p.transfer.bankTo}` : '', p.transfer?.reference ? `مرجع ${p.transfer.reference}` : '']
      .filter(Boolean)
      .join(' · ');
  const pays = a.payments
    .map((p) => `<tr><td>${escape(longDate(p.date))}</td><td>${escape(p.note || (p.kind === 'refund' ? 'مُرجَع للزبون' : 'دفعة'))}</td><td>${escape(how(p))}</td><td class="num">${escape(moneyText(p.kind === 'refund' ? -p.amount : p.amount))}</td></tr>`)
    .join('');
  const contacts = k.contacts.map((x) => `${escape(x.name)}${x.phone ? ` · <span class="ltr">${escape(x.phone)}</span>` : ''}`).join('<br>');
  const terms = (h.contract_terms ?? '').trim();
  const status = k.status === 'confirmed' ? 'مؤكد' : k.live ? 'لم يُؤكَّد بعد' : 'ملغى';
  const pct = allowedFeatures(h).depositPercent ? a.totals.paidPercent : null;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>فاتورة ${escape(k.code)} · ${escape(h.name)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #EFEAE3; color: #1F1A17; font: 15px/1.8 system-ui, "Segoe UI", Tahoma, sans-serif; }
  .sheet { max-width: 800px; margin: 24px auto; background: #fff; padding: 36px 40px; border-radius: 14px; box-shadow: 0 2px 14px rgba(0,0,0,.08); }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 3px solid #8C2F45; padding-bottom: 14px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 24px; color: #8C2F45; }
  h2 { font-size: 16px; margin: 22px 0 8px; }
  .muted, .sub { color: #6B625B; font-size: 13px; }
  .doc { text-align: left; }
  .who { display: flex; align-items: center; gap: 14px; }
  .logo { width: 60px; height: 60px; border-radius: 12px; object-fit: contain; flex: none; }
  .logo.mono { display: grid; place-items: center; background: #8C2F45; color: #fff; font-size: 28px; font-weight: 700; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .doc b { font-size: 18px; display: block; }
  table { width: 100%; border-collapse: collapse; }
  .info th { width: 140px; text-align: start; color: #6B625B; font-weight: 500; vertical-align: top; padding: 4px 0; }
  .info td { padding: 4px 0; }
  .lines td, .lines th { padding: 8px 6px; border-bottom: 1px solid #E7DFD3; text-align: start; }
  .lines th { background: #F6F1EA; font-weight: 600; font-size: 13px; }
  .num { text-align: left !important; white-space: nowrap; }
  .lines .n { width: 28px; color: #6B625B; }
  .lines .c { text-align: center !important; white-space: nowrap; }
  .items td.sub { min-width: 80px; }
  .wrap { overflow-x: auto; }
  .ltr { direction: ltr; unicode-bidi: isolate; }
  .totals { margin-top: 10px; margin-inline-start: auto; width: min(340px, 100%); }
  .totals td { padding: 5px 6px; }
  .totals tr.big td { font-weight: 700; font-size: 17px; border-top: 2px solid #1F1A17; }
  .terms { white-space: pre-wrap; font-size: 13.5px; color: #3A332E; border: 1px solid #E7DFD3; border-radius: 10px; padding: 12px 14px; }
  .signs { display: flex; gap: 40px; margin-top: 36px; }
  .signs div { flex: 1; border-top: 1px solid #1F1A17; padding-top: 6px; text-align: center; color: #6B625B; font-size: 13px; }
  .bar { max-width: 800px; margin: 16px auto 0; display: flex; gap: 10px; justify-content: flex-start; padding: 0 8px; }
  .bar button { font: inherit; border: 0; border-radius: 10px; padding: 9px 18px; background: #8C2F45; color: #fff; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .bar span { color: #6B625B; font-size: 13px; align-self: center; }
  @media (max-width: 600px) { .sheet { margin: 0; border-radius: 0; padding: 22px 16px; } header { flex-direction: column; } .doc { text-align: start; } .signs { gap: 18px; } .info th { width: 84px; } .bar { padding: 12px 16px 0; margin-bottom: 12px; } }
  @media print { body { background: #fff; } .bar { display: none; } .sheet { box-shadow: none; margin: 0; max-width: none; padding: 0; } }
</style>
</head>
<body>
<div class="bar"><button type="button" id="print">طباعة أو حفظ PDF</button><span>اختر «حفظ بصيغة PDF» من نافذة الطباعة لتحفظ نسخة.</span></div>
<main class="sheet">
<header>
  <div class="who">${logoMark(b, 60)}<div><h1>${escape(h.name)}</h1><div class="muted">${escape([h.area, addressWords(h.address)].filter(Boolean).join(' · '))}</div>${h.phone ? `<div class="muted"><span class="ltr">${escape(h.phone)}</span></div>` : ''}</div></div>
  <div class="doc"><b>${allowedFeatures(h).bookingPaper ? 'فاتورة' : 'فاتورة وعقد حجز'}</b><div class="muted">رقم الحجز ${escape(k.code)}</div><div class="muted">أُصدرت ${escape(longDate(issued))}</div></div>
</header>
<table class="info">
  ${row('الزبون', escape(k.customerName))}
  ${k.customerPhone ? row('الهاتف', `<span class="ltr">${escape(k.customerPhone)}</span>`) : ''}
  ${contacts ? row(k.contacts.length > 1 ? 'المسؤولان' : 'المسؤول', contacts) : ''}
  ${row('المناسبة', escape([k.eventType, guestsWords(k.guests, k.guestsKind)].filter(Boolean).join(' · ') || '—'))}
  ${row(k.days.length > 1 ? 'الأيام' : 'الموعد', when)}
  ${row('حالة الحجز', escape(status))}
</table>
<h2>تفاصيل الفاتورة</h2>
<div class="wrap"><table class="lines items"><thead><tr><th class="n">ت</th><th>الصنف</th><th class="c">الكمية</th><th class="c">الوحدة</th><th class="num">سعر الوحدة</th><th class="num">الإجمالي</th><th>ملاحظات</th></tr></thead><tbody>${lines || '<tr><td colspan="7" class="muted">لا بنود.</td></tr>'}</tbody></table></div>
<table class="totals">
  <tr><td>المجموع</td><td class="num">${escape(moneyText(a.totals.bill))}</td></tr>
  <tr><td>المدفوع</td><td class="num">${escape(moneyText(a.totals.paid))}</td></tr>
  ${pct !== null ? `<tr><td>نسبة المدفوع</td><td class="num">${pct}٪</td></tr>` : ''}
  <tr class="big"><td>${a.totals.remaining < 0 ? 'للزبون عند الصالة' : 'الباقي على الزبون'}</td><td class="num">${escape(moneyText(Math.abs(a.totals.remaining)))}</td></tr>
</table>
${pays ? `<h2>الدفعات</h2><table class="lines"><thead><tr><th>التاريخ</th><th>البيان</th><th>الطريقة</th><th class="num">المبلغ</th></tr></thead><tbody>${pays}</tbody></table>` : ''}
${terms ? `<h2>شروط الحجز</h2><div class="terms">${escape(terms)}</div>` : ''}
<div class="signs"><div>توقيع الصالة</div><div>توقيع الزبون</div></div>
</main>
<script nonce="${nonce}">document.getElementById('print').addEventListener('click', function () { window.print(); });</script>
</body></html>`;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ───────────── routes ───────────── */

export function accountsRoutes(app: App) {
  /** One booking's account: its bill, what was paid, and what is left. */
  app.get('/api/owner/halls/:id/accounts/bookings/:booking', async (c) => {
    const { hall, access } = await accountsHall(c);
    return c.json(await accountOf(c.env, hall.hall.id, c.req.param('booking'), allows(access, 'bookings')));
  });

  /** Money the customer paid, or money given back to them. */
  app.post('/api/owner/halls/:id/accounts/bookings/:booking/payments', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const before = await accountOf(c.env, hallId, c.req.param('booking'), false);
    const kind = b.kind === 'refund' ? 'refund' : 'in';
    const method = pick(METHODS, b.method, 'cash');
    const amount = num(b.amount, 1, MAX_MONEY, 'المبلغ');
    if (kind === 'refund' && amount > before.totals.paid) fail(409, 'TOO_MUCH', `المدفوع على هذا الحجز ${moneyText(before.totals.paid)} فقط.`);
    const date = dayOf(c.env, b.date);
    await c.env.DB.batch([
      c.env.DB
        .prepare(
          'INSERT INTO booking_payments (id, hall_id, booking_id, kind, amount, method, date, note, by_name, created_at, bank_from, bank_to, reference) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(uid(), hallId, before.booking.id, kind, amount, method, date, str(b.note, 200), user.name ?? '', Date.now(), ...Object.values(transferOf(b, method, allowedFeatures(hall.hall).transfers))),
      audit(c.env, user, kind === 'in' ? 'accounts.payment' : 'accounts.refund', hallId, `${before.booking.code}: ${amount}`),
    ]);
    return c.json(await accountOf(c.env, hallId, before.booking.id, allows(access, 'bookings')));
  });

  /** A payment recorded by mistake. */
  app.delete('/api/owner/halls/:id/accounts/payments/:payment', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    const p = await c.env.DB.prepare('SELECT id, booking_id, kind, amount FROM booking_payments WHERE id = ? AND hall_id = ?').bind(c.req.param('payment'), hall.hall.id).first<PaymentRow>();
    if (!p) fail(404, 'NOT_FOUND', 'هذه الدفعة غير موجودة.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM booking_payments WHERE id = ?').bind(p!.id),
      audit(c.env, user, 'accounts.payment.remove', hall.hall.id, `${p!.kind}: ${p!.amount}`),
    ]);
    return c.json(await accountOf(c.env, hall.hall.id, p!.booking_id, allows(access, 'bookings')));
  });

  /** Something added to the bill, or taken off it (a negative amount). */
  app.post('/api/owner/halls/:id/accounts/bookings/:booking/charges', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const { lead } = await daysOf(c.env, hallId, c.req.param('booking'));
    const label = str(b.label, 80);
    if (label.length < 2) fail(400, 'BAD_NAME', 'اكتب ما يُضاف أو يُخصم.');
    const amount = num(b.amount, -MAX_MONEY, MAX_MONEY, 'المبلغ');
    if (amount === 0) fail(400, 'BAD_INPUT', 'المبلغ لا يكون صفراً.');
    const have = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM booking_charges WHERE booking_id = ?').bind(lead.id).first<{ n: number }>();
    if ((have?.n ?? 0) >= MAX_CHARGES) fail(409, 'TOO_MANY', `أقصى عدد للإضافات والخصومات ${MAX_CHARGES}.`);
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO booking_charges (id, hall_id, booking_id, label, amount, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(uid(), hallId, lead.id, label, amount, user.name ?? '', Date.now()),
      audit(c.env, user, 'accounts.charge', hallId, `${lead.code}: ${label} ${amount}`),
    ]);
    return c.json(await accountOf(c.env, hallId, lead.id, allows(access, 'bookings')));
  });

  app.delete('/api/owner/halls/:id/accounts/charges/:charge', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    const ch = await c.env.DB.prepare('SELECT id, booking_id, label, amount FROM booking_charges WHERE id = ? AND hall_id = ?').bind(c.req.param('charge'), hall.hall.id).first<ChargeRow>();
    if (!ch) fail(404, 'NOT_FOUND', 'هذا البند غير موجود.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM booking_charges WHERE id = ?').bind(ch!.id),
      audit(c.env, user, 'accounts.charge.remove', hall.hall.id, `${ch!.label} ${ch!.amount}`),
    ]);
    return c.json(await accountOf(c.env, hall.hall.id, ch!.booking_id, allows(access, 'bookings')));
  });

  /**
   * A link to one of the booking's papers, valid for a short while, to open in any
   * browser: the invoice, or (where the app team allows it) the booking
   * confirmation or the full contract.
   */
  app.post('/api/owner/halls/:id/accounts/bookings/:booking/invoice', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    const b = await body(c);
    const kind: PaperKind = b.kind === undefined ? 'invoice' : PAPER_KINDS.includes(b.kind as PaperKind) ? (b.kind as PaperKind) : fail(400, 'BAD_INPUT', 'نوع الورقة غير معروف.');
    if (kind !== 'invoice' && !allowedFeatures(hall.hall).bookingPaper) fail(403, 'NOT_ALLOWED', 'ورقة الحجز غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
    const { lead } = await daysOf(c.env, hall.hall.id, c.req.param('booking'));
    const token = b64url(crypto.getRandomValues(new Uint8Array(24)));
    await c.env.FILES.put(`invoice:${token}`, JSON.stringify({ hallId: hall.hall.id, bookingId: lead.id, phone: allows(access, 'bookings'), kind }), { expirationTtl: INVOICE_TTL });
    await audit(c.env, user, kind === 'invoice' ? 'accounts.invoice' : `accounts.paper.${kind}`, hall.hall.id, lead.code).run();
    return c.json({ path: `/invoice/${token}`, expiresIn: INVOICE_TTL });
  });

  app.get('/invoice/:token', async (c) => {
    const token = c.req.param('token');
    const raw = /^[\w-]{20,60}$/.test(token) ? await c.env.FILES.get(`invoice:${token}`) : null;
    const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
    if (!raw) {
      return c.body('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>انتهى الرابط</title><body style="font:16px/1.8 system-ui;padding:40px;text-align:center">انتهت صلاحية رابط الفاتورة. افتحها مرة أخرى من صالتي.</body></html>', 404, headers);
    }
    const { hallId, bookingId, phone, kind = 'invoice' } = JSON.parse(raw) as { hallId: string; bookingId: string; phone: boolean; kind?: PaperKind };
    const [b, account] = await Promise.all([loadHall(c.env, hallId, true), accountOf(c.env, hallId, bookingId, phone)]);
    const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const html = kind === 'invoice' ? invoicePage(b, account, today(c.env), nonce) : paperPage(b, account, today(c.env), nonce, kind);
    return c.body(html, 200, { ...headers, 'content-security-policy': paperPolicy(nonce) });
  });

  /** The terms printed under every invoice. */
  const settingsOut = (h: HallBundle['hall']) => ({
    contractTerms: h.contract_terms ?? '',
    /** The money the hall had on the day its daily register starts. */
    cashOpening: h.cash_opening ?? 0,
    cashOpeningDate: h.cash_opening_date ?? null,
  });

  app.get('/api/owner/halls/:id/accounts/settings', async (c) => {
    const { hall } = await accountsHall(c);
    return c.json(settingsOut(hall.hall));
  });

  app.patch('/api/owner/halls/:id/accounts/settings', async (c) => {
    const { user, hall } = await accountsHall(c);
    const b = await body(c);
    const set: string[] = [];
    const binds: unknown[] = [];
    const changed: string[] = [];
    // Only what is sent changes: the terms stay when the register's start is set, and the other way round.
    if (b.contractTerms !== undefined) {
      const terms = typeof b.contractTerms === 'string' ? b.contractTerms.replace(/\r\n/g, '\n').trim().slice(0, MAX_TERMS) : '';
      set.push('contract_terms = ?');
      binds.push(terms);
      changed.push(`terms ${terms.length}`);
    }
    if (b.cashOpening !== undefined || b.cashOpeningDate !== undefined) {
      if (!allowedFeatures(hall.hall).ledger) fail(403, 'NOT_ALLOWED', 'دفتر اليومية غير متاح لصالتك حالياً. تواصل مع فريق التطبيق.');
      const amount = num(b.cashOpening ?? hall.hall.cash_opening ?? 0, 0, MAX_MONEY, 'الرصيد الافتتاحي');
      const day = b.cashOpeningDate === undefined ? hall.hall.cash_opening_date ?? null : b.cashOpeningDate === null || b.cashOpeningDate === '' ? null : dayOf(c.env, b.cashOpeningDate);
      set.push('cash_opening = ?', 'cash_opening_date = ?');
      binds.push(amount, day);
      changed.push(`opening ${amount} ${day ?? '-'}`);
    }
    if (set.length) {
      await c.env.DB.batch([
        c.env.DB.prepare(`UPDATE halls SET ${set.join(', ')} WHERE id = ?`).bind(...binds, hall.hall.id),
        audit(c.env, user, 'accounts.settings', hall.hall.id, changed.join(', ')),
      ]);
    }
    return c.json(settingsOut((await loadHall(c.env, hall.hall.id, true)).hall));
  });

  /* ── the types of expense ── */

  /** The four groups with their ready types, and the types this hall added. */
  app.get('/api/owner/halls/:id/accounts/expense-types', async (c) => {
    const { hall } = await accountsHall(c);
    const own = await c.env.DB.prepare('SELECT id, grp, name, active FROM expense_types WHERE hall_id = ? ORDER BY grp, created_at').bind(hall.hall.id).all<{ id: string; grp: Group; name: string; active: number }>();
    return c.json({
      groups: GROUPS.map((g) => ({ key: g, name: GROUP_TEXT[g] })),
      presets: PRESET_TYPES,
      custom: own.results.map((t) => ({ id: t.id, grp: t.grp, name: t.name, active: !!t.active })),
      canAdd: allowedFeatures(hall.hall).expenseTypes,
    });
  });

  app.post('/api/owner/halls/:id/accounts/expense-types', async (c) => {
    const { user, hall } = await accountsHall(c);
    if (!allowedFeatures(hall.hall).expenseTypes) fail(403, 'NOT_ALLOWED', 'الأنواع الخاصة غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
    const b = await body(c);
    const grp = GROUPS.includes(b.grp as Group) ? (b.grp as Group) : fail(400, 'BAD_INPUT', 'اختر المجموعة.');
    const name = str(b.name, 60);
    if (name.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم النوع.');
    const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM expense_types WHERE hall_id = ?').bind(hall.hall.id).first<{ n: number }>();
    if ((n?.n ?? 0) >= 100) fail(409, 'TOO_MANY', 'أقصى عدد للأنواع الخاصة 100.');
    const dup = await c.env.DB.prepare('SELECT 1 AS x FROM expense_types WHERE hall_id = ? AND grp = ? AND name = ? AND active = 1').bind(hall.hall.id, grp, name).first();
    if (dup || PRESET_TYPES.some((t) => t.grp === grp && t.name === name)) fail(409, 'DUPLICATE', 'هذا النوع موجود في المجموعة.');
    const id = uid();
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO expense_types (id, hall_id, grp, name, active, created_at) VALUES (?, ?, ?, ?, 1, ?)').bind(id, hall.hall.id, grp, name, Date.now()),
      audit(c.env, user, 'accounts.expense_type', hall.hall.id, `${grp}: ${name}`),
    ]);
    return c.json({ id, grp, name, active: true });
  });

  app.patch('/api/owner/halls/:id/accounts/expense-types/:type', async (c) => {
    const { user, hall } = await accountsHall(c);
    if (!allowedFeatures(hall.hall).expenseTypes) fail(403, 'NOT_ALLOWED', 'الأنواع الخاصة غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
    const b = await body(c);
    const t = await c.env.DB.prepare('SELECT id, grp, name, active FROM expense_types WHERE id = ? AND hall_id = ?').bind(c.req.param('type'), hall.hall.id).first<{ id: string; grp: Group; name: string; active: number }>();
    if (!t) fail(404, 'NOT_FOUND', 'هذا النوع غير موجود.');
    const name = b.name === undefined ? t!.name : str(b.name, 60);
    if (name.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم النوع.');
    const active = b.active === undefined ? !!t!.active : !!b.active;
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE expense_types SET name = ?, active = ? WHERE id = ?').bind(name, active ? 1 : 0, t!.id),
      audit(c.env, user, 'accounts.expense_type.update', hall.hall.id, `${name} ${active ? 'on' : 'off'}`),
    ]);
    return c.json({ id: t!.id, grp: t!.grp, name, active });
  });

  /* ── what the hall spends ── */

  /** Expenses of a stretch of days, with the wages and store purchases counted from their own records. */
  app.get('/api/owner/halls/:id/accounts/expenses', async (c) => {
    const { hall } = await accountsHall(c);
    const { from, to } = rangeOf(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const offset = Math.round(localClock(Date.now(), c.env.TIMEZONE).offsetMs);
    const [items, wages, store, pay, invoices, lines] = await db.batch([
      db.prepare(`${EXPENSE_SELECT} WHERE e.hall_id = ? AND e.date BETWEEN ? AND ? ORDER BY e.date DESC, e.created_at DESC LIMIT 500`).bind(hallId, from, to),
      // A day's wage counts on the day it was marked paid.
      db
        .prepare(
          `SELECT COALESCE(SUM(wage), 0) AS n, COUNT(*) AS shifts FROM staff_shifts
           WHERE hall_id = ? AND paid = 1 AND (CASE WHEN paid_at IS NULL THEN date ELSE date((paid_at + ${offset}) / 1000, 'unixepoch') END) BETWEEN ? AND ?`,
        )
        .bind(hallId, from, to),
      // What came into the store with a supplier's invoice is counted with the invoice.
      db.prepare("SELECT COALESCE(SUM(cost), 0) AS n, COUNT(*) AS moves FROM store_moves WHERE hall_id = ? AND kind = 'in' AND cost IS NOT NULL AND invoice_id IS NULL AND date BETWEEN ? AND ?").bind(hallId, from, to),
      db.prepare("SELECT COALESCE(SUM(amount), 0) AS n, COUNT(*) AS entries FROM staff_entries WHERE hall_id = ? AND kind IN ('advance', 'payment') AND date BETWEEN ? AND ?").bind(hallId, from, to),
      // Suppliers' invoices, all of each on its date, paid or not: what went into the store under products, the rest under its group.
      db.prepare('SELECT COALESCE(SUM(total), 0) AS n, COUNT(*) AS invoices FROM supplier_invoices WHERE hall_id = ? AND date BETWEEN ? AND ?').bind(hallId, from, to),
      db
        .prepare(
          `SELECT CASE WHEN l.item_id IS NULL THEN l.grp ELSE 'products' END AS grp, SUM(l.total) AS n
           FROM supplier_invoice_lines l JOIN supplier_invoices i ON i.id = l.invoice_id WHERE i.hall_id = ? AND i.date BETWEEN ? AND ? GROUP BY 1`,
        )
        .bind(hallId, from, to),
    ]);
    const w = wages.results[0] as { n: number; shifts: number };
    const s = store.results[0] as { n: number; moves: number };
    const p = pay.results[0] as { n: number; entries: number };
    const v = invoices.results[0] as { n: number; invoices: number };
    const byGroup = Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number>;
    for (const r of lines.results as { grp: Group; n: number }[]) byGroup[GROUPS.includes(r.grp) ? r.grp : 'other'] += r.n;
    const list = (items.results as ExpenseRow[]).map(expenseOut);
    return c.json({
      items: list,
      wages: { amount: w.n, shifts: w.shifts },
      store: { amount: s.n, moves: s.moves },
      /** Salaries and advances given through the payroll. */
      payroll: { amount: p.n, entries: p.entries },
      /** Suppliers' invoices of these days, paid or not. */
      purchases: { amount: v.n, invoices: v.invoices, byGroup },
      total: list.reduce((n, e) => n + e.amount, 0) + w.n + s.n + p.n + v.n,
    });
  });

  app.post('/api/owner/halls/:id/accounts/expenses', async (c) => {
    const { user, hall } = await accountsHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const id = uid();
    const amount = num(b.amount, 1, MAX_MONEY, 'المبلغ');
    const { grp, type, category } = await expenseTypeOf(c.env, hall, b);
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO hall_expenses (id, hall_id, category, grp, type, amount, date, party, note, booking_id, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hallId, category, grp, type, amount, dayOf(c.env, b.date), str(b.party, 60), str(b.note, 200), await bookingIdOf(c.env, hallId, b.bookingId), user.name ?? '', Date.now()),
      audit(c.env, user, 'accounts.expense', hallId, `${grp}/${type}: ${amount}`),
    ]);
    return c.json(expenseOut((await c.env.DB.prepare(`${EXPENSE_SELECT} WHERE e.id = ?`).bind(id).first<ExpenseRow>())!));
  });

  app.patch('/api/owner/halls/:id/accounts/expenses/:expense', async (c) => {
    const { user, hall } = await accountsHall(c);
    const b = await body(c);
    const hallId = hall.hall.id;
    const e = await c.env.DB.prepare('SELECT id, grp, type, damage_id FROM hall_expenses WHERE id = ? AND hall_id = ?').bind(c.req.param('expense'), hallId).first<{ id: string; grp: Group; type: string; damage_id: string | null }>();
    if (!e) fail(404, 'NOT_FOUND', 'هذا المصروف غير موجود.');
    if (e!.damage_id) fail(409, 'FROM_DAMAGE', FROM_DAMAGE);
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (b.category !== undefined || b.grp !== undefined || b.type !== undefined) {
      const t = await expenseTypeOf(c.env, hall, b, { grp: e!.grp, type: e!.type });
      put('category', t.category);
      put('grp', t.grp);
      put('type', t.type);
    }
    if (b.amount !== undefined) put('amount', num(b.amount, 1, MAX_MONEY, 'المبلغ'));
    if (b.date !== undefined) put('date', dayOf(c.env, b.date));
    if (b.party !== undefined) put('party', str(b.party, 60));
    if (b.note !== undefined) put('note', str(b.note, 200));
    if (b.bookingId !== undefined) put('booking_id', await bookingIdOf(c.env, hallId, b.bookingId));
    if (set.length) {
      await c.env.DB.batch([
        c.env.DB.prepare(`UPDATE hall_expenses SET ${set.join(', ')} WHERE id = ?`).bind(...binds, e!.id),
        audit(c.env, user, 'accounts.expense.update', hallId, Object.keys(b).join(',')),
      ]);
    }
    return c.json(expenseOut((await c.env.DB.prepare(`${EXPENSE_SELECT} WHERE e.id = ?`).bind(e!.id).first<ExpenseRow>())!));
  });

  app.delete('/api/owner/halls/:id/accounts/expenses/:expense', async (c) => {
    const { user, hall } = await accountsHall(c);
    const e = await c.env.DB.prepare('SELECT id, category, amount, damage_id FROM hall_expenses WHERE id = ? AND hall_id = ?').bind(c.req.param('expense'), hall.hall.id).first<ExpenseRow>();
    if (!e) fail(404, 'NOT_FOUND', 'هذا المصروف غير موجود.');
    if (e!.damage_id) fail(409, 'FROM_DAMAGE', FROM_DAMAGE);
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM hall_expenses WHERE id = ?').bind(e!.id), audit(c.env, user, 'accounts.expense.remove', hall.hall.id, `${e!.category}: ${e!.amount}`)]);
    return c.json({ ok: true });
  });

  /* ── damage at an event ── */

  /**
   * The day of a damage: one of the booking's days, never one still to come.
   * Without one, the latest of its days that has come.
   */
  const damageDay = (env: Env, days: DayRow[], v: unknown): ISO => {
    const until = addDays(today(env), 1);
    if (v === undefined || v === null || v === '') {
      const came = days.map((d) => d.date).filter((d) => d <= today(env));
      return came.at(-1) ?? fail(409, 'NOT_YET', 'تُسجَّل الأضرار يوم المناسبة أو بعده.');
    }
    if (!isISO(v) || !days.some((d) => d.date === v)) fail(400, 'BAD_DATE', 'اختر يوماً من أيام الحجز.');
    if ((v as ISO) > until) fail(400, 'BAD_DATE', 'تُسجَّل الأضرار يوم المناسبة أو بعده.');
    return v as ISO;
  };

  /** What is written down of a damage: what it was, its whole cost and the customer's share (0 to the cost). */
  const damageInput = (b: Record<string, unknown>, before?: DamageRow) => {
    const what = b.what === undefined && before ? before.what : str(b.what, 120);
    if (what.length < 2) fail(400, 'BAD_NAME', 'اكتب ما انكسر أو ضاع.');
    const cost = b.cost === undefined && before ? before.cost : num(b.cost, 1, MAX_MONEY, 'الكلفة كاملة');
    const share = b.customerShare === undefined ? Math.min(before?.customer_share ?? 0, cost) : num(b.customerShare, 0, cost, 'نصيب الزبون');
    return { what, cost, share, note: b.note === undefined && before ? before.note : str(b.note, 200) };
  };

  /** The hall's share as an expense of maintenance on the day of the damage, following it: written, changed, or gone when nothing is the hall's. */
  const shareStatements = async (env: Env, user: { name?: string | null }, hallId: string, leadId: string, damageId: string, d: { what: string; cost: number; share: number; date: ISO }) => {
    const db = env.DB;
    const had = await db.prepare('SELECT id FROM hall_expenses WHERE damage_id = ?').bind(damageId).first<{ id: string }>();
    const hallShare = d.cost - d.share;
    const note = `أضرار: ${d.what}`.slice(0, 200);
    if (hallShare <= 0) return had ? [db.prepare('DELETE FROM hall_expenses WHERE id = ?').bind(had.id)] : [];
    if (had) return [db.prepare('UPDATE hall_expenses SET amount = ?, date = ?, note = ?, booking_id = ? WHERE id = ?').bind(hallShare, d.date, note, leadId, had.id)];
    return [
      db
        .prepare(
          `INSERT INTO hall_expenses (id, hall_id, category, grp, type, amount, date, party, note, booking_id, damage_id, by_name, created_at)
           VALUES (?, ?, 'maintenance', 'other', 'maintenance', ?, ?, '', ?, ?, ?, ?, ?)`,
        )
        .bind(uid(), hallId, hallShare, d.date, note, leadId, damageId, user.name ?? '', Date.now()),
    ];
  };

  /** Something damaged or lost at an event: the customer's share goes on the bill, the hall's is an expense of maintenance. */
  app.post('/api/owner/halls/:id/accounts/bookings/:booking/damages', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    damagesOn(hall);
    const b = await body(c);
    const hallId = hall.hall.id;
    const { lead, days } = await daysOf(c.env, hallId, c.req.param('booking'));
    if (!days.some((d) => d.status === 'confirmed')) fail(409, 'NOT_CONFIRMED', 'تُسجَّل الأضرار على حجز مؤكد.');
    const d = damageInput(b);
    const date = damageDay(c.env, days, b.date);
    const have = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM booking_damages WHERE booking_id = ?').bind(lead.id).first<{ n: number }>();
    if ((have?.n ?? 0) >= MAX_DAMAGES) fail(409, 'TOO_MANY', `أقصى عدد للأضرار في الحجز ${MAX_DAMAGES}.`);
    const id = uid();
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO booking_damages (id, hall_id, booking_id, what, cost, customer_share, date, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hallId, lead.id, d.what, d.cost, d.share, date, d.note, user.name ?? '', Date.now()),
      ...(await shareStatements(c.env, user, hallId, lead.id, id, { ...d, date })),
      audit(c.env, user, 'accounts.damage', hallId, `${lead.code}: ${d.what} ${d.cost} (${d.share} / ${d.cost - d.share})`),
    ]);
    return c.json(await accountOf(c.env, hallId, lead.id, allows(access, 'bookings')));
  });

  app.patch('/api/owner/halls/:id/accounts/damages/:damage', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    damagesOn(hall);
    const b = await body(c);
    const hallId = hall.hall.id;
    const before = await c.env.DB.prepare('SELECT * FROM booking_damages WHERE id = ? AND hall_id = ?').bind(c.req.param('damage'), hallId).first<DamageRow>();
    if (!before) fail(404, 'NOT_FOUND', 'لم نعثر على هذه الأضرار.');
    const { lead, days } = await daysOf(c.env, hallId, before!.booking_id);
    const d = damageInput(b, before!);
    const date = b.date === undefined ? before!.date : damageDay(c.env, days, b.date);
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE booking_damages SET what = ?, cost = ?, customer_share = ?, date = ?, note = ? WHERE id = ?').bind(d.what, d.cost, d.share, date, d.note, before!.id),
      ...(await shareStatements(c.env, user, hallId, lead.id, before!.id, { ...d, date })),
      audit(c.env, user, 'accounts.damage.update', hallId, `${lead.code}: ${d.what} ${d.cost} (${d.share} / ${d.cost - d.share})`),
    ]);
    return c.json(await accountOf(c.env, hallId, lead.id, allows(access, 'bookings')));
  });

  /** A damage written by mistake: off the bill, and the hall's share off the expenses. */
  app.delete('/api/owner/halls/:id/accounts/damages/:damage', async (c) => {
    const { user, hall, access } = await accountsHall(c);
    damagesOn(hall);
    const hallId = hall.hall.id;
    const d = await c.env.DB.prepare('SELECT * FROM booking_damages WHERE id = ? AND hall_id = ?').bind(c.req.param('damage'), hallId).first<DamageRow>();
    if (!d) fail(404, 'NOT_FOUND', 'لم نعثر على هذه الأضرار.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM hall_expenses WHERE damage_id = ?').bind(d!.id),
      c.env.DB.prepare('DELETE FROM booking_damages WHERE id = ?').bind(d!.id),
      audit(c.env, user, 'accounts.damage.remove', hallId, `${d!.what} ${d!.cost}`),
    ]);
    return c.json(await accountOf(c.env, hallId, d!.booking_id, allows(access, 'bookings')));
  });

  /** The statement of a stretch of days, and what is owed today. */
  app.get('/api/owner/halls/:id/accounts/report', async (c) => {
    const { hall } = await accountsHall(c);
    const { from, to } = rangeOf(c);
    return c.json(await reportOf(c.env, hall.hall, from, to));
  });
}
