import { TRANSITIONS, canTransition } from '../../domain/requestStatus.js';
import type { RequestStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';
import { cancelResponses, emitSystemCancelled, type CancelledResponse } from './progress.js';
import { requestEvents } from './requestEvents.js';

/** Statuses the state machine allows to become EXPIRED (derived, not repeated here). */
const EXPIRABLE = (Object.keys(TRANSITIONS) as RequestStatus[]).filter((s) => canTransition(s, 'EXPIRED'));

/**
 * "expire-requests" job: requests past neededBy become EXPIRED, and donors still waiting or on
 * their way are released (CANCELLED_BY_SYSTEM).
 * The status change is a single conditional UPDATE: check and write in one statement, taking the
 * same row locks as accept/cancel (SELECT ... FOR UPDATE), so it can't race them.
 */
export async function expireOverdueRequests(now = new Date()): Promise<string[]> {
  const { ids, cancelled } = await prisma.$transaction(async (tx) => {
    const rows = await tx.bloodRequest.updateManyAndReturn({
      where: { status: { in: EXPIRABLE }, neededBy: { lt: now } },
      data: { status: 'EXPIRED' },
      select: { id: true },
    });
    const cancelled: [string, CancelledResponse[]][] = [];
    for (const { id } of rows) cancelled.push([id, await cancelResponses(tx, id)]);
    return { ids: rows.map((r) => r.id), cancelled };
  });

  for (const [requestId, rows] of cancelled) emitSystemCancelled(requestId, rows);
  for (const requestId of ids) requestEvents.emit('request.changed', { requestId });
  return ids;
}
