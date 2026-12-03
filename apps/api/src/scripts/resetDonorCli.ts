/**
 * Dev-only CLI for resetDonor():
 *
 *   npm run dev:reset-donor -- donor001@pulse.demo        (from the repo root or apps/api)
 *
 * If Redis is reachable, the cancellations are published like the worker's events, so a running
 * API pushes them to open browser tabs. Without Redis the reset still happens; refresh the pages.
 */
import { Redis } from 'ioredis';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { forwardEventsToRedis } from '../realtime/eventBridge.js';
import { resetDonor } from './resetDonor.js';

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to reset a donor when NODE_ENV=production');

  const parsed = z.email().safeParse(process.argv[2]);
  if (!parsed.success) throw new Error('usage: npm run dev:reset-donor -- <donor email>');

  // Fail fast instead of queueing commands forever when Redis is down (BullMQ's settings don't apply here).
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true });
  const redisUp = await redis.connect().then(
    () => true,
    () => false,
  );
  const stopForwarding = redisUp ? forwardEventsToRedis(redis) : () => {};

  try {
    const r = await resetDonor(parsed.data);
    const responses = r.cancelled.reduce((n, c) => n + c.responses.length, 0);
    console.log(`Reset ${parsed.data}:`);
    console.log('  lastAlertedAt, lastDonationAt cleared; isAvailable = true');
    console.log(`  donations deleted: ${r.donationsDeleted}`);
    console.log(`  open responses cancelled: ${responses} (across ${r.cancelled.length} request(s))`);
    if (r.arrivedRequestIds.length > 0) {
      console.log(
        `  note: left ${r.arrivedRequestIds.length} ARRIVED response(s) as they are (can't be cancelled); ` +
          'mark them DONATED or NO_SHOW from the hospital console',
      );
    }
    if (!redisUp) console.log('  Redis unreachable: no live updates sent, refresh open pages');
  } finally {
    stopForwarding();
    // QUIT runs after any pending PUBLISH, so the events are sent before we exit.
    if (redisUp) await redis.quit();
    else redis.disconnect();
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
