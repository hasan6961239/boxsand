import { body, type App, type Ctx } from './app';
import { hallOf } from './routes-owner';
import { erpOn } from './routes-staff';
import { allowedFeatures, type Feature, type HallBundle } from './halls';
import { audit } from './bookings';
import { GROUP_TEXT, presetOf, type Group } from './expenses';
import { addDays, arDay, arMonth, fail, isISO, localClock, num, str, uid, type Env, type ISO } from './util';

/**
 * The hall's money day by day (the daily register), each day's close, what
 * the owner takes out, and pay: by the event, by the day or by the month, with
 * advances, deductions, bonuses and payments.
 */

const MAX_MONEY = 10_000_000;
const MAX_LEDGER_DAYS = 92;
const PAY_TYPES = ['event', 'daily', 'monthly'] as const;
type PayType = (typeof PAY_TYPES)[number];
const ENTRY_KINDS = ['advance', 'deduction', 'bonus', 'payment'] as const;
type EntryKind = (typeof ENTRY_KINDS)[number];
const ENTRY_TEXT: Record<EntryKind, string> = { advance: 'سلفة', deduction: 'خصم', bonus: 'مكافأة', payment: 'صرف أجر' };
const METHOD_TEXT: Record<string, string> = { cash: 'نقداً', transfer: 'تحويل', card: 'بطاقة', cheque: 'صك', other: 'أخرى' };

const today = (env: Env) => localClock(Date.now(), env.TIMEZONE).date;
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const monthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
};
const prevMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
};

/** The hall's accounts, with this part allowed by the developers. */
async function partOf(c: Ctx, feature: Feature, need: 'accounts' | 'owner' = 'accounts') {
  const got = await hallOf(c, need);
  erpOn(got.hall);
  if (!allowedFeatures(got.hall.hall)[feature]) fail(403, 'NOT_ALLOWED', 'هذه الخاصية غير متاحة لصالتك حالياً. تواصل مع فريق التطبيق.');
  return got;
}

/** A day money moved: today unless given; never one still to come. */
function dayOf(env: Env, v: unknown): ISO {
  const now = today(env);
  if (v === undefined || v === null || v === '') return now;
  if (!isISO(v)) fail(400, 'BAD_DATE', 'تاريخ غير صحيح.');
  if ((v as ISO) > now) fail(400, 'BAD_DATE', 'لا يُسجَّل مبلغ بتاريخ قادم.');
  return v as ISO;
}

/* ───────────── every movement of money ───────────── */

export type Move = {
  date: ISO;
  /** Money in is positive, money out negative. */
  amount: number;
  kind: 'deposit' | 'deposit-back' | 'payment' | 'refund' | 'expense' | 'store' | 'wage' | 'advance' | 'salary' | 'withdrawal' | 'supplier' | 'close';
  label: string;
  detail: string;
  grp?: Group;
  bookingId?: string;
  id?: string;
};

/** Every movement of the hall's money in these days, from every record that holds one. */
export async function movesOf(env: Env, hallId: string, from: ISO, to: ISO): Promise<Move[]> {
  const db = env.DB;
  const offset = Math.round(localClock(Date.now(), env.TIMEZONE).offsetMs);
  const [deposits, payments, expenses, store, wages, entries, taken, suppliers] = await db.batch([
    // Deposits the hall holds or held: each booking once, with the day it came and the day it went back.
    db
      .prepare(
        `SELECT COALESCE(group_id, id) AS lead, SUM(deposit) AS deposit,
                MAX(CASE WHEN id = COALESCE(group_id, id) THEN COALESCE(CASE WHEN source = 'app' THEN receipt_at END, confirmed_at, created_at) END) AS came_at,
                MAX(refunded_at) AS back_at,
                MAX(CASE WHEN id = COALESCE(group_id, id) THEN code END) AS code,
                MAX(CASE WHEN id = COALESCE(group_id, id) THEN customer_name END) AS customer,
                MAX(CASE WHEN id = COALESCE(group_id, id) THEN source END) AS source
         FROM bookings WHERE hall_id = ? AND deposit > 0 GROUP BY lead
         HAVING MAX(CASE WHEN status = 'confirmed' OR confirmed_at IS NOT NULL OR refund_due = 1 OR refunded_at IS NOT NULL THEN 1 ELSE 0 END) = 1`,
      )
      .bind(hallId),
    db
      .prepare(
        `SELECT p.id, p.booking_id, p.kind, p.amount, p.method, p.date, p.note, b.code, b.customer_name
         FROM booking_payments p LEFT JOIN bookings b ON b.id = p.booking_id WHERE p.hall_id = ? AND p.date BETWEEN ? AND ?`,
      )
      .bind(hallId, from, to),
    db
      .prepare(
        `SELECT e.id, e.amount, e.date, e.grp, e.type, e.party, e.note, t.name AS type_name
         FROM hall_expenses e LEFT JOIN expense_types t ON t.id = e.type WHERE e.hall_id = ? AND e.date BETWEEN ? AND ?`,
      )
      .bind(hallId, from, to),
    db
      .prepare(
        `SELECT m.id, m.cost, m.date, m.qty, m.party, i.name, i.unit FROM store_moves m JOIN store_items i ON i.id = m.item_id
         WHERE m.hall_id = ? AND m.kind = 'in' AND m.cost > 0 AND m.invoice_id IS NULL AND m.date BETWEEN ? AND ?`,
      )
      .bind(hallId, from, to),
    db
      .prepare(
        `SELECT * FROM (SELECT t.id, t.wage, t.date AS worked, s.name,
                  CASE WHEN t.paid_at IS NULL THEN t.date ELSE date((t.paid_at + ${offset}) / 1000, 'unixepoch') END AS d
                FROM staff_shifts t JOIN hall_staff s ON s.id = t.staff_id WHERE t.hall_id = ? AND t.paid = 1 AND t.wage > 0)
         WHERE d BETWEEN ? AND ?`,
      )
      .bind(hallId, from, to),
    db
      .prepare(
        `SELECT e.id, e.kind, e.amount, e.date, e.month, e.note, s.name FROM staff_entries e JOIN hall_staff s ON s.id = e.staff_id
         WHERE e.hall_id = ? AND e.kind IN ('advance', 'payment') AND e.date BETWEEN ? AND ?`,
      )
      .bind(hallId, from, to),
    db.prepare('SELECT id, amount, date, note FROM owner_withdrawals WHERE hall_id = ? AND date BETWEEN ? AND ?').bind(hallId, from, to),
    // Money paid to suppliers leaves on the day it is paid; an invoice bought on credit moves no money by itself.
    db
      .prepare(
        `SELECT p.id, p.amount, p.date, p.method, p.note, s.name, i.number FROM supplier_payments p JOIN suppliers s ON s.id = p.supplier_id
         LEFT JOIN supplier_invoices i ON i.id = p.invoice_id WHERE p.hall_id = ? AND p.date BETWEEN ? AND ?`,
      )
      .bind(hallId, from, to),
  ]);
  const moves: Move[] = [];
  for (const d of deposits.results as { lead: string; deposit: number; came_at: number; back_at: number | null; code: string; customer: string; source: string }[]) {
    const came = localClock(d.came_at, env.TIMEZONE).date;
    const how = d.source === 'app' ? 'تحويل' : 'نقداً';
    if (came >= from && came <= to) moves.push({ date: came, amount: d.deposit, kind: 'deposit', label: `عربون ${d.customer}`, detail: `${d.code} · ${how}`, bookingId: d.lead });
    if (d.back_at) {
      const back = localClock(d.back_at, env.TIMEZONE).date;
      if (back >= from && back <= to) moves.push({ date: back, amount: -d.deposit, kind: 'deposit-back', label: `إرجاع عربون ${d.customer}`, detail: d.code, bookingId: d.lead });
    }
  }
  for (const p of payments.results as { id: string; booking_id: string; kind: 'in' | 'refund'; amount: number; method: string; date: ISO; note: string; code: string; customer_name: string }[]) {
    moves.push({
      date: p.date,
      amount: p.kind === 'refund' ? -p.amount : p.amount,
      kind: p.kind === 'refund' ? 'refund' : 'payment',
      label: `${p.kind === 'refund' ? 'مُرجَع إلى' : 'دفعة من'} ${p.customer_name ?? 'زبون'}`,
      detail: [p.code, METHOD_TEXT[p.method] ?? '', p.note].filter(Boolean).join(' · '),
      bookingId: p.booking_id,
      id: p.id,
    });
  }
  for (const e of expenses.results as { id: string; amount: number; date: ISO; grp: Group; type: string; party: string; note: string; type_name: string | null }[]) {
    const grp = (GROUP_TEXT[e.grp] ? e.grp : 'other') as Group;
    moves.push({ date: e.date, amount: -e.amount, kind: 'expense', label: presetOf(e.type)?.name ?? e.type_name ?? 'مصروف', detail: [GROUP_TEXT[grp], e.party, e.note].filter(Boolean).join(' · '), grp, id: e.id });
  }
  for (const m of store.results as { id: string; cost: number; date: ISO; qty: number; party: string; name: string; unit: string }[]) {
    moves.push({ date: m.date, amount: -m.cost, kind: 'store', label: `مشتريات المخزن: ${m.name}`, detail: [`${m.qty}${m.unit ? ` ${m.unit}` : ''}`, m.party].filter(Boolean).join(' · '), grp: 'products', id: m.id });
  }
  for (const w of wages.results as { id: string; wage: number; worked: ISO; name: string; d: ISO }[]) {
    moves.push({ date: w.d, amount: -w.wage, kind: 'wage', label: `أجر ${w.name}`, detail: `عن يوم عمل ${arDay(w.worked)}`, grp: 'staff', id: w.id });
  }
  for (const e of entries.results as { id: string; kind: EntryKind; amount: number; date: ISO; month: string; note: string; name: string }[]) {
    moves.push({ date: e.date, amount: -e.amount, kind: e.kind === 'advance' ? 'advance' : 'salary', label: `${ENTRY_TEXT[e.kind]}: ${e.name}`, detail: [`عن ${arMonth(e.month)}`, e.note].filter(Boolean).join(' · '), grp: 'staff', id: e.id });
  }
  for (const w of taken.results as { id: string; amount: number; date: ISO; note: string }[]) {
    moves.push({ date: w.date, amount: -w.amount, kind: 'withdrawal', label: 'مسحوبات صاحب الصالة', detail: w.note, id: w.id });
  }
  for (const p of suppliers.results as { id: string; amount: number; date: ISO; method: string; note: string; name: string; number: string | null }[]) {
    const bill = p.number === null ? '' : p.number ? `فاتورة رقم ${p.number}` : 'عن فاتورة';
    moves.push({ date: p.date, amount: -p.amount, kind: 'supplier', label: `دفعة للمورد ${p.name}`, detail: [bill, METHOD_TEXT[p.method] ?? '', p.note].filter(Boolean).join(' · '), id: p.id });
  }
  return moves;
}

/* ───────────── the daily register ───────────── */

type CloseRow = { id: string; date: ISO; expected: number; counted: number; note: string; by_name: string; created_at: number };

/**
 * The register from its first day: each day's movements, its close, and the
 * balance at the end of it. A closed day ends at what was counted; the
 * difference is a line of its own.
 */
async function registerOf(env: Env, h: HallBundle['hall'], to: ISO) {
  const start = h.cash_opening_date ?? '2000-01-01';
  const opening = h.cash_opening ?? 0;
  const [moves, closes] = await Promise.all([
    to >= start ? movesOf(env, h.id, start, to) : Promise.resolve([] as Move[]),
    env.DB.prepare('SELECT * FROM day_closes WHERE hall_id = ? AND date BETWEEN ? AND ? ORDER BY date').bind(h.id, start, to).all<CloseRow>(),
  ]);
  const byDay = new Map<ISO, Move[]>();
  for (const m of moves) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m]);
  const closeOf = new Map(closes.results.map((k) => [k.date, k]));
  const dates = [...new Set([...byDay.keys(), ...closeOf.keys()])].sort();
  let balance = opening;
  const days = dates.map((date) => {
    const lines = (byDay.get(date) ?? []).sort((a, b) => b.amount - a.amount);
    const inn = lines.filter((l) => l.amount > 0).reduce((n, l) => n + l.amount, 0);
    const out = -lines.filter((l) => l.amount < 0).reduce((n, l) => n + l.amount, 0);
    const before = balance;
    balance += inn - out;
    const k = closeOf.get(date);
    let close = null;
    if (k) {
      // What the register says now, against what was counted then.
      close = { counted: k.counted, expectedThen: k.expected, expected: balance, difference: k.counted - balance, note: k.note, byName: k.by_name, at: k.created_at };
      balance = k.counted;
    }
    return { date, opening: before, in: inn, out, lines, close, balance };
  });
  return { start: h.cash_opening_date ?? null, opening, days, balance };
}

/** The balance at the end of a day, before that day's own close. */
async function expectedAt(env: Env, h: HallBundle['hall'], date: ISO) {
  const r = await registerOf(env, h, date);
  const day = r.days.find((d) => d.date === date);
  if (!day) return r.balance;
  return day.close ? day.close.expected : day.balance;
}

/* ───────────── pay ───────────── */

type StaffPayRow = { id: string; name: string; job: string; pay_type: PayType; wage: number; salary: number; active: number; created_at: number };
type EntryRow = { id: string; staff_id: string; kind: EntryKind; amount: number; date: ISO; month: string; note: string; by_name: string; created_at: number };

/** Each employee's pay for a month: what was earned, what changed it, what was given, and what is left. */
async function payrollOf(env: Env, hallId: string, month: string) {
  const db = env.DB;
  const [staff, shifts, entries] = await db.batch([
    db.prepare('SELECT id, name, job, pay_type, wage, salary, active, created_at FROM hall_staff WHERE hall_id = ? ORDER BY active DESC, name').bind(hallId),
    db
      .prepare(
        `SELECT staff_id, COUNT(*) AS days, COALESCE(SUM(wage), 0) AS earned, COALESCE(SUM(CASE WHEN paid = 1 THEN wage ELSE 0 END), 0) AS paid,
                SUM(CASE WHEN booking_id IS NOT NULL THEN 1 ELSE 0 END) AS events
         FROM staff_shifts WHERE hall_id = ? AND status IN ('present', 'late') AND date BETWEEN ? AND ? GROUP BY staff_id`,
      )
      .bind(hallId, `${month}-01`, monthEnd(month)),
    db.prepare('SELECT * FROM staff_entries WHERE hall_id = ? AND month = ? ORDER BY date, created_at').bind(hallId, month),
  ]);
  const shiftOf = new Map((shifts.results as { staff_id: string; days: number; earned: number; paid: number; events: number }[]).map((r) => [r.staff_id, r]));
  const all = entries.results as EntryRow[];
  const monthOver = localClock(Date.now(), env.TIMEZONE).date > monthEnd(month);
  const rows = (staff.results as StaffPayRow[])
    .map((s) => {
      const sh = shiftOf.get(s.id) ?? { days: 0, earned: 0, paid: 0, events: 0 };
      const mine = all.filter((e) => e.staff_id === s.id);
      const sum = (k: EntryKind) => mine.filter((e) => e.kind === k).reduce((n, e) => n + e.amount, 0);
      // A salary is owed for a month the employee was already with the hall, while kept on.
      const startedBy = localClock(s.created_at, env.TIMEZONE).date <= monthEnd(month);
      const earned = s.pay_type === 'monthly' ? (startedBy && s.active ? s.salary : 0) : sh.earned;
      const bonus = sum('bonus');
      const deduction = sum('deduction');
      const advance = sum('advance');
      const payment = sum('payment');
      const owed = earned + bonus - deduction - sh.paid - advance - payment;
      return {
        id: s.id,
        name: s.name,
        job: s.job,
        payType: s.pay_type,
        wage: s.wage,
        salary: s.salary,
        active: !!s.active,
        days: sh.days,
        events: sh.events,
        earned,
        bonus,
        deduction,
        /** Days' wages marked paid one by one, on the attendance page. */
        paidDays: sh.paid,
        advance,
        payment,
        owed,
        entries: mine.map((e) => ({ id: e.id, kind: e.kind, amount: e.amount, date: e.date, note: e.note, byName: e.by_name, at: e.created_at })),
      };
    })
    .filter((r) => r.active || r.days || r.entries.length);
  const total = (k: 'earned' | 'bonus' | 'deduction' | 'paidDays' | 'advance' | 'payment' | 'owed') => rows.reduce((n, r) => n + r[k], 0);
  return {
    month,
    over: monthOver,
    staff: rows,
    totals: { earned: total('earned'), bonus: total('bonus'), deduction: total('deduction'), paid: total('paidDays') + total('advance') + total('payment'), owed: rows.reduce((n, r) => n + Math.max(0, r.owed), 0) },
  };
}

/**
 * Pay still owed today: for those paid by the event or the day, every day of
 * work not yet paid, less what changed it; for those on a salary, last month's
 * salary still unpaid (this month's is not due yet).
 */
export async function wagesOwed(env: Env, hallId: string, day: ISO): Promise<{ total: number; shifts: number; staff: number }> {
  const last = prevMonth(day.slice(0, 7));
  const rows = await env.DB
    .prepare(
      `SELECT s.id, s.pay_type, s.salary, s.active, s.created_at,
         (SELECT COALESCE(SUM(wage), 0) FROM staff_shifts t WHERE t.staff_id = s.id AND t.status IN ('present', 'late') AND t.paid = 0) AS unpaid,
         (SELECT COUNT(*) FROM staff_shifts t WHERE t.staff_id = s.id AND t.status IN ('present', 'late') AND t.paid = 0 AND t.wage > 0) AS days,
         (SELECT COALESCE(SUM(CASE kind WHEN 'bonus' THEN amount ELSE -amount END), 0) FROM staff_entries e WHERE e.staff_id = s.id) AS changes,
         (SELECT COALESCE(SUM(CASE kind WHEN 'bonus' THEN amount ELSE -amount END), 0) FROM staff_entries e WHERE e.staff_id = s.id AND e.month = ?2) AS last_changes
       FROM hall_staff s WHERE s.hall_id = ?1`,
    )
    .bind(hallId, last)
    .all<{ id: string; pay_type: PayType; salary: number; active: number; created_at: number; unpaid: number; days: number; changes: number; last_changes: number }>();
  let total = 0;
  let shifts = 0;
  let staff = 0;
  for (const r of rows.results) {
    let owed: number;
    if (r.pay_type === 'monthly') {
      const startedBy = localClock(r.created_at, env.TIMEZONE).date <= monthEnd(last);
      owed = (startedBy && r.active ? r.salary : 0) + r.last_changes;
    } else {
      owed = r.unpaid + r.changes;
      if (owed > 0) shifts += r.days;
    }
    if (owed > 0) {
      total += owed;
      staff += 1;
    }
  }
  return { total, shifts, staff };
}

/* ───────────── routes ───────────── */

export function ledgerRoutes(app: App) {
  /** The daily register: days with their movements, each day's close and balance. */
  app.get('/api/owner/halls/:id/accounts/ledger', async (c) => {
    const { hall } = await partOf(c, 'ledger');
    const now = today(c.env);
    const to = c.req.query('to') ?? now;
    const from = c.req.query('from') ?? addDays(to, -30);
    if (!isISO(from) || !isISO(to) || to < from) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
    if (to > addDays(from, MAX_LEDGER_DAYS)) fail(400, 'BAD_DATE', `أقصى مدة ${MAX_LEDGER_DAYS} يوماً.`);
    const r = await registerOf(c.env, hall.hall, to);
    const shown = r.days.filter((d) => d.date >= from);
    const before = r.days.filter((d) => d.date < from).at(-1);
    const openingOfRange = before ? before.balance : r.opening;
    return c.json({
      start: r.start,
      opening: r.opening,
      from,
      to,
      /** The balance on the morning of the first day shown. */
      balanceBefore: from >= (r.start ?? '0000') ? openingOfRange : r.opening,
      days: shown.reverse(),
      totals: { in: shown.reduce((n, d) => n + d.in, 0), out: shown.reduce((n, d) => n + d.out, 0) },
      balance: r.balance,
      today: now,
      closes: { allowed: allowedFeatures(hall.hall).dayClose },
      withdrawals: { allowed: allowedFeatures(hall.hall).withdrawals },
    });
  });

  /** The end of a day: what was counted. A day closed again keeps the latest count. */
  app.post('/api/owner/halls/:id/accounts/closes', async (c) => {
    const { user, hall } = await partOf(c, 'dayClose');
    const b = await body(c);
    const date = dayOf(c.env, b.date);
    if (hall.hall.cash_opening_date && date < hall.hall.cash_opening_date) fail(400, 'BAD_DATE', 'هذا اليوم قبل بداية دفتر اليومية.');
    const counted = num(b.counted, 0, MAX_MONEY * 10, 'المبلغ المعدود');
    const expected = await expectedAt(c.env, hall.hall, date);
    await c.env.DB.batch([
      c.env.DB
        .prepare(
          `INSERT INTO day_closes (id, hall_id, date, expected, counted, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (hall_id, date) DO UPDATE SET expected = excluded.expected, counted = excluded.counted, note = excluded.note, by_name = excluded.by_name, created_at = excluded.created_at`,
        )
        .bind(uid(), hall.hall.id, date, expected, counted, str(b.note, 200), user.name ?? '', Date.now()),
      audit(c.env, user, 'accounts.close', hall.hall.id, `${date}: ${counted} / ${expected}`),
    ]);
    return c.json({ date, expected, counted, difference: counted - expected });
  });

  /** A close taken back: the day is open again, and the balance runs on from the register. */
  app.delete('/api/owner/halls/:id/accounts/closes/:date', async (c) => {
    const { user, hall } = await partOf(c, 'dayClose');
    const date = c.req.param('date');
    const res = await c.env.DB.prepare('DELETE FROM day_closes WHERE hall_id = ? AND date = ?').bind(hall.hall.id, date).run();
    if (!res.meta.changes) fail(404, 'NOT_FOUND', 'هذا اليوم غير مُقفل.');
    await audit(c.env, user, 'accounts.close.remove', hall.hall.id, date).run();
    return c.json({ ok: true });
  });

  /** What the owner takes out of the hall's money. Only the owner writes it down. */
  app.post('/api/owner/halls/:id/accounts/withdrawals', async (c) => {
    const { user, hall } = await partOf(c, 'withdrawals', 'owner');
    const b = await body(c);
    const id = uid();
    const amount = num(b.amount, 1, MAX_MONEY, 'المبلغ');
    const date = dayOf(c.env, b.date);
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO owner_withdrawals (id, hall_id, amount, date, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, hall.hall.id, amount, date, str(b.note, 200), user.name ?? '', Date.now()),
      audit(c.env, user, 'accounts.withdrawal', hall.hall.id, `${date}: ${amount}`),
    ]);
    return c.json({ id, amount, date });
  });

  app.delete('/api/owner/halls/:id/accounts/withdrawals/:withdrawal', async (c) => {
    const { user, hall } = await partOf(c, 'withdrawals', 'owner');
    const w = await c.env.DB.prepare('SELECT id, amount, date FROM owner_withdrawals WHERE id = ? AND hall_id = ?').bind(c.req.param('withdrawal'), hall.hall.id).first<{ id: string; amount: number; date: ISO }>();
    if (!w) fail(404, 'NOT_FOUND', 'لم نعثر على هذا السحب.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM owner_withdrawals WHERE id = ?').bind(w!.id), audit(c.env, user, 'accounts.withdrawal.remove', hall.hall.id, `${w!.date}: ${w!.amount}`)]);
    return c.json({ ok: true });
  });

  /** The month's pay, employee by employee. */
  app.get('/api/owner/halls/:id/accounts/payroll', async (c) => {
    const { hall } = await partOf(c, 'payroll');
    const month = c.req.query('month') ?? today(c.env).slice(0, 7);
    if (!isMonth(month)) fail(400, 'BAD_DATE', 'اختر الشهر.');
    return c.json({ ...(await payrollOf(c.env, hall.hall.id, month)), entriesAllowed: allowedFeatures(hall.hall).staffEntries });
  });

  /** How an employee is paid: by the event, by the day (the wage of each day of work), or a monthly salary. */
  app.patch('/api/owner/halls/:id/accounts/payroll/staff/:staff', async (c) => {
    const { user, hall } = await partOf(c, 'payroll');
    const b = await body(c);
    const s = await c.env.DB.prepare('SELECT id, name, pay_type, wage, salary FROM hall_staff WHERE id = ? AND hall_id = ?').bind(c.req.param('staff'), hall.hall.id).first<StaffPayRow>();
    if (!s) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الموظف.');
    const payType = b.payType === undefined ? s!.pay_type : PAY_TYPES.includes(b.payType as PayType) ? (b.payType as PayType) : fail(400, 'BAD_INPUT', 'نوع أجر غير معروف.');
    const wage = b.wage === undefined ? s!.wage : num(b.wage, 0, 100_000, 'الأجر');
    const salary = b.salary === undefined ? s!.salary : num(b.salary, 0, 1_000_000, 'الراتب الشهري');
    if (payType === 'monthly' && !salary) fail(400, 'BAD_INPUT', 'اكتب الراتب الشهري.');
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE hall_staff SET pay_type = ?, wage = ?, salary = ? WHERE id = ?').bind(payType, wage, salary, s!.id),
      audit(c.env, user, 'accounts.pay_type', hall.hall.id, `${s!.name}: ${payType} ${payType === 'monthly' ? salary : wage}`),
    ]);
    return c.json({ id: s!.id, payType, wage, salary });
  });

  /** An advance, a deduction, a bonus or a payment of pay, counted in a month. */
  app.post('/api/owner/halls/:id/accounts/payroll/entries', async (c) => {
    const { user, hall } = await partOf(c, 'payroll');
    const b = await body(c);
    const kind = ENTRY_KINDS.includes(b.kind as EntryKind) ? (b.kind as EntryKind) : fail(400, 'BAD_INPUT', 'نوع غير معروف.');
    // Advances, deductions and bonuses are their own part; paying what is owed is the payroll itself.
    if (kind !== 'payment' && !allowedFeatures(hall.hall).staffEntries) fail(403, 'NOT_ALLOWED', 'السلف والخصومات والمكافآت غير متاحة لصالتك حالياً.');
    const s = await c.env.DB.prepare('SELECT id, name FROM hall_staff WHERE id = ? AND hall_id = ?').bind(str(b.staffId, 60), hall.hall.id).first<{ id: string; name: string }>();
    if (!s) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الموظف.');
    const amount = num(b.amount, 1, MAX_MONEY, 'المبلغ');
    const date = dayOf(c.env, b.date);
    const month = b.month === undefined || b.month === '' ? date.slice(0, 7) : isMonth(b.month) ? b.month : fail(400, 'BAD_DATE', 'اختر الشهر.');
    const id = uid();
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO staff_entries (id, hall_id, staff_id, kind, amount, date, month, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, hall.hall.id, s!.id, kind, amount, date, month, str(b.note, 200), user.name ?? '', Date.now()),
      audit(c.env, user, `accounts.pay.${kind}`, hall.hall.id, `${s!.name}: ${amount} (${month})`),
    ]);
    return c.json((await payrollOf(c.env, hall.hall.id, month)).staff.find((r) => r.id === s!.id) ?? null);
  });

  app.delete('/api/owner/halls/:id/accounts/payroll/entries/:entry', async (c) => {
    const { user, hall } = await partOf(c, 'payroll');
    const e = await c.env.DB.prepare('SELECT id, kind, amount, month FROM staff_entries WHERE id = ? AND hall_id = ?').bind(c.req.param('entry'), hall.hall.id).first<EntryRow>();
    if (!e) fail(404, 'NOT_FOUND', 'لم نعثر على هذا القيد.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM staff_entries WHERE id = ?').bind(e!.id), audit(c.env, user, 'accounts.pay.remove', hall.hall.id, `${e!.kind}: ${e!.amount} (${e!.month})`)]);
    return c.json({ ok: true });
  });
}
