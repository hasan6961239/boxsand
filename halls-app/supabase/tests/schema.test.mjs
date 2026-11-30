// Runs the migration on an in-process Postgres (PGlite) and checks the rules
// the app depends on. Supabase's auth schema and roles are stubbed below the
// way Supabase defines them (auth.uid() / auth.jwt() read request.jwt.claims).
//
//   npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const migration = readFileSync(join(here, '../migrations/0001_init.sql'), 'utf8');

const db = new PGlite();
let passed = 0;
const failures = [];

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const C = '00000000-0000-0000-0000-00000000000c';
const OWNER = '00000000-0000-0000-0000-0000000000f1';
const OTHER_OWNER = '00000000-0000-0000-0000-0000000000f2';
const ADMIN = '00000000-0000-0000-0000-0000000000ad';

/** Run SQL as a signed-in user (or as anon when `user` is null). */
async function as(user, sql, params = []) {
  const claims = user ? { sub: user.id, email: user.email, is_anonymous: !!user.anonymous, role: 'authenticated' } : {};
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]);
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

async function rejects(promise, expected) {
  try {
    await promise;
  } catch (e) {
    if (!String(e.message).includes(expected)) throw new Error(`expected error "${expected}", got "${e.message}"`);
    return;
  }
  throw new Error(`expected error "${expected}", but the call succeeded`);
}

const eq = (actual, expected, what = 'value') => {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

/** Next date (from tomorrow + offset) that falls on the given weekday, as YYYY-MM-DD. */
function nextDow(dow, offset = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 2 + offset);
  while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ── Supabase stand-ins ──
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);

await db.exec(migration);

const users = {
  a: { id: A, email: 'a@example.com' },
  b: { id: B, email: 'b@example.com' },
  c: { id: C, email: 'c@example.com' },
  owner: { id: OWNER, email: 'owner@example.com' },
  otherOwner: { id: OTHER_OWNER, email: 'other@example.com' },
  admin: { id: ADMIN, email: 'admin@example.com' },
  guest: { id: '00000000-0000-0000-0000-0000000000e0', email: '', anonymous: true },
};
for (const u of Object.values(users)) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{"full_name":"Test"}')`, [u.id, u.email]);
}
await db.query(`update public.profiles set is_admin = true where id = $1`, [ADMIN]);

const hall = (
  await db.query(
    `insert into public.halls (city_id, name, area, audience, capacity, deposit, hold_hours, phone, published)
     values ('misrata', 'صالة الاختبار', 'وسط المدينة', 'women', 400, 1000, 48, '0910000001', true) returning id`,
  )
).rows[0].id;
const hall2 = (
  await db.query(
    `insert into public.halls (city_id, name, area, audience, capacity, deposit, phone, published)
     values ('misrata', 'صالة أخرى', 'الرملة', 'men', 300, 500, '0920000002', true) returning id`,
  )
).rows[0].id;
const slot = (
  await db.query(
    `insert into public.hall_slots (hall_id, label, starts, ends, price, weekend_price)
     values ($1, 'مسائي', '18:00', '23:59', 5500, 6500) returning id`,
    [hall],
  )
).rows[0].id;
const slot2 = (
  await db.query(
    `insert into public.hall_slots (hall_id, label, starts, ends, price, weekend_price)
     values ($1, 'مسائي', '18:00', '23:59', 4000, 5000) returning id`,
    [hall2],
  )
).rows[0].id;
await db.query(`insert into public.hall_payment_methods (hall_id, kind, provider, holder, number) values ($1, 'bank', 'مصرف', 'الصالة', '000-1')`, [hall]);
await db.query(`insert into public.hall_members (hall_id, email) values ($1, 'owner@example.com'), ($2, 'other@example.com')`, [hall, hall2]);

const thu = nextDow(4);
const mon = nextDow(1);
const tue = nextDow(2);
const wed = nextDow(3);
const book = (u, date, h = hall, s = slot) =>
  as(u, `select * from public.create_booking($1, $2, $3, 'عرس', 300, 'اسم الزبون', '0912345678')`, [h, s, date]);

console.log('\nBooking rules');
let bookingA;
await check('a member can place a tentative booking with a hold deadline', async () => {
  bookingA = (await book(users.a, thu)).rows[0];
  eq(bookingA.status, 'tentative', 'status');
  if (!bookingA.expires_at) throw new Error('no expires_at');
});
await check('the price comes from the server: Thursday uses the weekend price', async () => {
  eq(bookingA.price, 6500, 'price');
  eq(bookingA.deposit, 1000, 'deposit');
});
await check('a weekday uses the weekday price', async () => {
  const r = (await book(users.b, mon)).rows[0];
  eq(r.price, 5500, 'price');
});
await check('a second booking for the same slot is refused (no double booking)', async () => {
  await rejects(book(users.b, thu), 'SLOT_TAKEN');
});
await check('a guest (anonymous session) cannot book', async () => {
  await rejects(book(users.guest, tue), 'AUTH');
});
await check('a signed-out visitor cannot call create_booking at all', async () => {
  await rejects(book(null, tue), 'permission denied');
});
await check('booking in the past is refused', async () => {
  await rejects(book(users.b, '2020-01-01'), 'PAST');
});
await check('a bad phone number is refused', async () => {
  await rejects(as(users.b, `select public.create_booking($1, $2, $3, 'عرس', 10, 'اسم', '12345')`, [hall, slot, tue]), 'BAD_CONTACT');
});
await check('one account cannot hold more than two unpaid dates', async () => {
  await book(users.c, tue);
  await book(users.c, wed);
  await rejects(book(users.c, nextDow(6)), 'TOO_MANY_HOLDS');
});

console.log('\nPrivacy');
await check("a customer sees their own booking and nobody else's", async () => {
  eq((await as(users.a, 'select id from public.bookings')).rows.length, 1, "A's rows");
  const b = await as(users.b, 'select customer_name from public.bookings where date = $1', [thu]);
  eq(b.rows.length, 0, "B reading A's booking");
});
await check('a signed-out visitor sees no bookings', async () => {
  eq((await as(null, 'select id from public.bookings')).rows.length, 0, 'rows');
});
await check('availability shows the state of a day without any customer data', async () => {
  const r = await as(null, 'select * from public.hall_availability($1, $2, $2)', [hall, thu]);
  eq(r.rows.length, 1, 'rows');
  eq(r.rows[0].state, 'tentative', 'state');
  eq(Object.keys(r.rows[0]).sort().join(), 'day,slot_id,state', 'columns');
});
await check('account numbers are hidden from signed-out visitors, visible to members', async () => {
  eq((await as(null, 'select number from public.hall_payment_methods')).rows.length, 0, 'anon rows');
  eq((await as(users.a, 'select number from public.hall_payment_methods')).rows.length, 1, 'member rows');
});
await check('customers cannot write bookings directly', async () => {
  const r = await as(users.a, `update public.bookings set status = 'confirmed' where id = $1 returning id`, [bookingA.id]);
  eq(r.rows.length, 0, 'rows changed');
  await rejects(
    as(users.a, `insert into public.bookings (code, hall_id, slot_id, date, customer_name, customer_phone, price, deposit) values ('X', $1, $2, $3, 'n', 'p', 1, 1)`, [hall, slot, nextDow(0)]),
    'row-level security',
  );
});

console.log('\nDeposit and confirmation');
await check('submitting a receipt moves the booking to review and stops the clock', async () => {
  const r = (await as(users.a, `select * from public.submit_receipt($1, '884512', null, null)`, [bookingA.id])).rows[0];
  eq(r.status, 'review', 'status');
  eq(r.expires_at, null, 'expires_at');
});
await check('an empty receipt is refused', async () => {
  const mine = (await as(users.b, 'select id from public.bookings')).rows[0].id;
  await rejects(as(users.b, `select public.submit_receipt($1, '  ', null, null)`, [mine]), 'EMPTY');
});
await check("another customer cannot touch someone else's booking", async () => {
  await rejects(as(users.b, `select public.cancel_booking($1)`, [bookingA.id]), 'NOT_FOUND');
  await rejects(as(users.b, `select public.submit_receipt($1, '1', null, null)`, [bookingA.id]), 'NOT_FOUND');
});
await check('the hall owner sees the bookings of their hall, with customer details', async () => {
  const r = await as(users.owner, 'select customer_phone from public.bookings where id = $1', [bookingA.id]);
  eq(r.rows.length, 1, 'rows');
});
await check("the owner of another hall cannot see or decide this hall's bookings", async () => {
  eq((await as(users.otherOwner, 'select id from public.bookings where id = $1', [bookingA.id])).rows.length, 0, 'rows');
  await rejects(as(users.otherOwner, `select public.decide_booking($1, 'confirm')`, [bookingA.id]), 'NOT_FOUND');
});
await check('a customer cannot confirm their own booking', async () => {
  await rejects(as(users.a, `select public.decide_booking($1, 'confirm')`, [bookingA.id]), 'NOT_FOUND');
});
await check('the owner confirms; the day becomes booked and the customer is notified', async () => {
  const r = (await as(users.owner, `select * from public.decide_booking($1, 'confirm')`, [bookingA.id])).rows[0];
  eq(r.status, 'confirmed', 'status');
  const av = await as(null, 'select state from public.hall_availability($1, $2, $2)', [hall, thu]);
  eq(av.rows[0].state, 'booked', 'state');
  const n = await as(users.a, `select title from public.notices where title = 'تم تأكيد حجزك'`);
  eq(n.rows.length, 1, 'notices');
});
await check('a confirmed booking cannot be cancelled from the customer side', async () => {
  await rejects(as(users.a, `select public.cancel_booking($1)`, [bookingA.id]), 'CONFIRMED');
});

console.log('\nHold expiry');
await check('a lapsed hold stops blocking the day and the next customer can book it', async () => {
  const mineB = (await as(users.b, 'select id from public.bookings where date = $1', [mon])).rows[0].id;
  await db.query(`update public.bookings set expires_at = now() - interval '1 minute' where id = $1`, [mineB]);
  const av = await as(null, 'select state from public.hall_availability($1, $2, $2)', [hall, mon]);
  eq(av.rows[0].state, 'free', 'state before sweep');
  const r = (await book(users.a, mon)).rows[0];
  eq(r.status, 'tentative', 'new booking');
  eq((await db.query('select status from public.bookings where id = $1', [mineB])).rows[0].status, 'expired', 'old booking');
});
await check('a receipt cannot be submitted after the hold lapsed', async () => {
  const mine = (await as(users.c, 'select id from public.bookings where date = $1', [tue])).rows[0].id;
  await db.query(`update public.bookings set expires_at = now() - interval '1 minute' where id = $1`, [mine]);
  await rejects(as(users.c, `select public.submit_receipt($1, '777', null, null)`, [mine]), 'EXPIRED');
});
await check('expire_holds() sweeps lapsed holds and tells the customer', async () => {
  const mine = (await as(users.c, 'select id from public.bookings where date = $1', [wed])).rows[0].id;
  await db.query(`update public.bookings set expires_at = now() - interval '1 minute' where id = $1`, [mine]);
  const n = (await db.query('select public.expire_holds() as n')).rows[0].n;
  if (n < 1) throw new Error(`swept ${n}`);
  eq((await db.query('select status from public.bookings where id = $1', [mine])).rows[0].status, 'expired', 'status');
  const told = await as(users.c, `select 1 from public.notices where booking_id = $1 and title = 'انتهت مهلة الحجز المبدئي'`, [mine]);
  eq(told.rows.length, 1, 'notice');
});
await check('customers cannot run the sweep themselves', async () => {
  await rejects(as(users.a, 'select public.expire_holds()'), 'permission denied');
});

console.log('\nOwner tools');
const sat = nextDow(6, 7);
await check('a manual (phone) booking takes the slot like any other', async () => {
  const r = (await as(users.owner, `select * from public.create_manual_booking($1, $2, $3, 'زبون هاتفي', '0925551234', true)`, [hall, slot, sat])).rows[0];
  eq(r.status, 'confirmed', 'status');
  eq(r.source, 'manual', 'source');
  await rejects(book(users.b, sat), 'SLOT_TAKEN');
});
await check('a customer cannot create manual bookings', async () => {
  await rejects(as(users.a, `select public.create_manual_booking($1, $2, $3, 'x', '0925551234', true)`, [hall, slot, nextDow(0, 7)]), 'NOT_FOUND');
});
await check('a day with a live booking cannot be closed; a free day can, and then refuses bookings', async () => {
  await rejects(as(users.owner, `select public.set_block($1, $2, null, true)`, [hall, sat]), 'HAS_BOOKING');
  const free = nextDow(0, 14);
  await as(users.owner, `select public.set_block($1, $2, null, true, 'صيانة')`, [hall, free]);
  eq((await as(null, 'select state from public.hall_availability($1, $2, $2)', [hall, free])).rows[0].state, 'blocked', 'state');
  await rejects(book(users.b, free), 'SLOT_TAKEN');
  await as(users.owner, `select public.set_block($1, $2, null, false)`, [hall, free]);
  eq((await as(null, 'select state from public.hall_availability($1, $2, $2)', [hall, free])).rows[0].state, 'free', 'state after reopen');
});
await check('an owner can change the deposit of their hall but not feature it', async () => {
  const r = await as(users.owner, 'update public.halls set deposit = 1200 where id = $1 returning deposit', [hall]);
  eq(r.rows[0].deposit, 1200, 'deposit');
  await rejects(as(users.owner, 'update public.halls set featured = true where id = $1', [hall]), 'permission denied');
});
await check("an owner cannot change another owner's hall", async () => {
  const r = await as(users.otherOwner, 'update public.halls set deposit = 1 where id = $1 returning id', [hall]);
  eq(r.rows.length, 0, 'rows changed');
});
await check('an unpublished hall is hidden from customers but visible to its owner', async () => {
  await as(users.owner, 'update public.halls set published = false where id = $1', [hall]);
  eq((await as(users.a, 'select id from public.halls where id = $1', [hall])).rows.length, 0, 'customer rows');
  eq((await as(users.owner, 'select id from public.halls where id = $1', [hall])).rows.length, 1, 'owner rows');
  await rejects(book(users.b, nextDow(1, 21)), 'NOT_FOUND');
  await as(users.owner, 'update public.halls set published = true where id = $1', [hall]);
});
await check('nobody can make themselves an admin', async () => {
  await rejects(as(users.a, 'update public.profiles set is_admin = true where id = $1', [A]), 'permission denied');
});
await check('only an admin can add hall owners', async () => {
  await rejects(as(users.a, `insert into public.hall_members (hall_id, email) values ($1, 'a@example.com')`, [hall]), 'row-level security');
  await as(users.admin, `insert into public.hall_members (hall_id, email) values ($1, 'new@example.com')`, [hall]);
});

console.log('\nRatings and account deletion');
await check('a stay can be rated only after it happened, and the hall average follows', async () => {
  await rejects(as(users.a, `select public.rate_booking($1, 5)`, [bookingA.id]), 'STATE');
  await db.query(`update public.bookings set date = current_date - 3 where id = $1`, [bookingA.id]);
  await as(users.a, `select public.rate_booking($1, 4)`, [bookingA.id]);
  await as(users.a, `select public.rate_booking($1, 5)`, [bookingA.id]);
  const h = (await db.query('select rating_sum, rating_count from public.halls where id = $1', [hall])).rows[0];
  eq(h.rating_count, 1, 'rating_count');
  eq(h.rating_sum, 5, 'rating_sum');
});
await check('deleting an account removes personal data and frees held dates, keeping confirmed bookings for the hall', async () => {
  await as(users.a, 'insert into public.favorites (user_id, hall_id) values ($1, $2)', [A, hall]);
  await as(users.a, 'select public.delete_my_data()');
  eq((await db.query('select 1 from public.profiles where id = $1', [A])).rows.length, 0, 'profile');
  eq((await db.query('select 1 from public.favorites where user_id = $1', [A])).rows.length, 0, 'favorites');
  eq((await db.query('select 1 from public.notices where user_id = $1', [A])).rows.length, 0, 'notices');
  eq((await db.query('select 1 from public.bookings where user_id = $1', [A])).rows.length, 0, 'bookings still linked');
  const kept = (await db.query('select status, user_id from public.bookings where id = $1', [bookingA.id])).rows[0];
  eq(kept.status, 'confirmed', 'confirmed booking kept');
  eq(kept.user_id, null, 'detached from account');
  eq((await as(null, 'select state from public.hall_availability($1, $2, $2)', [hall, mon])).rows[0].state, 'free', 'held date freed');
});
await check('bookings in another hall are unaffected by all of the above', async () => {
  const r = (await book(users.b, thu, hall2, slot2)).rows[0];
  eq(r.price, 5000, 'price');
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('Failed:\n - ' + failures.join('\n - '));
  process.exit(1);
}
