import { logger } from '../../lib/logger.js';
import { requestEvents } from '../requests/requestEvents.js';
import { runMatching } from './matching.service.js';

/**
 * Runs a matching pass whenever a request becomes OPEN.
 *
 * Registered once per process (server.ts), not in createApp(), so tests that build many apps
 * don't stack listeners. Runs after the HTTP response is sent and must never throw: an
 * EventEmitter listener that rejects would become an unhandled rejection.
 * Prompt 7 replaces the body with "enqueue a BullMQ job" so it survives restarts and retries.
 *
 * Returns an unsubscribe function (used by tests).
 */
export function registerMatchingListener(): () => void {
  const onOpened = ({ requestId }: { requestId: string }) => {
    runMatching(requestId)
      .then((result) => {
        if (result.status === 'MATCHED') {
          logger.info({ requestId, radiusKm: result.radiusKm, notified: result.notified.length }, 'Matching pass done');
        } else {
          logger.warn({ requestId, reason: result.reason }, 'Matching skipped');
        }
      })
      .catch((err: unknown) => logger.error({ err, requestId }, 'Matching failed'));
  };

  requestEvents.on('request.opened', onOpened);
  return () => requestEvents.off('request.opened', onOpened);
}
