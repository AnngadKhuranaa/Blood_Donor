import type { RequestStatus } from '../generated/prisma/enums.js';
import { AppError } from '../lib/errors.js';

/**
 * BloodRequest lifecycle (SPEC.md section 7). The only place allowed transitions are defined;
 * every status write goes through assertTransition.
 *
 *   PENDING_VERIFICATION --confirm--> OPEN --(DONATED >= units)--> FULFILLED
 *            |  \--reject--> REJECTED      \--cancel--> CANCELLED
 *            |                              \--neededBy passed--> EXPIRED
 *            \--cancel--> CANCELLED, --neededBy passed--> EXPIRED
 *
 * FULFILLED, CANCELLED, EXPIRED, REJECTED are terminal.
 */
export const TRANSITIONS: Readonly<Record<RequestStatus, readonly RequestStatus[]>> = {
  PENDING_VERIFICATION: ['OPEN', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  OPEN: ['FULFILLED', 'CANCELLED', 'EXPIRED'],
  FULFILLED: [],
  CANCELLED: [],
  EXPIRED: [],
  REJECTED: [],
};

export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(status: RequestStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** Throws 409 for an illegal transition. */
export function assertTransition(from: RequestStatus, to: RequestStatus): void {
  if (!canTransition(from, to)) {
    throw AppError.conflict(`Request is ${from}; cannot change it to ${to}`);
  }
}
