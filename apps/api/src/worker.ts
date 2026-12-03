import { Worker, type Job } from 'bullmq';
import { QUEUES } from './config/rules.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { flushSentry, initSentry, reportError } from './lib/sentry.js';
import { runMatchingStep } from './modules/matching/expansion.service.js';
import { createEmailSender } from './modules/notifications/email.js';
import { processNotifyJob } from './modules/notifications/notify.service.js';
import { createPushSender } from './modules/notifications/push.js';
import { expireOverdueRequests } from './modules/requests/expire.service.js';
import { QUEUE_NAMES, type MatchingJobData, type NotifyJobData } from './queue/jobs.js';
import { createQueueJobs, createQueues, createRedisConnection } from './queue/queues.js';
import { forwardEventsToRedis } from './realtime/eventBridge.js';

/*
 * Worker entrypoint (npm run worker). Separate process from the API so slow email/push or a
 * burst of matching never blocks HTTP requests, and each can be scaled on its own.
 */

initSentry('worker');

const connection = createRedisConnection();
const queues = createQueues(connection);
const jobs = createQueueJobs(queues); // matching steps enqueue notify + next expansion
const notifyDeps = { sendEmail: createEmailSender(), sendPush: createPushSender() };
// Worker-side changes (alerts, expansion, expiry) reach the API's sockets via Redis pub/sub.
const stopForwarding = forwardEventsToRedis(connection);

const workers = [
  new Worker<NotifyJobData>(QUEUE_NAMES.NOTIFY, (job) => processNotifyJob(job.data, notifyDeps), {
    connection,
    concurrency: QUEUES.NOTIFY.CONCURRENCY,
  }),
  new Worker<MatchingJobData>(QUEUE_NAMES.EXPAND_RADIUS, (job) => runMatchingStep(job.data, jobs), {
    connection,
    concurrency: 5,
  }),
  new Worker(QUEUE_NAMES.EXPIRE_REQUESTS, () => expireOverdueRequests(), { connection, concurrency: 1 }),
];

for (const worker of workers) {
  worker.on('completed', (job: Job, result: unknown) =>
    logger.info({ queue: worker.name, jobId: job.id, result }, 'Job completed'),
  );
  worker.on('failed', (job: Job | undefined, err: Error) => {
    logger.error(
      { queue: worker.name, jobId: job?.id, attempt: job?.attemptsMade, err },
      'Job failed',
    );
    // Retries are expected (SMTP hiccup, FCM 5xx); only report once a job has given up.
    const finalAttempt = !job || job.attemptsMade >= (job.opts.attempts ?? 1);
    if (finalAttempt) reportError(err, { queue: worker.name, jobId: job?.id, attempts: job?.attemptsMade });
  });
}

// Repeatable job. upsert = safe to run on every worker start (no duplicate schedulers).
await queues.expireRequests.upsertJobScheduler(
  'expire-requests',
  { every: QUEUES.EXPIRE_EVERY_MS },
  { name: 'expire', data: {} },
);

logger.info({ queues: workers.map((w) => w.name) }, 'Worker started');

let shuttingDown = false;

async function shutdown(signal: string) {
  // Ctrl+C can deliver SIGINT more than once (npm/tsx wrappers forward it); close only once.
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Worker shutting down');
  setTimeout(() => process.exit(1), 15_000).unref();
  // Let in-flight jobs finish; unfinished ones are picked up again on restart.
  await Promise.all(workers.map((w) => w.close()));
  stopForwarding();
  await queues.close();
  await connection.quit();
  await prisma.$disconnect();
  await flushSentry();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
