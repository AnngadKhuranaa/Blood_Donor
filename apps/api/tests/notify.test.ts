import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import type { SendEmail } from '../src/modules/notifications/email.js';
import { NotifyRetryError, processNotifyJob } from '../src/modules/notifications/notify.service.js';
import { InvalidPushTokenError, type SendPush } from '../src/modules/notifications/push.js';
import { AMBALA, createDonor, createRequest } from './fixtures/donors.js';
import { createHospital } from './helpers.js';

let requestId: string;
let donorId: string;
let sendEmail: ReturnType<typeof vi.fn<SendEmail>>;
let sendPush: ReturnType<typeof vi.fn<SendPush>>;

beforeEach(async () => {
  const hospital = await createHospital({ name: 'Civil Ambala', location: AMBALA });
  requestId = (await createRequest({ hospitalId: hospital.id, group: 'B+', unitsNeeded: 2 })).id;
  donorId = await createDonor({ group: 'O-', km: 2.3 });
  await prisma.donorProfile.update({ where: { userId: donorId }, data: { fcmToken: 'token-abc' } });
  await prisma.donorResponse.create({ data: { requestId, donorId, status: 'NOTIFIED' } });
  sendEmail = vi.fn<SendEmail>(async () => {});
  sendPush = vi.fn<SendPush>(async () => {});
});

const run = (deps: { sendPush?: SendPush | null } = {}) =>
  processNotifyJob({ requestId, donorId }, { sendEmail, sendPush: deps.sendPush === undefined ? sendPush : deps.sendPush });

const logs = () =>
  prisma.notificationLog.findMany({ where: { requestId, donorId }, orderBy: { sentAt: 'asc' } });

describe('processNotifyJob', () => {
  it('sends email + push with the alert content and logs both', async () => {
    expect(await run()).toEqual({ status: 'SENT', sent: ['EMAIL', 'PUSH'] });

    const email = sendEmail.mock.calls[0]![0];
    expect(email.subject).toBe('Critical: B+ blood needed');
    expect(email.text).toContain('Civil Ambala, Ambala · 2.3 km away · 2 units');
    expect(email.text).toContain(`/alerts/${requestId}`);
    expect(email.text).not.toContain('RK'); // no patient data in notifications

    expect(sendPush.mock.calls[0]![0]).toMatchObject({
      token: 'token-abc',
      title: 'Critical: B+ blood needed',
      data: { type: 'ALERT', requestId },
    });
    expect((await logs()).map((l) => [l.channel, l.success])).toEqual([
      ['EMAIL', true],
      ['PUSH', true],
    ]);
  });

  it('email only when the donor has no FCM token', async () => {
    await prisma.donorProfile.update({ where: { userId: donorId }, data: { fcmToken: null } });
    expect(await run()).toEqual({ status: 'SENT', sent: ['EMAIL'] });
    expect(sendPush).not.toHaveBeenCalled();
  });

  it('skips push gracefully when Firebase is not configured', async () => {
    expect(await run({ sendPush: null })).toEqual({ status: 'SENT', sent: ['EMAIL'] });
  });

  it.each(['CANCELLED', 'FULFILLED', 'EXPIRED'] as const)('sends nothing once the request is %s', async (status) => {
    await prisma.bloodRequest.update({ where: { id: requestId }, data: { status } });
    expect(await run()).toEqual({ status: 'SKIPPED', reason: 'REQUEST_NOT_OPEN' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each(['ACCEPTED', 'DECLINED', 'CANCELLED_BY_SYSTEM'] as const)(
    'sends nothing if the donor is already %s',
    async (status) => {
      await prisma.donorResponse.updateMany({ where: { requestId, donorId }, data: { status } });
      expect(await run()).toEqual({ status: 'SKIPPED', reason: 'ALREADY_RESPONDED' });
      expect(sendEmail).not.toHaveBeenCalled();
    },
  );

  it('a failed channel throws for retry; the retry does not resend the channel that worked', async () => {
    sendPush.mockRejectedValueOnce(new Error('FCM 503'));

    const first = run();
    await expect(first).rejects.toBeInstanceOf(NotifyRetryError);
    await expect(first).rejects.toMatchObject({ failed: ['PUSH'] });

    expect(await run()).toEqual({ status: 'SENT', sent: ['PUSH'] });
    expect(sendEmail).toHaveBeenCalledTimes(1); // no duplicate email
    expect(sendPush).toHaveBeenCalledTimes(2);
    expect((await logs()).map((l) => [l.channel, l.success])).toEqual([
      ['EMAIL', true],
      ['PUSH', false],
      ['PUSH', true],
    ]);
  });

  it('an invalid FCM token is cleared and not retried', async () => {
    sendPush.mockRejectedValueOnce(new InvalidPushTokenError('messaging/registration-token-not-registered'));

    expect(await run()).toEqual({ status: 'SENT', sent: ['EMAIL'] });
    const profile = await prisma.donorProfile.findUniqueOrThrow({ where: { userId: donorId } });
    expect(profile.fcmToken).toBeNull();
    expect((await logs()).find((l) => l.channel === 'PUSH')?.success).toBe(false);
  });

  it('fully sent jobs re-run as a no-op (duplicate enqueue / late retry)', async () => {
    await run();
    expect(await run()).toEqual({ status: 'SENT', sent: [] });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendPush).toHaveBeenCalledTimes(1);
  });

  it('no response row -> SKIPPED', async () => {
    await prisma.donorResponse.deleteMany({ where: { requestId, donorId } });
    expect(await run()).toEqual({ status: 'SKIPPED', reason: 'NO_RESPONSE' });
  });
});
