import { admin, body, type App } from './app';
import { listedAdmin } from './auth';
import { audit, bookingOut, ifUnstaffed } from './bookings';
import { FEATURES, allowedFeatures, loadHall, loadHalls, ownerHall, planEnded } from './halls';
import { sendPush } from './push';
import { applyHallSettings, refusePhones } from './routes-owner';
import { addDays, fail, int, isISO, localClock, num, str, uid } from './util';

const PLANS = ['trial', 'monthly', 'yearly', 'commission', 'suspended'];
const PAGE = 50;

/** The developers' dashboard: everything, across all halls. */
export function adminRoutes(app: App) {
  app.get('/api/admin/overview', async (c) => {
    admin(c);
    const now = Date.now();
    const db = c.env.DB;
    const monthAgo = now - 30 * 86_400_000;
    const today = localClock(now, c.env.TIMEZONE).date;
    const [users, devices, halls, bookings, refunds, contacts, plans] = await db.batch([
      db.prepare('SELECT COUNT(*) AS total, SUM(created_at > ?) AS recent FROM users').bind(monthAgo),
      db.prepare('SELECT COUNT(*) AS total, SUM(first_seen > ?) AS recent, SUM(user_id IS NULL) AS guests FROM devices').bind(monthAgo),
      db.prepare('SELECT COUNT(*) AS total, SUM(published) AS published FROM halls'),
      db.prepare('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status'),
      db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE refund_due = 1'),
      db.prepare('SELECT COUNT(*) AS n FROM contact_events WHERE created_at > ?').bind(monthAgo),
      // Subscriptions that ran out, and those that run out within two weeks.
      db
        .prepare(
          `SELECT COALESCE(SUM(plan != 'suspended' AND plan_until IS NOT NULL AND plan_until != '' AND plan_until < ?), 0) AS ended,
                  COALESCE(SUM(plan != 'suspended' AND plan_until >= ? AND plan_until <= ?), 0) AS soon FROM halls`,
        )
        .bind(today, today, addDays(today, 14)),
    ]);
    const one = (r: D1Result) => (r.results[0] ?? {}) as Record<string, number | null>;
    const byStatus: Record<string, number> = {};
    for (const r of bookings.results as { status: string; n: number }[]) byStatus[r.status] = r.n;
    return c.json({
      users: { total: one(users).total ?? 0, last30Days: one(users).recent ?? 0 },
      devices: { total: one(devices).total ?? 0, last30Days: one(devices).recent ?? 0, notSignedIn: one(devices).guests ?? 0 },
      halls: { total: one(halls).total ?? 0, published: one(halls).published ?? 0 },
      bookings: byStatus,
      refundsDue: one(refunds).n ?? 0,
      contactsLast30Days: one(contacts).n ?? 0,
      subscriptions: { ended: one(plans).ended ?? 0, endingSoon: one(plans).soon ?? 0 },
    });
  });

  /* ───────────── accounts ───────────── */

  app.get('/api/admin/users', async (c) => {
    admin(c);
    const q = str(c.req.query('q'), 40);
    const offset = int(c.req.query('offset'), 0, 1_000_000, 0);
    const like = `%${q.replace(/[%_]/g, '')}%`;
    // Digits typed as a phone number match however the number was stored (09…, 9…, +2189…).
    const digits = q.replace(/\D/g, '').replace(/^(00218|218|0)/, '');
    const phoneLike = digits.length >= 3 ? `%${digits}%` : '\u0000';
    const owner = 'EXISTS (SELECT 1 FROM hall_members m WHERE m.user_id = u.id)';
    const filter = {
      admins: "u.role = 'admin'",
      owners: owner,
      customers: `u.role != 'admin' AND u.provider != 'staff' AND NOT ${owner}`,
      staff: "u.provider = 'staff'",
      blocked: 'u.blocked = 1',
    }[str(c.req.query('filter'), 20)] ?? '1 = 1';
    const rows = await c.env.DB
      .prepare(
        `SELECT u.id, u.name, u.email, u.phone, u.provider, u.role, u.blocked, u.created_at, u.last_seen_at,
                (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id) AS bookings,
                (SELECT GROUP_CONCAT(h.name, '، ') FROM hall_members m JOIN halls h ON h.id = m.hall_id WHERE m.user_id = u.id) AS halls,
                (SELECT h.name FROM hall_staff s JOIN halls h ON h.id = s.hall_id WHERE s.user_id = u.id) AS works_at
         FROM users u
         WHERE (? = '' OR u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR u.phone LIKE ?) AND ${filter}
         ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
      )
      .bind(q, like, like, like, phoneLike, PAGE + 1, offset)
      .all<Record<string, unknown>>();
    const list = rows.results.slice(0, PAGE).map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      provider: u.provider,
      role: u.role,
      // Named in ADMIN_EMAILS: the role cannot be taken away from the dashboard while it is.
      adminByConfig: listedAdmin(c.env, u.email as string | null),
      blocked: !!u.blocked,
      createdAt: u.created_at,
      lastSeenAt: u.last_seen_at,
      bookings: u.bookings,
      halls: u.halls ?? '',
      /** For a hall employee's account: the hall it belongs to. */
      worksAt: u.works_at ?? null,
    }));
    return c.json({ users: list, more: rows.results.length > PAGE });
  });

  app.patch('/api/admin/users/:id', async (c) => {
    const me = admin(c);
    const id = c.req.param('id');
    const input = await body(c);
    const target = await c.env.DB.prepare('SELECT id, role, email, provider FROM users WHERE id = ?').bind(id).first<{ id: string; role: string; email: string | null; provider: string }>();
    if (!target) fail(404, 'NOT_FOUND', 'الحساب غير موجود.');
    const stmts: D1PreparedStatement[] = [];
    if (input.role !== undefined) {
      if (input.role !== 'customer' && input.role !== 'admin') fail(400, 'BAD_INPUT', 'دور غير معروف.');
      if (input.role === 'admin' && target!.provider === 'staff') fail(409, 'STAFF_ACCOUNT', 'حساب موظف الصالة لا يُجعل مشرفاً.');
      if (id === me.id && input.role !== 'admin') fail(409, 'SELF', 'لا يمكنك إزالة صلاحية المشرف عن حسابك أنت.');
      // The list would only hand the role back at this account's next sign-in.
      if (input.role !== 'admin' && listedAdmin(c.env, target!.email)) {
        fail(409, 'ADMIN_BY_CONFIG', 'هذا الحساب مشرف بحكم إعدادات الخادم (ADMIN_EMAILS). احذف بريده من إعدادات الخادم أولاً، ثم ألغِ صلاحيته من هنا.');
      }
      // Set by hand from here on: the list in the configuration no longer takes it away.
      stmts.push(c.env.DB.prepare('UPDATE users SET role = ?, admin_by_env = 0 WHERE id = ?').bind(input.role, id));
    }
    if (input.blocked !== undefined) {
      if (id === me.id) fail(409, 'SELF', 'لا يمكنك إيقاف حسابك أنت.');
      stmts.push(c.env.DB.prepare('UPDATE users SET blocked = ? WHERE id = ?').bind(input.blocked ? 1 : 0, id));
      if (input.blocked) {
        stmts.push(
          c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
          // Its phones stop being this account's phones.
          c.env.DB.prepare('UPDATE devices SET user_id = NULL, session_hash = NULL WHERE user_id = ?').bind(id),
        );
      }
    }
    stmts.push(audit(c.env, me, 'user.update', id, JSON.stringify(input)));
    await c.env.DB.batch(stmts);
    return c.json({ ok: true });
  });

  /* ───────────── halls ───────────── */

  app.get('/api/admin/halls', async (c) => {
    admin(c);
    const halls = await loadHalls(c.env, '1 = 1', [], true);
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const [members, counts, invites] = await c.env.DB.batch([
      c.env.DB.prepare('SELECT m.hall_id, u.id, u.name, u.email FROM hall_members m JOIN users u ON u.id = m.user_id'),
      c.env.DB
        .prepare(
          `SELECT hall_id, SUM(status = 'confirmed') AS confirmed, SUM(status = 'confirmed' AND date >= ?) AS upcoming,
                  SUM(status IN ('tentative', 'review')) AS open, SUM(refund_due) AS refunds,
                  SUM(CASE WHEN status = 'confirmed' THEN price ELSE 0 END) AS value
           FROM bookings GROUP BY hall_id`,
        )
        .bind(today),
      c.env.DB.prepare('SELECT hall_id, email, created_at FROM hall_invites ORDER BY created_at'),
    ]);
    return c.json(
      halls.map((b) => ({
        ...ownerHall(b),
        commissionPct: b.hall.commission_pct,
        createdAt: b.hall.created_at,
        members: (members.results as { hall_id: string; id: string; name: string; email: string | null }[])
          .filter((m) => m.hall_id === b.hall.id)
          .map((m) => ({ id: m.id, name: m.name, email: m.email })),
        // E-mails invited to manage the hall, waiting for their first sign-in.
        invites: (invites.results as { hall_id: string; email: string; created_at: number }[])
          .filter((i) => i.hall_id === b.hall.id)
          .map((i) => ({ email: i.email, at: i.created_at })),
        planEnded: planEnded(b.hall, today),
        stats: (counts.results as Record<string, unknown>[]).find((x) => x.hall_id === b.hall.id) ?? { confirmed: 0, upcoming: 0, open: 0, refunds: 0, value: 0 },
      })),
    );
  });

  app.post('/api/admin/halls', async (c) => {
    const me = admin(c);
    const input = await body(c);
    refusePhones(input);
    const name = str(input.name, 80);
    if (name.length < 2) fail(400, 'BAD_INPUT', 'اكتب اسم الصالة.');
    const city = str(input.cityId, 40) || 'misrata';
    if (!(await c.env.DB.prepare('SELECT 1 FROM cities WHERE id = ?').bind(city).first())) fail(400, 'BAD_INPUT', 'مدينة غير معروفة.');
    const id = uid();
    const audience = input.audience === 'women' || input.audience === 'men' ? input.audience : 'both';
    await c.env.DB.batch([
      c.env.DB
        .prepare('INSERT INTO halls (id, city_id, name, area, address, audience, capacity, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, city, name, str(input.area, 60), str(input.address, 160), audience, int(input.capacity, 0, 100000, 0), Date.now()),
      // A sensible starting point the owner can rename or replace.
      c.env.DB
        .prepare("INSERT INTO hall_periods (id, hall_id, name, start_min, end_min, price, special_price, position) VALUES (?, ?, 'اليوم كامل', 840, 0, 1, 1, 0)")
        .bind(uid(), id),
      audit(c.env, me, 'hall.create', id, name),
    ]);
    return c.json(ownerHall(await loadHall(c.env, id, true)));
  });

  app.patch('/api/admin/halls/:id', async (c) => {
    const me = admin(c);
    const hall = await loadHall(c.env, c.req.param('id'), true);
    const input = await body(c);
    const set: string[] = [];
    const binds: unknown[] = [];
    const put = (col: string, v: unknown) => (set.push(`${col} = ?`), binds.push(v));
    if (input.name !== undefined) put('name', str(input.name, 80) || fail(400, 'BAD_INPUT', 'اكتب اسم الصالة.'));
    if (input.area !== undefined) put('area', str(input.area, 60));
    if (input.address !== undefined) put('address', str(input.address, 160));
    if (input.cityId !== undefined) put('city_id', str(input.cityId, 40));
    if (input.audience !== undefined) put('audience', ['women', 'men', 'both'].includes(input.audience as string) ? input.audience : fail(400, 'BAD_INPUT', 'تصنيف غير معروف.'));
    if (input.featured !== undefined) put('featured', input.featured ? 1 : 0);
    if (input.plan !== undefined) put('plan', PLANS.includes(input.plan as string) ? input.plan : fail(400, 'BAD_INPUT', 'خطة غير معروفة.'));
    if (input.planUntil !== undefined) put('plan_until', input.planUntil === null || input.planUntil === '' ? null : isISO(input.planUntil) ? input.planUntil : fail(400, 'BAD_DATE', 'تاريخ غير صالح.'));
    if (input.planPrice !== undefined) put('plan_price', num(input.planPrice, 0, 1_000_000, 'قيمة الاشتراك'));
    if (input.commissionPct !== undefined) {
      const pct = Number(input.commissionPct);
      if (!(pct >= 0 && pct <= 50)) fail(400, 'BAD_INPUT', 'نسبة غير صالحة.');
      put('commission_pct', pct);
    }
    // What this hall may use. Anything left out stays as it was; a feature is allowed unless switched off.
    let features: string | undefined;
    if (input.features !== undefined) {
      const asked = (input.features ?? {}) as Record<string, unknown>;
      const now = allowedFeatures(hall.hall);
      features = JSON.stringify(Object.fromEntries(FEATURES.map((f) => [f, asked[f] === undefined ? now[f] : !!asked[f]])));
      put('features', features);
    }
    // Everything an owner may change, an admin may change on their behalf, in the
    // same transaction as the fields above: when any field is refused, none is saved.
    const adminOnly = set.length ? [c.env.DB.prepare(`UPDATE halls SET ${set.join(', ')} WHERE id = ?`).bind(...binds, hall.hall.id)] : [];
    await applyHallSettings(c.env, me, hall, input, adminOnly, features);
    return c.json(ownerHall(await loadHall(c.env, hall.hall.id, true)));
  });

  app.delete('/api/admin/halls/:id', async (c) => {
    const me = admin(c);
    const hall = await loadHall(c.env, c.req.param('id'));
    const used = await c.env.DB.prepare('SELECT 1 FROM bookings WHERE hall_id = ? LIMIT 1').bind(hall.hall.id).first();
    if (used) fail(409, 'HAS_BOOKINGS', 'لهذه الصالة حجوزات مسجّلة فلا تُحذف. أخفِها أو أوقف اشتراكها بدلاً من ذلك.');
    await c.env.DB.batch([c.env.DB.prepare('DELETE FROM halls WHERE id = ?').bind(hall.hall.id), audit(c.env, me, 'hall.delete', hall.hall.id, hall.hall.name)]);
    for (const p of hall.photos) await c.env.FILES.delete(p.file_key);
    return c.json({ ok: true });
  });

  /**
   * Invites an e-mail to manage a hall. An account that already has this
   * e-mail is linked at once; otherwise the first sign-in with it is.
   */
  app.post('/api/admin/halls/:id/invites', async (c) => {
    const me = admin(c);
    const hall = await loadHall(c.env, c.req.param('id'));
    const email = str((await body(c)).email, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail(400, 'BAD_EMAIL', 'اكتب بريداً إلكترونياً صحيحاً.');
    const now = Date.now();
    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
    if (existing) {
      await c.env.DB.batch([
        c.env.DB.prepare('INSERT OR IGNORE INTO hall_members (hall_id, user_id, created_at) VALUES (?, ?, ?)').bind(hall.hall.id, existing.id, now),
        c.env.DB
          .prepare('INSERT INTO notices (id, user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(uid(), existing.id, 'info', 'أصبحت مديراً لصالة', `تم ربط حسابك بـ ${hall.hall.name}. افتح «حسابي» لتجد إدارة الصالة.`, now),
        audit(c.env, me, 'hall.member.add', hall.hall.id, email),
      ]);
      await sendPush(c.env, [existing.id], { title: 'أصبحت مديراً لصالة', body: `تم ربط حسابك بـ ${hall.hall.name}.` });
      return c.json({ linked: true });
    }
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR REPLACE INTO hall_invites (hall_id, email, invited_by, created_at) VALUES (?, ?, ?, ?)').bind(hall.hall.id, email, me.id, now),
      audit(c.env, me, 'hall.invite', hall.hall.id, email),
    ]);
    return c.json({ invited: true });
  });

  app.delete('/api/admin/halls/:id/invites/:email', async (c) => {
    const me = admin(c);
    const email = decodeURIComponent(c.req.param('email')).toLowerCase();
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM hall_invites WHERE hall_id = ? AND email = ?').bind(c.req.param('id'), email),
      audit(c.env, me, 'hall.invite.remove', c.req.param('id'), email),
    ]);
    return c.json({ ok: true });
  });

  /** Makes an account the owner of a hall: this is how a customer becomes a hall owner. */
  app.post('/api/admin/halls/:id/members', async (c) => {
    const me = admin(c);
    const hall = await loadHall(c.env, c.req.param('id'));
    const userId = str((await body(c)).userId, 60);
    const user = await c.env.DB.prepare('SELECT id, name, provider FROM users WHERE id = ?').bind(userId).first<{ id: string; name: string; provider: string }>();
    if (!user) fail(404, 'NOT_FOUND', 'الحساب غير موجود.');
    // An employee's account is made and run by one hall's owner; an owner needs an account of their own.
    if (user!.provider === 'staff') fail(409, 'STAFF_ACCOUNT', 'هذا حساب موظف في صالة، لا يُجعل صاحب صالة. اربط حساب صاحب الصالة الشخصي.');
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR IGNORE INTO hall_members (hall_id, user_id, created_at) VALUES (?, ?, ?)').bind(hall.hall.id, userId, Date.now()),
      c.env.DB
        .prepare('INSERT INTO notices (id, user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(uid(), userId, 'info', 'أصبحت مديراً لصالة', `تم ربط حسابك بـ ${hall.hall.name}. افتح «حسابي» لتجد لوحة إدارة الصالة.`, Date.now()),
      audit(c.env, me, 'hall.member.add', hall.hall.id, userId),
    ]);
    await sendPush(c.env, [userId], { title: 'أصبحت مديراً لصالة', body: `تم ربط حسابك بـ ${hall.hall.name}.` });
    return c.json({ ok: true });
  });

  app.delete('/api/admin/halls/:id/members/:user', async (c) => {
    const me = admin(c);
    const hallId = c.req.param('id');
    const results = await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM hall_members WHERE hall_id = ? AND user_id = ?').bind(hallId, c.req.param('user')),
      audit(c.env, me, 'hall.member.remove', hallId, c.req.param('user')),
      ...ifUnstaffed(c.env, me, hallId),
    ]);
    // `hidden`: that was the last manager, so the hall was taken out of the customers' view.
    return c.json({ ok: true, hidden: results[3].meta.changes === 1 });
  });

  /* ───────────── bookings, contacts, history ───────────── */

  app.get('/api/admin/bookings', async (c) => {
    admin(c);
    const hall = str(c.req.query('hall'), 60);
    const status = str(c.req.query('status'), 20);
    const refund = c.req.query('refund') === '1';
    const offset = int(c.req.query('offset'), 0, 1_000_000, 0);
    const from = isISO(c.req.query('from')) ? (c.req.query('from') as string) : '';
    const to = isISO(c.req.query('to')) ? (c.req.query('to') as string) : '';
    // The booking's number, the customer's name or phone.
    const q = str(c.req.query('q'), 40);
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const digits = q.replace(/\D/g, '').replace(/^(00218|218|0)/, '');
    const phoneLike = digits.length >= 3 ? `%${digits}%` : '\u0000';
    const sort = c.req.query('sort') === 'date' ? 'b.date ASC, b.start_min ASC' : 'b.created_at DESC';
    const rows = await c.env.DB
      .prepare(
        `SELECT b.*, h.name AS hall_name FROM bookings b JOIN halls h ON h.id = b.hall_id
         WHERE (? = '' OR b.hall_id = ?) AND (? = '' OR b.status = ?) AND (? = 0 OR b.refund_due = 1)
           AND (? = '' OR b.date >= ?) AND (? = '' OR b.date <= ?)
           AND (? = '' OR b.code LIKE ? OR b.customer_name LIKE ? OR b.customer_phone LIKE ?)
         ORDER BY ${sort} LIMIT ? OFFSET ?`,
      )
      .bind(hall, hall, status, status, refund ? 1 : 0, from, from, to, to, q, like, like, phoneLike, PAGE + 1, offset)
      .all<Record<string, unknown>>();
    return c.json({
      bookings: rows.results.slice(0, PAGE).map((r) => ({ ...bookingOut(r as never), hallName: r.hall_name })),
      more: rows.results.length > PAGE,
    });
  });

  app.get('/api/admin/contacts', async (c) => {
    admin(c);
    const hall = str(c.req.query('hall'), 60);
    const rows = await c.env.DB
      .prepare(
        `SELECT e.id, e.kind, e.created_at, h.name AS hall_name, u.name, u.email, u.phone
         FROM contact_events e JOIN halls h ON h.id = e.hall_id LEFT JOIN users u ON u.id = e.user_id
         WHERE (? = '' OR e.hall_id = ?) ORDER BY e.created_at DESC LIMIT 200`,
      )
      .bind(hall, hall)
      .all<Record<string, unknown>>();
    return c.json(rows.results.map((r) => ({ id: r.id, kind: r.kind, at: r.created_at, hallName: r.hall_name, name: r.name ?? 'حساب محذوف', email: r.email, phone: r.phone })));
  });

  app.get('/api/admin/audit', async (c) => {
    admin(c);
    const rows = await c.env.DB
      .prepare(
        `SELECT a.id, a.action, a.target, a.detail, a.created_at, a.actor_id, a.actor_email, u.id AS user_id, u.name, u.email
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 200`,
      )
      .all<{ id: string; action: string; target: string; detail: string; created_at: number; actor_id: string | null; actor_email: string | null; user_id: string | null; name: string | null; email: string | null }>();
    return c.json(
      rows.results.map((r) => {
        // Three different things, never to be mistaken for one another: the system
        // itself, an account that still exists, and one that has since been deleted.
        const actor = r.actor_id === null ? 'system' : r.user_id ? 'account' : 'deleted';
        // The e-mail as it was when the row was written; a name is whatever its owner last typed.
        const email = r.actor_email ?? r.email;
        return {
          id: r.id,
          action: r.action,
          target: r.target,
          detail: r.detail,
          at: r.created_at,
          actor,
          email,
          name: r.name,
          // A hall's employee has no e-mail: their name, and the username they signed in with.
          by:
            actor === 'system'
              ? 'النظام'
              : actor === 'deleted'
                ? `حساب محذوف${email ? ` (${email})` : ''}`
                : email?.startsWith('@')
                  ? `${r.name ?? 'موظف'} (${email})`
                  : (email ?? r.name ?? ''),
        };
      }),
    );
  });
}
