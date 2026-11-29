import { Queue, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { QUEUES } from '../config/rules.js';
import { env } from '../config/env.js';
import { QUEUE_NAMES, type Jobs, type MatchingJobData, type NotifyJobData } from './jobs.js';

/** BullMQ requires maxRetriesPerRequest: null so blocking worker commands never time out. */
export function createRedisConnection(): Redis {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}

const DAY_S = 24 * 60 * 60;

/** Keep finished jobs for a while: needed for debugging and for jobId de-duplication. */
const retention: JobsOptions = {
  removeOnComplete: { age: DAY_S },
  removeOnFail: { age: 7 * DAY_S },
};

/*
 * Custom jobIds make enqueueing idempotent: BullMQ ignores an add() whose jobId already exists.
 * So a retried matching step that re-enqueues the same donors or the same next expansion is
 * harmless. (BullMQ forbids ':' in custom ids, hence '_'.)
 */
const notifyJobId = (requestId: string, donorId: string) => `notify_${requestId}_${donorId}`;
const initialJobId = (requestId: string) => `initial_${requestId}`;
const expandJobId = (requestId: string, fromRadiusKm: number) => `expand_${requestId}_${fromRadiusKm}`;

export interface QueueSet {
  notify: Queue<NotifyJobData>;
  expandRadius: Queue<MatchingJobData>;
  expireRequests: Queue;
  close(): Promise<void>;
}

export function createQueues(connection: Redis): QueueSet {
  const notify = new Queue<NotifyJobData>(QUEUE_NAMES.NOTIFY, { connection });
  const expandRadius = new Queue<MatchingJobData>(QUEUE_NAMES.EXPAND_RADIUS, { connection });
  const expireRequests = new Queue(QUEUE_NAMES.EXPIRE_REQUESTS, { connection });
  return {
    notify,
    expandRadius,
    expireRequests,
    async close() {
      await Promise.all([notify.close(), expandRadius.close(), expireRequests.close()]);
    },
  };
}

/** The production Jobs implementation, backed by BullMQ. */
export function createQueueJobs(queues: QueueSet): Jobs {
  return {
    async startMatching(requestId) {
      await queues.expandRadius.add(
        'initial',
        { kind: 'initial', requestId },
        { ...retention, jobId: initialJobId(requestId), attempts: 3, backoff: { type: 'exponential', delay: 5_000 } },
      );
    },

    async scheduleExpansion(requestId, fromRadiusKm, delayMs) {
      await queues.expandRadius.add(
        'expand',
        { kind: 'expand', requestId, fromRadiusKm },
        {
          ...retention,
          jobId: expandJobId(requestId, fromRadiusKm),
          delay: delayMs,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5_000 },
        },
      );
    },

    async cancelExpansion(requestId, fromRadiusKm) {
      // Removing a job that is running (locked) fails; that's fine, the step sees COVERED/NOT_OPEN.
      await queues.expandRadius.remove(expandJobId(requestId, fromRadiusKm)).catch(() => 0);
    },

    async notifyDonors(requestId, donorIds) {
      if (donorIds.length === 0) return;
      await queues.notify.addBulk(
        donorIds.map((donorId) => ({
          name: 'notify',
          data: { requestId, donorId },
          opts: {
            ...retention,
            jobId: notifyJobId(requestId, donorId),
            attempts: QUEUES.NOTIFY.ATTEMPTS,
            backoff: { type: 'exponential', delay: QUEUES.NOTIFY.BACKOFF_MS },
          },
        })),
      );
    },
  };
}
