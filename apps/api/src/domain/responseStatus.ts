import type { ResponseStatus } from '../generated/prisma/enums.js';
import { AppError } from '../lib/errors.js';

/**
 * DonorResponse lifecycle (SPEC.md section 7 "Accepting" / "Fulfilment").
 *
 *   NOTIFIED --donor--> ACCEPTED --staff--> ARRIVED --staff--> DONATED
 *      |  \--donor--> DECLINED        \--staff--> NO_SHOW  \--staff--> NO_SHOW (e.g. deferred at screening)
 *      \--system--> CANCELLED_BY_SYSTEM   (cap reached / request closed; ACCEPTED too on cancel/expiry)
 *
 * DECLINED, DONATED, NO_SHOW, CANCELLED_BY_SYSTEM are terminal.
 */
export const RESPONSE_TRANSITIONS: Readonly<Record<ResponseStatus, readonly ResponseStatus[]>> = {
  NOTIFIED: ['ACCEPTED', 'DECLINED', 'CANCELLED_BY_SYSTEM'],
  ACCEPTED: ['ARRIVED', 'NO_SHOW', 'CANCELLED_BY_SYSTEM'],
  ARRIVED: ['DONATED', 'NO_SHOW'],
  DECLINED: [],
  DONATED: [],
  NO_SHOW: [],
  CANCELLED_BY_SYSTEM: [],
};

/** Statuses hospital staff may set via POST /responses/:id/status. */
export const STAFF_SETTABLE = ['ARRIVED', 'DONATED', 'NO_SHOW'] as const;

/** Responses that count towards the acceptance cap and towards "covered". */
export const COVERING_STATUSES = ['ACCEPTED', 'ARRIVED', 'DONATED'] as const satisfies readonly ResponseStatus[];

/** Donor accepted at some point: the hospital may see their name and phone. */
export const CONTACT_VISIBLE_STATUSES = [
  'ACCEPTED',
  'ARRIVED',
  'DONATED',
  'NO_SHOW',
] as const satisfies readonly ResponseStatus[];

export function canTransitionResponse(from: ResponseStatus, to: ResponseStatus): boolean {
  return RESPONSE_TRANSITIONS[from].includes(to);
}

export function assertResponseTransition(from: ResponseStatus, to: ResponseStatus): void {
  if (!canTransitionResponse(from, to)) {
    throw AppError.conflict(`Response is ${from}; cannot change it to ${to}`);
  }
}

/** Statuses that can still be moved to CANCELLED_BY_SYSTEM (derived from the table). */
export const SYSTEM_CANCELLABLE = (Object.keys(RESPONSE_TRANSITIONS) as ResponseStatus[]).filter((s) =>
  canTransitionResponse(s, 'CANCELLED_BY_SYSTEM'),
);
