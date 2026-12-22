import { startEngine } from './engine.js';
import { addDays, seed, simulateRequest } from './seed.js';

/** Seeds a fresh database in Node as the browser will, then reads it back through the API and prints a summary. */
export async function run() {
  const t0 = Date.now();
  const engine = await startEngine();
  let calls = 0;
  const call = async (method, path, body, token) => {
    calls++;
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await engine.fetch(new Request(`https://demo.salati.ly${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const e = new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
      e.status = res.status;
      throw e;
    }
    return data;
  };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date());
  const ctx = { call, sql: engine.sql, rows: engine.rows, today };
  const tStart = Date.now();
  const state = await seed(ctx);
  const seedMs = Date.now() - tStart;
  const seedCalls = calls;
  if (Math.abs(Date.now() - new Date().getTime()) > 1000) throw new Error('Date.now was not given back');
  JSON.parse(JSON.stringify(state));
  const sims = [await simulateRequest(ctx, state), await simulateRequest(ctx, state)];

  const problems = [];
  const expect = (ok, what) => ok || problems.push(what);
  const O = state.tokens.owner;
  const A = state.tokens.admin;
  const H = `/api/owner/halls/${state.hallId}`;
  const get = (path, token) => call('GET', path, undefined, token);
  const month = today.slice(0, 7);
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);

  const bookings = await get(`${H}/bookings`, O);
  const byStatus = {};
  for (const b of bookings) byStatus[b.status] = (byStatus[b.status] ?? 0) + 1;
  const live = (b) => ['tentative', 'review', 'confirmed'].includes(b.status);
  const todays = bookings.filter((b) => b.date === today && live(b));
  const tomorrow = bookings.filter((b) => b.date === addDays(today, 1) && live(b));
  const week = bookings.filter((b) => b.date >= today && b.date <= addDays(today, 6) && b.status === 'confirmed');
  const report = await get(`${H}/accounts/report?from=${last}-01&to=${today}`, O);
  const ledger = await get(`${H}/accounts/ledger`, O);
  const payroll = await get(`${H}/accounts/payroll?month=${month}`, O);
  const payrollLast = await get(`${H}/accounts/payroll?month=${last}`, O);
  const staff = await get(`${H}/staff`, O);
  const store = await get(`${H}/store`, O);
  const menu = await get(`${H}/food/menu`, O);
  const foodToday = await get(`${H}/food?from=${today}&to=${today}`, O);
  const shiftsToday = await get(`${H}/shifts?from=${today}&to=${today}`, O);
  const expenses = await get(`${H}/accounts/expenses?from=${addDays(today, -35)}&to=${today}`, O);
  const blocks = await get(`${H}/blocks`, O);
  const asked = await get(`${H}/price-requests`, O);
  const contacts = await get(`${H}/contacts`, O);
  const notices = await get('/api/notices', O);
  const hallPage = await call('GET', `/api/halls/${state.hallId}`);
  const todayCard = todays[0] ? await get(`${H}/card/${todays[0].id}`, O) : null;
  const todayAccount = todays[0] ? await get(`${H}/accounts/bookings/${todays[0].id}`, O) : null;

  const overview = await get('/api/admin/overview', A);
  const halls = await get('/api/admin/halls', A);
  const stats = await get('/api/admin/stats?days=30', A);
  const payments = await get('/api/admin/payments', A);
  const users = await get('/api/admin/users', A);
  const adminBookings = await get('/api/admin/bookings', A);
  const audit = await get('/api/admin/audit', A);
  const broadcasts = await get('/api/admin/broadcasts', A);
  const settings = await get('/api/admin/settings', A);

  expect(todays.length >= 1 && todays.some((b) => b.slotLabel === 'مسائية'), 'an evening event today');
  expect(tomorrow.length >= 1, 'an event tomorrow');
  expect(week.length >= 4, 'four or more confirmed events this week');
  expect((byStatus.review ?? 0) >= 5, 'three seeded requests and two simulated ones waiting');
  for (const s of ['tentative', 'confirmed', 'rejected', 'cancelled', 'expired']) expect(byStatus[s] >= 1, `a ${s} booking`);
  expect(bookings.some((b) => b.date < addDays(today, -30) && b.status === 'confirmed'), 'events last month');
  expect(report.dues.customers.length > 0 && report.dues.refunds.length === 1, 'customers owing and one deposit to give back');
  expect(report.dues.wages > 0, 'wages owed');
  expect(ledger.balance > 0 && ledger.days.length > 10, 'a register with days');
  expect(ledger.days.some((d) => d.close && d.close.difference === -50), 'one close short by 50');
  expect(ledger.days.filter((d) => d.close).every((d) => d.close.difference === 0 || d.close.difference === -50), 'closes agree with the register');
  expect(staff.length === 9 && staff.filter((s) => s.username).length === 3, 'nine employees, three with accounts');
  expect(store.items.some((i) => i.low), 'a supply running low');
  expect(foodToday[0]?.lines.length >= 5, "today's food");
  expect(shiftsToday.length >= 6, "today's crew");
  expect(todayCard?.requirements.length >= 4 && todayCard.goods.items.length === 3 && todayCard.workOrders.length === 1, "today's booking card");
  expect(todayAccount?.totals.remaining > 0 && todayAccount.payments.length >= 3, "today's account");
  expect(blocks.length === 1, 'one closed day');
  expect(asked.filter((r) => r.status === 'pending').length === 1 && asked.filter((r) => r.status === 'priced').length === 1, 'a price request waiting and one answered');
  expect(hallPage.rating > 4 && hallPage.eventTypes.length === 6 && hallPage.offers.length === 1 && hallPage.menu.length > 4, 'the hall page');
  expect(notices.filter((n) => !n.read).length >= 3 && notices.some((n) => n.read), 'new notices on top of read ones');
  expect(overview.subscriptions.ended === 1 && overview.subscriptions.endingSoon >= 1, 'subscriptions ended and ending soon');
  expect(stats.revenue.filter((m) => m.amount > 0).length >= 6, 'six months of subscription money');
  expect(stats.series.filter((d) => d.users > 0).length >= 8, 'new accounts spread over the month');
  expect(stats.series.filter((d) => d.bookings > 0).length >= 8, 'app bookings spread over the month');
  expect(halls.length === 5 && halls.every((h) => h.members.length === 1), 'five halls, each with its owner');
  expect(users.users.filter((u) => u.provider === 'dev').length === 2, 'only the demo accounts sign in by the development route');
  expect(broadcasts.length === 1 && settings.settings.supportEmail, 'a broadcast and the support contacts');

  const money = (n) => `${Math.round(n).toLocaleString('en-US')} د.ل`;
  const line = (label, v) => console.log(`  ${label.padEnd(22)} ${v}`);
  console.log(`\nقاعة النخيل (owner ${state.customers.length} customers, ${state.staff.length} staff logins)`);
  line('bookings', `${bookings.length} — ${Object.entries(byStatus).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  line('today', todays.map((b) => `${b.slotLabel} ${b.eventType} · ${b.customerName} · ${b.guests} ضيف`).join(' | '));
  line('this week', week.map((b) => `${b.date.slice(5)} ${b.slotLabel}`).join(', '));
  line('simulated', sims.map((s) => `${s.customerName} ${s.date} ${s.slotLabel}`).join(' | '));
  line('report (2 months)', `sales ${money(report.sales.total)} (${report.sales.events} events) · received ${money(report.received.total)} · spent ${money(report.spent.total)} · net ${money(report.net)} · withdrawn ${money(report.withdrawn)}`);
  line('dues', `customers ${money(report.dues.customersTotal)} (${report.dues.customers.length}) · refunds ${report.dues.refunds.length} · wages ${money(report.dues.wages)}`);
  line('ledger', `from ${ledger.start} opening ${money(ledger.opening)} → balance ${money(ledger.balance)}, ${ledger.days.length} days shown, closes ${ledger.days.filter((d) => d.close).map((d) => `${d.date.slice(5)}:${d.close.difference}`).join(' ')}`);
  line(`payroll ${month}`, `earned ${money(payroll.totals.earned)} · paid ${money(payroll.totals.paid)} · owed ${money(payroll.totals.owed)} (${payroll.staff.length} staff)`);
  line(`payroll ${last}`, `earned ${money(payrollLast.totals.earned)} · paid ${money(payrollLast.totals.paid)} · owed ${money(payrollLast.totals.owed)}`);
  line('expenses (35 days)', `${expenses.items.length} items · total ${money(expenses.total)} (wages ${money(expenses.wages.amount)}, store ${money(expenses.store.amount)}, payroll ${money(expenses.payroll.amount)})`);
  line('staff / store / menu', `${staff.length} staff · ${store.items.length} store items (${store.items.filter((i) => i.low).map((i) => i.name).join('، ')} low) · ${menu.items.length} dishes, ${menu.caterers.length} caterer`);
  line('today ops', `${foodToday[0]?.lines.length ?? 0} dishes · ${shiftsToday.length} shifts · card: ${todayCard?.requirements.length} requirements, ${todayCard?.goods.items.length} goods, ${todayCard?.workOrders.length} work order · remaining ${money(todayAccount?.totals.remaining ?? 0)}`);
  line('hall page', `rating ${hallPage.rating} (${hallPage.ratingCount}) · from ${money(hallPage.fromPrice)} · ${hallPage.eventTypes.length} occasions · ${hallPage.offers.length} offer · ${hallPage.menu.length} public dishes`);
  line('contacts / notices', `${contacts.length} contacts · ${notices.filter((n) => !n.read).length} unread of ${notices.length} notices`);
  console.log('\nDevelopers');
  line('overview', `users ${overview.users.total} (+${overview.users.last30Days} in 30d) · devices ${overview.devices.total} (${overview.devices.notSignedIn} guests) · halls ${overview.halls.published}/${overview.halls.total} · refunds ${overview.refundsDue} · contacts ${overview.contactsLast30Days} · subs ended ${overview.subscriptions.ended}, soon ${overview.subscriptions.endingSoon}`);
  line('bookings by status', Object.entries(overview.bookings).map(([k, v]) => `${k} ${v}`).join(', '));
  line('revenue by month', stats.revenue.filter((m) => m.amount).map((m) => `${m.month}:${m.amount}`).join(' '));
  line('new users by day', stats.series.map((d) => d.users || '·').join(''));
  line('app bookings by day', stats.series.map((d) => d.bookings || '·').join(''));
  for (const h of halls) line(`  ${h.name}`, `${h.plan} until ${h.planUntil ?? '—'}${h.planEnded ? ' (ended)' : ''} · ${h.members.map((m) => m.name).join('، ')} · confirmed ${h.stats.confirmed}, open ${h.stats.open}`);
  line('payments log', `${payments.payments.length} payments, ${money(payments.payments.reduce((n, p) => n + p.amount, 0))}`);
  line('lists', `${users.users.length} users · ${adminBookings.bookings.length} bookings · ${audit.length} audit rows · ${broadcasts.length} broadcast`);
  console.log(`\nseed ${seedMs} ms, ${seedCalls} calls · total with checks ${Date.now() - t0} ms · ${engine.bytes().length.toLocaleString('en-US')} bytes`);
  if (problems.length) {
    console.log(`\nPROBLEMS (${problems.length}):\n - ${problems.join('\n - ')}`);
    process.exitCode = 1;
  } else console.log('all checks passed');
}
