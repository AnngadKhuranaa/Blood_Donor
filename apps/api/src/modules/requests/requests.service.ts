import { MATCHING } from '../../config/rules.js';
import { fromDbBloodGroup, toDbBloodGroup } from '../../domain/compatibility.js';
import { assertTransition } from '../../domain/requestStatus.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { RequestStatus } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../types/express.js';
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
interface RequestRef {
  hospitalId: string;
  createdById: string;
}

// ---------- access rules ----------

const isStaffOf = (user: AuthUser, req: RequestRef) =>
  user.role === 'HOSPITAL_STAFF' && user.hospitalId !== null && user.hospitalId === req.hospitalId;

const isCreator = (user: AuthUser, req: RequestRef) => user.id === req.createdById;

const canView = (user: AuthUser, req: RequestRef) =>
  user.role === 'ADMIN' || isStaffOf(user, req) || (user.role === 'FAMILY' && isCreator(user, req));

const canCancel = (user: AuthUser, req: RequestRef) =>
  isStaffOf(user, req) || (user.role === 'FAMILY' && isCreator(user, req));

// 404, not 403: don't reveal that a request exists to someone who can't see it.
const notFound = () => AppError.notFound('Request not found');

// ---------- view ----------

/**
 * Family users see their own request but not who at the hospital/family created it
 * (and, later, never donor contact details). Staff and admin see the creator so they can
 * phone a family to verify a request.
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

  if (row.status === 'OPEN') requestEvents.emit('request.opened', { requestId: row.id });
  return toView(row, user);
}

// ---------- status transitions ----------

/**
 * The one way to change a request's status.
 * Locks the request row (SELECT ... FOR UPDATE) so concurrent actions on the same request
 * (confirm vs cancel now; accept vs cancel later) run one after the other, and the second
 * one sees the first one's result instead of a stale status.
 */
async function transition(
  user: AuthUser,
  id: string,
  to: RequestStatus,
  authorize: (user: AuthUser, req: RequestRef) => boolean,
  extra: Prisma.BloodRequestUpdateInput = {},
): Promise<RequestView> {
  const row = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<(RequestRef & { status: RequestStatus })[]>`
      SELECT "status", "hospitalId"::text AS "hospitalId", "createdById"::text AS "createdById"
      FROM "BloodRequest"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    if (!locked || !authorize(user, locked)) throw notFound();
    assertTransition(locked.status, to);

    return tx.bloodRequest.update({
      where: { id },
      data: { status: to, ...extra },
      select: requestSelect,
    });
  });

  // After commit, never inside the transaction.
  if (to === 'OPEN') requestEvents.emit('request.opened', { requestId: row.id });
  return toView(row, user);
}

export const confirmRequest = (user: AuthUser, id: string) => transition(user, id, 'OPEN', isStaffOf);

export const rejectRequest = (user: AuthUser, id: string, reason: string) =>
  transition(user, id, 'REJECTED', isStaffOf, { rejectionReason: reason });

export const cancelRequest = (user: AuthUser, id: string) => transition(user, id, 'CANCELLED', canCancel);

// ---------- reads ----------

export async function getRequest(user: AuthUser, id: string): Promise<RequestView> {
  const row = await prisma.bloodRequest.findUnique({ where: { id }, select: requestSelect });
  if (!row || !canView(user, row)) throw notFound();
  return toView(row, user);
}

export async function listHospitalRequests(user: AuthUser, status?: RequestStatus): Promise<RequestView[]> {
  if (!user.hospitalId) throw AppError.forbidden('Staff account is not linked to a hospital');
  const rows = await prisma.bloodRequest.findMany({
    where: { hospitalId: user.hospitalId, ...(status && { status }) },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: requestSelect,
  });
  return rows.map((r) => toView(r, user));
}

export async function listFamilyRequests(user: AuthUser): Promise<RequestView[]> {
  const rows = await prisma.bloodRequest.findMany({
    where: { createdById: user.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: requestSelect,
  });
  return rows.map((r) => toView(r, user));
}
