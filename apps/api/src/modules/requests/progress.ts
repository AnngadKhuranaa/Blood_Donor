import { ACCEPTANCE } from '../../config/rules.js';
import { COVERING_STATUSES, SYSTEM_CANCELLABLE } from '../../domain/responseStatus.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ResponseStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';
import { requestEvents } from './requestEvents.js';

type Db = Prisma.TransactionClient;

/** Counts only, no identities: safe to show to family users and to broadcast. */
export interface RequestProgress {
  notified: number;
  accepted: number;
  arrived: number;
  donated: number;
  declined: number;
  noShow: number;
  cancelled: number;
  /** accepted + arrived + donated: what "3 of 4 donors confirmed" counts. */
  confirmed: number;
  unitsNeeded: number;
  /** Max confirmed donors: unitsNeeded + buffer. */
  cap: number;
}

export async function getProgress(db: Db, requestId: string, unitsNeeded: number): Promise<RequestProgress> {
  const groups = await db.donorResponse.groupBy({
    by: ['status'],
    where: { requestId },
    _count: { _all: true },
  });
  return toProgress((s) => groups.find((g) => g.status === s)?._count._all ?? 0, unitsNeeded);
}

/** Progress for many requests in one query (dashboard / family list), keyed by request id. */
export async function getProgressMany(
  db: Db,
  requests: readonly { id: string; unitsNeeded: number }[],
): Promise<Map<string, RequestProgress>> {
  const groups =
    requests.length === 0
      ? []
      : await db.donorResponse.groupBy({
          by: ['requestId', 'status'],
          where: { requestId: { in: requests.map((r) => r.id) } },
          _count: { _all: true },
        });
  return new Map(
    requests.map((r) => [
      r.id,
      toProgress(
        (s) => groups.find((g) => g.requestId === r.id && g.status === s)?._count._all ?? 0,
        r.unitsNeeded,
      ),
    ]),
  );
}

function toProgress(n: (s: ResponseStatus) => number, unitsNeeded: number): RequestProgress {
  return {
    notified: n('NOTIFIED'),
    accepted: n('ACCEPTED'),
    arrived: n('ARRIVED'),
    donated: n('DONATED'),
    declined: n('DECLINED'),
    noShow: n('NO_SHOW'),
    cancelled: n('CANCELLED_BY_SYSTEM'),
    confirmed: COVERING_STATUSES.reduce((sum, s) => sum + n(s), 0),
    unitsNeeded,
    cap: unitsNeeded + ACCEPTANCE.BUFFER,
  };
}

/** What dashboards and the request room receive on every change. */
export async function getRequestSummary(requestId: string) {
  const req = await prisma.bloodRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      hospitalId: true,
      status: true,
      urgency: true,
      unitsNeeded: true,
      currentRadiusKm: true,
      needsEscalation: true,
      updatedAt: true,
    },
  });
  if (!req) return null;
  return { ...req, progress: await getProgress(prisma, requestId, req.unitsNeeded) };
}

export type RequestSummary = NonNullable<Awaited<ReturnType<typeof getRequestSummary>>>;

export interface CancelledResponse {
  id: string;
  donorId: string;
}

/**
 * Moves the request's responses in `statuses` to CANCELLED_BY_SYSTEM. Call inside the
 * transaction that holds the request lock; emit the result with emitSystemCancelled after commit.
 */
export function cancelResponses(
  tx: Db,
  requestId: string,
  statuses: readonly ResponseStatus[] = SYSTEM_CANCELLABLE,
): Promise<CancelledResponse[]> {
  return tx.donorResponse.updateManyAndReturn({
    where: { requestId, status: { in: [...statuses] } },
    data: { status: 'CANCELLED_BY_SYSTEM' },
    select: { id: true, donorId: true },
  });
}

export function emitSystemCancelled(requestId: string, rows: CancelledResponse[]): void {
  for (const r of rows) {
    requestEvents.emit('response.changed', {
      requestId,
      donorId: r.donorId,
      responseId: r.id,
      status: 'CANCELLED_BY_SYSTEM',
    });
  }
}
