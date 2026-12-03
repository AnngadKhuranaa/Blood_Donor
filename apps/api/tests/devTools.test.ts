import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveAlertCooldownMinutes } from '../src/config/devOverrides.js';
import { ELIGIBILITY } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { findCandidates } from '../src/modules/matching/matching.service.js';
import { requestEvents } from '../src/modules/requests/requestEvents.js';
import { resetDonor } from '../src/scripts/resetDonor.js';
import { AMBALA, createDonor, createRequest, daysAgo, notifyDonors } from './fixtures/donors.js';
import { createHospital } from './helpers.js';

describe('resolveAlertCooldownMinutes', () => {
  const DEFAULT = ELIGIBILITY.ALERT_COOLDOWN_MINUTES;

  it('defaults to the rules.ts value (6 h)', () => {
    expect(DEFAULT).toBe(360);
    expect(resolveAlertCooldownMinutes({ NODE_ENV: 'development', ALERT_COOLDOWN_MINUTES: undefined })).toBe(DEFAULT);
  });

  it('uses the override outside production, including 0 (no cooldown)', () => {
    expect(resolveAlertCooldownMinutes({ NODE_ENV: 'development', ALERT_COOLDOWN_MINUTES: 1 })).toBe(1);
    expect(resolveAlertCooldownMinutes({ NODE_ENV: 'test', ALERT_COOLDOWN_MINUTES: 0 })).toBe(0);
  });

  it('ignores the override in production', () => {
    expect(resolveAlertCooldownMinutes({ NODE_ENV: 'production', ALERT_COOLDOWN_MINUTES: 1 })).toBe(DEFAULT);
  });
});

describe('ALERT_COOLDOWN_MINUTES parsing', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('treats an empty value as unset and coerces numbers', async () => {
    vi.stubEnv('ALERT_COOLDOWN_MINUTES', '');
    vi.resetModules();
    expect((await import('../src/config/env.js')).env.ALERT_COOLDOWN_MINUTES).toBeUndefined();

    vi.stubEnv('ALERT_COOLDOWN_MINUTES', '5');
    vi.resetModules();
    expect((await import('../src/config/env.js')).env.ALERT_COOLDOWN_MINUTES).toBe(5);
  });
});

describe('resetDonor (dev:reset-donor)', () => {
  let hospitalId: string;
  const changed = vi.fn();

  beforeEach(async () => {
    hospitalId = (await createHospital({ location: AMBALA })).id;
    changed.mockReset();
    requestEvents.on('response.changed', changed);
  });

  afterEach(() => {
    requestEvents.off('response.changed', changed);
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email;

  it('clears alert/donation history, cancels open responses and makes the donor available', async () => {
    const now = new Date();
    const donorId = await createDonor({ lastAlertedAt: now, lastDonationAt: daysAgo(10, now), isAvailable: false });
    await prisma.donation.create({ data: { donorId, hospitalId, donatedAt: daysAgo(10, now) } });

    const notified = await createRequest({ hospitalId, group: 'O+' });
    const accepted = await createRequest({ hospitalId, group: 'O+' });
    const declined = await createRequest({ hospitalId, group: 'O+' });
    const arrived = await createRequest({ hospitalId, group: 'O+' });
    for (const r of [notified, accepted, declined, arrived]) await notifyDonors(r.id, [donorId]);
    const setStatus = (requestId: string, status: 'ACCEPTED' | 'DECLINED' | 'ARRIVED') =>
      prisma.donorResponse.update({ where: { requestId_donorId: { requestId, donorId } }, data: { status } });
    await setStatus(accepted.id, 'ACCEPTED');
    await setStatus(declined.id, 'DECLINED');
    await setStatus(arrived.id, 'ARRIVED');

    const result = await resetDonor((await emailOf(donorId)).toUpperCase()); // email match is case-insensitive

    const profile = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorId } });
    expect(profile).toMatchObject({ lastAlertedAt: null, lastDonationAt: null, isAvailable: true });
    expect(await prisma.donation.count({ where: { donorId } })).toBe(0);
    expect(result.donationsDeleted).toBe(1);

    const statusOf = async (requestId: string) =>
      (await prisma.donorResponse.findUniqueOrThrow({ where: { requestId_donorId: { requestId, donorId } } })).status;
    expect(await statusOf(notified.id)).toBe('CANCELLED_BY_SYSTEM');
    expect(await statusOf(accepted.id)).toBe('CANCELLED_BY_SYSTEM');
    expect(await statusOf(declined.id)).toBe('DECLINED'); // terminal: untouched
    expect(await statusOf(arrived.id)).toBe('ARRIVED'); // can't be system-cancelled
    expect(result.arrivedRequestIds).toEqual([arrived.id]);

    // Same events the services emit, so open screens update.
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ donorId, status: 'CANCELLED_BY_SYSTEM' }));
  });

  it('makes a donor in cooldown matchable again', async () => {
    const now = new Date();
    const donorId = await createDonor({ lastAlertedAt: now });
    const req = await createRequest({ hospitalId, group: 'O+' });
    const candidates = () =>
      prisma.$transaction((tx) =>
        findCandidates(tx, { requestId: req.id, recipientGroup: 'O_POS', radiusKm: 5, limit: 10, now }),
      );

    expect(await candidates()).toHaveLength(0);
    await resetDonor(await emailOf(donorId));
    expect((await candidates()).map((c) => c.donorId)).toEqual([donorId]);
  });

  it('rejects unknown emails and non-donor accounts', async () => {
    await expect(resetDonor('nobody@example.com')).rejects.toThrow(/No donor/);
    const hospitalStaff = await createRequest({ hospitalId, group: 'O+' }); // creates a staff user
    const staff = await prisma.user.findUniqueOrThrow({ where: { id: hospitalStaff.createdById } });
    await expect(resetDonor(staff.email)).rejects.toThrow(/No donor/);
  });

  it('refuses to run when NODE_ENV=production', async () => {
    const donorId = await createDonor({ lastAlertedAt: new Date() });
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    const { resetDonor: resetInProd } = await import('../src/scripts/resetDonor.js');
    await expect(resetInProd(await emailOf(donorId))).rejects.toThrow(/production/);
    const profile = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorId } });
    expect(profile.lastAlertedAt).not.toBeNull();
  });
});
