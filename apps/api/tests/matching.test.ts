import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ELIGIBILITY, MATCHING } from '../src/config/rules.js';
import { checkEligibility, lastDonationCutoff, latestDobForAge } from '../src/domain/eligibility.js';
import { prisma } from '../src/lib/prisma.js';
import { registerMatchingListener } from '../src/modules/matching/matching.listener.js';
import { runMatching, type MatchingResult } from '../src/modules/matching/matching.service.js';
import { AMBALA, createDonor, createRequest, daysAgo, yearsAgo, type DonorFixture } from './fixtures/donors.js';
import { createHospital, loginAs } from './helpers.js';
import { createMockJobs } from './mocks/jobs.js';

let hospitalId: string;

beforeEach(async () => {
  hospitalId = (await createHospital({ name: 'Civil Ambala', location: AMBALA })).id;
});

function notifiedIds(result: MatchingResult): string[] {
  if (result.status !== 'MATCHED') throw new Error(`expected MATCHED, got ${result.reason}`);
  return result.notified.map((c) => c.donorId);
}

describe('runMatching: who gets picked', () => {
  it('compatible groups within the radius, nearest first', async () => {
    const now = new Date();
    // Recipient B+ accepts B+, B-, O+, O-.
    const oNeg1 = await createDonor({ group: 'O-', km: 1 }, now);
    const bPos3 = await createDonor({ group: 'B+', km: 3 }, now);
    const bNeg4 = await createDonor({ group: 'B-', km: 4.5 }, now);
    const oPos2 = await createDonor({ group: 'O+', km: 2 }, now);
    await createDonor({ group: 'A+', km: 0.5 }, now); // incompatible
    await createDonor({ group: 'AB+', km: 1.5 }, now); // incompatible
    await createDonor({ group: 'A-', km: 2.5 }, now); // incompatible
    await createDonor({ group: 'O-', km: 5.5 }, now); // compatible but outside 5 km

    const req = await createRequest({ hospitalId, group: 'B+', radiusKm: 5 });
    const result = await runMatching(req.id, { now });

    expect(notifiedIds(result)).toEqual([oNeg1, oPos2, bPos3, bNeg4]);
    if (result.status === 'MATCHED') {
      const distances = result.notified.map((c) => c.distanceKm);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
      expect(distances[0]).toBeCloseTo(1, 1);
    }
  });

  it('creates NOTIFIED responses and stamps lastAlertedAt in the same pass', async () => {
    const now = new Date();
    const donor = await createDonor({}, now);
    const req = await createRequest({ hospitalId, group: 'O+' });
    await runMatching(req.id, { now });

    const response = await prisma.donorResponse.findUniqueOrThrow({
      where: { requestId_donorId: { requestId: req.id, donorId: donor } },
    });
    expect(response.status).toBe('NOTIFIED');
    expect(response.notifiedAt).toEqual(now);
    const profile = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donor } });
    expect(profile.lastAlertedAt).toEqual(now);
  });

  it('excludes every kind of ineligible donor', async () => {
    const now = new Date();
    const eligible = await createDonor({ name: 'eligible' }, now);
    const maleAfter100Days = await createDonor({ sex: 'MALE', lastDonationAt: daysAgo(100, now) }, now);
    const alerted7hAgo = await createDonor({ lastAlertedAt: new Date(now.getTime() - 7 * 3_600_000) }, now);
    const acceptedOnClosed = await createDonor({}, now);

    const excluded: Record<string, DonorFixture> = {
      under18: { dateOfBirth: yearsAgo(17, now) },
      over65: { dateOfBirth: yearsAgo(67, now) },
      underweight: { weightKg: 44.9 },
      maleTooSoon: { sex: 'MALE', lastDonationAt: daysAgo(30, now) },
      femaleTooSoon: { sex: 'FEMALE', lastDonationAt: daysAgo(100, now) }, // fine for a male
      unavailable: { isAvailable: false },
      noLocation: { km: null },
      alerted2hAgo: { lastAlertedAt: new Date(now.getTime() - 2 * 3_600_000) },
    };
    for (const f of Object.values(excluded)) await createDonor(f, now);

    // Busy: ACCEPTED on another OPEN request.
    const busy = await createDonor({}, now);
    const other = await createRequest({ hospitalId, group: 'O+' });
    await prisma.donorResponse.create({ data: { requestId: other.id, donorId: busy, status: 'ACCEPTED' } });
    // Not busy: ACCEPTED on a request that has since been cancelled.
    const cancelled = await createRequest({ hospitalId, group: 'O+', status: 'CANCELLED' });
    await prisma.donorResponse.create({
      data: { requestId: cancelled.id, donorId: acceptedOnClosed, status: 'ACCEPTED' },
    });

    const req = await createRequest({ hospitalId, group: 'O+' });
    const ids = notifiedIds(await runMatching(req.id, { now }));

    expect(ids.sort()).toEqual([eligible, maleAfter100Days, alerted7hAgo, acceptedOnClosed].sort());
    expect(ids).not.toContain(busy);
  });

  it('respects the batch limit: BATCH_SIZE_PER_UNIT × unitsNeeded, nearest kept', async () => {
    const now = new Date();
    const total = MATCHING.BATCH_SIZE_PER_UNIT + 3;
    const ids: string[] = [];
    for (let i = 0; i < total; i++) ids.push(await createDonor({ km: 0.1 + i * 0.1 }, now));

    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 1 });
    const picked = notifiedIds(await runMatching(req.id, { now }));
    expect(picked).toEqual(ids.slice(0, MATCHING.BATCH_SIZE_PER_UNIT));
  });

  it('does nothing for a request that is not OPEN', async () => {
    await createDonor();
    for (const status of ['PENDING_VERIFICATION', 'CANCELLED', 'FULFILLED'] as const) {
      const req = await createRequest({ hospitalId, group: 'O+', status });
      expect(await runMatching(req.id)).toMatchObject({ status: 'SKIPPED', reason: 'NOT_OPEN' });
    }
    expect(await prisma.donorResponse.count()).toBe(0);
  });

  it('unknown request -> SKIPPED NOT_FOUND', async () => {
    expect(await runMatching('00000000-0000-4000-8000-000000000000')).toMatchObject({ reason: 'NOT_FOUND' });
  });
});

describe('re-runs and radius expansion', () => {
  it('no duplicates on re-run, even once the alert cooldown has passed', async () => {
    const now = new Date();
    await createDonor({ km: 1 }, now);
    await createDonor({ km: 2 }, now);
    const req = await createRequest({ hospitalId, group: 'O+' });

    expect(notifiedIds(await runMatching(req.id, { now }))).toHaveLength(2);

    // Simulate the cooldown expiring: only the "not already notified for this request" rule
    // is left to keep them out.
    await prisma.donorProfile.updateMany({ data: { lastAlertedAt: null } });
    expect(notifiedIds(await runMatching(req.id, { now }))).toEqual([]);
    expect(await prisma.donorResponse.count()).toBe(2);
  });

  it('a wider radius notifies only the new, further donors', async () => {
    const now = new Date();
    const near = await createDonor({ km: 3 }, now);
    const mid = await createDonor({ km: 8 }, now);
    const far = await createDonor({ km: 15 }, now);
    const req = await createRequest({ hospitalId, group: 'O+', radiusKm: 5 });

    expect(notifiedIds(await runMatching(req.id, { now }))).toEqual([near]);

    await prisma.bloodRequest.update({ where: { id: req.id }, data: { currentRadiusKm: 10 } });
    expect(notifiedIds(await runMatching(req.id, { now }))).toEqual([mid]);

    await prisma.bloodRequest.update({ where: { id: req.id }, data: { currentRadiusKm: 20 } });
    expect(notifiedIds(await runMatching(req.id, { now }))).toEqual([far]);
  });

  it('radius boundary: just inside is notified, just outside is not', async () => {
    const now = new Date();
    const inside = await createDonor({ km: 4.95 }, now);
    await createDonor({ km: 5.05 }, now);
    const req = await createRequest({ hospitalId, group: 'O+', radiusKm: 5 });
    expect(notifiedIds(await runMatching(req.id, { now }))).toEqual([inside]);
  });
});

describe('SQL and checkEligibility agree at every boundary', () => {
  it('same verdict for donors on either side of each cut-off (leap day "now")', async () => {
    const now = new Date('2028-02-29T12:00:00Z');
    const ms = (d: Date, delta: number) => new Date(d.getTime() + delta);
    const day = 86_400_000;
    const m = lastDonationCutoff('MALE', now);
    const f = lastDonationCutoff('FEMALE', now);
    const dob18 = latestDobForAge(ELIGIBILITY.MIN_AGE_YEARS, now);
    const dob66 = latestDobForAge(ELIGIBILITY.MAX_AGE_YEARS + 1, now);

    const fixtures: DonorFixture[] = [
      { sex: 'MALE', lastDonationAt: ms(m, -1) },
      { sex: 'MALE', lastDonationAt: m },
      { sex: 'MALE', lastDonationAt: ms(m, 1) },
      { sex: 'FEMALE', lastDonationAt: ms(f, -1) },
      { sex: 'FEMALE', lastDonationAt: f },
      { sex: 'FEMALE', lastDonationAt: ms(m, -1) }, // male-eligible, female-not
      { dateOfBirth: dob18 },
      { dateOfBirth: ms(dob18, day) },
      { dateOfBirth: new Date('2010-03-01T00:00:00Z') }, // turns 18 tomorrow
      { dateOfBirth: dob66 },
      { dateOfBirth: ms(dob66, day) },
      { weightKg: 45 },
      { weightKg: 44.9 },
      { isAvailable: false },
    ];

    const expected = new Map<string, boolean>();
    for (const fx of fixtures) {
      const id = await createDonor(fx, now);
      const profile = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: id } });
      expected.set(id, checkEligibility({ ...profile, weightKg: profile.weightKg.toNumber() }, now).eligible);
    }

    const req = await createRequest({ hospitalId, group: 'AB+', radiusKm: 35 });
    const picked = new Set(notifiedIds(await runMatching(req.id, { now })));

    for (const [id, eligible] of expected) expect(picked.has(id), `donor ${id}`).toBe(eligible);
    // Sanity: the fixture set really straddles the boundaries.
    expect([...expected.values()].filter(Boolean).length).toBeGreaterThan(3);
    expect([...expected.values()].filter((e) => !e).length).toBeGreaterThan(3);
  });
});

describe('concurrency', () => {
  it('skips (does not wait for) donors locked by another matching pass', async () => {
    const now = new Date();
    const lockedDonor = await createDonor({ km: 1 }, now);
    const freeDonor = await createDonor({ km: 2 }, now);
    const req = await createRequest({ hospitalId, group: 'O+' });

    // Hold lockedDonor's row as if another request's matching pass were mid-transaction.
    // runMatching runs on another connection inside this window; if it waited instead of
    // skipping, this would hang until the transaction timeout.
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "DonorProfile" WHERE "userId" = ${lockedDonor}::uuid FOR UPDATE`;
      return runMatching(req.id, { now });
    });

    expect(notifiedIds(result)).toEqual([freeDonor]);
  });

  it('two requests matching at once never alert the same donor twice', async () => {
    const now = new Date();
    const donors = await Promise.all([1, 2, 3, 4].map((km) => createDonor({ km }, now)));
    const r1 = await createRequest({ hospitalId, group: 'O+' });
    const r2 = await createRequest({ hospitalId, group: 'O+' });

    await Promise.all([runMatching(r1.id, { now }), runMatching(r2.id, { now })]);

    for (const donorId of donors) {
      expect(await prisma.donorResponse.count({ where: { donorId } })).toBe(1);
    }
  });

  it('the same request matched twice at once creates no duplicates', async () => {
    const now = new Date();
    await Promise.all([1, 2, 3].map((km) => createDonor({ km }, now)));
    const req = await createRequest({ hospitalId, group: 'O+' });

    const results = await Promise.all([runMatching(req.id, { now }), runMatching(req.id, { now })]);

    expect(results.flatMap(notifiedIds)).toHaveLength(3);
    expect(await prisma.donorResponse.count({ where: { requestId: req.id } })).toBe(3);
  });
});

describe('hooked to request.opened', () => {
  it('a staff-created request enqueues its first matching job (the API does not match in-process)', async () => {
    const jobs = createMockJobs();
    const unsubscribe = registerMatchingListener(jobs);
    try {
      await createDonor({ group: 'O-', km: 2 });
      const app = createApp();
      const { agent } = await loginAs(app, 'HOSPITAL_STAFF', { hospitalId });

      const res = await agent.post('/api/requests').send({
        patientInitials: 'RK',
        bloodGroup: 'A+',
        unitsNeeded: 1,
        urgency: 'CRITICAL',
        neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      });
      expect(res.status).toBe(201);

      expect(jobs.startMatching).toHaveBeenCalledExactlyOnceWith(res.body.request.id);
      expect(await prisma.donorResponse.count()).toBe(0); // the worker does that
    } finally {
      unsubscribe();
    }
  });

  it('a failing enqueue is logged, never thrown into the request', async () => {
    const jobs = createMockJobs();
    jobs.startMatching.mockRejectedValueOnce(new Error('redis down'));
    const unsubscribe = registerMatchingListener(jobs);
    try {
      const { agent } = await loginAs(createApp(), 'HOSPITAL_STAFF', { hospitalId });
      const res = await agent.post('/api/requests').send({
        patientInitials: 'RK',
        bloodGroup: 'A+',
        unitsNeeded: 1,
        urgency: 'HIGH',
        neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      });
      expect(res.status).toBe(201);
      expect(jobs.startMatching).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });
});
