import { EventEmitter } from 'node:events';
import type { ResponseStatus } from '../../generated/prisma/enums.js';

/**
 * In-process domain events for blood requests. Services emit; listeners react:
 *   - matching.listener: request.opened -> enqueue matching; request.matchingStopped -> cancel expansion
 *   - realtime/socket:   request.changed, response.changed, donors.alerted -> Socket.io rooms
 *
 * Events emitted inside the worker process are forwarded to the API over Redis pub/sub
 * (realtime/eventBridge.ts) so sockets hear about them too.
 *
 * Payloads carry ids only; listeners load what they need. Always emit AFTER commit, so a
 * listener never sees a row that was rolled back.
 */
export interface RequestEventMap {
  /** Request became OPEN (created by staff, or confirmed). */
  'request.opened': [{ requestId: string }];
  /** Anything about a request's live status changed: status, radius, escalation, counts. */
  'request.changed': [{ requestId: string }];
  /** A donor's response changed status (one event per donor). */
  'response.changed': [{ requestId: string; donorId: string; responseId: string; status: ResponseStatus }];
  /** New donors were picked for a request (in-app alert). */
  'donors.alerted': [{ requestId: string; donorIds: string[] }];
  /** Cap reached, fulfilled or cancelled: drop the pending radius-expansion job. */
  'request.matchingStopped': [{ requestId: string; radiusKm: number }];
}

export const requestEvents = new EventEmitter<RequestEventMap>();

/** Events that originate in the worker and must reach the API's sockets. */
export const FORWARDED_EVENTS = ['request.changed', 'response.changed', 'donors.alerted'] as const;
