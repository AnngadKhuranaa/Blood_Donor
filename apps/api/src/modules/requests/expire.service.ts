import { TRANSITIONS, canTransition } from '../../domain/requestStatus.js';
import type { RequestStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';

/** Statuses the state machine allows to become EXPIRED (derived, not repeated here). */
const EXPIRABLE = (Object.keys(TRANSITIONS) as RequestStatus[]).filter((s) => canTransition(s, 'EXPIRED'));

/**
 * "expire-requests" job: requests past neededBy become EXPIRED.
 * A single conditional UPDATE: the status check and the write are one statement, and it takes
 * the same row locks as accept/cancel (which use SELECT ... FOR UPDATE), so it can't race them.
 * Returns the expired ids (later: push "request expired" updates over Socket.io).
 */
export async function expireOverdueRequests(now = new Date()): Promise<string[]> {
  const rows = await prisma.bloodRequest.updateManyAndReturn({
    where: { status: { in: EXPIRABLE }, neededBy: { lt: now } },
    data: { status: 'EXPIRED' },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
