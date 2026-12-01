import { body, member, saveImage, serveImage, type App } from './app';
import { exchangeGrant, finishGoogleFlow, hallIdsOf, publicUser, signIn, signOut, startGoogleFlow, verifyGoogleIdToken } from './auth';
import { bookingOut, cancelByCustomer, createBooking, getBooking, noticeHall, rate, submitReceipt } from './bookings';
import { blocksFor, dayOf, hasFree, liveBookings, loadHall, loadHalls, LOOKAHEAD_DAYS, nextFree, paymentOut, publicHall } from './halls';
import { addDays, ApiError, fail, isISO, localClock, phoneOf, str, uid, type ISO } from './util';

export function publicRoutes(app: App) {
  /** What a client needs to know before it can offer sign-in. */
  app.get('/api/config', (c) =>
    c.json({
      googleReady: !!c.env.GOOGLE_WEB_CLIENT_ID,
      devLogin: c.env.DEV_LOGIN === 'true',
    }),
  );

  /* ───────────── catalogue (no account needed) ───────────── */

  app.get('/api/cities', async (c) => {
    const rows = await c.env.DB.prepare('SELECT id, name, live FROM cities ORDER BY position').all<{ id: string; name: string; live: number }>();
    return c.json(rows.results.map((r) => ({ id: r.id, name: r.name, live: !!r.live })));
  });

  app.get('/api/halls', async (c) => {
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const city = str(c.req.query('city'), 40);
    const audience = str(c.req.query('audience'), 10);
    const text = str(c.req.query('q'), 60);
    const date = c.req.query('date');
    if (date !== undefined && !isISO(date)) fail(400, 'BAD_DATE', 'تاريخ غير صالح.');

    const where = ['published = 1', "plan != 'suspended'"];
    const binds: unknown[] = [];
    if (city) (where.push('city_id = ?'), binds.push(city));
    if (audience === 'women' || audience === 'men') (where.push("(audience = ? OR audience = 'both')"), binds.push(audience));
    let halls = await loadHalls(c.env, where.join(' AND '), binds);
    if (text) halls = halls.filter((b) => `${b.hall.name} ${b.hall.area}`.includes(text));

    const ids = halls.map((b) => b.hall.id);
    const until = addDays(today, LOOKAHEAD_DAYS);
    const end = date && date > until ? (date as ISO) : until;
    const [bookings, blocks] = await Promise.all([liveBookings(c.env, ids, today, end, now), blocksFor(c.env, ids, today, end)]);
    const out = halls.map((b) => ({
      ...publicHall(b),
      nextFree: nextFree(b, today, bookings, blocks),
      freeOnDate: date ? hasFree(dayOf(b, date as ISO, today, bookings, blocks)) : undefined,
    }));
    if (date) out.sort((a, b) => Number(b.freeOnDate) - Number(a.freeOnDate));
    return c.json(out);
  });

  app.get('/api/halls/:id', async (c) => {
    const b = await loadHall(c.env, c.req.param('id'));
    const u = c.get('user');
    if (!b.hall.published) {
      // Only its staff may preview a hidden hall.
      const allowed = u && (u.role === 'admin' || (await hallIdsOf(c.env, u.id)).includes(b.hall.id));
      if (!allowed) fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة.');
    }
    return c.json(publicHall(b));
  });

  app.get('/api/halls/:id/availability', async (c) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!isISO(from) || !isISO(to) || to < from || to > addDays(from, 100)) fail(400, 'BAD_RANGE', 'نطاق تواريخ غير صالح.');
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const b = await loadHall(c.env, c.req.param('id'));
    const [bookings, blocks] = await Promise.all([
      liveBookings(c.env, [b.hall.id], from as ISO, to as ISO, now),
      blocksFor(c.env, [b.hall.id], from as ISO, to as ISO),
    ]);
    const days = [];
    for (let d = from as ISO; d <= (to as ISO); d = addDays(d, 1)) days.push(dayOf(b, d, today, bookings, blocks));
    return c.json(days);
  });

  /** How many halls can still be booked on each of the given dates. */
  app.get('/api/free-counts', async (c) => {
    const dates = str(c.req.query('dates'), 400).split(',').filter(isISO).slice(0, 14).sort();
    if (dates.length === 0) return c.json({});
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const halls = await loadHalls(c.env, "published = 1 AND plan != 'suspended' AND city_id = ?", [str(c.req.query('city'), 40)]);
    const ids = halls.map((b) => b.hall.id);
    const [bookings, blocks] = await Promise.all([
      liveBookings(c.env, ids, dates[0], dates[dates.length - 1], now),
      blocksFor(c.env, ids, dates[0], dates[dates.length - 1]),
    ]);
    const out: Record<string, number> = {};
    for (const d of dates) out[d] = halls.filter((b) => hasFree(dayOf(b, d, today, bookings, blocks))).length;
    return c.json(out);
  });

  app.get('/files/halls/:hall/:file', (c) =>
    serveImage(c.env, `halls/${c.req.param('hall')}/${c.req.param('file')}`, 'public, max-age=31536000, immutable'),
  );

  /** First launch of an install, and every later launch: lets the dashboard count devices. */
  app.post('/api/devices', async (c) => {
    const b = await body(c);
    const installId = str(b.installId, 64);
    if (installId.length < 8) fail(400, 'BAD_INPUT', 'معرّف غير صالح.');
    const now = Date.now();
    const u = c.get('user');
    await c.env.DB
      .prepare(
        `INSERT INTO devices (install_id, platform, app_version, user_id, push_token, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (install_id) DO UPDATE SET platform = excluded.platform, app_version = excluded.app_version, last_seen = excluded.last_seen,
           user_id = COALESCE(excluded.user_id, devices.user_id), push_token = COALESCE(excluded.push_token, devices.push_token)`,
      )
      .bind(installId, str(b.platform, 20), str(b.appVersion, 20), u?.id ?? null, str(b.pushToken, 300) || null, now, now)
      .run();
    return c.json({ ok: true });
  });

  /* ───────────── sign-in ───────────── */

  app.post('/api/auth/google', async (c) => {
    const b = await body(c);
    const who = await verifyGoogleIdToken(str(b.idToken, 4000), c.env);
    const { token, user } = await signIn(c.env, 'google', who);
    return c.json({ token, user: publicUser(user, await hallIdsOf(c.env, user.id)) });
  });

  /*
   * Sign-in through the browser, in three steps (see auth.ts). It needs no
   * Google software on the phone and no client secret on the server.
   */
  app.get('/api/auth/google/start', async (c) => {
    const url = await startGoogleFlow(c.env, new URL(c.req.url).origin, str(c.req.query('challenge'), 64), str(c.req.query('return'), 200) || '/');
    return c.redirect(url, 302);
  });

  app.post('/api/auth/google/callback', async (c) => {
    const form = await c.req.parseBody();
    try {
      return c.redirect(await finishGoogleFlow(c.env, str(form.state, 80), str(form.id_token, 4000)), 303);
    } catch (e) {
      // This response is read by a person in a browser, not by the app.
      const message = e instanceof ApiError ? e.message : 'تعذّر إتمام تسجيل الدخول. ارجع للتطبيق وحاول من جديد.';
      return c.html(
        `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>فرحنا</title><body style="font-family:system-ui,sans-serif;background:#FAF7F2;color:#1F1A17;padding:40px 20px;text-align:center;line-height:1.9"><h1 style="font-size:20px">لم يكتمل تسجيل الدخول</h1><p>${message}</p></body></html>`,
        400,
      );
    }
  });

  app.post('/api/auth/exchange', async (c) => {
    const b = await body(c);
    const { token, user } = await exchangeGrant(c.env, str(b.code, 80), str(b.verifier, 200));
    return c.json({ token, user: publicUser(user, await hallIdsOf(c.env, user.id)) });
  });

  /** Development and automated tests only; the binding is absent in production. */
  app.post('/api/auth/dev', async (c) => {
    if (c.env.DEV_LOGIN !== 'true') fail(404, 'NOT_FOUND', 'المسار غير موجود.');
    const b = await body(c);
    const email = str(b.email, 120).toLowerCase();
    if (!email.includes('@')) fail(400, 'BAD_INPUT', 'بريد غير صالح.');
    const { token, user } = await signIn(c.env, 'dev', { sub: email, email, name: str(b.name, 80) || email.split('@')[0], picture: null });
    return c.json({ token, user: publicUser(user, await hallIdsOf(c.env, user.id)) });
  });

  app.post('/api/auth/logout', async (c) => {
    await signOut(c.req.raw, c.env);
    return c.json({ ok: true });
  });

  app.get('/api/me', async (c) => {
    const u = c.get('user');
    return c.json(u ? publicUser(u, await hallIdsOf(c.env, u.id)) : null);
  });

  app.patch('/api/me', async (c) => {
    const u = member(c);
    const b = await body(c);
    const name = b.name === undefined ? u.name : str(b.name, 80);
    if (name.length < 2) fail(400, 'BAD_NAME', 'الاسم قصير جداً.');
    let phone = u.phone;
    if (b.phone !== undefined) {
      phone = b.phone === '' || b.phone === null ? null : phoneOf(b.phone);
      if (b.phone && !phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    }
    await c.env.DB.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').bind(name, phone, u.id).run();
    return c.json(publicUser({ ...u, name, phone }, await hallIdsOf(c.env, u.id)));
  });

  /** Account deletion: personal data goes; confirmed bookings stay in the hall's ledger, detached. */
  app.delete('/api/me', async (c) => {
    const u = member(c);
    const db = c.env.DB;
    await db.batch([
      // Dates being held are released; a deposit already sent is flagged for return.
      db.prepare("UPDATE bookings SET refund_due = 1, status = 'cancelled', closed_by = 'customer', respond_by = NULL WHERE user_id = ? AND status = 'review'").bind(u.id),
      db.prepare("UPDATE bookings SET status = 'cancelled', closed_by = 'customer', expires_at = NULL WHERE user_id = ? AND status = 'tentative'").bind(u.id),
      db.prepare("DELETE FROM bookings WHERE user_id = ? AND status IN ('expired', 'rejected') AND refund_due = 0").bind(u.id),
      db.prepare("DELETE FROM bookings WHERE user_id = ? AND status = 'cancelled' AND refund_due = 0").bind(u.id),
      db.prepare('UPDATE bookings SET user_id = NULL WHERE user_id = ?').bind(u.id),
      db.prepare('UPDATE devices SET user_id = NULL, push_token = NULL WHERE user_id = ?').bind(u.id),
      db.prepare('DELETE FROM users WHERE id = ?').bind(u.id), // cascades: sessions, favourites, notices, memberships
    ]);
    return c.json({ ok: true });
  });

  /* ───────────── favourites and notices ───────────── */

  app.get('/api/favorites', async (c) => {
    const u = c.get('user');
    if (!u) return c.json([]);
    const rows = await c.env.DB.prepare('SELECT hall_id FROM favorites WHERE user_id = ? ORDER BY created_at DESC').bind(u.id).all<{ hall_id: string }>();
    return c.json(rows.results.map((r) => r.hall_id));
  });

  app.post('/api/favorites/:hall', async (c) => {
    const u = member(c);
    const hall = c.req.param('hall');
    const del = await c.env.DB.prepare('DELETE FROM favorites WHERE user_id = ? AND hall_id = ?').bind(u.id, hall).run();
    if (del.meta.changes === 0) {
      await loadHall(c.env, hall);
      await c.env.DB.prepare('INSERT INTO favorites (user_id, hall_id, created_at) VALUES (?, ?, ?)').bind(u.id, hall, Date.now()).run();
    }
    const rows = await c.env.DB.prepare('SELECT hall_id FROM favorites WHERE user_id = ? ORDER BY created_at DESC').bind(u.id).all<{ hall_id: string }>();
    return c.json(rows.results.map((r) => r.hall_id));
  });

  app.get('/api/notices', async (c) => {
    const u = c.get('user');
    if (!u) return c.json([]);
    const rows = await c.env.DB
      .prepare('SELECT id, kind, title, body, booking_id, read, created_at FROM notices WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
      .bind(u.id)
      .all<{ id: string; kind: string; title: string; body: string; booking_id: string | null; read: number; created_at: number }>();
    return c.json(rows.results.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, bookingId: n.booking_id, read: !!n.read, at: n.created_at })));
  });

  app.post('/api/notices/read', async (c) => {
    const u = member(c);
    await c.env.DB.prepare('UPDATE notices SET read = 1 WHERE user_id = ? AND read = 0').bind(u.id).run();
    return c.json({ ok: true });
  });

  /* ───────────── contacting a hall ───────────── */

  /**
   * The only way a customer gets a hall's number. Each use is recorded, because
   * the hall pays for the customers the app brings it.
   */
  app.post('/api/halls/:id/contact', async (c) => {
    const u = member(c);
    const b = await body(c);
    const kind = b.kind === 'call' || b.kind === 'whatsapp' ? b.kind : 'reveal';
    const hall = (await loadHall(c.env, c.req.param('id'))).hall;
    const now = Date.now();
    const recent = await c.env.DB
      .prepare('SELECT 1 AS seen FROM contact_events WHERE hall_id = ? AND user_id = ? AND created_at > ? LIMIT 1')
      .bind(hall.id, u.id, now - 86_400_000)
      .first();
    await c.env.DB
      .prepare('INSERT INTO contact_events (id, hall_id, user_id, kind, booking_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid(), hall.id, u.id, kind, str(b.bookingId, 60) || null, now)
      .run();
    // One notice a day per customer is enough to know who is calling.
    if (!recent) {
      await noticeHall(c.env, hall.id, 'زبون أظهر رقم الصالة', `${u.name || 'زبون'}${u.phone ? ` (${u.phone})` : ''} فتح رقم الصالة وقد يتصل بكم.`, null);
    }
    return c.json({ phone: hall.phone, whatsapp: hall.whatsapp });
  });

  /* ───────────── customer bookings ───────────── */

  app.post('/api/bookings', async (c) => c.json(bookingOut(await createBooking(c.env, member(c), await body(c)))));

  app.get('/api/bookings', async (c) => {
    const u = c.get('user');
    if (!u) return c.json([]);
    const rows = await c.env.DB.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY date').bind(u.id).all();
    return c.json(rows.results.map((r) => bookingOut(r as never)));
  });

  /** One booking, for its customer or the hall's staff, with where to send the deposit. */
  app.get('/api/bookings/:id', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    const staff = u.role === 'admin' || (await hallIdsOf(c.env, u.id)).includes(b.hall_id);
    if (b.user_id !== u.id && !staff) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
    const hall = await loadHall(c.env, b.hall_id, true);
    return c.json({ ...bookingOut(b), payments: hall.payments.map(paymentOut) });
  });

  app.post('/api/bookings/:id/receipt-image', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    if (b.user_id !== u.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
    if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن إرفاق إيصال لهذا الحجز.');
    return c.json({ key: await saveImage(c, `receipts/${b.id}`) });
  });

  app.get('/api/bookings/:id/receipt-image', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    const staff = u.role === 'admin' || (await hallIdsOf(c.env, u.id)).includes(b.hall_id);
    if ((b.user_id !== u.id && !staff) || !b.receipt_key) fail(404, 'NOT_FOUND', 'لا توجد صورة إيصال.');
    return serveImage(c.env, b.receipt_key!, 'private, max-age=600');
  });

  app.post('/api/bookings/:id/receipt', async (c) => c.json(bookingOut(await submitReceipt(c.env, member(c), c.req.param('id'), await body(c)))));
  app.post('/api/bookings/:id/cancel', async (c) => c.json(bookingOut(await cancelByCustomer(c.env, member(c), c.req.param('id')))));
  app.post('/api/bookings/:id/rate', async (c) => c.json(bookingOut(await rate(c.env, member(c), c.req.param('id'), (await body(c)).stars))));
}
