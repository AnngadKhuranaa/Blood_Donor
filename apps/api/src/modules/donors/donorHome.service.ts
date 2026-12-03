import { DONOR_HOME, type BloodGroup } from '../../config/rules.js';
import { fromDbBloodGroup, recipientGroupsFor, toDbBloodGroup } from '../../domain/compatibility.js';
import { COVERING_STATUSES } from '../../domain/responseStatus.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { BloodGroup as DbBloodGroup, ResponseStatus, Urgency } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

/*
 * Donor home screen data. Privacy, as everywhere on the donor side:
 *   - requests show hospital, blood group, urgency and timing only: no patient initials or notes
 *   - counts of other donors only, never who they are
 */

const URGENCY_RANK: Record<Urgency, number> = { CRITICAL: 0, HIGH: 1, NORMAL: 2 };

const profileNotFound = () => AppError.notFound('Donor profile not found. Complete onboarding first.');

async function donorGroup(userId: string): Promise<BloodGroup> {
  const profile = await prisma.donorProfile.findUnique({ where: { userId }, select: { bloodGroup: true } });
  if (!profile) throw profileNotFound();
  return fromDbBloodGroup(profile.bloodGroup);
}

export interface NearbyNeed {
  id: string;
  bloodGroup: BloodGroup;
  urgency: Urgency;
  unitsNeeded: number;
  /** Donors confirmed so far (accepted, arrived, donated). */
  confirmed: number;
  neededBy: Date;
  distanceKm: number;
  hospital: { name: string; city: string };
  /** The donor has a live alert for it, so the alert screen (and Accept) is open to them. */
  alerted: boolean;
}

/**
 * Open requests within NEARBY_NEED_RADIUS_KM of the donor that they could help with:
 *   - their group can give to the request's group
 *   - the request still needs donors (confirmed < unitsNeeded)
 *   - they haven't answered it yet (no response, or alerted and still deciding)
 * Ordered most urgent first, then soonest needed, then nearest. Counts the donor's
 * opportunity, not their eligibility today: the screen says when they can give again.
 */
export async function getNearbyNeed(userId: string) {
  const group = await donorGroup(userId);
  const radiusKm = DONOR_HOME.NEARBY_NEED_RADIUS_KM;
  const recipients = recipientGroupsFor(group).map(toDbBloodGroup);

  const rows = await prisma.$queryRaw<
    {
      id: string;
      bloodGroup: DbBloodGroup;
      urgency: Urgency;
      unitsNeeded: number;
      neededBy: Date;
      hospitalName: string;
      hospitalCity: string;
      distanceM: number;
      confirmed: number;
      myStatus: ResponseStatus | null;
    }[]
  >`
    SELECT br."id"::text AS "id", br."bloodGroup", br."urgency", br."unitsNeeded", br."neededBy",
           h."name" AS "hospitalName", h."city" AS "hospitalCity",
           ST_Distance(h."location", d."location") AS "distanceM",
           (SELECT count(*)::int FROM "DonorResponse" c
             WHERE c."requestId" = br."id"
               AND c."status"::text IN (${Prisma.join([...COVERING_STATUSES])})) AS "confirmed",
           mine."status" AS "myStatus"
    FROM "DonorProfile" d
    JOIN "BloodRequest" br
      ON br."status" = 'OPEN' AND br."bloodGroup" = ANY(${recipients}::"BloodGroup"[])
    JOIN "Hospital" h
      ON h."id" = br."hospitalId" AND ST_DWithin(h."location", d."location", ${radiusKm * 1000})
    LEFT JOIN "DonorResponse" mine ON mine."requestId" = br."id" AND mine."donorId" = d."userId"
    WHERE d."userId" = ${userId}::uuid
  `;

  const needs: NearbyNeed[] = rows
    .filter((r) => r.confirmed < r.unitsNeeded && (r.myStatus === null || r.myStatus === 'NOTIFIED'))
    .map((r) => ({
      id: r.id,
      bloodGroup: fromDbBloodGroup(r.bloodGroup),
      urgency: r.urgency,
      unitsNeeded: r.unitsNeeded,
      confirmed: r.confirmed,
      neededBy: r.neededBy,
      distanceKm: Math.round(r.distanceM / 100) / 10,
      hospital: { name: r.hospitalName, city: r.hospitalCity },
      alerted: r.myStatus === 'NOTIFIED',
    }))
    .sort(
      (a, b) =>
        URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
        a.neededBy.getTime() - b.neededBy.getTime() ||
        a.distanceKm - b.distanceKm,
    );

  // A donor without a location can't be matched at all; the screen asks them to add one.
  const [loc] = await prisma.$queryRaw<{ has: boolean }[]>`
    SELECT "location" IS NOT NULL AS "has" FROM "DonorProfile" WHERE "userId" = ${userId}::uuid
  `;

  return { radiusKm, hasLocation: loc?.has ?? false, count: needs.length, top: needs[0] ?? null };
}

export type ActivityKind = 'ALERTED' | 'ACCEPTED' | 'DECLINED' | 'ARRIVED' | 'DONATED' | 'NO_SHOW' | 'COVERED';

const KIND: Record<ResponseStatus, ActivityKind> = {
  NOTIFIED: 'ALERTED',
  ACCEPTED: 'ACCEPTED',
  DECLINED: 'DECLINED',
  ARRIVED: 'ARRIVED',
  DONATED: 'DONATED',
  NO_SHOW: 'NO_SHOW',
  CANCELLED_BY_SYSTEM: 'COVERED',
};

export interface DonorActivity {
  key: string;
  at: Date;
  kind: ActivityKind;
  requestId: string | null;
  bloodGroup: BloodGroup | null;
  hospitalName: string;
}

/**
 * Impact numbers and recent activity. Donations are the hospital-recorded Donation rows; the
 * profile's lastDonationAt can be older (self-reported at onboarding) and is what eligibility uses.
 * Activity: each response at its latest change, plus donations that didn't come from a response
 * (recorded outside a Pulse request), newest first.
 */
export async function getDonorStats(userId: string) {
  const profile = await prisma.donorProfile.findUnique({ where: { userId }, select: { lastDonationAt: true } });
  if (!profile) throw profileNotFound();

  const limit = DONOR_HOME.RECENT_ACTIVITY_LIMIT;
  const [donations, total, responses] = await Promise.all([
    // Ascending, enough to date the highest milestone.
    prisma.donation.findMany({
      where: { donorId: userId },
      orderBy: { donatedAt: 'asc' },
      take: Math.max(...DONOR_HOME.MILESTONES),
      select: { donatedAt: true },
    }),
    prisma.donation.count({ where: { donorId: userId } }),
    prisma.donorResponse.findMany({
      where: { donorId: userId },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      select: {
        id: true,
        status: true,
        updatedAt: true,
        requestId: true,
        request: { select: { bloodGroup: true, hospital: { select: { name: true } } } },
      },
    }),
  ]);

  const respondedRequests = responses.map((r) => r.requestId);
  const looseDonations = await prisma.donation.findMany({
    where: {
      donorId: userId,
      OR: [{ requestId: null }, { requestId: { notIn: respondedRequests } }],
    },
    orderBy: { donatedAt: 'desc' },
    take: limit,
    select: { id: true, donatedAt: true, requestId: true, hospital: { select: { name: true } } },
  });

  const activity: DonorActivity[] = [
    ...responses.map((r) => ({
      key: `response:${r.id}`,
      at: r.updatedAt,
      kind: KIND[r.status],
      requestId: r.requestId,
      bloodGroup: fromDbBloodGroup(r.request.bloodGroup),
      hospitalName: r.request.hospital.name,
    })),
    ...looseDonations.map((d) => ({
      key: `donation:${d.id}`,
      at: d.donatedAt,
      kind: 'DONATED' as const,
      requestId: d.requestId,
      bloodGroup: null,
      hospitalName: d.hospital.name,
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);

  return {
    totalDonations: total,
    firstDonationAt: donations[0]?.donatedAt ?? null,
    lastDonationAt: profile.lastDonationAt,
    peoplePerDonation: DONOR_HOME.PEOPLE_HELPED_PER_DONATION,
    peopleHelpedEstimate: total * DONOR_HOME.PEOPLE_HELPED_PER_DONATION,
    milestones: DONOR_HOME.MILESTONES.map((count) => ({ count, reachedAt: donations[count - 1]?.donatedAt ?? null })),
    activity,
  };
}
