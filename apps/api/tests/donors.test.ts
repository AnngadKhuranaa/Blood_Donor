import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { AMBALA, createRequest, notifyDonors } from './fixtures/donors.js';
import { createHospital, loginAs } from './helpers.js';

const onboarding = {
  bloodGroup: 'O-',
  sex: 'FEMALE',
  dateOfBirth: '1995-04-20',
  weightKg: 58.5,
  city: 'Ambala',
  location: { lat: 30.3782, lng: 76.7767 },
};

let app: Express;
let agent: ReturnType<typeof request.agent>;
let donorId: string;

beforeEach(async () => {
  app = createApp();
  ({ agent, user: { id: donorId } } = await loginAs(app, 'DONOR'));
});

describe('access control', () => {
  it('401 when not logged in', async () => {
    expect((await request(app).get('/api/donors/me')).status).toBe(401);
  });

  it('403 for non-donor roles', async () => {
    const { agent: family } = await loginAs(app, 'FAMILY');
    expect((await family.get('/api/donors/me')).status).toBe(403);
  });
});

describe('profile', () => {
  it('404 before onboarding', async () => {
    const res = await agent.get('/api/donors/me');
    expect(res.status).toBe(404);
  });

  it('PUT creates the profile with location; GET returns it with eligibility', async () => {
    const put = await agent.put('/api/donors/me').send(onboarding);
    expect(put.status).toBe(200);

    const res = await agent.get('/api/donors/me');
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({
      bloodGroup: 'O-',
      sex: 'FEMALE',
      dateOfBirth: '1995-04-20',
      weightKg: 58.5,
      city: 'Ambala',
      isAvailable: true,
      pushEnabled: false,
      lastDonationAt: null,
      eligibility: { eligible: true, eligibleAgainOn: null, reasons: [] },
    });
    expect(res.body.profile.location.lat).toBeCloseTo(30.3782, 5);
    expect(res.body.profile.location.lng).toBeCloseTo(76.7767, 5);

    // Stored as the DB enum, not the label.
    const row = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorId } });
    expect(row.bloodGroup).toBe('O_NEG');
  });

  it('PUT again replaces fields (upsert, not duplicate)', async () => {
    await agent.put('/api/donors/me').send(onboarding).expect(200);
    const res = await agent
      .put('/api/donors/me')
      .send({ ...onboarding, bloodGroup: 'AB+', weightKg: 61, location: undefined });
    expect(res.body.profile).toMatchObject({ bloodGroup: 'AB+', weightKg: 61 });
    expect(res.body.profile.location).not.toBeNull(); // untouched when omitted
    expect(await prisma.donorProfile.count()).toBe(1);
  });

  it('reports ineligibility reasons', async () => {
    const res = await agent.put('/api/donors/me').send({ ...onboarding, weightKg: 40 });
    expect(res.body.profile.eligibility).toEqual({
      eligible: false,
      eligibleAgainOn: null,
      reasons: ['UNDER_MIN_WEIGHT'],
    });
  });

  it('shows eligibleAgainOn after a recent donation', async () => {
    await agent.put('/api/donors/me').send(onboarding).expect(200);
    await prisma.donorProfile.update({
      where: { userId: donorId },
      data: { lastDonationAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
    });
    const { body } = await agent.get('/api/donors/me');
    expect(body.profile.eligibility.reasons).toEqual(['DONATION_INTERVAL']);
    expect(body.profile.eligibility.eligibleAgainOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('validates input', async () => {
    const res = await agent.put('/api/donors/me').send({
      ...onboarding,
      bloodGroup: 'C+',
      dateOfBirth: '2999-01-01',
      location: { lat: 200, lng: 0 },
    });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((i: { path: (string | number)[] }) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['bloodGroup', 'dateOfBirth', 'location.lat']));
  });
});

describe('location / availability / fcm token', () => {
  it('404 for each when there is no profile yet', async () => {
    expect((await agent.put('/api/donors/me/location').send({ lat: 30, lng: 76 })).status).toBe(404);
    expect((await agent.put('/api/donors/me/availability').send({ isAvailable: false })).status).toBe(404);
    expect((await agent.put('/api/donors/me/fcm-token').send({ token: 'abc' })).status).toBe(404);
  });

  describe('with a profile', () => {
    beforeEach(async () => {
      await agent.put('/api/donors/me').send(onboarding).expect(200);
    });

    it('updates location', async () => {
      const res = await agent.put('/api/donors/me/location').send({ lat: 30.7333, lng: 76.7794 });
      expect(res.status).toBe(200);
      expect(res.body.profile.location.lat).toBeCloseTo(30.7333, 5);
    });

    it('turning availability off makes the donor ineligible', async () => {
      const res = await agent.put('/api/donors/me/availability').send({ isAvailable: false });
      expect(res.body.profile.isAvailable).toBe(false);
      expect(res.body.profile.eligibility.reasons).toEqual(['UNAVAILABLE']);
    });

    it('rejects a non-boolean availability', async () => {
      const res = await agent.put('/api/donors/me/availability').send({ isAvailable: 'yes' });
      expect(res.status).toBe(400);
    });

    it('sets and clears the FCM token without echoing it back', async () => {
      await agent.put('/api/donors/me/fcm-token').send({ token: 'fcm-token-123' }).expect(204);
      let row = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorId } });
      expect(row.fcmToken).toBe('fcm-token-123');

      const me = await agent.get('/api/donors/me');
      expect(me.body.profile.pushEnabled).toBe(true);
      expect(JSON.stringify(me.body)).not.toContain('fcm-token-123');

      await agent.put('/api/donors/me/fcm-token').send({ token: null }).expect(204);
      row = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorId } });
      expect(row.fcmToken).toBeNull();
    });
  });
});

describe('GET /donors/me/donations', () => {
  it("returns only the donor's own donations, newest first, with hospital", async () => {
    await agent.put('/api/donors/me').send(onboarding).expect(200);
    const hospital = await createHospital();

    // Another donor's donation must not leak in.
    const { agent: other, user: otherUser } = await loginAs(app, 'DONOR');
    await other.put('/api/donors/me').send(onboarding).expect(200);

    await prisma.donation.createMany({
      data: [
        { donorId, hospitalId: hospital.id, donatedAt: new Date('2025-01-10T00:00:00Z') },
        { donorId, hospitalId: hospital.id, donatedAt: new Date('2025-08-01T00:00:00Z') },
        { donorId: otherUser.id, hospitalId: hospital.id },
      ],
    });

    const res = await agent.get('/api/donors/me/donations');
    expect(res.status).toBe(200);
    expect(res.body.donations).toHaveLength(2);
    expect(res.body.donations.map((x: { donatedAt: string }) => x.donatedAt)).toEqual([
      '2025-08-01T00:00:00.000Z',
      '2025-01-10T00:00:00.000Z',
    ]);
    expect(res.body.donations[0].hospital).toMatchObject({ name: hospital.name, city: 'Ambala' });
  });
});

describe('GET /donors/me/alerts', () => {
  it('lists pending alerts on open requests and active commitments, hiding closed ones', async () => {
    await agent.put('/api/donors/me').send(onboarding).expect(200);
    const hospitalId = (await createHospital({ name: 'Civil Ambala', location: AMBALA })).id;

    const pending = await createRequest({ hospitalId, group: 'O+' });
    const accepted = await createRequest({ hospitalId, group: 'O+', status: 'FULFILLED' });
    const closed = await createRequest({ hospitalId, group: 'O+', status: 'CANCELLED' });
    const declined = await createRequest({ hospitalId, group: 'O+' });
    await notifyDonors(pending.id, [donorId]);
    await notifyDonors(closed.id, [donorId]);
    await prisma.donorResponse.createMany({
      data: [
        { requestId: accepted.id, donorId, status: 'ACCEPTED' }, // buffer donor after FULFILLED
        { requestId: declined.id, donorId, status: 'DECLINED' },
      ],
    });

    const res = await agent.get('/api/donors/me/alerts');
    expect(res.status).toBe(200);
    const byId = new Map(res.body.alerts.map((a: { id: string }) => [a.id, a]));
    expect([...byId.keys()].sort()).toEqual([pending.id, accepted.id].sort());

    // Same privacy shape as GET /requests/:id: contact only once committed.
    expect(byId.get(pending.id)).toMatchObject({ myResponse: { status: 'NOTIFIED' }, hospital: { name: 'Civil Ambala' } });
    expect(byId.get(pending.id)).not.toHaveProperty('hospital.phone');
    expect(byId.get(accepted.id)).toMatchObject({ myResponse: { status: 'ACCEPTED' }, hospital: { phone: '0171-0000000' } });
  });

  it("never shows another donor's alerts", async () => {
    await agent.put('/api/donors/me').send(onboarding).expect(200);
    const { agent: other, user: otherUser } = await loginAs(app, 'DONOR');
    await other.put('/api/donors/me').send(onboarding).expect(200);
    const hospitalId = (await createHospital({ location: AMBALA })).id;
    const req = await createRequest({ hospitalId, group: 'O+' });
    await notifyDonors(req.id, [otherUser.id]);

    expect((await agent.get('/api/donors/me/alerts')).body.alerts).toEqual([]);
    expect((await other.get('/api/donors/me/alerts')).body.alerts).toHaveLength(1);
  });
});
