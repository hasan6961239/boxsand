import { VERSION } from './version';
import { body, member, readReceipt, serveImage, storeImage, type App, type Ctx } from './app';
import { matchesHall } from '../../src/data/search';
import { codesEnabled, sendCode, useCode } from './phonecodes';
import { sendPush } from './push';
import { phoneLoginOn, readSettings, themesOffOf } from './settings';
import { publicMenu } from './routes-food';
import { refusePhones } from './routes-owner';
import {
  allows,
  hallAccess,
  appleAudiences,
  attemptsLeft,
  checkPassword,
  clearAttempts,
  countAttempt,
  exchangeGrant,
  finishGoogleFlow,
  hashPassword,
  managesHall,
  meOut,
  openSession,
  publicUser,
  signIn,
  signOut,
  startGoogleFlow,
  validPassword,
  verifyAppleIdToken,
  verifyGoogleIdToken,
  type User,
} from './auth';
import {
  bookingFull,
  bookingsOut,
  leadOf,
  cancelByCustomer,
  createBooking,
  deleteAccount,
  getBooking,
  MAX_RECEIPT_UPLOADS,
  noticeHall,
  rate,
  receiptKey,
  submitReceipt,
  takesDeposits,
} from './bookings';
import {
  blocksFor,
  byHall,
  dayOf,
  hasFree,
  liveBookings,
  loadHall,
  loadHalls,
  LOOKAHEAD_DAYS,
  firstForCustomers,
  customerDay,
  hallFeatures,
  nextFree,
  OPEN_TO_CUSTOMERS,
  openToCustomers,
  paymentOut,
  publicHall,
  type HallBundle,
} from './halls';
import { addDays, ApiError, fail, isISO, localClock, phoneOf, str, uid, type ISO } from './util';

/** How many different halls one account may open the number of in a day. */
const MAX_HALLS_REVEALED_PER_DAY = 15;

/** A hall for someone allowed to look at it: customers when it is open to them, its staff and admins always. */
async function visibleHall(c: Ctx, id: string): Promise<HallBundle> {
  const b = await loadHall(c.env, id);
  if (!openToCustomers(b.hall, localClock(Date.now(), c.env.TIMEZONE).date) && !(await managesHall(c.env, c.get('user'), b.hall.id, 'any'))) fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة.');
  return b;
}

/** Sign-ups from one network address, and wrong passwords per number and per address, in 15 minutes. */
const MAX_SIGNUPS_PER_ADDRESS = 5;
const MAX_FAILED_PER_PHONE = 5;
const MAX_FAILED_PER_ADDRESS = 20;

/** Every way in by phone number, while the developers have it switched off: refused, for new accounts and old. */
async function phoneOpen(c: Ctx) {
  if (!phoneLoginOn(await readSettings(c.env).catch(() => null))) fail(403, 'PHONE_OFF', 'الدخول برقم الهاتف غير متاح الآن، وسيتوفر قريباً. ادخل بحسابك على Google.');
}

export function publicRoutes(app: App) {
  /** What a client needs to know before it can offer sign-in. */
  app.get('/api/config', async (c) => {
    // The developers' contacts are set from the dashboard; a failure here must not stop sign-in.
    const support = await readSettings(c.env).catch(() => null);
    return c.json({
      googleReady: !!c.env.GOOGLE_WEB_CLIENT_ID,
      devLogin: c.env.DEV_LOGIN === 'true',
      phoneLogin: phoneLoginOn(support),
      phoneCodes: codesEnabled(c.env),
      appleReady: appleAudiences(c.env).length > 0,
      support: support ? { whatsapp: support.supportWhatsapp, phone: support.supportPhone, email: support.supportEmail } : null,
      // The looks the developers switched off for everyone (the web pages and the app hide them).
      themesOff: themesOffOf(support),
      version: VERSION,
    });
  });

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

    const where = [OPEN_TO_CUSTOMERS];
    const binds: unknown[] = [today];
    if (city) (where.push('city_id = ?'), binds.push(city));
    if (audience === 'women' || audience === 'men') (where.push("(audience = ? OR audience = 'both')"), binds.push(audience));
    let halls = await loadHalls(c.env, where.join(' AND '), binds);
    // The app's own matching rules: Arabic spelled any common way, every word somewhere in name, area or address.
    if (text) halls = halls.filter((b) => matchesHall(b.hall, text));

    const ids = halls.map((b) => b.hall.id);
    const until = addDays(today, LOOKAHEAD_DAYS + 1);
    const end = date && date > until ? (date as ISO) : until;
    const [bookings, blocks] = await Promise.all([liveBookings(c.env, ids, today, end, now), blocksFor(c.env, ids, today, end)]);
    const bookingsOf = byHall(bookings);
    const blocksOf = byHall(blocks);
    const first = firstForCustomers(today);
    const out = halls.map((b) => {
      const mine = bookingsOf(b.hall.id);
      const closed = blocksOf(b.hall.id);
      return {
        ...publicHall(b),
        // Not told for a hall that keeps its taken days to itself.
        nextFree: hallFeatures(b.hall).hideDays ? null : nextFree(b, first, mine, closed),
        freeOnDate: date ? hasFree(customerDay(b, date as ISO, first, mine, closed)) : undefined,
      };
    });
    if (date) out.sort((a, b) => Number(b.freeOnDate) - Number(a.freeOnDate));
    return c.json(out);
  });

  // The page itself, with the dishes the hall chose to show (not in the lists, which do not need them).
  app.get('/api/halls/:id', async (c) => {
    const b = await visibleHall(c, c.req.param('id'));
    return c.json({ ...publicHall(b), menu: await publicMenu(c.env, b) });
  });

  app.get('/api/halls/:id/availability', async (c) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!isISO(from) || !isISO(to) || to < from || to > addDays(from, 100)) fail(400, 'BAD_RANGE', 'نطاق تواريخ غير صالح.');
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const b = await visibleHall(c, c.req.param('id'));
    const [bookings, blocks] = await Promise.all([
      liveBookings(c.env, [b.hall.id], from as ISO, to as ISO, now),
      blocksFor(c.env, [b.hall.id], from as ISO, to as ISO),
    ]);
    // Customers book until the day before; the hall itself may still fill today.
    const staff = await managesHall(c.env, c.get('user'), b.hall.id, 'any');
    const first = staff ? today : firstForCustomers(today);
    const seen = staff ? dayOf : customerDay;
    const days = [];
    for (let d = from as ISO; d <= (to as ISO); d = addDays(d, 1)) days.push(seen(b, d, first, bookings, blocks));
    return c.json(days);
  });

  /** How many halls can still be booked on each of the given dates. */
  app.get('/api/free-counts', async (c) => {
    const dates = str(c.req.query('dates'), 400).split(',').filter(isISO).slice(0, 14).sort();
    if (dates.length === 0) return c.json({});
    const now = Date.now();
    const today = localClock(now, c.env.TIMEZONE).date;
    const halls = await loadHalls(c.env, `${OPEN_TO_CUSTOMERS} AND city_id = ?`, [today, str(c.req.query('city'), 40)]);
    const ids = halls.map((b) => b.hall.id);
    const [bookings, blocks] = await Promise.all([
      liveBookings(c.env, ids, dates[0], dates[dates.length - 1], now),
      blocksFor(c.env, ids, dates[0], dates[dates.length - 1]),
    ]);
    const bookingsOf = byHall(bookings);
    const blocksOf = byHall(blocks);
    const out: Record<string, number> = {};
    for (const d of dates) out[d] = halls.filter((b) => hasFree(customerDay(b, d, firstForCustomers(today), bookingsOf(b.hall.id), blocksOf(b.hall.id)))).length;
    return c.json(out);
  });

  app.get('/files/halls/:hall/:file', (c) =>
    serveImage(c.env, `halls/${c.req.param('hall')}/${c.req.param('file')}`, 'public, max-age=31536000, immutable'),
  );

  /**
   * First launch of an install, and every later launch: lets the dashboard
   * count devices. With a session it also ties the phone to that session, which
   * is what lets the account's notifications reach it (see sendPush). Without
   * one, whoever knows an install's name can do no more than say it was seen:
   * the account, the session and the notification address are left as they are.
   */
  app.post('/api/devices', async (c) => {
    const b = await body(c);
    const installId = str(b.installId, 64);
    if (installId.length < 8) fail(400, 'BAD_INPUT', 'معرّف غير صالح.');
    const now = Date.now();
    const u = c.get('user');
    await c.env.DB
      .prepare(
        `INSERT INTO devices (install_id, platform, app_version, user_id, session_hash, push_token, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (install_id) DO UPDATE SET platform = excluded.platform, app_version = excluded.app_version, last_seen = excluded.last_seen,
           user_id = COALESCE(excluded.user_id, devices.user_id), session_hash = COALESCE(excluded.session_hash, devices.session_hash),
           push_token = COALESCE(excluded.push_token, devices.push_token)`,
      )
      .bind(installId, str(b.platform, 20), str(b.appVersion, 20), u?.id ?? null, u ? c.get('session') : null, u ? str(b.pushToken, 300) || null : null, now, now)
      .run();
    return c.json({ ok: true });
  });

  /**
   * A trial notification to the phones of whoever asks, and to nobody else's:
   * how someone finds out that theirs arrive before a real booking depends on it.
   */
  app.post('/api/devices/test', async (c) => {
    const u = member(c);
    const b = await body(c);
    const key = `push-test:${u.id}`;
    if (!(await attemptsLeft(c.env, key, 10))) fail(429, 'TOO_MANY', 'أرسلت إشعارات تجريبية كثيرة. انتظر ربع ساعة ثم حاول من جديد.');
    await countAttempt(c.env, key).run();
    const sent = await sendPush(c.env, [u.id], { title: 'إشعار تجريبي', body: 'وصل الإشعار، وستصلك تحديثات الحجوزات بالطريقة نفسها.', ring: b.ring === true });
    return c.json({ sent });
  });

  /* ───────────── sign-in ───────────── */

  app.post('/api/auth/google', async (c) => {
    const b = await body(c);
    const who = await verifyGoogleIdToken(str(b.idToken, 4000), c.env);
    const { token, user } = await signIn(c.env, 'google', who);
    return c.json({ token, user: await meOut(c.env, user) });
  });

  /*
   * Sign-in through the browser, in three steps (see auth.ts). It needs no
   * Google software on the phone and no client secret on the server.
   */
  app.get('/api/auth/google/start', async (c) => {
    // `return` is passed on untouched (not even trimmed): it has to BE one of the two allowed targets.
    const url = await startGoogleFlow(c.env, new URL(c.req.url).origin, str(c.req.query('challenge'), 64), c.req.query('return') || '/');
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
        `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>صالتي</title><body style="font-family:system-ui,sans-serif;background:#FAF7F2;color:#1F1A17;padding:40px 20px;text-align:center;line-height:1.9"><h1 style="font-size:20px">لم يكتمل تسجيل الدخول</h1><p>${message}</p></body></html>`,
        400,
      );
    }
  });

  app.post('/api/auth/exchange', async (c) => {
    const b = await body(c);
    const { token, user } = await exchangeGrant(c.env, str(b.code, 80), str(b.verifier, 200));
    return c.json({ token, user: await meOut(c.env, user) });
  });

  /**
   * Sign in with Apple, from the iPhone app. Apple gives the person's name to the
   * app on the first sign-in only, so the app sends it along; it names a new account.
   */
  app.post('/api/auth/apple', async (c) => {
    const b = await body(c);
    const who = await verifyAppleIdToken(str(b.idToken, 4000), c.env, str(b.nonce, 200));
    const name = str(b.name, 80).replace(/\s+/g, ' ');
    const { token, user } = await signIn(c.env, 'apple', { ...who, name: name || 'مستخدم Apple' });
    return c.json({ token, user: await meOut(c.env, user) });
  });

  /*
   * A Libyan phone number and a password. The number is not confirmed by a code
   * yet (texts and WhatsApp codes cost money per message); failed attempts are
   * counted per number and per network address so passwords cannot be guessed.
   */
  /** A verification code by SMS, to make an account or to replace a forgotten password. */
  app.post('/api/auth/phone/code', async (c) => {
    await phoneOpen(c);
    if (!codesEnabled(c.env)) fail(404, 'NO_CODES', 'رسائل التحقق غير مفعّلة.');
    const b = await body(c);
    const phone = phoneOf(b.phone);
    if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    const purpose = b.purpose === 'reset' ? 'reset' : 'register';
    const exists = await c.env.DB.prepare("SELECT 1 AS x FROM users WHERE provider = 'phone' AND provider_sub = ?").bind(phone).first();
    if (purpose === 'register' && exists) fail(409, 'PHONE_TAKEN', 'هذا الرقم مسجّل من قبل. سجّل دخولك، أو اختر «نسيت كلمة السر».');
    if (purpose === 'reset' && !exists) fail(404, 'NO_ACCOUNT', 'لا يوجد حساب بهذا الرقم. أنشئ حساباً جديداً.');
    return c.json(await sendCode(c.env, phone!, purpose, c.req.header('cf-connecting-ip') ?? 'unknown'));
  });

  /** A forgotten password: the code sent to the number, then a new password. Every other session ends. */
  app.post('/api/auth/phone/reset', async (c) => {
    await phoneOpen(c);
    if (!codesEnabled(c.env)) fail(404, 'NO_CODES', 'رسائل التحقق غير مفعّلة. تواصل مع الدعم لتغيير كلمة السر.');
    const b = await body(c);
    const phone = phoneOf(b.phone);
    if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    const password = typeof b.password === 'string' ? b.password : '';
    validPassword(password);
    const found = await c.env.DB.prepare("SELECT * FROM users WHERE provider = 'phone' AND provider_sub = ?").bind(phone).first<User>();
    if (!found) fail(404, 'NO_ACCOUNT', 'لا يوجد حساب بهذا الرقم.');
    await useCode(c.env, phone!, 'reset', b.code);
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, password), found!.id),
      c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(found!.id),
      c.env.DB.prepare('UPDATE devices SET user_id = NULL, session_hash = NULL WHERE user_id = ?').bind(found!.id),
      clearAttempts(c.env, `login:${phone}`),
    ]);
    const { token, user } = await openSession(c.env, found!);
    return c.json({ token, user: await meOut(c.env, user) });
  });

  app.post('/api/auth/phone/register', async (c) => {
    await phoneOpen(c);
    const b = await body(c);
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    if (!(await attemptsLeft(c.env, `register:${ip}`, MAX_SIGNUPS_PER_ADDRESS))) {
      fail(429, 'TOO_MANY', 'حاولت إنشاء حسابات كثيرة في وقت قصير. حاول بعد ربع ساعة.');
    }
    const name = str(b.name, 80).replace(/\s+/g, ' ');
    if (name.length < 5 || name.split(' ').length < 2) fail(400, 'BAD_NAME', 'اكتب اسمك الكامل (الاسم واللقب).');
    const phone = phoneOf(b.phone);
    if (!phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    const password = typeof b.password === 'string' ? b.password : '';
    validPassword(password);
    refusePhones({ name });
    // With codes on, the number must be shown to be the person's own first.
    if (codesEnabled(c.env)) {
      const taken = await c.env.DB.prepare("SELECT 1 AS x FROM users WHERE provider = 'phone' AND provider_sub = ?").bind(phone).first();
      if (taken) fail(409, 'PHONE_TAKEN', 'هذا الرقم مسجّل من قبل. سجّل دخولك بكلمة السر، أو اختر «نسيت كلمة السر».');
      await useCode(c.env, phone!, 'register', b.code);
    }
    const now = Date.now();
    await countAttempt(c.env, `register:${ip}`).run();
    const made = await c.env.DB
      .prepare(
        `INSERT INTO users (id, email, name, phone, provider, provider_sub, password_hash, created_at, last_seen_at)
         VALUES (?, NULL, ?, ?, 'phone', ?, ?, ?, ?) ON CONFLICT (provider, provider_sub) DO NOTHING RETURNING *`,
      )
      .bind(uid(), name, phone, phone, await hashPassword(c.env, password), now, now)
      .first<User>();
    if (!made) fail(409, 'PHONE_TAKEN', 'هذا الرقم مسجّل من قبل. سجّل دخولك بكلمة السر، أو تواصل مع الدعم إن نسيتها.');
    const { token, user } = await openSession(c.env, made!);
    return c.json({ token, user: publicUser(user, []) });
  });

  app.post('/api/auth/phone/login', async (c) => {
    await phoneOpen(c);
    const b = await body(c);
    const phone = phoneOf(b.phone);
    const password = typeof b.password === 'string' ? b.password.slice(0, 100) : '';
    if (!phone || !password) fail(400, 'BAD_LOGIN', 'اكتب رقم الهاتف وكلمة السر.');
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    const byPhone = `login:${phone}`;
    const byAddress = `login-ip:${ip}`;
    const [phoneOk, addressOk] = await Promise.all([attemptsLeft(c.env, byPhone, MAX_FAILED_PER_PHONE), attemptsLeft(c.env, byAddress, MAX_FAILED_PER_ADDRESS)]);
    if (!phoneOk || !addressOk) fail(429, 'TOO_MANY', 'محاولات دخول خاطئة كثيرة. انتظر ربع ساعة ثم حاول من جديد.');
    const found = await c.env.DB.prepare("SELECT * FROM users WHERE provider = 'phone' AND provider_sub = ?").bind(phone).first<User>();
    const check = await checkPassword(c.env, password, found?.password_hash);
    if (!found || !check.ok) {
      await c.env.DB.batch([countAttempt(c.env, byPhone), countAttempt(c.env, byAddress)]);
      fail(401, 'BAD_LOGIN', 'رقم الهاتف أو كلمة السر غير صحيحة.');
    }
    const after: D1PreparedStatement[] = [clearAttempts(c.env, byPhone)];
    // A password stored with fewer rounds than today's is stored again, now that it is known.
    if (check.stale) after.push(c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, password), found!.id));
    await c.env.DB.batch(after);
    const { token, user } = await openSession(c.env, found!);
    return c.json({ token, user: await meOut(c.env, user) });
  });

  /** Development and automated tests only; the binding is absent in production. */
  app.post('/api/auth/dev', async (c) => {
    if (c.env.DEV_LOGIN !== 'true') fail(404, 'NOT_FOUND', 'المسار غير موجود.');
    const b = await body(c);
    const email = str(b.email, 120).toLowerCase();
    if (!email.includes('@')) fail(400, 'BAD_INPUT', 'بريد غير صالح.');
    const { token, user } = await signIn(c.env, 'dev', { sub: email, email, name: str(b.name, 80) || email.split('@')[0], picture: null });
    return c.json({ token, user: await meOut(c.env, user) });
  });

  app.post('/api/auth/logout', async (c) => {
    await signOut(c.req.raw, c.env);
    return c.json({ ok: true });
  });

  app.get('/api/me', async (c) => {
    const u = c.get('user');
    return c.json(u ? await meOut(c.env, u) : null);
  });

  /** A phone account changes its password; its other sessions (other phones) are signed out. */
  app.post('/api/me/password', async (c) => {
    const u = member(c);
    if (u.provider !== 'phone' && u.provider !== 'staff') fail(400, 'NOT_PHONE', 'هذا الحساب يدخل عبر Google أو Apple، فلا كلمة سر له في التطبيق.');
    const b = await body(c);
    const current = typeof b.current === 'string' ? b.current.slice(0, 100) : '';
    const next = typeof b.next === 'string' ? b.next : '';
    const key = `password:${u.id}`;
    if (!(await attemptsLeft(c.env, key, MAX_FAILED_PER_PHONE))) fail(429, 'TOO_MANY', 'محاولات خاطئة كثيرة. انتظر ربع ساعة ثم حاول من جديد.');
    const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(u.id).first<{ password_hash: string | null }>();
    if (!(await checkPassword(c.env, current, row?.password_hash)).ok) {
      await countAttempt(c.env, key).run();
      fail(401, 'BAD_PASSWORD', 'كلمة السر الحالية غير صحيحة.');
    }
    validPassword(next);
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(c.env, next), u.id),
      c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(u.id, c.get('session')),
      clearAttempts(c.env, key),
    ]);
    return c.json({ ok: true });
  });

  app.patch('/api/me', async (c) => {
    const u = member(c);
    const b = await body(c);
    // An employee's name and number are kept by the hall's owner, with the rest of the employee's record.
    if (u.provider === 'staff') fail(400, 'STAFF_ACCOUNT', 'بيانات حساب الموظف يعدّلها صاحب الصالة.');
    const name = b.name === undefined ? u.name : str(b.name, 80);
    if (name.length < 2) fail(400, 'BAD_NAME', 'الاسم قصير جداً.');
    let phone = u.phone;
    // A phone account's number is how it signs in; it does not change from here.
    if (b.phone !== undefined && u.provider === 'phone' && phoneOf(b.phone) !== u.phone) {
      fail(400, 'PHONE_IS_LOGIN', 'رقم الهاتف هو ما تدخل به لهذا الحساب، فلا يُغيَّر من هنا. لتغييره تواصل مع الدعم.');
    }
    if (b.phone !== undefined && u.provider !== 'phone') {
      phone = b.phone === '' || b.phone === null ? null : phoneOf(b.phone);
      if (b.phone && !phone) fail(400, 'BAD_PHONE', 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.');
    }
    await c.env.DB.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').bind(name, phone, u.id).run();
    return c.json(await meOut(c.env, { ...u, name, phone }));
  });

  app.delete('/api/me', async (c) => {
    await deleteAccount(c.env, member(c));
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
    // Taking a hall off the list always works; adding one needs a hall the caller may see.
    const del = await c.env.DB.prepare('DELETE FROM favorites WHERE user_id = ? AND hall_id = ?').bind(u.id, hall).run();
    if (del.meta.changes === 0) {
      await visibleHall(c, hall);
      await c.env.DB.prepare('INSERT INTO favorites (user_id, hall_id, created_at) VALUES (?, ?, ?)').bind(u.id, hall, Date.now()).run();
    }
    const rows = await c.env.DB.prepare('SELECT hall_id FROM favorites WHERE user_id = ? ORDER BY created_at DESC').bind(u.id).all<{ hall_id: string }>();
    return c.json(rows.results.map((r) => r.hall_id));
  });

  app.get('/api/notices', async (c) => {
    const u = c.get('user');
    if (!u) return c.json([]);
    const rows = await c.env.DB
      .prepare('SELECT id, kind, title, body, booking_id, request_id, read, created_at FROM notices WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
      .bind(u.id)
      .all<{ id: string; kind: string; title: string; body: string; booking_id: string | null; request_id: string | null; read: number; created_at: number }>();
    return c.json(rows.results.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, bookingId: n.booking_id, requestId: n.request_id, read: !!n.read, at: n.created_at })));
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
    const db = c.env.DB;
    // A hall customers cannot see gives its number only to those already dealing with it.
    if (!openToCustomers(hall, localClock(Date.now(), c.env.TIMEZONE).date) && !(await managesHall(c.env, u, hall.id, 'any'))) {
      const mine = await db.prepare('SELECT 1 AS ok FROM bookings WHERE hall_id = ? AND user_id = ? LIMIT 1').bind(hall.id, u.id).first();
      if (!mine) fail(404, 'NOT_FOUND', 'هذه الصالة غير موجودة.');
    }
    const now = Date.now();
    const dayAgo = now - 86_400_000;
    // The log is what shows a hall the customers the app brought it, so it is
    // kept honest in one transaction: one row per account, hall and kind in an
    // hour, a booking id only if it is the caller's own at this hall, and a new
    // hall only while the account has opened fewer than the day's limit.
    const [before, added] = await db.batch([
      db.prepare('SELECT COUNT(*) AS n FROM contact_events WHERE user_id = ? AND hall_id = ? AND created_at > ?').bind(u.id, hall.id, dayAgo),
      db
        .prepare(
          `INSERT INTO contact_events (id, hall_id, user_id, kind, booking_id, created_at)
           SELECT ?1, ?2, ?3, ?4, (SELECT id FROM bookings WHERE id = ?5 AND user_id = ?3 AND hall_id = ?2), ?6
           WHERE NOT EXISTS (SELECT 1 FROM contact_events WHERE user_id = ?3 AND hall_id = ?2 AND kind = ?4 AND created_at > ?7)
             AND (EXISTS (SELECT 1 FROM contact_events WHERE user_id = ?3 AND hall_id = ?2 AND created_at > ?8)
                  OR (SELECT COUNT(DISTINCT hall_id) FROM contact_events WHERE user_id = ?3 AND created_at > ?8) < ?9)`,
        )
        .bind(uid(), hall.id, u.id, kind, str(b.bookingId, 60), now, now - 3_600_000, dayAgo, MAX_HALLS_REVEALED_PER_DAY),
    ]);
    const seenToday = (before.results[0] as { n: number }).n > 0;
    // Nothing recorded and nothing there from earlier: the day's limit stopped it.
    if (!seenToday && added.meta.changes !== 1) {
      fail(429, 'TOO_MANY', `فتحت أرقام ${MAX_HALLS_REVEALED_PER_DAY} صالة خلال يوم واحد، وهو الحد الأقصى. حاول غداً.`);
    }
    // One notice a day per customer is enough to know who is calling.
    if (!seenToday) {
      await noticeHall(c.env, hall.id, 'زبون أظهر رقم الصالة', `${u.name || 'زبون'}${u.phone ? ` (${u.phone})` : ''} فتح رقم الصالة وقد يتصل بكم.`, null);
    }
    return c.json({ phone: hall.phone, whatsapp: hall.whatsapp });
  });

  /* ───────────── customer bookings ───────────── */

  app.post('/api/bookings', async (c) => c.json(await bookingFull(c.env, await createBooking(c.env, member(c), await body(c)))));

  app.get('/api/bookings', async (c) => {
    const u = c.get('user');
    if (!u) return c.json([]);
    // A booking of several days is listed once, by its first day, with all its days.
    const rows = await c.env.DB.prepare('SELECT * FROM bookings WHERE user_id = ? AND (group_id IS NULL OR group_id = id) ORDER BY date').bind(u.id).all();
    return c.json(await bookingsOut(c.env, rows.results as never));
  });

  /** One booking, for its customer or the hall's staff, with where to send the deposit. */
  app.get('/api/bookings/:id', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    const access = await hallAccess(c.env, u, b.hall_id);
    const staff = allows(access, 'bookings');
    if (b.user_id !== u.id && !staff) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
    const hall = await loadHall(c.env, b.hall_id, true);
    // A customer still holding an unpaid date is shown no account to pay into
    // while the hall cannot take deposits; the receipt would be refused anyway.
    const closed = !staff && b.status === 'tentative' && !(await takesDeposits(c.env, hall.hall));
    return c.json({ ...(await bookingFull(c.env, b, b.user_id === u.id || allows(access, 'accounts'))), payments: closed ? [] : hall.payments.map(paymentOut) });
  });

  app.post('/api/bookings/:id/receipt-image', async (c) => {
    const u = member(c);
    const asked = await getBooking(c.env, c.req.param('id'));
    if (asked.user_id !== u.id) fail(404, 'NOT_FOUND', 'لم نعثر على هذا الحجز.');
    // One receipt for every day of a booking, kept with its first day.
    const b = await leadOf(c.env, asked);
    if (b.status !== 'tentative' && b.status !== 'review') fail(409, 'STATE', 'لا يمكن إرفاق إيصال لهذا الحجز.');
    const tooMany = () => fail(429, 'TOO_MANY', `رُفع ملف إيصال هذا الحجز ${MAX_RECEIPT_UPLOADS} مرات، وهو الحد الأقصى. أرسل رقم الحوالة، أو تواصل مع الصالة.`);
    if (b.receipt_uploads >= MAX_RECEIPT_UPLOADS) tooMany();
    const image = await readReceipt(c);
    // Counted before it is stored: every upload is a write against a small daily quota that all halls share.
    // The one object per booking is about to become this file, so its type is this file's.
    const counted = await c.env.DB
      .prepare("UPDATE bookings SET receipt_uploads = receipt_uploads + 1, receipt_file = ? WHERE id = ? AND receipt_uploads < ? AND status IN ('tentative', 'review')")
      .bind(image.type, b.id, MAX_RECEIPT_UPLOADS)
      .run();
    if (counted.meta.changes !== 1) tooMany();
    // One object per booking: a new file replaces the old one instead of piling up.
    await storeImage(c.env, receiptKey(b.id), image);
    return c.json({ key: receiptKey(b.id) });
  });

  /** The client may add ?v=<time of the receipt> so a replaced photo is fetched afresh; the server has no use for it. */
  app.get('/api/bookings/:id/receipt-image', async (c) => {
    const u = member(c);
    const b = await getBooking(c.env, c.req.param('id'));
    if ((b.user_id !== u.id && !(await managesHall(c.env, u, b.hall_id, 'bookings'))) || !b.receipt_key) fail(404, 'NOT_FOUND', 'لا يوجد ملف إيصال.');
    // For the person who asked only: never to be kept by a cache that others share.
    return serveImage(c.env, b.receipt_key!, 'private, max-age=600');
  });

  app.post('/api/bookings/:id/receipt', async (c) => c.json(await bookingFull(c.env, await submitReceipt(c.env, member(c), c.req.param('id'), await body(c)))));
  app.post('/api/bookings/:id/cancel', async (c) => c.json(await bookingFull(c.env, await cancelByCustomer(c.env, member(c), c.req.param('id')))));
  app.post('/api/bookings/:id/rate', async (c) => c.json(await bookingFull(c.env, await rate(c.env, member(c), c.req.param('id'), (await body(c)).stars))));
}
