import type { Express } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { MATCHING, RATE_LIMITS } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { requestEvents } from '../src/modules/requests/requestEvents.js';
import { createHospital, loginAs } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>['agent'];

const inHours = (h: number) => new Date(Date.now() + h * 60 * 60 * 1000).toISOString();

const body = (over: Record<string, unknown> = {}) => ({
  patientInitials: 'r.k.',
  bloodGroup: 'B+',
  unitsNeeded: 2,
  urgency: 'CRITICAL',
  neededBy: inHours(6),
  notes: 'Ward 4, ask for Dr. Mehta',
  ...over,
});

let app: Express;
let hospitalId: string;
let otherHospitalId: string;
let staff: Agent;
let otherStaff: Agent;
let family: Agent;
let otherFamily: Agent;
const opened = vi.fn();

beforeEach(async () => {
  app = createApp();
  hospitalId = (await createHospital({ name: 'Civil Ambala' })).id;
  otherHospitalId = (await createHospital({ name: 'GMCH Chandigarh' })).id;
  ({ agent: staff } = await loginAs(app, 'HOSPITAL_STAFF', { hospitalId }));
  ({ agent: otherStaff } = await loginAs(app, 'HOSPITAL_STAFF', { hospitalId: otherHospitalId }));
  ({ agent: family } = await loginAs(app, 'FAMILY'));
  ({ agent: otherFamily } = await loginAs(app, 'FAMILY'));
  opened.mockReset();
  requestEvents.on('request.opened', opened);
});

afterEach(() => {
  requestEvents.off('request.opened', opened);
});

async function familyRequest() {
  const res = await family.post('/api/requests').send(body({ hospitalId }));
  expect(res.status).toBe(201);
  return res.body.request.id as string;
}

describe('POST /api/requests — hospital staff', () => {
  it('creates an OPEN request for their own hospital and emits request.opened', async () => {
    const res = await staff.post('/api/requests').send(body());
    expect(res.status).toBe(201);
    expect(res.body.request).toMatchObject({
      hospitalId,
      source: 'HOSPITAL',
      status: 'OPEN',
      bloodGroup: 'B+',
      patientInitials: 'R.K.',
      currentRadiusKm: MATCHING.RADIUS_LADDER_KM[0],
    });
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith({ requestId: res.body.request.id });

    // Event fires after commit: the row is already readable.
    const row = await prisma.bloodRequest.findUnique({ where: { id: res.body.request.id } });
    expect(row?.bloodGroup).toBe('B_POS');
  });

  it("can't raise a request for another hospital", async () => {
    const res = await staff.post('/api/requests').send(body({ hospitalId: otherHospitalId }));
    expect(res.status).toBe(400);
    expect(opened).not.toHaveBeenCalled();
  });

  it('403 if their hospital is not verified', async () => {
    const pending = await createHospital({ status: 'PENDING' });
    const { agent } = await loginAs(app, 'HOSPITAL_STAFF', { hospitalId: pending.id });
    const res = await agent.post('/api/requests').send(body());
    expect(res.status).toBe(403);
    expect(await prisma.bloodRequest.count()).toBe(0);
  });

  it('validates input', async () => {
    const res = await staff.post('/api/requests').send(
      body({ unitsNeeded: 0, neededBy: inHours(-1), bloodGroup: 'X', patientInitials: 'Rahul Kumar Sharma' }),
    );
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((i: { path: string[] }) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(['unitsNeeded', 'neededBy', 'bloodGroup', 'patientInitials']));
  });

  it('rejects neededBy too far in the future', async () => {
    const res = await staff.post('/api/requests').send(body({ neededBy: inHours(24 * 30) }));
    expect(res.status).toBe(400);
  });

  it(`rate limits per user after ${RATE_LIMITS.REQUEST_CREATE.MAX} requests`, async () => {
    for (let i = 0; i < RATE_LIMITS.REQUEST_CREATE.MAX; i++) {
      await staff.post('/api/requests').send(body()).expect(201);
    }
    expect((await staff.post('/api/requests').send(body())).status).toBe(429);
    // Same IP, different user: not blocked.
    expect((await otherStaff.post('/api/requests').send(body())).status).toBe(201);
  });
});

describe('POST /api/requests — family', () => {
  it('creates a PENDING_VERIFICATION request and does NOT emit request.opened', async () => {
    const res = await family.post('/api/requests').send(body({ hospitalId }));
    expect(res.status).toBe(201);
    expect(res.body.request).toMatchObject({ source: 'FAMILY', status: 'PENDING_VERIFICATION', hospitalId });
    expect(opened).not.toHaveBeenCalled();
  });

  it('requires a hospitalId', async () => {
    expect((await family.post('/api/requests').send(body())).status).toBe(400);
  });

  it.each(['PENDING', 'REJECTED'] as const)('400 for a %s hospital', async (status) => {
    const h = await createHospital({ status });
    const res = await family.post('/api/requests').send(body({ hospitalId: h.id }));
    expect(res.status).toBe(400);
  });

  it('400 for a hospital that does not exist', async () => {
    const res = await family
      .post('/api/requests')
      .send(body({ hospitalId: '00000000-0000-4000-8000-000000000000' }));
    expect(res.status).toBe(400);
  });

  it('donors cannot raise requests', async () => {
    const { agent: donor } = await loginAs(app, 'DONOR');
    expect((await donor.post('/api/requests').send(body({ hospitalId }))).status).toBe(403);
  });
});

describe('confirm / reject (hospital staff)', () => {
  it('confirm: PENDING_VERIFICATION -> OPEN and emits request.opened', async () => {
    const id = await familyRequest();
    const res = await staff.post(`/api/requests/${id}/confirm`);
    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe('OPEN');
    expect(opened).toHaveBeenCalledWith({ requestId: id });
  });

  it('staff of a different hospital get 404 (no existence leak)', async () => {
    const id = await familyRequest();
    expect((await otherStaff.post(`/api/requests/${id}/confirm`)).status).toBe(404);
    expect((await otherStaff.post(`/api/requests/${id}/reject`).send({ reason: 'Not ours' })).status).toBe(404);
  });

  it('family cannot confirm their own request', async () => {
    const id = await familyRequest();
    expect((await family.post(`/api/requests/${id}/confirm`)).status).toBe(403);
  });

  it('confirming twice is an illegal transition (409), event fires once', async () => {
    const id = await familyRequest();
    await staff.post(`/api/requests/${id}/confirm`).expect(200);
    const res = await staff.post(`/api/requests/${id}/confirm`);
    expect(res.status).toBe(409);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('cannot reject a hospital-raised OPEN request', async () => {
    const created = await staff.post('/api/requests').send(body());
    const res = await staff.post(`/api/requests/${created.body.request.id}/reject`).send({ reason: 'oops' });
    expect(res.status).toBe(409);
  });

  it('reject requires a reason; the family sees it', async () => {
    const id = await familyRequest();
    expect((await staff.post(`/api/requests/${id}/reject`).send({})).status).toBe(400);

    const res = await staff.post(`/api/requests/${id}/reject`).send({ reason: 'No such patient admitted' });
    expect(res.body.request).toMatchObject({ status: 'REJECTED', rejectionReason: 'No such patient admitted' });

    const mine = await family.get('/api/family/requests');
    expect(mine.body.requests[0]).toMatchObject({ status: 'REJECTED', rejectionReason: 'No such patient admitted' });

    // Terminal: can't be confirmed afterwards.
    expect((await staff.post(`/api/requests/${id}/confirm`)).status).toBe(409);
    expect(opened).not.toHaveBeenCalled();
  });
});

describe('cancel', () => {
  it('staff cancel their hospital request; cancelling again is 409', async () => {
    const created = await staff.post('/api/requests').send(body());
    const id = created.body.request.id;
    const res = await staff.post(`/api/requests/${id}/cancel`);
    expect(res.body.request.status).toBe('CANCELLED');
    expect((await staff.post(`/api/requests/${id}/cancel`)).status).toBe(409);
  });

  it('family cancel their own request; other family users and other hospitals cannot', async () => {
    const id = await familyRequest();
    expect((await otherFamily.post(`/api/requests/${id}/cancel`)).status).toBe(404);
    expect((await otherStaff.post(`/api/requests/${id}/cancel`)).status).toBe(404);
    expect((await family.post(`/api/requests/${id}/cancel`)).body.request.status).toBe('CANCELLED');
  });

  it('a cancelled request cannot be confirmed', async () => {
    const id = await familyRequest();
    await family.post(`/api/requests/${id}/cancel`).expect(200);
    expect((await staff.post(`/api/requests/${id}/confirm`)).status).toBe(409);
  });

  it('confirm racing cancel: the row lock lets exactly one win', async () => {
    const id = await familyRequest();
    const [confirm, cancel] = await Promise.all([
      staff.post(`/api/requests/${id}/confirm`),
      family.post(`/api/requests/${id}/cancel`),
    ]);
    const statuses = [confirm.status, cancel.status];

    const row = await prisma.bloodRequest.findUniqueOrThrow({ where: { id } });
    if (confirm.status === 200) {
      // Confirm went first; OPEN -> CANCELLED is legal, so cancel also succeeds after it.
      expect(cancel.status).toBe(200);
      expect(row.status).toBe('CANCELLED');
      expect(opened).toHaveBeenCalledTimes(1);
    } else {
      // Cancel went first; confirming a CANCELLED request is illegal.
      expect(statuses).toEqual([409, 200]);
      expect(row.status).toBe('CANCELLED');
      expect(opened).not.toHaveBeenCalled();
    }
  });

  it('confirm waits for a concurrent writer holding the row lock, then sees its result', async () => {
    // Deterministic version of the race: we hold the lock ourselves, so the overlap is guaranteed.
    // Without FOR UPDATE in transition(), confirm would read the stale PENDING status, then
    // overwrite our CANCELLED with OPEN and return 200.
    const id = await familyRequest();
    let confirm!: Promise<{ status: number }>;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "BloodRequest" WHERE "id" = ${id}::uuid FOR UPDATE`;
      confirm = staff.post(`/api/requests/${id}/confirm`).then((r) => r);
      await new Promise((r) => setTimeout(r, 300)); // let confirm reach the database and block
      await tx.bloodRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
    });

    expect((await confirm).status).toBe(409);
    expect((await prisma.bloodRequest.findUniqueOrThrow({ where: { id } })).status).toBe('CANCELLED');
    expect(opened).not.toHaveBeenCalled();
  });

  it('two staff confirming at once: exactly one succeeds, event fires once', async () => {
    const id = await familyRequest();
    const { agent: staff2 } = await loginAs(app, 'HOSPITAL_STAFF', { hospitalId });
    const results = await Promise.all([
      staff.post(`/api/requests/${id}/confirm`),
      staff2.post(`/api/requests/${id}/confirm`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(opened).toHaveBeenCalledTimes(1);
  });
});

describe('reads', () => {
  it('GET /requests/:id: staff see the creator, family do not, outsiders get 404', async () => {
    const id = await familyRequest();

    const asStaff = await staff.get(`/api/requests/${id}`);
    expect(asStaff.status).toBe(200);
    expect(asStaff.body.request.createdBy).toHaveProperty('phone');
    expect(asStaff.body.request.hospital).toMatchObject({ name: 'Civil Ambala' });

    const asFamily = await family.get(`/api/requests/${id}`);
    expect(asFamily.status).toBe(200);
    expect(asFamily.body.request).not.toHaveProperty('createdBy');

    expect((await otherFamily.get(`/api/requests/${id}`)).status).toBe(404);
    expect((await otherStaff.get(`/api/requests/${id}`)).status).toBe(404);
    const { agent: donor } = await loginAs(app, 'DONOR');
    expect((await donor.get(`/api/requests/${id}`)).status).toBe(404);

    const { agent: admin } = await loginAs(app, 'ADMIN');
    expect((await admin.get(`/api/requests/${id}`)).status).toBe(200);
  });

  it('GET /hospital/requests: own hospital only, filter by status', async () => {
    await familyRequest();
    await staff.post('/api/requests').send(body()).expect(201);
    await otherStaff.post('/api/requests').send(body()).expect(201);

    const all = await staff.get('/api/hospital/requests');
    expect(all.body.requests).toHaveLength(2);
    expect(all.body.requests.every((r: { hospitalId: string }) => r.hospitalId === hospitalId)).toBe(true);

    const pending = await staff.get('/api/hospital/requests').query({ status: 'PENDING_VERIFICATION' });
    expect(pending.body.requests).toHaveLength(1);
    expect(pending.body.requests[0].source).toBe('FAMILY');

    expect((await staff.get('/api/hospital/requests').query({ status: 'NOPE' })).status).toBe(400);
    expect((await family.get('/api/hospital/requests')).status).toBe(403);
  });

  it("GET /family/requests: only the caller's requests", async () => {
    await familyRequest();
    await otherFamily.post('/api/requests').send(body({ hospitalId })).expect(201);
    const res = await family.get('/api/family/requests');
    expect(res.body.requests).toHaveLength(1);
    expect((await staff.get('/api/family/requests')).status).toBe(403);
  });
});
