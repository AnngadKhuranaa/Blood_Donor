import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { DONOR_HOME } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { AMBALA, createDonor, createRequest, createStaff, kmNorth, notifyDonors } from './fixtures/donors.js';
import { authCookie, createHospital } from './helpers.js';

/** Donor home screen: GET /donors/me/nearby and /donors/me/stats. */

const app = createApp();
let hospitalId: string;

beforeEach(async () => {
  hospitalId = (await createHospital({ name: 'Civil Ambala', location: AMBALA })).id;
});

const cookieFor = (id: string) => authCookie({ id, role: 'DONOR' });
const get = async (donorId: string, path: string) =>
  (await request(app).get(`/api/donors/me/${path}`).set('Cookie', cookieFor(donorId)).expect(200)).body;

async function respond(requestId: string, donorId: string, status: 'ACCEPTED' | 'DECLINED' | 'DONATED', at = new Date()) {
  return prisma.donorResponse.create({ data: { requestId, donorId, status, notifiedAt: at, respondedAt: at, updatedAt: at } });
}

describe('GET /donors/me/nearby', () => {
  it('counts open, compatible, still-short requests within range the donor has not answered', async () => {
    const me = await createDonor({ group: 'A+', km: 2 }); // A+ can give to A+ and AB+
    const other = await createDonor({ group: 'A+', km: 3 });

    const high = await createRequest({ hospitalId, group: 'A+', urgency: 'HIGH' });
    const critical = await createRequest({ hospitalId, group: 'AB+', urgency: 'CRITICAL', unitsNeeded: 2 });
    await notifyDonors(critical.id, [me]); // alerted, still deciding: counts, and opens the alert screen
    await createRequest({ hospitalId, group: 'B+' }); // incompatible
    await createRequest({ hospitalId, group: 'A+', status: 'FULFILLED' }); // closed
    const covered = await createRequest({ hospitalId, group: 'A+', unitsNeeded: 1 });
    await respond(covered.id, other, 'ACCEPTED'); // enough donors confirmed
    const declined = await createRequest({ hospitalId, group: 'A+' });
    await respond(declined.id, me, 'DECLINED'); // already answered
    const far = await createHospital({ name: 'Far', location: kmNorth(AMBALA, DONOR_HOME.NEARBY_NEED_RADIUS_KM + 15) });
    await createRequest({ hospitalId: far.id, group: 'A+' }); // out of range

    const { nearby } = await get(me, 'nearby');
    expect(nearby).toMatchObject({ radiusKm: DONOR_HOME.NEARBY_NEED_RADIUS_KM, hasLocation: true, count: 2 });
    expect(nearby.top).toMatchObject({
      id: critical.id,
      bloodGroup: 'AB+',
      urgency: 'CRITICAL',
      unitsNeeded: 2,
      confirmed: 0,
      alerted: true,
      hospital: { name: 'Civil Ambala' },
    });
    expect(nearby.top.distanceKm).toBeCloseTo(2, 0);
    expect(high.id).not.toBe(nearby.top.id);
    // Donor-side privacy: no patient or creator details.
    expect(JSON.stringify(nearby)).not.toMatch(/patientInitials|RK|createdBy|notes/);
  });

  it('without a location there is nothing nearby, and it says so', async () => {
    const me = await createDonor({ group: 'O-', km: null });
    await createRequest({ hospitalId, group: 'O+' });
    const { nearby } = await get(me, 'nearby');
    expect(nearby).toMatchObject({ hasLocation: false, count: 0, top: null });
  });
});

describe('GET /donors/me/stats', () => {
  it('totals, estimate, milestone dates and a merged activity timeline', async () => {
    const me = await createDonor({ group: 'O+' });
    const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n * 30));
    for (let i = 0; i < 5; i++) {
      await prisma.donation.create({ data: { donorId: me, hospitalId, donatedAt: day(i) } });
    }
    // A donation that came through a request the donor responded to: one timeline row, not two.
    const viaRequest = await createRequest({ hospitalId, group: 'O+', status: 'FULFILLED' });
    await respond(viaRequest.id, me, 'DONATED', day(6));
    await prisma.donation.create({ data: { donorId: me, hospitalId, requestId: viaRequest.id, donatedAt: day(6) } });
    const accepted = await createRequest({ hospitalId, group: 'O+' });
    await respond(accepted.id, me, 'ACCEPTED', day(7));
    const declined = await createRequest({ hospitalId, group: 'A+' });
    await respond(declined.id, me, 'DECLINED', day(8));

    const { stats } = await get(me, 'stats');
    expect(stats).toMatchObject({
      totalDonations: 6,
      peoplePerDonation: DONOR_HOME.PEOPLE_HELPED_PER_DONATION,
      peopleHelpedEstimate: 6 * DONOR_HOME.PEOPLE_HELPED_PER_DONATION,
      firstDonationAt: day(0).toISOString(),
    });
    expect(stats.milestones).toEqual([
      { count: 1, reachedAt: day(0).toISOString() },
      { count: 5, reachedAt: day(4).toISOString() },
      { count: 10, reachedAt: null },
    ]);

    const kinds = stats.activity.map((a: { kind: string }) => a.kind);
    expect(kinds.slice(0, 3)).toEqual(['DECLINED', 'ACCEPTED', 'DONATED']);
    expect(stats.activity.filter((a: { requestId: string | null }) => a.requestId === viaRequest.id)).toHaveLength(1);
    expect(stats.activity).toHaveLength(DONOR_HOME.RECENT_ACTIVITY_LIMIT);
    expect(stats.activity[0]).toMatchObject({ bloodGroup: 'A+', hospitalName: 'Civil Ambala' });
  });

  it('first-time donor: zeros and no activity', async () => {
    const me = await createDonor();
    const { stats } = await get(me, 'stats');
    expect(stats).toMatchObject({ totalDonations: 0, peopleHelpedEstimate: 0, firstDonationAt: null, activity: [] });
    expect(stats.milestones.every((m: { reachedAt: string | null }) => m.reachedAt === null)).toBe(true);
  });
});

describe('access', () => {
  it('donors only, and only after onboarding', async () => {
    const staff = await createStaff(hospitalId);
    for (const path of ['nearby', 'stats']) {
      await request(app).get(`/api/donors/me/${path}`).set('Cookie', authCookie(staff)).expect(403);
    }
    const noProfile = await prisma.user.create({
      data: { name: 'New', email: 'new@example.com', phone: '+91 90000 00000', role: 'DONOR', passwordHash: 'x' },
    });
    for (const path of ['nearby', 'stats']) {
      await request(app).get(`/api/donors/me/${path}`).set('Cookie', cookieFor(noProfile.id)).expect(404);
    }
  });
});
