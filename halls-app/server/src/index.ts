import { createApp } from './app';
import { sweep } from './bookings';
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
  /** Every five minutes: unpaid holds lapse, requests the hall never answered are closed. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(sweep(env));
  },
} satisfies ExportedHandler<Env>;
