import type { RequestSource, RequestStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';

/*
 * Activity timeline for the hospital console (staff/admin only: it names donors who accepted).
 *
 * Derived from timestamps the tables already keep instead of a separate event log:
 *   request.createdAt / updatedAt, DonorResponse.notifiedAt / respondedAt / updatedAt,
 *   Donation.donatedAt.
 * Trade-off: a response only remembers its *latest* change, so a donor who ARRIVED and then
 * DONATED shows the donation but not the arrival time. An append-only RequestEvent table
 * would keep every step; that needs writes in every service that changes a request.
 *
 * Privacy: donors who declined or were only alerted appear as counts, never by name.
 */

export type ActivityType =
  | 'CREATED'
  | 'ALERTED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'ARRIVED'
  | 'NO_SHOW'
  | 'DONATED'
  | 'RELEASED'
  | 'CLOSED';

export interface ActivityEvent {
  at: Date;
  type: ActivityType;
  /** Number of donors for batch events (ALERTED, RELEASED). */
  count?: number;
  /** Only for donors who accepted (and what came after). */
  donorName?: string;
  /** Final request status for CLOSED. */
  status?: RequestStatus;
  source?: RequestSource;
}

const CLOSED_STATUSES: readonly RequestStatus[] = ['FULFILLED', 'CANCELLED', 'EXPIRED', 'REJECTED'];

/** Newest first. */
export async function getActivity(req: {
  id: string;
  source: RequestSource;
  status: RequestStatus;
  createdAt: Date;
  updatedAt: Date;
}): Promise<ActivityEvent[]> {
  const [responses, donations] = await Promise.all([
    prisma.donorResponse.findMany({
      where: { requestId: req.id },
      select: {
        status: true,
        notifiedAt: true,
        respondedAt: true,
        updatedAt: true,
        donor: { select: { user: { select: { name: true } } } },
      },
    }),
    prisma.donation.findMany({
      where: { requestId: req.id },
      select: { donatedAt: true, donor: { select: { user: { select: { name: true } } } } },
    }),
  ]);

  const events: ActivityEvent[] = [{ at: req.createdAt, type: 'CREATED', source: req.source }];

  // One matching pass stamps all its rows with the same notifiedAt: one event per batch.
  const batches = new Map<number, number>();
  for (const r of responses) batches.set(r.notifiedAt.getTime(), (batches.get(r.notifiedAt.getTime()) ?? 0) + 1);
  for (const [t, count] of batches) events.push({ at: new Date(t), type: 'ALERTED', count });

  const released = new Map<number, number>();
  for (const r of responses) {
    const name = r.donor.user.name;
    if (r.respondedAt && r.status === 'DECLINED') events.push({ at: r.respondedAt, type: 'DECLINED' });
    // Anyone past NOTIFIED other than DECLINED/system-cancelled accepted at respondedAt.
    if (r.respondedAt && ['ACCEPTED', 'ARRIVED', 'DONATED', 'NO_SHOW'].includes(r.status)) {
      events.push({ at: r.respondedAt, type: 'ACCEPTED', donorName: name });
    }
    if (r.status === 'ARRIVED') events.push({ at: r.updatedAt, type: 'ARRIVED', donorName: name });
    if (r.status === 'NO_SHOW') events.push({ at: r.updatedAt, type: 'NO_SHOW', donorName: name });
    if (r.status === 'CANCELLED_BY_SYSTEM') {
      released.set(r.updatedAt.getTime(), (released.get(r.updatedAt.getTime()) ?? 0) + 1);
    }
  }
  for (const [t, count] of released) events.push({ at: new Date(t), type: 'RELEASED', count });
  for (const d of donations) events.push({ at: d.donatedAt, type: 'DONATED', donorName: d.donor.user.name });

  if (CLOSED_STATUSES.includes(req.status)) events.push({ at: req.updatedAt, type: 'CLOSED', status: req.status });

  return events.sort((a, b) => b.at.getTime() - a.at.getTime());
}
