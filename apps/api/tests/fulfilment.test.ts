import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { expireOverdueRequests } from '../src/modules/requests/expire.service.js';
import { requestEvents } from '../src/modules/requests/requestEvents.js';
import { AMBALA, createDonor, createRequest, createStaff, notifyDonors } from './fixtures/donors.js';
import { authCookie, createHospital } from './helpers.js';

const app = createApp();
let hospitalId: string;
let staffCookie: string;
const stopped = vi.fn();

beforeEach(async () => {
  hospitalId = (await createHospital({ location: AMBALA })).id;
  staffCookie = authCookie(await createStaff(hospitalId));
  stopped.mockReset();
  requestEvents.on('request.matchingStopped', stopped);
});
afterEach(() => {
  requestEvents.off('request.matchingStopped', stopped);
});

/** OPEN request; `accepted` donors have accepted, `waiting` are still NOTIFIED. Returns response ids. */
async function setup(unitsNeeded: number, accepted: number, waiting = 0) {
  const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded });
  const ids: string[] = [];
  for (let i = 0; i < accepted + waiting; i++) ids.push(await createDonor());
  await notifyDonors(req.id, ids);
  for (const id of ids.slice(0, accepted)) {
    await request(app).post(`/api/requests/${req.id}/accept`).set('Cookie', authCookie({ id, role: 'DONOR' })).expect(200);
  }
  const responses = await prisma.donorResponse.findMany({ where: { requestId: req.id } });
  const byDonor = new Map(responses.map((r) => [r.donorId, r.id]));
  return { requestId: req.id, donorIds: ids, responseIds: ids.map((id) => byDonor.get(id)!) };
}

const mark = (responseId: string, status: string, cookie = staffCookie) =>
  request(app).post(`/api/responses/${responseId}/status`).set('Cookie', cookie).send({ status });

describe('POST /responses/:id/status', () => {
  it('ARRIVED -> DONATED creates a Donation and sets lastDonationAt', async () => {
    const { requestId, donorIds, responseIds } = await setup(2, 1);

    expect((await mark(responseIds[0]!, 'ARRIVED')).body.response.status).toBe('ARRIVED');
    const res = await mark(responseIds[0]!, 'DONATED');
    expect(res.status).toBe(200);
    expect(res.body.request).toMatchObject({ status: 'OPEN', progress: { donated: 1, unitsNeeded: 2 } });

    const donation = await prisma.donation.findFirstOrThrow({ where: { donorId: donorIds[0]! } });
    expect(donation).toMatchObject({ hospitalId, requestId });
    const profile = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorIds[0]! } });
    expect(profile.lastDonationAt).toEqual(donation.donatedAt);

    // The donor's own profile now shows the interval.
    const me = await request(app).get('/api/donors/me').set('Cookie', authCookie({ id: donorIds[0]!, role: 'DONOR' }));
    expect(me.body.profile.eligibility.reasons).toEqual(['DONATION_INTERVAL']);
  });

  it('FULFILLED once donated >= unitsNeeded; waiting donors released; buffer donor can still donate', async () => {
    // 2 units, 2 accepted (below the cap of 3), 1 still waiting.
    const { requestId, responseIds } = await setup(2, 2, 1);
    const [first, second, waiting] = responseIds as [string, string, string];

    for (const id of [first, second]) {
      await mark(id, 'ARRIVED').expect(200);
    }
    await mark(first, 'DONATED').expect(200);
    expect(stopped).not.toHaveBeenCalled();

    const res = await mark(second, 'DONATED');
    expect(res.body.request.status).toBe('FULFILLED');
    expect(stopped).toHaveBeenCalledExactlyOnceWith({ requestId, radiusKm: 5 });

    const waitingRow = await prisma.donorResponse.findUniqueOrThrow({ where: { id: waiting } });
    expect(waitingRow.status).toBe('CANCELLED_BY_SYSTEM');
  });

  it('a buffer donor who turns up after FULFILLED can still be recorded', async () => {
    const { requestId, responseIds } = await setup(1, 2); // 1 unit + buffer = 2 accepted
    const [first, buffer] = responseIds as [string, string];
    await mark(first, 'ARRIVED').expect(200);
    await mark(first, 'DONATED').expect(200);
    expect((await prisma.bloodRequest.findUniqueOrThrow({ where: { id: requestId } })).status).toBe('FULFILLED');

    await mark(buffer, 'ARRIVED').expect(200);
    const res = await mark(buffer, 'DONATED');
    expect(res.status).toBe(200);
    expect(res.body.request).toMatchObject({ status: 'FULFILLED', progress: { donated: 2 } });
    expect(await prisma.donation.count({ where: { requestId } })).toBe(2);
  });

  it('NO_SHOW from ACCEPTED (never came) or ARRIVED (deferred); no Donation', async () => {
    const { responseIds } = await setup(2, 2);
    await mark(responseIds[0]!, 'NO_SHOW').expect(200);
    await mark(responseIds[1]!, 'ARRIVED').expect(200);
    await mark(responseIds[1]!, 'NO_SHOW').expect(200);
    expect(await prisma.donation.count()).toBe(0);
  });

  it('409 on illegal transitions', async () => {
    const { responseIds } = await setup(1, 1, 1);
    expect((await mark(responseIds[0]!, 'DONATED')).status).toBe(409); // must arrive first
    expect((await mark(responseIds[1]!, 'ARRIVED')).status).toBe(409); // never accepted
    await mark(responseIds[0]!, 'NO_SHOW').expect(200);
    expect((await mark(responseIds[0]!, 'ARRIVED')).status).toBe(409); // terminal
  });

  it('400 for statuses staff may not set', async () => {
    const { responseIds } = await setup(1, 1);
    for (const status of ['ACCEPTED', 'DECLINED', 'CANCELLED_BY_SYSTEM', 'NOPE']) {
      expect((await mark(responseIds[0]!, status)).status).toBe(400);
    }
  });

  it('only staff of the request\'s hospital (others get 404, donors 403)', async () => {
    const { donorIds, responseIds } = await setup(1, 1);
    const other = await createHospital({ name: 'Other' });
    const otherStaff = authCookie(await createStaff(other.id));
    expect((await mark(responseIds[0]!, 'ARRIVED', otherStaff)).status).toBe(404);
    expect((await mark(responseIds[0]!, 'ARRIVED', authCookie({ id: donorIds[0]!, role: 'DONOR' }))).status).toBe(403);
  });

  it('409 once the request is cancelled', async () => {
    const { requestId, responseIds } = await setup(1, 1);
    await prisma.bloodRequest.update({ where: { id: requestId }, data: { status: 'CANCELLED' } });
    expect((await mark(responseIds[0]!, 'ARRIVED')).status).toBe(409);
  });
});

describe('expiry releases donors', () => {
  it('NOTIFIED and ACCEPTED become CANCELLED_BY_SYSTEM; ARRIVED is left alone', async () => {
    const { requestId, responseIds } = await setup(3, 2, 1);
    await mark(responseIds[1]!, 'ARRIVED').expect(200);
    await prisma.bloodRequest.update({ where: { id: requestId }, data: { neededBy: new Date(Date.now() - 1000) } });

    expect(await expireOverdueRequests()).toEqual([requestId]);
    const rows = await prisma.donorResponse.findMany({ where: { requestId } });
    const status = (id: string) => rows.find((r) => r.id === id)!.status;
    expect(status(responseIds[0]!)).toBe('CANCELLED_BY_SYSTEM'); // accepted, on the way
    expect(status(responseIds[1]!)).toBe('ARRIVED');
    expect(status(responseIds[2]!)).toBe('CANCELLED_BY_SYSTEM'); // still waiting
  });
});
