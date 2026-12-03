import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { DASHBOARD } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { AMBALA, createDonor, createRequest, createStaff, daysAgo, kmNorth } from './fixtures/donors.js';
import { authCookie, createHospital } from './helpers.js';

/** Hospital console dashboard: GET /hospital/overview and /hospital/donor-density. */

const app = createApp();
let hospitalId: string;
let staffCookie: string;

beforeEach(async () => {
  hospitalId = (await createHospital({ name: 'Civil Ambala', location: AMBALA })).id;
  staffCookie = authCookie(await createStaff(hospitalId));
});

const getOverview = async (cookie = staffCookie) =>
  (await request(app).get('/api/hospital/overview').set('Cookie', cookie).expect(200)).body.overview;

const MIN = 60_000;

/** A response with explicit timestamps, as if the donor was alerted and then answered. */
async function respond(requestId: string, opts: { notifiedAt: Date; respondedAt?: Date; status?: 'ACCEPTED' | 'DECLINED' }) {
  const donorId = await createDonor();
  await prisma.donorResponse.create({
    data: {
      requestId,
      donorId,
      status: opts.status ?? 'ACCEPTED',
      notifiedAt: opts.notifiedAt,
      respondedAt: opts.respondedAt ?? null,
    },
  });
}

describe('GET /hospital/overview: availability', () => {
  it('counts eligible donors within the nearby radius, per donor group', async () => {
    const now = new Date();
    await createDonor({ group: 'O+', km: 2 }, now);
    await createDonor({ group: 'O+', km: 4 }, now);
    await createDonor({ group: 'A-', km: 8 }, now);
    await createDonor({ group: 'B+', km: DASHBOARD.NEARBY_RADIUS_KM + 2 }, now); // too far
    await createDonor({ group: 'O+', km: 3, lastDonationAt: daysAgo(10, now) }, now); // interval
    await createDonor({ group: 'O+', km: 3, isAvailable: false }, now); // paused
    await createDonor({ group: 'AB+', km: 1, weightKg: 40 }, now); // underweight
    await createDonor({ group: 'O-', km: null }, now); // no location

    const overview = await getOverview();
    const byGroup = Object.fromEntries(
      overview.availability.map((a: { bloodGroup: string; eligible: number }) => [a.bloodGroup, a.eligible]),
    );
    expect(byGroup).toEqual({ 'O-': 0, 'O+': 2, 'A-': 1, 'A+': 0, 'B-': 0, 'B+': 0, 'AB-': 0, 'AB+': 0 });
    expect(overview.kpis.eligibleNearby).toBe(3);
    expect(overview.hospital.location).toEqual({ lat: expect.closeTo(AMBALA.lat, 5), lng: expect.closeTo(AMBALA.lng, 5) });
  });

  it('counts only this hospital\'s open requests', async () => {
    await createRequest({ hospitalId, group: 'O+' });
    await createRequest({ hospitalId, group: 'A+' });
    await createRequest({ hospitalId, group: 'B+', status: 'FULFILLED' });
    const other = await createHospital({ name: 'Other', location: kmNorth(AMBALA, 50) });
    await createRequest({ hospitalId: other.id, group: 'O+' });

    expect((await getOverview()).kpis.activeRequests).toBe(2);
  });
});

describe('GET /hospital/overview: KPIs', () => {
  it('median time from first alert to first accept, over the window', async () => {
    const t0 = new Date(Date.now() - 60 * MIN);
    const a = await createRequest({ hospitalId, group: 'O+' });
    await respond(a.id, { notifiedAt: t0, respondedAt: new Date(t0.getTime() + 1 * MIN) });

    const b = await createRequest({ hospitalId, group: 'O+' });
    await respond(b.id, { notifiedAt: t0, respondedAt: new Date(t0.getTime() + 5 * MIN) });
    await respond(b.id, { notifiedAt: t0, respondedAt: new Date(t0.getTime() + 10 * MIN) }); // not the first

    const c = await createRequest({ hospitalId, group: 'O+' });
    await respond(c.id, { notifiedAt: t0, respondedAt: new Date(t0.getTime() + 2 * MIN) });
    // A decline before the first accept doesn't count as an accept.
    await respond(c.id, { notifiedAt: t0, respondedAt: new Date(t0.getTime() + 0.5 * MIN), status: 'DECLINED' });

    const noAccept = await createRequest({ hospitalId, group: 'O+' });
    await respond(noAccept.id, { notifiedAt: t0, status: 'DECLINED', respondedAt: new Date(t0.getTime() + MIN) });

    const old = await createRequest({ hospitalId, group: 'O+' });
    await prisma.bloodRequest.update({
      where: { id: old.id },
      data: { createdAt: new Date(Date.now() - (DASHBOARD.KPI_WINDOW_DAYS + 1) * 24 * 60 * MIN) },
    });
    await respond(old.id, { notifiedAt: t0, respondedAt: new Date(t0.getTime() + 0.1 * MIN) });

    const { kpis } = await getOverview();
    expect(kpis.medianFirstAcceptSeconds).toBe(120);
    expect(kpis.firstAcceptSample).toBe(3);
  });

  it('fulfilment rate: fulfilled out of fulfilled + expired, in the window', async () => {
    for (let i = 0; i < 3; i++) await createRequest({ hospitalId, group: 'O+', status: 'FULFILLED' });
    await createRequest({ hospitalId, group: 'O+', status: 'EXPIRED' });
    await createRequest({ hospitalId, group: 'O+', status: 'CANCELLED' }); // hospital's choice: excluded
    await createRequest({ hospitalId, group: 'O+' }); // still open: excluded
    const old = await createRequest({ hospitalId, group: 'O+', status: 'EXPIRED' });
    await prisma.bloodRequest.update({
      where: { id: old.id },
      data: { createdAt: new Date(Date.now() - (DASHBOARD.KPI_WINDOW_DAYS + 1) * 24 * 60 * MIN) },
    });

    const { kpis } = await getOverview();
    expect(kpis).toMatchObject({ fulfilmentRate: 0.75, fulfilled: 3, closed: 4 });
  });

  it('empty hospital: nulls, not zeros, for rates with no data', async () => {
    const { kpis } = await getOverview();
    expect(kpis).toMatchObject({
      activeRequests: 0,
      eligibleNearby: 0,
      medianFirstAcceptSeconds: null,
      firstAcceptSample: 0,
      fulfilmentRate: null,
    });
  });
});

describe('dashboard access', () => {
  it('is staff only', async () => {
    const donorId = await createDonor();
    for (const path of ['/api/hospital/overview', '/api/hospital/donor-density']) {
      await request(app).get(path).expect(401);
      await request(app).get(path).set('Cookie', authCookie({ id: donorId, role: 'DONOR' })).expect(403);
    }
  });
});

describe('GET /hospital/donor-density', () => {
  const getDensity = async () =>
    (await request(app).get('/api/hospital/donor-density').set('Cookie', staffCookie).expect(200)).body.density;

  it('returns grid cells with counts, never a donor location, and drops small cells', async () => {
    const now = new Date();
    // Three eligible donors close together: one cell of 3.
    const together = [2, 2.05, 2.1].map((km) => kmNorth(AMBALA, km));
    for (const km of [2, 2.05, 2.1]) await createDonor({ km }, now);
    // An ineligible donor in that same cell isn't counted.
    await createDonor({ km: 2.02, isAvailable: false }, now);
    // Only two in another cell: suppressed.
    await createDonor({ km: 10 }, now);
    await createDonor({ km: 10.1 }, now);
    // Three together but beyond the density radius: excluded.
    for (const km of [40, 40.05, 40.1]) await createDonor({ km }, now);

    const density = await getDensity();
    expect(density.minPerCell).toBe(DASHBOARD.DENSITY_MIN_DONORS_PER_CELL);
    expect(density.cells).toHaveLength(1);
    const [cell] = density.cells;
    expect(cell.count).toBe(3);

    // The cell is a node of the fixed grid, near the donors but not at any of them.
    const onGrid = (x: number) => Math.abs(x / DASHBOARD.DENSITY_CELL_DEG - Math.round(x / DASHBOARD.DENSITY_CELL_DEG)) < 1e-6;
    expect(onGrid(cell.lat) && onGrid(cell.lng)).toBe(true);
    for (const p of together) {
      expect(Math.abs(cell.lat - p.lat)).toBeLessThanOrEqual(DASHBOARD.DENSITY_CELL_DEG / 2 + 1e-9);
      expect(cell.lat).not.toBeCloseTo(p.lat, 6);
    }
    expect(JSON.stringify(density)).not.toMatch(/userId|donorId|name/);
  });
});
