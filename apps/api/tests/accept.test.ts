import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ACCEPTANCE } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { requestEvents } from '../src/modules/requests/requestEvents.js';
import { AMBALA, createDonor, createRequest, createStaff, daysAgo, notifyDonors } from './fixtures/donors.js';
import { authCookie, createHospital, loginAs } from './helpers.js';

const app = createApp();
let hospitalId: string;
let staffCookie: string;
const stopped = vi.fn();

beforeEach(async () => {
  hospitalId = (await createHospital({ name: 'Civil Ambala', location: AMBALA })).id;
  staffCookie = authCookie(await createStaff(hospitalId));
  stopped.mockReset();
  requestEvents.on('request.matchingStopped', stopped);
});

afterEach(() => {
  requestEvents.off('request.matchingStopped', stopped);
});

const donorCookie = (id: string) => authCookie({ id, role: 'DONOR' });
const accept = (requestId: string, donorId: string) =>
  request(app).post(`/api/requests/${requestId}/accept`).set('Cookie', donorCookie(donorId));

/** An OPEN request with `n` notified donors. */
async function setup(unitsNeeded: number, n: number) {
  const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded });
  const donors: string[] = [];
  for (let i = 0; i < n; i++) donors.push(await createDonor({ km: 1 + i * 0.1 }));
  await notifyDonors(req.id, donors);
  return { requestId: req.id, donors };
}

const statuses = async (requestId: string) =>
  (await prisma.donorResponse.findMany({ where: { requestId } })).map((r) => r.status).sort();

describe('POST /requests/:id/accept', () => {
  it('accepts and reveals the hospital contact only after accepting', async () => {
    const { requestId, donors } = await setup(1, 1);
    const donor = donors[0]!;

    const before = await request(app).get(`/api/requests/${requestId}`).set('Cookie', donorCookie(donor));
    expect(before.status).toBe(200);
    expect(before.body.request.hospital).toEqual({ id: hospitalId, name: 'Civil Ambala', city: 'Ambala' });
    expect(before.body.request).not.toHaveProperty('notes');
    expect(before.body.request).not.toHaveProperty('patientInitials');
    expect(before.body.request.distanceKm).toBeCloseTo(1, 0);

    const res = await accept(requestId, donor);
    expect(res.status).toBe(200);
    expect(res.body.request.myResponse.status).toBe('ACCEPTED');
    expect(res.body.request.hospital).toMatchObject({
      address: 'Ambala Cantt',
      phone: '0171-0000000',
      lat: expect.closeTo(AMBALA.lat, 5),
      lng: expect.closeTo(AMBALA.lng, 5),
    });
    expect(res.body.request).toHaveProperty('notes');
    expect(res.body.request).not.toHaveProperty('patientInitials');
  });

  it('hospital sees a donor\'s name and phone only after they accept; family never does', async () => {
    const { agent: family, user: familyUser } = await loginAs(app, 'FAMILY');
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 2 });
    await prisma.bloodRequest.update({ where: { id: req.id }, data: { createdById: familyUser.id, source: 'FAMILY' } });
    const [a, b] = [await createDonor({ name: 'Asha' }), await createDonor({ name: 'Bilal' })];
    await notifyDonors(req.id, [a, b]);

    const staffView = () => request(app).get(`/api/requests/${req.id}`).set('Cookie', staffCookie);

    let res = await staffView();
    expect(res.body.request.donors).toEqual([]); // notified donors are anonymous
    expect(res.body.request.progress).toMatchObject({ notified: 2, confirmed: 0, unitsNeeded: 2, cap: 3 });

    await accept(req.id, a).expect(200);
    res = await staffView();
    expect(res.body.request.donors).toEqual([
      expect.objectContaining({ name: 'Asha', phone: '+91 90000 00000', status: 'ACCEPTED', bloodGroup: 'O+' }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain('Bilal');

    const fam = await family.get(`/api/requests/${req.id}`);
    expect(fam.body.request.progress).toMatchObject({ confirmed: 1, unitsNeeded: 2 });
    expect(fam.body.request).not.toHaveProperty('donors');
    expect(JSON.stringify(fam.body)).not.toContain('Asha');
  });

  it(`caps at unitsNeeded + ${ACCEPTANCE.BUFFER}, then releases everyone still waiting`, async () => {
    const { requestId, donors } = await setup(2, 5);

    for (const d of donors.slice(0, 3)) await accept(requestId, d).expect(200);
    expect(stopped).toHaveBeenCalledExactlyOnceWith({ requestId, radiusKm: 5 });

    // Remaining NOTIFIED donors were cancelled by the system at the moment the cap was hit.
    expect(await statuses(requestId)).toEqual(
      ['ACCEPTED', 'ACCEPTED', 'ACCEPTED', 'CANCELLED_BY_SYSTEM', 'CANCELLED_BY_SYSTEM'].sort(),
    );
    const late = await accept(requestId, donors[3]!);
    expect(late.status).toBe(409);
    expect(late.body.error).toMatchObject({ code: 'ALREADY_COVERED', message: expect.stringMatching(/thank you/i) });
  });

  it('10 simultaneous accepts on a 2-unit request -> exactly 3 accepted (2 + buffer)', async () => {
    const { requestId, donors } = await setup(2, 10);

    const results = await Promise.all(donors.map((d) => accept(requestId, d)));

    const codes = results.map((r) => r.status);
    expect(codes.filter((c) => c === 200)).toHaveLength(3);
    expect(codes.filter((c) => c === 409)).toHaveLength(7);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'ALREADY_COVERED')).toBe(true);

    const rows = await prisma.donorResponse.groupBy({ by: ['status'], where: { requestId }, _count: { _all: true } });
    expect(Object.fromEntries(rows.map((r) => [r.status, r._count._all]))).toEqual({
      ACCEPTED: 3,
      CANCELLED_BY_SYSTEM: 7,
    });
    expect(stopped).toHaveBeenCalledOnce();
  });

  it('is idempotent for the same donor (double tap)', async () => {
    const { requestId, donors } = await setup(1, 3);
    const [first, second] = await Promise.all([accept(requestId, donors[0]!), accept(requestId, donors[0]!)]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect((await statuses(requestId)).filter((s) => s === 'ACCEPTED')).toHaveLength(1);
  });

  it('404 for a donor who was not alerted for this request', async () => {
    const { requestId } = await setup(1, 1);
    const stranger = await createDonor();
    expect((await accept(requestId, stranger)).status).toBe(404);
  });

  it('409 ALREADY_COMMITTED when the donor already accepted another open request', async () => {
    const donor = await createDonor();
    const r1 = await createRequest({ hospitalId, group: 'O+' });
    const r2 = await createRequest({ hospitalId, group: 'O+' });
    await notifyDonors(r1.id, [donor]);
    await notifyDonors(r2.id, [donor]);

    await accept(r1.id, donor).expect(200);
    const res = await accept(r2.id, donor);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_COMMITTED');
  });

  it('409 NOT_ELIGIBLE if the donor gave blood since the alert went out', async () => {
    const { requestId, donors } = await setup(1, 1);
    await prisma.donorProfile.update({ where: { userId: donors[0]! }, data: { lastDonationAt: daysAgo(3, new Date()) } });
    const res = await accept(requestId, donors[0]!);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'NOT_ELIGIBLE', details: { reasons: ['DONATION_INTERVAL'] } });
  });

  it('409 once the request is cancelled; cancelling releases notified and accepted donors', async () => {
    const { requestId, donors } = await setup(2, 3);
    await accept(requestId, donors[0]!).expect(200);

    await request(app).post(`/api/requests/${requestId}/cancel`).set('Cookie', staffCookie).expect(200);
    expect(await statuses(requestId)).toEqual(['CANCELLED_BY_SYSTEM', 'CANCELLED_BY_SYSTEM', 'CANCELLED_BY_SYSTEM']);
    expect(stopped).toHaveBeenCalledWith({ requestId, radiusKm: 5 });
    expect((await accept(requestId, donors[1]!)).status).toBe(409);
  });

  it('only donors can accept', async () => {
    const { requestId } = await setup(1, 1);
    const res = await request(app).post(`/api/requests/${requestId}/accept`).set('Cookie', staffCookie);
    expect(res.status).toBe(403);
  });
});

describe('POST /requests/:id/decline', () => {
  it('declines; does not count towards the cap; is idempotent', async () => {
    const { requestId, donors } = await setup(1, 2);
    const decline = () =>
      request(app).post(`/api/requests/${requestId}/decline`).set('Cookie', donorCookie(donors[0]!));

    expect((await decline()).body.response.status).toBe('DECLINED');
    expect((await decline()).status).toBe(200);
    await accept(requestId, donors[1]!).expect(200);
    expect(await statuses(requestId)).toEqual(['ACCEPTED', 'DECLINED']);
  });

  it('cannot decline after accepting (hospital records a NO_SHOW instead)', async () => {
    const { requestId, donors } = await setup(1, 1);
    await accept(requestId, donors[0]!).expect(200);
    const res = await request(app).post(`/api/requests/${requestId}/decline`).set('Cookie', donorCookie(donors[0]!));
    expect(res.status).toBe(409);
  });
});
