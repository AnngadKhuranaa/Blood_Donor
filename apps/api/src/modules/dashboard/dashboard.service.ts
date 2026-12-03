import { BLOOD_GROUPS, DASHBOARD, type BloodGroup } from '../../config/rules.js';
import { fromDbBloodGroup } from '../../domain/compatibility.js';
import { CONTACT_VISIBLE_STATUSES } from '../../domain/responseStatus.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { BloodGroup as DbBloodGroup } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import type { LatLng } from '../../lib/geo.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../types/express.js';
import { profileEligibleSql } from '../matching/matching.service.js';

/*
 * Hospital console dashboard: aggregates only. Nothing here identifies a donor.
 *   overview:      KPIs + eligible donors nearby per blood group
 *   donor density: eligible donors counted per fixed grid cell, small cells suppressed
 * "Eligible" is the donor's own eligibility (profileEligibleSql), the same condition the
 * matcher uses before its request-specific rules (alert cooldown, busy elsewhere).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function staffHospitalId(user: AuthUser): string {
  if (!user.hospitalId) throw AppError.forbidden('Staff account is not linked to a hospital');
  return user.hospitalId;
}

async function hospitalLocation(hospitalId: string): Promise<LatLng | null> {
  const [row] = await prisma.$queryRaw<LatLng[]>`
    SELECT ST_Y("location"::geometry) AS "lat", ST_X("location"::geometry) AS "lng"
    FROM "Hospital" WHERE "id" = ${hospitalId}::uuid AND "location" IS NOT NULL
  `;
  return row ?? null;
}

/** Eligible donors within NEARBY_RADIUS_KM of the hospital, per donor blood group (all 8 groups). */
async function availabilityByGroup(hospitalId: string, now: Date): Promise<Record<BloodGroup, number>> {
  const rows = await prisma.$queryRaw<{ bloodGroup: DbBloodGroup; count: number }[]>`
    SELECT d."bloodGroup", count(*)::int AS "count"
    FROM "Hospital" h
    JOIN "DonorProfile" d ON ST_DWithin(d."location", h."location", ${DASHBOARD.NEARBY_RADIUS_KM * 1000})
    WHERE h."id" = ${hospitalId}::uuid
      AND ${profileEligibleSql(now)}
    GROUP BY d."bloodGroup"
  `;
  const counts = Object.fromEntries(BLOOD_GROUPS.map((g) => [g, 0])) as Record<BloodGroup, number>;
  for (const r of rows) counts[fromDbBloodGroup(r.bloodGroup)] = r.count;
  return counts;
}

/**
 * Median minutes from a request's first alert to its first acceptance, over requests created in
 * the KPI window that got at least one acceptance. Measured from the first alert (not creation),
 * so a family request waiting for staff confirmation doesn't count against donors.
 */
async function medianFirstAccept(hospitalId: string, since: Date) {
  const [row] = await prisma.$queryRaw<{ medianSeconds: number | null; requests: number }[]>`
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY t."seconds") AS "medianSeconds",
           count(*)::int AS "requests"
    FROM (
      SELECT EXTRACT(EPOCH FROM (
               min(r."respondedAt") FILTER (
                 WHERE r."status"::text IN (${Prisma.join([...CONTACT_VISIBLE_STATUSES])})
               ) - min(r."notifiedAt")
             ))::float8 AS "seconds"
      FROM "BloodRequest" br
      JOIN "DonorResponse" r ON r."requestId" = br."id"
      WHERE br."hospitalId" = ${hospitalId}::uuid
        AND br."createdAt" >= ${since.toISOString()}::timestamp
      GROUP BY br."id"
    ) t
    WHERE t."seconds" IS NOT NULL
  `;
  return {
    seconds: row?.medianSeconds == null ? null : Math.round(row.medianSeconds),
    requests: row?.requests ?? 0,
  };
}

/**
 * Share of requests created in the window that ended FULFILLED, out of those that reached a
 * matching outcome (FULFILLED or EXPIRED). Cancelled and rejected requests are the hospital's
 * own decision, not a matching result, so they're left out.
 */
async function fulfilmentRate(hospitalId: string, since: Date) {
  const groups = await prisma.bloodRequest.groupBy({
    by: ['status'],
    where: { hospitalId, createdAt: { gte: since }, status: { in: ['FULFILLED', 'EXPIRED'] } },
    _count: { _all: true },
  });
  const fulfilled = groups.find((g) => g.status === 'FULFILLED')?._count._all ?? 0;
  const closed = groups.reduce((n, g) => n + g._count._all, 0);
  return { rate: closed === 0 ? null : fulfilled / closed, fulfilled, closed };
}

export async function getOverview(user: AuthUser, now = new Date()) {
  const hospitalId = staffHospitalId(user);
  const since = new Date(now.getTime() - DASHBOARD.KPI_WINDOW_DAYS * DAY_MS);

  const [location, activeRequests, availability, firstAccept, fulfilment] = await Promise.all([
    hospitalLocation(hospitalId),
    prisma.bloodRequest.count({ where: { hospitalId, status: 'OPEN' } }),
    availabilityByGroup(hospitalId, now),
    medianFirstAccept(hospitalId, since),
    fulfilmentRate(hospitalId, since),
  ]);

  return {
    hospital: { id: hospitalId, location },
    windowDays: DASHBOARD.KPI_WINDOW_DAYS,
    nearbyRadiusKm: DASHBOARD.NEARBY_RADIUS_KM,
    kpis: {
      activeRequests,
      eligibleNearby: Object.values(availability).reduce((a, b) => a + b, 0),
      medianFirstAcceptSeconds: firstAccept.seconds,
      firstAcceptSample: firstAccept.requests,
      fulfilmentRate: fulfilment.rate,
      fulfilled: fulfilment.fulfilled,
      closed: fulfilment.closed,
    },
    availability: BLOOD_GROUPS.map((bloodGroup) => ({ bloodGroup, eligible: availability[bloodGroup] })),
  };
}

/**
 * Eligible donors within DENSITY_RADIUS_KM, counted per grid cell. ST_SnapToGrid moves each
 * point to the nearest node of a fixed lat/lng grid, so a node is the centre of its cell.
 * Only cell centres and counts leave the database, and cells below the minimum are dropped:
 * the response can't be used to locate an individual donor.
 */
export async function getDonorDensity(user: AuthUser, now = new Date()) {
  const hospitalId = staffHospitalId(user);
  const cell = DASHBOARD.DENSITY_CELL_DEG;

  const rows = await prisma.$queryRaw<{ lat: number; lng: number; count: number }[]>`
    SELECT ST_Y(c."node") AS "lat", ST_X(c."node") AS "lng", c."count"
    FROM (
      SELECT ST_SnapToGrid(d."location"::geometry, ${cell}::float8, ${cell}::float8) AS "node",
             count(*)::int AS "count"
      FROM "Hospital" h
      JOIN "DonorProfile" d ON ST_DWithin(d."location", h."location", ${DASHBOARD.DENSITY_RADIUS_KM * 1000})
      WHERE h."id" = ${hospitalId}::uuid
        AND ${profileEligibleSql(now)}
      GROUP BY 1
    ) c
    WHERE c."count" >= ${DASHBOARD.DENSITY_MIN_DONORS_PER_CELL}
    ORDER BY c."count" DESC
  `;

  // Snapping leaves float noise (30.375000000000004); round to the grid's precision.
  const round = (x: number) => Math.round(x / cell) * cell;
  return {
    cellDeg: cell,
    radiusKm: DASHBOARD.DENSITY_RADIUS_KM,
    minPerCell: DASHBOARD.DENSITY_MIN_DONORS_PER_CELL,
    cells: rows.map((r) => ({ lat: Number(round(r.lat).toFixed(6)), lng: Number(round(r.lng).toFixed(6)), count: r.count })),
  };
}
