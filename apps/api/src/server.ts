import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { flushSentry, initSentry } from './lib/sentry.js';
import { registerMatchingListener } from './modules/matching/matching.listener.js';
import { createQueueJobs, createQueues, createRedisConnection } from './queue/queues.js';
import { receiveEventsFromRedis } from './realtime/eventBridge.js';
import { createRealtime } from './realtime/socket.js';

initSentry('api');

// The API only enqueues; the worker process (npm run worker) does the work.
const redis = createRedisConnection();
const queues = createQueues(redis);
registerMatchingListener(createQueueJobs(queues));

const httpServer = createServer(createApp());
const realtime = createRealtime(httpServer);
// Events from the worker (new alerts, expansion, expiry) -> local events -> sockets.
const subscriber = redis.duplicate();
const stopBridge = await receiveEventsFromRedis(subscriber);

httpServer.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

let shuttingDown = false;

function shutdown(signal: string) {
  // Ctrl+C can deliver SIGINT more than once (npm/tsx wrappers forward it); close only once.
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  void (async () => {
    await stopBridge();
    await realtime.close(); // also closes the HTTP server
    await queues.close();
    await subscriber.quit();
    await redis.quit();
    await prisma.$disconnect();
    await flushSentry();
    process.exit(0);
  })();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
