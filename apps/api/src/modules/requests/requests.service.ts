import { MATCHING } from '../../config/rules.js';
import { fromDbBloodGroup, toDbBloodGroup } from '../../domain/compatibility.js';
import { assertTransition } from '../../domain/requestStatus.js';
import { CONTACT_VISIBLE_STATUSES, COVERING_STATUSES } from '../../domain/responseStatus.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { RequestStatus, ResponseStatus } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../types/express.js';
import { getActivity } from './activity.js';
import { cancelResponses, emitSystemCancelled, getProgress, getProgressMany, type CancelledResponse } from './progress.js';
import { requestEvents } from './requestEvents.js';
import type { CreateRequestInput } from './requests.schemas.js';

const requestSelect = {
  id: true,
  hospitalId: true,
  createdById: true,
  source: true,
  patientInitials: true,
  bloodGroup: true,
  unitsNeeded: true,
  urgency: true,
  status: true,
  currentRadiusKm: true,
  needsEscalation: true,
  neededBy: true,
  notes: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
  hospital: { select: { id: true, name: true, address: true, city: true, phone: true } },
  createdBy: { select: { id: true, name: true, phone: true } },
} as const satisfies Prisma.BloodRequestSelect;

type RequestRow = Prisma.BloodRequestGetPayload<{ select: typeof requestSelect }>;

/** Minimal fields needed to authorise an action on a request. */
export interface RequestRef {
  hospitalId: string;
  createdById: string;
}

// ---------- access rules ----------

export const isStaffOf = (user: AuthUser, req: Pick<RequestRef, 'hospitalId'>) =>
  user.role === 'HOSPITAL_STAFF' && user.hospitalId !== null && user.hospitalId === req.hospitalId;

const isCreator = (user: AuthUser, req: RequestRef) => user.id === req.createdById;

const canView = (user: AuthUser, req: RequestRef) =>
  user.role === 'ADMIN' || isStaffOf(user, req) || (user.role === 'FAMILY' && isCreator(user, req));

const canCancel = (user: AuthUser, req: RequestRef) =>
  isStaffOf(user, req) || (user.role === 'FAMILY' && isCreator(user, req));

// 404, not 403: don't reveal that a request exists to someone who can't see it.
const notFound = () => AppError.notFound('Request not found');

/** Can this user follow the request (GET it, join its socket room)? Donors: only if alerted for it. */
export async function canAccessRequest(user: AuthUser, requestId: string): Promise<boolean> {
  if (user.role === 'DONOR') {
    const response = await prisma.donorResponse.findUnique({
      where: { requestId_donorId: { requestId, donorId: user.id } },
      select: { id: true },
    });
    return response !== null;
  }
  const req = await prisma.bloodRequest.findUnique({
    where: { id: requestId },
    select: { hospitalId: true, createdById: true },
  });
  return req !== null && canView(user, req);
}

// ---------- views ----------

/**
 * Base view for staff, admin and family. Family users don't see who created it; staff and
 * admin do, so they can phone a family to verify a request.
 */
function toView(row: RequestRow, user: AuthUser) {
  const { createdBy, ...rest } = row;
  const showCreator = user.role === 'HOSPITAL_STAFF' || user.role === 'ADMIN';
  return {
    ...rest,
    bloodGroup: fromDbBloodGroup(row.bloodGroup),
    ...(showCreator && { createdBy }),
  };
}

export type RequestView = ReturnType<typeof toView>;

/**
 * Donors the hospital may identify. Privacy by design: only donors who accepted (and what came
 * after). Donors who were merely notified or declined are counts, never names or phones.
 */
async function committedDonors(requestId: string, hospitalId: string) {
  const [rows, geo] = await Promise.all([prisma.donorResponse.findMany({
    where: { requestId, status: { in: [...CONTACT_VISIBLE_STATUSES] } },
    orderBy: { respondedAt: 'asc' },
    select: {
      id: true,
      status: true,
      respondedAt: true,
      donor: { select: { userId: true, bloodGroup: true, user: { select: { name: true, phone: true } } } },
    },
  }), committedDonorGeo(requestId, hospitalId)]);
  return rows.map((r) => ({
    responseId: r.id,
    donorId: r.donor.userId,
    name: r.donor.user.name,
    phone: r.donor.user.phone,
    bloodGroup: fromDbBloodGroup(r.donor.bloodGroup),
    status: r.status,
    respondedAt: r.respondedAt,
    ...(geo.get(r.donor.userId) ?? { location: null, distanceKm: null }),
  }));
}

/** Rounded to 3 decimals (~100 m): enough for a map pin, not a doorstep. */
const roundCoord = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Approximate location + distance to the hospital for donors who accepted, so the console map
 * can show who is coming from where. Never for donors who were only alerted or declined.
 */
async function committedDonorGeo(requestId: string, hospitalId: string) {
  const rows = await prisma.$queryRaw<{ donorId: string; lat: number; lng: number; distanceKm: number | null }[]>`
    SELECT d."userId"::text AS "donorId",
           ST_Y(d."location"::geometry) AS "lat", ST_X(d."location"::geometry) AS "lng",
           ST_Distance(d."location", h."location") / 1000 AS "distanceKm"
    FROM "DonorResponse" r
    JOIN "DonorProfile" d ON d."userId" = r."donorId"
    JOIN "Hospital" h ON h."id" = ${hospitalId}::uuid
    WHERE r."requestId" = ${requestId}::uuid
      AND r."status"::text IN (${Prisma.join([...CONTACT_VISIBLE_STATUSES])})
      AND d."location" IS NOT NULL
  `;
  return new Map(
    rows.map((g) => [
      g.donorId,
      {
        location: { lat: roundCoord(g.lat), lng: roundCoord(g.lng) },
        distanceKm: g.distanceKm == null ? null : Math.round(g.distanceKm * 10) / 10,
      },
    ]),
  );
}

/** Hospital pin for staff/admin/family maps (hospital locations are public anyway). */
async function hospitalLocation(hospitalId: string): Promise<{ lat: number; lng: number } | null> {
  const [row] = await prisma.$queryRaw<{ lat: number; lng: number }[]>`
    SELECT ST_Y("location"::geometry) AS "lat", ST_X("location"::geometry) AS "lng"
    FROM "Hospital" WHERE "id" = ${hospitalId}::uuid AND "location" IS NOT NULL
  `;
  return row ?? null;
}

/**
 * What a donor alerted for this request sees. Before accepting: what's needed and roughly
 * where (hospital name, city, distance). After accepting: the hospital's address, phone,
 * map location and notes. No patient initials or creator details, ever.
 */
async function donorView(row: RequestRow, response: { id: string; status: ResponseStatus }, donorId: string) {
  const committed = (COVERING_STATUSES as readonly ResponseStatus[]).includes(response.status);
  const [geo] = await prisma.$queryRaw<{ distanceKm: number | null; lat: number | null; lng: number | null }[]>`
    SELECT ST_Distance(d."location", h."location") / 1000 AS "distanceKm",
           ST_Y(h."location"::geometry) AS "lat", ST_X(h."location"::geometry) AS "lng"
    FROM "Hospital" h LEFT JOIN "DonorProfile" d ON d."userId" = ${donorId}::uuid
    WHERE h."id" = ${row.hospitalId}::uuid
  `;
  const { hospital } = row;
  return {
    id: row.id,
    status: row.status,
    bloodGroup: fromDbBloodGroup(row.bloodGroup),
    unitsNeeded: row.unitsNeeded,
    urgency: row.urgency,
    neededBy: row.neededBy,
    distanceKm: geo?.distanceKm == null ? null : Math.round(geo.distanceKm * 10) / 10,
    myResponse: response,
    hospital: committed
      ? { id: hospital.id, name: hospital.name, city: hospital.city, address: hospital.address, phone: hospital.phone, lat: geo?.lat ?? null, lng: geo?.lng ?? null }
      : { id: hospital.id, name: hospital.name, city: hospital.city },
    ...(committed && { notes: row.notes }),
  };
}

export type DonorRequestView = Awaited<ReturnType<typeof donorView>>;

// ---------- create ----------

export async function createRequest(user: AuthUser, input: CreateRequestInput): Promise<RequestView> {
  let hospitalId: string;
  let source: 'HOSPITAL' | 'FAMILY';
  let status: RequestStatus;

  if (user.role === 'HOSPITAL_STAFF') {
    if (!user.hospitalId) throw AppError.forbidden('Staff account is not linked to a hospital');
    if (input.hospitalId && input.hospitalId !== user.hospitalId) {
      throw AppError.badRequest('Staff can only raise requests for their own hospital');
    }
    hospitalId = user.hospitalId;
    source = 'HOSPITAL';
    status = 'OPEN'; // verified hospital vouches for it -> live immediately
  } else if (user.role === 'FAMILY') {
    if (!input.hospitalId) throw AppError.badRequest('hospitalId is required');
    hospitalId = input.hospitalId;
    source = 'FAMILY';
    status = 'PENDING_VERIFICATION'; // live only after the hospital confirms
  } else {
    throw AppError.forbidden('Only hospital staff and family users can raise requests');
  }

  const hospital = await prisma.hospital.findUnique({
    where: { id: hospitalId },
    select: { verificationStatus: true },
  });
  if (!hospital || hospital.verificationStatus !== 'VERIFIED') {
    // Staff of a PENDING/REJECTED hospital can't broadcast to donors either.
    throw user.role === 'HOSPITAL_STAFF'
      ? AppError.forbidden('Your hospital is not verified yet')
      : AppError.badRequest('Hospital not found or not verified');
  }

  const row = await prisma.bloodRequest.create({
    data: {
      hospitalId,
      createdById: user.id,
      source,
      status,
      patientInitials: input.patientInitials,
      bloodGroup: toDbBloodGroup(input.bloodGroup),
      unitsNeeded: input.unitsNeeded,
      urgency: input.urgency,
      neededBy: input.neededBy,
      notes: input.notes ?? null,
      currentRadiusKm: MATCHING.RADIUS_LADDER_KM[0],
    },
    select: requestSelect,
  });

  requestEvents.emit('request.changed', { requestId: row.id });
  if (row.status === 'OPEN') requestEvents.emit('request.opened', { requestId: row.id });
  return toView(row, user);
}

// ---------- status transitions ----------

/**
 * The one way users change a request's status.
 * Locks the request row (SELECT ... FOR UPDATE) so concurrent actions on the same request
 * (confirm vs cancel, accept vs cancel) run one after the other, and the second one sees the
 * first one's result instead of a stale status.
 */
async function transition(
  user: AuthUser,
  id: string,
  to: RequestStatus,
  authorize: (user: AuthUser, req: RequestRef) => boolean,
  extra: Prisma.BloodRequestUpdateInput = {},
): Promise<RequestView> {
  const { row, cancelled, radiusKm } = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<(RequestRef & { status: RequestStatus; currentRadiusKm: number })[]>`
      SELECT "status", "currentRadiusKm",
             "hospitalId"::text AS "hospitalId", "createdById"::text AS "createdById"
      FROM "BloodRequest"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (!locked || !authorize(user, locked)) throw notFound();
    assertTransition(locked.status, to);

    const row = await tx.bloodRequest.update({
      where: { id },
      data: { status: to, ...extra },
      select: requestSelect,
    });
    // A cancelled request releases everyone still waiting or on their way.
    const cancelled: CancelledResponse[] = to === 'CANCELLED' ? await cancelResponses(tx, id) : [];
    return { row, cancelled, radiusKm: locked.currentRadiusKm };
  });

  // After commit, never inside the transaction.
  emitSystemCancelled(id, cancelled);
  requestEvents.emit('request.changed', { requestId: id });
  if (to === 'OPEN') requestEvents.emit('request.opened', { requestId: id });
  if (to === 'CANCELLED') requestEvents.emit('request.matchingStopped', { requestId: id, radiusKm });
  return toView(row, user);
}

export const confirmRequest = (user: AuthUser, id: string) => transition(user, id, 'OPEN', isStaffOf);

export const rejectRequest = (user: AuthUser, id: string, reason: string) =>
  transition(user, id, 'REJECTED', isStaffOf, { rejectionReason: reason });

export const cancelRequest = (user: AuthUser, id: string) => transition(user, id, 'CANCELLED', canCancel);

// ---------- reads ----------

/**
 * Role-shaped request detail:
 *   staff/admin: request + progress counts + identities of donors who accepted
 *   family:      request + progress counts (never donor details)
 *   donor:       donorView (hospital contact only after accepting)
 */
export async function getRequest(user: AuthUser, id: string) {
  const row = await prisma.bloodRequest.findUnique({ where: { id }, select: requestSelect });
  if (!row) throw notFound();

  if (user.role === 'DONOR') {
    const response = await prisma.donorResponse.findUnique({
      where: { requestId_donorId: { requestId: id, donorId: user.id } },
      select: { id: true, status: true },
    });
    if (!response) throw notFound();
    return donorView(row, response, user.id);
  }

  if (!canView(user, row)) throw notFound();
  const [progress, location] = await Promise.all([
    getProgress(prisma, id, row.unitsNeeded),
    hospitalLocation(row.hospitalId),
  ]);
  const view = { ...toView(row, user), hospital: { ...row.hospital, location }, progress };
  if (user.role === 'FAMILY') return view;
  const [donors, activity] = await Promise.all([committedDonors(id, row.hospitalId), getActivity(row)]);
  return { ...view, donors, activity };
}

/** List rows + live counters, so dashboards render without one request per card. */
async function withProgress(user: AuthUser, rows: RequestRow[]) {
  const progress = await getProgressMany(prisma, rows);
  return rows.map((r) => ({ ...toView(r, user), progress: progress.get(r.id)! }));
}

/**
 * The donor's live alerts (GET /donors/me/alerts), so the app can show an incoming alert or an
 * active commitment after a reload, not only when a socket event arrives.
 *   NOTIFIED on an OPEN request: still waiting for an answer.
 *   ACCEPTED / ARRIVED on OPEN or FULFILLED: on the way (buffer donors stay after FULFILLED).
 * Same privacy-shaped donorView as GET /requests/:id. Newest first.
 */
export async function listDonorAlerts(user: AuthUser): Promise<DonorRequestView[]> {
  const responses = await prisma.donorResponse.findMany({
    where: {
      donorId: user.id,
      OR: [
        { status: 'NOTIFIED', request: { status: 'OPEN' } },
        { status: { in: ['ACCEPTED', 'ARRIVED'] }, request: { status: { in: ['OPEN', 'FULFILLED'] } } },
      ],
    },
    orderBy: { notifiedAt: 'desc' },
    take: 10, // a donor is alerted at most once per cooldown window; 10 is plenty
    select: { id: true, status: true, request: { select: requestSelect } },
  });
  return Promise.all(responses.map(({ request, ...response }) => donorView(request, response, user.id)));
}

export async function listHospitalRequests(user: AuthUser, status?: RequestStatus) {
  if (!user.hospitalId) throw AppError.forbidden('Staff account is not linked to a hospital');
  const rows = await prisma.bloodRequest.findMany({
    where: { hospitalId: user.hospitalId, ...(status && { status }) },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: requestSelect,
  });
  return withProgress(user, rows);
}

export async function listFamilyRequests(user: AuthUser) {
  const rows = await prisma.bloodRequest.findMany({
    where: { createdById: user.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: requestSelect,
  });
  return withProgress(user, rows);
}
