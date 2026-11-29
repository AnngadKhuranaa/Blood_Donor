/**
 * What business logic is allowed to ask of the queue. Services depend on this interface,
 * never on BullMQ directly, so tests pass a mock and assert on what would have been enqueued.
 * The BullMQ implementation lives in queues.ts.
 */

export const QUEUE_NAMES = {
  NOTIFY: 'notify',
  EXPAND_RADIUS: 'expand-radius',
  EXPIRE_REQUESTS: 'expire-requests',
} as const;

/** One job per donor per request. Everything else is read fresh when the job runs. */
export interface NotifyJobData {
  requestId: string;
  donorId: string;
}

/**
 * initial: first matching pass at the request's starting radius.
 * expand:  move one rung up the radius ladder from `fromRadiusKm`. Carrying the radius the job
 *          was scheduled at makes retries idempotent: if the radius has already moved on,
 *          the step doesn't expand a second time.
 */
export type MatchingJobData =
  | { kind: 'initial'; requestId: string }
  | { kind: 'expand'; requestId: string; fromRadiusKm: number };

export interface Jobs {
  startMatching(requestId: string): Promise<void>;
  scheduleExpansion(requestId: string, fromRadiusKm: number, delayMs: number): Promise<void>;
  /** Best effort: drop the pending expansion job. The step re-checks coverage anyway. */
  cancelExpansion(requestId: string, fromRadiusKm: number): Promise<void>;
  /** Idempotent per (requestId, donorId): re-enqueueing an existing donor is a no-op. */
  notifyDonors(requestId: string, donorIds: string[]): Promise<void>;
}
