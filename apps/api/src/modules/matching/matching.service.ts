import { alertCooldownMinutes } from '../../config/devOverrides.js';
import { ELIGIBILITY, MATCHING } from '../../config/rules.js';
import { compatibleDonorGroups, fromDbBloodGroup, toDbBloodGroup } from '../../domain/compatibility.js';
import { lastDonationCutoff, latestDobForAge } from '../../domain/eligibility.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { BloodGroup as DbBloodGroup, RequestStatus, Urgency } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';

/*
 * Matching, SPEC.md section 7: find compatible, eligible, nearby donors for an OPEN request
 * and record them as NOTIFIED. Sending the notifications is the queue's job (Prompt 7);
 * runMatching returns who was picked so the caller can enqueue them.
 */

/** A donor in one of these on an OPEN request is already committed elsewhere. */
const BUSY_STATUSES = ['ACCEPTED', 'ARRIVED'] as const;

const MINUTE_MS = 60 * 1000;

export interface Candidate {
  donorId: string;
  distanceKm: number;
}

interface CandidateQuery {
  requestId: string;
  /** Recipient's group; expanded to compatible donor groups here. */
  recipientGroup: DbBloodGroup;
  radiusKm: number;
  limit: number;
  now: Date;
}

/** "YYYY-MM-DD" for `date` columns. */
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
/**
 * UTC ISO string for `timestamp` (without time zone) columns, which hold UTC wall-clock times.
 * Casting '...Z'::timestamp ignores the zone suffix, so the comparison never depends on the
 * DB session's TimeZone setting.
 */
const isoTs = (d: Date) => d.toISOString();

/**
 * The donor's own eligibility (availability, weight, age, donation interval) as a SQL condition
 * on a "DonorProfile" aliased `d`. Every value is a bind parameter computed from the same
 * helpers checkEligibility uses, so the matcher, the dashboard counts and the donor's
 * "Eligible now" card all agree. Request-dependent rules (cooldown, busy) stay in findCandidates.
 */
export function profileEligibleSql(now: Date): Prisma.Sql {
  // Age 18–65 inclusive  <=>  latestDobForAge(66) < dob <= latestDobForAge(18)
  const maxDob = latestDobForAge(ELIGIBILITY.MIN_AGE_YEARS, now);
  const minDobExclusive = latestDobForAge(ELIGIBILITY.MAX_AGE_YEARS + 1, now);
  const maleCutoff = lastDonationCutoff('MALE', now);
  const femaleCutoff = lastDonationCutoff('FEMALE', now);
  return Prisma.sql`
    d."isAvailable"
    AND d."weightKg" >= ${ELIGIBILITY.MIN_WEIGHT_KG}
    AND d."dateOfBirth" <= ${isoDate(maxDob)}::date
    AND d."dateOfBirth" >  ${isoDate(minDobExclusive)}::date
    AND (
      d."lastDonationAt" IS NULL
      OR d."lastDonationAt" < CASE d."sex"
           WHEN 'MALE' THEN ${isoTs(maleCutoff)}::timestamp
           ELSE ${isoTs(femaleCutoff)}::timestamp
         END
    )
  `;
}

/**
 * The matching query: profile eligibility (above) plus the request-dependent rules.
 *
 * Must run inside a transaction: FOR UPDATE OF d SKIP LOCKED locks the picked donor rows until
 * commit. If two different requests match at the same moment, the second skips donors the first
 * is about to alert instead of double-alerting them inside the cooldown window.
 */
export async function findCandidates(tx: Prisma.TransactionClient, q: CandidateQuery): Promise<Candidate[]> {
  const donorGroups = compatibleDonorGroups(fromDbBloodGroup(q.recipientGroup)).map(toDbBloodGroup);
  const radiusM = q.radiusKm * 1000;
  const alertCutoff = new Date(q.now.getTime() - alertCooldownMinutes * MINUTE_MS);

  const rows = await tx.$queryRaw<{ donorId: string; distanceM: number }[]>`
    SELECT d."userId"::text AS "donorId",
           ST_Distance(d."location", h."location") AS "distanceM"
    FROM "BloodRequest" br
    JOIN "Hospital" h ON h."id" = br."hospitalId"
    -- Geography + metres. ST_DWithin is index-aware: it becomes a GiST bounding-box
    -- search (&&) on DonorProfile_location_idx plus an exact distance recheck.
    JOIN "DonorProfile" d ON ST_DWithin(d."location", h."location", ${radiusM})
    WHERE br."id" = ${q.requestId}::uuid
      AND d."bloodGroup" = ANY(${donorGroups}::"BloodGroup"[])
      AND ${profileEligibleSql(q.now)}
      AND (d."lastAlertedAt" IS NULL OR d."lastAlertedAt" < ${isoTs(alertCutoff)}::timestamp)
      -- Never notify the same donor twice for one request (radius expansion = new donors only).
      AND NOT EXISTS (
        SELECT 1 FROM "DonorResponse" r
        WHERE r."requestId" = br."id" AND r."donorId" = d."userId"
      )
      -- Not already committed to another live request.
      AND NOT EXISTS (
        SELECT 1 FROM "DonorResponse" r
        JOIN "BloodRequest" other ON other."id" = r."requestId"
        WHERE r."donorId" = d."userId"
          AND r."status"::text = ANY(${BUSY_STATUSES as readonly string[]}::text[])
          AND other."status" = 'OPEN'
      )
    ORDER BY "distanceM", d."userId"
    LIMIT ${q.limit}
    FOR UPDATE OF d SKIP LOCKED
  `;

  return rows.map((r) => ({ donorId: r.donorId, distanceKm: Math.round(r.distanceM / 10) / 100 }));
}

/** Request fields matching needs; read under FOR UPDATE by the caller. */
export interface LockedRequest {
  hospitalId: string;
  status: RequestStatus;
  bloodGroup: DbBloodGroup;
  unitsNeeded: number;
  currentRadiusKm: number;
  urgency: Urgency;
}

/** Locks the request row for the rest of the transaction. Null if it doesn't exist. */
export async function lockRequest(tx: Prisma.TransactionClient, requestId: string): Promise<LockedRequest | null> {
  const [req] = await tx.$queryRaw<LockedRequest[]>`
    SELECT "hospitalId"::text AS "hospitalId", "status", "bloodGroup", "unitsNeeded", "currentRadiusKm", "urgency"
    FROM "BloodRequest"
    WHERE "id" = ${requestId}::uuid
    FOR UPDATE
  `;
  return req ?? null;
}

/**
 * Finds donors at `radiusKm` and records them as NOTIFIED (+ lastAlertedAt), inside the
 * caller's transaction. The caller must hold the request lock and have checked it is OPEN.
 */
export async function notifyNewDonors(
  tx: Prisma.TransactionClient,
  requestId: string,
  req: Pick<LockedRequest, 'bloodGroup' | 'unitsNeeded'>,
  radiusKm: number,
  now: Date,
): Promise<Candidate[]> {
  const notified = await findCandidates(tx, {
    requestId,
    recipientGroup: req.bloodGroup,
    radiusKm,
    limit: MATCHING.BATCH_SIZE_PER_UNIT * req.unitsNeeded,
    now,
  });

  if (notified.length > 0) {
    const donorIds = notified.map((c) => c.donorId);
    await tx.donorResponse.createMany({
      data: donorIds.map((donorId) => ({ requestId, donorId, status: 'NOTIFIED', notifiedAt: now })),
      skipDuplicates: true,
    });
    await tx.donorProfile.updateMany({
      where: { userId: { in: donorIds } },
      data: { lastAlertedAt: now },
    });
  }
  return notified;
}

export type MatchingResult =
  | { status: 'MATCHED'; requestId: string; radiusKm: number; notified: Candidate[] }
  | { status: 'SKIPPED'; requestId: string; reason: 'NOT_FOUND' | 'NOT_OPEN' };

/**
 * One matching pass at the request's current radius. Idempotent: re-running only adds donors
 * who weren't notified for this request before (and the unique (requestId, donorId) constraint
 * backs that up).
 */
export async function runMatching(requestId: string, opts: { now?: Date } = {}): Promise<MatchingResult> {
  const now = opts.now ?? new Date();

  return prisma.$transaction(async (tx) => {
    // Lock the request: serialises matching passes for the same request (and accept/cancel),
    // and makes sure it is still OPEN while we notify.
    const req = await lockRequest(tx, requestId);
    if (!req) return { status: 'SKIPPED', requestId, reason: 'NOT_FOUND' };
    if (req.status !== 'OPEN') return { status: 'SKIPPED', requestId, reason: 'NOT_OPEN' };

    const notified = await notifyNewDonors(tx, requestId, req, req.currentRadiusKm, now);
    return { status: 'MATCHED', requestId, radiusKm: req.currentRadiusKm, notified };
  });
}
