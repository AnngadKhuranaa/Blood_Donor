import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { AMBALA, createDonor, createRequest, createStaff, notifyDonors } from './fixtures/donors.js';
import { authCookie, createHospital, loginAs } from './helpers.js';

/** What the hospital console, family status page and dashboards read (Prompt 11). */

const app = createApp();
let hospitalId: string;
let staffCookie: string;

const donorCookie = (id: string) => authCookie({ id, role: 'DONOR' });

beforeEach(async () => {
  hospitalId = (await createHospital({ name: 'Civil Ambala', location: AMBALA })).id;
  staffCookie = authCookie(await createStaff(hospitalId));
});

/** OPEN request with 4 alerted donors: one accepts and arrives, one accepts, one declines, one waits. */
async function busyRequest() {
  const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 3 });
  const [arrives, accepts, declines, waits] = [
    await createDonor({ name: 'Asha Arrives', km: 2 }),
    await createDonor({ name: 'Bina Accepts', km: 3 }),
    await createDonor({ name: 'Chetan Declines', km: 4 }),
    await createDonor({ name: 'Dev Waits', km: 5 }),
  ];
  await notifyDonors(req.id, [arrives, accepts, declines, waits]);
  for (const d of [arrives, accepts]) {
    await request(app).post(`/api/requests/${req.id}/accept`).set('Cookie', donorCookie(d)).expect(200);
  }
  await request(app).post(`/api/requests/${req.id}/decline`).set('Cookie', donorCookie(declines)).expect(200);
  const { id: responseId } = await prisma.donorResponse.findUniqueOrThrow({
    where: { requestId_donorId: { requestId: req.id, donorId: arrives } },
  });
  await request(app)
    .post(`/api/responses/${responseId}/status`)
    .set('Cookie', staffCookie)
    .send({ status: 'ARRIVED' })
    .expect(200);
  return { requestId: req.id, arrives, accepts, declines, waits };
}

describe('GET /hospital/requests', () => {
  it('includes live progress counts for every card', async () => {
    const { requestId } = await busyRequest();
    const quiet = await createRequest({ hospitalId, group: 'A+' });

    const res = await request(app).get('/api/hospital/requests').set('Cookie', staffCookie).expect(200);
    const byId = new Map(res.body.requests.map((r: { id: string }) => [r.id, r]));
    expect(byId.get(requestId)).toMatchObject({
      progress: { notified: 1, accepted: 1, arrived: 1, declined: 1, confirmed: 2, unitsNeeded: 3, cap: 4 },
    });
    expect(byId.get(quiet.id)).toMatchObject({ progress: { notified: 0, confirmed: 0 } });
  });
});

describe('GET /requests/:id for staff', () => {
  it('has the hospital pin and approximate locations of committed donors only', async () => {
    const { requestId } = await busyRequest();
    const res = await request(app).get(`/api/requests/${requestId}`).set('Cookie', staffCookie).expect(200);
    const { hospital, donors } = res.body.request;

    expect(hospital.location).toEqual({ lat: expect.closeTo(AMBALA.lat, 5), lng: expect.closeTo(AMBALA.lng, 5) });
    expect(donors.map((d: { name: string }) => d.name).sort()).toEqual(['Asha Arrives', 'Bina Accepts']);
    for (const d of donors) {
      // Rounded to 3 decimals: a pin, not an address.
      for (const x of [d.location.lat, d.location.lng]) expect(x * 1000).toBeCloseTo(Math.round(x * 1000), 6);
      expect(d.distanceKm).toBeGreaterThan(1.5);
    }
  });

  it('has an activity timeline, newest first, naming only donors who accepted', async () => {
    const { requestId } = await busyRequest();
    const res = await request(app).get(`/api/requests/${requestId}`).set('Cookie', staffCookie).expect(200);
    const activity: { type: string; at: string; count?: number; donorName?: string }[] = res.body.request.activity;

    const times = activity.map((e) => new Date(e.at).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(activity.at(-1)).toMatchObject({ type: 'CREATED', source: 'HOSPITAL' });
    expect(activity.find((e) => e.type === 'ALERTED')).toMatchObject({ count: 4 });
    expect(activity.filter((e) => e.type === 'ACCEPTED').map((e) => e.donorName).sort()).toEqual([
      'Asha Arrives',
      'Bina Accepts',
    ]);
    expect(activity.find((e) => e.type === 'ARRIVED')).toMatchObject({ donorName: 'Asha Arrives' });
    const declined = activity.find((e) => e.type === 'DECLINED');
    expect(declined).toBeDefined();
    expect(declined).not.toHaveProperty('donorName');
    expect(JSON.stringify(activity)).not.toContain('Chetan');
    expect(JSON.stringify(activity)).not.toContain('Dev Waits');
  });

  it('records donations and the closing status', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 1 });
    const donor = await createDonor({ name: 'Esha Donates' });
    await notifyDonors(req.id, [donor]);
    await request(app).post(`/api/requests/${req.id}/accept`).set('Cookie', donorCookie(donor)).expect(200);
    const { id } = await prisma.donorResponse.findFirstOrThrow({ where: { requestId: req.id } });
    for (const status of ['ARRIVED', 'DONATED']) {
      await request(app).post(`/api/responses/${id}/status`).set('Cookie', staffCookie).send({ status }).expect(200);
    }

    const res = await request(app).get(`/api/requests/${req.id}`).set('Cookie', staffCookie).expect(200);
    const types = res.body.request.activity.map((e: { type: string }) => e.type);
    expect(types[0]).toBe('CLOSED');
    expect(res.body.request.activity[0]).toMatchObject({ status: 'FULFILLED' });
    expect(types).toContain('DONATED');
  });
});

describe('family views', () => {
  it('list and detail carry progress and the hospital pin, but no donors or activity', async () => {
    const { agent: family } = await loginAs(app, 'FAMILY');
    const created = await family
      .post('/api/requests')
      .send({
        hospitalId,
        patientInitials: 'RK',
        bloodGroup: 'O+',
        unitsNeeded: 1,
        urgency: 'HIGH',
        neededBy: new Date(Date.now() + 3600_000).toISOString(),
      })
      .expect(201);
    const id = created.body.request.id as string;
    await request(app).post(`/api/requests/${id}/confirm`).set('Cookie', staffCookie).expect(200);
    const donor = await createDonor({ name: 'Farah Accepts' });
    await notifyDonors(id, [donor]);
    await request(app).post(`/api/requests/${id}/accept`).set('Cookie', donorCookie(donor)).expect(200);

    const list = await family.get('/api/family/requests').expect(200);
    expect(list.body.requests[0]).toMatchObject({ id, progress: { confirmed: 1, unitsNeeded: 1 } });

    const detail = await family.get(`/api/requests/${id}`).expect(200);
    expect(detail.body.request.hospital.location).toMatchObject({ lat: expect.any(Number) });
    expect(detail.body.request).not.toHaveProperty('donors');
    expect(detail.body.request).not.toHaveProperty('activity');
    expect(JSON.stringify(detail.body)).not.toContain('Farah');
  });
});

describe('GET /auth/me', () => {
  it("includes the staff member's hospital; null for other roles", async () => {
    const { agent: staff } = await loginAs(app, 'HOSPITAL_STAFF', { hospitalId });
    expect((await staff.get('/api/auth/me')).body.user.hospital).toEqual({
      id: hospitalId,
      name: 'Civil Ambala',
      city: 'Ambala',
      verificationStatus: 'VERIFIED',
    });
    const { agent: donor } = await loginAs(app, 'DONOR');
    expect((await donor.get('/api/auth/me')).body.user.hospital).toBeNull();
  });
});
