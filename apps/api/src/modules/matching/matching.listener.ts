import { logger } from '../../lib/logger.js';
import type { Jobs } from '../../queue/jobs.js';
import { requestEvents } from '../requests/requestEvents.js';

/**
 * When a request becomes OPEN, enqueue its first matching pass. The API never matches in-process:
 * the job survives an API crash, gets retries, and the worker owns all matching from then on
 * (initial pass and every radius expansion).
 *
 * Registered once per process (server.ts), not in createApp(), so tests that build many apps
 * don't stack listeners. Must never throw: a rejecting EventEmitter listener would be an
 * unhandled rejection. Returns an unsubscribe function (used by tests).
 */
export function registerMatchingListener(jobs: Jobs): () => void {
  const onOpened = ({ requestId }: { requestId: string }) => {
    jobs
      .startMatching(requestId)
      .then(() => logger.info({ requestId }, 'Matching job enqueued'))
      .catch((err: unknown) => logger.error({ err, requestId }, 'Failed to enqueue matching job'));
  };

  requestEvents.on('request.opened', onOpened);
  return () => requestEvents.off('request.opened', onOpened);
}
