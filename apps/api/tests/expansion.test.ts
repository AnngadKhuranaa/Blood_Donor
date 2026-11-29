import { beforeEach, describe, expect, it } from 'vitest';
import { MATCHING } from '../src/config/rules.js';
import type { ResponseStatus, Urgency } from '../src/generated/prisma/enums.js';
import { prisma } from '../src/lib/prisma.js';
import { expansionDelayMs, nextRadiusKm, runMatchingStep } from '../src/modules/matching/expansion.service.js';
import { AMBALA, createDonor, createRequest } from './fixtures/donors.js';
import { createHospital } from './helpers.js';
import { createMockJobs, type MockJobs } from './mocks/jobs.js';

const MIN = 60_000;
const LADDER = MATCHING.RADIUS_LADDER_KM; // [5, 10, 20, 35]
const MAX = LADDER[LADDER.length - 1]!;

let hospitalId: string;
let jobs: MockJobs;

beforeEach(async () => {
  hospitalId = (await createHospital({ location: AMBALA })).id;
  jobs = createMockJobs();
});

const radiusOf = async (id: string) =>
  (await prisma.bloodRequest.findUniqueOrThrow({ where: { id } })).currentRadiusKm;

/** Gives the request `n` responses in `status` from fresh donors far outside any radius. */
async function addResponses(requestId: string, status: ResponseStatus, n: number) {
  for (let i = 0; i < n; i++) {
    const donorId = await createDonor({ km: 500 });
    await prisma.donorResponse.create({ data: { requestId, donorId, status } });
  }
}

describe('pure helpers', () => {
  it('nextRadiusKm walks the ladder and stops at the top', () => {
    expect(nextRadiusKm(5)).toBe(10);
    expect(nextRadiusKm(10)).toBe(20);
    expect(nextRadiusKm(20)).toBe(35);
    expect(nextRadiusKm(35)).toBeNull();
  });

  it.each<[Urgency, number]>([
    ['CRITICAL', 5 * MIN],
    ['HIGH', 10 * MIN],
    ['NORMAL', 10 * MIN],
  ])('%s requests are re-checked every %i ms', (urgency, ms) => {
    expect(expansionDelayMs(urgency)).toBe(ms);
  });
});

describe('initial step', () => {
  it('matches at the starting radius, enqueues notify jobs and schedules the first expansion', async () => {
    const near = await createDonor({ km: 2 });
    await createDonor({ km: 8 }); // outside 5 km
    const req = await createRequest({ hospitalId, group: 'O+', urgency: 'CRITICAL', radiusKm: LADDER[0] });

    const result = await runMatchingStep({ kind: 'initial', requestId: req.id }, jobs);

    expect(result).toMatchObject({ outcome: 'MATCHED', radiusKm: 5 });
    expect(await radiusOf(req.id)).toBe(5); // initial never expands
    expect(jobs.notifyDonors).toHaveBeenCalledExactlyOnceWith(req.id, [near]);
    expect(jobs.scheduleExpansion).toHaveBeenCalledExactlyOnceWith(req.id, 5, 5 * MIN);
  });

  it('non-critical requests wait the longer interval', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', urgency: 'NORMAL' });
    await runMatchingStep({ kind: 'initial', requestId: req.id }, jobs);
    expect(jobs.scheduleExpansion).toHaveBeenCalledWith(req.id, 5, 10 * MIN);
  });

  it('schedules the next check even when no donor was found', async () => {
    const req = await createRequest({ hospitalId, group: 'O+' });
    const result = await runMatchingStep({ kind: 'initial', requestId: req.id }, jobs);
    expect(result).toMatchObject({ outcome: 'MATCHED', notified: [] });
    expect(jobs.notifyDonors).toHaveBeenCalledWith(req.id, []);
    expect(jobs.scheduleExpansion).toHaveBeenCalledOnce();
  });
});

describe('expand step', () => {
  it('moves one rung up and notifies only donors not notified before', async () => {
    const near = await createDonor({ km: 2 });
    const mid = await createDonor({ km: 8 });
    const req = await createRequest({ hospitalId, group: 'O+', urgency: 'HIGH' });
    await runMatchingStep({ kind: 'initial', requestId: req.id }, jobs);
    jobs.notifyDonors.mockClear();
    jobs.scheduleExpansion.mockClear();

    const result = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);

    expect(result).toMatchObject({ outcome: 'MATCHED', radiusKm: 10 });
    if (result.outcome === 'MATCHED') expect(result.notified.map((c) => c.donorId)).toEqual([mid]);
    expect(await radiusOf(req.id)).toBe(10);
    // Notify jobs cover everyone still NOTIFIED; for `near` that's a deduplicated no-op.
    expect(jobs.notifyDonors.mock.calls[0]![1].sort()).toEqual([near, mid].sort());
    expect(jobs.scheduleExpansion).toHaveBeenCalledExactlyOnceWith(req.id, 10, 10 * MIN);
    expect(await prisma.donorResponse.count({ where: { requestId: req.id } })).toBe(2);
  });

  it('walks the whole ladder, then escalates at max radius with a shortfall', async () => {
    const at = { d3: 3, d8: 8, d15: 15, d30: 30, d50: 50 };
    const ids = Object.fromEntries(
      await Promise.all(Object.entries(at).map(async ([k, km]) => [k, await createDonor({ km })] as const)),
    );
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 2, urgency: 'CRITICAL' });

    const steps = [await runMatchingStep({ kind: 'initial', requestId: req.id }, jobs)];
    let from = 5;
    for (let i = 0; i < LADDER.length; i++) {
      const step = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: from }, jobs);
      steps.push(step);
      if (step.outcome === 'MATCHED') from = step.radiusKm;
    }

    const picked = steps.map((s) => (s.outcome === 'MATCHED' ? s.notified.map((c) => c.donorId) : s.outcome));
    expect(picked).toEqual([[ids.d3], [ids.d8], [ids.d15], [ids.d30], 'ESCALATED']);
    expect(jobs.scheduleExpansion.mock.calls.map((c) => c[1])).toEqual([5, 10, 20, 35]);

    const final = await prisma.bloodRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(final.currentRadiusKm).toBe(MAX);
    expect(final.needsEscalation).toBe(true);
    expect(final.status).toBe('OPEN'); // escalation is a flag, not a status change
    // The 50 km donor is beyond the ladder and is never alerted.
    expect(await prisma.donorResponse.count({ where: { donorId: ids.d50 } })).toBe(0);
  });

  it.each<ResponseStatus>(['ACCEPTED', 'ARRIVED', 'DONATED'])(
    'stops when covered (%s counts), without expanding or scheduling',
    async (status) => {
      const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 2 });
      await addResponses(req.id, status, 2);
      await createDonor({ km: 8 });

      const result = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);

      expect(result).toEqual({ outcome: 'SKIPPED', reason: 'COVERED' });
      expect(await radiusOf(req.id)).toBe(5);
      expect(jobs.notifyDonors).not.toHaveBeenCalled();
      expect(jobs.scheduleExpansion).not.toHaveBeenCalled();
    },
  );

  it('still expands when only partly covered, or when responses are DECLINED / NO_SHOW', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 2 });
    await addResponses(req.id, 'ACCEPTED', 1);
    await addResponses(req.id, 'DECLINED', 3);
    await addResponses(req.id, 'NO_SHOW', 1);

    const result = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);
    expect(result).toMatchObject({ outcome: 'MATCHED', radiusKm: 10 });
  });

  it('a covered request at max radius is not escalated', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', unitsNeeded: 1, radiusKm: MAX });
    await addResponses(req.id, 'ACCEPTED', 1);
    const result = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: MAX }, jobs);
    expect(result).toMatchObject({ reason: 'COVERED' });
    expect((await prisma.bloodRequest.findUniqueOrThrow({ where: { id: req.id } })).needsEscalation).toBe(false);
  });

  it.each(['CANCELLED', 'EXPIRED', 'FULFILLED'] as const)('does nothing once the request is %s', async (status) => {
    await createDonor({ km: 8 });
    const req = await createRequest({ hospitalId, group: 'O+', status });
    const result = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);
    expect(result).toEqual({ outcome: 'SKIPPED', reason: 'NOT_OPEN' });
    expect(await radiusOf(req.id)).toBe(5);
    expect(jobs.scheduleExpansion).not.toHaveBeenCalled();
  });
});

describe('retries are idempotent', () => {
  it('running the same expand job twice expands once', async () => {
    await createDonor({ km: 8 });
    await createDonor({ km: 15 });
    const req = await createRequest({ hospitalId, group: 'O+' });

    await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);
    const again = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);

    expect(await radiusOf(req.id)).toBe(10); // not 20
    expect(again).toMatchObject({ outcome: 'MATCHED', radiusKm: 10, notified: [] });
    // Same next-step key both times, so BullMQ's jobId de-dup keeps only one.
    expect(jobs.scheduleExpansion.mock.calls).toEqual([
      [req.id, 10, 5 * MIN],
      [req.id, 10, 5 * MIN],
    ]);
  });

  it('if enqueueing fails after commit, the retry still enqueues the donors picked by the failed try', async () => {
    const mid = await createDonor({ km: 8 });
    const req = await createRequest({ hospitalId, group: 'O+' });
    jobs.notifyDonors.mockRejectedValueOnce(new Error('redis down'));

    await expect(
      runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs),
    ).rejects.toThrow('redis down');
    // DB work committed: radius moved and `mid` is NOTIFIED, but no notify job exists yet.
    expect(await radiusOf(req.id)).toBe(10);

    // BullMQ retries the same job.
    const retry = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);
    expect(retry).toMatchObject({ outcome: 'MATCHED', radiusKm: 10, notified: [] });
    expect(jobs.notifyDonors).toHaveBeenLastCalledWith(req.id, [mid]);
    expect(jobs.scheduleExpansion).toHaveBeenCalledExactlyOnceWith(req.id, 10, 5 * MIN);
  });

  it('a stale expand job (radius already moved on) does not expand again', async () => {
    const req = await createRequest({ hospitalId, group: 'O+', radiusKm: 20 });
    const result = await runMatchingStep({ kind: 'expand', requestId: req.id, fromRadiusKm: 5 }, jobs);
    expect(result).toMatchObject({ outcome: 'MATCHED', radiusKm: 20 });
    expect(await radiusOf(req.id)).toBe(20);
  });
});

it('unknown request -> SKIPPED NOT_FOUND', async () => {
  const result = await runMatchingStep(
    { kind: 'initial', requestId: '00000000-0000-4000-8000-000000000000' },
    jobs,
  );
  expect(result).toEqual({ outcome: 'SKIPPED', reason: 'NOT_FOUND' });
});
