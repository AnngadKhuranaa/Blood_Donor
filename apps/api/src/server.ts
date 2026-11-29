import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { registerMatchingListener } from './modules/matching/matching.listener.js';
import { createQueueJobs, createQueues, createRedisConnection } from './queue/queues.js';

// The API only enqueues; the worker process (npm run worker) does the work.
const redis = createRedisConnection();
const queues = createQueues(redis);
registerMatchingListener(createQueueJobs(queues));

const server = createApp().listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await queues.close();
    await redis.quit();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
