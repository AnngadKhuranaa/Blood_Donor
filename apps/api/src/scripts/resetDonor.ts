import { env } from '../config/env.js';
import { SYSTEM_CANCELLABLE } from '../domain/responseStatus.js';
import { prisma } from '../lib/prisma.js';
import { lockRequest } from '../modules/matching/matching.service.js';
import { emitSystemCancelled, type CancelledResponse } from '../modules/requests/progress.js';
import { requestEvents } from '../modules/requests/requestEvents.js';

/*
 * Dev-only: puts one donor back to "never alerted, never donated, available" so the same account
 * can be used for another end-to-end run. CLI: npm run dev:reset-donor -- <email>
 */

export interface ResetDonorResult {
  donorId: string;
  /** NOTIFIED / ACCEPTED responses moved to CANCELLED_BY_SYSTEM, grouped by request. */
  cancelled: { requestId: string; responses: CancelledResponse[] }[];
  donationsDeleted: number;
  /** ARRIVED responses can't be system-cancelled (the state machine forbids it); left as they are. */
  arrivedRequestIds: string[];
}

export async function resetDonor(email: string): Promise<ResetDonorResult> {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to reset a donor when NODE_ENV=production');

  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true, role: true, donorProfile: { select: { userId: true } } },
  });
  if (!user || user.role !== 'DONOR' || !user.donorProfile) throw new Error(`No donor with email ${email}`);
  const donorId = user.id;

  const result = await prisma.$transaction(async (tx) => {
    // Cancelling an ACCEPTED response changes that request's acceptance count, so each request
    // row is locked first, like every other write to responses. Sorted ids: a fixed lock order
    // can't deadlock with another multi-request locker.
    const open = await tx.donorResponse.findMany({
      where: { donorId, status: { in: [...SYSTEM_CANCELLABLE] } },
      select: { requestId: true },
      orderBy: { requestId: 'asc' },
    });
    const cancelled: ResetDonorResult['cancelled'] = [];
    for (const requestId of new Set(open.map((r) => r.requestId))) {
      await lockRequest(tx, requestId);
      // Re-filter under the lock: the response may have changed since the read above.
      const responses = await tx.donorResponse.updateManyAndReturn({
        where: { requestId, donorId, status: { in: [...SYSTEM_CANCELLABLE] } },
        data: { status: 'CANCELLED_BY_SYSTEM' },
        select: { id: true, donorId: true },
      });
      if (responses.length > 0) cancelled.push({ requestId, responses });
    }

    const arrived = await tx.donorResponse.findMany({
      where: { donorId, status: 'ARRIVED' },
      select: { requestId: true },
    });
    const { count: donationsDeleted } = await tx.donation.deleteMany({ where: { donorId } });
    await tx.donorProfile.update({
      where: { userId: donorId },
      data: { lastAlertedAt: null, lastDonationAt: null, isAvailable: true },
    });
    return { donorId, cancelled, donationsDeleted, arrivedRequestIds: arrived.map((r) => r.requestId) };
  });

  // After commit, same events the services emit: sockets update the donor and hospital screens.
  for (const { requestId, responses } of result.cancelled) {
    emitSystemCancelled(requestId, responses);
    requestEvents.emit('request.changed', { requestId });
  }
  return result;
}
