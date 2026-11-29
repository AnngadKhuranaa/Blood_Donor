import { env } from '../../config/env.js';
import { fromDbBloodGroup } from '../../domain/compatibility.js';
import type { NotificationChannel, Urgency } from '../../generated/prisma/enums.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import type { NotifyJobData } from '../../queue/jobs.js';
import type { EmailMessage, SendEmail } from './email.js';
import { InvalidPushTokenError, type PushMessage, type SendPush } from './push.js';

export interface NotifyDeps {
  sendEmail: SendEmail;
  /** null = push not configured. */
  sendPush: SendPush | null;
}

export type NotifyOutcome =
  | { status: 'SENT'; sent: NotificationChannel[] }
  | { status: 'SKIPPED'; reason: 'NO_RESPONSE' | 'REQUEST_NOT_OPEN' | 'ALREADY_RESPONDED' };

/** Thrown so BullMQ retries the job with backoff. Only channels that failed are retried. */
export class NotifyRetryError extends Error {
  constructor(public readonly failed: NotificationChannel[]) {
    super(`Notification failed on: ${failed.join(', ')}`);
    this.name = 'NotifyRetryError';
  }
}

const URGENCY_LABEL: Record<Urgency, string> = { CRITICAL: 'Critical', HIGH: 'Urgent', NORMAL: 'Request' };

interface AlertContent {
  donorName: string;
  bloodGroup: string;
  urgency: Urgency;
  unitsNeeded: number;
  hospitalName: string;
  hospitalCity: string;
  /** Null if the donor's location was cleared after matching. */
  distanceKm: number | null;
  link: string;
}

/** Urgency always appears as text, never only as a colour (SPEC section 10). No patient data. */
function buildAlert(c: AlertContent) {
  const title = `${URGENCY_LABEL[c.urgency]}: ${c.bloodGroup} blood needed`;
  const parts = [
    `${c.hospitalName}, ${c.hospitalCity}`,
    ...(c.distanceKm === null ? [] : [`${c.distanceKm} km away`]),
    `${c.unitsNeeded} unit${c.unitsNeeded > 1 ? 's' : ''}`,
  ];
  const body = parts.join(' · ');
  const text = [
    `Hi ${c.donorName},`,
    '',
    `Someone nearby needs you. ${title}.`,
    body,
    '',
    `Open the alert to accept or decline: ${c.link}`,
    '',
    "You're getting this because you're a registered Pulse donor marked as available.",
    'Turn availability off in the app to pause alerts.',
  ].join('\n');
  return { title, body, text };
}

/**
 * Processes one "notify" job: email always, FCM push if the donor has a token and push is
 * configured. Every attempt is written to NotificationLog.
 *
 * Retry-safe: channels that already succeeded for this donor+request are not sent again, so a
 * push failure followed by a retry never sends a second email.
 */
export async function processNotifyJob(job: NotifyJobData, deps: NotifyDeps): Promise<NotifyOutcome> {
  const { requestId, donorId } = job;

  const response = await prisma.donorResponse.findUnique({
    where: { requestId_donorId: { requestId, donorId } },
    select: {
      status: true,
      donor: { select: { fcmToken: true, user: { select: { name: true, email: true } } } },
      request: {
        select: {
          status: true,
          bloodGroup: true,
          urgency: true,
          unitsNeeded: true,
          hospital: { select: { name: true, city: true } },
        },
      },
    },
  });

  if (!response) return { status: 'SKIPPED', reason: 'NO_RESPONSE' };
  // The queue may lag: don't alert for a request that got covered, cancelled or expired meanwhile.
  if (response.request.status !== 'OPEN') return { status: 'SKIPPED', reason: 'REQUEST_NOT_OPEN' };
  if (response.status !== 'NOTIFIED') return { status: 'SKIPPED', reason: 'ALREADY_RESPONDED' };

  const done = new Set(
    (
      await prisma.notificationLog.findMany({
        where: { requestId, donorId, success: true },
        select: { channel: true },
      })
    ).map((l) => l.channel),
  );

  const { donor, request } = response;
  const [geo] = await prisma.$queryRaw<{ distanceKm: number | null }[]>`
    SELECT ST_Distance(d."location", h."location") / 1000 AS "distanceKm"
    FROM "DonorProfile" d, "BloodRequest" br JOIN "Hospital" h ON h."id" = br."hospitalId"
    WHERE d."userId" = ${donorId}::uuid AND br."id" = ${requestId}::uuid
  `;
  const distanceKm = geo?.distanceKm == null ? null : Math.round(geo.distanceKm * 10) / 10;

  const alert = buildAlert({
    donorName: donor.user.name,
    bloodGroup: fromDbBloodGroup(request.bloodGroup),
    urgency: request.urgency,
    unitsNeeded: request.unitsNeeded,
    hospitalName: request.hospital.name,
    hospitalCity: request.hospital.city,
    distanceKm,
    link: `${env.APP_URL}/alerts/${requestId}`,
  });

  const sent: NotificationChannel[] = [];
  const failed: NotificationChannel[] = [];
  const log = (channel: NotificationChannel, success: boolean) =>
    prisma.notificationLog.create({ data: { donorId, requestId, channel, success } });

  if (!done.has('EMAIL')) {
    const email: EmailMessage = { to: donor.user.email, subject: alert.title, text: alert.text };
    try {
      await deps.sendEmail(email);
      await log('EMAIL', true);
      sent.push('EMAIL');
    } catch (err) {
      logger.warn({ err, requestId, donorId }, 'Email failed');
      await log('EMAIL', false);
      failed.push('EMAIL');
    }
  }

  if (!done.has('PUSH') && donor.fcmToken && deps.sendPush) {
    const push: PushMessage = {
      token: donor.fcmToken,
      title: alert.title,
      body: alert.body,
      link: `${env.APP_URL}/alerts/${requestId}`,
      data: { type: 'ALERT', requestId },
    };
    try {
      await deps.sendPush(push);
      await log('PUSH', true);
      sent.push('PUSH');
    } catch (err) {
      await log('PUSH', false);
      if (err instanceof InvalidPushTokenError) {
        // Permanent: forget the token (only if it's still the one we tried), don't retry.
        await prisma.donorProfile.updateMany({
          where: { userId: donorId, fcmToken: donor.fcmToken },
          data: { fcmToken: null },
        });
        logger.info({ donorId, code: err.code }, 'Cleared invalid FCM token');
      } else {
        logger.warn({ err, requestId, donorId }, 'Push failed');
        failed.push('PUSH');
      }
    }
  }

  if (failed.length > 0) throw new NotifyRetryError(failed);
  return { status: 'SENT', sent };
}
