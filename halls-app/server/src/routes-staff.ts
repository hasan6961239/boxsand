import { body, member, type App, type Ctx } from './app';
import {
  allows,
  attemptsLeft,
  checkPassword,
  clearAttempts,
  countAttempt,
  hashPassword,
  meOut,
  openSession,
  permsOf,
  staffLinkOf,
  validPassword,
  type HallAccess,
  type User,
} from './auth';
import { audit } from './bookings';
import { allowedFeatures, type HallBundle } from './halls';
import { hallOf } from './routes-owner';
import { addDays, fail, isISO, localClock, num, phoneOf, str, uid, type Env, type ISO } from './util';

/** What an employee does at the hall. The app suggests permissions for each; the owner decides. */
export const JOBS = ['manager', 'reception', 'accountant', 'waiter', 'kitchen', 'cleaning', 'security', 'other'] as const;
const MAX_STAFF = 200;
/** Employees put on one booking or one day in one go. */
const MAX_SHIFTS_AT_ONCE = 60;
/** The longest stretch of days one list of shifts covers. */
const MAX_SHIFT_DAYS = 62;
const MAX_WAGE = 100_000;
/** Latin letters, digits, dot, dash and underscore: easy to type on any phone, the same in any keyboard. */
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const MAX_FAILED_PER_NAME = 5;
const MAX_FAILED_PER_ADDRESS = 20;
const SHIFT_STATUS = ['planned', 'present', 'late', 'absent'] as const;

type StaffRow = {
  id: string;
  hall_id: string;
  name: string;
  phone: string | null;
  job: string;
  user_id: string | null;
  perms: string;
  wage: number;
  active: number;
  notes: string;
  created_at: number;
};

type ShiftRow = {
  id: string;
  hall_id: string;
  staff_id: string;
  booking_id: string | null;
  date: ISO;
  task: string;
  status: (typeof SHIFT_STATUS)[number];
  check_in: number | null;
  check_out: number | null;
  wage: number;
  paid: number;
  note: string;
  created_at: number;
};

const staffOut = (r: StaffRow & { username: string | null; last_seen_at: number | null; shifts: number; due: number }) => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  job: r.job,
  perms: permsOf(r.perms),
  wage: r.wage,
  active: !!r.active,
  notes: r.notes,
  /** Null: a record only, with no way into the app. */
  username: r.username,
  lastSeenAt: r.last_seen_at,
  /** Days worked (present or late), and the wages for those not marked paid yet. */
  shifts: r.shifts,
  due: r.due,
});

const STAFF_SELECT = `SELECT s.*, u.provider_sub AS username, u.last_seen_at,
    (SELECT COUNT(*) FROM staff_shifts t WHERE t.staff_id = s.id AND t.status IN ('present', 'late')) AS shifts,
    (SELECT COALESCE(SUM(t.wage), 0) FROM staff_shifts t WHERE t.staff_id = s.id AND t.status IN ('present', 'late') AND t.paid = 0) AS due
  FROM hall_staff s LEFT JOIN users u ON u.id = s.user_id`;

async function oneStaff(env: Env, hallId: string, id: string) {
  const row = await env.DB.prepare(`${STAFF_SELECT} WHERE s.hall_id = ? AND s.id = ?`).bind(hallId, id).first<Parameters<typeof staffOut>[0]>();
  return row ?? fail(404, 'NOT_FOUND', 'هذا الموظف غير موجود.');
}

type ShiftJoined = ShiftRow & {
  staff_name: string;
  job: string;
  code: string | null;
  customer_name: string | null;
  event_type: string | null;
  slot_label: string | null;
  start_min: number | null;
  end_min: number | null;
  booking_status: string | null;
  guests: number | null;
};

const SHIFT_SELECT = `SELECT t.*, s.name AS staff_name, s.job, b.code, b.customer_name, b.event_type, b.slot_label, b.start_min, b.end_min,
    b.status AS booking_status, b.guests
  FROM staff_shifts t JOIN hall_staff s ON s.id = t.staff_id LEFT JOIN bookings b ON b.id = t.booking_id`;

const shiftOut = (r: ShiftJoined) => ({
  id: r.id,
  staffId: r.staff_id,
  staffName: r.staff_name,
  job: r.job,
  date: r.date,
  task: r.task,
  status: r.status,
  checkIn: r.check_in,
  checkOut: r.check_out,
  wage: r.wage,
  paid: !!r.paid,
  note: r.note,
  bookingId: r.booking_id,
  booking: r.booking_id
    ? {
        code: r.code,
        customerName: r.customer_name,
        eventType: r.event_type,
        slotLabel: r.slot_label,
        startMin: r.start_min,
        endMin: r.end_min,
        status: r.booking_status,
        guests: r.guests,
      }
    : null,
});

/** The internal system, employees included, works only while the developers allow it for the hall. */
export function erpOn(hall: HallBundle) {
  if (!allowedFeatures(hall.hall).erp) fail(403, 'ERP_OFF', 'المنظومة الداخلية غير مفعّلة لهذه الصالة. تواصل مع فريق التطبيق.');
}

/** A hall's employees and their shifts: for its owner, and employees allowed to organise staff. */
async function staffHall(c: Ctx) {
  const got = await hallOf(c, 'staff');
  erpOn(got.hall);
  return got;
}

function username(v: unknown): string {
  const name = str(v, 40).toLowerCase();
  if (!USERNAME.test(name)) fail(400, 'BAD_USERNAME', 'اسم المستخدم من 3 إلى 30 حرفاً إنجليزياً أو رقماً (ويجوز . - _)، بلا مسافات، مثل: ahmed.n');
  return name;
}

async function usernameFree(env: Env, name: string, exceptUser: string | null = null) {
  const taken = await env.DB.prepare("SELECT id FROM users WHERE provider = 'staff' AND provider_sub = ?").bind(name).first<{ id: string }>();
  if (taken && taken.id !== exceptUser) fail(409, 'USERNAME_TAKEN', `اسم المستخدم «${name}» مستعمل. اختر غيره، مثلاً بإضافة اسم الصالة أو رقم.`);
}

/** Only the owner hands out ways into the app, and what they open. */
function ownerOnly(access: HallAccess, b: Record<string, unknown>) {
  if (access.owner) return;
  if (b.perms !== undefined || b.username !== undefined || b.password !== undefined || b.removeLogin !== undefined) {
    fail(403, 'NO_PERMISSION', 'حسابات دخول الموظفين وصلاحياتهم يحدّدها صاحب الصالة فقط.');
  }
}

/** The shifts of a hall in a stretch of days, or of one booking, oldest first. */
async function shiftsOf(env: Env, hallId: string, where: { from?: ISO; to?: ISO; bookingId?: string; staffId?: string }) {
  const cond = ['t.hall_id = ?'];
  const binds: unknown[] = [hallId];
  if (where.bookingId) (cond.push('t.booking_id = ?'), binds.push(where.bookingId));
  if (where.from) (cond.push('t.date >= ?'), binds.push(where.from));
  if (where.to) (cond.push('t.date <= ?'), binds.push(where.to));
  if (where.staffId) (cond.push('t.staff_id = ?'), binds.push(where.staffId));
  const rows = await env.DB.prepare(`${SHIFT_SELECT} WHERE ${cond.join(' AND ')} ORDER BY t.date, b.start_min, s.name LIMIT 1000`).bind(...binds).all<ShiftJoined>();
  return rows.results.map(shiftOut);
}

export function staffRoutes(app: App) {
  /* ───────────── an employee signs in ───────────── */

  app.post('/api/auth/staff', async (c) => {
    const b = await body(c);
    const name = str(b.username, 40).toLowerCase();
    const password = typeof b.password === 'string' ? b.password.slice(0, 100) : '';
    if (!name || !password) fail(400, 'BAD_LOGIN', 'اكتب اسم المستخدم وكلمة السر.');
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    const byName = `staff:${name}`;
    const byAddress = `login-ip:${ip}`;
    const [nameOk, addressOk] = await Promise.all([attemptsLeft(c.env, byName, MAX_FAILED_PER_NAME), attemptsLeft(c.env, byAddress, MAX_FAILED_PER_ADDRESS)]);
    if (!nameOk || !addressOk) fail(429, 'TOO_MANY', 'محاولات دخول خاطئة كثيرة. انتظر ربع ساعة ثم حاول من جديد.');
    const found = await c.env.DB.prepare("SELECT * FROM users WHERE provider = 'staff' AND provider_sub = ?").bind(name).first<User>();
    const check = await checkPassword(c.env, password, found?.password_hash);
    if (!found || !check.ok) {
      await c.env.DB.batch([countAttempt(c.env, byName), countAttempt(c.env, byAddress)]);
      fail(401, 'BAD_LOGIN', 'اسم المستخدم أو كلمة السر غير صحيحة.');
    }
    // Told only to whoever knows the password: a stopped employee, or a hall whose system is off.
    if (!(await staffLinkOf(c.env, found!.id))) fail(403, 'STAFF_OFF', 'حسابك موقوف حالياً من إدارة الصالة. راجع صاحب الصالة.');
    const after: D1PreparedStatement[] = [clearAttempts(c.env, byName)];
    if (check.stale) after.push(c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, password), found!.id));
    await c.env.DB.batch(after);
    const { token, user } = await openSession(c.env, found!);
    return c.json({ token, user: await meOut(c.env, user) });
  });

  /** The signed-in employee's own days of work: the last month and what is coming. */
  app.get('/api/staff/shifts', async (c) => {
    const u = member(c);
    const link = u.provider === 'staff' ? await staffLinkOf(c.env, u.id) : null;
    if (!link) return c.json([]);
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    return c.json(await shiftsOf(c.env, link.hallId, { staffId: link.id, from: addDays(today, -30), to: addDays(today, 120) }));
  });

  /* ───────────── the hall's employees ───────────── */

  app.get('/api/owner/halls/:id/staff', async (c) => {
    const { hall } = await staffHall(c);
    const rows = await c.env.DB.prepare(`${STAFF_SELECT} WHERE s.hall_id = ? ORDER BY s.active DESC, s.created_at`).bind(hall.hall.id).all<Parameters<typeof staffOut>[0]>();
    return c.json(rows.results.map(staffOut));
  });

  app.post('/api/owner/halls/:id/staff', async (c) => {
    const { user, hall, access } = await staffHall(c);
    const b = await body(c);
    ownerOnly(access, b);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const count = await db.prepare('SELECT COUNT(*) AS n FROM hall_staff WHERE hall_id = ?').bind(hallId).first<{ n: number }>();
    if ((count?.n ?? 0) >= MAX_STAFF) fail(409, 'TOO_MANY', `أقصى عدد للموظفين ${MAX_STAFF}. احذف من لم يعد يعمل أولاً.`);

    const name = str(b.name, 60);
    if (name.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم الموظف.');
    const phone = b.phone ? phoneOf(b.phone) : null;
    if (b.phone && !phone) fail(400, 'BAD_PHONE', 'رقم هاتف الموظف غير صحيح.');
    const job = JOBS.includes(b.job as never) ? (b.job as string) : 'other';
    const wage = b.wage === undefined || b.wage === '' ? 0 : num(b.wage, 0, MAX_WAGE, 'أجرة المناسبة');
    const now = Date.now();
    const id = uid();
    const stmts: D1PreparedStatement[] = [];
    let userId: string | null = null;
    if (b.username !== undefined && b.username !== '') {
      const login = username(b.username);
      const password = typeof b.password === 'string' ? b.password : '';
      validPassword(password);
      await usernameFree(c.env, login);
      userId = uid();
      stmts.push(
        db
          .prepare("INSERT INTO users (id, email, name, provider, provider_sub, password_hash, created_at, last_seen_at) VALUES (?, NULL, ?, 'staff', ?, ?, ?, 0)")
          .bind(userId, name, login, await hashPassword(c.env, password), now),
      );
    }
    stmts.push(
      db
        .prepare('INSERT INTO hall_staff (id, hall_id, name, phone, job, user_id, perms, wage, active, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
        .bind(id, hallId, name, phone, job, userId, JSON.stringify(access.owner ? permsOf(b.perms) : []), wage, str(b.notes, 300), now),
      audit(c.env, user, 'staff.add', hallId, `${name}${userId ? ' (له حساب دخول)' : ''}`),
    );
    try {
      await db.batch(stmts);
    } catch (e) {
      // Two owners picking the same name at the same moment: the database keeps the first.
      if (String(e).includes('UNIQUE')) fail(409, 'USERNAME_TAKEN', 'اسم المستخدم مستعمل. اختر غيره.');
      throw e;
    }
    return c.json(staffOut(await oneStaff(c.env, hallId, id)));
  });

  app.patch('/api/owner/halls/:id/staff/:staff', async (c) => {
    const { user, hall, access } = await staffHall(c);
    const b = await body(c);
    ownerOnly(access, b);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const s = await oneStaff(c.env, hallId, c.req.param('staff'));
    if (!access.owner && s.user_id) fail(403, 'NO_PERMISSION', 'هذا الموظف له حساب دخول، فلا يعدّل بياناته إلا صاحب الصالة.');
    // An employee does not change what they themselves may do.
    if (access.staffId === s.id) fail(403, 'NO_PERMISSION', 'لا يعدّل الموظف بياناته بنفسه. اطلب ذلك من صاحب الصالة.');

    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    const pre: D1PreparedStatement[] = [];
    const stmts: D1PreparedStatement[] = [];
    let name = s.name;
    if (b.name !== undefined) {
      name = str(b.name, 60);
      if (name.length < 2) fail(400, 'BAD_NAME', 'اكتب اسم الموظف.');
      put('name', name);
    }
    if (b.phone !== undefined) {
      const phone = b.phone ? phoneOf(b.phone) : null;
      if (b.phone && !phone) fail(400, 'BAD_PHONE', 'رقم هاتف الموظف غير صحيح.');
      put('phone', phone);
    }
    if (b.job !== undefined) put('job', JOBS.includes(b.job as never) ? b.job : 'other');
    if (b.wage !== undefined) put('wage', b.wage === '' ? 0 : num(b.wage, 0, MAX_WAGE, 'أجرة المناسبة'));
    if (b.notes !== undefined) put('notes', str(b.notes, 300));
    if (b.perms !== undefined) put('perms', JSON.stringify(permsOf(b.perms)));
    if (b.active !== undefined) {
      put('active', b.active ? 1 : 0);
      // Stopped means out at once, on every phone it was signed in on.
      if (!b.active && s.user_id) stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(s.user_id));
    }

    let userId = s.user_id;
    if (b.removeLogin) {
      if (userId) {
        // The account goes with its sessions; the employee's record and days of work stay.
        stmts.push(db.prepare('UPDATE hall_staff SET user_id = NULL WHERE id = ?').bind(s.id), db.prepare('DELETE FROM users WHERE id = ?').bind(userId));
        userId = null;
      }
    } else if (b.username !== undefined || b.password !== undefined) {
      const login = b.username !== undefined ? username(b.username) : s.username!;
      const password = typeof b.password === 'string' ? b.password : '';
      if (!userId) {
        // A way into the app for someone who had none: both are needed.
        if (b.username === undefined) fail(400, 'BAD_USERNAME', 'اكتب اسم مستخدم للموظف.');
        validPassword(password);
        await usernameFree(c.env, login);
        userId = uid();
        // Before the record points at it.
        pre.push(
          db
            .prepare("INSERT INTO users (id, email, name, provider, provider_sub, password_hash, created_at, last_seen_at) VALUES (?, NULL, ?, 'staff', ?, ?, ?, 0)")
            .bind(userId, name, login, await hashPassword(c.env, password), Date.now()),
        );
        put('user_id', userId);
      } else {
        if (login !== s.username) {
          await usernameFree(c.env, login, userId);
          stmts.push(db.prepare('UPDATE users SET provider_sub = ? WHERE id = ?').bind(login, userId));
        }
        if (password) {
          validPassword(password);
          // A new password from the owner signs the old phones out.
          stmts.push(
            db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, password), userId),
            db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
          );
        }
      }
    }
    if (b.name !== undefined && userId && !b.removeLogin) stmts.push(db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, userId));
    if (set.length) stmts.unshift(db.prepare(`UPDATE hall_staff SET ${set.join(', ')} WHERE id = ?`).bind(...binds, s.id));
    stmts.unshift(...pre);
    if (stmts.length === 0) return c.json(staffOut(s));
    stmts.push(audit(c.env, user, 'staff.update', hallId, `${name}: ${Object.keys(b).filter((k) => k !== 'password').join(',')}`));
    try {
      await db.batch(stmts);
    } catch (e) {
      if (String(e).includes('UNIQUE')) fail(409, 'USERNAME_TAKEN', 'اسم المستخدم مستعمل. اختر غيره.');
      throw e;
    }
    return c.json(staffOut(await oneStaff(c.env, hallId, s.id)));
  });

  app.delete('/api/owner/halls/:id/staff/:staff', async (c) => {
    const { user, hall, access } = await staffHall(c);
    const db = c.env.DB;
    const s = await oneStaff(c.env, hall.hall.id, c.req.param('staff'));
    if (!access.owner && s.user_id) fail(403, 'NO_PERMISSION', 'هذا الموظف له حساب دخول، فلا يحذفه إلا صاحب الصالة.');
    if (access.staffId === s.id) fail(403, 'NO_PERMISSION', 'لا يحذف الموظف نفسه.');
    const worked = await db.prepare('SELECT 1 AS x FROM staff_shifts WHERE staff_id = ? LIMIT 1').bind(s.id).first();
    if (worked) fail(409, 'HAS_SHIFTS', 'لهذا الموظف أيام عمل مسجّلة. أوقفه بدلاً من حذفه حتى يبقى سجل حضوره وأجوره.');
    await db.batch([
      db.prepare('DELETE FROM hall_staff WHERE id = ?').bind(s.id),
      ...(s.user_id ? [db.prepare('DELETE FROM users WHERE id = ?').bind(s.user_id)] : []),
      audit(c.env, user, 'staff.remove', hall.hall.id, s.name),
    ]);
    return c.json({ ok: true });
  });

  /* ───────────── who works which day, and who came ───────────── */

  /** ?from=&to= for a stretch of days (attendance), or ?bookingId= for the people on one booking. */
  app.get('/api/owner/halls/:id/shifts', async (c) => {
    const { hall } = await staffHall(c);
    const bookingId = str(c.req.query('bookingId'), 60);
    if (bookingId) return c.json(await shiftsOf(c.env, hall.hall.id, { bookingId }));
    const from = c.req.query('from');
    const to = c.req.query('to') ?? from;
    if (!isISO(from) || !isISO(to) || to! < from!) fail(400, 'BAD_DATE', 'حدّد الأيام بتاريخين صحيحين.');
    if (to! > addDays(from!, MAX_SHIFT_DAYS)) fail(400, 'BAD_DATE', `أقصى مدة في القائمة الواحدة ${MAX_SHIFT_DAYS} يوماً.`);
    const staffId = str(c.req.query('staffId'), 60) || undefined;
    return c.json(await shiftsOf(c.env, hall.hall.id, { from: from!, to: to!, staffId }));
  });

  /** Puts employees on a booking (its date) or on a day of work with no booking. Those already on it are left as they are. */
  app.post('/api/owner/halls/:id/shifts', async (c) => {
    const { user, hall } = await staffHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const hallId = hall.hall.id;
    const ids = [...new Set((Array.isArray(b.staffIds) ? b.staffIds : []).filter((x): x is string => typeof x === 'string'))];
    if (ids.length === 0) fail(400, 'BAD_INPUT', 'اختر موظفاً واحداً على الأقل.');
    if (ids.length > MAX_SHIFTS_AT_ONCE) fail(400, 'BAD_INPUT', `أقصى عدد في المرة الواحدة ${MAX_SHIFTS_AT_ONCE} موظفاً.`);

    let date: ISO;
    let bookingId: string | null = null;
    if (b.bookingId) {
      const booking = await db.prepare('SELECT id, date, status FROM bookings WHERE id = ? AND hall_id = ?').bind(str(b.bookingId, 60), hallId).first<{ id: string; date: ISO; status: string }>();
      if (!booking) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
      if (['rejected', 'cancelled', 'expired'].includes(booking!.status)) fail(409, 'STATE', 'هذا الحجز مغلق، فلا يوزَّع عليه موظفون.');
      date = booking!.date;
      bookingId = booking!.id;
    } else {
      if (!isISO(b.date)) fail(400, 'BAD_DATE', 'اختر يوم العمل.');
      date = b.date as ISO;
    }
    const staff = (
      await db
        .prepare(`SELECT id, wage FROM hall_staff WHERE hall_id = ? AND active = 1 AND id IN (${ids.map(() => '?').join(', ')})`)
        .bind(hallId, ...ids)
        .all<{ id: string; wage: number }>()
    ).results;
    if (staff.length !== ids.length) fail(400, 'BAD_INPUT', 'أحد الموظفين المختارين غير موجود أو موقوف.');
    const already = new Set(
      (
        await db
          .prepare('SELECT staff_id FROM staff_shifts WHERE hall_id = ? AND date = ? AND (booking_id = ? OR (? IS NULL AND booking_id IS NULL))')
          .bind(hallId, date, bookingId, bookingId)
          .all<{ staff_id: string }>()
      ).results.map((r) => r.staff_id),
    );
    const task = str(b.task, 80);
    const wage = b.wage === undefined || b.wage === '' ? null : num(b.wage, 0, MAX_WAGE, 'الأجرة');
    const now = Date.now();
    const fresh = staff.filter((s) => !already.has(s.id));
    if (fresh.length) {
      await db.batch([
        ...fresh.map((s) =>
          db
            .prepare('INSERT INTO staff_shifts (id, hall_id, staff_id, booking_id, date, task, wage, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(uid(), hallId, s.id, bookingId, date, task, wage ?? s.wage, now),
        ),
        audit(c.env, user, 'staff.shift.add', hallId, `${date}: ${fresh.length}`),
      ]);
    }
    return c.json(await shiftsOf(c.env, hallId, bookingId ? { bookingId } : { from: date, to: date }));
  });

  /** Attendance and the details of one shift. */
  app.patch('/api/owner/halls/:id/shifts/:shift', async (c) => {
    const { user, hall, access } = await staffHall(c);
    const b = await body(c);
    const db = c.env.DB;
    const t = await db.prepare('SELECT * FROM staff_shifts WHERE id = ? AND hall_id = ?').bind(c.req.param('shift'), hall.hall.id).first<ShiftRow>();
    if (!t) fail(404, 'NOT_FOUND', 'لم نعثر على يوم العمل هذا.');
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    const now = Date.now();
    if (b.status !== undefined) {
      if (!SHIFT_STATUS.includes(b.status as never)) fail(400, 'BAD_INPUT', 'حالة حضور غير معروفة.');
      put('status', b.status);
      if (b.status === 'present' || b.status === 'late') {
        if (!t!.check_in) put('check_in', now);
      } else {
        put('check_in', null);
        put('check_out', null);
      }
    }
    if (b.checkOut !== undefined) {
      const came = (b.status ?? t!.status) === 'present' || (b.status ?? t!.status) === 'late';
      if (b.checkOut && !came) fail(400, 'STATE', 'سجّل حضور الموظف أولاً ثم انصرافه.');
      put('check_out', b.checkOut ? now : null);
    }
    if (b.task !== undefined) put('task', str(b.task, 80));
    if (b.note !== undefined) put('note', str(b.note, 200));
    if (b.wage !== undefined) put('wage', num(b.wage, 0, MAX_WAGE, 'الأجرة'));
    if (b.paid !== undefined) {
      // Money paid out is the accounts' business: the owner, or whoever keeps the accounts.
      if (!allows(access, 'accounts')) fail(403, 'NO_PERMISSION', 'تسجيل دفع الأجور لصاحب الصالة أو المحاسب.');
      put('paid', b.paid ? 1 : 0);
      // The day the money left, for the daily register; a wage marked paid again keeps its first day.
      if (!!b.paid !== !!t!.paid) put('paid_at', b.paid ? now : null);
    }
    if (set.length) {
      await db.batch([
        db.prepare(`UPDATE staff_shifts SET ${set.join(', ')} WHERE id = ?`).bind(...binds, t!.id),
        audit(c.env, user, 'staff.shift.update', hall.hall.id, `${t!.date}: ${Object.keys(b).join(',')}`),
      ]);
    }
    const row = await db.prepare(`${SHIFT_SELECT} WHERE t.id = ?`).bind(t!.id).first<ShiftJoined>();
    return c.json(shiftOut(row!));
  });

  app.delete('/api/owner/halls/:id/shifts/:shift', async (c) => {
    const { user, hall } = await staffHall(c);
    const t = await c.env.DB.prepare('SELECT id, date, paid FROM staff_shifts WHERE id = ? AND hall_id = ?').bind(c.req.param('shift'), hall.hall.id).first<{ id: string; date: ISO; paid: number }>();
    if (!t) fail(404, 'NOT_FOUND', 'لم نعثر على يوم العمل هذا.');
    if (t!.paid) fail(409, 'PAID', 'أجرة هذا اليوم مسجّلة كمدفوعة، فلا يُحذف. ألغِ «مدفوع» أولاً إن كان خطأ.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM staff_shifts WHERE id = ?').bind(t!.id), audit(c.env, user, 'staff.shift.remove', hall.hall.id, t!.date)]);
    return c.json({ ok: true });
  });
}
