import { ACCEPTANCE } from '../../config/rules.js';
import { checkEligibility } from '../../domain/eligibility.js';
import { assertTransition } from '../../domain/requestStatus.js';
import { assertResponseTransition, COVERING_STATUSES, type STAFF_SETTABLE } from '../../domain/responseStatus.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ResponseStatus, Sex } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../types/express.js';
import { lockRequest, type LockedRequest } from '../matching/matching.service.js';
import { cancelResponses, emitSystemCancelled, getRequestSummary, type CancelledResponse } from '../requests/progress.js';
import { requestEvents } from '../requests/requestEvents.js';
import { getRequest, isStaffOf } from '../requests/requests.service.js';

/*
 * Accept / decline (donor) and ARRIVED / DONATED / NO_SHOW (hospital staff).
 * SPEC.md section 7 "Accepting" and "Fulfilment".
 *
 * Every operation here changes the counts that the cap and fulfilment depend on, so each runs in
 * one transaction that starts with SELECT ... FOR UPDATE on the request row. Concurrent accepts
 * for the same request therefore queue up behind each other: each one counts after the previous
 * one committed, and the cap can never be overshot.
 */

const notFound = () => AppError.notFound('Request not found');
const alreadyCovered = () =>
  new AppError(409, 'This request is already covered. Thank you for stepping up!', 'ALREADY_COVERED');

type Tx = Prisma.TransactionClient;

const countCovering = (tx: Tx, requestId: string) =>
  tx.donorResponse.count({ where: { requestId, status: { in: [...COVERING_STATUSES] } } });

interface Outcome {
  responseId: string;
  donorId: string;
  status: ResponseStatus;
  changed: boolean;
  cancelled: CancelledResponse[];
  /** Expansion should stop (cap reached / fulfilled). */
  stopMatching: boolean;
  radiusKm: number;
}

/** After commit: tell sockets and the queue listener what happened. */
function emitOutcome(requestId: string, o: Outcome) {
  if (!o.changed) return;
  requestEvents.emit('response.changed', { requestId, donorId: o.donorId, responseId: o.responseId, status: o.status });
  emitSystemCancelled(requestId, o.cancelled);
  requestEvents.emit('request.changed', { requestId });
  if (o.stopMatching) requestEvents.emit('request.matchingStopped', { requestId, radiusKm: o.radiusKm });
}

/** Locks the request and loads this donor's response for it. 404 unless the donor was alerted. */
async function lockForDonor(tx: Tx, requestId: string, donorId: string) {
  const req = await lockRequest(tx, requestId);
  const response =
    req &&
    (await tx.donorResponse.findUnique({
      where: { requestId_donorId: { requestId, donorId } },
      select: { id: true, status: true },
    }));
  if (!req || !response) throw notFound();
  return { req, response };
}

// ---------- donor: accept ----------

export async function acceptRequest(user: AuthUser, requestId: string, now = new Date()) {
  const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
    const { req, response } = await lockForDonor(tx, requestId, user.id);
    const base = { responseId: response.id, donorId: user.id, cancelled: [], stopMatching: false, radiusKm: req.currentRadiusKm };

    // Double tap / retry: already accepted, nothing to do.
    if (response.status === 'ACCEPTED') return { ...base, status: 'ACCEPTED', changed: false };
    if (response.status === 'CANCELLED_BY_SYSTEM' || req.status === 'FULFILLED') throw alreadyCovered();
    if (req.status !== 'OPEN') throw AppError.conflict(`This request is no longer active (${req.status})`);
    assertResponseTransition(response.status, 'ACCEPTED');

    await assertDonorCanCommit(tx, user.id, requestId, now);

    const covering = await countCovering(tx, requestId);
    const cap = req.unitsNeeded + ACCEPTANCE.BUFFER;
    if (covering >= cap) throw alreadyCovered();

    await tx.donorResponse.update({
      where: { id: response.id },
      data: { status: 'ACCEPTED', respondedAt: now },
    });

    // This accept filled the last slot: release everyone still waiting.
    const capReached = covering + 1 >= cap;
    const cancelled = capReached ? await cancelResponses(tx, requestId, ['NOTIFIED']) : [];
    return { ...base, status: 'ACCEPTED', changed: true, cancelled, stopMatching: capReached };
  });

  emitOutcome(requestId, outcome);
  // The donor now gets the hospital's address, phone and map location.
  return getRequest(user, requestId);
}

/**
 * Locks the donor's profile row (so the same donor accepting two requests at once is serialised)
 * and re-checks what may have changed since they were alerted.
 */
async function assertDonorCanCommit(tx: Tx, donorId: string, requestId: string, now: Date) {
  const [donor] = await tx.$queryRaw<
    { sex: Sex; dateOfBirth: Date; weightKg: string; lastDonationAt: Date | null; isAvailable: boolean }[]
  >`
    SELECT "sex", "dateOfBirth", "weightKg"::text AS "weightKg", "lastDonationAt", "isAvailable"
    FROM "DonorProfile" WHERE "userId" = ${donorId}::uuid
    FOR UPDATE
  `;
  if (!donor) throw notFound();

  // e.g. donated for another request since this alert went out.
  const eligibility = checkEligibility({ ...donor, weightKg: Number(donor.weightKg) }, now);
  if (!eligibility.eligible) {
    throw new AppError(409, "You can't donate right now", 'NOT_ELIGIBLE', {
      reasons: eligibility.reasons,
      eligibleAgainOn: eligibility.eligibleAgainOn,
    });
  }

  const busy = await tx.donorResponse.count({
    where: {
      donorId,
      requestId: { not: requestId },
      status: { in: ['ACCEPTED', 'ARRIVED'] },
      request: { status: 'OPEN' },
    },
  });
  if (busy > 0) {
    throw new AppError(409, "You've already accepted another request", 'ALREADY_COMMITTED');
  }
}

// ---------- donor: decline ----------

export async function declineRequest(user: AuthUser, requestId: string, now = new Date()) {
  const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
    const { req, response } = await lockForDonor(tx, requestId, user.id);
    const base = { responseId: response.id, donorId: user.id, cancelled: [], stopMatching: false, radiusKm: req.currentRadiusKm };
    if (response.status === 'DECLINED') return { ...base, status: 'DECLINED', changed: false };
    assertResponseTransition(response.status, 'DECLINED');

    await tx.donorResponse.update({ where: { id: response.id }, data: { status: 'DECLINED', respondedAt: now } });
    return { ...base, status: 'DECLINED', changed: true };
  });

  emitOutcome(requestId, outcome);
  return { responseId: outcome.responseId, status: outcome.status };
}

// ---------- staff: ARRIVED / DONATED / NO_SHOW ----------

export type StaffStatus = (typeof STAFF_SETTABLE)[number];

/** Request statuses in which the hospital can still record what donors did. */
const RECORDABLE: LockedRequest['status'][] = ['OPEN', 'FULFILLED'];

export async function setResponseStatus(user: AuthUser, responseId: string, to: StaffStatus, now = new Date()) {
  const target = await prisma.donorResponse.findUnique({ where: { id: responseId }, select: { requestId: true } });
  if (!target) throw AppError.notFound('Response not found');
  const { requestId } = target;

  const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
    const req = await lockRequest(tx, requestId);
    if (!req || !isStaffOf(user, req)) throw AppError.notFound('Response not found');
    if (!RECORDABLE.includes(req.status)) throw AppError.conflict(`Request is ${req.status}`);

    // Read under the request lock: every write to this request's responses takes that lock.
    const response = await tx.donorResponse.findUniqueOrThrow({
      where: { id: responseId },
      select: { donorId: true, status: true },
    });
    assertResponseTransition(response.status, to);

    await tx.donorResponse.update({ where: { id: responseId }, data: { status: to } });
    const base = { responseId, donorId: response.donorId, status: to, changed: true, radiusKm: req.currentRadiusKm };

    if (to !== 'DONATED') return { ...base, cancelled: [], stopMatching: false };

    await tx.donation.create({
      data: { donorId: response.donorId, hospitalId: req.hospitalId, requestId, donatedAt: now },
    });
    await tx.donorProfile.update({ where: { userId: response.donorId }, data: { lastDonationAt: now } });

    // A buffer donor can still donate after FULFILLED; only OPEN requests can become FULFILLED.
    const donated = await tx.donorResponse.count({ where: { requestId, status: 'DONATED' } });
    if (req.status === 'OPEN' && donated >= req.unitsNeeded) {
      assertTransition('OPEN', 'FULFILLED');
      await tx.bloodRequest.update({ where: { id: requestId }, data: { status: 'FULFILLED' } });
      // Nobody still waiting needs to come. ACCEPTED (buffer) donors stay: they may be on the way.
      const cancelled = await cancelResponses(tx, requestId, ['NOTIFIED']);
      return { ...base, cancelled, stopMatching: true };
    }
    return { ...base, cancelled: [], stopMatching: false };
  });

  emitOutcome(requestId, outcome);
  return { response: { id: responseId, status: outcome.status }, request: await getRequestSummary(requestId) };
}
