import { createApp } from './app';
import { ringPending, sweep } from './bookings';
import { adminRoutes } from './routes-admin';
import { ownerRoutes } from './routes-owner';
import { publicRoutes } from './routes-public';
import type { Env } from './util';

const app = createApp();
publicRoutes(app);
ownerRoutes(app);
adminRoutes(app);

export default {
  fetch: app.fetch,
  /** Every minute: unpaid holds lapse, unanswered requests are closed, and waiting ones ring again. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(sweep(env).then(() => ringPending(env)));
  },
} satisfies ExportedHandler<Env>;
