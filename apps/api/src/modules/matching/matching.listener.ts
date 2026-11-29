import { logger } from '../../lib/logger.js';
import type { Jobs } from '../../queue/jobs.js';
import { requestEvents } from '../requests/requestEvents.js';

/**
 * When a request becomes OPEN, enqueue its first matching pass; when it stops needing donors
 * (cap reached, fulfilled, cancelled), drop its pending radius-expansion job. The API never matches in-process:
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

  const onStopped = ({ requestId, radiusKm }: { requestId: string; radiusKm: number }) => {
    jobs
      .cancelExpansion(requestId, radiusKm)
      .catch((err: unknown) => logger.error({ err, requestId }, 'Failed to cancel expansion job'));
  };

  requestEvents.on('request.opened', onOpened);
  requestEvents.on('request.matchingStopped', onStopped);
  return () => {
    requestEvents.off('request.opened', onOpened);
    requestEvents.off('request.matchingStopped', onStopped);
  };
}
