import { EventEmitter } from 'node:events';

/**
 * In-process domain events for blood requests.
 *
 * Stub for now: nothing listens yet. Matching (Prompt 6) subscribes to `request.opened`;
 * later the listener just enqueues a BullMQ job, so the HTTP request never waits on matching.
 * Using an event keeps the requests module from importing the matching module.
 *
 * Always emit AFTER the transaction commits, so a listener never sees a row that was rolled back.
 */
export interface RequestEventMap {
  'request.opened': [{ requestId: string }];
}

export const requestEvents = new EventEmitter<RequestEventMap>();
