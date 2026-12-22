import { body, type App, type Ctx } from './app';
import { audit } from './bookings';
import { allowedFeatures, type HallBundle } from './halls';
import { hallOf } from './routes-owner';
import { erpOn } from './routes-staff';
import { addDays, fail, isISO, localClock, num, phoneOf, str, uid, type Env, type ISO } from './util';

/** Kinds of dish, in the order a menu lists them. */
export const FOOD_CATEGORIES = ['main', 'starter', 'sweets', 'drinks', 'hospitality', 'other'] as const;
/** What one price is for: a guest, a tray, a piece, a kilo, or the whole event. */
export const FOOD_UNITS = ['person', 'tray', 'piece', 'kg', 'event'] as const;
const LINE_STATUS = ['planned', 'arrived', 'served'] as const;
/** Where an event's food comes from: what the customer brings, or the hall's menu at a price. */
const FOOD_SOURCES = ['customer', 'hall'] as const;
const CLOSED = ['rejected', 'cancelled', 'expired'];

const MAX_MENU = 200;
const MAX_CATERERS = 50;
const MAX_LINES = 80;
/** The most things one customer's list holds. */
const MAX_BROUGHT = 60;
const MAX_STORE = 300;
const MAX_PLACES = 20;
const MAX_PRICE = 1_000_000;
const MAX_QTY = 100_000;
const MAX_STORE_QTY = 10_000_000;
/** The longest stretch of days one food list covers. */
const MAX_FOOD_DAYS = 62;

type CatererRow = { id: string; hall_id: string; name: string; phone: string | null; notes: string; active: number; created_at: number };
type ItemRow = {
  id: string;
  hall_id: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  cost: number;
  caterer_id: string | null;
  public: number;
  active: number;
  position: number;
  created_at: number;
};
type LineRow = {
  id: string;
  hall_id: string;
  booking_id: string;
  item_id: string | null;
  name: string;
  category: string;
  unit: string;
  qty: number;
  price: number;
  cost: number;
  caterer_id: string | null;
  caterer_name: string | null;
  arrive_min: number | null;
  serve_min: number | null;
  status: (typeof LINE_STATUS)[number];
  arrived_at: number | null;
  served_at: number | null;
  note: string;
  created_at: number;
};
type FoodBookingRow = {
  id: string;
  code: string;
  date: ISO;
  slot_label: string;
  start_min: number;
  end_min: number;
  status: string;
  event_type: string;
  guests: number;
  guests_actual: number | null;
  customer_name: string;
  food_notes: string;
  food_source: string;
};
/** Something the customer brings for his event. */
type BroughtRow = {
  id: string;
  hall_id: string;
  booking_id: string;
  name: string;
  qty: number | null;
  unit: string;
  note: string;
  arrive_min: number | null;
  serve_min: number | null;
  status: (typeof LINE_STATUS)[number];
  arrived_at: number | null;
  served_at: number | null;
  by_name: string;
  created_at: number;
};
/** An employee put on an event. */
type DutyRow = { booking_id: string; name: string; job: string; task: string; status: string };
type StoreItemRow = { id: string; hall_id: string; name: string; unit: string; qty: number; min_qty: number; notes: string; active: number; created_at: number };
type PlaceRow = { id: string; hall_id: string; name: string; position: number; active: number; created_at: number };
type StockRow = { item_id: string; place_id: string; qty: number };
type TransferRow = {
  id: string;
  hall_id: string;
  item_id: string;
  item_name: string;
  unit: string;
  from_place: string;
  from_name: string | null;
  to_place: string;
  to_name: string | null;
  qty: number;
  date: ISO;
  note: string;
  by_name: string;
  created_at: number;
};
type MoveRow = {
  id: string;
  hall_id: string;
  item_id: string;
  item_name?: string;
  unit?: string;
  place_id: string | null;
  place_name?: string | null;
  kind: 'in' | 'out';
  qty: number;
  cost: number | null;
  party: string;
  booking_id: string | null;
  booking_code?: string | null;
  booking_customer?: string | null;
  date: ISO;
  note: string;
  by_name: string;
  created_at: number;
};

const catererOut = (r: CatererRow) => ({ id: r.id, name: r.name, phone: r.phone, notes: r.notes, active: !!r.active });

const itemOut = (r: ItemRow) => ({
  id: r.id,
  name: r.name,
  category: r.category,
  unit: r.unit,
  price: r.price,
  cost: r.cost,
  /** Null: made in the hall's own kitchen. */
  catererId: r.caterer_id,
  public: !!r.public,
  active: !!r.active,
});

const lineOut = (r: LineRow) => ({
  id: r.id,
  bookingId: r.booking_id,
  itemId: r.item_id,
  name: r.name,
  category: r.category,
  unit: r.unit,
  qty: r.qty,
  price: r.price,
  cost: r.cost,
  catererId: r.caterer_id,
  catererName: r.caterer_name,
  arriveMin: r.arrive_min,
  serveMin: r.serve_min,
  status: r.status,
  arrivedAt: r.arrived_at,
  servedAt: r.served_at,
  note: r.note,
});

// No phone number: the kitchen needs whose event it is, not how to call them.
const bookingOut = (r: FoodBookingRow, customerFood: boolean) => ({
  id: r.id,
  code: r.code,
  date: r.date,
  slotLabel: r.slot_label,
  startMin: r.start_min,
  endMin: r.end_min,
  status: r.status,
  eventType: r.event_type,
  guests: r.guests,
  guestsActual: r.guests_actual,
  customerName: r.customer_name,
  foodNotes: r.food_notes,
  /** 'customer' or 'hall'; always 'hall' while food from the customer is not allowed for the hall. */
  foodSource: customerFood && r.food_source === 'customer' ? 'customer' : 'hall',
});

const broughtOut = (r: BroughtRow) => ({
  id: r.id,
  bookingId: r.booking_id,
  name: r.name,
  /** Null: not counted. */
  qty: r.qty,
  unit: r.unit,
  note: r.note,
  arriveMin: r.arrive_min,
  serveMin: r.serve_min,
  status: r.status,
  arrivedAt: r.arrived_at,
  servedAt: r.served_at,
  byName: r.by_name,
});

const storeItemOut = (r: StoreItemRow, stock: StockRow[] = []) => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  /** In all places together. */
  qty: r.qty,
  minQty: r.min_qty,
  notes: r.notes,
  active: !!r.active,
  /** Less left than the hall wants to keep (all places together). */
  low: r.min_qty > 0 && r.qty <= r.min_qty,
  /** How much is in each place that has held it. */
  stock: stock.map((s) => ({ placeId: s.place_id, qty: s.qty })),
});

const transferOut = (r: TransferRow) => ({
  id: r.id,
  itemId: r.item_id,
  itemName: r.item_name,
  unit: r.unit,
  from: { id: r.from_place, name: r.from_name ?? '' },
  to: { id: r.to_place, name: r.to_name ?? '' },
  qty: r.qty,
  date: r.date,
  note: r.note,
  byName: r.by_name,
  at: r.created_at,
});

const moveOut = (r: MoveRow) => ({
  id: r.id,
  itemId: r.item_id,
  itemName: r.item_name ?? '',
  unit: r.unit ?? '',
  placeId: r.place_id,
  placeName: r.place_name ?? '',
  kind: r.kind,
  qty: r.qty,
  cost: r.cost,
  party: r.party,
  bookingId: r.booking_id,
  booking: r.booking_id && r.booking_code ? { code: r.booking_code, customerName: r.booking_customer ?? '' } : null,
  date: r.date,
  note: r.note,
  byName: r.by_name,
  at: r.created_at,
});

/* ───────────── checks ───────────── */

/** A hall's food and store: for its owner, and employees allowed to run the kitchen. */
async function foodHall(c: Ctx) {
  const got = await hallOf(c, 'food');
  erpOn(got.hall);
  return got;
}

const pick = <T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] => (list.includes(v as never) ? (v as T[number]) : fallback);

/** Minutes of the day, or null when left empty. */
function minuteOf(v: unknown, label: string): number | null {
  if (v === null || v === undefined || v === '') return null;
  return num(v, 0, 1439, label);
}

const money = (v: unknown, label: string) => (v === undefined || v === null || v === '' ? 0 : num(v, 0, MAX_PRICE, label));

/** A quantity in the store, to two decimals: 2.5 كيلو. */
function amount(v: unknown, label: string, positive: boolean): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.trim().replace(/[٫,]/, '.')) : NaN;
  const r = Math.round(n * 100) / 100;
  if (!Number.isFinite(n) || Math.abs(r - n) > 1e-9 || n < 0 || (positive && r <= 0) || n > MAX_STORE_QTY) {
    fail(400, 'BAD_INPUT', `«${label}»: اكتب رقماً${positive ? ' أكبر من صفر' : ''}، ويجوز كسر بخانتين مثل 2.5`);
  }
  return r;
}

const nameOf = (v: unknown, what: string) => {
  const name = str(v, 60);
  if (name.length < 2) fail(400, 'BAD_NAME', `اكتب ${what}.`);
  return name;
};

const TAKEN = {
  menu_items: 'في القائمة صنف بهذا الاسم. عدّل الصنف الموجود أو اختر اسماً آخر.',
  hall_caterers: 'يوجد متعهد بهذا الاسم.',
  store_items: 'في المخزن صنف بهذا الاسم. سجّل له دخولاً بدلاً من إضافته مرة أخرى.',
  store_places: 'يوجد مخزن بهذا الاسم.',
} as const;

/** One hall does not give two dishes, caterers or supplies the same name (a second click on «إضافة» included). */
async function nameFree(env: Env, table: keyof typeof TAKEN, hallId: string, name: string, except = '') {
  const row = await env.DB.prepare(`SELECT 1 AS x FROM ${table} WHERE hall_id = ? AND name = ? AND id != ? LIMIT 1`).bind(hallId, name, except).first();
  if (row) fail(409, 'NAME_TAKEN', TAKEN[table]);
}

/** A caterer of this hall, or null for the hall's own kitchen. */
async function catererOf(env: Env, hallId: string, v: unknown): Promise<string | null> {
  if (v === null || v === undefined || v === '') return null;
  const row = await env.DB.prepare('SELECT id FROM hall_caterers WHERE id = ? AND hall_id = ?').bind(str(v, 60), hallId).first<{ id: string }>();
  return row?.id ?? fail(400, 'BAD_INPUT', 'المتعهد المختار غير موجود.');
}

async function bookingOf(env: Env, hallId: string, id: string) {
  const row = await env.DB
    .prepare('SELECT id, status, guests, code, food_source FROM bookings WHERE id = ? AND hall_id = ?')
    .bind(id, hallId)
    .first<{ id: string; status: string; guests: number; code: string; food_source: string }>();
  return row ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
}

/** Food from the customer is a part the developers allow per hall. */
function customerFoodOn(hall: HallBundle) {
  if (!allowedFeatures(hall.hall).customerFood) fail(403, 'NOT_ALLOWED', 'الأكل من الزبون غير متاح لصالتك حالياً. تواصل مع فريق التطبيق.');
}

/** So is a store in more than one place. */
function multiStoreOn(hall: HallBundle) {
  if (!allowedFeatures(hall.hall).multiStore) fail(403, 'NOT_ALLOWED', 'أكثر من مخزن غير متاح لصالتك حالياً. تواصل مع فريق التطبيق.');
}

/** A quantity the customer brings: empty when not counted. */
const broughtQty = (v: unknown, name: string) => {
  if (v === undefined || v === null || v === '') return null;
  const n = amount(v, `الكمية من ${name}`, true);
  return n <= MAX_QTY ? n : fail(400, 'BAD_INPUT', `«الكمية من ${name}»: أكبر من المعقول.`);
};

/* ───────────── what each event is served ───────────── */

const BOOKING_COLS = 'b.id, b.code, b.date, b.slot_label, b.start_min, b.end_min, b.status, b.event_type, b.guests, b.guests_actual, b.customer_name, b.food_notes, b.food_source';

const groupBy = <T extends { booking_id: string }>(rows: T[]) => {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(r.booking_id, [...(map.get(r.booking_id) ?? []), r]);
  return map;
};

/**
 * Bookings with what they are served, oldest first: one booking, or the days
 * from–to (live bookings, and closed ones that still have food on them, so a
 * cancelled event's order is not forgotten in the kitchen). With each: the
 * hall's dishes, what the customer brings (while the hall may use that), and
 * the employees put on it, who prepare and serve.
 */
async function foodOf(env: Env, hall: HallBundle, where: { from: ISO; to: ISO } | { bookingId: string }) {
  const hallId = hall.hall.id;
  const customerFood = allowedFeatures(hall.hall).customerFood;
  const cond = 'bookingId' in where
    ? 'b.hall_id = ? AND b.id = ?'
    : `b.hall_id = ? AND b.date >= ? AND b.date <= ? AND (b.status IN ('tentative', 'review', 'confirmed')
        OR EXISTS (SELECT 1 FROM booking_food x WHERE x.booking_id = b.id) OR EXISTS (SELECT 1 FROM customer_food y WHERE y.booking_id = b.id))`;
  const binds = 'bookingId' in where ? [hallId, where.bookingId] : [hallId, where.from, where.to];
  const ids = `SELECT b.id FROM bookings b WHERE ${cond}`;
  const [bookings, lines, duty, brought] = await env.DB.batch([
    env.DB.prepare(`SELECT ${BOOKING_COLS} FROM bookings b WHERE ${cond} ORDER BY b.date, b.start_min LIMIT 300`).bind(...binds),
    env.DB
      .prepare(
        `SELECT f.*, k.name AS caterer_name FROM booking_food f LEFT JOIN hall_caterers k ON k.id = f.caterer_id
         WHERE f.booking_id IN (${ids}) ORDER BY f.created_at`,
      )
      .bind(...binds),
    env.DB
      .prepare(
        `SELECT t.booking_id, s.name, s.job, t.task, t.status FROM staff_shifts t JOIN hall_staff s ON s.id = t.staff_id
         WHERE t.booking_id IN (${ids}) ORDER BY s.name`,
      )
      .bind(...binds),
    ...(customerFood ? [env.DB.prepare(`SELECT * FROM customer_food WHERE booking_id IN (${ids}) ORDER BY created_at`).bind(...binds)] : []),
  ]);
  const linesOf = groupBy(lines.results as LineRow[]);
  const dutyOf = groupBy(duty.results as DutyRow[]);
  const broughtOf = groupBy((brought?.results ?? []) as BroughtRow[]);
  return (bookings.results as FoodBookingRow[]).map((b) => {
    const mine = linesOf.get(b.id) ?? [];
    const theirs = broughtOf.get(b.id) ?? [];
    // In the order things go out on the night, counted from the start of the event
    // (00:30 after a 20:00 start comes last), then by kind of dish.
    const when = (l: { serve_min: number | null; arrive_min: number | null }) => {
      const t = l.serve_min ?? l.arrive_min;
      return t === null ? 99_999 : (t - b.start_min + 1440) % 1440;
    };
    mine.sort((x, y) => when(x) - when(y) || FOOD_CATEGORIES.indexOf(x.category as never) - FOOD_CATEGORIES.indexOf(y.category as never));
    theirs.sort((x, y) => when(x) - when(y) || x.created_at - y.created_at);
    return {
      booking: bookingOut(b, customerFood),
      lines: mine.map(lineOut),
      /** What the customer brings; kept, but not in use, while the event's food is from the hall. */
      customerItems: theirs.map(broughtOut),
      onDuty: (dutyOf.get(b.id) ?? []).map((d) => ({ name: d.name, job: d.job, task: d.task, status: d.status })),
      totals: {
        price: mine.reduce((s, l) => s + l.qty * l.price, 0),
        cost: mine.reduce((s, l) => s + l.qty * l.cost, 0),
      },
    };
  });
}

async function oneBookingFood(env: Env, hall: HallBundle, bookingId: string) {
  const [entry] = await foodOf(env, hall, { bookingId });
  return entry ?? fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
}

/* ───────────── the store ───────────── */

const MOVE_SELECT = `SELECT m.*, i.name AS item_name, i.unit, p.name AS place_name, b.code AS booking_code, b.customer_name AS booking_customer
  FROM store_moves m JOIN store_items i ON i.id = m.item_id LEFT JOIN store_places p ON p.id = m.place_id LEFT JOIN bookings b ON b.id = m.booking_id`;

const TRANSFER_SELECT = `SELECT t.*, i.name AS item_name, i.unit, a.name AS from_name, z.name AS to_name
  FROM store_transfers t JOIN store_items i ON i.id = t.item_id LEFT JOIN store_places a ON a.id = t.from_place LEFT JOIN store_places z ON z.id = t.to_place`;

async function storeItem(env: Env, hallId: string, id: string) {
  const row = await env.DB.prepare('SELECT * FROM store_items WHERE id = ? AND hall_id = ?').bind(id, hallId).first<StoreItemRow>();
  return row ?? fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود في المخزن.');
}

const stockOf = async (env: Env, itemId: string) =>
  (await env.DB.prepare('SELECT item_id, place_id, qty FROM store_stock WHERE item_id = ?').bind(itemId).all<StockRow>()).results;

/** A supply as the API gives it: its total and what is in each place. */
async function storeItemFull(env: Env, hallId: string, id: string) {
  const item = await storeItem(env, hallId, id);
  return storeItemOut(item, await stockOf(env, id));
}

const qtyText = (n: number, unit: string) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')}${unit ? ` ${unit}` : ''}`;

/** The main place of a hall's store: there from the start, never retired. */
export const mainOf = (hallId: string) => `main-${hallId}`;
const MAIN_NAME = 'المخزن الرئيسي';

/** The hall's store places, the main one first; a hall made after the stores came gets its main one here. */
export async function placesOf(env: Env, hallId: string): Promise<PlaceRow[]> {
  const list = async () => (await env.DB.prepare('SELECT * FROM store_places WHERE hall_id = ? ORDER BY position, created_at').bind(hallId).all<PlaceRow>()).results;
  let rows = await list();
  if (!rows.some((p) => p.id === mainOf(hallId))) {
    await env.DB.prepare('INSERT OR IGNORE INTO store_places (id, hall_id, name, position, active, created_at) VALUES (?, ?, ?, 0, 1, ?)').bind(mainOf(hallId), hallId, MAIN_NAME, Date.now()).run();
    rows = await list();
  }
  return [...rows.filter((p) => p.id === mainOf(hallId)), ...rows.filter((p) => p.id !== mainOf(hallId))];
}

const placeOut = (p: PlaceRow, items = 0) => ({ id: p.id, name: p.name, main: p.id === mainOf(p.hall_id), active: !!p.active, position: p.position, items });

/** The places, with how many supplies each holds now. */
async function placesReply(env: Env, hallId: string) {
  const places = await placesOf(env, hallId);
  const held = await env.DB.prepare('SELECT place_id, COUNT(*) AS n FROM store_stock WHERE hall_id = ? AND qty > 0 GROUP BY place_id').bind(hallId).all<{ place_id: string; n: number }>();
  const n = new Map(held.results.map((r) => [r.place_id, r.n]));
  return places.map((p) => placeOut(p, n.get(p.id) ?? 0));
}

const placeIn = (places: PlaceRow[], id: string) => places.find((p) => p.id === id) ?? fail(404, 'NOT_FOUND', 'هذا المخزن غير موجود.');

/**
 * The place a movement is in: the one asked for (while the hall may have more
 * than one), or the main one. A retired place takes nothing.
 */
export function placeFor(hall: HallBundle, places: PlaceRow[], v: unknown): PlaceRow {
  const id = str(v, 80) || mainOf(hall.hall.id);
  const p = places.find((x) => x.id === id) ?? fail(400, 'BAD_INPUT', 'المخزن المختار غير موجود.');
  if (p.id !== mainOf(hall.hall.id)) multiStoreOn(hall);
  if (!p.active) fail(409, 'PLACE_OFF', `«${p.name}» موقوف. أعد تشغيله أو اختر مخزناً آخر.`);
  return p;
}

/** The item's total is always the sum of its places, so the two never drift apart. */
export const totalStatement = (db: D1Database, itemId: string) =>
  db.prepare('UPDATE store_items SET qty = (SELECT ROUND(COALESCE(SUM(qty), 0), 2) FROM store_stock WHERE item_id = ?) WHERE id = ?').bind(itemId, itemId);

/** Adds `delta` (taken away when negative) to what one place holds, only when `guard` (SQL) holds. */
export const stockStatement = (db: D1Database, s: { hallId: string; itemId: string; placeId: string; delta: number }, guard: string, guardBinds: unknown[] = []) =>
  db
    .prepare(
      `INSERT INTO store_stock (item_id, place_id, hall_id, qty) SELECT ?, ?, ?, MAX(0, ?) WHERE ${guard}
       ON CONFLICT (item_id, place_id) DO UPDATE SET qty = MAX(0, ROUND(qty + ?, 2))`,
    )
    .bind(s.itemId, s.placeId, s.hallId, s.delta, ...guardBinds, s.delta);

/** What one place holds must be at least `qty` (SQL, to go in a guard). */
const ENOUGH_IN_PLACE = 'EXISTS (SELECT 1 FROM store_stock WHERE item_id = ? AND place_id = ? AND qty >= ? - 0.001)';

/**
 * Something comes into a place of the store or goes out of it, in one
 * transaction with that place's count and the item's total. What goes out never
 * takes a place below zero, even when two phones record at the same moment.
 */
function moveStatements(
  env: Env,
  m: { id: string; hallId: string; itemId: string; placeId: string; kind: 'in' | 'out'; qty: number; cost: number | null; party: string; bookingId: string | null; date: ISO; note: string; by: string; now: number },
) {
  const db = env.DB;
  const enough = m.kind === 'out' ? `AND ${ENOUGH_IN_PLACE}` : '';
  const insert = db
    .prepare(
      `INSERT INTO store_moves (id, hall_id, item_id, place_id, kind, qty, cost, party, booking_id, date, note, by_name, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE 1 ${enough}`,
    )
    .bind(m.id, m.hallId, m.itemId, m.placeId, m.kind, m.qty, m.cost, m.party, m.bookingId, m.date, m.note, m.by, m.now, ...(m.kind === 'out' ? [m.itemId, m.placeId, m.qty] : []));
  const count = stockStatement(db, { hallId: m.hallId, itemId: m.itemId, placeId: m.placeId, delta: m.kind === 'in' ? m.qty : -m.qty }, 'EXISTS (SELECT 1 FROM store_moves WHERE id = ?)', [m.id]);
  return [insert, count, totalStatement(db, m.itemId)];
}

/** What any visitor may see of a hall's menu: the dishes it chose to show, with their prices. */
export async function publicMenu(env: Env, b: HallBundle) {
  if (!allowedFeatures(b.hall).erp) return [];
  const rows = await env.DB.prepare('SELECT * FROM menu_items WHERE hall_id = ? AND active = 1 AND public = 1 ORDER BY position, created_at LIMIT 100').bind(b.hall.id).all<ItemRow>();
  return rows.results
    .sort((x, y) => FOOD_CATEGORIES.indexOf(x.category as never) - FOOD_CATEGORIES.indexOf(y.category as never))
    .map((r) => ({ id: r.id, name: r.name, category: r.category, unit: r.unit, price: r.price }));
}

export function foodRoutes(app: App) {
  /* ───────────── the menu and the caterers ───────────── */

  app.get('/api/owner/halls/:id/food/menu', async (c) => {
    const { hall } = await foodHall(c);
    const [items, caterers] = await c.env.DB.batch([
      c.env.DB.prepare('SELECT * FROM menu_items WHERE hall_id = ? ORDER BY active DESC, position, created_at').bind(hall.hall.id),
      c.env.DB.prepare('SELECT * FROM hall_caterers WHERE hall_id = ? ORDER BY active DESC, created_at').bind(hall.hall.id),
    ]);
    const list = (items.results as ItemRow[]).sort((x, y) => y.active - x.active || FOOD_CATEGORIES.indexOf(x.category as never) - FOOD_CATEGORIES.indexOf(y.category as never));
    return c.json({ items: list.map(itemOut), caterers: (caterers.results as CatererRow[]).map(catererOut) });
  });

  app.post('/api/owner/halls/:id/food/menu', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const count = await db.prepare('SELECT COUNT(*) AS n FROM menu_items WHERE hall_id = ?').bind(hallId).first<{ n: number }>();
    if ((count?.n ?? 0) >= MAX_MENU) fail(409, 'TOO_MANY', `أقصى عدد للأصناف ${MAX_MENU}. احذف ما لم تعد تقدّمه أولاً.`);
    const name = nameOf(b.name, 'اسم الصنف');
    await nameFree(c.env, 'menu_items', hallId, name);
    const id = uid();
    await db.batch([
      db
        .prepare('INSERT INTO menu_items (id, hall_id, name, category, unit, price, cost, caterer_id, public, active, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(
          id,
          hallId,
          name,
          pick(FOOD_CATEGORIES, b.category, 'main'),
          pick(FOOD_UNITS, b.unit, 'person'),
          money(b.price, 'السعر للزبون'),
          money(b.cost, 'التكلفة على الصالة'),
          await catererOf(c.env, hallId, b.catererId),
          b.public ? 1 : 0,
          b.active === false ? 0 : 1,
          count?.n ?? 0,
          Date.now(),
        ),
      audit(c.env, user, 'food.menu.add', hallId, name),
    ]);
    const row = await db.prepare('SELECT * FROM menu_items WHERE id = ?').bind(id).first<ItemRow>();
    return c.json(itemOut(row!));
  });

  app.patch('/api/owner/halls/:id/food/menu/:item', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const item = await db.prepare('SELECT * FROM menu_items WHERE id = ? AND hall_id = ?').bind(c.req.param('item'), hallId).first<ItemRow>();
    if (!item) fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود.');
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (b.name !== undefined) {
      const name = nameOf(b.name, 'اسم الصنف');
      await nameFree(c.env, 'menu_items', hallId, name, item!.id);
      put('name', name);
    }
    if (b.category !== undefined) put('category', pick(FOOD_CATEGORIES, b.category, 'main'));
    if (b.unit !== undefined) put('unit', pick(FOOD_UNITS, b.unit, 'person'));
    if (b.price !== undefined) put('price', money(b.price, 'السعر للزبون'));
    if (b.cost !== undefined) put('cost', money(b.cost, 'التكلفة على الصالة'));
    if (b.catererId !== undefined) put('caterer_id', await catererOf(c.env, hallId, b.catererId));
    if (b.public !== undefined) put('public', b.public ? 1 : 0);
    if (b.active !== undefined) put('active', b.active ? 1 : 0);
    if (set.length) {
      await db.batch([
        db.prepare(`UPDATE menu_items SET ${set.join(', ')} WHERE id = ?`).bind(...binds, item!.id),
        audit(c.env, user, 'food.menu.update', hallId, `${item!.name}: ${Object.keys(b).join(',')}`),
      ]);
    }
    const row = await db.prepare('SELECT * FROM menu_items WHERE id = ?').bind(item!.id).first<ItemRow>();
    return c.json(itemOut(row!));
  });

  /** Events already set keep their copy of the dish; only the menu loses it. */
  app.delete('/api/owner/halls/:id/food/menu/:item', async (c) => {
    const { user, hall } = await foodHall(c);
    const item = await c.env.DB.prepare('SELECT id, name FROM menu_items WHERE id = ? AND hall_id = ?').bind(c.req.param('item'), hall.hall.id).first<{ id: string; name: string }>();
    if (!item) fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM menu_items WHERE id = ?').bind(item!.id), audit(c.env, user, 'food.menu.remove', hall.hall.id, item!.name)]);
    return c.json({ ok: true });
  });

  app.post('/api/owner/halls/:id/food/caterers', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const count = await db.prepare('SELECT COUNT(*) AS n FROM hall_caterers WHERE hall_id = ?').bind(hallId).first<{ n: number }>();
    if ((count?.n ?? 0) >= MAX_CATERERS) fail(409, 'TOO_MANY', `أقصى عدد للمتعهدين ${MAX_CATERERS}.`);
    const name = nameOf(b.name, 'اسم المتعهد');
    await nameFree(c.env, 'hall_caterers', hallId, name);
    const phone = b.phone ? phoneOf(b.phone) : null;
    if (b.phone && !phone) fail(400, 'BAD_PHONE', 'رقم هاتف المتعهد غير صحيح.');
    const id = uid();
    await db.batch([
      db.prepare('INSERT INTO hall_caterers (id, hall_id, name, phone, notes, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(id, hallId, name, phone, str(b.notes, 300), Date.now()),
      audit(c.env, user, 'food.caterer.add', hallId, name),
    ]);
    const row = await db.prepare('SELECT * FROM hall_caterers WHERE id = ?').bind(id).first<CatererRow>();
    return c.json(catererOut(row!));
  });

  app.patch('/api/owner/halls/:id/food/caterers/:caterer', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const k = await db.prepare('SELECT * FROM hall_caterers WHERE id = ? AND hall_id = ?').bind(c.req.param('caterer'), hall.hall.id).first<CatererRow>();
    if (!k) fail(404, 'NOT_FOUND', 'هذا المتعهد غير موجود.');
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (b.name !== undefined) {
      const name = nameOf(b.name, 'اسم المتعهد');
      await nameFree(c.env, 'hall_caterers', hall.hall.id, name, k!.id);
      put('name', name);
    }
    if (b.phone !== undefined) {
      const phone = b.phone ? phoneOf(b.phone) : null;
      if (b.phone && !phone) fail(400, 'BAD_PHONE', 'رقم هاتف المتعهد غير صحيح.');
      put('phone', phone);
    }
    if (b.notes !== undefined) put('notes', str(b.notes, 300));
    if (b.active !== undefined) put('active', b.active ? 1 : 0);
    if (set.length) {
      await db.batch([
        db.prepare(`UPDATE hall_caterers SET ${set.join(', ')} WHERE id = ?`).bind(...binds, k!.id),
        audit(c.env, user, 'food.caterer.update', hall.hall.id, `${k!.name}: ${Object.keys(b).join(',')}`),
      ]);
    }
    const row = await db.prepare('SELECT * FROM hall_caterers WHERE id = ?').bind(k!.id).first<CatererRow>();
    return c.json(catererOut(row!));
  });

  app.delete('/api/owner/halls/:id/food/caterers/:caterer', async (c) => {
    const { user, hall } = await foodHall(c);
    const db = c.env.DB;
    const k = await db.prepare('SELECT id, name FROM hall_caterers WHERE id = ? AND hall_id = ?').bind(c.req.param('caterer'), hall.hall.id).first<{ id: string; name: string }>();
    if (!k) fail(404, 'NOT_FOUND', 'هذا المتعهد غير موجود.');
    const used = await db
      .prepare('SELECT 1 AS x FROM menu_items WHERE caterer_id = ? UNION ALL SELECT 1 FROM booking_food WHERE caterer_id = ? LIMIT 1')
      .bind(k!.id, k!.id)
      .first();
    if (used) fail(409, 'IN_USE', 'هذا المتعهد مربوط بأصناف في القائمة أو بأكل مناسبات. أوقفه بدلاً من حذفه حتى يبقى السجل.');
    await db.batch([db.prepare('DELETE FROM hall_caterers WHERE id = ?').bind(k!.id), audit(c.env, user, 'food.caterer.remove', hall.hall.id, k!.name)]);
    return c.json({ ok: true });
  });

  /* ───────────── the food of each event ───────────── */

  /** ?from=&to= for a stretch of days, or ?bookingId= for one booking. */
  app.get('/api/owner/halls/:id/food', async (c) => {
    const { hall } = await foodHall(c);
    const bookingId = str(c.req.query('bookingId'), 60);
    if (bookingId) return c.json(await oneBookingFood(c.env, hall, bookingId));
    const from = c.req.query('from');
    const to = c.req.query('to') ?? from;
    if (!isISO(from) || !isISO(to) || to! < from!) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
    if (to! > addDays(from!, MAX_FOOD_DAYS)) fail(400, 'BAD_DATE', `أقصى مدة في القائمة الواحدة ${MAX_FOOD_DAYS} يوماً.`);
    return c.json(await foodOf(c.env, hall, { from: from!, to: to! }));
  });

  /**
   * How many guests really came, notes for the kitchen, and where the food
   * comes from (`foodSource`). An event's food goes to «من الزبون» only with
   * no dishes from the hall on its bill: `dropHallFood` removes them in the
   * same step, once the page has said which.
   */
  app.patch('/api/owner/halls/:id/food/bookings/:booking', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const booking = await bookingOf(c.env, hall.hall.id, c.req.param('booking'));
    const set: string[] = [];
    const binds: unknown[] = [];
    if (b.guestsActual !== undefined) {
      set.push('guests_actual = ?');
      binds.push(b.guestsActual === null || b.guestsActual === '' ? null : num(b.guestsActual, 0, MAX_QTY, 'عدد الحضور'));
    }
    if (b.foodNotes !== undefined) (set.push('food_notes = ?'), binds.push(str(b.foodNotes, 500)));
    const stmts: D1PreparedStatement[] = [];
    if (set.length) stmts.push(db.prepare(`UPDATE bookings SET ${set.join(', ')} WHERE id = ?`).bind(...binds, booking.id));
    let toCustomer = -1;
    if (b.foodSource !== undefined) {
      customerFoodOn(hall);
      if (!FOOD_SOURCES.includes(b.foodSource as never)) fail(400, 'BAD_INPUT', 'اختر: الأكل من الزبون أو من الصالة.');
      if (CLOSED.includes(booking.status)) fail(409, 'STATE', 'هذا الحجز مغلق، فلا يتغيّر أكله.');
      if (b.foodSource === 'hall') stmts.push(db.prepare("UPDATE bookings SET food_source = 'hall' WHERE id = ?").bind(booking.id));
      else {
        const lines = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(qty * price), 0) AS price FROM booking_food WHERE booking_id = ?').bind(booking.id).first<{ n: number; price: number }>();
        if (lines?.n && b.dropHallFood !== true) {
          fail(409, 'HAS_HALL_FOOD', `لهذه المناسبة أصناف من الصالة (${lines.n}) قيمتها ${lines.price} د.ل على الفاتورة. تُحذف عند تحويل الأكل إلى «من الزبون».`);
        }
        if (lines?.n) stmts.push(db.prepare('DELETE FROM booking_food WHERE booking_id = ?').bind(booking.id));
        // Never «من الزبون» with dishes from the hall still on the bill, whatever came in meanwhile.
        toCustomer = stmts.length;
        stmts.push(db.prepare("UPDATE bookings SET food_source = 'customer' WHERE id = ? AND NOT EXISTS (SELECT 1 FROM booking_food WHERE booking_id = ?)").bind(booking.id, booking.id));
      }
    }
    if (stmts.length) {
      stmts.push(audit(c.env, user, b.foodSource !== undefined ? 'food.source' : 'food.booking', hall.hall.id, `${booking.code}: ${b.foodSource ?? Object.keys(b).join(',')}`));
      const results = await db.batch(stmts);
      if (toCustomer >= 0 && !results[toCustomer].meta.changes) {
        fail(409, 'HAS_HALL_FOOD', 'أُضيفت للمناسبة أصناف من الصالة في هذه اللحظة. حدّث الصفحة وحاول مرة أخرى.');
      }
    }
    return c.json(await oneBookingFood(c.env, hall, booking.id));
  });

  /* ───────────── what the customer brings ───────────── */

  /**
   * Things the customer brings, written in ({name, qty, unit, note, arriveMin,
   * serveMin}); the times given once apply to every item without its own.
   */
  app.post('/api/owner/halls/:id/food/bookings/:booking/customer-food', async (c) => {
    const { user, hall } = await foodHall(c);
    customerFoodOn(hall);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const booking = await bookingOf(c.env, hallId, c.req.param('booking'));
    if (CLOSED.includes(booking.status)) fail(409, 'STATE', 'هذا الحجز مغلق، فلا يضاف له أكل.');
    if (booking.food_source !== 'customer') fail(409, 'FOOD_SOURCE', 'أكل هذه المناسبة من الصالة. اختر «من الزبون» أولاً.');
    const input = (Array.isArray(b.items) ? b.items : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
    if (input.length === 0) fail(400, 'BAD_INPUT', 'اكتب صنفاً واحداً على الأقل.');
    const have = await db.prepare('SELECT COUNT(*) AS n FROM customer_food WHERE booking_id = ?').bind(booking.id).first<{ n: number }>();
    if ((have?.n ?? 0) + input.length > MAX_BROUGHT) fail(409, 'TOO_MANY', `أقصى عدد للأصناف في المناسبة الواحدة ${MAX_BROUGHT}.`);
    const arrive = minuteOf(b.arriveMin, 'وقت الوصول');
    const serve = minuteOf(b.serveMin, 'وقت التقديم');
    const now = Date.now();
    const stmts: D1PreparedStatement[] = [];
    const names: string[] = [];
    for (const l of input) {
      const name = nameOf(l.name, 'اسم الصنف');
      stmts.push(
        db
          .prepare(
            `INSERT INTO customer_food (id, hall_id, booking_id, name, qty, unit, note, arrive_min, serve_min, by_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            uid(),
            hallId,
            booking.id,
            name,
            broughtQty(l.qty, name),
            str(l.unit, 20),
            str(l.note, 200),
            l.arriveMin !== undefined ? minuteOf(l.arriveMin, 'وقت الوصول') : arrive,
            l.serveMin !== undefined ? minuteOf(l.serveMin, 'وقت التقديم') : serve,
            user.name ?? '',
            now,
          ),
      );
      names.push(name);
    }
    stmts.push(audit(c.env, user, 'food.customer.add', hallId, `${booking.code}: ${names.join('، ')}`));
    await db.batch(stmts);
    return c.json(await oneBookingFood(c.env, hall, booking.id));
  });

  /** One thing the customer brings: its details, and whether it has come and gone out. */
  app.patch('/api/owner/halls/:id/food/customer-food/:item', async (c) => {
    const { user, hall } = await foodHall(c);
    customerFoodOn(hall);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const r = await db.prepare('SELECT * FROM customer_food WHERE id = ? AND hall_id = ?').bind(c.req.param('item'), hallId).first<BroughtRow>();
    if (!r) fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود في أكل المناسبة.');
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    const now = Date.now();
    const name = b.name !== undefined ? nameOf(b.name, 'اسم الصنف') : r!.name;
    if (b.name !== undefined) put('name', name);
    if (b.qty !== undefined) put('qty', broughtQty(b.qty, name));
    if (b.unit !== undefined) put('unit', str(b.unit, 20));
    if (b.note !== undefined) put('note', str(b.note, 200));
    if (b.arriveMin !== undefined) put('arrive_min', minuteOf(b.arriveMin, 'وقت الوصول'));
    if (b.serveMin !== undefined) put('serve_min', minuteOf(b.serveMin, 'وقت التقديم'));
    if (b.status !== undefined) {
      if (!LINE_STATUS.includes(b.status as never)) fail(400, 'BAD_INPUT', 'حالة غير معروفة.');
      put('status', b.status);
      put('by_name', user.name ?? '');
      if (b.status === 'planned') (put('arrived_at', null), put('served_at', null));
      if (b.status === 'arrived') (put('arrived_at', r!.arrived_at ?? now), put('served_at', null));
      if (b.status === 'served') (put('arrived_at', r!.arrived_at ?? now), put('served_at', r!.served_at ?? now));
    }
    if (set.length) {
      await db.batch([
        db.prepare(`UPDATE customer_food SET ${set.join(', ')} WHERE id = ?`).bind(...binds, r!.id),
        audit(c.env, user, 'food.customer.update', hallId, `${r!.name}: ${Object.keys(b).join(',')}`),
      ]);
    }
    const row = await db.prepare('SELECT * FROM customer_food WHERE id = ?').bind(r!.id).first<BroughtRow>();
    return c.json(broughtOut(row!));
  });

  app.delete('/api/owner/halls/:id/food/customer-food/:item', async (c) => {
    const { user, hall } = await foodHall(c);
    customerFoodOn(hall);
    const r = await c.env.DB.prepare('SELECT id, name FROM customer_food WHERE id = ? AND hall_id = ?').bind(c.req.param('item'), hall.hall.id).first<{ id: string; name: string }>();
    if (!r) fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود في أكل المناسبة.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM customer_food WHERE id = ?').bind(r!.id), audit(c.env, user, 'food.customer.remove', hall.hall.id, r!.name)]);
    return c.json({ ok: true });
  });

  /* ───────────── food from the hall ───────────── */

  /**
   * Adds dishes to a booking: from the menu ({itemId, qty}) or written in
   * ({name, category, unit, qty, price, cost}). A dish priced per guest takes
   * the booking's number of guests unless a quantity is given.
   */
  app.post('/api/owner/halls/:id/food/bookings/:booking/lines', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const booking = await bookingOf(c.env, hallId, c.req.param('booking'));
    if (CLOSED.includes(booking.status)) fail(409, 'STATE', 'هذا الحجز مغلق، فلا يضاف له أكل.');
    const input = (Array.isArray(b.lines) ? b.lines : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
    if (input.length === 0) fail(400, 'BAD_INPUT', 'اختر صنفاً واحداً على الأقل.');
    const have = await db.prepare('SELECT COUNT(*) AS n FROM booking_food WHERE booking_id = ?').bind(booking.id).first<{ n: number }>();
    if ((have?.n ?? 0) + input.length > MAX_LINES) fail(409, 'TOO_MANY', `أقصى عدد للأصناف في المناسبة الواحدة ${MAX_LINES}.`);

    const ids = [...new Set(input.map((l) => l.itemId).filter((x): x is string => typeof x === 'string' && !!x))];
    const menu = new Map<string, ItemRow>();
    if (ids.length) {
      const rows = await db
        .prepare(`SELECT * FROM menu_items WHERE hall_id = ? AND id IN (${ids.map(() => '?').join(', ')})`)
        .bind(hallId, ...ids)
        .all<ItemRow>();
      for (const r of rows.results) menu.set(r.id, r);
      if (menu.size !== ids.length) fail(400, 'BAD_INPUT', 'أحد الأصناف المختارة لم يعد في القائمة.');
    }
    const arrive = minuteOf(b.arriveMin, 'وقت الوصول');
    const serve = minuteOf(b.serveMin, 'وقت التقديم');
    const now = Date.now();
    const stmts: D1PreparedStatement[] = [];
    const names: string[] = [];
    for (const l of input) {
      const item = typeof l.itemId === 'string' && l.itemId ? menu.get(l.itemId)! : null;
      const unit = item ? item.unit : pick(FOOD_UNITS, l.unit, 'person');
      const name = item ? item.name : nameOf(l.name, 'اسم الصنف');
      const qty = l.qty === undefined || l.qty === '' ? (unit === 'person' && booking.guests > 0 ? booking.guests : 1) : num(l.qty, 1, MAX_QTY, `الكمية من ${name}`);
      const catererId = l.catererId !== undefined ? await catererOf(c.env, hallId, l.catererId) : (item?.caterer_id ?? null);
      stmts.push(
        db
          .prepare(
            `INSERT INTO booking_food (id, hall_id, booking_id, item_id, name, category, unit, qty, price, cost, caterer_id, arrive_min, serve_min, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            uid(),
            hallId,
            booking.id,
            item?.id ?? null,
            name,
            item ? item.category : pick(FOOD_CATEGORIES, l.category, 'main'),
            unit,
            qty,
            l.price !== undefined ? money(l.price, `سعر ${name}`) : (item?.price ?? 0),
            l.cost !== undefined ? money(l.cost, `تكلفة ${name}`) : (item?.cost ?? 0),
            catererId,
            l.arriveMin !== undefined ? minuteOf(l.arriveMin, 'وقت الوصول') : arrive,
            l.serveMin !== undefined ? minuteOf(l.serveMin, 'وقت التقديم') : serve,
            str(l.note, 200),
            now,
          ),
      );
      names.push(name);
    }
    // Dishes from the hall make the event's food the hall's (an app that knows only these adds them so).
    if (booking.food_source !== 'hall') stmts.push(db.prepare("UPDATE bookings SET food_source = 'hall' WHERE id = ?").bind(booking.id));
    stmts.push(audit(c.env, user, 'food.add', hallId, `${booking.code}: ${names.join('، ')}`));
    await db.batch(stmts);
    return c.json(await oneBookingFood(c.env, hall, booking.id));
  });

  /** One dish of an event: its details, and whether it has come and gone out. */
  app.patch('/api/owner/halls/:id/food/lines/:line', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const l = await db.prepare('SELECT * FROM booking_food WHERE id = ? AND hall_id = ?').bind(c.req.param('line'), hallId).first<LineRow>();
    if (!l) fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود في أكل المناسبة.');
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    const now = Date.now();
    if (b.name !== undefined) put('name', nameOf(b.name, 'اسم الصنف'));
    if (b.qty !== undefined) put('qty', num(b.qty, 1, MAX_QTY, 'الكمية'));
    if (b.price !== undefined) put('price', money(b.price, 'السعر للزبون'));
    if (b.cost !== undefined) put('cost', money(b.cost, 'التكلفة على الصالة'));
    if (b.catererId !== undefined) put('caterer_id', await catererOf(c.env, hallId, b.catererId));
    if (b.arriveMin !== undefined) put('arrive_min', minuteOf(b.arriveMin, 'وقت الوصول'));
    if (b.serveMin !== undefined) put('serve_min', minuteOf(b.serveMin, 'وقت التقديم'));
    if (b.note !== undefined) put('note', str(b.note, 200));
    if (b.status !== undefined) {
      if (!LINE_STATUS.includes(b.status as never)) fail(400, 'BAD_INPUT', 'حالة غير معروفة.');
      put('status', b.status);
      if (b.status === 'planned') (put('arrived_at', null), put('served_at', null));
      if (b.status === 'arrived') (put('arrived_at', l!.arrived_at ?? now), put('served_at', null));
      if (b.status === 'served') (put('arrived_at', l!.arrived_at ?? now), put('served_at', l!.served_at ?? now));
    }
    if (set.length) {
      await db.batch([
        db.prepare(`UPDATE booking_food SET ${set.join(', ')} WHERE id = ?`).bind(...binds, l!.id),
        audit(c.env, user, 'food.update', hallId, `${l!.name}: ${Object.keys(b).join(',')}`),
      ]);
    }
    const row = await db.prepare('SELECT f.*, k.name AS caterer_name FROM booking_food f LEFT JOIN hall_caterers k ON k.id = f.caterer_id WHERE f.id = ?').bind(l!.id).first<LineRow>();
    return c.json(lineOut(row!));
  });

  app.delete('/api/owner/halls/:id/food/lines/:line', async (c) => {
    const { user, hall } = await foodHall(c);
    const l = await c.env.DB.prepare('SELECT id, name FROM booking_food WHERE id = ? AND hall_id = ?').bind(c.req.param('line'), hall.hall.id).first<{ id: string; name: string }>();
    if (!l) fail(404, 'NOT_FOUND', 'هذا الصنف غير موجود في أكل المناسبة.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM booking_food WHERE id = ?').bind(l!.id), audit(c.env, user, 'food.remove', hall.hall.id, l!.name)]);
    return c.json({ ok: true });
  });

  /* ───────────── the store ───────────── */

  /**
   * Every supply with what is left (all places together, and in each), the
   * places, and the latest that came in, went out and moved between places.
   * ?placeId= keeps the movements to that place.
   */
  app.get('/api/owner/halls/:id/store', async (c) => {
    const { hall } = await foodHall(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const places = await placesOf(c.env, hallId);
    const placeId = str(c.req.query('placeId'), 80);
    if (placeId && !places.some((p) => p.id === placeId)) fail(400, 'BAD_INPUT', 'المخزن المختار غير موجود.');
    const [items, stock, moves, transfers] = await db.batch([
      db.prepare('SELECT * FROM store_items WHERE hall_id = ? ORDER BY active DESC, name').bind(hallId),
      db.prepare('SELECT item_id, place_id, qty FROM store_stock WHERE hall_id = ?').bind(hallId),
      db.prepare(`${MOVE_SELECT} WHERE m.hall_id = ? ${placeId ? 'AND m.place_id = ?' : ''} ORDER BY m.date DESC, m.created_at DESC LIMIT 30`).bind(hallId, ...(placeId ? [placeId] : [])),
      db
        .prepare(`${TRANSFER_SELECT} WHERE t.hall_id = ? ${placeId ? 'AND (t.from_place = ? OR t.to_place = ?)' : ''} ORDER BY t.date DESC, t.created_at DESC LIMIT 30`)
        .bind(hallId, ...(placeId ? [placeId, placeId] : [])),
    ]);
    const rows = stock.results as StockRow[];
    const byItem = new Map<string, StockRow[]>();
    for (const s of rows) byItem.set(s.item_id, [...(byItem.get(s.item_id) ?? []), s]);
    return c.json({
      items: (items.results as StoreItemRow[]).map((i) => storeItemOut(i, byItem.get(i.id))),
      moves: (moves.results as MoveRow[]).map(moveOut),
      places: places.map((p) => placeOut(p, rows.filter((s) => s.place_id === p.id && s.qty > 0).length)),
      transfers: (transfers.results as TransferRow[]).map(transferOut),
    });
  });

  /** ?itemId= for one supply, ?placeId= for one place, ?from=&to= for a stretch of days (the last month by default). */
  app.get('/api/owner/halls/:id/store/moves', async (c) => {
    const { hall } = await foodHall(c);
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const from = c.req.query('from') ?? addDays(today, -30);
    const to = c.req.query('to') ?? today;
    if (!isISO(from) || !isISO(to) || to < from) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
    if (to > addDays(from, 370)) fail(400, 'BAD_DATE', 'أقصى مدة سنة.');
    const itemId = str(c.req.query('itemId'), 60);
    const placeId = str(c.req.query('placeId'), 80);
    const rows = await c.env.DB
      .prepare(
        `${MOVE_SELECT} WHERE m.hall_id = ? AND m.date >= ? AND m.date <= ? ${itemId ? 'AND m.item_id = ?' : ''} ${placeId ? 'AND m.place_id = ?' : ''}
         ORDER BY m.date DESC, m.created_at DESC LIMIT 500`,
      )
      .bind(hall.hall.id, from, to, ...(itemId ? [itemId] : []), ...(placeId ? [placeId] : []))
      .all<MoveRow>();
    return c.json(rows.results.map(moveOut));
  });

  app.post('/api/owner/halls/:id/store', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const count = await db.prepare('SELECT COUNT(*) AS n FROM store_items WHERE hall_id = ?').bind(hallId).first<{ n: number }>();
    if ((count?.n ?? 0) >= MAX_STORE) fail(409, 'TOO_MANY', `أقصى عدد لأصناف المخزن ${MAX_STORE}.`);
    const name = nameOf(b.name, 'اسم الصنف');
    await nameFree(c.env, 'store_items', hallId, name);
    const unit = str(b.unit, 20);
    const qty = b.qty === undefined || b.qty === '' ? 0 : amount(b.qty, 'الكمية الموجودة الآن', false);
    // What is there already is in one place: the one chosen, or the main one.
    const place = qty > 0 ? placeFor(hall, await placesOf(c.env, hallId), b.placeId) : null;
    const now = Date.now();
    const id = uid();
    const stmts = [
      db
        .prepare('INSERT INTO store_items (id, hall_id, name, unit, qty, min_qty, notes, active, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)')
        .bind(id, hallId, name, unit, b.minQty === undefined || b.minQty === '' ? 0 : amount(b.minQty, 'أقل كمية', false), str(b.notes, 300), now),
      audit(c.env, user, 'store.add', hallId, `${name}: ${qtyText(qty, unit)}`),
    ];
    // What is there already is the first thing that came in, so the history adds up to the count.
    if (place) {
      stmts.push(
        ...moveStatements(c.env, { id: uid(), hallId, itemId: id, placeId: place.id, kind: 'in', qty, cost: null, party: '', bookingId: null, date: localClock(now, c.env.TIMEZONE).date, note: 'الموجود عند إضافة الصنف', by: user.name ?? '', now }),
      );
    }
    await db.batch(stmts);
    return c.json(await storeItemFull(c.env, hallId, id));
  });

  /**
   * The details of a supply. `count` is what a stock-take found, recorded as the
   * difference: in `placeId`, or, without one (an app that knows one store), in
   * all places together, the difference going to the main place.
   */
  app.patch('/api/owner/halls/:id/store/:item', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const item = await storeItem(c.env, hallId, c.req.param('item'));
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (b.name !== undefined) {
      const name = nameOf(b.name, 'اسم الصنف');
      await nameFree(c.env, 'store_items', hallId, name, item.id);
      put('name', name);
    }
    if (b.unit !== undefined) put('unit', str(b.unit, 20));
    if (b.minQty !== undefined) put('min_qty', b.minQty === '' ? 0 : amount(b.minQty, 'أقل كمية', false));
    if (b.notes !== undefined) put('notes', str(b.notes, 300));
    if (b.active !== undefined) put('active', b.active ? 1 : 0);
    const stmts: D1PreparedStatement[] = [];
    if (set.length) stmts.push(db.prepare(`UPDATE store_items SET ${set.join(', ')} WHERE id = ?`).bind(...binds, item.id));
    let countAt = -1;
    if (b.count !== undefined) {
      const found = amount(b.count, 'الكمية الموجودة فعلاً', false);
      const places = await placesOf(c.env, hallId);
      const byPlace = !!str(b.placeId, 80);
      const place = placeFor(hall, places, b.placeId);
      const stock = await stockOf(c.env, item.id);
      const here = stock.find((s) => s.place_id === place.id)?.qty ?? 0;
      const diff = Math.round((found - (byPlace ? here : item.qty)) * 100) / 100;
      const spread = `«${item.name}» موزّع على أكثر من مخزن: اعمل الجرد لكل مخزن على حدة.`;
      if (diff < 0 && here < -diff - 0.001) fail(409, 'COUNT_BY_PLACE', spread);
      if (diff !== 0) {
        const now = Date.now();
        countAt = stmts.length;
        stmts.push(
          ...moveStatements(c.env, {
            id: uid(),
            hallId,
            itemId: item.id,
            placeId: place.id,
            kind: diff > 0 ? 'in' : 'out',
            qty: Math.abs(diff),
            cost: null,
            party: '',
            bookingId: null,
            date: localClock(now, c.env.TIMEZONE).date,
            note: `جرد: الموجود فعلاً ${qtyText(found, item.unit)}${byPlace && places.length > 1 ? ` في ${place.name}` : ''}`,
            by: user.name ?? '',
            now,
          }),
        );
      }
    }
    if (stmts.length) {
      stmts.push(audit(c.env, user, 'store.update', hallId, `${item.name}: ${Object.keys(b).join(',')}`));
      const results = await db.batch(stmts);
      if (countAt >= 0 && !results[countAt].meta.changes) fail(409, 'COUNT_BY_PLACE', 'تغيّر الموجود في هذه اللحظة. حدّث الصفحة واعمل الجرد مرة أخرى.');
    }
    return c.json(await storeItemFull(c.env, hallId, item.id));
  });

  app.delete('/api/owner/halls/:id/store/:item', async (c) => {
    const { user, hall } = await foodHall(c);
    const db = c.env.DB;
    const item = await storeItem(c.env, hall.hall.id, c.req.param('item'));
    // The amount it was added with is not a movement of its own; anything after it is.
    const moved = await db
      .prepare('SELECT 1 AS x FROM store_moves WHERE item_id = ? AND created_at != ? UNION ALL SELECT 1 FROM store_transfers WHERE item_id = ? LIMIT 1')
      .bind(item.id, item.created_at, item.id)
      .first();
    if (moved) fail(409, 'HAS_MOVES', 'لهذا الصنف حركات دخول وخروج مسجّلة. أوقفه بدلاً من حذفه حتى يبقى السجل.');
    await db.batch([db.prepare('DELETE FROM store_items WHERE id = ?').bind(item.id), audit(c.env, user, 'store.remove', hall.hall.id, item.name)]);
    return c.json({ ok: true });
  });

  /**
   * Something came into a place of the store (bought, delivered) or went out of
   * it (to the kitchen, an event…). Without `placeId` (an app that knows one
   * store): in goes to the main place, out comes from the main place when it
   * holds enough, or else from the first place that does.
   */
  app.post('/api/owner/halls/:id/store/moves', async (c) => {
    const { user, hall } = await foodHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const item = await storeItem(c.env, hallId, str(b.itemId, 60));
    if (b.kind !== 'in' && b.kind !== 'out') fail(400, 'BAD_INPUT', 'اختر: دخول أو خروج.');
    const kind = b.kind as 'in' | 'out';
    const qty = amount(b.qty, 'الكمية', true);
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const date = b.date === undefined || b.date === '' ? today : isISO(b.date) ? (b.date as ISO) : fail(400, 'BAD_DATE', 'تاريخ غير صحيح.');
    if (date > addDays(today, 1)) fail(400, 'BAD_DATE', 'لا تُسجَّل حركة بتاريخ قادم.');
    const bookingId = b.bookingId ? (await bookingOf(c.env, hallId, str(b.bookingId, 60))).id : null;
    const cost = kind === 'in' && b.cost !== undefined && b.cost !== '' && b.cost !== null ? num(b.cost, 0, MAX_PRICE * 10, 'المبلغ المدفوع') : null;
    const places = await placesOf(c.env, hallId);
    const chosen = !!str(b.placeId, 80);
    let place = placeFor(hall, places, b.placeId);
    if (!chosen && kind === 'out') {
      const stock = await stockOf(c.env, item.id);
      const holds = (p: PlaceRow) => (stock.find((s) => s.place_id === p.id)?.qty ?? 0) >= qty - 0.001;
      place = places.filter((p) => p.active).find(holds) ?? place;
    }
    const id = uid();
    const results = await db.batch([
      ...moveStatements(c.env, { id, hallId, itemId: item.id, placeId: place.id, kind, qty, cost, party: str(b.party, 60), bookingId, date, note: str(b.note, 200), by: user.name ?? '', now }),
      audit(c.env, user, kind === 'in' ? 'store.in' : 'store.out', hallId, `${item.name}: ${qtyText(qty, item.unit)}${places.length > 1 ? ` (${place.name})` : ''}`),
    ]);
    if (!results[0].meta.changes) {
      const left = await storeItem(c.env, hallId, item.id);
      const here = (await stockOf(c.env, item.id)).find((s) => s.place_id === place.id)?.qty ?? 0;
      if (chosen) fail(409, 'NOT_ENOUGH', `الموجود في «${place.name}» من «${item.name}» ${qtyText(here, item.unit)} فقط.`);
      if (left.qty >= qty - 0.001) fail(409, 'NOT_ENOUGH', `«${item.name}» موزّع على أكثر من مخزن، ولا يكفي أيٌّ منها وحده. سجّل الخروج من كل مخزن على حدة.`);
      fail(409, 'NOT_ENOUGH', `الموجود في المخزن من «${item.name}» ${qtyText(left.qty, item.unit)} فقط.`);
    }
    const move = await db.prepare(`${MOVE_SELECT} WHERE m.id = ?`).bind(id).first<MoveRow>();
    return c.json({ item: await storeItemFull(c.env, hallId, item.id), move: moveOut(move!) });
  });

  /** A movement recorded by mistake: the place's count goes back as it was. */
  app.delete('/api/owner/halls/:id/store/moves/:move', async (c) => {
    const { user, hall } = await foodHall(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const m = await db.prepare(`${MOVE_SELECT} WHERE m.id = ? AND m.hall_id = ?`).bind(c.req.param('move'), hallId).first<MoveRow>();
    if (!m) fail(404, 'NOT_FOUND', 'هذه الحركة غير موجودة.');
    if ((m as MoveRow & { invoice_id?: string | null }).invoice_id) fail(409, 'FROM_INVOICE', 'دخلت هذه الحركة مع فاتورة مورد. عدّل الفاتورة أو احذفها من «الحسابات» ← «الموردون والمشتريات».');
    const placeId = m!.place_id ?? mainOf(hallId);
    const where = placeId === mainOf(hallId) ? 'المخزن' : `«${m!.place_name ?? ''}»`;
    // What went out goes back into its place: not into one retired since.
    if (m!.kind === 'out') {
      const place = await db.prepare('SELECT active, name FROM store_places WHERE id = ?').bind(placeId).first<{ active: number; name: string }>();
      if (place && !place.active) fail(409, 'PLACE_OFF', `«${place.name}» موقوف. أعد تشغيله أولاً ثم ألغِ الحركة.`);
    }
    // Taking back what came in must not leave less than nothing in its place.
    const results = await db.batch([
      ...(m!.kind === 'in'
        ? [
            db
              .prepare('UPDATE store_stock SET qty = MAX(0, ROUND(qty - ?, 2)) WHERE item_id = ? AND place_id = ? AND qty >= ? - 0.001 AND EXISTS (SELECT 1 FROM store_moves WHERE id = ?)')
              .bind(m!.qty, m!.item_id, placeId, m!.qty, m!.id),
            db.prepare('DELETE FROM store_moves WHERE id = ? AND changes() > 0').bind(m!.id),
          ]
        : [db.prepare('DELETE FROM store_moves WHERE id = ?').bind(m!.id), stockStatement(db, { hallId, itemId: m!.item_id, placeId, delta: m!.qty }, 'changes() > 0')]),
      totalStatement(db, m!.item_id),
    ]);
    if (!results[0].meta.changes) {
      if (m!.kind === 'out') fail(404, 'NOT_FOUND', 'هذه الحركة أُلغيت من قبل.');
      fail(409, 'NOT_ENOUGH', `خرج من «${m!.item_name}» بعد هذه الحركة ما يجعل إلغاءها يُنقص ${where} عن الصفر. ألغِ حركات الخروج أولاً.`);
    }
    await db.batch([audit(c.env, user, 'store.undo', hallId, `${m!.item_name}: ${m!.kind === 'in' ? 'دخول' : 'خروج'} ${qtyText(m!.qty, m!.unit ?? '')}`)]);
    return c.json({ item: await storeItemFull(c.env, hallId, m!.item_id) });
  });

  /* ───────────── the store's places ───────────── */

  app.get('/api/owner/halls/:id/store/places', async (c) => {
    const { hall } = await foodHall(c);
    return c.json(await placesReply(c.env, hall.hall.id));
  });

  app.post('/api/owner/halls/:id/store/places', async (c) => {
    const { user, hall } = await foodHall(c);
    multiStoreOn(hall);
    const b = await body(c);
    const hallId = hall.hall.id;
    const places = await placesOf(c.env, hallId);
    if (places.length >= MAX_PLACES) fail(409, 'TOO_MANY', `أقصى عدد للمخازن ${MAX_PLACES}.`);
    const name = nameOf(b.name, 'اسم المخزن');
    await nameFree(c.env, 'store_places', hallId, name);
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO store_places (id, hall_id, name, position, active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .bind(uid(), hallId, name, Math.max(0, ...places.map((p) => p.position)) + 1, Date.now()),
      audit(c.env, user, 'store.place.add', hallId, name),
    ]);
    return c.json(await placesReply(c.env, hallId));
  });

  /** A new name, or retired (only once empty) and back. The main place is never retired. */
  app.patch('/api/owner/halls/:id/store/places/:place', async (c) => {
    const { user, hall } = await foodHall(c);
    multiStoreOn(hall);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const place = placeIn(await placesOf(c.env, hallId), c.req.param('place'));
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (b.name !== undefined) {
      const name = nameOf(b.name, 'اسم المخزن');
      await nameFree(c.env, 'store_places', hallId, name, place.id);
      put('name', name);
    }
    let empty = '';
    if (b.active !== undefined) {
      if (!b.active) {
        if (place.id === mainOf(hallId)) fail(409, 'MAIN_PLACE', 'المخزن الرئيسي لا يُوقف. تستطيع تغيير اسمه.');
        const held = await db
          .prepare('SELECT i.name FROM store_stock s JOIN store_items i ON i.id = s.item_id WHERE s.place_id = ? AND s.qty > 0 ORDER BY i.name LIMIT 4')
          .bind(place.id)
          .all<{ name: string }>();
        if (held.results.length) fail(409, 'NOT_EMPTY', `في «${place.name}» الآن: ${held.results.map((r) => r.name).join('، ')}. حوّل ما فيه إلى مخزن آخر أولاً.`);
        // Empty still when it is retired, whatever came in meanwhile.
        empty = ' AND NOT EXISTS (SELECT 1 FROM store_stock WHERE place_id = ? AND qty > 0)';
      }
      put('active', b.active ? 1 : 0);
    }
    if (set.length) {
      const results = await db.batch([
        db.prepare(`UPDATE store_places SET ${set.join(', ')} WHERE id = ?${empty}`).bind(...binds, place.id, ...(empty ? [place.id] : [])),
        audit(c.env, user, 'store.place.update', hallId, `${place.name}: ${Object.keys(b).join(',')}`),
      ]);
      if (!results[0].meta.changes) fail(409, 'NOT_EMPTY', `دخل «${place.name}» شيء في هذه اللحظة. حدّث الصفحة وحاول مرة أخرى.`);
    }
    return c.json(await placesReply(c.env, hallId));
  });

  /** A place added by mistake goes; one with any movement is retired instead, so the history keeps its name. */
  app.delete('/api/owner/halls/:id/store/places/:place', async (c) => {
    const { user, hall } = await foodHall(c);
    multiStoreOn(hall);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const place = placeIn(await placesOf(c.env, hallId), c.req.param('place'));
    if (place.id === mainOf(hallId)) fail(409, 'MAIN_PLACE', 'المخزن الرئيسي لا يُحذف.');
    const used = await db
      .prepare(
        `SELECT 1 AS x FROM store_moves WHERE place_id = ?1 UNION ALL SELECT 1 FROM store_transfers WHERE from_place = ?1 OR to_place = ?1
         UNION ALL SELECT 1 FROM store_stock WHERE place_id = ?1 AND qty > 0 LIMIT 1`,
      )
      .bind(place.id)
      .first();
    if (used) fail(409, 'IN_USE', 'لهذا المخزن حركات مسجّلة. أوقفه بدلاً من حذفه حتى يبقى السجل.');
    await db.batch([db.prepare('DELETE FROM store_places WHERE id = ?').bind(place.id), audit(c.env, user, 'store.place.remove', hallId, place.name)]);
    return c.json(await placesReply(c.env, hallId));
  });

  /* ───────────── carrying supplies between places ───────────── */

  /**
   * Carries an amount of a supply from one place to another, never more than
   * the first holds: one transaction, so the total never changes.
   */
  app.post('/api/owner/halls/:id/store/transfers', async (c) => {
    const { user, hall } = await foodHall(c);
    multiStoreOn(hall);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const item = await storeItem(c.env, hallId, str(b.itemId, 60));
    if (!str(b.from, 80) || !str(b.to, 80)) fail(400, 'BAD_INPUT', 'اختر المخزن الذي يُنقل منه والمخزن الذي يُنقل إليه.');
    const places = await placesOf(c.env, hallId);
    const from = placeFor(hall, places, b.from);
    const to = placeFor(hall, places, b.to);
    if (from.id === to.id) fail(400, 'SAME_PLACE', 'اختر مخزنين مختلفين.');
    const qty = amount(b.qty, 'الكمية', true);
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const date = b.date === undefined || b.date === '' ? today : isISO(b.date) ? (b.date as ISO) : fail(400, 'BAD_DATE', 'تاريخ غير صحيح.');
    if (date > addDays(today, 1)) fail(400, 'BAD_DATE', 'لا يُسجَّل تحويل بتاريخ قادم.');
    const id = uid();
    const done = 'EXISTS (SELECT 1 FROM store_transfers WHERE id = ?)';
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO store_transfers (id, hall_id, item_id, from_place, to_place, qty, date, note, by_name, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${ENOUGH_IN_PLACE}`,
        )
        .bind(id, hallId, item.id, from.id, to.id, qty, date, str(b.note, 200), user.name ?? '', now, item.id, from.id, qty),
      db.prepare(`UPDATE store_stock SET qty = MAX(0, ROUND(qty - ?, 2)) WHERE item_id = ? AND place_id = ? AND ${done}`).bind(qty, item.id, from.id, id),
      stockStatement(db, { hallId, itemId: item.id, placeId: to.id, delta: qty }, done, [id]),
      totalStatement(db, item.id),
      audit(c.env, user, 'store.transfer', hallId, `${item.name}: ${qtyText(qty, item.unit)} من ${from.name} إلى ${to.name}`),
    ]);
    if (!results[0].meta.changes) {
      const here = (await stockOf(c.env, item.id)).find((s) => s.place_id === from.id)?.qty ?? 0;
      fail(409, 'NOT_ENOUGH', `الموجود في «${from.name}» من «${item.name}» ${qtyText(here, item.unit)} فقط.`);
    }
    const t = await db.prepare(`${TRANSFER_SELECT} WHERE t.id = ?`).bind(id).first<TransferRow>();
    return c.json({ item: await storeItemFull(c.env, hallId, item.id), transfer: transferOut(t!) });
  });

  /** ?itemId= for one supply, ?placeId= for one place (from it or to it), ?from=&to= for a stretch of days (the last month by default). */
  app.get('/api/owner/halls/:id/store/transfers', async (c) => {
    const { hall } = await foodHall(c);
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const from = c.req.query('from') ?? addDays(today, -30);
    const to = c.req.query('to') ?? today;
    if (!isISO(from) || !isISO(to) || to < from) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
    if (to > addDays(from, 370)) fail(400, 'BAD_DATE', 'أقصى مدة سنة.');
    const itemId = str(c.req.query('itemId'), 60);
    const placeId = str(c.req.query('placeId'), 80);
    const rows = await c.env.DB
      .prepare(
        `${TRANSFER_SELECT} WHERE t.hall_id = ? AND t.date >= ? AND t.date <= ? ${itemId ? 'AND t.item_id = ?' : ''} ${placeId ? 'AND (t.from_place = ? OR t.to_place = ?)' : ''}
         ORDER BY t.date DESC, t.created_at DESC LIMIT 500`,
      )
      .bind(hall.hall.id, from, to, ...(itemId ? [itemId] : []), ...(placeId ? [placeId, placeId] : []))
      .all<TransferRow>();
    return c.json(rows.results.map(transferOut));
  });

  /** A transfer recorded by mistake goes back, unless what came has since gone out of the place it went to. */
  app.delete('/api/owner/halls/:id/store/transfers/:transfer', async (c) => {
    const { user, hall } = await foodHall(c);
    multiStoreOn(hall);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const t = await db.prepare(`${TRANSFER_SELECT} WHERE t.id = ? AND t.hall_id = ?`).bind(c.req.param('transfer'), hallId).first<TransferRow>();
    if (!t) fail(404, 'NOT_FOUND', 'هذا التحويل غير موجود.');
    const back = await db.prepare('SELECT active FROM store_places WHERE id = ?').bind(t!.from_place).first<{ active: number }>();
    if (back && !back.active) fail(409, 'PLACE_OFF', `«${t!.from_name}» موقوف. أعد تشغيله أولاً ثم ألغِ التحويل.`);
    const results = await db.batch([
      db
        .prepare('UPDATE store_stock SET qty = MAX(0, ROUND(qty - ?, 2)) WHERE item_id = ? AND place_id = ? AND qty >= ? - 0.001 AND EXISTS (SELECT 1 FROM store_transfers WHERE id = ?)')
        .bind(t!.qty, t!.item_id, t!.to_place, t!.qty, t!.id),
      db.prepare('DELETE FROM store_transfers WHERE id = ? AND changes() > 0').bind(t!.id),
      stockStatement(db, { hallId, itemId: t!.item_id, placeId: t!.from_place, delta: t!.qty }, 'changes() > 0'),
      totalStatement(db, t!.item_id),
    ]);
    if (!results[0].meta.changes) fail(409, 'NOT_ENOUGH', `خرج من «${t!.item_name}» في «${t!.to_name}» بعد هذا التحويل ما يجعل إلغاءه يُنقصه عن الصفر.`);
    await db.batch([audit(c.env, user, 'store.transfer.undo', hallId, `${t!.item_name}: ${qtyText(t!.qty, t!.unit)} من ${t!.from_name} إلى ${t!.to_name}`)]);
    return c.json({ item: await storeItemFull(c.env, hallId, t!.item_id) });
  });
}
