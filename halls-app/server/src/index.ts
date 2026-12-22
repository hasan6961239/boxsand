import { createApp } from './app';
import { ringPending, sweep } from './bookings';
import { dashboardRoutes } from './dashboard';
import { publicPages } from './pages';
import { accountsRoutes } from './routes-accounts';
import { cardRoutes } from './routes-card';
import { ledgerRoutes } from './routes-ledger';
import { foodRoutes } from './routes-food';
import { adminRoutes } from './routes-admin';
import { adminOpsRoutes } from './routes-admin-ops';
import { ownerRoutes } from './routes-owner';
import { pricesRoutes } from './routes-prices';
import { remindRests } from './reminders';
import { publicRoutes } from './routes-public';
import { staffRoutes } from './routes-staff';
import { suppliersRoutes } from './routes-suppliers';
import type { Env } from './util';

const app = createApp();
publicRoutes(app);
ownerRoutes(app);
staffRoutes(app);
foodRoutes(app);
accountsRoutes(app);
cardRoutes(app);
ledgerRoutes(app);
suppliersRoutes(app);
pricesRoutes(app);
adminRoutes(app);
adminOpsRoutes(app);
publicPages(app);
// Last: everything that is not the API is the dashboard.
dashboardRoutes(app);

export default {
  fetch: app.fetch,
  /**
   * Every minute: waiting requests ring again, unpaid holds lapse,
   * unanswered requests are closed and customers hear what is left to pay. The ring goes first because a hall must
   * hear it on time; each part runs even if the other fails, and whatever one
   * run leaves undone (the free plan allows 50 queries per run) the next takes up.
   */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const log = (what: string) => (e: unknown) => console.error(`${what} failed`, e);
    ctx.waitUntil(
      ringPending(env)
        .catch(log('ring'))
        .then(() => sweep(env).catch(log('sweep')))
        .then(() => remindRests(env, event.scheduledTime).catch(log('remind'))),
    );
  },
} satisfies ExportedHandler<Env>;
