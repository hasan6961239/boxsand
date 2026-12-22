import { admin, body, type App } from './app';
import { hashPassword, validPassword, type User } from './auth';
import { adminEdit, audit, bookingFull, bookingOut, deleteAccount } from './bookings';
import { loadHall, openToCustomers, ownerHall, planEnded } from './halls';
import { codesEnabled } from './phonecodes';
import { pushState } from './push';
import { ResalaError, sentView } from './resala';
import { readSettings, writeSettings } from './settings';
import { addDays, fail, int, localClock, str, uid } from './util';

const DAY = 86_400_000;

/** Months of subscription a renewal may add at once. */
const RENEW_MONTHS = [1, 2, 3, 6, 12];

/** Adds whole months to a date, keeping the day where the month allows (31 Jan + 1 month = 28/29 Feb). */
function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/**
 * The parts of the developers' dashboard beyond the lists: figures and
 * charts, the subscription money, corrections to bookings and accounts, the
 * app's settings and messages to many accounts at once.
 */
export function adminOpsRoutes(app: App) {
  /* ───────────── figures ───────────── */

  app.get('/api/admin/stats', async (c) => {
    admin(c);
    const now = Date.now();
    const clock = localClock(now, c.env.TIMEZONE);
    const today = clock.date;
    const days = int(c.req.query('days'), 7, 365, 30);
    const firstDay = addDays(today, -(days - 1));
    // Midnight of the first day, on the hall's clock, as a moment.
    const since = Date.parse(`${firstDay}T00:00:00Z`) - clock.offsetMs;
    const off = Math.round(clock.offsetMs / 1000);
    const localDay = (col: string) => `date(${col} / 1000 + ${off}, 'unixepoch')`;
    const monthStart = `${today.slice(0, 7)}-01`;
    const yearAgoMonth = addMonths(monthStart, -11);
    const sinceYear = Date.parse(`${yearAgoMonth}T00:00:00Z`) - clock.offsetMs;
    const db = c.env.DB;
    const [bookingDays, userDays, contactDays, revenue, totals, statuses, money, top, platforms, halls] = await db.batch([
      db
        .prepare(
          `SELECT ${localDay('created_at')} AS d, COUNT(*) AS n, SUM(receipt_at IS NOT NULL) AS r, SUM(status = 'confirmed') AS c
           FROM bookings WHERE created_at >= ? AND source = 'app' GROUP BY d`,
        )
        .bind(since),
      db.prepare(`SELECT ${localDay('created_at')} AS d, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY d`).bind(since),
      db.prepare(`SELECT ${localDay('created_at')} AS d, COUNT(*) AS n FROM contact_events WHERE created_at >= ? GROUP BY d`).bind(since),
      db.prepare(`SELECT strftime('%Y-%m', created_at / 1000 + ${off}, 'unixepoch') AS m, SUM(amount) AS amount, COUNT(*) AS n FROM plan_payments WHERE created_at >= ? GROUP BY m`).bind(sinceYear),
      db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM users WHERE created_at >= ?) AS newUsers,
                  (SELECT COUNT(*) FROM devices) AS devices, (SELECT COUNT(*) FROM devices WHERE last_seen >= ?) AS activeDevices,
                  (SELECT COUNT(*) FROM contact_events WHERE created_at >= ?) AS contacts,
                  (SELECT COUNT(*) FROM bookings WHERE created_at >= ? AND source = 'app') AS bookings,
                  (SELECT COUNT(*) FROM bookings WHERE created_at >= ? AND source = 'app' AND receipt_at IS NOT NULL) AS receipts,
                  (SELECT COUNT(*) FROM bookings WHERE created_at >= ? AND source = 'app' AND status = 'confirmed') AS confirmed,
                  (SELECT COUNT(*) FROM bookings WHERE created_at >= ? AND source = 'manual') AS manual`,
        )
        .bind(since, now - 30 * DAY, since, since, since, since, since),
      db.prepare('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status'),
      db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN status = 'confirmed' AND date >= ? THEN price END), 0) AS upcomingValue,
                  COALESCE(SUM(CASE WHEN status = 'confirmed' AND date >= ? AND date <= ? THEN price END), 0) AS monthValue,
                  COALESCE(SUM(refund_due), 0) AS refunds, COALESCE(SUM(CASE WHEN refund_due = 1 THEN deposit END), 0) AS refundsAmount,
                  (SELECT COALESCE(SUM(amount), 0) FROM plan_payments) AS revenueAll,
                  (SELECT COALESCE(SUM(amount), 0) FROM plan_payments WHERE created_at >= ?) AS revenueYear
           FROM bookings`,
        )
        .bind(today, monthStart, `${today.slice(0, 7)}-31`, sinceYear),
      db
        .prepare(
          `SELECT h.id, h.name, COUNT(b.id) AS bookings, COALESCE(SUM(b.status = 'confirmed'), 0) AS confirmed,
                  (SELECT COUNT(*) FROM contact_events e WHERE e.hall_id = h.id AND e.created_at >= ?) AS contacts
           FROM halls h LEFT JOIN bookings b ON b.hall_id = h.id AND b.created_at >= ?
           GROUP BY h.id ORDER BY confirmed DESC, bookings DESC, contacts DESC LIMIT 8`,
        )
        .bind(since, since),
      db.prepare("SELECT CASE WHEN platform = '' THEN 'other' ELSE platform END AS platform, COUNT(*) AS n FROM devices GROUP BY 1 ORDER BY n DESC"),
      db.prepare('SELECT id, name, published, plan, plan_until FROM halls'),
    ]);

    const byDay = (r: D1Result) => new Map((r.results as { d: string }[]).map((x) => [x.d, x as Record<string, number | string>]));
    const b = byDay(bookingDays);
    const u = byDay(userDays);
    const k = byDay(contactDays);
    const series = Array.from({ length: days }, (_, i) => {
      const d = addDays(firstDay, i);
      return {
        date: d,
        bookings: Number(b.get(d)?.n ?? 0),
        receipts: Number(b.get(d)?.r ?? 0),
        confirmed: Number(b.get(d)?.c ?? 0),
        users: Number(u.get(d)?.n ?? 0),
        contacts: Number(k.get(d)?.n ?? 0),
      };
    });
    const rev = new Map((revenue.results as { m: string; amount: number; n: number }[]).map((x) => [x.m, x]));
    const months = Array.from({ length: 12 }, (_, i) => {
      const m = addMonths(yearAgoMonth, i).slice(0, 7);
      return { month: m, amount: rev.get(m)?.amount ?? 0, payments: rev.get(m)?.n ?? 0 };
    });
    const byStatus: Record<string, number> = {};
    for (const r of statuses.results as { status: string; n: number }[]) byStatus[r.status] = r.n;
    type HallLite = { id: string; name: string; published: number; plan: string; plan_until: string | null };
    const hallRows = halls.results as HallLite[];
    const soon = addDays(today, 14);
    const hallCounts = {
      total: hallRows.length,
      open: hallRows.filter((h) => openToCustomers(h, today)).length,
      hidden: hallRows.filter((h) => !h.published).length,
      suspended: hallRows.filter((h) => h.plan === 'suspended').length,
      ended: hallRows.filter((h) => h.plan !== 'suspended' && planEnded(h, today)).length,
      expiringSoon: hallRows.filter((h) => h.plan !== 'suspended' && h.plan_until && h.plan_until >= today && h.plan_until <= soon).length,
    };
    const t = (totals.results[0] ?? {}) as Record<string, number>;
    const m = (money.results[0] ?? {}) as Record<string, number>;
    return c.json({
      days,
      from: firstDay,
      to: today,
      totals: t,
      bookingsByStatus: byStatus,
      money: { ...m, revenueThisMonth: rev.get(today.slice(0, 7))?.amount ?? 0 },
      halls: hallCounts,
      series,
      revenue: months,
      topHalls: top.results,
      platforms: platforms.results,
    });
  });

  /* ───────────── subscriptions and their money ───────────── */

  app.get('/api/admin/payments', async (c) => {
    admin(c);
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const [payments, halls] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT p.*, u.name AS by_name, u.email AS by_email FROM plan_payments p LEFT JOIN users u ON u.id = p.created_by
         ORDER BY p.created_at DESC LIMIT 300`,
      ),
      c.env.DB.prepare(
        `SELECT h.id, h.name, h.area, h.plan, h.plan_until, h.plan_price, h.commission_pct, h.published,
                (SELECT MAX(created_at) FROM plan_payments p WHERE p.hall_id = h.id) AS last_paid,
                (SELECT COALESCE(SUM(amount), 0) FROM plan_payments p WHERE p.hall_id = h.id) AS paid_total
         FROM halls h ORDER BY (h.plan_until IS NULL OR h.plan_until = ''), h.plan_until`,
      ),
    ]);
    const daysLeft = (until: string | null) => (until ? Math.round((Date.parse(until) - Date.parse(today)) / DAY) : null);
    return c.json({
      today,
      payments: (payments.results as Record<string, unknown>[]).map((p) => ({
        id: p.id,
        hallId: p.hall_id,
        hallName: p.hall_name,
        plan: p.plan,
        amount: p.amount,
        from: p.from_date,
        until: p.until_date,
        note: p.note,
        at: p.created_at,
        by: p.by_email ?? p.by_name ?? '',
      })),
      halls: (halls.results as Record<string, unknown>[]).map((h) => ({
        id: h.id,
        name: h.name,
        area: h.area,
        plan: h.plan,
        planUntil: h.plan_until || null,
        planPrice: h.plan_price,
        commissionPct: h.commission_pct,
        published: !!h.published,
        ended: planEnded({ plan_until: h.plan_until as string | null }, today),
        daysLeft: daysLeft((h.plan_until as string | null) || null),
        lastPaid: h.last_paid,
        paidTotal: h.paid_total,
      })),
    });
  });

  /**
   * Records money received for a hall's subscription and extends it: from the
   * later of today and the current end date, by whole months. A hall hidden
   * only because its subscription ran out shows again by itself.
   */
  app.post('/api/admin/halls/:id/renew', async (c) => {
    const me = admin(c);
    const hall = await loadHall(c.env, c.req.param('id'), true);
    const input = await body(c);
    const months = int(input.months, 1, 12);
    if (!RENEW_MONTHS.includes(months)) fail(400, 'BAD_INPUT', 'مدة تجديد غير معروفة.');
    const amount = int(input.amount, 0, 10_000_000, -1);
    if (amount < 0) fail(400, 'BAD_INPUT', 'قيمة غير صالحة في «المبلغ المستلم».');
    const note = str(input.note, 200);
    const today = localClock(Date.now(), c.env.TIMEZONE).date;
    const current = hall.hall.plan_until;
    const from = current && current > today ? current : today;
    const until = addMonths(from, months);
    const plan = months === 12 ? 'yearly' : 'monthly';
    const now = Date.now();
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE halls SET plan = ?, plan_until = ? WHERE id = ?').bind(plan, until, hall.hall.id),
      c.env.DB
        .prepare('INSERT INTO plan_payments (id, hall_id, hall_name, plan, amount, from_date, until_date, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(uid(), hall.hall.id, hall.hall.name, plan, amount, from, until, note, me.id, now),
      audit(c.env, me, 'plan.renew', hall.hall.id, `${hall.hall.name}: ${months} شهر حتى ${until}، ${amount} د.ل`),
    ]);
    return c.json({ until, plan, hall: ownerHall(await loadHall(c.env, hall.hall.id, true)) });
  });

  /** Takes a payment recorded by mistake out of the log. The subscription's end date is left as it is. */
  app.delete('/api/admin/payments/:id', async (c) => {
    const me = admin(c);
    const row = await c.env.DB.prepare('SELECT hall_name, amount FROM plan_payments WHERE id = ?').bind(c.req.param('id')).first<{ hall_name: string; amount: number }>();
    if (!row) fail(404, 'NOT_FOUND', 'الدفعة غير موجودة.');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM plan_payments WHERE id = ?').bind(c.req.param('id')),
      audit(c.env, me, 'plan.payment.remove', c.req.param('id'), `${row!.hall_name}: ${row!.amount} د.ل`),
    ]);
    return c.json({ ok: true });
  });

  /* ───────────── bookings ───────────── */

  app.patch('/api/admin/bookings/:id', async (c) => {
    const me = admin(c);
    return c.json(await bookingFull(c.env, await adminEdit(c.env, me, c.req.param('id'), await body(c))));
  });

  /* ───────────── accounts ───────────── */

  /** One account in full: its bookings, its halls, its phones. */
  app.get('/api/admin/users/:id', async (c) => {
    admin(c);
    const id = c.req.param('id');
    const user = await c.env.DB
      .prepare('SELECT id, name, email, phone, provider, provider_sub, role, blocked, created_at, last_seen_at FROM users WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!user) fail(404, 'NOT_FOUND', 'الحساب غير موجود.');
    const [bookings, halls, devices, contacts, works] = await c.env.DB.batch([
      c.env.DB.prepare('SELECT b.*, h.name AS hall_name FROM bookings b JOIN halls h ON h.id = b.hall_id WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT 50').bind(id),
      c.env.DB.prepare('SELECT h.id, h.name FROM hall_members m JOIN halls h ON h.id = m.hall_id WHERE m.user_id = ?').bind(id),
      c.env.DB.prepare('SELECT platform, app_version, first_seen, last_seen, push_token IS NOT NULL AS push FROM devices WHERE user_id = ? ORDER BY last_seen DESC').bind(id),
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM contact_events WHERE user_id = ?').bind(id),
      c.env.DB.prepare('SELECT h.id, h.name, s.job, s.active FROM hall_staff s JOIN halls h ON h.id = s.hall_id WHERE s.user_id = ?').bind(id),
    ]);
    const { provider_sub: sub, ...shown } = user!;
    return c.json({
      // A phone account's id is its number, which is shown already; an employee's is the username.
      user: { ...shown, username: user!.provider === 'staff' ? sub : null, blocked: !!user!.blocked, createdAt: user!.created_at, lastSeenAt: user!.last_seen_at },
      /** The hall an employee's account belongs to. */
      worksAt: (works.results[0] as { id: string; name: string; job: string; active: number } | undefined) ?? null,
      bookings: (bookings.results as Record<string, unknown>[]).map((r) => ({ ...bookingOut(r as never), hallName: r.hall_name })),
      halls: halls.results,
      devices: (devices.results as Record<string, unknown>[]).map((d) => ({ platform: d.platform, version: d.app_version, firstSeen: d.first_seen, lastSeen: d.last_seen, push: !!d.push })),
      contacts: (contacts.results[0] as { n: number } | undefined)?.n ?? 0,
    });
  });

  /**
   * Deletes an account as if its owner had (from the app's settings): held
   * dates are released, deposits already sent stay with the hall to be returned.
   */
  app.delete('/api/admin/users/:id', async (c) => {
    const me = admin(c);
    const id = c.req.param('id');
    if (id === me.id) fail(409, 'SELF', 'لا يمكنك حذف حسابك أنت من هنا.');
    const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User & { email: string | null }>();
    if (!user) fail(404, 'NOT_FOUND', 'الحساب غير موجود.');
    if (user!.role === 'admin') fail(409, 'ADMIN', 'ألغِ صلاحية المشرف عن هذا الحساب أولاً، ثم احذفه.');
    await audit(c.env, me, 'user.delete', id, user!.email ?? user!.name ?? '').run();
    await deleteAccount(c.env, user!);
    return c.json({ ok: true });
  });

  /**
   * A new password for a phone account whose owner forgot theirs (asked through
   * support, until numbers are confirmed by a code). Every session it had ends.
   */
  app.post('/api/admin/users/:id/password', async (c) => {
    const me = admin(c);
    const id = c.req.param('id');
    const user = await c.env.DB.prepare('SELECT id, provider, phone FROM users WHERE id = ?').bind(id).first<{ id: string; provider: string; phone: string | null }>();
    if (!user) fail(404, 'NOT_FOUND', 'الحساب غير موجود.');
    if (user!.provider !== 'phone') fail(400, 'NOT_PHONE', 'هذا الحساب يدخل عبر Google أو Apple، فلا كلمة سر له.');
    const input = await body(c);
    const password = typeof input.password === 'string' ? input.password : '';
    validPassword(password);
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, password), id),
      c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
      c.env.DB.prepare('UPDATE devices SET user_id = NULL, session_hash = NULL WHERE user_id = ?').bind(id),
      audit(c.env, me, 'user.password_reset', id, user!.phone ?? ''),
    ]);
    return c.json({ ok: true });
  });

  /**
   * Verification texts: whether they are on, today's count against the daily
   * ceiling, and the latest messages from Resala's log with the codes hidden.
   */
  app.get('/api/admin/sms', async (c) => {
    admin(c);
    const day = localClock(Date.now(), c.env.TIMEZONE).date;
    const today = await c.env.DB.prepare('SELECT sent FROM sms_daily WHERE day = ?').bind(day).first<{ sent: number }>();
    const out = { enabled: codesEnabled(c.env), test: c.env.RESALA_TEST === 'true', today: today?.sent ?? 0, limit: Number(c.env.SMS_DAILY_LIMIT) || 300 };
    if (!out.enabled) return c.json({ ...out, messages: [], error: null });
    try {
      const log = await sentView(c.env, { page: int(c.req.query('page'), 1, 1000, 1) });
      return c.json({
        ...out,
        total: log.meta.total,
        messages: log.data.map((m) => ({
          id: m.id,
          to: `0${m.number}`,
          // A code is a password for ten minutes: nobody reads it here.
          content: m.content.replace(/\d{4,8}/g, (d) => '•'.repeat(d.length)),
          status: m.status,
          pages: m.pages,
          test: m.env !== 'production',
          at: m.created_at,
        })),
        error: null,
      });
    } catch (e) {
      const type = e instanceof ResalaError ? e.type : 'Unknown';
      return c.json({ ...out, messages: [], error: type });
    }
  });

  /* ───────────── the app's settings ───────────── */

  app.get('/api/admin/settings', async (c) => {
    admin(c);
    const [settings, cities] = await Promise.all([
      readSettings(c.env),
      c.env.DB.prepare('SELECT c.id, c.name, c.live, c.position, (SELECT COUNT(*) FROM halls h WHERE h.city_id = c.id) AS halls FROM cities c ORDER BY c.position').all(),
    ]);
    return c.json({ settings, cities: (cities.results as Record<string, unknown>[]).map((x) => ({ ...x, live: !!x.live })) });
  });

  app.put('/api/admin/settings', async (c) => {
    const me = admin(c);
    const input = await body(c);
    const stmts = writeSettings(c.env, input);
    if (stmts.length) await c.env.DB.batch([...stmts, audit(c.env, me, 'settings.update', 'app', JSON.stringify(input))]);
    return c.json({ settings: await readSettings(c.env) });
  });

  /** Whether phone notifications can go out, and how many phones they would reach. */
  app.get('/api/admin/push', async (c) => {
    admin(c);
    const [state, phones] = await Promise.all([
      pushState(c.env),
      // The phones sendPush would write to: a live session, and an account that is not blocked.
      c.env.DB
        .prepare(
          `SELECT COUNT(*) AS n FROM devices d
           JOIN sessions s ON s.token_hash = d.session_hash AND s.user_id = d.user_id AND s.expires_at > ?
           JOIN users u ON u.id = d.user_id AND u.blocked = 0
           WHERE d.push_token IS NOT NULL`,
        )
        .bind(Date.now())
        .first<{ n: number }>(),
    ]);
    return c.json({ ...state, phones: phones?.n ?? 0 });
  });

  /** A city customers can pick (live), or one prepared ahead and kept out of the app. */
  app.post('/api/admin/cities', async (c) => {
    const me = admin(c);
    const input = await body(c);
    const name = str(input.name, 40);
    if (name.length < 2) fail(400, 'BAD_INPUT', 'اكتب اسم المدينة.');
    const id = str(input.id, 30).toLowerCase() || uid().slice(0, 8);
    if (!/^[a-z0-9-]{2,30}$/.test(id)) fail(400, 'BAD_INPUT', 'المعرّف بالإنجليزية فقط، مثل sabha.');
    if (await c.env.DB.prepare('SELECT 1 FROM cities WHERE id = ?').bind(id).first()) fail(409, 'EXISTS', 'توجد مدينة بهذا المعرّف.');
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO cities (id, name, live, position) VALUES (?, ?, 0, (SELECT COALESCE(MAX(position), 0) + 1 FROM cities))').bind(id, name),
      audit(c.env, me, 'city.create', id, name),
    ]);
    return c.json({ ok: true, id });
  });

  app.patch('/api/admin/cities/:id', async (c) => {
    const me = admin(c);
    const input = await body(c);
    const id = c.req.param('id');
    const set: string[] = [];
    const binds: unknown[] = [];
    if (input.name !== undefined) {
      const name = str(input.name, 40);
      if (name.length < 2) fail(400, 'BAD_INPUT', 'اكتب اسم المدينة.');
      set.push('name = ?');
      binds.push(name);
    }
    if (input.live !== undefined) {
      set.push('live = ?');
      binds.push(input.live ? 1 : 0);
    }
    if (input.position !== undefined) {
      set.push('position = ?');
      binds.push(int(input.position, 0, 1000));
    }
    if (!set.length) return c.json({ ok: true });
    const res = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE cities SET ${set.join(', ')} WHERE id = ?`).bind(...binds, id),
      audit(c.env, me, 'city.update', id, JSON.stringify(input)),
    ]);
    if (res[0].meta.changes !== 1) fail(404, 'NOT_FOUND', 'المدينة غير موجودة.');
    return c.json({ ok: true });
  });

  /* ───────────── messages to many accounts ───────────── */

  app.get('/api/admin/broadcasts', async (c) => {
    admin(c);
    const rows = await c.env.DB
      .prepare('SELECT b.*, u.email AS by_email, u.name AS by_name FROM broadcasts b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.created_at DESC LIMIT 100')
      .all<Record<string, unknown>>();
    return c.json(rows.results.map((b) => ({ id: b.id, audience: b.audience, title: b.title, body: b.body, sent: b.sent, at: b.created_at, by: b.by_email ?? b.by_name ?? '' })));
  });

  /**
   * A notice to every account, to customers only, or to hall owners only. It
   * lands in each account's notices inside the app; one statement writes them all.
   */
  app.post('/api/admin/broadcasts', async (c) => {
    const me = admin(c);
    const input = await body(c);
    const audience = input.audience === 'owners' || input.audience === 'customers' ? input.audience : 'all';
    const title = str(input.title, 60);
    const text = str(input.body, 500);
    if (title.length < 3) fail(400, 'BAD_INPUT', 'اكتب عنواناً للرسالة.');
    if (text.length < 3) fail(400, 'BAD_INPUT', 'اكتب نص الرسالة.');
    const owner = 'EXISTS (SELECT 1 FROM hall_members m WHERE m.user_id = u.id)';
    const who = audience === 'owners' ? owner : audience === 'customers' ? `NOT ${owner}` : '1 = 1';
    const now = Date.now();
    const id = uid();
    const res = await c.env.DB.batch([
      c.env.DB
        .prepare(
          `INSERT INTO notices (id, user_id, kind, title, body, created_at)
           SELECT lower(hex(randomblob(16))), u.id, 'info', ?, ?, ? FROM users u WHERE u.blocked = 0 AND ${who}`,
        )
        .bind(title, text, now),
      c.env.DB.prepare('INSERT INTO broadcasts (id, audience, title, body, sent, created_by, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)').bind(id, audience, title, text, me.id, now),
      audit(c.env, me, 'broadcast.send', id, `${audience}: ${title}`),
    ]);
    const sent = res[0].meta.changes;
    await c.env.DB.prepare('UPDATE broadcasts SET sent = ? WHERE id = ?').bind(sent, id).run();
    return c.json({ id, sent });
  });
}
